// To-dos beside a task (docs/todos.md "Beside a task"): the person keeps a task's chat open and has the whole To-dos
// page next to it, half and half. ⇧J shows the to-dos there; the same key again hides them. The choice and the width stay when another task opens and after a reload (this
// device, local storage `side` and `sideWidth`). Pure rules, tested in side.test.ts.

/** Whether the to-dos showed beside the task (local storage `side`). */
export function readSide(v: string | null): boolean {
  return v === 'todos';
}

/** The side's share of the room right of the sidebar, from a drag: at least 30 %, at most 70 %; anything else 50 %. */
export function clampShare(v: number): number {
  return Number.isFinite(v) && v > 0 ? Math.min(0.7, Math.max(0.3, v)) : 0.5;
}

/** The open to-dos the side's To-dos count shows: those I do, those an agent does and the inbox (not done, not
 *  "won't do", not another person's). */
export type SideTodo = { status: string; assignee: string | null };
export function openTodoCount(items: SideTodo[], me: string): number {
  return items.filter((i) => i.status !== 'done' && i.status !== 'canceled' && (!i.assignee || i.assignee === 'agent' || i.assignee === me)).length;
}
