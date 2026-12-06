// The "Now" line of a working task: what the agent does right now, from its plan (TodoWrite, or TaskCreate/TaskUpdate)
// or else its last step. Shown in the task lists and the header on the web and the iPhone. Pure, tested in now.test.ts.
import type { ChatEvent } from './store.ts';

export type PlanItem = { id: string; content: string; activeForm?: string; status: 'pending' | 'in_progress' | 'completed' };
export type Now = { text: string; step?: number; of?: number };

type ToolEv = Extract<ChatEvent, { kind: 'tool' }>;

/** Applies one tool event to a plan (null: no plan yet). Same rules as the web's PlanCard. */
export function applyPlan(plan: PlanItem[] | null, ev: ToolEv): PlanItem[] | null {
  let input: Record<string, unknown>;
  try {
    input = JSON.parse(ev.input);
  } catch {
    return plan;
  }
  if (ev.name === 'TodoWrite' && Array.isArray(input.todos)) {
    return (input.todos as Record<string, unknown>[]).map((t, i) => ({
      id: String(i + 1),
      content: String(t.content ?? ''),
      activeForm: typeof t.activeForm === 'string' ? t.activeForm : undefined,
      status: t.status === 'completed' || t.status === 'in_progress' ? t.status : 'pending',
    }));
  }
  if (ev.name === 'TaskCreate') {
    const next = [...(plan ?? [])];
    const id = ev.result?.match(/#(\d+)/)?.[1] ?? String(next.length + 1);
    next.push({ id, content: String(input.subject ?? input.description ?? ''), activeForm: typeof input.activeForm === 'string' ? input.activeForm : undefined, status: 'pending' });
    return next;
  }
  if (ev.name === 'TaskUpdate' && plan) {
    const id = String(input.taskId);
    if (input.status === 'deleted') return plan.filter((p) => p.id !== id);
    return plan.map((p) =>
      p.id !== id
        ? p
        : {
            ...p,
            ...(input.status === 'completed' || input.status === 'in_progress' || input.status === 'pending' ? { status: input.status } : {}),
            ...(typeof input.subject === 'string' ? { content: input.subject } : {}),
          },
    );
  }
  return plan;
}

const PLAN_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate']);
export const isPlanTool = (name: string) => PLAN_TOOLS.has(name);

/** A short, plain label for a tool step ("Editing web/Chat.tsx", "Running pnpm test"). */
export function stepLabel(ev: ToolEv): string {
  let input: Record<string, unknown> = {};
  try {
    input = JSON.parse(ev.input);
  } catch {}
  const file = typeof input.file_path === 'string' ? input.file_path.split('/').slice(-2).join('/') : '';
  const desc = typeof input.description === 'string' ? input.description : '';
  switch (ev.name) {
    case 'Bash':
      return desc || `Running ${String(input.command ?? '').split('\n')[0].slice(0, 60)}`;
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit':
      return file ? `Editing ${file}` : 'Editing files';
    case 'Read':
      return file ? `Reading ${file}` : 'Reading files';
    case 'Grep':
    case 'Glob':
      return 'Searching the code';
    case 'WebSearch':
    case 'WebFetch':
      return 'Looking things up on the web';
    case 'Agent':
    case 'Task':
      return desc ? `Subagent: ${desc}` : 'Running a subagent';
    default: {
      const m = ev.name.match(/^mcp__([^_]+(?:-[^_]+)*)__(.+)$/);
      if (m) return `${m[2].replace(/[_-]/g, ' ')} (${m[1].replace(/^browser.*$/, 'browser')})`;
      return ev.name;
    }
  }
}

/** The Now line from the plan (its item in progress, "step n of m") or else the last step. */
export function nowOf(plan: PlanItem[] | null, last: ToolEv | null): Now | null {
  if (plan?.length) {
    const i = plan.findIndex((p) => p.status === 'in_progress');
    if (i >= 0) return { text: (plan[i].activeForm || plan[i].content).slice(0, 120), step: i + 1, of: plan.length };
  }
  if (last) {
    const done = plan?.filter((p) => p.status === 'completed').length;
    return { text: stepLabel(last).slice(0, 120), ...(plan?.length ? { step: Math.min((done ?? 0) + 1, plan.length), of: plan.length } : {}) };
  }
  return null;
}

/** The open to-dos of the newest done card. */
export function openTodosOf(events: ChatEvent[]): { i: number; text: string; due?: string; remind?: number[]; group?: string; agentTask?: string }[] {
  const done = events.findLast((e): e is Extract<ChatEvent, { kind: 'done' }> => e.kind === 'done' && !(e as { hidden?: boolean }).hidden);
  return (done?.todos ?? []).flatMap((t, i) => (t.done ? [] : [{ i, text: t.text, ...(t.due ? { due: t.due } : {}), ...(t.remind?.length ? { remind: t.remind } : {}), ...(t.group ? { group: t.group } : {}), ...(t.agentTask ? { agentTask: t.agentTask } : {}) }]));
}

/** The ticked to-dos of the newest done card, with when they were ticked (`at`, 0 when it is not known), so a
 *  misclick can be undone from "Your to-dos" › Done. */
export function doneTodosOf(events: ChatEvent[]): { i: number; text: string; at: number }[] {
  const done = events.findLast((e): e is Extract<ChatEvent, { kind: 'done' }> => e.kind === 'done' && !(e as { hidden?: boolean }).hidden);
  return (done?.todos ?? []).flatMap((t, i) => (t.done ? [{ i, text: t.text, at: t.doneAt ?? 0 }] : []));
}
