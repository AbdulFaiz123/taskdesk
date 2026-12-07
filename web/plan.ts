// The agent's step list: Claude Code's built-in TaskCreate/TaskUpdate (TodoWrite in older CLIs), read from the
// task's tool events. One copy for the server (Task.now, server/now.ts) and the web (the steps above the reply box
// and in the details panel). Pure, tested in plan.test.ts.

export type PlanStatus = 'pending' | 'in_progress' | 'completed';
export type PlanItem = { id: string; content: string; activeForm?: string; status: PlanStatus };
/** What these rules read of a chat event. */
export type PlanEvent = { kind: string; name?: string; input?: unknown; result?: unknown; hidden?: unknown };

const PLAN_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate']);
export const isPlanTool = (name: string) => PLAN_TOOLS.has(name);

const statusOf = (s: unknown): PlanStatus | null => (s === 'completed' || s === 'in_progress' || s === 'pending' ? s : null);

/** Applies one tool event to a plan (null: no plan yet). */
export function applyPlan(plan: PlanItem[] | null, ev: PlanEvent): PlanItem[] | null {
  if (ev.kind !== 'tool' || !ev.name || !isPlanTool(ev.name) || ev.hidden) return plan;
  let input: Record<string, unknown>;
  try {
    input = JSON.parse(typeof ev.input === 'string' ? ev.input : '');
  } catch {
    return plan;
  }
  if (ev.name === 'TodoWrite') {
    if (!Array.isArray(input.todos)) return plan;
    return (input.todos as Record<string, unknown>[]).map((t, i) => ({
      id: String(i + 1),
      content: String(t.content ?? ''),
      ...(typeof t.activeForm === 'string' ? { activeForm: t.activeForm } : {}),
      status: statusOf(t.status) ?? 'pending',
    }));
  }
  if (ev.name === 'TaskCreate') {
    // Claude Code numbers the steps of a session 1, 2, 3, … ("Task #3 created"); without the result yet, the next one.
    const last = Math.max(0, ...(plan ?? []).map((p) => Number(p.id) || 0));
    const id = (typeof ev.result === 'string' ? ev.result.match(/#(\d+)/)?.[1] : undefined) ?? String(last + 1);
    // A new list: a new session starts again at #1, and a list that is all done makes room for the next one.
    const fresh = !plan?.length || id === '1' || plan.every((p) => p.status === 'completed');
    const item: PlanItem = {
      id,
      content: String(input.subject ?? input.description ?? '').trim(),
      ...(typeof input.activeForm === 'string' ? { activeForm: input.activeForm } : {}),
      status: 'pending',
    };
    return [...(fresh ? [] : plan!.filter((p) => p.id !== id)), item];
  }
  if (!plan) return plan;
  const id = String(input.taskId ?? '');
  if (input.status === 'deleted') return plan.filter((p) => p.id !== id);
  const status = statusOf(input.status);
  return plan.map((p) =>
    p.id !== id
      ? p
      : {
          ...p,
          ...(status ? { status } : {}),
          ...(typeof input.subject === 'string' && input.subject.trim() ? { content: input.subject.trim() } : {}),
          ...(typeof input.activeForm === 'string' ? { activeForm: input.activeForm } : {}),
        },
  );
}

/** The current step list of a chat (null: none). */
export function planOf(events: readonly PlanEvent[]): PlanItem[] | null {
  let plan: PlanItem[] | null = null;
  for (const ev of events) plan = applyPlan(plan, ev);
  return plan?.length ? plan : null;
}

/** Steps show only when they help: two or more. */
export const showPlan = (plan: PlanItem[] | null): plan is PlanItem[] => !!plan && plan.length >= 2;

/** The step in progress (else the first open one) and the counts, for one line. */
export function planHead(plan: PlanItem[]): { done: number; of: number; current: PlanItem | null; index: number } {
  const done = plan.filter((p) => p.status === 'completed').length;
  let index = plan.findIndex((p) => p.status === 'in_progress');
  if (index < 0) index = plan.findIndex((p) => p.status !== 'completed');
  return { done, of: plan.length, current: index >= 0 ? plan[index] : null, index };
}

/** The words of a step: what it does right now while in progress (activeForm), else its name. */
export const stepText = (p: PlanItem) => (p.status === 'in_progress' && p.activeForm ? p.activeForm : p.content);
