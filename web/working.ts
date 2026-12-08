/** The working line's text (like Claude Code's): while the agent works, the line takes turns every few seconds
 *  between what it does right now (the task's Now line, informative) and a short friendly word. Pure; tested in
 *  working.test.ts. */

export const WORKING_WORDS = [
  "Thinking",
  "Pondering",
  "Connecting the dots",
  "Tinkering",
  "Mulling it over",
  "Untangling",
  "Brewing",
  "Puzzling it out",
  "Sketching",
  "Polishing",
  "Noodling",
  "Piecing it together",
  "Crunching",
  "Weighing options",
];

/** How long one text stays. */
export const WORKING_SLOT_MS = 4500;

const hash = (s: string) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
};

/** The text for this moment of a turn. `seed`: stays the same for one turn (task id + turn start), so two tasks do not
 *  show the same word at once and a reload keeps the order. `now`: the Now line's text, when there is one. */
export function workingText(seed: string, elapsedMs: number, now?: string | null): { text: string; info: boolean; slot: number } {
  const slot = Math.max(0, Math.floor(elapsedMs / WORKING_SLOT_MS));
  const info = !!now?.trim() && slot % 2 === 0;
  if (info) return { text: now!.trim(), info, slot };
  const n = now?.trim() ? Math.floor(slot / 2) : slot;
  return { text: WORKING_WORDS[(hash(seed) + n) % WORKING_WORDS.length], info, slot };
}
