// One scheduled job added to a task: the `schedule` tool of an agent (tools.ts) and the New task screen's Repeat
// (POST /api/tasks with `repeat`, routes/tasks.ts) both go through `addJob`, so both keep the same rules.
import { randomUUID } from 'node:crypto';
import { type By, activity } from './activity.ts';
import { nameJobs, nextCron } from './runner.ts';
import { GATE_MIN_GAP, minGap } from './schedgate.ts';
import { getTask, updateTask } from './store.ts';

/** A cron that fires on one date only (a fixed day of the month in a fixed month): a one-off timer, not a recurring run. */
export const isOneDateCron = (cron: string) => {
  const f = cron.trim().split(/\s+/);
  return f.length === 5 && /^\d+$/.test(f[2]) && /^\d+$/.test(f[3]);
};

export type CronCheck = { ok: true; cron: string; next: number } | { ok: false; why: 'invalid' | 'one-date' | 'often'; gap?: number };

/** The rules every new job's cron meets: valid, recurring, and at most once an hour unless it has a gate. */
export function checkCron(raw: string, gate?: string): CronCheck {
  const cron = raw.trim().replace(/\s+/g, ' ');
  const next = nextCron(cron, Date.now());
  if (next === null) return { ok: false, why: 'invalid' };
  if (isOneDateCron(cron)) return { ok: false, why: 'one-date' };
  const gap = minGap(cron, nextCron);
  if (!gate && gap !== null && gap < GATE_MIN_GAP) return { ok: false, why: 'often', gap };
  return { ok: true, cron, next };
}

export type JobArgs = {
  cron: string;
  prompt: string;
  gate?: string;
  /** default true: each run is a new short session */
  fresh?: boolean;
  /** fresh runs: the connectors the run gets; null: every connector of the task (a job a person set up) */
  connectors?: string[] | null;
  model?: string;
  title?: string;
  about?: string;
  /** who set it up, for the activity row (activity.ts byOf) */
  by?: By;
};

/** Adds (or, for the same cron, replaces) a job of the task. The cron must have passed `checkCron`. */
export function addJob(taskId: string, args: JobArgs) {
  const next = nextCron(args.cron, Date.now())!;
  const t = getTask(taskId);
  const old = t?.workflow?.jobs.find((j) => j.cron === args.cron);
  const jobs = (t?.workflow?.jobs ?? []).filter((j) => j.cron !== args.cron);
  const gate = args.gate?.trim() || undefined;
  const model = args.model?.trim() || undefined;
  const title = args.title?.trim().slice(0, 48) || (old?.prompt === args.prompt ? old?.title : undefined);
  const about = args.about?.replace(/\s+/g, ' ').trim().slice(0, 200) || old?.about;
  const fresh = args.fresh !== false;
  const connectors = fresh && args.connectors ? args.connectors : null;
  // The same cron again: the same job (its id names its state file), resumed if it was paused.
  jobs.push({ id: old?.id ?? randomUUID().slice(0, 8), cron: args.cron, prompt: args.prompt, ...(title ? { title } : {}), ...(about ? { about } : {}), ...(old?.last ? { last: old.last } : {}), nextRunAt: next, ...(gate ? { gate } : {}), ...(fresh ? { fresh: true } : {}), ...(model ? { model } : {}), ...(connectors ? { connectors } : {}) });
  updateTask(taskId, { workflow: { jobs } });
  if (!title) void nameJobs(taskId).catch(() => {});
  const extras = [gate && 'with a gate', fresh && 'fresh sessions', connectors && (connectors.length ? `connectors: ${connectors.join(', ')}` : 'no connectors'), model].filter(Boolean).join(', ');
  activity(taskId, 'schedule', `${old?.paused ? 'Resumed' : 'Scheduled'} ${args.cron}${extras ? ` (${extras})` : ''}, next run ${new Date(next).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`, args.by ? { by: args.by } : undefined);
  return { next, fresh, connectors, task: t };
}
