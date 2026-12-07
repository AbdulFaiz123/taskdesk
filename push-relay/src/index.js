// Taskdesk push relay (Cloudflare Worker). A self-hosted Taskdesk server has no Apple push key for the public iPhone
// app, so it sends through here (server/pushrelay.ts). What the relay sees and keeps is the minimum to deliver:
//   - a phone's APNs device token, its environment and the hash of a secret (one row per phone, deleted after 90 days
//     without a send or when Apple says the token is gone),
//   - per send: the phone's handle, an encrypted blob only the phone can open (AES-256-GCM with a key the phone gave
//     its own server), the badge number and an opaque collapse id. Never a task, a question or a name.
// The notification Apple delivers always says "Taskdesk / A task needs you"; the app's notification service extension
// (ios/TaskdeskNotify) replaces that with the decrypted text on the phone. Without the key nobody can put their own
// text on the screen. Limits: 20 sign-ups per network address and hour, 200 sends per phone and hour, 2000 per day.
// API (JSON, POST): /api/taskdesk-push/v1/register {token, env} → {handle, secret}
//                   /api/taskdesk-push/v1/send {handle, secret, type, sealed?, badge?, collapse?, urgent?} → {ok}
//                   /api/taskdesk-push/v1/unregister {handle, secret} → {ok}
// Spec and deploy: push-relay/README.md.

const BASE = '/api/taskdesk-push/v1';
const MAX_BODY = 8 * 1024;
export const LIMITS = { registerPerHour: 20, sendPerHour: 200, sendPerDay: 2000 };
const HOSTS = { production: 'https://api.push.apple.com', development: 'https://api.sandbox.push.apple.com' };
const TOKEN_RE = /^[0-9a-f]{64,200}$/;
const ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const SEALED_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const COLLAPSE_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const GENERIC = { title: 'Taskdesk', body: 'A task needs you' };

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

/** A sign-up: an APNs token (hex) and its environment. */
export function checkRegister(b) {
  if (!b || typeof b !== 'object') return { error: 'invalid' };
  const token = typeof b.token === 'string' ? b.token.toLowerCase() : '';
  if (!TOKEN_RE.test(token)) return { error: 'invalid', field: 'token' };
  const env = b.env === 'development' ? 'development' : 'production';
  return { token, env };
}

/** A send: who (handle + secret) and what (type, the sealed blob, badge, collapse id, urgent). */
export function checkSend(b) {
  if (!b || typeof b !== 'object') return { error: 'invalid' };
  if (typeof b.handle !== 'string' || !ID_RE.test(b.handle)) return { error: 'invalid', field: 'handle' };
  if (typeof b.secret !== 'string' || !ID_RE.test(b.secret)) return { error: 'invalid', field: 'secret' };
  const type = ['alert', 'background', 'badge'].includes(b.type) ? b.type : null;
  if (!type) return { error: 'invalid', field: 'type' };
  let sealed;
  if (type !== 'badge') {
    if (typeof b.sealed !== 'string' || b.sealed.length > 3000 || b.sealed.length < 40 || !SEALED_RE.test(b.sealed)) return { error: 'invalid', field: 'sealed' };
    sealed = b.sealed;
  }
  let badge;
  if (b.badge !== undefined && b.badge !== null) {
    if (!Number.isInteger(b.badge) || b.badge < 0 || b.badge > 9999) return { error: 'invalid', field: 'badge' };
    badge = b.badge;
  }
  if (type === 'badge' && badge === undefined) return { error: 'invalid', field: 'badge' };
  let collapse;
  if (b.collapse !== undefined) {
    if (typeof b.collapse !== 'string' || !COLLAPSE_RE.test(b.collapse)) return { error: 'invalid', field: 'collapse' };
    collapse = b.collapse;
  }
  return { handle: b.handle, secret: b.secret, type, sealed, badge, collapse, urgent: b.urgent === true };
}

/** What goes to Apple: a fixed text the phone replaces, the blob, the badge. Nothing else from the sender. */
export function apnsPayload(s) {
  if (s.type === 'badge') return { aps: { badge: s.badge } };
  if (s.type === 'background') return { aps: { 'content-available': 1 }, e: s.sealed };
  const aps = { alert: { ...GENERIC }, sound: 'default', 'mutable-content': 1 };
  if (s.badge !== undefined) aps.badge = s.badge;
  if (s.urgent) aps['interruption-level'] = 'time-sensitive';
  return { aps, e: s.sealed };
}

export function apnsHeaders(s, topic) {
  const background = s.type === 'background';
  return {
    'apns-topic': topic,
    'apns-push-type': background ? 'background' : 'alert',
    'apns-priority': background ? '5' : '10',
    ...(!background && s.collapse ? { 'apns-collapse-id': s.collapse } : {}),
  };
}

// ---------- crypto helpers ----------

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomId = (bytes = 24) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
export async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function sameHex(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

let jwt = null; // { token, at, kid }
async function providerToken(env) {
  if (jwt && jwt.kid === env.APNS_KEY_ID && Date.now() - jwt.at < 40 * 60_000) return jwt.token;
  const pem = atob(env.APNS_KEY.trim());
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const head = enc({ alg: 'ES256', kid: env.APNS_KEY_ID });
  const claims = enc({ iss: env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) });
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${claims}`));
  jwt = { token: `${head}.${claims}.${b64url(sig)}`, at: Date.now(), kid: env.APNS_KEY_ID };
  return jwt.token;
}

async function toApple(env, apnsEnv, token, s) {
  const r = await fetch(`${HOSTS[apnsEnv]}/3/device/${token}`, {
    method: 'POST',
    headers: { authorization: `bearer ${await providerToken(env)}`, ...apnsHeaders(s, env.TOPIC) },
    body: JSON.stringify(apnsPayload(s)),
  });
  let reason;
  if (r.status !== 200) {
    try {
      reason = (await r.json()).reason;
    } catch {
      reason = undefined;
    }
  }
  return { status: r.status, reason };
}

// ---------- limits ----------

/** Counts one event in a bucket and says whether it is over the limit. */
async function over(db, key, limit, seconds) {
  const now = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(now / seconds);
  const row = await db
    .prepare('INSERT INTO counts (k, n, until) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n')
    .bind(`${key}:${seconds}:${bucket}`, (bucket + 2) * seconds)
    .first();
  return (row?.n ?? 0) > limit;
}

// ---------- routes ----------

async function register(req, env) {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
  // Only a hash of the address, and only in the hourly counter.
  if (await over(env.DB, `ip:${(await sha256(ip)).slice(0, 32)}`, LIMITS.registerPerHour, 3600)) return json(429, { ok: false, error: 'rate_limited' }, { 'retry-after': '3600' });
  const b = checkRegister(await req.json().catch(() => null));
  if (b.error) return json(400, { ok: false, ...b });
  const handle = randomId(18);
  const secret = randomId(24);
  const now = Date.now();
  // One row per phone: a new sign-up of the same token replaces the old handle.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM devices WHERE token = ?').bind(b.token),
    env.DB.prepare('INSERT INTO devices (handle, token, env, secret_hash, created, last) VALUES (?, ?, ?, ?, ?, ?)').bind(handle, b.token, b.env, await sha256(secret), now, now),
  ]);
  return json(200, { ok: true, handle, secret });
}

async function device(env, handle, secret) {
  const row = await env.DB.prepare('SELECT handle, token, env, secret_hash FROM devices WHERE handle = ?').bind(handle).first();
  if (!row || !sameHex(row.secret_hash, await sha256(secret))) return null;
  return row;
}

async function send(req, env) {
  const s = checkSend(await req.json().catch(() => null));
  if (s.error) return json(400, { ok: false, ...s });
  const row = await device(env, s.handle, s.secret);
  if (!row) return json(401, { ok: false, error: 'unknown' });
  if ((await over(env.DB, `h:${s.handle}`, LIMITS.sendPerHour, 3600)) || (await over(env.DB, `h:${s.handle}`, LIMITS.sendPerDay, 86400))) {
    return json(429, { ok: false, error: 'rate_limited' }, { 'retry-after': '600' });
  }
  let r = await toApple(env, row.env, row.token, s);
  if (r.status === 400 && r.reason === 'BadDeviceToken') {
    // A development build's token tried on production (or back): once in the other environment.
    const other = row.env === 'production' ? 'development' : 'production';
    const again = await toApple(env, other, row.token, s);
    if (again.status === 200) await env.DB.prepare('UPDATE devices SET env = ? WHERE handle = ?').bind(other, s.handle).run();
    r = again;
  }
  if (r.status === 200) {
    await env.DB.prepare('UPDATE devices SET last = ? WHERE handle = ?').bind(Date.now(), s.handle).run();
    return json(200, { ok: true });
  }
  if (r.status === 410 || (r.status === 400 && (r.reason === 'BadDeviceToken' || r.reason === 'DeviceTokenNotForTopic'))) {
    await env.DB.prepare('DELETE FROM devices WHERE handle = ?').bind(s.handle).run();
    return json(410, { ok: false, error: 'gone', reason: r.reason ?? 'Unregistered' });
  }
  if (r.status === 429 || r.status >= 500) return json(503, { ok: false, error: 'apple_unavailable', reason: r.reason }, { 'retry-after': '60' });
  return json(502, { ok: false, error: 'apple_refused', reason: r.reason ?? String(r.status) });
}

async function unregister(req, env) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b.handle !== 'string' || typeof b.secret !== 'string' || !ID_RE.test(b.handle) || !ID_RE.test(b.secret)) return json(400, { ok: false, error: 'invalid' });
  const row = await device(env, b.handle, b.secret);
  if (row) await env.DB.prepare('DELETE FROM devices WHERE handle = ?').bind(b.handle).run();
  return json(200, { ok: true });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === BASE && req.method === 'GET') return json(200, { ok: true, service: 'taskdesk.push-relay/1', topic: env.TOPIC, paused: env.PAUSED === '1' });
    if (req.method !== 'POST') return json(405, { ok: false, error: 'method' });
    if (!(req.headers.get('content-type') ?? '').includes('application/json')) return json(415, { ok: false, error: 'json_only' });
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return json(413, { ok: false, error: 'too_large' });
    if (env.PAUSED === '1') return json(503, { ok: false, error: 'paused' }, { 'retry-after': '600' });
    try {
      if (url.pathname === `${BASE}/register`) return await register(req, env);
      if (url.pathname === `${BASE}/send`) return await send(req, env);
      if (url.pathname === `${BASE}/unregister`) return await unregister(req, env);
    } catch (e) {
      console.error(`relay error: ${e instanceof Error ? e.name : 'unknown'}`); // never the request
      return json(500, { ok: false, error: 'internal' });
    }
    return json(404, { ok: false, error: 'not_found' });
  },
  async scheduled(_event, env) {
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM devices WHERE last < ?').bind(now - 90 * 86400_000),
      env.DB.prepare('DELETE FROM counts WHERE until < ?').bind(Math.floor(now / 1000)),
    ]);
  },
};
