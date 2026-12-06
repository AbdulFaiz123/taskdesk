// The person's to-do list (docs/todos.md): their own to-dos with a due date, reminders and a group, next to the open
// to-dos of their done cards (Task.openTodos), which can get the same fields. Each person has their own file:
// <data>/todos.json (single-user) or <data>/people/<id>/todos.json. The reminders: a timer every 30 s sends a push to
// the person's phones for every reminder that is due (push.ts `notifyTodo`), and the open apps get a `todo-due`
// message. The rules of when and what are pure in web/todos.ts (tested in todos.test.ts).
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR, broadcast, getEvents, listTasks, patchEvent, type ChatEvent, type Task } from './store.ts';
import { isMultiplayer, listPeople } from './people.ts';
import { cleanDue, cleanGroupName, cleanRemind, dueFires, nextColor, pastFires, remindLabel, type Fire } from '../web/todos.ts';

export type Group = { id: string; name: string; color: string };
export type OwnTodo = {
  id: string;
  text: string;
  notes?: string;
  group?: string | null;
  due?: string | null;
  remind?: number[];
  /** Reminders already sent (or skipped), by `Fire.key`. */
  fired?: string[];
  done?: boolean;
  doneAt?: number;
  /** The task it came from or belongs to (optional): the row opens it. */
  taskId?: string | null;
  /** The task an agent does it in (handed over from the list, `POST /api/tasks` with `todo`). */
  agentTask?: string | null;
  at: number;
  updatedAt: number;
};
type File = { todos: OwnTodo[]; groups: Group[] };

const fileOf = (person: string | null) => (person ? path.join(DATA_DIR, 'people', person, 'todos.json') : path.join(DATA_DIR, 'todos.json'));
const cache = new Map<string, File>();

function load(person: string | null): File {
  const key = person ?? '';
  const hit = cache.get(key);
  if (hit) return hit;
  let f: File = { todos: [], groups: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(fileOf(person), 'utf8')) as Partial<File>;
    f = { todos: Array.isArray(raw.todos) ? raw.todos : [], groups: Array.isArray(raw.groups) ? raw.groups : [] };
  } catch {
    // none yet
  }
  cache.set(key, f);
  return f;
}

function save(person: string | null, f: File) {
  const file = fileOf(person);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(f, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
  broadcast({ type: 'todos', person });
}

/** For tests: forget what was read. */
export function resetTodosCache() {
  cache.clear();
}

export function listTodos(person: string | null): File {
  const f = load(person);
  return { todos: f.todos, groups: f.groups };
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : '');

/** The fields a to-do can get from a request (text, notes, group, due, remind, taskId, done); only the ones given. */
function fieldsOf(body: Record<string, unknown>, groups: Group[]): { error?: string; set: Partial<OwnTodo> } {
  const set: Partial<OwnTodo> = {};
  if ('text' in body) {
    const t = text(body.text, 500);
    if (!t) return { error: 'A to-do needs a text.', set };
    set.text = t;
  }
  if ('notes' in body) set.notes = text(body.notes, 4000) || undefined;
  if ('group' in body) {
    if (body.group === null || body.group === '') set.group = null;
    else {
      // A group by its id or its name (agents use the name).
      const g = groups.find((x) => x.id === body.group) ?? groups.find((x) => x.name.toLowerCase() === String(body.group).trim().toLowerCase());
      if (!g) return { error: `No group "${String(body.group)}". Groups: ${groups.map((x) => x.name).join(', ') || 'none yet'}.`, set };
      set.group = g.id;
    }
  }
  if ('due' in body) {
    if (body.due === null || body.due === '') set.due = null;
    else {
      const d = cleanDue(body.due);
      if (!d) return { error: 'due must be "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" (local time).', set };
      set.due = d;
    }
  }
  if ('remind' in body) set.remind = cleanRemind(body.remind);
  if ('taskId' in body) set.taskId = typeof body.taskId === 'string' && /^[0-9a-f]{8}$/.test(body.taskId) ? body.taskId : null;
  if ('agentTask' in body) set.agentTask = typeof body.agentTask === 'string' && /^[0-9a-f]{8}$/.test(body.agentTask) ? body.agentTask : null;
  if ('done' in body) set.done = body.done === true;
  return { set };
}

/** A new due date or new reminders: the ones already past never fire late. */
function rearm<T extends { due?: string | null; remind?: number[]; fired?: string[] }>(t: T, now = Date.now()) {
  t.fired = t.due ? pastFires(t.due, t.remind ?? [], now) : [];
}

export function addTodo(person: string | null, body: Record<string, unknown>): OwnTodo {
  const f = load(person);
  const { error, set } = fieldsOf({ ...body, text: body.text ?? '' }, f.groups);
  if (error) throw new Error(error);
  const now = Date.now();
  const t: OwnTodo = { id: randomUUID().slice(0, 8), text: set.text!, at: now, updatedAt: now };
  for (const k of ['notes', 'group', 'due', 'remind', 'taskId'] as const) if (set[k] != null) (t as Record<string, unknown>)[k] = set[k];
  if (t.due) rearm(t, now);
  if (set.done) Object.assign(t, { done: true, doneAt: now });
  f.todos.push(t);
  save(person, f);
  return t;
}

export function updateTodo(person: string | null, id: string, body: Record<string, unknown>): OwnTodo {
  const f = load(person);
  const t = f.todos.find((x) => x.id === id);
  if (!t) throw new Error('No such to-do.');
  const { error, set } = fieldsOf(body, f.groups);
  if (error) throw new Error(error);
  const timing = ('due' in set && set.due !== t.due) || ('remind' in set && JSON.stringify(set.remind) !== JSON.stringify(t.remind ?? []));
  for (const [k, v] of Object.entries(set)) {
    if (k === 'done') continue;
    if (v == null || (Array.isArray(v) && !v.length)) delete (t as Record<string, unknown>)[k];
    else (t as Record<string, unknown>)[k] = v;
  }
  if ('done' in set) {
    if (set.done && !t.done) Object.assign(t, { done: true, doneAt: Date.now() });
    if (!set.done) delete t.done, delete t.doneAt;
  }
  if (timing) rearm(t);
  t.updatedAt = Date.now();
  save(person, f);
  return t;
}

/** One own to-do (or undefined). */
export function getTodo(person: string | null, id: string): OwnTodo | undefined {
  return load(person).todos.find((x) => x.id === id);
}

export function removeTodo(person: string | null, id: string) {
  const f = load(person);
  const i = f.todos.findIndex((x) => x.id === id);
  if (i < 0) throw new Error('No such to-do.');
  f.todos.splice(i, 1);
  save(person, f);
}

export function addGroup(person: string | null, name: unknown): Group {
  const f = load(person);
  const n = cleanGroupName(name);
  if (!n) throw new Error('A group needs a name.');
  const same = f.groups.find((g) => g.name.toLowerCase() === n.toLowerCase());
  if (same) return same;
  if (f.groups.length >= 30) throw new Error('At most 30 groups.');
  const g: Group = { id: randomUUID().slice(0, 8), name: n, color: nextColor(f.groups.map((x) => x.color)) };
  f.groups.push(g);
  save(person, f);
  return g;
}

export function updateGroup(person: string | null, id: string, body: Record<string, unknown>): Group {
  const f = load(person);
  const g = f.groups.find((x) => x.id === id);
  if (!g) throw new Error('No such group.');
  if ('name' in body) {
    const n = cleanGroupName(body.name);
    if (!n) throw new Error('A group needs a name.');
    if (f.groups.some((x) => x.id !== id && x.name.toLowerCase() === n.toLowerCase())) throw new Error(`There is a group "${n}" already.`);
    g.name = n;
  }
  if (typeof body.color === 'string' && /^#[0-9a-f]{6}$/i.test(body.color)) g.color = body.color.toLowerCase();
  save(person, f);
  return g;
}

/** Removes a group; its to-dos stay, without a group (also the card to-dos that had it). */
export function removeGroup(person: string | null, id: string) {
  const f = load(person);
  const i = f.groups.findIndex((x) => x.id === id);
  if (i < 0) throw new Error('No such group.');
  f.groups.splice(i, 1);
  for (const t of f.todos) if (t.group === id) delete t.group;
  for (const task of tasksOf(person)) {
    const card = doneCard(task.id);
    if (card?.todos?.some((t) => t.group === id)) patchEvent(task.id, card.id, { todos: card.todos.map((t) => (t.group === id ? { ...t, group: undefined } : t)) });
  }
  save(person, f);
}

// ---------- card to-dos ----------

type Done = Extract<ChatEvent, { kind: 'done' }>;
const doneCard = (taskId: string): Done | undefined => getEvents(taskId).findLast((e): e is Done => e.kind === 'done' && !(e as { hidden?: boolean }).hidden);
const tasksOf = (person: string | null): Task[] => listTasks().filter((t) => person === null || t.owner === person);

/** The fields of a done card's to-do that the editors change (due, remind, group, text); used by the `todo` action. */
export function cardTodoFields(person: string | null, current: { due?: string | null; remind?: number[]; fired?: string[] }, body: Record<string, unknown>): Record<string, unknown> {
  const { error, set } = fieldsOf(body, load(person).groups);
  if (error) throw new Error(error);
  const out: Record<string, unknown> = {};
  for (const k of ['text', 'group', 'due', 'remind'] as const) if (k in set) out[k] = set[k] ?? undefined;
  const next = { due: 'due' in out ? (out.due as string | undefined) : current.due, remind: 'remind' in out ? (out.remind as number[]) : current.remind };
  if (next.due !== current.due || JSON.stringify(next.remind ?? []) !== JSON.stringify(current.remind ?? [])) {
    const t = { ...next, fired: [] as string[] };
    rearm(t);
    out.fired = t.fired;
  }
  return out;
}

// ---------- reminders ----------

export type DueNote = { person: string | null; key: string; title: string; body: string; ref: { todo?: string; taskId?: string; i?: number }; fire: Fire };

/** The title of a reminder: "Due now" or "Due in 1 day"; the body: the to-do, with its group. */
export function noteText(text: string, fire: Fire, group?: string): { title: string; body: string } {
  const title = fire.before === 0 ? 'To-do due now' : `To-do due in ${remindLabel(fire.before)}`;
  return { title, body: group ? `${text} · ${group}` : text };
}

/** One pass: sends what is due, marks it. `send` is the push (and anything else) for one reminder. */
export function checkTodoReminders(send: (n: DueNote) => void, now = Date.now()) {
  const people: (string | null)[] = isMultiplayer() ? listPeople().map((p) => p.id) : [null];
  for (const person of people) {
    const f = load(person);
    const groupName = (id?: string | null) => (id ? f.groups.find((g) => g.id === id)?.name : undefined);
    let changed = false;
    for (const t of f.todos) {
      if (t.done || !t.due) continue;
      const { send: fire, skip } = dueFires(t.due, t.remind ?? [], t.fired ?? [], now);
      if (!fire.length && !skip.length) continue;
      t.fired = [...(t.fired ?? []), ...fire.map((x) => x.key), ...skip.map((x) => x.key)];
      changed = true;
      for (const x of fire) send({ person, key: `${t.id}:${x.key}`, ...noteText(t.text, x, groupName(t.group)), ref: { todo: t.id, ...(t.taskId ? { taskId: t.taskId } : {}) }, fire: x });
    }
    if (changed) save(person, f);
    for (const task of tasksOf(person)) {
      if (!task.openTodos?.some((x) => (x as { due?: string }).due)) continue;
      const card = doneCard(task.id);
      if (!card?.todos) continue;
      let cardChanged = false;
      const todos = card.todos.map((t, i) => {
        if (t.done || !t.due) return t;
        const { send: fire, skip } = dueFires(t.due, t.remind ?? [], t.fired ?? [], now);
        if (!fire.length && !skip.length) return t;
        cardChanged = true;
        for (const x of fire) send({ person, key: `${task.id}#${i}:${x.key}`, ...noteText(t.text, x, groupName(t.group)), ref: { taskId: task.id, i }, fire: x });
        return { ...t, fired: [...(t.fired ?? []), ...fire.map((x) => x.key), ...skip.map((x) => x.key)] };
      });
      if (cardChanged) patchEvent(task.id, card.id, { todos });
    }
  }
}

let timer: NodeJS.Timeout | null = null;
export function startTodoReminders(send: (n: DueNote) => void) {
  if (timer || process.env.TASKDESK_TODO_REMINDERS === '0') return;
  const tick = () => {
    try {
      checkTodoReminders(send);
    } catch (e) {
      console.error(`[todos] ${(e as Error).message}`);
    }
  };
  setTimeout(tick, 5000).unref();
  timer = setInterval(tick, 30_000);
  timer.unref();
}
