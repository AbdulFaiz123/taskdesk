const test = require('node:test');
const assert = require('node:assert/strict');
const c = require('./connect.cjs');

test('backoff doubles from 1 s and stops at 15 s', () => {
  const mid = () => 0.5; // no jitter
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map((a) => c.backoff(a, mid)), [1000, 2000, 4000, 8000, 15000, 15000, 15000]);
  assert.equal(c.backoff(0, () => 0), 800);
  assert.equal(c.backoff(0, () => 1), 1200);
});

test('reason: local service starting, remote offline or unreachable, server error', () => {
  assert.deepEqual(c.reasonOf({ url: 'http://127.0.0.1:5270', online: false }), { kind: 'starting' });
  assert.deepEqual(c.reasonOf({ url: 'https://myserver.tailxxxx.ts.net', online: false }), { kind: 'offline' });
  assert.deepEqual(c.reasonOf({ url: 'https://myserver.tailxxxx.ts.net', online: true }), { kind: 'unreachable' });
  assert.deepEqual(c.reasonOf({ url: 'https://myserver.tailxxxx.ts.net', online: true, status: 502 }), { kind: 'error', status: 502 });
});

test('page state names the host for a remote server only', () => {
  const remote = c.pageState({ url: 'https://myserver.tailxxxx.ts.net', reason: { kind: 'offline' }, nextAt: 5, attempt: 2 });
  assert.equal(remote.title, 'You are offline');
  assert.equal(remote.host, 'myserver.tailxxxx.ts.net');
  assert.equal(remote.local, false);
  assert.equal(remote.attempt, 2);
  const local = c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' } });
  assert.equal(local.local, true);
  assert.match(c.pageState({ url: 'http://x', reason: { kind: 'error', status: 503 } }).body, /HTTP 503/);
});

test('offline page is a data URL with a Retry button that goes to the retry address', () => {
  const page = decodeURIComponent(c.offlinePage(c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' } })).split(',')[1]);
  assert.match(page, /Retry now/);
  assert.ok(page.includes(JSON.stringify(c.RETRY_URL)));
  assert.match(page, /window\.tdState/);
});

test('offline page state cannot break out of the script', () => {
  const page = decodeURIComponent(c.offlinePage({ kind: 'x', title: '</script><b>', body: '', host: '', local: false, nextAt: null, attempt: 0 }).split(',')[1]);
  assert.ok(!page.includes('</script><b>'));
});

test('outside the Mac: no local service to wait for, the page asks for the server address', () => {
  const s = c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' }, mac: false });
  assert.equal(s.kind, 'noservice');
  assert.equal(s.ask, true);
  assert.match(s.title, /server/);
  const page = decodeURIComponent(c.offlinePage(s).split(',')[1]);
  assert.ok(page.includes(JSON.stringify(c.SERVER_URL)));
  // A remote server that does not answer keeps the field too (to fix a wrong address), with the address filled in.
  const remote = c.pageState({ url: 'https://taskdesk.example.com', reason: { kind: 'unreachable' }, mac: false });
  assert.equal(remote.kind, 'unreachable');
  assert.equal(remote.ask, true);
  assert.equal(remote.server, 'https://taskdesk.example.com');
  // The Mac never asks (install.sh sets the address).
  assert.equal(c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' } }).ask, false);
});

test('Change Server…: every computer, the Mac too, gets the address field and a Cancel', () => {
  for (const mac of [true, false]) {
    const s = c.pageState({ url: 'https://taskdesk.example.com', reason: { kind: 'starting' }, mac, changing: true });
    assert.equal(s.kind, 'noservice');
    assert.equal(s.ask, true);
    assert.equal(s.cancel, true);
    assert.equal(s.server, 'https://taskdesk.example.com');
    const page = decodeURIComponent(c.offlinePage(s).split(',')[1]);
    assert.ok(page.includes('id="c"') && page.includes('Cancel'));
  }
  // The normal start page has no Cancel.
  assert.equal(c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' }, mac: false }).cancel, false);
});

test('on a Mac with its own service, a server that is down offers "Use this Mac"', () => {
  const server = 'https://host.tailXXXX.ts.net';
  for (const reason of [{ kind: 'error', status: 502 }, { kind: 'unreachable' }, { kind: 'offline' }]) {
    const s = c.pageState({ url: server, reason, privateSide: true });
    assert.equal(s.useMac, true, reason.kind);
    const page = decodeURIComponent(c.offlinePage(s).split(',')[1]);
    assert.match(page, /Use this Mac/);
    assert.ok(page.includes(JSON.stringify(c.LOCAL_URL)));
  }
  // Not while the server is only connecting, not for the local service itself, not outside the Mac.
  assert.equal(c.pageState({ url: server, reason: { kind: 'connecting' }, privateSide: true }).useMac, false);
  assert.equal(c.pageState({ url: 'http://127.0.0.1:5270', reason: { kind: 'starting' }, privateSide: true }).useMac, false);
  assert.equal(c.pageState({ url: server, reason: { kind: 'unreachable' }, mac: false, privateSide: true }).useMac, false);
  assert.equal(c.pageState({ url: server, reason: { kind: 'unreachable' } }).useMac, false);
});
