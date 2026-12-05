// Multiplayer (a shared server with people.json): who I am, the other people, whose task is whose and what a
// teammate may do. App sets it once /api/me answers; components read it while they render (like mode.ts).
// Single-user (the Mac, or a server without people.json): nothing changes, every helper says "mine" and "allowed".
import type { ChatEvent, KitConnector, Task } from './api.ts';
import { follows, inBotTeam, needsPerson, viewOf, type PeopleTask, type ViewTask } from './view.ts';

export type PersonInfo = { id: string; name: string; color?: string; admin: boolean };
export type Me = { person: string | null; name?: string; admin?: boolean; multiplayer: boolean; people?: PersonInfo[] };

const SINGLE: Me = { person: null, multiplayer: false };
let me: Me = SINGLE;

export function setMe(m: Me | null | undefined) {
  me = m && m.multiplayer && m.person ? { ...m, people: m.people ?? [] } : SINGLE;
}
export const getMe = () => me;
export const isMultiplayer = () => me.multiplayer;
export const myId = () => me.person;
/** Server-wide settings (places, the server's name, "let an agent fix it"): the admin's in multiplayer. */
export const amAdmin = () => !me.multiplayer || me.admin === true;

export const personOf = (id: string | null | undefined): PersonInfo | undefined => (id ? me.people?.find((p) => p.id === id) : undefined);
export const personName = (id: string | null | undefined): string => (id ? (personOf(id)?.name ?? id) : 'the admin');

// A calm colour per person when people.json gives none (stable for the id).
const PALETTE = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#14b8a6', '#ef4444'];
export function personColor(id: string | null | undefined): string {
  const c = personOf(id)?.color;
  if (c && /^#[0-9a-f]{3,8}$/i.test(c)) return c;
  let h = 0;
  for (const ch of id ?? '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
export const initial = (id: string | null | undefined) => (personName(id).trim()[0] ?? '?').toUpperCase();

/** My task (or single-user, where everything is). A task without an owner is the admin's. */
export function isMine(t: Pick<Task, 'owner'>): boolean {
  if (!me.multiplayer) return true;
  return t.owner ? t.owner === me.person : me.admin === true;
}

/** Things only the owner of a task may do (server/authz.ts). Reply, answer, next step, stop and resume are shared. */
export type OwnerAction = 'archive' | 'unarchive' | 'delete' | 'rename' | 'remind' | 'schedule' | 'model' | 'place' | 'command' | 'terminal' | 'open-claude' | 'browser';

export const canDo = (t: Pick<Task, 'owner'> | null | undefined, _action: OwnerAction): boolean => !t || isMine(t);

const VERBS: Record<OwnerAction, string> = {
  archive: 'archive this task',
  unarchive: 'unarchive this task',
  delete: 'delete this task',
  rename: 'rename this task',
  remind: 'set a reminder on this task',
  schedule: 'change the schedule of this task',
  model: 'change the model of this task',
  place: 'move this task',
  command: 'run commands of this task',
  terminal: 'open a terminal of this task',
  'open-claude': 'open this task in Claude Code',
  browser: 'use the browser of this task',
};

/** "Only Alice can archive this task." */
export const onlyText = (t: Pick<Task, 'owner'>, action: OwnerAction) => `Only ${personName(t.owner)} can ${VERBS[action]}.`;

export type Who = 'all' | 'mine' | 'bots';
/** Next filter on the O key: Mine, Bots (only with the person's "Bots as their own tab"), Everyone, Mine. */
export const nextWho = (w: Who, botsTab = false): Who => (w === 'mine' ? (botsTab ? 'bots' : 'all') : w === 'bots' ? 'all' : 'mine');
/**
 * The task list for the filter. Single-user: all. "Everyone": all.
 * Default "Mine": my tasks; a Bot when I am on its team, and in Needs you only when it asks me (view.ts `needsPerson`).
 * With the person's setting `botsTab` (Settings › Behavior) Bots get their own tab:
 * "Mine": tasks I own; a teammate's Bot only in Needs you and only when it asks me.
 * "Bots": the Bots I own or am on the team of (Needs you: only when it asks me).
 */
export const filterTasks = <T extends Pick<Task, 'owner'> & PeopleTask & ViewTask>(tasks: T[], who: Who, botsTab = false): T[] => {
  if (!me.multiplayer || who === 'all') return tasks;
  const p = me.person;
  // Mine also holds the tasks a Bot I manage or am on the team of started (`followers`).
  const mine = (t: T) => isMine(t) || (!!p && follows(t, p));
  if (!botsTab) return tasks.filter((t) => (t.bot && p ? (viewOf(t) === 'input' ? needsPerson(t, p) : inBotTeam(t, p)) : mine(t)));
  if (who === 'bots') return tasks.filter((t) => !!t.bot && (!p || (viewOf(t) === 'input' ? needsPerson(t, p) : inBotTeam(t, p))));
  return tasks.filter((t) => (t.bot && p && viewOf(t) === 'input' ? needsPerson(t, p) : mine(t)));
};
/** A Bot I see in my Bots: mine or one I am on the team of. */
export const myBot = (t: PeopleTask) => !me.multiplayer || !me.person || inBotTeam(t, me.person) || (!t.owner && me.admin === true);

type UserEv = Extract<ChatEvent, { kind: 'user' }>;
const isPersonEv = (e: ChatEvent): e is ChatEvent & UserEv => e.kind === 'user' && e.by === 'person';

/** Who wrote a person's message: its `person`, else (old events) the task's owner. */
export const authorOf = (e: UserEv, task: Pick<Task, 'owner'>): string | undefined => e.person ?? task.owner;

/**
 * Who answered a question card: the first message a person wrote after it. The service marks the card answered
 * when a person replies (to that card or, without a card, the newest); the reply is the next person message.
 */
export function answeredBy(events: ChatEvent[], askId: string, task: Pick<Task, 'owner'>): string | undefined {
  const i = events.findIndex((e) => e.id === askId);
  if (i === -1 || events[i].kind !== 'ask' || !events[i].answered) return undefined;
  for (const e of events.slice(i + 1)) if (isPersonEv(e)) return authorOf(e, task);
  return undefined;
}

/** "you" for me, else the name. */
export const nameOrYou = (id: string | null | undefined) => (id && id === me.person ? 'you' : personName(id));

/**
 * A teammate wrote on one of my tasks (a reply or an answer to its question): the line to tell me, else null.
 * Only in multiplayer, only for my tasks, only for messages a person other than me wrote.
 */
export function teammateNote(ev: ChatEvent, task: Pick<Task, 'owner' | 'title'> | undefined, wasOpenAsk = false): string | null {
  if (!me.multiplayer || !task || !isPersonEv(ev)) return null;
  if (!task.owner || task.owner !== me.person) return null;
  const by = ev.person;
  if (!by || by === me.person) return null;
  return `${personName(by)} ${wasOpenAsk ? 'answered' : 'replied on'} “${task.title}”`;
}

// --- Connectors and accounts (pure helpers for Team.tsx) -------------------------------------------------------------

/** "in 3 days", "in 5h", "expired" for an ISO time. */
export function untilText(iso: string | undefined, now = Date.now()): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const left = t - now;
  if (left <= 0) return 'expired';
  const h = Math.round(left / 3600_000);
  if (h < 1) return `in ${Math.max(1, Math.round(left / 60_000))} min`;
  if (h < 48) return `in ${h}h`;
  return `in ${Math.round(h / 24)} days`;
}

/** What a connector needs now, in words, and whether it is ready. `keys`: the names of the keys I have. */
export function connectorState(c: KitConnector, keys: string[], now = Date.now()): { ok: boolean; text: string } {
  if (c.state === 'waiting') {
    const missing = c.waitsFor.filter((k) => !keys.includes(k));
    return { ok: false, text: `Waits for ${(missing.length ? missing : c.waitsFor).join(', ') || 'a key'}` };
  }
  if (c.protected) return { ok: true, text: `Protected · sign-in on your iPhone` };
  if (c.state !== 'registered') return { ok: false, text: 'Not set up' };
  if (c.kind === 'login') {
    if (!c.signedIn) return { ok: false, text: 'Not signed in' };
    const until = untilText(c.expiresAt, now);
    if (until === 'expired') return { ok: false, text: 'Sign-in expired' };
    return { ok: true, text: until ? `Signed in · ${c.renews === false ? 'ends' : 'renews'} ${until}` : 'Signed in' };
  }
  return { ok: true, text: 'Ready' };
}

/** Moves one account up (-1) or down (+1) in my order; unchanged at the ends. */
export function moveInOrder(ids: string[], id: string, delta: number): string[] {
  const i = ids.indexOf(id);
  const j = i + delta;
  if (i === -1 || j < 0 || j >= ids.length) return ids;
  const next = ids.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** The accounts in my order (rank 0 first); ones without a rank keep the server's order after the ranked ones. */
export const sortByRank = <T extends { rank: number | null }>(list: T[]): T[] =>
  list
    .map((a, i) => ({ a, k: a.rank ?? 1000 + i }))
    .sort((x, y) => x.k - y.k)
    .map((x) => x.a);
