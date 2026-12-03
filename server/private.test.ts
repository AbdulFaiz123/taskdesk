import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { privateMacServers, privateMode, privateServers, reachesServer, refusePrivatePath } from './private.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-private-home-'));
const withServer = fs.mkdtempSync(path.join(os.tmpdir(), 'td-private-srv-'));
fs.mkdirSync(path.join(withServer, 'Library/Application Support/Taskdesk'), { recursive: true });
fs.writeFileSync(path.join(withServer, 'Library/Application Support/Taskdesk/server.json'), JSON.stringify({ url: 'https://myserver.tailxxxx.ts.net' }));
test.after(() => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(withServer, { recursive: true, force: true });
});

test('private mode: only on a Mac that has a server set up', () => {
  assert.equal(privateMode({}, home, false), false, 'a Mac without a server behaves as before');
  assert.equal(privateMode({}, withServer, false), true);
  assert.equal(privateMode({}, withServer, true), false, 'never on the server itself');
  assert.equal(privateMode({ TASKDESK_PRIVATE: '0' }, withServer, false), false);
  assert.equal(privateMode({ TASKDESK_PRIVATE: '1' }, home, false), true);
  assert.equal(privateMode({ TASKDESK_MAC_CHANNEL_URL: 'https://x.example' }, home, false), true);
});

test('connectors that reach the server are left out', () => {
  const host = 'myserver.tailxxxx.ts.net';
  assert.equal(reachesServer({ type: 'http', url: 'http://myserver.tailxxxx.ts.net:7391/u/alice/mcp/linear', headersHelper: 'claude-kit headers linear' }, host), true);
  assert.equal(reachesServer({ type: 'http', url: 'http://100.64.0.12:7391/u/alice/mcp/slack' }, host), true, 'a Tailscale address');
  assert.equal(reachesServer({ type: 'http', url: 'https://other.example/mcp', headersHelper: '/Users/x/Source/claude-kit/bin/claude-kit headers notion' }, host), true, 'the gateway key');
  assert.equal(reachesServer({ type: 'stdio', command: 'claude-kit', args: ['gateway', 'connect', 'x'] }, host), true);
  assert.equal(reachesServer({ type: 'http', url: 'https://mcp.example.com/mcp' }, host), false, 'a service of its own');
  assert.equal(reachesServer({ command: 'npx', args: ['chrome-devtools-mcp@latest'] }, host), false, 'runs on this Mac');
  assert.equal(reachesServer({ type: 'http', url: 'not a url' }, host), true);
  const { kept, dropped } = privateServers({ linear: { type: 'http', url: 'http://myserver.tailxxxx.ts.net:7391/u/j/mcp/linear' }, 'chrome-devtools': { command: 'npx' } }, host);
  assert.deepEqual(Object.keys(kept), ['chrome-devtools']);
  assert.deepEqual(dropped, ['linear']);
});

test('the server may not read or write the private data', () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-private-data-'));
  fs.mkdirSync(path.join(data, 'events'));
  fs.writeFileSync(path.join(data, 'events', 'a.jsonl'), '');
  assert.ok(refusePrivatePath(path.join(data, 'events', 'a.jsonl'), data));
  assert.ok(refusePrivatePath(path.join(data, 'tasks.json'), data));
  assert.ok(refusePrivatePath(path.join(data, 'private-memory', 'new.md'), data));
  assert.equal(refusePrivatePath(path.join(data, 'dictation.log'), data), null);
  assert.equal(refusePrivatePath(path.join(home, 'notes.txt'), data), null);
  fs.rmSync(data, { recursive: true, force: true });
});

test('private sessions get the connectors that drive this Mac', () => {
  const none = privateMacServers({}, () => false);
  assert.deepEqual(Object.keys(none), ['chrome-devtools'], 'Chrome DevTools always; Cua Driver only when installed');
  const both = privateMacServers({}, (p) => p === '/opt/homebrew/bin/cua-driver');
  assert.equal((both['cua-driver'] as { command: string }).command, '/opt/homebrew/bin/cua-driver');
  assert.deepEqual(Object.keys(privateMacServers({ 'chrome-devtools': {}, 'cua-driver': {} }, () => true)), [], 'the person’s own stay');
});
