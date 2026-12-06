// The service's unix sockets: no takeover of a live socket, a dead one is cleaned up, and the watch notices a socket
// file that is gone or no longer ours. Only sockets in a fresh tmp dir, never the service's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { claimSocketPath, probeSocket, socketFileState, socketIdOf, statOrNull } from './unixsocket.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'td-sock-'));
const listen = (file: string) => new Promise<net.Server>((resolve) => { const s = net.createServer((c) => c.end()).listen(file, () => resolve(s)); });
const close = (s: net.Server) => new Promise<void>((resolve) => s.close(() => resolve()));

/** A socket file nobody listens on (as a process that exited leaves it): bound by a child process that is killed. */
async function deadSocket(file: string) {
  const { spawn } = await import('node:child_process');
  const child = spawn(process.execPath, ['-e', `require('net').createServer().listen(${JSON.stringify(file)}, () => console.log('up'))`], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((resolve) => child.stdout!.once('data', () => resolve()));
  child.kill('SIGKILL');
  await new Promise((r) => child.once('exit', r));
  assert.ok(fs.lstatSync(file).isSocket(), 'the killed process left its socket file');
}

test('a live socket is never taken over', async () => {
  const file = path.join(tmp(), 'http.sock');
  const server = await listen(file);
  const before = socketIdOf(fs.lstatSync(file));
  assert.equal(await probeSocket(file), 'live');
  const r = await claimSocketPath(file);
  assert.equal(r.ok, false);
  assert.match((r as { reason: string }).reason, /another process listens/);
  // The file is still the live server's own, and it still answers.
  assert.equal(socketFileState(statOrNull(file), before), 'ok');
  await new Promise<void>((resolve, reject) => net.connect(file).once('connect', function (this: net.Socket) { this.destroy(); resolve(); }).once('error', reject));
  await close(server);
});

test('a dead socket file is removed', async () => {
  const file = path.join(tmp(), 'http.sock');
  await deadSocket(file);
  assert.equal(await probeSocket(file), 'dead');
  assert.deepEqual(await claimSocketPath(file), { ok: true });
  assert.equal(fs.existsSync(file), false);
});

test('nothing there: free; a file that is no socket stays', async () => {
  const dir = tmp();
  assert.equal(await probeSocket(path.join(dir, 'none.sock')), 'none');
  assert.deepEqual(await claimSocketPath(path.join(dir, 'none.sock')), { ok: true });
  const plain = path.join(dir, 'plain');
  fs.writeFileSync(plain, 'x');
  assert.equal(await probeSocket(plain), 'other');
  assert.equal((await claimSocketPath(plain)).ok, false);
  assert.equal(fs.readFileSync(plain, 'utf8'), 'x');
});

test('the watch: ok, missing, replaced', async () => {
  const file = path.join(tmp(), 'http.sock');
  const first = await listen(file);
  const mine = socketIdOf(fs.lstatSync(file));
  assert.equal(socketFileState(statOrNull(file), mine), 'ok');
  // Someone removed our file and bound their own (the takeover): another inode.
  fs.unlinkSync(file);
  assert.equal(socketFileState(statOrNull(file), mine), 'missing');
  const second = await listen(file);
  assert.equal(socketFileState(statOrNull(file), mine), 'replaced');
  await close(second);
  await close(first);
});

test('socketFileState is pure', () => {
  const sock = (dev: number, ino: number, isSock = true) => ({ dev, ino, isSocket: () => isSock });
  assert.equal(socketFileState(sock(1, 2), { dev: 1, ino: 2 }), 'ok');
  assert.equal(socketFileState(sock(1, 3), { dev: 1, ino: 2 }), 'replaced');
  assert.equal(socketFileState(sock(9, 2), { dev: 1, ino: 2 }), 'replaced');
  assert.equal(socketFileState(sock(1, 2, false), { dev: 1, ino: 2 }), 'replaced');
  assert.equal(socketFileState(null, { dev: 1, ino: 2 }), 'missing');
});
