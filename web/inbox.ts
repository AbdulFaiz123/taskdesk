// The inbox flow (docs/cards.md §3): after a decision in a task, which task opens next. Pure, tested in inbox.test.ts.

/** The task in Needs you that waits longest (oldest updatedAt), never the current one; null when none is left. */
export function upNext<T extends { id: string; updatedAt: number }>(needsYou: T[], currentId: string | null): T | null {
  let best: T | null = null;
  for (const t of needsYou) if (t.id !== currentId && (!best || t.updatedAt < best.updatedAt)) best = t;
  return best;
}

