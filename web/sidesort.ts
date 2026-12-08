// How the sidebar lists tasks (the filter menu next to Needs you / Working / Archive, web/SideSort.tsx): one list
// (the default), by group (Personal and the companies of the To-dos page) or by the person's own folders.
// Pure, tested in web/sidesort.test.ts.
import type { Sidebar } from './api.ts';

export const DEFAULT_SIDEBAR: Sidebar = { sort: 'list', folders: [], taskFolders: {} };
/** The heading of the tasks in no folder of the person's own. */
export const NO_FOLDER = 'No folder';
/** The heading of the tasks in none of the groups. */
export const NO_GROUP = 'No group';

/** The list in its sections: rows in the order of the sections, each section keeps the list's own order. `head` is
 *  set on a section's first row. One list (or only one section) has no headings. */
export function sectionize<T extends { id: string }>(
  list: T[],
  sidebar: Sidebar,
  groupOf: (t: T) => string,
  groupNames: string[],
): { t: T; head: string | null }[] {
  let order: string[];
  let sectionOf: (t: T) => string;
  if (sidebar.sort === 'groups' && groupNames.length > 1) {
    order = groupNames;
    sectionOf = groupOf;
  } else if (sidebar.sort === 'folders' && sidebar.folders.length) {
    order = [...sidebar.folders, NO_FOLDER];
    sectionOf = (t) => (sidebar.folders.includes(sidebar.taskFolders[t.id]) ? sidebar.taskFolders[t.id] : NO_FOLDER);
  } else return list.map((t) => ({ t, head: null }));
  const rank = (t: T) => {
    const i = order.indexOf(sectionOf(t));
    return i < 0 ? order.length : i;
  };
  const sorted = list.map((t, i) => ({ t, i, r: rank(t) })).sort((a, b) => a.r - b.r || a.i - b.i);
  const shown = new Set(sorted.map((x) => x.r));
  if (shown.size < 2 && sidebar.sort === 'groups') return list.map((t) => ({ t, head: null }));
  return sorted.map((x, k) => ({ t: x.t, head: k === 0 || sorted[k - 1].r !== x.r ? (order[x.r] ?? (sidebar.sort === 'groups' ? NO_GROUP : NO_FOLDER)) : null }));
}

/** Puts a task into a folder (null: out of any folder). */
export function moveToFolder(sidebar: Sidebar, taskId: string, folder: string | null): Sidebar {
  const taskFolders = { ...sidebar.taskFolders };
  if (folder && sidebar.folders.includes(folder)) taskFolders[taskId] = folder;
  else delete taskFolders[taskId];
  return { ...sidebar, taskFolders };
}

/** Adds a folder (trimmed, no duplicate); the list shows folders as soon as there is one. */
export function addFolder(sidebar: Sidebar, name: string): Sidebar {
  const n = name.trim().slice(0, 40);
  if (!n || n === NO_FOLDER || sidebar.folders.includes(n)) return sidebar;
  return { ...sidebar, folders: [...sidebar.folders, n] };
}

/** Removes a folder; its tasks go back to No folder. */
export function removeFolder(sidebar: Sidebar, name: string): Sidebar {
  const taskFolders = Object.fromEntries(Object.entries(sidebar.taskFolders).filter(([, f]) => f !== name));
  return { ...sidebar, folders: sidebar.folders.filter((f) => f !== name), taskFolders };
}
