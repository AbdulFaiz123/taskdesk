// The push relay end to end against an in-memory D1 (node:sqlite) and a fake Apple.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './fake-d1.mjs';
import { generateKeyPairSync } from 'node:crypto';
import relay, { apnsPayload, checkSend, GENERIC, LIMITS } from './src/index.js';

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const env = (DB) => ({ DB, TOPIC: 'ai.example.app', PAUSED: '0', APNS_KEY: Buffer.from(pem).toString('base64'), APNS_KEY_ID: 'KEYIDXXXXX', APNS_TEAM_ID: 'TEAMIDXXXX' });

let apple = [];
let answer = () => ({ status: 200 });
globalThis.fetch = async (url, init) => {
  apple.push({ url, headers: init.headers, body: JSON.parse(init.body) });
  const a = answer(url);
  return new Response(a.status === 200 ? '' : JSON.stringify({ reason: a.reason }), { status: a.status });
};

const call = (e, path, body, ip = '192.0.2.1') =>
  relay.fetch(new Request(`https://example.com/api/taskdesk-push/v1/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify(body) }), e);

const TOKEN = 'ab'.repeat(32);
const SEALED = Buffer.alloc(80, 7).toString('base64');

test('register, send: Apple gets only the fixed text, the blob and the badge', async () => {
  const e = env(fakeD1());
  apple = [];
  answer = () => ({ status: 200 });
  const reg = await (await call(e, 'register', { token: TOKEN, env: 'production' })).json();
  assert.equal(reg.ok, true);
  const r = await call(e, 'send', { handle: reg.handle, secret: reg.secret, type: 'alert', sealed: SEALED, badge: 3, collapse: 'abc123', urgent: true, title: 'leak?' });
  assert.equal(r.status, 200);
  assert.equal(apple.length, 1);
  assert.match(apple[0].url, /api\.push\.apple\.com\/3\/device\/abab/);
  assert.deepEqual(apple[0].body, { aps: { alert: GENERIC, sound: 'default', 'mutable-content': 1, badge: 3, 'interruption-level': 'time-sensitive' }, e: SEALED });
  assert.equal(apple[0].headers['apns-topic'], 'ai.example.app');
  assert.equal(apple[0].headers['apns-collapse-id'], 'abc123');
  assert.match(apple[0].headers.authorization, /^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
});

test('a wrong secret or an unknown handle sends nothing', async () => {
  const e = env(fakeD1());
  apple = [];
  const reg = await (await call(e, 'register', { token: TOKEN })).json();
  assert.equal((await call(e, 'send', { handle: reg.handle, secret: 'x'.repeat(32), type: 'badge', badge: 1 })).status, 401);
  assert.equal((await call(e, 'send', { handle: 'y'.repeat(24), secret: reg.secret, type: 'badge', badge: 1 })).status, 401);
  assert.equal(apple.length, 0);
});

test('a new sign-up of the same phone replaces the old handle', async () => {
  const e = env(fakeD1());
  const a = await (await call(e, 'register', { token: TOKEN })).json();
  const b = await (await call(e, 'register', { token: TOKEN })).json();
  assert.notEqual(a.handle, b.handle);
  assert.equal((await call(e, 'send', { handle: a.handle, secret: a.secret, type: 'badge', badge: 0 })).status, 401);
  assert.equal((await call(e, 'send', { handle: b.handle, secret: b.secret, type: 'badge', badge: 0 })).status, 200);
});

test('limits: sends per phone and hour, sign-ups per address and hour', async () => {
  const e = env(fakeD1());
  answer = () => ({ status: 200 });
  const reg = await (await call(e, 'register', { token: TOKEN })).json();
  let last;
  for (let i = 0; i <= LIMITS.sendPerHour; i++) last = await call(e, 'send', { handle: reg.handle, secret: reg.secret, type: 'badge', badge: 1 });
  assert.equal(last.status, 429);
  for (let i = 0; i < LIMITS.registerPerHour; i++) await call(e, 'register', { token: (i + 10).toString(16).padStart(2, '0').repeat(32) }, '192.0.2.9');
  assert.equal((await call(e, 'register', { token: 'cd'.repeat(32) }, '192.0.2.9')).status, 429);
  assert.equal((await call(e, 'register', { token: 'cd'.repeat(32) }, '192.0.2.10')).status, 200);
});

test('a token Apple no longer knows is deleted and the server hears 410', async () => {
  const e = env(fakeD1());
  const reg = await (await call(e, 'register', { token: TOKEN })).json();
  answer = () => ({ status: 410, reason: 'Unregistered' });
  assert.equal((await call(e, 'send', { handle: reg.handle, secret: reg.secret, type: 'alert', sealed: SEALED })).status, 410);
  assert.equal(e.DB.db.prepare('SELECT COUNT(*) AS n FROM devices').get().n, 0);
});

test('a development token is tried in the sandbox once and remembered there', async () => {
  const e = env(fakeD1());
  apple = [];
  const reg = await (await call(e, 'register', { token: TOKEN, env: 'production' })).json();
  answer = (url) => (url.includes('sandbox') ? { status: 200 } : { status: 400, reason: 'BadDeviceToken' });
  assert.equal((await call(e, 'send', { handle: reg.handle, secret: reg.secret, type: 'alert', sealed: SEALED })).status, 200);
  assert.equal(e.DB.db.prepare('SELECT env FROM devices').get().env, 'development');
});

test('input checks', () => {
  const ok = { handle: 'h'.repeat(24), secret: 's'.repeat(32) };
  assert.equal(checkSend({ ...ok, type: 'alert' }).field, 'sealed');
  assert.equal(checkSend({ ...ok, type: 'alert', sealed: '<b>hello</b>'.repeat(5) }).field, 'sealed');
  assert.equal(checkSend({ ...ok, type: 'alert', sealed: SEALED, collapse: 'task id with spaces' }).field, 'collapse');
  assert.equal(checkSend({ ...ok, type: 'badge' }).field, 'badge');
  assert.equal(checkSend({ ...ok, type: 'push' }).field, 'type');
  assert.deepEqual(apnsPayload({ type: 'background', sealed: SEALED }), { aps: { 'content-available': 1 }, e: SEALED });
});
