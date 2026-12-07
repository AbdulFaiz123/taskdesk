// Keeping the app's task list in step with the service (App.tsx). Live `task` messages over the WebSocket keep it
// current; a full load of `/api/tasks` puts it right again after a reconnect, every minute and when the window comes
// back. Without it, one load that failed (or a message that never came) left the list wrong until a restart of the
// app: tasks missing from Needs you, a finished task still under Working. Pure, tested in tasksync.test.ts.

type Synced = { id: string; createdAt: number; updatedAt: number };

/**
 * The list after a full load that was asked for at `askedAt`. The loaded list wins, except where a live message
 * came while the load ran: a task changed after it (newer `updatedAt`) keeps the live copy, and a task created after
 * `askedAt` that the load does not have yet stays.
 */
export function mergeLoaded<T extends Synced>(live: T[], loaded: T[], askedAt: number): T[] {
  const byId = new Map(live.map((t) => [t.id, t]));
  const ids = new Set(loaded.map((t) => t.id));
  const fresh = live.filter((t) => !ids.has(t.id) && t.createdAt >= askedAt);
  const merged = loaded.map((t) => {
    const l = byId.get(t.id);
    return l && l.updatedAt > t.updatedAt ? l : t;
  });
  return fresh.length ? [...fresh, ...merged] : merged;
}

/** How long to wait before the next try of a full load that failed: 1 s, 2 s, 4 s … at most 30 s. */
export const loadRetryMs = (attempt: number) => Math.min(30_000, 1000 * 2 ** Math.max(0, attempt));

/** A full load while connected, also when no message was missed: cheap insurance against a lost one. */
export const RESYNC_MS = 60_000;
