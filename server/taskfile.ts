// How tasks.json is written. It is rewritten after every task change (a busy server: dozens of times a minute), so its
// size is the service's CPU: on one server 25 of its 29 MB were the sessions' slash-command lists (`Task.commands`,
// about 34 KB each), copied into 724 tasks although there were only 25 different lists. So a list is kept once: in
// memory every task with the same list shares one array (`intern`), and on disk tasks.json names it by its hash
// (`commandsRef`) while the lists are in task-commands.json, rewritten only when the set of lists changes. An older
// Taskdesk that reads this tasks.json only misses the lists until each task's next session reports them again.
// Pure, tested in taskfile.test.ts.

import crypto from 'node:crypto';

type WithCommands = { commands?: unknown[] | null; commandsRef?: string };

const byKey = new Map<string, unknown[]>();
const keyOf = new WeakMap<unknown[], string>();

/** The one shared array for this list (the same content gives the same array), and its hash. */
export function intern<T>(list: T[]): T[] {
  const known = keyOf.get(list);
  if (known) {
    const had = byKey.get(known);
    if (had) return had as T[];
    byKey.set(known, list); // forgotten by keepOnly while unused, in use again
    return list;
  }
  const key = crypto.createHash('sha1').update(JSON.stringify(list)).digest('base64url').slice(0, 16);
  const had = byKey.get(key);
  if (had) return had as T[];
  byKey.set(key, list);
  keyOf.set(list, key);
  return list;
}

/** What tasks.json and task-commands.json get: tasks with `commandsRef` instead of their list, and the lists in use. */
export function toDisk<T extends WithCommands>(tasks: T[]): { tasks: T[]; commands: Record<string, unknown[]> } {
  const commands: Record<string, unknown[]> = {};
  const out = tasks.map((t) => {
    if (!Array.isArray(t.commands) || !t.commands.length) return t;
    const shared = intern(t.commands);
    t.commands = shared; // a list set past updateTask is hashed once, not at every write
    const ref = keyOf.get(shared)!;
    commands[ref] = shared;
    const { commands: _, ...rest } = t;
    return { ...rest, commandsRef: ref } as T;
  });
  return { tasks: out, commands };
}

/** Tasks as read from disk: each `commandsRef` back to its (shared) list; a list kept inline (an older file) is shared too. */
export function fromDisk<T extends WithCommands>(tasks: T[], commands: Record<string, unknown[]>): T[] {
  for (const t of tasks) {
    if (t.commandsRef) {
      const list = commands[t.commandsRef];
      if (Array.isArray(list)) t.commands = intern(list);
      delete t.commandsRef;
    } else if (Array.isArray(t.commands) && t.commands.length) t.commands = intern(t.commands);
  }
  return tasks;
}

/** A key for the set of lists in use: task-commands.json is written only when it changes. */
export const listsKey = (commands: Record<string, unknown[]>) => Object.keys(commands).sort().join(',');

/** Forgets the lists no task uses any more (an old Claude Code version's), so memory does not grow over months. */
export function keepOnly(commands: Record<string, unknown[]>) {
  for (const key of [...byKey.keys()]) if (!(key in commands)) byKey.delete(key);
}
