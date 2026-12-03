// Server mode: a link the person clicks for a task that runs on the server opens in the server browser (the live
// view), so it has the server's sign-ins and is the page the agent sees. A modified click (⌘, Ctrl, ⇧, ⌥, middle
// button) still opens it on this device. Tasks on the person's Mac keep opening links here.
import type { Task } from './api.ts';

/** The place id of the person's Mac in server mode (server/macplace.ts). */
const MAC_PLACE = 'my-mac';

/** Whether this task's links open in the server browser. */
export function linksInServerBrowser(server: boolean, task: Task | null | undefined, mine: boolean): boolean {
  return server && !!task && mine && task.place !== MAC_PLACE;
}

/** A web address that belongs in the server browser: http(s), not Taskdesk's own pages and files. */
export function serverBrowserUrl(href: string | null | undefined, origin: string): string | null {
  if (!href) return null;
  let u: URL;
  try {
    u = new URL(href, origin);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.origin === origin) return null;
  return u.href;
}

/** A plain left click: a modified one opens on this device as before. */
export const plainClick = (e: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** Opens a link the way a click would (the number keys, the link picker): App routes it. */
export const LINK_EVENT = 'taskdesk:link';
export function openLink(url: string) {
  window.dispatchEvent(new CustomEvent(LINK_EVENT, { detail: url }));
}

/** Server mode: where a link chip opens. The person picks it in a small popup, once, for the session or for good. */
export type LinkHow = 'server' | 'here';
export type LinkRemember = 'once' | 'session' | 'forever';
const CHOICE_KEY = 'taskdesk:link-choice';
const isHow = (v: string | null): v is LinkHow => v === 'server' || v === 'here';

/** The remembered choice: this session first, then the one kept for good. */
export function linkChoice(): LinkHow | null {
  try {
    const s = sessionStorage.getItem(CHOICE_KEY);
    if (isHow(s)) return s;
    const l = localStorage.getItem(CHOICE_KEY);
    return isHow(l) ? l : null;
  } catch {
    return null;
  }
}

export function rememberLinkChoice(how: LinkHow, remember: LinkRemember) {
  try {
    if (remember === 'session') sessionStorage.setItem(CHOICE_KEY, how);
    if (remember === 'forever') {
      localStorage.setItem(CHOICE_KEY, how);
      sessionStorage.removeItem(CHOICE_KEY);
    }
  } catch {
    // storage off: the popup simply asks again
  }
}

export function forgetLinkChoice() {
  try {
    sessionStorage.removeItem(CHOICE_KEY);
    localStorage.removeItem(CHOICE_KEY);
  } catch {
    // nothing kept
  }
}

/** Opens a link where the person chose: the server browser (live view) or a new tab on this device. */
export function openLinkAs(url: string, how: LinkHow) {
  if (how === 'server') window.dispatchEvent(new CustomEvent('taskdesk:browser', { detail: url }));
  else window.open(url, '_blank', 'noreferrer');
}
