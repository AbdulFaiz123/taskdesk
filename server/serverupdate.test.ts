// Server updates from the app: the status file is read defensively, requests are checked and written as plain words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-srvupdate-'));
process.env.TASKDESK_DATA = path.join(dir, 'data');
process.env.TASKDESK_UPDATE_STATUS = path.join(dir, 'status.json');
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';

const { parseStatus, readRequest, requestUpdate, serverUpdate } = await import('./serverupdate.ts');

test('parseStatus: no file = not set up; odd values are dropped', () => {
  assert.deepEqual(parseStatus(null), { installed: false });
  assert.deepEqual(parseStatus('not json'), { installed: true });
  assert.deepEqual(
    parseStatus(JSON.stringify({ running: 'abc1234def5678', channel: 'trunk', auto: true, state: 'current', checkedAt: 1_800_000_000, message: 'ok' })),
    { installed: true, running: 'abc1234def56', channel: 'trunk', auto: true, state: 'current', checkedAt: 1_800_000_000_000, message: 'ok' },
  );
  assert.deepEqual(parseStatus(JSON.stringify({ running: '$(rm -rf /)', channel: 'beta', auto: 'yes', state: 'weird' })), { installed: true });
});

test('parseStatus: while it waits, the working tasks and when it updates anyway', () => {
  const w = parseStatus(JSON.stringify({ state: 'waiting', working: 3, waitUntil: 1_800_000_600 }));
  assert.equal(w.working, 3);
  assert.equal(w.waitUntil, 1_800_000_600_000);
  // Only while it waits, and only sane numbers.
  assert.equal(parseStatus(JSON.stringify({ state: 'current', working: 3, waitUntil: 1_800_000_600 })).working, undefined);
  assert.equal(parseStatus(JSON.stringify({ state: 'waiting', working: -1, waitUntil: 'soon' })).working, undefined);
  assert.equal(parseStatus(JSON.stringify({ state: 'waiting', working: 1.5 })).working, undefined);
});

test('readRequest: only now, stable|trunk and a boolean auto', () => {
  assert.deepEqual(readRequest({ now: true }), { now: true });
  assert.deepEqual(readRequest({ channel: 'stable', auto: false }), { channel: 'stable', auto: false });
  assert.equal(typeof readRequest({}), 'string');
  assert.equal(typeof readRequest({ channel: 'main' }), 'string');
  assert.equal(typeof readRequest({ auto: 'off' }), 'string');
  assert.equal(typeof readRequest({ now: 1 }), 'string');
});

test('requestUpdate: writes the words the root script reads, `now` last', () => {
  const req = path.join(dir, 'req');
  requestUpdate({ channel: 'trunk', auto: false }, req);
  assert.equal(fs.readFileSync(path.join(req, 'channel'), 'utf8'), 'trunk\n');
  assert.equal(fs.readFileSync(path.join(req, 'auto'), 'utf8'), 'off\n');
  assert.equal(fs.readFileSync(path.join(req, 'now'), 'utf8'), 'settings\n');
  requestUpdate({ now: true }, req);
  assert.equal(fs.readFileSync(path.join(req, 'now'), 'utf8'), 'now\n');
  assert.deepEqual(fs.readdirSync(req).sort(), ['auto', 'channel', 'now']);
});

test('serverUpdate: a waiting request shows as pending', () => {
  fs.writeFileSync(process.env.TASKDESK_UPDATE_STATUS!, JSON.stringify({ channel: 'stable', auto: true }));
  assert.equal(serverUpdate().pending, undefined);
  requestUpdate({ now: true });
  assert.equal(serverUpdate().pending, true);
});
