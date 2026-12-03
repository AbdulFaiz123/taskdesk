// Server mode: the channel to the person's Mac, so server agents can run a command there when it really concerns
// that machine (run_on_mac, or a question card with commands[].where "mac"). Everything else runs on the server.
//
// The Mac opens it itself (macagent.ts): a WebSocket to /macchannel through `tailscale serve`, like "Send login to
// server". Nothing connects into the Mac (no Remote Login, no SSH to it). Who is on the other end:
//   - the Tailscale login (serve's header) is a person of people.json, and the request came over serve's socket;
//   - the device: `tailscale whois` on the address serve forwarded (X-Forwarded-For) is a macOS node of that login,
//     never this server (agents here have the same Tailscale login as the server's owner);
//   - that node is the person's paired Mac: the first connection only asks, the person allows it once in the app
//     (mac.json), and from then on only that node counts as their Mac.
// Only the person's own tasks run on their Mac. A command of their agents asks first on a card (Run on my Mac / Always
// run on my Mac / Don't run), unless the person switched on "Run on my Mac without asking" (settings macAuto): then it
// runs at once (file writes and shell syntax too). Every run is logged (mac-log.jsonl: task, command, who approved, exit code, time; never
// the output). A command while the Mac is away waits on its card and runs when the Mac comes back.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Ctx } from './ctx.ts';
import { isMultiplayer, personByLogin } from './people.ts';
import { viaSocket as viaServe } from './routes/router.ts';
import { DATA_DIR, addEvent, broadcast, getEvents, getTask, listTasks, patchEvent, type Command } from './store.ts';
import { afterCardCommand } from './asks.ts';
import { type MacAction, actionLabel } from './macactions.ts';
import type { RelayRequest } from './passkey.ts';
import { type GuardScope, scopeOf } from './macguardsig.ts';
import { getSettings, saveSettings, userName } from './settings.ts';

const FILE = path.join(DATA_DIR, 'mac.json');
const LOG = path.join(DATA_DIR, 'mac-log.jsonl');
/** A command on the Mac ends after this long (the agent can ask for less). */
/** What the Mac's website-logins end (macitemlogins.ts, macagent.ts) sends by itself, handed to itemsonmac.ts. A new
 *  message there must be listed here, or it is dropped (macchannel.test.ts checks the Mac's sends against it). */
export const ITEMS_EVENTS = ['items-hello', 'items-sync', 'items-local', 'items-share', 'items-cannot'];

export const MAX_MS = 10 * 60_000;
const OUTPUT_MAX = 20_000;

/** The person's key in mac.json and the connection map: their id, or "" in single-user mode. */
const keyOf = (person: string | null) => person ?? '';

export type MacNode = { id: string; name: string };
type Saved = {
  /** The paired Mac of each person. */
  macs: Record<string, MacNode & { pairedAt: number }>;
  /** A Mac that connected and waits for the person's OK. */
  pending: Record<string, MacNode & { at: number }>;
  /** The guard as the Mac last said it (display only, for while it is offline; never used to decide anything). */
  lastGuard?: Record<string, LastGuard>;
  /** Macs of each person that do not ask again: refused, or replaced by a newer Mac (node id → name, when). A Mac
   *  the person moved away from keeps its Taskdesk running and would otherwise ask after every reconnect, and each
   *  Allow would unpair the other Mac. "Forget" in ⇧D clears the list. */
  quiet?: Record<string, Record<string, { name: string; at: number }>>;
};
/** The Mac guard as the Mac last reported it, kept across disconnects and restarts so the apps can show it while the Mac is offline. */
export type LastGuard = { on: boolean; paired: boolean; phone?: string; mac: string; at: number };

function load(): Saved {
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Partial<Saved>;
    return { macs: d.macs ?? {}, pending: d.pending ?? {}, lastGuard: d.lastGuard ?? {}, quiet: d.quiet ?? {} };
  } catch {
    return { macs: {}, pending: {}, lastGuard: {}, quiet: {} };
  }
}
function save(d: Saved) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

// ---------------------------------------------------------------------------------------------------------------
// The log

export type LogEntry = {
  at: number;
  person: string;
  taskId: string;
  command: string;
  /** Who approved: a person's name (a click), or "without asking (<name>'s setting)". */
  approvedBy: string;
  exitCode: number | null;
  ms: number;
  secret?: boolean;
  error?: string;
};

export function log(e: LogEntry) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.appendFileSync(LOG, `${JSON.stringify(e)}\n`, { mode: 0o600 });
}

/** The person's last runs, newest first (with the task's title while the task is there). */
export function macLog(person: string | null, limit = 50): (LogEntry & { taskTitle?: string })[] {
  let lines: string[];
  try {
    lines = fs.readFileSync(LOG, 'utf8').trim().split('\n');
  } catch {
    return [];
  }
  const out: (LogEntry & { taskTitle?: string })[] = [];
  for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
    try {
      const e = JSON.parse(lines[i]) as LogEntry;
      if (e.person === keyOf(person)) {
        const title = getTask(e.taskId)?.title;
        out.push(title ? { ...e, taskTitle: title } : e);
      }
    } catch {
      // a torn line
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Who connects

type Whois = (ip: string) => Promise<{ node: MacNode; os: string; login: string } | null>;

/** `tailscale whois` for a tailnet address: the node, its OS and the owner's login. */
const tailscaleWhois: Whois = (ip) =>
  new Promise((resolve) => {
    execFile(process.env.TASKDESK_TAILSCALE_BIN || 'tailscale', ['whois', '--json', ip], { timeout: 5_000 }, (err, out) => {
      if (err) return resolve(null);
      try {
        const d = JSON.parse(out) as { Node?: { StableID?: string; ComputedName?: string; Hostinfo?: { OS?: string } }; UserProfile?: { LoginName?: string } };
        if (!d.Node?.StableID) return resolve(null);
        resolve({ node: { id: d.Node.StableID, name: d.Node.ComputedName ?? d.Node.StableID }, os: d.Node.Hostinfo?.OS ?? '', login: d.UserProfile?.LoginName ?? '' });
      } catch {
        resolve(null);
      }
    });
  });

let whois: Whois = tailscaleWhois;
/** Tests: a fake whois. */
export function setWhois(fn: Whois | null) {
  whois = fn ?? tailscaleWhois;
}

/** The client address `tailscale serve` put into X-Forwarded-For (the last entry: serve appends the real one). */
export function forwardedFor(req: http.IncomingMessage): string | null {
  const v = req.headers['x-forwarded-for'];
  const s = (Array.isArray(v) ? v.join(',') : (v ?? '')).split(',').map((x) => x.trim()).filter(Boolean).pop();
  return s && /^[0-9a-f.:]+$/i.test(s) ? s : null;
}

/**
 * Which Mac this connection is, or why not. Over serve's socket only (that is where the login header and
 * X-Forwarded-For come from serve). A test instance (TASKDESK_DEMO=1) also takes loopback connections as a Mac
 * named "test-mac", so the flow can be tried without a Mac; a real server never sets that.
 */
export async function identify(req: http.IncomingMessage, ctx: Ctx): Promise<MacNode | string> {
  if (process.env.TASKDESK_DEMO === '1' && !viaServe(req) && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) {
    return { id: 'test-mac', name: process.env.TASKDESK_DEMO_MAC_NAME || 'test-mac' };
  }
  // Only serve's socket (TASKDESK_SOCKET): there X-Forwarded-For is serve's. Not the TCP port, not the admin socket.
  if (!viaServe(req)) return 'Connect through the server’s Tailscale address.';
  const ip = forwardedFor(req);
  if (!ip) return 'No client address.';
  const w = await whois(ip);
  if (!w) return 'Unknown device.';
  if (w.os !== 'macOS') return 'Only a Mac can connect here.';
  if (isMultiplayer()) {
    const p = personByLogin(w.login);
    if (!p || p.id !== ctx.person) return 'This Mac belongs to another login.';
  }
  return w.node;
}

// ---------------------------------------------------------------------------------------------------------------
// Connections

/**
 * A run_on_mac command or action that waits for its result. It belongs to the person, not to one connection: a Mac
 * that drops the channel (Wi-Fi, sleep, a VPN reconnect) keeps running it and sends the result once it is back
 * (caps "resume"). The Mac's agent instance it went to, so a Mac whose service restarted is never asked twice.
 */
type Job = {
  resolve: (r: MacResult) => void;
  timer: NodeJS.Timeout;
  /** While the Mac is away: how long it may stay away before the job fails. */
  away: NodeJS.Timeout | null;
  msg: Record<string, unknown>;
  started: number;
  timeoutMs: number;
  /** The Mac agent instance (hello's "agent") it was sent to, null while not sent yet. */
  sentTo: string | null;
};
/** Jobs per person (keyOf). */
const jobs = new Map<string, Map<string, Job>>();
const jobsOf = (key: string) => {
  let m = jobs.get(key);
  if (!m) jobs.set(key, (m = new Map()));
  return m;
};
/** How long a running command waits for its Mac to come back after the channel dropped. */
export let AWAY_MS = 3 * 60_000;
/** Tests: a shorter wait. */
export function setAwayMs(ms: number) {
  AWAY_MS = ms;
}
/** Server-side heartbeat: checked this often; a Mac silent for SILENT_MS (it pings every 30 s) is gone. */
const BEAT_MS = 25_000;
const SILENT_MS = 75_000;
/** What the Mac told about itself (hello, then every minute): what it can do, its home folder, memory and load. */
export type MacInfo = { caps: string[]; home: string | null; guard?: { on: boolean; paired: boolean; phone?: string; mac: string; grants?: string[] }; memTotalMb?: number; memAvailableMb?: number; cpus?: number; load?: number; cpuPct?: number; diskFree?: number; diskTotal?: number };
type Conn = { ws: WebSocket; person: string | null; node: MacNode; host: string; version: string; agent: string | null; ready: boolean; procs: Map<string, MacProc>; since: number; info: MacInfo };
const conns = new Map<string, Conn>();
const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

export type MacResult = { exitCode: number | null; output: string; ms: number; error?: string };

// ---------- Mac guard (macguard.ts on this side, macguardmac.ts on the Mac) ----------

/** The Mac's guard as it said in its hello: on (the Mac's own setting), whether an iPhone is paired, its guard id. */
export const macGuardOf = (person: string | null) => conns.get(keyOf(person))?.info.guard ?? null;
/**
 * For display only: the live guard, else what the Mac said last (it is offline). A paired iPhone stays paired while the
 * Mac sleeps, so the apps should say so. Checks and grants use `macGuardOf`, never this.
 */
export function macGuardShown(person: string | null): (LastGuard & { live: boolean }) | null {
  const g = macGuardOf(person);
  if (g) return { on: g.on, paired: g.paired, ...(g.phone ? { phone: g.phone } : {}), mac: g.mac, at: Date.now(), live: true };
  const last = load().lastGuard?.[keyOf(person)];
  return last ? { ...last, live: false } : null;
}
/** Saves the ready Mac's guard when it changed (hello, a guard answer). */
function rememberGuard(key: string, conn: Conn) {
  const g = conn.ready ? conn.info.guard : undefined;
  if (!g) return;
  const d = load();
  const old = d.lastGuard?.[key];
  if (old && old.on === g.on && old.paired === g.paired && old.phone === g.phone && old.mac === g.mac) return;
  d.lastGuard = { ...d.lastGuard, [key]: { on: g.on, paired: g.paired, ...(g.phone ? { phone: g.phone } : {}), mac: g.mac, at: Date.now() } };
  save(d);
}
type GuardAnswer = { ok: boolean; error?: string; code?: string; publicKey?: string; host?: string; loginsKey?: string | null; macNonce?: string };
const guardWaits = new Map<string, (r: GuardAnswer) => void>();
/** Sends a guard message (pair, grant, revoke) to the Mac and waits for its answer. */
export function guardCall(person: string | null, msg: Record<string, unknown>, timeoutMs = 30_000, cap = 'guard'): Promise<GuardAnswer> {
  const conn = conns.get(keyOf(person));
  if (!conn?.ready) return Promise.resolve({ ok: false, error: 'The Mac is not connected.' });
  if (!conn.info.caps.includes(cap)) return Promise.resolve({ ok: false, error: `Taskdesk on the Mac is too old for this (${cap}): update it there.` });
  const id = randomUUID();
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      guardWaits.delete(id);
      resolve({ ok: false, error: 'The Mac did not answer.' });
    }, timeoutMs);
    guardWaits.set(id, (r) => {
      clearTimeout(t);
      resolve(r);
    });
    conn.ws.send(JSON.stringify({ ...msg, id }));
  });
}
/** Gets the grant a task's job needs (macguard.ts sets it; null: no guard on that Mac). */
type GrantProvider = (person: string | null, taskId: string, scope: GuardScope, reason: string) => Promise<string | null>;
let grantProvider: GrantProvider = async () => null;
export const setGrantProvider = (fn: GrantProvider) => void (grantProvider = fn);
/** A guard message to the Mac without an answer (guard-ask, guard-dismiss): only to a Mac that knows it. */
export function guardNotify(person: string | null, msg: Record<string, unknown>, cap = 'guard-ask'): boolean {
  const conn = conns.get(keyOf(person));
  if (!conn?.ready || !conn.info.caps.includes(cap) || conn.ws.readyState !== conn.ws.OPEN) return false;
  conn.ws.send(JSON.stringify(msg));
  return true;
}
/** What the Mac says by itself about the guard: an answer given there (Touch ID). */
type GuardEvent = (person: string | null, m: Record<string, unknown>) => void;
let guardEvent: GuardEvent = () => {};
export const setGuardEvent = (fn: GuardEvent) => void (guardEvent = fn);
/** An answer to a website-login request given on the Mac with Touch ID (loginsonmac.ts). */
let loginsEvent: GuardEvent = () => {};
export const setLoginsEvent = (fn: GuardEvent) => void (loginsEvent = fn);
/** Website logins one item per approval (itemsonmac.ts): what the Mac sends by itself (sync, Touch ID answers). */
let itemsEvent: GuardEvent = () => {};
export const setItemsEvent = (fn: GuardEvent) => void (itemsEvent = fn);
const itemsWaits = new Map<string, (r: Record<string, unknown>) => void>();
/** Asks the Mac for a live read or a change of an item vault and waits for its answer (`items-result`). */
export function itemsCall(person: string | null, msg: Record<string, unknown>, timeoutMs = 20_000): Promise<Record<string, unknown>> {
  const conn = conns.get(keyOf(person));
  if (!conn?.ready || conn.ws.readyState !== conn.ws.OPEN) return Promise.resolve({ ok: false, error: 'The Mac is not connected.', offline: true });
  const id = randomUUID();
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      itemsWaits.delete(id);
      // `sent`: the message went out, so the Mac may have acted on it.
      resolve({ ok: false, error: 'The Mac did not answer.', offline: true, sent: true });
    }, timeoutMs);
    itemsWaits.set(id, (r) => {
      clearTimeout(t);
      resolve(r);
    });
    conn.ws.send(JSON.stringify({ ...msg, id }));
  });
}
/** Whether the person's Mac is connected and does item vaults. */
export const macDoesItems = (person: string | null) => !!conns.get(keyOf(person))?.ready;

/** Whether the person's connected Mac knows this (e.g. "guard-pair2": the one pairing that also binds its logins key). */
export const macHasCap = (person: string | null, cap: string) => {
  const conn = conns.get(keyOf(person));
  return !!conn?.ready && conn.info.caps.includes(cap);
};

/** The Mac's hello lists the grants it still has (macguard.ts ends the others). */
type GrantSync = (person: string | null, mac: string, live: string[]) => void;
/** The Mac refused a grant the server holds as live: it ends here (macguard.ts). */
let grantRefused: (person: string | null, id: string) => void = () => {};
export const setGrantRefused = (fn: typeof grantRefused) => void (grantRefused = fn);
let grantSync: GrantSync = () => {};
export const setGrantSync = (fn: GrantSync) => void (grantSync = fn);
/** The Mac is connected (again): macguard.ts hands over an unpair the iPhone signed while it was away. */
type GuardHello = (person: string | null) => void;
let guardHello: GuardHello = () => {};
export const setGuardHello = (fn: GuardHello) => void (guardHello = fn);

/** The upgrade to /macchannel (index.ts). */
export async function handleMacUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer, ctx: Ctx) {
  const who = await identify(req, ctx).catch((e) => (e as Error).message);
  if (typeof who === 'string') {
    console.log(`[mac] refused a connection: ${who}`);
    socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\ncontent-length: 0\r\n\r\n');
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => attach(ws, ctx.person, who));
}

function attach(ws: WebSocket, person: string | null, node: MacNode) {
  const key = keyOf(person);
  const conn: Conn = { ws, person, node, host: node.name, version: '', agent: null, ready: false, procs: new Map(), since: Date.now(), info: { caps: [], home: null } };
  const send = (m: unknown) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(m));
  // Heartbeat: a Mac that went to sleep or lost its network leaves this socket open with nobody behind it (no close
  // ever comes). The Mac pings every 30 s (macagent.ts) and sends stats every minute; nothing from it for SILENT_MS
  // ends the connection, so a dead channel never swallows a command. (The server's own WebSocket pings get no pong
  // back through `tailscale serve`, so they cannot be the signal; the app-level ping keeps the path warm.)
  let seen = Date.now();
  const heard = () => (seen = Date.now());
  ws.on('ping', heard);
  ws.on('pong', heard);
  const ping = setInterval(() => {
    if (Date.now() - seen > SILENT_MS) return ws.terminate();
    send({ t: 'ping' });
  }, BEAT_MS);
  ws.on('message', (raw) => {
    heard();
    let m: { t?: string; host?: string; version?: string; agent?: string; id?: string; exitCode?: number | null; output?: string; ms?: number; error?: string; d?: string; code?: number | null; signal?: string | null } & Partial<Record<keyof MacInfo, unknown>>;
    try {
      m = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (m.t === 'hello' || m.t === 'stats') {
      conn.info = { ...conn.info, ...macInfo(m) };
      if (m.t === 'stats') rememberGuard(key, conn);
    }
    if (m.t === 'stats' || m.t === 'pong') return;
    if (m.t === 'out' || m.t === 'err' || m.t === 'exit') {
      const p = typeof m.id === 'string' ? conn.procs.get(m.id) : undefined;
      if (!p) return;
      if (m.t === 'exit') {
        conn.procs.delete(p.id);
        // The Mac refused it for want of a grant the server thought it had: those grants are over here too.
        if (typeof m.guard === 'string') grantRefused(conn.person, '*');
        p.finish(typeof m.code === 'number' ? m.code : null, typeof m.signal === 'string' ? (m.signal as NodeJS.Signals) : null, typeof m.error === 'string' ? m.error : undefined);
      } else if (typeof m.d === 'string') (m.t === 'out' ? p.stdout : p.stderr).write(Buffer.from(m.d, 'base64'));
      return;
    }
    if (m.t === 'hello') {
      conn.host = typeof m.host === 'string' ? m.host.slice(0, 80) : node.name;
      conn.version = typeof m.version === 'string' ? m.version.slice(0, 40) : '';
      conn.agent = typeof m.agent === 'string' ? m.agent.slice(0, 80) : null;
      const d = load();
      if (d.macs[key]?.id === node.id) {
        // One channel per person: a new connection of the paired Mac replaces the old one.
        const old = conns.get(key);
        if (old && old !== conn) old.ws.close(4000, 'replaced');
        conn.ready = true;
        conns.set(key, conn);
        const g = conn.info.guard;
        rememberGuard(key, conn);
        if (g?.on && g.grants) grantSync(person, g.mac, g.grants);
        send({ t: 'ready', person });
        guardHello(person);
        console.log(`[mac] ${conn.host} is connected${person ? ` (${person})` : ''}`);
        macReady(person);
        changed(person);
        resumeJobs(conn);
        void runQueued(person);
      } else if (d.quiet?.[key]?.[node.id]) {
        // Refused or replaced by a newer Mac: no new question; the connection ends (the Mac retries slowly).
        conn.ws.close(4403, 'not allowed');
      } else {
        d.pending[key] = { ...node, at: Date.now() };
        save(d);
        pendingConns.set(key, conn);
        send({ t: 'pending' });
        console.log(`[mac] ${node.name} asks to be paired${person ? ` (${person})` : ''}`);
        changed(person);
      }
      return;
    }
    if (m.t === 'guard-local' && conn.ready) {
      guardEvent(conn.person, m as Record<string, unknown>);
      return;
    }
    if (typeof m.t === 'string' && ITEMS_EVENTS.includes(m.t) && conn.ready) {
      itemsEvent(conn.person, m as Record<string, unknown>);
      return;
    }
    if (m.t === 'items-result' && typeof m.id === 'string') {
      const w = itemsWaits.get(m.id);
      itemsWaits.delete(m.id);
      w?.(m as Record<string, unknown>);
      return;
    }
    if (m.t === 'logins-local' && conn.ready) {
      loginsEvent(conn.person, m as Record<string, unknown>);
      return;
    }
    if (m.t === 'guard-result' && typeof m.id === 'string') {
      const w = guardWaits.get(m.id);
      guardWaits.delete(m.id);
      const r = m as { ok?: unknown; error?: unknown; code?: unknown; guard?: unknown; publicKey?: unknown; loginsKey?: unknown; macNonce?: unknown };
      if (r.guard) {
        conn.info = { ...conn.info, ...macInfo({ guard: r.guard }) };
        rememberGuard(key, conn);
      }
      w?.({ ok: r.ok === true, ...(typeof r.error === 'string' ? { error: r.error.slice(0, 300) } : {}), ...(typeof r.code === 'string' ? { code: r.code.slice(0, 20) } : {}), ...(typeof r.publicKey === 'string' && r.publicKey.length < 200 ? { publicKey: r.publicKey, host: conn.host } : {}),
        // Pairing (v2): the Mac's logins key and its nonce (macguardmac.ts pairBegin); without them the pairing cannot start.
        ...(typeof r.loginsKey === 'string' && r.loginsKey.length < 200 ? { loginsKey: r.loginsKey } : r.loginsKey === null ? { loginsKey: null } : {}),
        ...(typeof r.macNonce === 'string' && r.macNonce.length < 100 ? { macNonce: r.macNonce } : {}),
      });
      changed(person);
      return;
    }
    if (m.t === 'result' && typeof m.id === 'string') {
      // The Mac keeps a result until it hears this (it sends it again after a reconnect).
      send({ t: 'ack', id: m.id });
      const job = jobs.get(key)?.get(m.id);
      if (!job) return;
      jobs.get(key)!.delete(m.id);
      clearTimeout(job.timer);
      if (job.away) clearTimeout(job.away);
      job.resolve({ exitCode: typeof m.exitCode === 'number' ? m.exitCode : null, output: String(m.output ?? '').slice(-OUTPUT_MAX), ms: Number(m.ms) || 0, ...(m.error ? { error: String(m.error).slice(0, 500) } : {}) });
    }
  });
  ws.on('close', () => {
    clearInterval(ping);
    if (conn.ready) macAway(key, conn);
    for (const p of conn.procs.values()) p.finish(null, null, 'The Mac went offline while it ran.');
    conn.procs.clear();
    if (conns.get(key) === conn) {
      conns.delete(key);
      awaySince.set(key, Date.now());
      console.log(`[mac] ${conn.host} disconnected`);
      changed(person);
    }
    if (pendingConns.get(key) === conn) pendingConns.delete(key);
  });
  ws.on('error', () => {});
}

const offline = (j: Job, error: string): MacResult => ({ exitCode: null, output: '', ms: Date.now() - j.started, error });

/** Does this command restart the Taskdesk service on the Mac (the service that carries the channel)? */
export function restartsMacService(msg: Record<string, unknown>): boolean {
  if (msg.t !== 'run' || typeof msg.command !== 'string') return false;
  return /\bscripts\/(install|update-mac)\.sh\b|\bpnpm\s+(run\s+)?restart\b|scripts\/restart(-service)?\.sh\b|dev\.taskdesk\.service/.test(msg.command);
}
/** Why the result of a command that restarted the Mac's service is lost (a Mac that does not wait for the result yet). */
const RESTARTED =
  'The command restarted the Taskdesk service on the Mac, which carries this channel, so its result is lost (the command itself may have finished). ' +
  'A Mac on a current Taskdesk restarts only after the result is sent: pull its checkout once.';

function endJob(key: string, id: string, r: MacResult) {
  const j = jobs.get(key)?.get(id);
  if (!j) return;
  jobs.get(key)!.delete(id);
  clearTimeout(j.timer);
  if (j.away) clearTimeout(j.away);
  j.resolve(r);
}

/**
 * The channel of a ready Mac closed. A Mac that can resume keeps running what it got and sends the results when it is
 * back: its jobs wait AWAY_MS for that.
 */
function macAway(key: string, conn: Conn) {
  if (conns.get(key) !== conn && conns.get(key)?.ready) return; // replaced by a newer connection: that one resumes
  for (const [id, j] of jobs.get(key) ?? []) {
    if (j.sentTo !== null && j.sentTo !== conn.agent) continue;
    const min = Math.round(AWAY_MS / 60_000);
    j.away ??= setTimeout(
      () =>
        endJob(
          key,
          id,
          offline(
            j,
            restartsMacService(j.msg)
              ? `${RESTARTED} The Mac was not back within ${min} min: the service may not have come up again (see ~/.taskdesk/service.log and ~/.taskdesk/restart.log there; scripts/install.sh in a terminal on the Mac loads it).`
              : `The Mac went offline while it ran and was not back within ${min} min (asleep with the lid closed, or no network). It may still finish there.`,
          ),
        ),
      AWAY_MS,
    );
    j.away.unref?.();
  }
}

/**
 * A Mac (re)connected and is ready: the jobs that wait go to it. The same agent instance knows which of them it got
 * (it ignores those, or sends the kept result again); one never sent runs now. A job sent to an earlier instance
 * (the Mac's service restarted) fails: it may have run, and is never run twice.
 */
function resumeJobs(conn: Conn) {
  const key = keyOf(conn.person);
  for (const [id, j] of jobs.get(key) ?? []) {
    if (j.sentTo !== null && j.sentTo !== conn.agent) {
      endJob(key, id, offline(j, restartsMacService(j.msg) ? RESTARTED : 'The Taskdesk service on the Mac restarted while it ran; its result is lost.'));
      continue;
    }
    if (j.away) clearTimeout(j.away);
    j.away = null;
    const left = Math.max(j.timeoutMs - (Date.now() - j.started), 1_000);
    j.sentTo = conn.agent;
    conn.ws.send(JSON.stringify({ ...j.msg, timeoutMs: left, resume: true }));
  }
}

/** Connections of Macs that wait for the person's OK (their Allow makes them ready at once). */
const pendingConns = new Map<string, Conn>();

function changed(person: string | null) {
  broadcast({ type: 'mac', ...(person ? { person } : {}) });
}

/** Called whenever a person's Mac is connected and ready (again): tasks that waited for it go on (runner.ts). */
const readyHooks = new Set<(person: string | null) => void>();
export function onMacReady(fn: (person: string | null) => void) {
  readyHooks.add(fn);
  return () => void readyHooks.delete(fn);
}
function macReady(person: string | null) {
  for (const fn of readyHooks) {
    try {
      fn(person);
    } catch (e) {
      console.error(`[mac] ready hook: ${String(e)}`);
    }
  }
}

/** Is the person's Mac connected? */
export const macConnected = (person: string | null) => !!conns.get(keyOf(person))?.ready;

/** When each person's Mac last went away; before its first connection the service's start counts (after a restart
 *  the Mac gets the same time to come back as after a drop). */
const awaySince = new Map<string, number>();
const startedAt = Date.now();
/** How long the person's Mac has not been connected, in ms (0 while it is). runner.ts moves a task on it to the
 *  server after a grace (`macFailover`). */
export function macAwayFor(person: string | null): number {
  if (macConnected(person)) return 0;
  return Date.now() - (awaySince.get(keyOf(person)) ?? startedAt);
}

/** Status for the app: the paired Mac, whether it is online, a Mac that waits for an OK. */
export function macStatus(person: string | null) {
  const d = load();
  const key = keyOf(person);
  const c = conns.get(key);
  return {
    paired: d.macs[key] ?? null,
    online: !!c?.ready,
    host: c?.host ?? null,
    since: c?.since ?? null,
    pending: d.pending[key] ?? null,
    info: c?.ready ? c.info : null,
  };
}

/** The person allows (or refuses) the Mac that waits. Allow pairs it and makes it ready right away. */
export function answerPairing(person: string | null, allow: boolean) {
  const d = load();
  const key = keyOf(person);
  const p = d.pending[key];
  const who = person ?? 'the person';
  if (!p) {
    // A click that found nothing to answer (for example after a restart before the Mac asked again): visible in the log.
    console.log(`[mac] ${who} clicked ${allow ? 'Allow' : 'Refuse'}, but no Mac waits for an OK`);
    throw new Error('No Mac waits for an OK.');
  }
  delete d.pending[key];
  const quiet = (d.quiet ??= {})[key] ?? {};
  if (allow) {
    // The Mac it replaces asks no more (else both keep asking, and each Allow unpairs the other).
    const before = d.macs[key];
    if (before && before.id !== p.id) quiet[before.id] = { name: before.name, at: Date.now() };
    delete quiet[p.id];
    d.macs[key] = { id: p.id, name: p.name, pairedAt: Date.now() };
    delete d.lastGuard?.[key];
  } else quiet[p.id] = { name: p.name, at: Date.now() };
  d.quiet[key] = quiet;
  save(d);
  const conn = pendingConns.get(key);
  pendingConns.delete(key);
  const waiting = !conn ? 'no connection waiting (it pairs at its next connect)' : conn.node.id === p.id ? 'its connection was waiting' : `another device's connection was waiting (${conn.node.name})`;
  console.log(`[mac] ${who} ${allow ? 'allowed' : 'refused'} ${p.name} (${p.id}): ${waiting}`);
  if (conn && allow && conn.node.id === p.id) {
    const old = conns.get(key);
    if (old && old !== conn) old.ws.close(4000, 'replaced');
    conn.ready = true;
    conns.set(key, conn);
    conn.ws.send(JSON.stringify({ t: 'ready', person }));
    resumeJobs(conn);
    void runQueued(person);
    macReady(person);
  } else if (conn && !allow) conn.ws.close(4403, 'not allowed');
  changed(person);
}

/** Forget the paired Mac (its connection closes; the next one asks again). */
export function unpair(person: string | null) {
  const d = load();
  const key = keyOf(person);
  delete d.macs[key];
  delete d.pending[key];
  delete d.lastGuard?.[key];
  delete d.quiet?.[key];
  save(d);
  conns.get(key)?.ws.close(4403, 'unpaired');
  conns.delete(key);
  changed(person);
}

// ---------------------------------------------------------------------------------------------------------------
// "Run on my Mac without asking": the person's own setting (settings.ts), never an agent's.

/** How the log and the chat name a run without a click. */
export const autoBy = (person: string | null) => `without asking (${userName(person)}’s setting)`;

export function macAuto(person: string | null): { on: boolean } {
  return { on: getSettings(person).macAuto };
}

/** Does this command of the person's agents run without a card? (Every kind: commands, shell syntax, file writes.) */
export function macAutoRuns(person: string | null, _cmd?: { command: string; action?: MacAction }): boolean {
  return macAuto(person).on;
}

/**
 * The person switches "Run on my Mac without asking". Switched on, the Mac commands that wait on their open cards run
 * at once (or queue while the Mac is away).
 */
export function setMacAuto(person: string | null, on: boolean): { on: boolean } {
  saveSettings({ macAuto: on }, person);
  changed(person);
  if (on) {
    for (const t of listTasks()) {
      if ((t.owner ?? null) !== person || t.status === 'archived') continue;
      for (const e of getEvents(t.id)) {
        if (e.kind !== 'ask' || e.answered || e.proposal?.kind !== 'mac' || (e as { mac?: MacState }).mac?.[0]) continue;
        if (e.commands[0]) approveCardCommand(t.id, e.id, 0, autoBy(person));
      }
    }
  }
  return macAuto(person);
}

/** The card for a Mac command that asks first: Run on my Mac / Always run on my Mac / Don't run (routes/tasks.ts). */
export function askMacCard(taskId: string, why: string, cmd: Command, offline: boolean): AskEv {
  return addEvent(taskId, {
    kind: 'ask',
    question: `Run this on your Mac? ${why.trim()}`,
    context: `${offline ? 'Your Mac is offline now: approved, it runs when the Mac is back. ' : ''}**Always run on my Mac** runs it and lets your agents' Mac commands run without asking from now on. Switch it off in ⇧D.`,
    options: [
      { label: 'Run on my Mac', reply: 'mac-run' },
      { label: 'Always run on my Mac', reply: 'mac-always' },
      { label: 'Don’t run', reply: 'mac-no' },
    ],
    links: [],
    commands: [cmd],
    media: [],
    proposal: { kind: 'mac' },
  }) as AskEv;
}

// ---------------------------------------------------------------------------------------------------------------
// Running

export type MacCommand = { command: string; cwd?: string; action?: MacAction; secret?: boolean; timeoutMs?: number };

/** Runs one command (or action) on the person's Mac and logs it. Never throws: errors come back in the result. */
export async function runOnMac(person: string | null, taskId: string, cmd: MacCommand, approvedBy: string): Promise<MacResult> {
  const conn = conns.get(keyOf(person));
  const started = Date.now();
  const shown = cmd.action ? actionLabel(cmd.action) : cmd.command;
  let r: MacResult;
  if (!conn?.ready) r = { exitCode: null, output: '', ms: 0, error: 'The Mac is not connected.' };
  else {
    const id = randomUUID();
    const timeoutMs = Math.min(Math.max(cmd.timeoutMs ?? MAX_MS, 1_000), MAX_MS);
    const key = keyOf(person);
    const base = cmd.action
      ? { t: 'action', id, name: cmd.action.name, args: cmd.action.args ?? {} }
      : { t: 'run', id, command: cmd.command, ...(cmd.cwd ? { cwd: cmd.cwd } : {}) };
    // Mac guard: the grant of this task (asked on the iPhone when there is none).
    const scope = scopeOf(base);
    let grant: string | null = null;
    let refused: string | null = null;
    if (scope) {
      try {
        grant = await grantProvider(person, taskId, scope, `run_on_mac: ${shown}`.slice(0, 1200));
      } catch (e) {
        refused = (e as Error).message;
      }
    }
    // A retry gets a new job id: the Mac keeps each id's first result (a resend of the same id gets that answer).
    const send = (grant: string | null, id = base.id) => new Promise<MacResult>((resolve) => {
      const msg = { ...base, id, ...(grant ? { grant } : {}) };
      // The Mac stops the command at timeoutMs; a little longer here for the result to arrive (and for a Mac that was
      // away a moment). Past that, the job ends here.
      const timer = setTimeout(() => {
        jobsOf(key).delete(id);
        const j = job;
        if (j.away) clearTimeout(j.away);
        resolve({ exitCode: null, output: '', ms: Date.now() - started, error: `No result after ${Math.round(timeoutMs / 1000)} s${j.away ? ' (the Mac was offline)' : ''}.` });
      }, timeoutMs + 15_000);
      const job: Job = { resolve, timer, away: null, msg, started, timeoutMs, sentTo: conn.agent };
      jobsOf(key).set(id, job);
      conn.ws.send(JSON.stringify({ ...msg, timeoutMs }));
    });
    r = refused ? { exitCode: null, output: '', ms: 0, error: refused } : await send(grant);
    // The Mac does not know the grant the server sent (it dropped its grants: a new pairing, a restart before it kept
    // them): that grant is over here too, and the person is asked again (push, the Mac's dialog), once.
    if (grant && scope && !refused && r.exitCode === null && /needs an approval for/.test(r.error ?? '')) {
      grantRefused(person, grant);
      try {
        const again = await grantProvider(person, taskId, scope, `run_on_mac: ${shown}`.slice(0, 1200));
        jobsOf(key).delete(id);
        r = await send(again, randomUUID());
      } catch (e) {
        r = { exitCode: null, output: '', ms: 0, error: (e as Error).message };
      }
    }
  }
  log({ at: started, person: keyOf(person), taskId, command: shown, approvedBy, exitCode: r.exitCode, ms: r.ms || Date.now() - started, ...(cmd.secret ? { secret: true } : {}), ...(r.error ? { error: r.error } : {}) });
  if (cmd.secret) r = { ...r, output: '' };
  return r;
}

/** The Mac can confirm passkeys for the server browser (its agent says so). */
export const macPasskeys = (person: string | null) => !!conns.get(keyOf(person))?.ready;

/**
 * A passkey request of the server browser (passkeyrelay.ts), confirmed on the person's Mac in its Taskdesk Chrome.
 * The answer is JSON (passkey.ts parseAnswer). Logged with the site only, never the request or the answer.
 */
export async function passkeyOnMac(person: string | null, req: RelayRequest, timeoutMs: number): Promise<MacResult> {
  const conn = conns.get(keyOf(person));
  const started = Date.now();
  let r: MacResult;
  if (!conn?.ready) r = { exitCode: null, output: '', ms: 0, error: 'The Mac is not connected.' };
  else {
    const id = randomUUID();
    const key = keyOf(person);
    const msg = { t: 'passkey', id, origin: req.origin, op: req.op, publicKey: req.publicKey };
    r = await new Promise<MacResult>((resolve) => {
      const timer = setTimeout(() => {
        jobsOf(key).delete(id);
        resolve({ exitCode: null, output: '', ms: Date.now() - started, error: `No answer from the Mac after ${Math.round(timeoutMs / 1000)} s.` });
      }, timeoutMs + 10_000);
      const job: Job = { resolve, timer, away: null, msg, started, timeoutMs, sentTo: conn.agent };
      jobsOf(key).set(id, job);
      conn.ws.send(JSON.stringify({ ...msg, timeoutMs }));
    });
  }
  log({ at: started, person: keyOf(person), taskId: 'browser', command: `passkey ${req.op === 'create' ? 'creation' : 'sign-in'} for ${req.origin} (server browser)`, approvedBy: 'the person, on the Mac', exitCode: r.exitCode, ms: r.ms || Date.now() - started, ...(r.error ? { error: r.error } : {}) });
  return r;
}

// ---------------------------------------------------------------------------------------------------------------
// Cards: a command with where "mac" on a question card

type AskEv = Extract<ReturnType<typeof getEvents>[number], { kind: 'ask' }>;
export type MacState = Record<number, { state: 'queued' | 'running'; by: string }>;

function findAsk(taskId: string, askId: string): AskEv | undefined {
  return getEvents(taskId).find((e): e is AskEv => e.kind === 'ask' && e.id === askId);
}

function setState(taskId: string, ask: AskEv, index: number, v: MacState[number] | null) {
  const cur = { ...((ask as { mac?: MacState }).mac ?? {}) };
  if (v) cur[index] = v;
  else delete cur[index];
  patchEvent(taskId, ask.id, { mac: cur });
}

/** What the card hears back: the runner's message hook (set by routes/tasks.ts, so no import cycle). */
type Notify = (taskId: string, text: string, mode: 'wait' | 'continue', askId?: string) => void;
let notify: Notify = () => {};
export function setMacNotify(fn: Notify) {
  notify = fn;
}

/**
 * A Mac command of a card runs: the person clicked "Run on Mac", or an agent's run_on_mac while the Mac is away.
 * Online: it runs now. Offline: it waits on the card and runs when the Mac connects.
 */
export function approveCardCommand(taskId: string, askId: string, index: number, approver: string): 'running' | 'queued' {
  const task = getTask(taskId);
  const ask = findAsk(taskId, askId);
  const cmd = ask?.commands[index];
  if (!task || !ask || !cmd || cmd.where !== 'mac') throw new Error('This command is not on the card.');
  if (ask.answered) throw new Error('The card is answered already.');
  // A second click while it waits or runs changes nothing.
  const now = (ask as { mac?: MacState }).mac?.[index];
  if (now) return now.state;
  const person = task.owner ?? null;
  if (!macConnected(person)) {
    setState(taskId, ask, index, { state: 'queued', by: approver });
    return 'queued';
  }
  void runCard(taskId, askId, index, approver);
  return 'running';
}

async function runCard(taskId: string, askId: string, index: number, approver: string) {
  const ask0 = findAsk(taskId, askId);
  const cmd = ask0?.commands[index];
  const task = getTask(taskId);
  if (!ask0 || !cmd || !task) return;
  setState(taskId, ask0, index, { state: 'running', by: approver });
  const r = await runOnMac(task.owner ?? null, taskId, cmd, approver);
  const ask = findAsk(taskId, askId);
  if (ask) setState(taskId, ask, index, r.exitCode === null && r.error === 'The Mac is not connected.' ? { state: 'queued', by: approver } : null);
  if (r.exitCode === null && r.error === 'The Mac is not connected.') return;
  cardDone(taskId, cmd, r, { askId, index }, approver);
}

/** The command event and what the agent hears, as for a terminal command of a card. */
function cardDone(taskId: string, cmd: Command, r: MacResult, card: { askId: string; index: number }, approver: string) {
  const code = r.exitCode ?? -1;
  const ask0 = findAsk(taskId, card.askId);
  const isAsk = ask0?.proposal?.kind === 'mac';
  // A message answered the card while its command waited for the Mac: the command still ran, the agent hears it.
  const lateRun = !isAsk && !!ask0?.answered;
  addEvent(taskId, {
    kind: 'command',
    label: cmd.label,
    command: cmd.command,
    exitCode: r.exitCode,
    where: 'mac',
    ...(cmd.secret ? { secret: true } : { output: tailOf(r) }),
    ...card,
  });
  const t = getTask(taskId);
  if (!t || t.status === 'archived') return;
  // A run_on_mac that asked first: the run answers the card, the agent gets the result either way.
  // (The runner never answers a proposal card itself, so it is marked here.)
  if (isAsk) patchEvent(taskId, card.askId, { answered: true });
  if (isAsk) return notify(taskId, `${resultText(cmd, r, `approved: ${approver}`)}\nContinue.`, 'continue', card.askId);
  if (lateRun) return notify(taskId, `${resultText(cmd, r, `approved: ${approver}`)}\n(It waited for the Mac and ran when the Mac came back.)`, 'continue');
  // Who ran it is the owner's Mac; `approver` can be "without asking (…’s setting)", which is no name.
  const next = afterCardCommand(getEvents(taskId), card.askId, code, `${userName(t.owner ?? null)}’s Mac`);
  if (next.action === 'answer') notify(taskId, next.text, 'continue', card.askId);
  else if (next.action === 'inform') notify(taskId, next.text, 'wait');
  else if (code !== 0) notify(taskId, `The command \`${cmd.command}\` failed on the Mac (exit code ${r.exitCode ?? 'none'}${r.error ? `: ${r.error}` : ''}).${cmd.secret ? '' : `\nOutput (last lines):\n\`\`\`\n${tailOf(r)}\n\`\`\``}\nThe card stays open; fix the cause or ask again.`, 'wait');
}

const tailOf = (r: MacResult) => (r.error ? `${r.output ? `${r.output.slice(-1500)}\n` : ''}${r.error}` : r.output.slice(-1500));

/** After the person's Mac connects: run the commands they approved while it was away (oldest first). */
async function runQueued(person: string | null) {
  for (const t of listTasks()) {
    if ((t.owner ?? null) !== person || t.status === 'archived') continue;
    for (const e of getEvents(t.id)) {
      // An approved command runs also when a message answered its card meanwhile; only a card the agent closed is off.
      if (e.kind !== 'ask' || (e as { closed?: string }).closed) continue;
      const state = (e as { mac?: MacState }).mac ?? {};
      for (const [i, s] of Object.entries(state)) {
        // Read again right before: a second runQueued (the Mac reconnected meanwhile) may have run it already.
        const now = (findAsk(t.id, e.id) as { mac?: MacState } | undefined)?.mac?.[Number(i)];
        if (s.state === 'queued' && now?.state === 'queued') await runCard(t.id, e.id, Number(i), s.by);
      }
    }
  }
}

/** For the agent's tool result and the log: the output (or error) of a run, cut to the end. */
export function resultText(cmd: { command: string; secret?: boolean }, r: MacResult, why: string): string {
  if (r.exitCode === null) return `It did not run on the Mac: ${r.error ?? 'unknown error'}.`;
  const out = cmd.secret ? '(Output not shown: secret.)' : `Output:\n\`\`\`\n${(r.output || '').slice(-8000)}\n\`\`\``;
  return `Ran on the Mac (${why}), exit code ${r.exitCode}.\n${out}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Processes on the Mac: a whole Claude Code session of a task that runs on the Mac (macplace.ts), with its stdin and
// stdout streamed over the channel. Only Taskdesk itself starts them, for a task its owner put on their Mac.

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
function macInfo(m: Partial<Record<keyof MacInfo, unknown>>): Partial<MacInfo> {
  const out: Partial<MacInfo> = {};
  if (Array.isArray(m.caps)) out.caps = m.caps.filter((c): c is string => typeof c === 'string').slice(0, 20);
  if (typeof m.home === 'string' && m.home.startsWith('/') && m.home.length < 300) out.home = m.home;
  const g = m.guard as { on?: unknown; paired?: unknown; phone?: unknown; mac?: unknown; grants?: unknown } | undefined;
  if (g && typeof g === 'object' && typeof g.mac === 'string' && /^[a-f0-9]{16,64}$/.test(g.mac)) {
    out.guard = { on: g.on === true, paired: g.paired === true, mac: g.mac };
    if (typeof g.phone === 'string' && /^[A-Za-z0-9+/=]{80,100}$/.test(g.phone)) out.guard.phone = g.phone;
    if (Array.isArray(g.grants)) out.guard.grants = g.grants.filter((x): x is string => typeof x === 'string').slice(0, 200);
  }
  for (const k of ['memTotalMb', 'memAvailableMb', 'cpus', 'load', 'cpuPct', 'diskFree', 'diskTotal'] as const) if (num(m[k]) !== undefined) out[k] = num(m[k]);
  return out;
}

/** Can the person's Mac run processes for a task (connected)? */
export const macCanSpawn = (person: string | null) => !!conns.get(keyOf(person))?.ready;

/** stdin goes out in pieces well below the channel's 4 MB message limit. */
const CHUNK = 512 * 1024;

/** A process on the Mac, shaped like a child process for the Agent SDK (SpawnedProcess). */
export class MacProc extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly stdin: Writable;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  killed = false;
  private done = false;
  readonly id: string;
  private readonly ws: WebSocket | null;
  constructor(id: string, ws: WebSocket | null) {
    super();
    this.id = id;
    this.ws = ws;
    this.stdin = new Writable({
      write: (chunk: Buffer, _enc, cb) => {
        if (this.done || !chunk.length) return cb();
        for (let i = 0; i < chunk.length; i += CHUNK) {
          const last = i + CHUNK >= chunk.length;
          this.send({ t: 'stdin', id, d: chunk.subarray(i, i + CHUNK).toString('base64') }, last ? () => cb() : undefined);
        }
      },
      final: (cb) => this.send({ t: 'stdin-end', id }, () => cb()),
    });
    this.stdin.on('error', () => {});
  }
  /** While the process waits for its start (the Mac guard's grant), stdin and kill wait too, in order. */
  private queue: [unknown, (() => void) | undefined][] | null = null;
  hold() {
    this.queue ??= [];
  }
  release() {
    const q = this.queue ?? [];
    this.queue = null;
    for (const [m, cb] of q) this.send(m, cb);
  }
  private send(m: unknown, cb?: () => void) {
    if (this.queue) return void this.queue.push([m, cb]);
    if (!this.ws || this.ws.readyState !== this.ws.OPEN) return cb?.();
    this.ws.send(JSON.stringify(m), () => cb?.());
  }
  kill(signal: NodeJS.Signals = 'SIGTERM'): boolean {
    if (this.done) return false;
    this.killed = true;
    this.send({ t: 'kill', id: this.id, signal });
    return true;
  }
  /** The end: exit code (or signal), or an error when it could not run or the Mac went away. */
  finish(code: number | null, signal: NodeJS.Signals | null, error?: string) {
    if (this.done) return;
    this.done = true;
    this.exitCode = code ?? (error ? 1 : null);
    this.signalCode = signal;
    if (error) this.stderr.write(`${error}\n`);
    this.stdout.end();
    this.stderr.end();
    if (error && code === null && !signal && this.listenerCount('error')) this.emit('error', new Error(error));
    this.emit('exit', this.exitCode, signal);
    this.emit('close', this.exitCode, signal);
  }
}

export type MacSpawn = {
  /** argv, run through the person's login shell (so `claude` is found on the Mac's PATH). */
  argv: string[];
  /** Or a shell script for that login shell. */
  script?: string;
  cwd: string;
  /** Environment for the process (secrets too: they travel in this one message over the channel, never logged). */
  env?: Record<string, string>;
  taskId: string;
  /** For the log: what runs ("Claude Code session", "git clone …"). */
  label: string;
};

/** Starts a process on the person's Mac. Never throws: when it cannot start, the process ends with an error. */
export function spawnOnMac(person: string | null, o: MacSpawn): MacProc {
  const conn = conns.get(keyOf(person));
  const id = randomUUID();
  if (!conn?.ready) {
    const p = new MacProc(id, null);
    const why = 'The Mac is not connected.';
    // After the caller's listeners are on (like a child process that fails to start).
    setImmediate(() => p.finish(null, null, why));
    return p;
  }
  const p = new MacProc(id, conn.ws);
  conn.procs.set(id, p);
  const started = Date.now();
  p.once('exit', (code: number | null) => log({ at: started, person: keyOf(person), taskId: o.taskId, command: o.label, approvedBy: 'task on the Mac', exitCode: code, ms: Date.now() - started }));
  const msg = { t: 'spawn', id, argv: o.argv, ...(o.script ? { script: o.script } : {}), cwd: o.cwd, env: o.env ?? {} };
  // Mac guard: the grant of this task first (asked on the iPhone when there is none); stdin waits in the meantime.
  // Without a guard on that Mac it starts at once, as before.
  const scope = macGuardOf(person)?.on ? scopeOf(msg) : null;
  if (!scope) {
    conn.ws.send(JSON.stringify(msg));
    return p;
  }
  p.hold();
  void (async () => {
    let grant: string | null = null;
    if (scope) {
      try {
        grant = await grantProvider(person, o.taskId, scope, o.label);
      } catch (e) {
        conn.procs.delete(id);
        return p.finish(null, null, (e as Error).message);
      }
    }
    if (conn.ws.readyState !== conn.ws.OPEN) return p.finish(null, null, 'The Mac went offline.');
    conn.ws.send(JSON.stringify({ ...msg, ...(grant ? { grant } : {}) }));
    p.release();
  })();
  return p;
}

/** Runs a short script on the Mac and collects its output (for Taskdesk's own steps: a folder, a file for a card). */
export function execOnMac(person: string | null, o: Omit<MacSpawn, 'argv'> & { script: string; timeoutMs?: number; maxBytes?: number }): Promise<{ code: number | null; out: Buffer; err: string }> {
  return new Promise((resolve) => {
    const p = spawnOnMac(person, { ...o, argv: [] });
    const out: Buffer[] = [];
    let size = 0;
    let err = '';
    const max = o.maxBytes ?? 4 << 20;
    p.stdout.on('data', (d: Buffer) => {
      size += d.length;
      if (size <= max) out.push(d);
      else p.kill('SIGKILL');
    });
    p.stderr.on('data', (d: Buffer) => (err = (err + d.toString()).slice(-4000)));
    const timer = setTimeout(() => p.kill('SIGKILL'), o.timeoutMs ?? 30_000);
    p.on('error', () => {});
    p.once('exit', (code: number | null) => {
      clearTimeout(timer);
      resolve({ code: size > max ? null : code, out: Buffer.concat(out), err: size > max ? `more than ${max} bytes` : err });
    });
  });
}

export const _test = { conns, pendingConns, load };
