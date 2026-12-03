// browserReady (browser.ts): a session that starts right after a service restart waits for the server browser, so
// it gets its browser tools; it never waits longer than the limit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TASKDESK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'td-bready-'));
const { browserReady } = await import('./browser.ts');

test('waits until the browser is up', async () => {
  let calls = 0;
  const t0 = Date.now();
  assert.equal(await browserReady('bob', 5_000, () => ++calls >= 3), true);
  assert.ok(Date.now() - t0 >= 400 && Date.now() - t0 < 3_000);
});

test('gives up after the limit', async () => {
  const t0 = Date.now();
  assert.equal(await browserReady('bob', 600, () => false), false);
  assert.ok(Date.now() - t0 >= 600 && Date.now() - t0 < 2_000);
});

test('no wait when it is up', async () => {
  const t0 = Date.now();
  assert.equal(await browserReady(null, 5_000, () => true), true);
  assert.ok(Date.now() - t0 < 100);
});
