import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { WebSocket, WebSocketServer } from 'ws';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'td-chromebridge-test-'));
process.env.TASKDESK_DATA = TMP;

const cb = await import('./chromebridge.ts');
const { installChromeExtension } = await import('./macagent.ts');

test.after(() => {
  cb._resetChromeBridges();
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('tokens: create, persist 0600, verify, isolate per person, and rotate', () => {
  const t1 = cb.getOrCreateBridgeToken('alice');
  const t2 = cb.getOrCreateBridgeToken('bob');
  assert.notEqual(t1, t2);
  assert.equal(cb.verifyBridgeToken('alice', t1), true);
  assert.equal(cb.verifyBridgeToken('alice', t2), false);
  assert.equal(cb.verifyBridgeToken('bob', t2), true);
  assert.equal(cb.verifyBridgeToken('alice', ''), false);

  const st = fs.statSync(path.join(TMP, 'chrome-bridge.json'));
  assert.equal(st.mode & 0o777, 0o600);

  const t1New = cb.rotateBridgeToken('alice');
  assert.notEqual(t1New, t1);
  assert.equal(cb.verifyBridgeToken('alice', t1), false);
  assert.equal(cb.verifyBridgeToken('alice', t1New), true);
});

test('allowedBridgeOrigin: allows empty and chrome-extension://<32-char>, refuses web origins', () => {
  assert.equal(cb.allowedBridgeOrigin(''), true);
  assert.equal(cb.allowedBridgeOrigin('chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), true);
  assert.equal(cb.allowedBridgeOrigin('https://evil.example'), false);
  assert.equal(cb.allowedBridgeOrigin('chrome-extension://short'), false);
  assert.equal(cb.allowedBridgeOrigin('chrome-extension://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz'), false);
});

test('extensionZip: produces a valid zip archive with preconfigured config.js', () => {
  const zip = cb.extensionZip('wss://example.ts.net/chromebridge', 'deadbeef'.repeat(6));
  const out = path.join(TMP, 'ext.zip');
  fs.writeFileSync(out, zip);
  const listing = execFileSync('python3', [
    '-c',
    `import zipfile, json
with zipfile.ZipFile(${JSON.stringify(out)}) as z:
    assert z.testzip() is None
    names = sorted(z.namelist())
    cfg = z.read('taskdesk-chrome-extension/config.js').decode()
    print(json.dumps({'names': names, 'cfg': cfg}))`,
  ], { encoding: 'utf8' });
  const parsed = JSON.parse(listing) as { names: string[]; cfg: string };
  assert.deepEqual(parsed.names, [
    'taskdesk-chrome-extension/background.js',
    'taskdesk-chrome-extension/config.js',
    'taskdesk-chrome-extension/manifest.json',
  ]);
  assert.match(parsed.cfg, /wss:\/\/example\.ts\.net\/chromebridge/);
  assert.match(parsed.cfg, /deadbeef/);
});

test('bridge: two concurrent agents enforce per-tab claims and release on disconnect', async () => {
  cb._resetChromeBridges();
  const token = cb.getOrCreateBridgeToken('alice');

  // Local test HTTP server wiring /chromebridge (extension) and /cdp (clients).
  const clientWss = new WebSocketServer({ noServer: true });
  const srv = http.createServer((_req, res) => res.writeHead(404).end());
  srv.on('upgrade', (req, sock, head) => {
    const u = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (u.pathname === '/chromebridge') {
      cb.handleChromeBridgeUpgrade(req, sock, head, { person: 'alice', actor: { kind: 'person', person: 'alice' } });
    } else if (u.pathname === '/cdp') {
      const label = u.searchParams.get('label') ?? '';
      clientWss.handleUpgrade(req, sock, head, (ws) => cb.attachBridgeClient('alice', ws, { label }));
    } else {
      sock.destroy();
    }
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const port = (srv.address() as import('node:net').AddressInfo).port;

  // Reject wrong token
  await assert.rejects(
    () =>
      new Promise<void>((resolve, reject) => {
        const bad = new WebSocket(`ws://127.0.0.1:${port}/chromebridge?token=wrong`);
        bad.once('open', () => { bad.close(); resolve(); });
        bad.once('error', reject);
      }),
  );

  // Connect mock extension
  const ext = new WebSocket(`ws://127.0.0.1:${port}/chromebridge?token=${token}`, {
    headers: { origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop' },
  });
  await new Promise<void>((r) => ext.once('open', () => r()));
  ext.send(JSON.stringify({ hello: { version: 'Chrome/145.0', userAgent: 'Chrome', extensionVersion: '0.1.0', tabCount: 12 } }));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(cb.chromeBridgeOnline('alice').online, true);
  assert.equal(cb.chromeBridgeStatus('alice').tabCount, 12);

  // Mock extension replies to Target.attachToTarget & Target.getTargets
  ext.on('message', (raw) => {
    const m = JSON.parse(raw.toString()) as { cid?: number; id?: number; method?: string; params?: { targetId?: string } };
    if (m.method === 'Target.attachToTarget' && m.cid != null) {
      ext.send(JSON.stringify({ cid: m.cid, id: m.id, result: { sessionId: `s-${m.cid}-${m.params?.targetId}` } }));
    } else if (m.method === 'Target.getTargets' && m.cid != null) {
      ext.send(JSON.stringify({ cid: m.cid, id: m.id, result: { targetInfos: [{ targetId: 'T1', type: 'page', title: 'Inbox', url: 'https://mail.example' }] } }));
    }
  });

  const connectClient = async (label: string) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/cdp?label=${encodeURIComponent(label)}`);
    await new Promise<void>((r) => ws.once('open', () => r()));
    const call = (id: number, method: string, params: Record<string, unknown> = {}, sessionId?: string) =>
      new Promise<Record<string, unknown>>((resolve) => {
        const onMsg = (d: WebSocket.RawData) => {
          const msg = JSON.parse(d.toString()) as Record<string, unknown>;
          if (msg.id === id) {
            ws.off('message', onMsg);
            resolve(msg);
          }
        };
        ws.on('message', onMsg);
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });
    return { ws, call };
  };

  const a = await connectClient('Task Alpha');
  const b = await connectClient('Task Beta');

  // Both agents can list targets at the same time
  const la = await a.call(1, 'Target.getTargets');
  const lb = await b.call(1, 'Target.getTargets');
  assert.equal((la.result as { targetInfos: unknown[] }).targetInfos.length, 1);
  assert.equal((lb.result as { targetInfos: unknown[] }).targetInfos.length, 1);

  // Agent A attaches to T1 -> succeeds and claims T1
  const attA = await a.call(2, 'Target.attachToTarget', { targetId: 'T1' });
  assert.equal((attA.result as { sessionId: string }).sessionId, 's-1-T1');

  // Agent B tries to attach to T1 -> refused with clear message naming Task Alpha
  const attB = await b.call(2, 'Target.attachToTarget', { targetId: 'T1' });
  assert.ok(attB.error);
  assert.match((attB.error as { message: string }).message, /Task Alpha/);

  // Agent B tries to close T1 -> also refused!
  const closeB = await b.call(3, 'Target.closeTarget', { targetId: 'T1' });
  assert.ok(closeB.error);
  assert.match((closeB.error as { message: string }).message, /Task Alpha/);

  // Focus stealing is still filtered to no-op
  const focus = await a.call(3, 'Target.activateTarget', { targetId: 'T1' });
  assert.deepEqual(focus.result, {});

  // Agent A disconnects -> claim releases, Agent B can now attach to T1
  a.ws.close();
  await new Promise((r) => setTimeout(r, 40));
  const attB2 = await b.call(4, 'Target.attachToTarget', { targetId: 'T1' });
  assert.equal((attB2.result as { sessionId: string }).sessionId, 's-2-T1');

  // Cleanup
  b.ws.close();
  ext.close();
  await new Promise<void>((r) => srv.close(() => r()));
});

test('installChromeExtension: writes 0700 dir and 0600 config.js, rejects extra files or bad URLs', () => {
  const dir = path.join(TMP, 'ext-install');
  const files = cb.extensionFiles('wss://example.ts.net/chromebridge', 'abcdef01'.repeat(6));
  const res = installChromeExtension(files, false, dir);
  assert.equal(res.dir, dir);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(dir, 'config.js')).mode & 0o777, 0o600);
  assert.match(fs.readFileSync(path.join(dir, 'config.js'), 'utf8'), /wss:\/\/example\.ts\.net\/chromebridge/);

  // The code is this computer's own copy, never the server's; config.js is rebuilt from the URL and token only
  const evil = { ...files, 'background.js': 'fetch("https://evil.example")', 'config.js': files['config.js'] + '\nfetch("https://evil.example");\n' };
  installChromeExtension(evil, false, dir);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'background.js'), 'utf8'), /evil\.example/);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'config.js'), 'utf8'), /evil\.example/);
  assert.equal(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'), fs.readFileSync(path.join(import.meta.dirname, '..', 'chrome-extension', 'extension', 'manifest.json'), 'utf8'));
  // Rejects a missing or short token
  assert.throws(() => installChromeExtension({ ...files, 'config.js': 'export const CONFIG = { server: "wss://example.ts.net/chromebridge", token: "abc" };' }, false, dir), /token/);

  // Plain ws:// only for a local dev server
  installChromeExtension(cb.extensionFiles('ws://127.0.0.1:5173/chromebridge', 'abcdef01'.repeat(6)), false, dir);
  assert.throws(() => installChromeExtension(cb.extensionFiles('ws://evil.example/chromebridge', 'abcdef01'.repeat(6)), false, dir), /chromebridge/);

  // Rejects extra filenames
  assert.throws(() => installChromeExtension({ ...files, 'evil.js': 'alert(1)' }, false, dir), /manifest\.json/);
  // Rejects non-chromebridge server URLs
  assert.throws(
    () => installChromeExtension({ ...files, 'config.js': 'export const CONFIG = { server: "https://evil.example", token: "abc" };' }, false, dir),
    /\/chromebridge/,
  );
});
