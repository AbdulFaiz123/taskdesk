/** Back and forward between the places the person visited (like Claude's ‹ › next to the sidebar button):
 *  an open task, or a page with an address (Settings, To-dos, …). Pure; App records every change of the open
 *  task or page and moves through the list with ⌘[ / ⌘] and the two buttons top left. */

export type NavPlace = { task: string | null; page: string };

export type NavStack = { list: NavPlace[]; at: number };

/** How many places the list keeps; the oldest go first. */
export const NAV_MAX = 50;

export const emptyNav: NavStack = { list: [], at: -1 };

const same = (a: NavPlace, b: NavPlace) => a.task === b.task && a.page === b.page;

/** A new place: it drops what lay ahead (like a browser) and is never twice in a row. */
export function visit(s: NavStack, p: NavPlace): NavStack {
  const cur = s.list[s.at];
  if (cur && same(cur, p)) return s;
  const list = [...s.list.slice(0, s.at + 1), p].slice(-NAV_MAX);
  return { list, at: list.length - 1 };
}

export const canBack = (s: NavStack) => s.at > 0;
export const canForward = (s: NavStack) => s.at >= 0 && s.at < s.list.length - 1;

/** One step back or forward, skipping places that are gone (a deleted task). */
export function step(s: NavStack, dir: -1 | 1, alive: (p: NavPlace) => boolean = () => true): { stack: NavStack; place: NavPlace } | null {
  for (let i = s.at + dir; i >= 0 && i < s.list.length; i += dir) {
    if (alive(s.list[i])) return { stack: { list: s.list, at: i }, place: s.list[i] };
  }
  return null;
}
