// ⌘F in a task: find text in its chat. Pure parts (tested in find.test.ts); the bar is ChatFind.tsx.

/** The event App sends on ⌘F (or Ctrl+F) while a task is open. */
export const OPEN_FIND = "taskdesk:find";

/** Where `query` occurs in `text`: start offsets, case-insensitive, no overlaps. An empty query finds nothing. */
export function matchesIn(text: string, query: string): number[] {
  const q = query.toLocaleLowerCase();
  if (!q.trim()) return [];
  const t = text.toLocaleLowerCase();
  // Lower-casing can change the length of some characters (e.g. "İ"); then offsets would point to the wrong place.
  if (t.length !== text.length) return plainMatches(text, query);
  const out: number[] = [];
  for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + q.length)) out.push(i);
  return out;
}

function plainMatches(text: string, query: string): number[] {
  const out: number[] = [];
  for (let i = text.indexOf(query); i >= 0; i = text.indexOf(query, i + query.length)) out.push(i);
  return out;
}

/** The next match index after a step (↵ = +1, ⇧↵ = -1), wrapping around; -1 when there is none. */
export function stepMatch(current: number, count: number, step: 1 | -1): number {
  if (count <= 0) return -1;
  if (current < 0) return step === 1 ? 0 : count - 1;
  return (current + step + count) % count;
}

/** The counter text: "3 of 12", "No results", or nothing while the field is empty. */
export function findCount(current: number, count: number, query: string): string {
  if (!query.trim()) return "";
  if (count === 0) return "No results";
  return `${current + 1} of ${count}`;
}
