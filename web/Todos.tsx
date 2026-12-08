// Your to-dos (docs/todos.md): the person's own to-dos and the open to-dos of their done cards, in one list ordered by
// due date (Overdue, Today, Next 7 days, Later, No date), filtered by group. The list has a page of its own (#/todos,
// G T, `TodosPage`); the sidebar keeps one row with the counts that opens it (the phone's To-dos tab shows the list). A row ticks with its box; a click opens
// the editor (text, notes, group, due date and time, reminders). New to-do: + or ⇧T. Groups: the chips above the
// list, + adds one, ⋯ renames, recolours or removes them. Reminders fire on the server (server/todos.ts) as a push to
// the phones; the open app shows a note (App.tsx `todo-due`).
import { DatePick, TimePick } from "./DatePick.tsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t as tr } from "./i18n.ts";
import { undoable } from "./undo.ts";
import { api, type OwnTodo, type Task, type TodoFields, type TodoGroup } from "./api.ts";
import { I } from "./icons.tsx";
import { getCaps } from "./caps.ts";
import { BUCKETS, GROUP_COLORS, REMIND_STEPS, bucketOf, byDue, dueLabel, hasTime, remindLabel, type Bucket } from "./todos.ts";
import { CloseButton, Surface } from "./surface.tsx";
import { Page } from "./Page.tsx";

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      // private mode
    }
  },
};

/** Live updates: App.tsx fires this on the service's `todos` message; ⇧T and the palette fire NEW_TODO. */
export const TODOS_EVENT = "taskdesk:todos";
/** After an undo: every list of to-dos loads again (this one, the To-dos page). */
const reload = () => void window.dispatchEvent(new Event(TODOS_EVENT));
export const NEW_TODO = "taskdesk:new-todo";

/** One row of the list: an own to-do or a card's to-do. */
export type Row = {
  key: string;
  text: string;
  notes?: string;
  due?: string | null;
  remind?: number[];
  group?: string | null;
  at: number;
  done: boolean;
  doneAt?: number;
  own?: OwnTodo;
  card?: { task: Task; i: number };
  /** The task an agent does it in ("Let an agent do it"). */
  agentTask?: string;
};

const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const plusDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
};
const nextMonday = () => {
  const d = new Date();
  d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7));
  return d;
};

type TodosProps = { tasks: Task[]; /** every task shown, to find the one an agent does a to-do in */ all?: Task[]; onOpen: (t: Task) => void; onTick: (t: Task, i: number, done?: boolean) => Promise<unknown>; onError: (m: string) => void };

/**
 * `side`: the sidebar's row (counts, + new to-do), a click opens the page. `list`: the whole list (the page, the
 * phone's To-dos tab). `listen`: this one opens the editor on ⇧T (only one mounted copy may).
 */
export function YourTodos({ tasks, all, onOpen, onTick, onError, mode, onPage, sel, listen = true }: TodosProps & { mode: "side" | "list"; onPage?: () => void; sel?: boolean; listen?: boolean }) {
  const open = mode === "list";
  const [showDone, setShowDone] = useState(false);
  const [own, setOwn] = useState<OwnTodo[]>([]);
  const [groups, setGroups] = useState<TodoGroup[]>([]);
  const [filter, setFilter] = useState<string>(() => store.get("todos:group") ?? "all");
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [manage, setManage] = useState(false);
  const [adding, setAdding] = useState(false);
  // Ticked or unticked here: moved at once, until the lists have it.
  const [flipped, setFlipped] = useState<Map<string, boolean>>(new Map());
  const [now, setNow] = useState(Date.now());
  // Folded headings (Overdue, Today, …), remembered on this device.
  const [folded, setFolded] = useState<Set<string>>(() => new Set((store.get("todos:folded") ?? "").split("|").filter(Boolean)));
  const toggleBucket = (b: string) =>
    setFolded((f) => {
      const n = new Set(f);
      if (n.has(b)) n.delete(b);
      else n.add(b);
      store.set("todos:folded", [...n].join("|"));
      return n;
    });

  const load = useCallback(() => {
    api
      .todos()
      .then((r) => {
        setOwn(r.todos);
        setGroups(r.groups);
        setFlipped(new Map());
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const on = () => load();
    const neu = () => setEditing("new");
    window.addEventListener(TODOS_EVENT, on);
    if (listen) window.addEventListener(NEW_TODO, neu);
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      window.removeEventListener(TODOS_EVENT, on);
      window.removeEventListener(NEW_TODO, neu);
      clearInterval(tick);
    };
  }, [load, listen]);

  const rows: Row[] = useMemo(() => {
    const out: Row[] = own.map((t) => ({ key: `own:${t.id}`, text: t.text, notes: t.notes, due: t.due, remind: t.remind, group: t.group, at: t.at, done: !!t.done, doneAt: t.doneAt, own: t, agentTask: t.agentTask }));
    for (const task of tasks) {
      for (const td of task.openTodos ?? []) out.push({ key: `${task.id}:${td.i}`, text: td.text, due: td.due, remind: td.remind, group: td.group, at: task.updatedAt, done: false, card: { task, i: td.i }, agentTask: td.agentTask });
      for (const td of task.doneTodos ?? []) out.push({ key: `${task.id}:${td.i}`, text: td.text, at: task.updatedAt, done: true, doneAt: td.at, card: { task, i: td.i } });
    }
    return out.map((r) => (flipped.has(r.key) ? { ...r, done: flipped.get(r.key)!, doneAt: Date.now() } : r));
  }, [own, tasks, flipped]);

  const groupOf = (id?: string | null) => groups.find((g) => g.id === id);
  const shown = rows.filter((r) => filter === "all" || (filter === "none" ? !groupOf(r.group) : r.group === filter));
  const openRows = shown.filter((r) => !r.done).sort(byDue);
  const doneRows = shown.filter((r) => r.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  const allOpen = rows.filter((r) => !r.done);
  const overdue = allOpen.filter((r) => r.due && dueLabel(r.due, now).tone === "overdue").length;
  const byBucket = new Map<Bucket, Row[]>();
  for (const r of openRows) {
    const b = bucketOf(r.due, now);
    byBucket.set(b, [...(byBucket.get(b) ?? []), r]);
  }

  const pick = (g: string) => {
    setFilter(g);
    store.set("todos:group", g);
  };
  const flip = (r: Row, done: boolean) => {
    setFlipped((m) => new Map(m).set(r.key, done));
    const own = r.own;
    const call = own ? undoable(`${done ? "Ticked" : "Unticked"} “${own.text.slice(0, 40)}”`, () => api.editTodo(own.id, { done }), () => api.editTodo(own.id, { done: !done }).then(reload)) : onTick(r.card!.task, r.card!.i, done);
    Promise.resolve(call)
      .then(() => r.own && load())
      .catch((e: Error) => {
        setFlipped((m) => {
          const n = new Map(m);
          n.delete(r.key);
          return n;
        });
        onError(e.message);
      });
  };

  // "Let an agent do it": a new task does the to-do and ticks it when done; its chat opens at once.
  const [handing, setHanding] = useState<string | null>(null);
  const handOff = (r: Row, note?: string) => {
    if (handing) return;
    setHanding(r.key);
    undoable(`Handed “${(r.own?.text ?? r.text ?? "").slice(0, 40)}” to an agent`, () => api.todoTask(r.own ? { id: r.own.id } : { task: r.card!.task.id, index: r.card!.i }, note), async (t) => {
      await api.action(t.id, "stop").catch(() => {});
      await api.action(t.id, "delete");
      reload();
    })
      .then((t) => {
        setEditing(null);
        load();
        onOpen(t);
      })
      .catch((e: Error) => onError(e.message))
      .finally(() => setHanding(null));
  };
  const agentOf = (r: Row) => (r.agentTask ? (all ?? tasks).find((t) => t.id === r.agentTask) : undefined);

  const row = (r: Row) => {
    const g = groupOf(r.group);
    const agent = agentOf(r);
    const due = r.due ? dueLabel(r.due, now) : null;
    return (
      <div className={`todo-row${r.done ? " done" : ""}`} key={r.key}>
        <button type="button" className="todo-box-btn" role="checkbox" aria-checked={r.done} data-tip={r.done ? "Not done after all" : "Mark as done"} onClick={() => flip(r, !r.done)}>
          <span className="todo-box">{r.done && <I.check />}</span>
        </button>
        <button type="button" className="todo-row-text" onClick={() => setEditing(r)} data-tip="Edit: due date, reminders, group">
          <span className="todo-row-title">{r.text}</span>
          {(due || g || r.card || r.own?.taskId || agent) && (
            <span className="todo-row-meta">
              {due && !r.done && (
                <span className={`todo-due ${due.tone}`}>
                  {due.text}
                  {(r.remind?.length ?? 0) > 0 && <I.bell />}
                </span>
              )}
              {g && (
                <span className="todo-group">
                  <i style={{ background: g.color }} />
                  {g.name}
                </span>
              )}
              {agent && !r.done && <span className="todo-row-agent">{agent.status === "archived" ? "Agent finished" : "Agent on it"}</span>}
              {r.card && <span className="todo-row-task">{r.card.task.title}</span>}
            </span>
          )}
        </button>
        {!r.done &&
          (agent ? (
            <button type="button" className="todo-row-act" data-tip="Open the agent's task" onClick={() => onOpen(agent)}>
              <I.forward />
            </button>
          ) : (
            <button type="button" className="todo-row-act" disabled={handing === r.key} data-tip="Let an agent do it: a new task does this to-do and ticks it" onClick={() => handOff(r)}>
              <I.play />
            </button>
          ))}
      </div>
    );
  };

  return (
    <div className={mode === "side" ? "todos-side" : "todos-page"}>
      {mode === "side" && (
        <div className="todos-head-row">
          <button type="button" className={`side-item todos-head${sel ? " sel" : ""}`} onClick={onPage} data-tip="To-dos · G T">
            <I.check />
            <span>{tr("To-dos")}</span>
            {overdue > 0 && (
              <span className="count overdue" title="Overdue">
                {overdue}
              </span>
            )}
            {allOpen.length > 0 && <span className="count">{allOpen.length}</span>}
          </button>
          <button type="button" className="todos-add" data-tip="New to-do · ⇧T" onClick={() => setEditing("new")}>
            <I.plus />
          </button>
        </div>
      )}
      {open && (
        <div className="todos-list">
          <div className="todos-bar">
            {(groups.length > 0 || adding) && (
              <div className="todo-groups">
                <button type="button" className={`todo-chip${filter === "all" ? " on" : ""}`} onClick={() => pick("all")}>
                  All
                </button>
                {groups.map((g) => (
                  <button type="button" key={g.id} className={`todo-chip${filter === g.id ? " on" : ""}`} onClick={() => pick(filter === g.id ? "all" : g.id)}>
                    <i style={{ background: g.color }} />
                    {g.name}
                  </button>
                ))}
                {adding ? (
                  <NewGroupInput
                    onDone={(g) => {
                      setAdding(false);
                      if (g) {
                        setGroups((l) => (l.some((x) => x.id === g.id) ? l : [...l, g]));
                        pick(g.id);
                      }
                    }}
                    onError={onError}
                  />
                ) : (
                  <button type="button" className="todo-chip ghost" data-tip="New group" onClick={() => setAdding(true)}>
                    <I.plus />
                  </button>
                )}
                {groups.length > 0 && (
                  <button type="button" className="todo-chip ghost" data-tip="Rename, recolour or remove groups" onClick={() => setManage(true)}>
                    <I.more />
                  </button>
                )}
              </div>
            )}
            {groups.length === 0 && !adding && (
              <button type="button" className="todos-done-head" onClick={() => setAdding(true)} data-tip="Groups: Work, Private, …">
                + Group
              </button>
            )}
            <button type="button" className="btn primary todos-new" data-tip="New to-do · ⇧T" onClick={() => setEditing("new")}>
              <I.plus /> New to-do
            </button>
          </div>
          {openRows.length === 0 && <div className="todos-empty">{filter === "all" ? "All done." : "Nothing open in this group."}</div>}
          {BUCKETS.filter((b) => byBucket.has(b)).map((b) => (
            <div key={b} className="todo-bucket">
              <button
                type="button"
                className={`todo-bucket-head${b === "Overdue" ? " overdue" : ""}`}
                onClick={() => toggleBucket(b)}
                aria-expanded={!folded.has(b)}
                data-tip={folded.has(b) ? "Show" : "Fold"}
              >
                <span className={`chev${folded.has(b) ? "" : " down"}`}>
                  <I.chevron />
                </span>
                {b}
                {folded.has(b) && <span className="count">{byBucket.get(b)!.length}</span>}
              </button>
              {!folded.has(b) && byBucket.get(b)!.map(row)}
            </div>
          ))}
          {doneRows.length > 0 && (
            <button type="button" className="todos-done-head" onClick={() => setShowDone(!showDone)} aria-expanded={showDone} data-tip="The to-dos you ticked; untick one to bring it back">
              Done <span className="count">{doneRows.length}</span>
              <span className={`chev${showDone ? " down" : ""}`}>
                <I.chevron />
              </span>
            </button>
          )}
          {showDone && doneRows.slice(0, 50).map(row)}
        </div>
      )}
      {editing && (
        <TodoEditor
          row={editing === "new" ? null : editing}
          groups={groups}
          defaultGroup={filter !== "all" && filter !== "none" ? filter : undefined}
          onGroups={setGroups}
          onOpenTask={(t) => {
            setEditing(null);
            onOpen(t);
          }}
          onAgent={editing !== "new" && !editing.done ? (note) => handOff(editing, note) : undefined}
          agentTask={editing !== "new" ? agentOf(editing) : undefined}
          handing={!!handing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
          onError={onError}
        />
      )}
      {manage && (
        <GroupsDialog
          groups={groups}
          onClose={() => {
            setManage(false);
            load();
          }}
          onError={onError}
        />
      )}
    </div>
  );
}

/** The To-dos page (#/todos, G T): the whole list in the main column; the sidebar stays. */
export function TodosPage({ onBack, ...props }: TodosProps & { onBack: () => void }) {
  return (
    <Page title="To-dos" lede="Your own to-dos and the open ones of your done cards, by due date." onBack={onBack} back={false} className="todos-pg">
      <YourTodos {...props} mode="list" />
    </Page>
  );
}

function NewGroupInput({ onDone, onError }: { onDone: (g: TodoGroup | null) => void; onError: (m: string) => void }) {
  const [name, setName] = useState("");
  const save = () => {
    if (!name.trim()) return onDone(null);
    api
      .addTodoGroup(name.trim())
      .then(onDone)
      .catch((e: Error) => {
        onError(e.message);
        onDone(null);
      });
  };
  return (
    <input
      className="todo-group-input"
      autoFocus
      placeholder="Group name"
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") save();
        if (e.key === "Escape") onDone(null);
      }}
    />
  );
}

/** Keys inside a dialog stay there: esc closes, ⌘↵ saves; the app's own keys never fire while typing. */
function useDialogKeys(onClose: () => void, onSave?: () => void, onAgent?: () => void) {
  const ref = useRef({ onClose, onSave, onAgent });
  ref.current = { onClose, onSave, onAgent };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // An open date or time picker in the dialog handles its own keys (arrows, Enter, Escape closes only the picker).
      if (e.target instanceof Element && e.target.closest(".select.open")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        ref.current.onClose();
      } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && e.shiftKey && ref.current.onAgent) {
        e.preventDefault();
        ref.current.onAgent();
      } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && ref.current.onSave) {
        e.preventDefault();
        ref.current.onSave();
      }
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}

function TodoEditor({ row, groups, defaultGroup, onGroups, onOpenTask, onAgent, agentTask, handing, onClose, onSaved, onError }: { row: Row | null; groups: TodoGroup[]; defaultGroup?: string; onGroups: (g: TodoGroup[]) => void; onOpenTask: (t: Task) => void; onAgent?: (note?: string) => void; agentTask?: Task; handing?: boolean; onClose: () => void; onSaved: () => void; onError: (m: string) => void }) {
  const [text, setText] = useState(row?.text ?? "");
  const [notes, setNotes] = useState(row?.notes ?? "");
  const [group, setGroup] = useState<string>(row ? (row.group ?? "") : (defaultGroup ?? ""));
  const [day, setDay] = useState(row?.due ? row.due.slice(0, 10) : "");
  const [time, setTime] = useState(row?.due && hasTime(row.due) ? row.due.slice(11, 16) : "");
  const [remind, setRemind] = useState<number[]>(row?.remind ?? []);
  const [newGroup, setNewGroup] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isCard = !!row?.card;
  const due = day ? (time ? `${day}T${time}` : day) : null;

  const save = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      let g: string | null = group || null;
      if (newGroup !== null && newGroup.trim()) {
        const made = await api.addTodoGroup(newGroup.trim());
        onGroups([...groups.filter((x) => x.id !== made.id), made]);
        g = made.id;
      }
      const fields: TodoFields = { text: text.trim(), group: g, due, remind: due ? remind : [] };
      const own = row?.own;
      if (row?.card) await api.editCardTodo(row.card.task.id, row.card.i, fields);
      else if (own) {
        const back: TodoFields = { text: own.text, notes: own.notes ?? "", group: own.group ?? null, due: own.due ?? null, remind: own.remind ?? [] };
        await undoable(`Changed “${own.text.slice(0, 40)}”`, () => api.editTodo(own.id, { ...fields, notes }), () => api.editTodo(own.id, back).then(reload));
      } else await undoable(`Added “${text.trim().slice(0, 40)}”`, () => api.addTodo({ ...fields, text: text.trim(), notes }), (t) => api.deleteTodo(t.id).then(reload));
      onSaved();
    } catch (e) {
      onError((e as Error).message);
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!row?.own) return;
    try {
      const own = row.own;
      await undoable(`Deleted “${own.text.slice(0, 40)}”`, () => api.deleteTodo(own.id), () =>
        api.addTodo({ text: own.text, notes: own.notes, group: own.group ?? null, due: own.due ?? null, remind: own.remind ?? [], done: own.done }).then(reload),
      );
      onSaved();
    } catch (e) {
      onError((e as Error).message);
    }
  };
  // ⌘⇧↵ hands it to an agent; the notes typed here go along (own to-dos save them too).
  const agent = onAgent && !agentTask ? () => onAgent(isCard ? undefined : notes.trim() !== (row?.notes ?? "").trim() ? notes : undefined) : undefined;
  useDialogKeys(onClose, () => void save(), agent);
  const quick: [string, () => string][] = [
    ["Today", () => dayOf(new Date())],
    ["Tomorrow", () => dayOf(plusDays(1))],
    ["Next Monday", () => dayOf(nextMonday())],
    ["In a week", () => dayOf(plusDays(7))],
  ];
  const preview = due ? dueLabel(due) : null;

  return (
    <Surface className="todo-dialog" onClose={onClose}>
      <h2>{row ? "To-do" : "New to-do"}</h2>
      {isCard && <p className="dialog-lede">From the done card of “{row!.card!.task.title}”.</p>}
      <label className="todo-field">
        <span>To-do</span>
        <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="What needs doing" onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && void save()} />
      </label>
      {!isCard && (
        <label className="todo-field">
          <span>Notes</span>
          <textarea value={notes} rows={2} onChange={(e) => setNotes(e.target.value)} placeholder="Optional: context, links, numbers" />
        </label>
      )}
      <div className="todo-field">
        <span>Group</span>
        <div className="todo-picks">
          <button type="button" className={`todo-chip${!group && newGroup === null ? " on" : ""}`} onClick={() => (setGroup(""), setNewGroup(null))}>
            None
          </button>
          {groups.map((g) => (
            <button type="button" key={g.id} className={`todo-chip${group === g.id && newGroup === null ? " on" : ""}`} onClick={() => (setGroup(g.id), setNewGroup(null))}>
              <i style={{ background: g.color }} />
              {g.name}
            </button>
          ))}
          {newGroup === null ? (
            <button type="button" className="todo-chip ghost" onClick={() => setNewGroup("")}>
              <I.plus /> New group
            </button>
          ) : (
            <input className="todo-group-input" autoFocus placeholder="Group name" value={newGroup} onChange={(e) => setNewGroup(e.target.value)} />
          )}
        </div>
      </div>
      <div className="todo-field">
        <span>Due</span>
        <div className="todo-picks">
          <DatePick value={day} onChange={(d) => (setDay(d), d || setTime(""))} ariaLabel="Due day" placeholder="No date" />
          <TimePick value={time} disabled={!day} onChange={setTime} ariaLabel="Due time" empty="9:00 (default)" />
          {quick.map(([label, d]) => (
            <button type="button" key={label} className={`todo-chip${day === d() ? " on" : ""}`} onClick={() => setDay(d())}>
              {label}
            </button>
          ))}
          {day && (
            <button type="button" className="todo-chip ghost" onClick={() => (setDay(""), setTime(""))}>
              No date
            </button>
          )}
        </div>
        {preview && <span className={`todo-preview todo-due ${preview.tone}`}>{preview.text}</span>}
      </div>
      <div className="todo-field">
        <span>Remind me</span>
        <div className="todo-picks">
          {REMIND_STEPS.map((s) => (
            <button
              type="button"
              key={s.min}
              disabled={!day}
              className={`todo-chip${remind.includes(s.min) ? " on" : ""}`}
              onClick={() => setRemind((r) => (r.includes(s.min) ? r.filter((x) => x !== s.min) : [...r, s.min]))}
            >
              {s.label} before
            </button>
          ))}
          {remind.filter((m) => !REMIND_STEPS.some((s) => s.min === m)).map((m) => (
            <span key={m} className="todo-chip on">
              {remindLabel(m)} before
            </span>
          ))}
        </div>
        <span className="todo-hint">{day ? (getCaps().push ? `A push to your phone at the due time${time ? "" : " (9:00)"}, and at each step you pick.` : "The due date shows in your list.") : "Set a due date to get reminders."}</span>
      </div>
      <div className="dialog-bar">
        {row?.own && (
          <button type="button" className="btn ghost danger" onClick={() => void remove()}>
            <I.trash /> Delete
          </button>
        )}
        {agentTask ? (
          <button type="button" className="btn ghost" onClick={() => onOpenTask(agentTask)} data-tip="The task an agent does this to-do in">
            Open the agent's task
          </button>
        ) : (
          agent && (
            <button type="button" className="btn ghost" disabled={handing} onClick={agent} data-tip="A new task does this to-do and ticks it when done · ⌘⇧↵">
              <I.play /> Let an agent do it
            </button>
          )
        )}
        {(row?.card || row?.own?.taskId) && (
          <button type="button" className="btn ghost" onClick={() => onOpenTask(row.card?.task ?? ({ id: row.own!.taskId } as Task))}>
            Open the task
          </button>
        )}
        <span className="spacer" />
        <CloseButton onClose={onClose} />
        <button type="button" className="btn primary" disabled={!text.trim() || busy} onClick={() => void save()}>
          {row ? "Save" : "Add"} <kbd>⌘↵</kbd>
        </button>
      </div>
    </Surface>
  );
}

function GroupsDialog({ groups, onClose, onError }: { groups: TodoGroup[]; onClose: () => void; onError: (m: string) => void }) {
  const [list, setList] = useState(groups);
  useDialogKeys(onClose);
  const rename = (g: TodoGroup, name: string) => {
    if (!name.trim() || name.trim() === g.name) return;
    undoable(`Renamed the group “${g.name}”`, () => api.editTodoGroup(g.id, { name: name.trim() }), () => api.editTodoGroup(g.id, { name: g.name }).then(reload))
      .then((n) => setList((l) => l.map((x) => (x.id === g.id ? n : x))))
      .catch((e: Error) => onError(e.message));
  };
  const recolor = (g: TodoGroup) => {
    const color = GROUP_COLORS[(GROUP_COLORS.indexOf(g.color) + 1) % GROUP_COLORS.length];
    undoable(`Changed the color of “${g.name}”`, () => api.editTodoGroup(g.id, { color }), () => api.editTodoGroup(g.id, { color: g.color }).then(reload))
      .then((n) => setList((l) => l.map((x) => (x.id === g.id ? n : x))))
      .catch((e: Error) => onError(e.message));
  };
  const remove = (g: TodoGroup) => {
    // No confirm: Z (and the toast's Undo) makes the group again.
    undoable(`Removed the group “${g.name}”`, () => api.deleteTodoGroup(g.id), () => api.addTodoGroup(g.name).then((n) => api.editTodoGroup(n.id, { color: g.color })).then(reload))
      .then(() => setList((l) => l.filter((x) => x.id !== g.id)))
      .catch((e: Error) => onError(e.message));
  };
  return (
    <Surface className="todo-dialog" onClose={onClose}>
      <h2>Groups</h2>
      <p className="dialog-lede">Groups sort your to-dos (for example by company or private). Removing one keeps its to-dos.</p>
      <div className="todo-group-list">
        {list.map((g) => (
          <div key={g.id} className="todo-group-row">
            <button type="button" className="todo-color" style={{ background: g.color }} data-tip="Next colour" onClick={() => recolor(g)} />
            <input defaultValue={g.name} onBlur={(e) => rename(g, e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
            <button type="button" className="btn ghost" data-tip="Remove the group" onClick={() => remove(g)}>
              <I.trash />
            </button>
          </div>
        ))}
      </div>
      <div className="dialog-bar">
        <span className="spacer" />
        <CloseButton onClose={onClose} />
      </div>
    </Surface>
  );
}
