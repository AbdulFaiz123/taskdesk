import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { killWithEnv, parsePsEnv, pidsWithEnv } from './strays.ts';
import { endOpStrays, runOp, sweepOpDirs } from './onepass.ts';

const linux = process.platform === 'linux';
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return !fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]?.startsWith('Z');
  } catch {
    return false;
  }
};
const until = async (ok: () => boolean, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (ok()) return true;
  return ok();
};
// CI runs many test files at once: a forked helper can take seconds to write its pid, so wait long (it returns early).
const readPid = async (file: string) => {
  await until(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8').trim() !== '', 15_000);
  return Number(fs.readFileSync(file, 'utf8').trim());
};

test('a helper in a session of its own is found by its environment and ended', { skip: !linux }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-strays-'));
  const mark = `TD_STRAY_TEST=${dir}`;
  // Like op: the command starts a daemon with setsid and exits; the daemon is in no process group of ours.
  const p = spawn('/bin/sh', ['-c', `setsid sleep 300 </dev/null >/dev/null 2>&1 & echo $! > ${dir}/pid`], { env: { PATH: process.env.PATH, TD_STRAY_TEST: dir }, stdio: 'ignore' });
  await new Promise((r) => p.on('close', r));
  const pid = await readPid(`${dir}/pid`);
  assert.ok(alive(pid), 'the daemon outlives its command');
  // Until setsid has exec'd sleep, /proc/<pid>/environ can read empty: wait for it (the real sweep runs again too).
  assert.ok(await until(() => pidsWithEnv((e) => e === mark).includes(pid)), 'found by its environment');
  assert.deepEqual(pidsWithEnv((e) => e === mark), [pid]);
  assert.equal(pidsWithEnv((e) => e === `${mark}-other`).length, 0);
  assert.equal(killWithEnv((e) => e === mark), 1);
  assert.ok(await until(() => !alive(pid)), 'ended');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('no /proc (macOS): nothing found, nothing killed', () => {
  assert.deepEqual(pidsWithEnv(() => true, '/nonexistent-proc'), []);
  assert.equal(killWithEnv(() => true, '/nonexistent-proc'), 0);
});

test('runOp ends the daemon op leaves behind, also one forked as op exits, and starts no D-Bus', { skip: !linux }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-strays-'));
  const bin = path.join(dir, 'op');
  // A fake op: records its D-Bus address, answers, and half a second after it exited a daemon with its run's
  // OP_CONFIG_DIR appears in a session of its own (like `op daemon`). The starter itself drops that entry, so the
  // sweep right after the run cannot end it early: only the second look can end the daemon.
  const late = `sleep 0.5; OP_CONFIG_DIR="$1" setsid sleep 300 </dev/null >/dev/null 2>&1 & echo $! > ${dir}/pid`;
  fs.writeFileSync(bin, `#!/bin/sh\necho "$DBUS_SESSION_BUS_ADDRESS" > ${dir}/dbus\nenv -u OP_CONFIG_DIR /bin/sh -c '${late}' late "$OP_CONFIG_DIR" </dev/null >/dev/null 2>&1 &\necho '[]'\n`, { mode: 0o755 });
  const before = process.env.TASKDESK_OP_BIN;
  process.env.TASKDESK_OP_BIN = bin;
  try {
    assert.equal((await runOp('ops_test', ['item', 'list'])).trim(), '[]');
    const pid = await readPid(`${dir}/pid`);
    assert.ok(await until(() => !alive(pid), 15_000), 'op daemon ended after the run');
    assert.equal(fs.readFileSync(`${dir}/dbus`, 'utf8').trim(), 'disabled:');
  } finally {
    if (before === undefined) delete process.env.TASKDESK_OP_BIN;
    else process.env.TASKDESK_OP_BIN = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('startup: strays of runs that are over end, a live run of another instance stays', { skip: !linux }, async () => {
  const shm = fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir();
  const live = fs.mkdtempSync(path.join(shm, 'td-op-'));
  const gone = `${live}-gone`; // never made: its run is over
  const start = (cfg: string) => {
    const p = spawn('/bin/sh', ['-c', 'setsid sleep 300 </dev/null >/dev/null 2>&1 & echo $!'], { env: { PATH: process.env.PATH, OP_CONFIG_DIR: cfg }, stdio: ['ignore', 'pipe', 'ignore'] });
    return new Promise<number>((r) => p.stdout.on('data', (d: Buffer) => r(Number(d.toString().trim()))));
  };
  const [a, b] = [await start(gone), await start(live)];
  try {
    // The runOp test's delayed second look (3 s) may end this stray first, so count nothing here: check it is gone.
    endOpStrays();
    assert.ok(await until(() => !alive(a)), 'stray of a finished run ended');
    assert.ok(alive(b), 'a run going on in another instance is left alone');
    fs.rmSync(live, { recursive: true, force: true }); // that run is over
    assert.equal(endOpStrays(), 1);
    assert.ok(await until(() => !alive(b)));
  } finally {
    for (const pid of [a, b]) try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
    fs.rmSync(live, { recursive: true, force: true });
  }
});

test('shutdown waits for connectors that take a moment to end, and kills one that does not', { skip: !linux }, async () => {
  const { stopConnectors } = await import('./mcpproxy.ts');
  // slow: ends 0.3 s after SIGTERM (like chrome-devtools-mcp's own shutdown); stuck: ignores SIGTERM.
  const slow = spawn('/bin/sh', ['-c', 'trap "sleep 0.3; exit 0" TERM; while :; do sleep 0.05; done'], { stdio: 'ignore' });
  const stuck = spawn('/bin/sh', ['-c', 'trap "" TERM; while :; do sleep 0.05; done'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 200)); // the traps are set
  const t0 = Date.now();
  const killed = await stopConnectors(1_500, new Set([slow.pid!, stuck.pid!]));
  assert.equal(killed, 1, 'only the stuck one needed SIGKILL');
  assert.ok(Date.now() - t0 >= 1_400, 'it waited for the stuck one');
  assert.ok(await until(() => !alive(slow.pid!) && !alive(stuck.pid!)));
});

test('macOS: ps -E output is read into pids and environment entries', () => {
  const out = ' 101 /usr/bin/op daemon PATH=/usr/bin OP_CONFIG_DIR=/var/folders/x/td-op-abc\n  202 sleep 5 HOME=/Users/a\nnoise\n';
  const rows = parsePsEnv(out);
  assert.deepEqual(rows.map((r) => r.pid), [101, 202]);
  assert.ok(rows[0].entries.includes('OP_CONFIG_DIR=/var/folders/x/td-op-abc'));
});

test('old config folders of runs that never cleaned up are removed, young ones stay', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'td-sweep-'));
  const base = path.join(parent, 'td-op-');
  const old = `${base}old`;
  const young = `${base}young`;
  const other = path.join(parent, 'keep-me');
  for (const d of [old, young, other]) fs.mkdirSync(d);
  const t = new Date(Date.now() - 30 * 60_000);
  fs.utimesSync(old, t, t);
  fs.utimesSync(other, t, t);
  assert.equal(sweepOpDirs(Date.now(), base), 1);
  assert.ok(!fs.existsSync(old) && fs.existsSync(young) && fs.existsSync(other));
  fs.rmSync(parent, { recursive: true, force: true });
});
