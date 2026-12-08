// Instant UI: an action changes the task on screen at once; the service gets it in the background.
// The local change stays on top of the service's list until the service shows it (or after 15 s, or when the call fails).
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isViewOnly, VIEW_ONLY, type ChatEvent, type Task, type VoiceMeta } from "./api.ts";
import { afterPrevious } from "./sendorder.ts";

export type TaskPatch = Partial<Pick<Task, "status" | "pending" | "remindAt" | "busy" | "title" | "workflow" | "archivedAt">> & { deleted?: true };
type Local = { patch: TaskPatch; at: number; seq: number };

const KEEP_MS = 15_000;

/** The local change and what an action does on the service (server/index.ts), in one place. */
export const patches = {
  archive: (): TaskPatch => ({ status: "archived", pending: null, remindAt: null, archivedAt: Date.now() }),
  unarchive: (): TaskPatch => ({ status: "input", pending: "reply", remindAt: null }),
  remind: (t: Task, until: number): TaskPatch => ({ remindAt: until, ...(t.status === "archived" ? { status: "input" } : {}) }),
  unremind: (): TaskPatch => ({ remindAt: null }),
  stop: (): TaskPatch => ({ busy: false, status: "input", pending: "stopped" }),
  resume: (): TaskPatch => ({ status: "working", pending: null }),
  unschedule: (): TaskPatch => ({ workflow: null }),
  rename: (title: string): TaskPatch => ({ title: title.slice(0, 90) }),
  reply: (mode: "wait" | "continue"): TaskPatch =>
    mode === "continue" ? { status: "working", pending: null, remindAt: null } : { status: "input", pending: "reply", remindAt: null },
  delete: (): TaskPatch => ({ deleted: true }),
};

/** The service shows the change: the local copy can go. busy is not compared (the service sets it when the turn starts). */
function shows(t: Task | undefined, p: TaskPatch): boolean {
  if (p.deleted) return !t;
  if (!t) return true;
  if (p.status !== undefined && t.status !== p.status) return false;
  if (p.pending !== undefined && t.pending !== p.pending) return false;
  if (p.remindAt !== undefined && (t.remindAt ?? null) !== (p.remindAt ?? null)) return false;
  if (p.title !== undefined && t.title !== p.title) return false;
  if (p.workflow !== undefined && !!t.workflow?.jobs.length !== !!p.workflow?.jobs.length) return false;
  return true;
}

export function useOptimisticTasks(server: Task[]) {
  const [local, setLocal] = useState<Record<string, Local>>({});
  // New tasks the service does not list yet (a new task shows at once; its create call runs in the background).
  const [added, setAdded] = useState<Task[]>([]);
  const seq = useRef(0);
  useEffect(() => {
    setAdded((list) => (list.some((t) => server.some((s) => s.id === t.id)) ? list.filter((t) => !server.some((s) => s.id === t.id)) : list));
  }, [server]);

  // Drop local changes the service shows, and old ones.
  useEffect(() => {
    setLocal((all) => {
      const now = Date.now();
      let changed = false;
      const next = { ...all };
      for (const [id, l] of Object.entries(all)) {
        if (now - l.at > KEEP_MS || shows(server.find((t) => t.id === id), l.patch)) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : all;
    });
  }, [server]);
  useEffect(() => {
    const ids = Object.keys(local);
    if (!ids.length) return;
    const t = setTimeout(() => setLocal((all) => Object.fromEntries(Object.entries(all).filter(([, l]) => Date.now() - l.at <= KEEP_MS))), KEEP_MS + 100);
    return () => clearTimeout(t);
  }, [local]);

  const tasks = useMemo(() => {
    const fresh = added.filter((t) => !server.some((s) => s.id === t.id));
    if (!Object.keys(local).length) return fresh.length ? [...fresh, ...server] : server;
    const out: Task[] = [...fresh];
    for (const t of server) {
      const l = local[t.id];
      if (!l) out.push(t);
      else if (!l.patch.deleted) {
        const { deleted: _, ...p } = l.patch;
        out.push({ ...t, ...p, remindAt: "remindAt" in p ? p.remindAt : t.remindAt, updatedAt: Math.max(t.updatedAt, l.at) } as Task);
      }
    }
    return out;
  }, [server, local, added]);

  /** Show the change now, run the call in the background; a failed call takes the change back and throws. */
  const mutate = useCallback(async <T,>(id: string, patch: TaskPatch, call: () => Promise<T>): Promise<T> => {
    if (isViewOnly()) throw new Error(VIEW_ONLY);
    const mine = ++seq.current;
    setLocal((all) => ({ ...all, [id]: { patch: { ...all[id]?.patch, ...patch }, at: Date.now(), seq: mine } }));
    try {
      return await call();
    } catch (e) {
      setLocal((all) => {
        if (all[id]?.seq !== mine) return all;
        const next = { ...all };
        delete next[id];
        return next;
      });
      throw e;
    }
  }, []);

  /** Show a new task now, create it in the background; a failed call takes it out again and throws. */
  const add = useCallback(async (task: Task, call: () => Promise<Task>): Promise<Task> => {
    if (isViewOnly()) throw new Error(VIEW_ONLY);
    setAdded((list) => [task, ...list.filter((t) => t.id !== task.id)]);
    try {
      return await call();
    } catch (e) {
      setAdded((list) => list.filter((t) => t.id !== task.id));
      throw e;
    }
  }, []);

  return { tasks, mutate, add };
}

/** A task the agent stopped on (the person's Stop, or an error it could not get past): Resume (X) lets it go on. */
export const canResume = (t: Pick<Task, "busy" | "status" | "pending">): boolean =>
  !t.busy && t.status === "input" && (t.pending === "error" || t.pending === "stopped");

/** Task actions for parts of the UI below App (the chat header, the stop buttons). */
export const TaskActions = createContext<{ stop: (t: Task) => unknown; resume: (t: Task) => unknown; rename: (t: Task, title: string) => unknown }>({
  stop: () => {},
  resume: () => {},
  rename: () => {},
});

// ---- Instant chat: a sent message, an answered card and a ticked to-do show at once ----

type LocalMsg = { ev: Extract<ChatEvent, { kind: "user" }>; seen: Set<string> };
/** A change to one event, shown until the service's copy of that event changes (or after KEEP_MS). */
type LocalPatch = { patch: Record<string, unknown>; base: string; at: number; seq: number };
type LocalChat = { msgs: LocalMsg[]; patches: Record<string, LocalPatch> };

/** The service's copy of a local message: a new event (not there when it was sent) from the person with the same text. */
const isEcho = (e: ChatEvent, l: LocalMsg) =>
  // A voice message: the first new voice event (its text changes once the transcript is ready).
  l.ev.voice ? e.kind === "user" && !!e.voice && !l.seen.has(e.id) :
  e.kind === "user" &&
  e.by === "person" &&
  (e.text === l.ev.text || e.text.startsWith(`${l.ev.text}\n\nAttached files`) || e.text.startsWith(`${l.ev.text}\n\nElements picked in the preview`)) &&
  !l.seen.has(e.id);

const empty = (l: LocalChat) => !l.msgs.length && !Object.keys(l.patches).length;

/**
 * A message I send shows in the chat at once (marked `local` until the service has it); a change I make to a card
 * (answered, a to-do ticked) shows at once too. The service's events replace them as they come; a failed call takes
 * them back.
 */
export function useOptimisticEvents(server: Record<string, ChatEvent[]>) {
  const [local, setLocal] = useState<Record<string, LocalChat>>({});
  const seq = useRef(0);
  // One task's sends go one after the other (like WhatsApp): a text typed while a voice message or files still
  // upload reaches the service after them, so the chat's order is the order things were sent.
  const chains = useRef(new Map<string, Promise<unknown>>());
  const serverRef = useRef(server);
  serverRef.current = server;

  // Drop what the service shows now: echoed messages, events the service changed since, old changes.
  useEffect(() => {
    setLocal((all) => {
      let changed = false;
      const next: Record<string, LocalChat> = {};
      for (const [id, l] of Object.entries(all)) {
        const evs = server[id] ?? [];
        const msgs = l.msgs.filter((m) => !evs.some((e) => isEcho(e, m)));
        const patches = Object.fromEntries(
          Object.entries(l.patches).filter(([evId, p]) => {
            const ev = evs.find((e) => e.id === evId);
            return !!ev && JSON.stringify(ev) === p.base && Date.now() - p.at <= KEEP_MS;
          }),
        );
        if (msgs.length !== l.msgs.length || Object.keys(patches).length !== Object.keys(l.patches).length) changed = true;
        const n = { msgs, patches };
        if (!empty(n)) next[id] = n;
      }
      return changed ? next : all;
    });
  }, [server]);
  // Old changes go also when no event comes.
  useEffect(() => {
    if (!Object.keys(local).length) return;
    const t = setTimeout(() => setLocal((all) => ({ ...all })), KEEP_MS + 100);
    return () => clearTimeout(t);
  }, [local]);

  const events = useMemo(() => {
    if (!Object.keys(local).length) return server;
    const out = { ...server };
    for (const [id, l] of Object.entries(local)) {
      const evs = server[id];
      if (!evs) continue;
      const patched = Object.keys(l.patches).length
        ? evs.map((e) => {
            const p = l.patches[e.id];
            return p && Date.now() - p.at <= KEEP_MS ? ({ ...e, ...p.patch } as ChatEvent) : e;
          })
        : evs;
      out[id] = l.msgs.length ? [...patched, ...l.msgs.map((m) => m.ev)] : patched;
    }
    return out;
  }, [server, local]);

  /** Show a change to one event now, run the call in the background; a failed call takes it back and throws. */
  const patch = useCallback(async <T,>(taskId: string, evId: string, change: Record<string, unknown>, call: () => Promise<T>): Promise<T> => {
    if (isViewOnly()) throw new Error(VIEW_ONLY);
    const ev = serverRef.current[taskId]?.find((e) => e.id === evId);
    const mine = ++seq.current;
    if (ev)
      setLocal((all) => {
        const l = all[taskId] ?? { msgs: [], patches: {} };
        const before = l.patches[evId];
        // A second change to the same event before the service answered: both stay until the service's copy changes.
        const p: LocalPatch = { patch: { ...before?.patch, ...change }, base: before?.base ?? JSON.stringify(ev), at: Date.now(), seq: mine };
        return { ...all, [taskId]: { ...l, patches: { ...l.patches, [evId]: p } } };
      });
    try {
      return await call();
    } catch (e) {
      setLocal((all) => {
        const l = all[taskId];
        if (l?.patches[evId]?.seq !== mine) return all;
        const patches = { ...l.patches };
        delete patches[evId];
        return { ...all, [taskId]: { ...l, patches } };
      });
      throw e;
    }
  }, []);

  /** Show the message (and the card as answered) now, send it in the background; a failed send takes both back and throws. */
  const send = useCallback(
    async <T,>(taskId: string, text: string, mode: "wait" | "continue", askId: string | undefined, call: () => Promise<T>, voice?: VoiceMeta): Promise<T> => {
      if (isViewOnly()) throw new Error(VIEW_ONLY);
      const id = `local-${++seq.current}`;
      const msg: LocalMsg = {
        ev: { id, at: Date.now(), kind: "user", text, by: "person", mode, local: true, ...(voice ? { voice } : {}) },
        seen: new Set((serverRef.current[taskId] ?? []).map((e) => e.id)),
      };
      setLocal((all) => {
        const l = all[taskId] ?? { msgs: [], patches: {} };
        return { ...all, [taskId]: { ...l, msgs: [...l.msgs, msg] } };
      });
      const withAnswer = askId ? () => patch(taskId, askId, { answered: true }, call) : call;
      const run = afterPrevious(chains.current.get(taskId), withAnswer);
      chains.current.set(taskId, run);
      void run.then(
        () => chains.current.get(taskId) === run && chains.current.delete(taskId),
        () => chains.current.get(taskId) === run && chains.current.delete(taskId),
      );
      try {
        return await run;
      } catch (e) {
        setLocal((all) => {
          const l = all[taskId];
          if (!l) return all;
          return { ...all, [taskId]: { ...l, msgs: l.msgs.filter((m) => m.ev.id !== id) } };
        });
        throw e;
      }
    },
    [patch],
  );

  return { events, send, patch };
}
