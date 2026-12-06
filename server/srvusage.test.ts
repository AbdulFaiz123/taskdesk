// The usage overview on a one-person server: Refresh (?refresh=1) asks Claude now, and fresh numbers with room
// left end a limit noted earlier (an upgraded plan), so the apps stop showing it. Claude is a fake fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-srvusage-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
process.env.TASKDESK_DATA = dir;
process.env.TASKDESK_SECRETS_DIR = path.join(dir, 'secrets');
process.env.TASKDESK_MODE = 'server';
process.env.TASKDESK_ACCOUNT_MAIN_TOKEN = 'tok-main';
process.env.TASKDESK_ACCOUNT_MAIN_EMAIL = 'main@example.com';

let pct = 100;
let calls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request) => {
  if (!String(input).includes('/api/oauth/usage')) throw new Error('unexpected');
  calls++;
  const reset = new Date(Date.now() + 3 * 3600_000).toISOString();
  return new Response(JSON.stringify({ five_hour: { utilization: pct, resets_at: reset }, seven_day: { utilization: 20, resets_at: reset } }), { status: 200 });
}) as typeof fetch;
process.on('exit', () => {
  globalThis.fetch = realFetch;
});

const accounts = await import('./accounts.ts');

test('refresh asks again at once and an upgraded plan ends the limit', async () => {
  accounts.serverLimitHit('main@example.com', Date.now() + 3 * 3600_000);
  let [a] = await accounts.listAccounts();
  assert.equal(a.usage?.fiveHour?.pct, 100);
  assert.ok(a.limitedUntil, 'still at 100 %: the limit stays');
  pct = 3; // upgraded
  const n = calls;
  [a] = await accounts.listAccounts();
  assert.equal(calls, n, 'numbers from a moment ago: not asked again without refresh');
  [a] = await accounts.listAccounts(true);
  assert.equal(calls, n + 1);
  assert.equal(a.usage?.fiveHour?.pct, 3);
  assert.equal(a.limitedUntil, null);
});
