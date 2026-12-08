// Built-in Chrome extension bridge (server mode): lets the person's own Chrome connect over Taskdesk's existing
// HTTPS/WSS endpoint (/chromebridge, behind tailscale serve) so agents use it via `browser_mac` with all real tabs,
// background-only, several agents at once, and per-tab claims.
//
// Security:
// - One secret 24-byte token per person, stored 0600 in DATA_DIR/chrome-bridge.json, checked with timingSafeEqual.
// - In multiplayer mode, /chromebridge also goes through ctxOf(req) (Tailscale-User-Login on the serve socket), so one
//   person's devices can never reach another person's bridge.
// - Only empty Origin or chrome-extension://<32-char-id> may upgrade; normal web pages are refused.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import type { Ctx } from './ctx.ts';
import { DATA_DIR, broadcast } from './store.ts';
import { macFocusFilter } from './macfocus.ts';
import { TabClaims } from './tabclaims.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const EXT_SRC_DIR = path.join(ROOT, 'chrome-extension', 'extension');
const FILE = () => path.join(DATA_DIR, 'chrome-bridge.json');

const keyOf = (person: string | null | undefined) => person ?? '';

type SavedTokens = { tokens: Record<string, string> };

function loadTokens(): SavedTokens {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Partial<SavedTokens>;
    return { tokens: raw && typeof raw.tokens === 'object' && raw.tokens ? { ...raw.tokens } : {} };
  } catch {
    return { tokens: {} };
  }
}

function saveTokens(data: SavedTokens) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE()}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, FILE());
}

/** Existing bridge token for `person`, or null when none has been created yet. */
export function getBridgeToken(person: string | null | undefined): string | null {
  const t = loadTokens().tokens[keyOf(person)];
  return typeof t === 'string' && t.length >= 32 ? t : null;
}

/** Returns `person`'s bridge token, generating and persisting a 0600 secret one if missing. */
export function getOrCreateBridgeToken(person: string | null | undefined): string {
  const k = keyOf(person);
  const data = loadTokens();
  if (typeof data.tokens[k] === 'string' && data.tokens[k].length >= 32) return data.tokens[k];
  const token = crypto.randomBytes(24).toString('hex');
  data.tokens[k] = token;
  saveTokens(data);
  return token;
}

/** Generates a fresh token and disconnects any currently connected extension for `person`. */
export function rotateBridgeToken(person: string | null | undefined): string {
  const k = keyOf(person);
  const data = loadTokens();
  const token = crypto.randomBytes(24).toString('hex');
  data.tokens[k] = token;
  saveTokens(data);
  const b = bridges.get(k);
  if (b?.ext) {
    try {
      b.ext.close(4001, 'token rotated');
    } catch {}
    b.ext = null;
    b.connectedAt = null;
    b.tabCount = null;
    b.extClaims = [];
    b.claims.clear();
    notify(person ?? null);
  }
  return token;
}

/** Checks a candidate token against `person`'s saved token in constant time. */
export function verifyBridgeToken(person: string | null | undefined, given: string): boolean {
  const want = getBridgeToken(person);
  if (!want || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Allowed Origin header for /chromebridge: empty (non-browser) or a Chrome extension origin. */
export function allowedBridgeOrigin(origin: string): boolean {
  return !origin || /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
}

/** The extension's own files (all but config.js and the example), path relative to the folder -> content. */
export function extensionSourceFiles(srcDir = EXT_SRC_DIR): Record<string, Buffer> {
  const out: Record<string, Buffer> = {};
  const walk = (dir: string, rel: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (e.isFile() && r !== 'config.js' && r !== 'config.example.js' && !e.name.startsWith('.')) out[r] = fs.readFileSync(path.join(dir, e.name));
    }
  };
  walk(srcDir, '');
  return out;
}

/** config.js for a developer install (the store build ships an empty CONFIG). */
export function extensionConfig(serverWssUrl: string, token: string): string {
  return `export const CONFIG = {\n  server: ${JSON.stringify(serverWssUrl)},\n  token: ${JSON.stringify(token)},\n};\n`;
}

/** Builds the extension files (manifest.json, background.js, config.js) configured for `serverWssUrl` and `token`.
 *  Computers before the store version accept exactly these three; the other files go along in `extensionExtra`. */
export function extensionFiles(serverWssUrl: string, token: string, srcDir = EXT_SRC_DIR): Record<'manifest.json' | 'background.js' | 'config.js', string> {
  const manifest = fs.readFileSync(path.join(srcDir, 'manifest.json'), 'utf8');
  const background = fs.readFileSync(path.join(srcDir, 'background.js'), 'utf8');
  return { 'manifest.json': manifest, 'background.js': background, 'config.js': extensionConfig(serverWssUrl, token) };
}

/** The extension's other files (popup, confirm page, icons) as base64, for a computer without its own copy. */
export function extensionExtra(srcDir = EXT_SRC_DIR): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, buf] of Object.entries(extensionSourceFiles(srcDir))) if (name !== 'manifest.json' && name !== 'background.js') out[name] = buf.toString('base64');
  return out;
}

// Minimal pure-JS Store (method 0) ZIP creator for one-click manual download (no external dependencies).
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Packages `files` under `prefix/` into a standard uncompressed ZIP archive. */
export function buildZip(files: Record<string, string | Buffer>, prefix = 'taskdesk-chrome-extension'): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(`${prefix}/${name}`, 'utf8');
    const data = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
    const crc = crc32(data);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8
    local.writeUInt16LE(0, 8); // store
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    locals.push(local, data);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);

    offset += local.length + data.length;
  }
  const cdSize = centrals.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(centrals.length, 8);
  eocd.writeUInt16LE(centrals.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

/** Builds a ready-to-unzip extension archive with `config.js` already filled in. */
export function extensionZip(serverWssUrl: string, token: string, srcDir = EXT_SRC_DIR): Buffer {
  return buildZip({ ...extensionSourceFiles(srcDir), 'config.js': extensionConfig(serverWssUrl, token) });
}

// ---------------------------------------------------------------------------------------------------------------
// Live bridge state (per person)

export type BridgeClaimView = {
  tabId?: number;
  targetId?: string;
  title?: string;
  url?: string;
  cid: number;
  label: string;
  since: number;
};

export type BridgeStatus = {
  connected: boolean;
  version: string;
  extensionVersion: string;
  connectedAt: number | null;
  tabCount: number | null;
  clients: number;
  claims: BridgeClaimView[];
  hasToken: boolean;
};

type ClientEntry = {
  cid: number;
  ws: WebSocket;
  label: string;
  taskId?: string;
  /** Pending Target.attachToTarget / Target.createTarget calls: msg id -> targetId (or 'create'). */
  pending: Map<number | string, { method: string; targetId?: string }>;
  /** Session id -> targetId (for server-side claim enforcement & cleanup). */
  sessions: Map<string, string>;
};

type PersonBridge = {
  ext: WebSocket | null;
  alive: boolean;
  version: string;
  userAgent: string;
  extensionVersion: string;
  connectedAt: number | null;
  tabCount: number | null;
  clients: Map<number, ClientEntry>;
  nextCid: number;
  claims: TabClaims;
  extClaims: BridgeClaimView[];
};

const bridges = new Map<string, PersonBridge>();
const extWss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 * 1024 });

function bridgeOf(person: string | null | undefined): PersonBridge {
  const k = keyOf(person);
  let b = bridges.get(k);
  if (!b) {
    b = {
      ext: null,
      alive: false,
      version: '',
      userAgent: '',
      extensionVersion: '',
      connectedAt: null,
      tabCount: null,
      clients: new Map(),
      nextCid: 1,
      claims: new TabClaims(),
      extClaims: [],
    };
    bridges.set(k, b);
  }
  return b;
}

const statusListeners = new Set<(person: string | null) => void>();
export function onChromeBridgeChange(fn: (person: string | null) => void): () => void {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}

function notify(person: string | null) {
  for (const fn of statusListeners) fn(person);
  broadcast({ type: 'chromebridge', ...(person ? { person } : {}) });
}

// Keep extension links healthy across sleeps/network drops.
setInterval(() => {
  for (const [k, b] of bridges) {
    if (!b.ext || b.ext.readyState !== WebSocket.OPEN) continue;
    if (!b.alive) {
      b.ext.terminate();
      continue;
    }
    b.alive = false;
    try {
      b.ext.ping();
    } catch {}
    void k;
  }
}, 25_000).unref();

const strip = (m: Record<string, unknown>) => {
  const out = { ...m };
  delete out.cid;
  delete out.broadcast;
  return out;
};

/** Attaches an authenticated extension WebSocket for `person` (exported for tests and upgrade handler). */
export function attachBridgeExtension(person: string | null, ws: WebSocket) {
  const b = bridgeOf(person);
  if (b.ext && b.ext.readyState === WebSocket.OPEN) {
    try {
      b.ext.close(4000, 'replaced');
    } catch {}
  }
  b.ext = ws;
  b.alive = true;
  b.connectedAt = Date.now();
  b.extClaims = [];
  b.claims.clear();
  // Re-announce currently connected clients so the extension knows their labels.
  for (const c of b.clients.values()) {
    ws.send(JSON.stringify({ cid: c.cid, helloClient: { label: c.label } }));
  }
  ws.on('pong', () => {
    b.alive = true;
  });
  ws.on('message', (raw) => {
    b.alive = true;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }
    if (m.ping) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ pong: 1 }));
      return;
    }
    if (m.hello && typeof m.hello === 'object') {
      const h = m.hello as { version?: string; userAgent?: string; extensionVersion?: string; tabCount?: number };
      b.version = String(h.version ?? 'Chrome');
      b.userAgent = String(h.userAgent ?? '');
      b.extensionVersion = String(h.extensionVersion ?? '');
      if (typeof h.tabCount === 'number') b.tabCount = h.tabCount;
      notify(person);
      return;
    }
    if (typeof m.tabs === 'number') {
      if (b.tabCount !== m.tabs) {
        b.tabCount = m.tabs;
        notify(person);
      }
      return;
    }
    if (Array.isArray(m.claims)) {
      b.extClaims = m.claims as BridgeClaimView[];
      notify(person);
      return;
    }
    if (typeof m.cid === 'number') {
      const client = b.clients.get(m.cid);
      if (!client) return;
      // Track session -> targetId mapping from replies/events for server-side claim enforcement.
      if (m.id !== undefined && (typeof m.id === 'number' || typeof m.id === 'string')) {
        const pend = client.pending.get(m.id);
        if (pend) {
          client.pending.delete(m.id);
          const res = m.result as Record<string, unknown> | undefined;
          if (res && !m.error) {
            if (pend.method === 'Target.attachToTarget' && typeof res.sessionId === 'string' && pend.targetId) {
              client.sessions.set(res.sessionId, pend.targetId);
            } else if (pend.method === 'Target.createTarget' && typeof res.targetId === 'string') {
              b.claims.acquire(res.targetId, client.cid, client.label, { targetId: res.targetId });
            }
          } else if (m.error && pend.method === 'Target.attachToTarget' && pend.targetId) {
            b.claims.release(pend.targetId, client.cid);
          }
        }
      } else if (m.method === 'Target.attachedToTarget') {
        const p = m.params as { sessionId?: string; targetInfo?: { targetId?: string } } | undefined;
        if (p?.sessionId && p.targetInfo?.targetId) client.sessions.set(p.sessionId, p.targetInfo.targetId);
      } else if (m.method === 'Target.detachedFromTarget') {
        const p = m.params as { sessionId?: string } | undefined;
        if (p?.sessionId) {
          const tid = client.sessions.get(p.sessionId);
          client.sessions.delete(p.sessionId);
          if (tid) b.claims.release(tid, client.cid);
        }
      } else if (m.method === 'Target.targetDestroyed') {
        const p = m.params as { targetId?: string } | undefined;
        if (p?.targetId) b.claims.release(p.targetId);
      }
      if (client.ws.readyState === WebSocket.OPEN) client.ws.send(JSON.stringify(strip(m)));
      return;
    }
    if (m.broadcast) {
      const text = JSON.stringify(strip(m));
      for (const c of b.clients.values()) if (c.ws.readyState === WebSocket.OPEN) c.ws.send(text);
    }
  });
  ws.on('close', () => {
    if (b.ext !== ws) return;
    b.ext = null;
    b.connectedAt = null;
    b.tabCount = null;
    b.extClaims = [];
    b.claims.clear();
    notify(person);
  });
  ws.on('error', () => {});
  notify(person);
}

/** Upgrades a /chromebridge WebSocket from the person's Chrome extension. */
export function handleChromeBridgeUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer, ctx: Ctx) {
  const origin = req.headers.origin ?? '';
  if (!allowedBridgeOrigin(origin)) {
    socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\ncontent-length: 0\r\n\r\n');
    return;
  }
  let token = '';
  try {
    token = new URL(req.url ?? '/', 'http://x').searchParams.get('token') ?? '';
  } catch {
    socket.destroy();
    return;
  }
  if (!verifyBridgeToken(ctx.person, token)) {
    socket.end('HTTP/1.1 401 Unauthorized\r\nconnection: close\r\ncontent-length: 0\r\n\r\n');
    return;
  }
  extWss.handleUpgrade(req, socket, head, (ws) => attachBridgeExtension(ctx.person, ws));
}

/** Connects one CDP client (e.g. chrome-devtools-mcp for a task) to `person`'s live Chrome extension bridge. */
export function attachBridgeClient(person: string | null, ws: WebSocket, opts: { taskId?: string; label?: string } = {}) {
  const b = bridgeOf(person);
  const cid = b.nextCid++;
  const label = (opts.label || opts.taskId || `agent #${cid}`).slice(0, 80);
  const entry: ClientEntry = { cid, ws, label, taskId: opts.taskId, pending: new Map(), sessions: new Map() };
  b.clients.set(cid, entry);
  if (b.ext?.readyState === WebSocket.OPEN) b.ext.send(JSON.stringify({ cid, helloClient: { label } }));

  const fail = (id: unknown, message: string) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id, error: { code: -32000, message } }));
  };

  ws.on('message', (raw) => {
    const f = macFocusFilter(raw.toString());
    if (f.reply) {
      if (ws.readyState === WebSocket.OPEN) ws.send(f.reply);
      return;
    }
    if (f.forward === undefined) return;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(f.forward) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!b.ext || b.ext.readyState !== WebSocket.OPEN) {
      fail(m.id, 'Your Chrome extension is not connected. Open Settings › Your computer to connect Chrome.');
      return;
    }

    const method = typeof m.method === 'string' ? m.method : '';
    const params = (m.params && typeof m.params === 'object' ? m.params : {}) as Record<string, unknown>;
    const sessionId = typeof m.sessionId === 'string' ? m.sessionId : '';

    // Server-side per-tab claim enforcement (mirrors background.js so older extensions are covered too).
    if (sessionId) {
      const targetId = entry.sessions.get(sessionId);
      if (targetId) {
        const res = b.claims.acquire(targetId, cid, label, { targetId });
        if (!res.ok) return fail(m.id, res.message);
      }
    } else if (method === 'Target.attachToTarget' || method === 'Target.closeTarget') {
      const targetId = typeof params.targetId === 'string' ? params.targetId : '';
      if (targetId) {
        const res = b.claims.acquire(targetId, cid, label, { targetId });
        if (!res.ok) return fail(m.id, res.message);
        if (method === 'Target.attachToTarget' && (typeof m.id === 'number' || typeof m.id === 'string')) {
          entry.pending.set(m.id, { method, targetId });
        } else if (method === 'Target.closeTarget') {
          b.claims.release(targetId, cid);
        }
      }
    } else if (method === 'Target.createTarget') {
      if (typeof m.id === 'number' || typeof m.id === 'string') entry.pending.set(m.id, { method });
    } else if (method === 'Target.detachFromTarget') {
      const sid = typeof params.sessionId === 'string' ? params.sessionId : '';
      const targetId = sid ? entry.sessions.get(sid) : undefined;
      if (sid) entry.sessions.delete(sid);
      if (targetId) b.claims.release(targetId, cid);
    }

    // The server's own fields last, and none of the extension's control keys from a client: a client cannot speak
    // as another client (cid) or reload or end the extension's sessions.
    const { cid: _c, label: _l, reload: _r, clientGone: _g, helloClient: _h, ...frame } = m as Record<string, unknown>;
    b.ext.send(JSON.stringify({ ...frame, cid, label }));
  });

  const end = () => {
    if (!b.clients.delete(cid)) return;
    b.claims.releaseClient(cid);
    if (b.ext?.readyState === WebSocket.OPEN) b.ext.send(JSON.stringify({ cid, clientGone: true }));
  };
  ws.on('close', end);
  ws.on('error', end);
}

/** Sends a remote reload command to `person`'s connected extension (zero clicks on the Mac). */
export function reloadBridgeExtension(person: string | null | undefined): boolean {
  const b = bridges.get(keyOf(person));
  if (!b?.ext || b.ext.readyState !== WebSocket.OPEN) return false;
  b.ext.send(JSON.stringify({ reload: true }));
  return true;
}

/** Whether `person`'s Chrome extension is connected right now. */
export function chromeBridgeOnline(person: string | null | undefined): { online: boolean; version: string } {
  const b = bridges.get(keyOf(person));
  const online = !!b?.ext && b.ext.readyState === WebSocket.OPEN;
  return { online, version: online ? b!.version || 'Chrome' : '' };
}

/** Full status of `person`'s Chrome bridge for the Settings UI and API. */
export function chromeBridgeStatus(person: string | null | undefined): BridgeStatus {
  const b = bridges.get(keyOf(person));
  const connected = !!b?.ext && b.ext.readyState === WebSocket.OPEN;
  const claims = connected
    ? b!.extClaims.length
      ? b!.extClaims
      : b!.claims.list().map((c) => ({ targetId: c.targetId ?? c.tabKey, title: c.title, url: c.url, cid: c.cid, label: c.label, since: c.since }))
    : [];
  return {
    connected,
    version: connected ? b!.version || 'Chrome' : '',
    extensionVersion: connected ? b!.extensionVersion : '',
    connectedAt: connected ? b!.connectedAt : null,
    tabCount: connected ? b!.tabCount : null,
    clients: b?.clients.size ?? 0,
    claims,
    hasToken: !!getBridgeToken(person),
  };
}

/** Derives the extension's wss://.../chromebridge URL from the incoming request host (or TASKDESK_PUBLIC_HOSTS). */
export function bridgeWsUrl(host: string): string {
  const clean = host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const local = /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(clean);
  return `${local ? 'ws' : 'wss'}://${clean}/chromebridge`;
}

// ---------------------------------------------------------------------------------------------------------------
// Pairing the Chrome Web Store extension (one build for every server): the person's Settings click makes a one-time
// code; the extension's own confirm page (connect.html) trades it for the person's bridge token at /chromebridge/pair.
// The code never gives access by itself: it is single use, lives 10 minutes, and the trade must come from a Chrome
// extension origin with the same person (Tailscale login) as the one who made it.

/** The published extension's id (Chrome Web Store); empty until it is published. TASKDESK_CHROME_EXTENSION_ID overrides. */
export const CHROME_STORE_ID = '';
export function chromeStoreId(): string {
  const id = (process.env.TASKDESK_CHROME_EXTENSION_ID ?? CHROME_STORE_ID).trim();
  return /^[a-p]{32}$/.test(id) ? id : '';
}
export function chromeStoreUrl(): string {
  const id = chromeStoreId();
  return id ? `https://chromewebstore.google.com/detail/${id}` : '';
}

const PAIR_MS = 10 * 60_000;
const PAIR_TRIES = 5;
type PairCode = { code: string; until: number; tries: number };
const pairCodes = new Map<string, PairCode>();

/** A new one-time pairing code for `person` (replaces an older one). */
export function issuePairCode(person: string | null | undefined, now = Date.now()): { code: string; expiresAt: number } {
  const code = crypto.randomBytes(16).toString('hex');
  pairCodes.set(keyOf(person), { code, until: now + PAIR_MS, tries: 0 });
  return { code, expiresAt: now + PAIR_MS };
}

/** Trades `person`'s pairing code for their bridge token; null when it is wrong, used or expired. Five wrong tries end the code. */
export function redeemPairCode(person: string | null | undefined, given: string, now = Date.now()): string | null {
  const k = keyOf(person);
  const p = pairCodes.get(k);
  if (!p || now > p.until) {
    pairCodes.delete(k);
    return null;
  }
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(p.code);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    if (++p.tries >= PAIR_TRIES) pairCodes.delete(k);
    return null;
  }
  pairCodes.delete(k);
  return getOrCreateBridgeToken(person);
}

/** What Settings shows for "Connect": the code, the extension's confirm page (when the store id is known) and a paste code. */
export function pairOffer(person: string | null | undefined, serverWssUrl: string, now = Date.now()) {
  const { code, expiresAt } = issuePairCode(person, now);
  const pasteCode = `tdc1.${Buffer.from(JSON.stringify({ s: serverWssUrl, c: code })).toString('base64url')}`;
  const id = chromeStoreId();
  const hash = `s=${encodeURIComponent(serverWssUrl)}&c=${code}`;
  return { code, expiresAt, server: serverWssUrl, pasteCode, connectUrl: id ? `chrome-extension://${id}/connect.html#${hash}` : '', storeUrl: chromeStoreUrl() };
}

/** POST /chromebridge/pair from the extension's confirm page: {code} -> {token}. Only a Chrome extension origin. */
export async function handleChromeBridgePair(req: http.IncomingMessage, res: http.ServerResponse, ctx: Ctx) {
  const origin = String(req.headers.origin ?? '');
  const ext = /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
  // The extension has no host permissions, so it reads the answer through CORS: allowed for that extension origin only.
  const send = (code: number, body: unknown) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(ext ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {}) });
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'POST' || !ext) return send(403, { error: 'Only the Taskdesk Chrome extension can pair.' });
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) return send(413, { error: 'too large' });
  }
  let code = '';
  try {
    code = String((JSON.parse(body) as { code?: unknown }).code ?? '');
  } catch {
    return send(400, { error: 'bad request' });
  }
  const token = redeemPairCode(ctx.person, code);
  if (!token) return send(401, { error: 'This connect code is wrong, used or expired. Click Connect in Taskdesk again.' });
  return send(200, { token });
}

/** Clears pairing codes (tests only). */
export function _resetPairCodes() {
  pairCodes.clear();
}

/** Resets live in-memory state (tests only). */
export function _resetChromeBridges() {
  for (const b of bridges.values()) {
    try {
      b.ext?.close();
    } catch {}
    for (const c of b.clients.values()) {
      try {
        c.ws.close();
      } catch {}
    }
  }
  bridges.clear();
}
