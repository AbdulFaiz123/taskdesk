// "[image #2]" in a message's text names the second image attached to it, like Conductor's image chips. The composer
// puts the label in at the cursor when an image is added; the file list after the text says which file it is
// ("- /path/x.png (image #2)"), so the agent knows exactly which image the text means. Pure, tested.

export const imageRef = (n: number) => `[image #${n}]`;
const REF = /\[image #(\d+)\]/g;

/** The text with the label of image `n` put in at `at` (spaces around it where needed); `caret` is right after it. */
export function insertRef(text: string, at: number, n: number): { text: string; caret: number } {
  const i = Math.max(0, Math.min(at, text.length));
  const before = text.slice(0, i);
  const after = text.slice(i);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const tail = after.startsWith(' ') ? '' : ' ';
  const put = `${lead}${imageRef(n)}${tail}`;
  return { text: before + put + after, caret: before.length + put.length };
}

/** The text after image `n` was removed: its label goes (with one space after it), later labels move down by one. */
export function dropRef(text: string, n: number): string {
  return text
    .replace(new RegExp(`\\[image #${n}\\] ?`, 'g'), '')
    .replace(REF, (all, k: string) => (Number(k) > n ? imageRef(Number(k) - 1) : all));
}

/** One line of the file list: the path, and for an image its label. */
export const fileLine = (path: string, n?: number) => `- ${path}${n ? ` (image #${n})` : ''}`;

/** A line of the file list read back: the path and the image number when it has one. */
export function parseFileLine(line: string): { path: string; n?: number } {
  const l = line.trim().replace(/^- /, '').trim();
  const m = /^(.*\S)\s+\(image #(\d+)\)$/.exec(l);
  return m ? { path: m[1], n: Number(m[2]) } : { path: l };
}

/** The text split into plain parts and image labels, for showing the labels as chips. */
export function refParts(text: string): Array<string | { n: number }> {
  const out: Array<string | { n: number }> = [];
  let last = 0;
  for (const m of text.matchAll(REF)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ n: Number(m[1]) });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Backspace (`back`) or Delete right next to a label removes the whole label, like a chip; null: a normal key press. */
export function deleteRef(text: string, caret: number, back: boolean): { text: string; caret: number } | null {
  if (back) {
    const m = /\[image #\d+\]$/.exec(text.slice(0, caret));
    return m ? { text: text.slice(0, m.index) + text.slice(caret), caret: m.index } : null;
  }
  const m = /^\[image #\d+\]/.exec(text.slice(caret));
  return m ? { text: text.slice(0, caret) + text.slice(caret + m[0].length), caret } : null;
}
