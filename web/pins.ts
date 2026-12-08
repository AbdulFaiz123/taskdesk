// Pinned tasks (like Claude desktop's pinned sessions): the `pin` action sets `Task.pinned`; the sidebar shows them in a
// Pinned group on top of every list but Archive, oldest pin first, and leaves them out below. Pure, tested in pins.test.ts.

export type Pinnable = { id: string; pinned?: number | null; status?: string };

/** Whether a task shows in the Pinned group (an archived task goes back to Archive, its pin kept for unarchive). */
export function isPinned(t: Pinnable): boolean {
  return !!t.pinned && t.status !== 'archived';
}

/** A tab's rows with the Pinned group on top: every pinned task (from `all`, whatever its list), then the tab's other
 *  rows in their order. Archive shows as it is. */
export function withPins<T extends Pinnable>(rows: T[], all: T[], archive: boolean): T[] {
  if (archive) return rows;
  const pins = all.filter(isPinned).sort((a, b) => (a.pinned ?? 0) - (b.pinned ?? 0));
  if (!pins.length) return rows;
  return [...pins, ...rows.filter((t) => !isPinned(t))];
}

/** Head keys of the two groups the pins add (never a folder's or issue group's name). */
export const PINNED_HEAD = '\u0000pinned';
export const REST_HEAD = '\u0000rest';

/** The sidebar's sections with the Pinned group on top: `rows` already has the pins first (withPins); `sectionize`
 *  sorts the other rows as the person's sidebar setting says. Without pins (or in Archive) it is `sectionize` alone. */
export function pinSections<T extends Pinnable>(
  rows: T[],
  archive: boolean,
  sectionize: (rest: T[]) => { t: T; head: string | null }[],
): { t: T; head: string | null }[] {
  const pins = archive ? [] : rows.filter(isPinned);
  if (!pins.length) return sectionize(rows);
  const rest = sectionize(rows.filter((t) => !isPinned(t)));
  if (rest.length && rest[0].head === null) rest[0] = { ...rest[0], head: REST_HEAD };
  return [...pins.map((t, i) => ({ t, head: i === 0 ? PINNED_HEAD : null })), ...rest];
}
