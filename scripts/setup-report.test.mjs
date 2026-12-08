// The server's setup reporter (scripts/server/setup-report.mjs): its pure parts, and the vectors in
// electron/setupclaim.cases.json that the desktop app and the website open (electron/setupclaim.test.cjs).
// A change of the format: UPDATE_CASES=1 node --test scripts/setup-report.test.mjs writes them again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyStep, deriveKeys, freshState, guessProvider, idOf, parseClaim, publicV4, run, scrub, seal } from './server/setup-report.mjs';

const CASES = new URL('../electron/setupclaim.cases.json', import.meta.url);
const bytes = (n, from) => Buffer.from(Array.from({ length: n }, (_, i) => (from + i * 7) & 0xff));

function makeCases() {
  const cases = [];
  for (const [n, state] of [
    [1, { ...freshState('', 1_800_000_000_000), current: 'The server started.' }],
    [2, { ...freshState('', 1_800_000_000_000), server: { ip: '192.0.2.10', meshHost: '192-0-2-10.sslip.io', provider: 'aws' }, join: { code: 'taskdesk://join?control=https%3A%2F%2F192-0-2-10.sslip.io&target=taskdesk.mesh.internal%3A80&key=hskey-auth-0123456789abcdef', until: 1_800_001_800_000 }, current: 'Über alles: “quotes” ✓' }],
  ]) {
    const key = bytes(32, n * 13);
    const id = idOf(deriveKeys(key).write);
    const token = `tdc1_${id}_${key.toString('base64url')}`;
    const s = { ...state, id, seq: n };
    const nonce = bytes(12, n * 17);
    cases.push({ claim: token, nonce: nonce.toString('base64url'), write: deriveKeys(parseClaim(token).key).write, state: s, sealed: seal(s, deriveKeys(parseClaim(token).key).aes, nonce) });
  }
  return { about: 'Written by scripts/setup-report.test.mjs (UPDATE_CASES=1): the server seals, electron/setupclaim.cjs opens.', cases };
}

test('the vectors in electron/setupclaim.cases.json are what the reporter seals', () => {
  const want = `${JSON.stringify(makeCases(), null, 2)}\n`;
  if (process.env.UPDATE_CASES === '1') fs.writeFileSync(CASES, want);
  assert.equal(fs.readFileSync(CASES, 'utf8'), want);
});

test('a claim token: fixed lengths (an _ inside base64url never confuses the split), the id belongs to the key', () => {
  const key = `${'_'.repeat(42)}A`;
  const id = idOf(deriveKeys(Buffer.from(key, 'base64url')).write);
  assert.equal(parseClaim(`tdc1_${id}_${key}\n`).id, id);
  assert.equal(parseClaim('tdc1_short_key'), null);
  assert.equal(parseClaim(`tdc2_${id}_${key}`), null);
  // Another id with the same key (a token changed by hand, or an id someone wants to take): refused.
  assert.equal(parseClaim(`tdc1_${'A'.repeat(22)}_${key}`), null);
});

test('provider from DMI and host name', () => {
  assert.equal(guessProvider({ vendor: 'Amazon EC2', product: 't3.large' }), 'aws');
  assert.equal(guessProvider({ vendor: 'Google', product: 'Google Compute Engine' }), 'gcp');
  assert.equal(guessProvider({ vendor: 'Hetzner', product: 'vServer' }), 'hetzner');
  assert.equal(guessProvider({ vendor: 'DigitalOcean', product: 'Droplet' }), 'digitalocean');
  assert.equal(guessProvider({ vendor: 'Microsoft Corporation', product: 'Virtual Machine' }), 'azure');
  assert.equal(guessProvider({ vendor: 'QEMU', product: 'Standard PC', hostname: 'srv123456.hstgr.cloud' }), 'hostinger');
  assert.equal(guessProvider({ vendor: 'QEMU', hostname: 'vmi1234567.contaboserver.net' }), 'contabo');
  assert.equal(guessProvider({ vendor: 'UpCloud', product: 'Cloud Server' }), 'upcloud');
  assert.equal(guessProvider({ vendor: 'IONOS', product: 'Cloud Server' }), 'ionos');
  assert.equal(guessProvider({ vendor: 'QEMU', hostname: 'box' }), 'other');
});

test('public address: private ranges are not', () => {
  assert.equal(publicV4('1.1.1.1 via 192.0.2.1 dev eth0 src 192.0.2.10 uid 0'), '192.0.2.10');
  assert.equal(publicV4('1.1.1.1 via 10.0.0.1 dev ens5 src 10.0.0.12 uid 0'), '');
  assert.equal(publicV4('1.1.1.1 dev tailscale0 src 100.64.0.3 uid 0'), '');
  assert.equal(publicV4(''), '');
});

test('scrub: no tokens, keys, codes or long secrets in the log tail', () => {
  const line = scrub('\x1b[31mjoin taskdesk://join?control=x&key=hskey-auth-abc TS_AUTHKEY=tskey-auth-k1 tdc1_abc_def password: hunter2 ' + 'ghp' + '_' + '0123456789'.repeat(4) + '\x1b[0m');
  assert.doesNotMatch(line, /hskey-auth-abc|tskey-auth-k1|tdc1_abc|hunter2|ghp_0123|\x1b/);
});

test('steps: since, text, log only on failure', () => {
  const s = freshState('id', 1000);
  applyStep(s, 'install', 'running', 'apt', 2000);
  assert.equal(s.steps.find((x) => x.id === 'install').since, 2000);
  assert.equal(s.current, 'apt');
  applyStep(s, 'install', 'failed', 'broke', 3000, () => ['a', 'b']);
  assert.deepEqual(s.log, ['a', 'b']);
  applyStep(s, 'install', 'running', 'again', 4000);
  assert.equal(s.log, undefined);
  assert.throws(() => applyStep(s, 'nope', 'done'), /unknown step/);
});

test('never fails the install: no claim, a bad relay, a relay down', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-report-'));
  const env = { TASKDESK_CLAIM_FILE: path.join(dir, 'claim'), TASKDESK_SETUP_STATE: path.join(dir, 's.json'), TASKDESK_SETUP_RELAY: 'https://relay.example.com/v1' };
  assert.equal(await run(['init'], env, { fetch: () => assert.fail('no claim, no request') }), '');
  fs.writeFileSync(env.TASKDESK_CLAIM_FILE, 'not a token');
  assert.match(await run(['init'], env), /no valid token/);
  const c = makeCases().cases[0];
  fs.writeFileSync(env.TASKDESK_CLAIM_FILE, c.claim);
  assert.equal(await run(['init'], { ...env, TASKDESK_SETUP_RELAY: 'off' }, { fetch: () => assert.fail('off') }), '');
  assert.match(await run(['init'], { ...env, TASKDESK_SETUP_RELAY: 'http://relay.example.com' }), /https/);
  await assert.rejects(run(['step', 'code', 'done'], env, { fetch: async () => new Response('', { status: 503 }), dmi: {}, route: '' }), /503/);
  // The state is kept for the next try, seq grows.
  const s1 = JSON.parse(fs.readFileSync(env.TASKDESK_SETUP_STATE, 'utf8'));
  assert.equal(s1.steps.find((x) => x.id === 'code').status, 'done');
  const seen = [];
  await run(['step', 'install', 'running'], env, { fetch: async (url, init) => (seen.push({ url, init }), new Response('{"ok":true}', { status: 200 })) });
  assert.equal(seen[0].url, `https://relay.example.com/v1/s/${parseClaim(c.claim).id}`);
  assert.equal(seen[0].init.headers.authorization, `Bearer ${c.write}`);
  assert.ok(JSON.parse(seen[0].init.body).seq > s1.seq);
  assert.ok(!seen[0].init.body.includes(c.claim.slice(28)), 'the key never leaves the server');
  fs.rmSync(dir, { recursive: true, force: true });
});
