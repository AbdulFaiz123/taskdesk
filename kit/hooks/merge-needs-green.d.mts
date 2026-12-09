// Types of merge-needs-green.mjs for the server (loophooks.ts runs its Bot level rule for the agent loop).
export type HookCall = { tool_name?: string; tool_input?: Record<string, unknown>; cwd?: string };
export function mergeTarget(call: HookCall): { target: string; repo: string | null } | null;
export const DEPLOY: RegExp;
export function levelBlock(call: HookCall, level: string | number | null | undefined): string | null;
export const MAC_BUILD: string;
export function verdict(checks: { name: string; bucket: string }[]): string | null;
