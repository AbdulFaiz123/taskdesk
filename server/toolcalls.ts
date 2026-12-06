// The taskdesk tools a task's agent called (set_title, schedule, ui, …). The chat hides them (runner.ts skips
// `mcp__taskdesk__*` tool rows, and Codex/Antigravity never show them), so without this list the orchestrator reads a
// turn as if they never happened and sends the agent back to "call set_title" it already called. ask_user and
// report_done are not kept: they are events of their own. In memory only, the last few per task: the orchestrator
// judges right after the turn. Pure, tested in toolcalls.test.ts.

export type ToolCall = { at: number; name: string; args: string; failed: boolean };

/** Their own chat events already show these. */
const SHOWN = new Set(['ask_user', 'report_done']);
const KEEP = 30;
const ARGS_MAX = 160;

const calls = new Map<string, ToolCall[]>();

/** Short one-line form of a call's arguments. */
export function argsLine(args: unknown): string {
  let s = '';
  try {
    s = JSON.stringify(args ?? {}) ?? '';
  } catch {
    s = '';
  }
  return s.length > ARGS_MAX ? `${s.slice(0, ARGS_MAX - 1)}…` : s;
}

export function noteToolCall(taskId: string, name: string, args: unknown, failed: boolean, at = Date.now()) {
  if (SHOWN.has(name)) return;
  const list = calls.get(taskId) ?? [];
  list.push({ at, name, args: argsLine(args), failed });
  if (list.length > KEEP) list.splice(0, list.length - KEEP);
  calls.set(taskId, list);
}

export function toolCallsOf(taskId: string, since = 0): ToolCall[] {
  return (calls.get(taskId) ?? []).filter((c) => c.at >= since);
}

export function forgetToolCalls(taskId: string) {
  calls.delete(taskId);
}
