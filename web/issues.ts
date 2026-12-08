// Issues (docs/todos.md): the pure rules shared by the server (server/issues.ts) and the web (Issues.tsx): statuses,
// keys, labels, the board's lanes and the list's order. Tested in server/issues.test.ts.

import type { Issue, IssueFields } from './api.ts';
export const ISSUE_STATUSES = ['backlog', 'todo', 'progress', 'review', 'done', 'canceled'] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];
export const STATUS_NAMES: Record<IssueStatus, string> = { backlog: 'Inbox', todo: 'To do', progress: 'Doing', review: 'To check', done: 'Done', canceled: "Won't do" };
export const PRIORITY_NAMES = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];

/** A label's name: one line, at most 30 characters. */
export function cleanLabel(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim().slice(0, 30);
  return s || null;
}

/** A short key for a group's issues: initials of several words ("Side project" → SP), else the first letters
 *  ("Taskdesk" → TAS), made unique against `taken` with a digit. */
export function groupKeyFor(name: string, taken: string[]): string {
  const words = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean);
  let base = words.length > 1 ? words.map((w) => w[0]).join('').slice(0, 4) : (words[0] ?? 'G').slice(0, 3);
  base = base.toUpperCase();
  if (!/^[A-Z]/.test(base)) base = `G${base}`.slice(0, 4);
  if (base === 'I') base = 'IS';
  let k = base;
  for (let n = 2; taken.includes(k); n++) k = `${base}${n}`;
  return k;
}

export type LaneId = 'backlog' | 'people' | 'agents' | 'done';
export const LANES: { id: LaneId; name: string }[] = [
  { id: 'backlog', name: 'Inbox' },
  { id: 'people', name: 'I do it' },
  { id: 'agents', name: 'Agent does it' },
  { id: 'done', name: 'Done' },
];

type Laned = { status: IssueStatus; assignee: string | null };

/** The board's lane of an issue: Done (also canceled), Agents (an agent does it), Backlog (nobody does it yet), else
 *  the people's lane (a person does it). */
export function laneOf(i: Laned): LaneId {
  if (i.status === 'done' || i.status === 'canceled') return 'done';
  if (i.assignee === 'agent') return 'agents';
  if (!i.assignee) return 'backlog';
  return 'people';
}

/** What a drop into a lane changes. `me`: the person who drops it (the people's lane gives it to them unless someone
 *  does it already). The agents' lane only marks it: the app starts the agent's task itself. */
export function dropInto(lane: LaneId, i: Laned, me: string): { status?: IssueStatus; assignee?: string | null } {
  if (lane === 'done') return { status: 'done' };
  if (lane === 'backlog') return { status: 'backlog', assignee: null };
  if (lane === 'people') return { status: i.status === 'backlog' || i.status === 'done' || i.status === 'canceled' ? 'todo' : i.status, assignee: i.assignee && i.assignee !== 'agent' ? i.assignee : me };
  return { assignee: 'agent', status: 'progress' };
}

export type AddTarget =
  | { kind: 'lane'; lane: LaneId }
  | { kind: 'status'; status: IssueStatus }
  | { kind: 'who'; who: string };

/** Initial status, assignee, and whether to start an agent when adding directly into a board column or list section. */
export function addFieldsFor(target: AddTarget, me: string): { status: IssueStatus; assignee: string | null; startAgent?: boolean } {
  if (target.kind === 'lane') {
    if (target.lane === 'backlog') return { status: 'backlog', assignee: null };
    if (target.lane === 'people') return { status: 'todo', assignee: me };
    if (target.lane === 'agents') return { status: 'backlog', assignee: null, startAgent: true };
    return { status: 'done', assignee: me };
  }
  if (target.kind === 'status') {
    return { status: target.status, assignee: target.status === 'backlog' ? null : me };
  }
  if (target.who === 'agent') return { status: 'backlog', assignee: null, startAgent: true };
  if (target.who === 'none') return { status: 'backlog', assignee: null };
  return { status: 'todo', assignee: target.who };
}

/** The order inside a lane: urgent first by priority (none last), then the manual order (smaller first), newest first. */
export function byPriority<T extends { priority: number; order?: number; at: number }>(a: T, b: T): number {
  const p = (x: T) => (x.priority === 0 ? 5 : x.priority);
  return p(a) - p(b) || (a.order ?? 0) - (b.order ?? 0) || b.at - a.at;
}

/** The order of done issues: last done first. */
export const byDone = <T extends { doneAt?: number; updatedAt: number }>(a: T, b: T) => (b.doneAt ?? b.updatedAt) - (a.doneAt ?? a.updatedAt);

/** The list view's sections by status: active work first. */
export const LIST_ORDER: IssueStatus[] = ['progress', 'review', 'todo', 'backlog', 'done', 'canceled'];

/** Search: every word must be in the key, the title, the notes or a label. */
export function matches(i: { key: string; text: string; notes?: string; labels: string[] }, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${i.key} ${i.text} ${i.notes ?? ''} ${i.labels.join(' ')}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** The fields that put an issue back as it was before `f` changed it (undo.ts). */
export function issueBack(i: Issue, f: IssueFields): IssueFields {
  const b: IssueFields = {};
  if (f.title !== undefined) b.title = i.text;
  if (f.notes !== undefined) b.notes = i.notes ?? '';
  if (f.status !== undefined) b.status = i.status;
  if (f.priority !== undefined) b.priority = i.priority;
  if (f.labels !== undefined) b.labels = i.labels;
  if (f.group !== undefined) b.group = i.group ?? null;
  if (f.assignee !== undefined) b.assignee = i.assignee;
  if (f.due !== undefined) b.due = i.due ?? null;
  if (f.remind !== undefined) b.remind = i.remind ?? [];
  if (f.order !== undefined) b.order = i.order;
  if (f.taskId !== undefined) b.taskId = i.taskId ?? null;
  return b;
}

/** What a change did, for the toast: "Moved “Buy milk” to Done". */
export function issueChangeText(i: Issue, f: IssueFields): string {
  const q = `“${i.text.length > 40 ? `${i.text.slice(0, 39)}…` : i.text}”`;
  if (f.status !== undefined && f.status !== i.status) return `Moved ${q} to ${STATUS_NAMES[f.status]}`;
  if (f.assignee !== undefined && f.assignee !== i.assignee) return `Changed who does ${q}`;
  if (f.title !== undefined) return `Renamed ${q}`;
  if (f.notes !== undefined) return `Changed the notes of ${q}`;
  if (f.priority !== undefined) return `Changed the priority of ${q}`;
  if (f.labels !== undefined) return `Changed the labels of ${q}`;
  if (f.group !== undefined) return `Moved ${q} to another group`;
  if (f.due !== undefined) return `Changed the due date of ${q}`;
  if (f.remind !== undefined) return `Changed the reminders of ${q}`;
  if (f.order !== undefined) return `Moved ${q}`;
  return `Changed ${q}`;
}
