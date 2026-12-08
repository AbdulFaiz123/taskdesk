// The details panel's movable sections: their order and which are folded, kept per device (local storage).
// Pure rules here; Panel.tsx draws them.

export const SECTIONS = ['work', 'linear', 'outputs', 'context', 'env'] as const;
export type SectionId = (typeof SECTIONS)[number];

const ORDER_KEY = 'panel:order';
const FOLD_KEY = 'panel:folded';

const known = (id: string): id is SectionId => (SECTIONS as readonly string[]).includes(id);

/** The saved order, without unknown or repeated ids; a section the save does not name goes to its default place. */
export function orderOf(saved: readonly string[] | null | undefined): SectionId[] {
  const out: SectionId[] = [];
  for (const id of saved ?? []) if (known(id) && !out.includes(id)) out.push(id);
  for (const id of SECTIONS) {
    if (out.includes(id)) continue;
    // Right after the section that comes before it by default (or first).
    const before = SECTIONS.slice(0, SECTIONS.indexOf(id)).reverse().find((b) => out.includes(b));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
  }
  return out;
}

/** Moves a section in front of `target` (null: to the end). */
export function moveTo(order: readonly SectionId[], id: SectionId, target: SectionId | null): SectionId[] {
  if (id === target) return [...order];
  const out = order.filter((s) => s !== id);
  const at = target ? out.indexOf(target) : -1;
  out.splice(at < 0 ? out.length : at, 0, id);
  return out;
}

/** Moves a section up (-1) or down (+1) past the next shown one; hidden (empty) sections do not count. */
export function moveBy(order: readonly SectionId[], id: SectionId, delta: -1 | 1, shown: readonly SectionId[] = order): SectionId[] {
  const vis = order.filter((s) => shown.includes(s));
  const i = vis.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= vis.length) return [...order];
  return moveTo(order, id, delta < 0 ? vis[j] : (vis[j + 1] ?? null));
}

export function toggleFold(folded: readonly SectionId[], id: SectionId): SectionId[] {
  return folded.includes(id) ? folded.filter((s) => s !== id) : [...folded, id];
}

const read = (key: string): string[] | null => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null;
  } catch {
    return null;
  }
};
const write = (key: string, v: readonly string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // Private mode or full storage: the order lasts for this page only.
  }
};

export const loadOrder = () => orderOf(read(ORDER_KEY));
export const saveOrder = (o: readonly SectionId[]) => write(ORDER_KEY, o);
export const loadFolded = () => (read(FOLD_KEY) ?? []).filter(known);
export const saveFolded = (f: readonly SectionId[]) => write(FOLD_KEY, f);

/** Share of the window the session uses, 0–100, rounded; null without a number. */
export function contextPct(used: number | undefined, window: number): number | null {
  if (!used || used <= 0 || window <= 0) return null;
  return Math.min(100, Math.round((used / window) * 100));
}
