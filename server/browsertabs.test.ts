import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { keepTabs, keepable, MAX_KEPT_TABS, openerTask, readKept, TabActivity, TAB_IDLE_MS, tabsToClose, tabsToKeep, watchTabs } from './browsertabs.ts';
import { spawn } from 'node:child_process';

test('only real web pages are kept', () => {
  assert.equal(keepable('https://intranet.example.com/prompt-map'), true);
  assert.equal(keepable('http://localhost:5173/'), true);
  for (const u of ['about:blank', 'chrome://newtab/', 'devtools://devtools/x', 'chrome-extension://abc/popup.html', '', undefined]) assert.equal(keepable(u), false);
});

test('newest last, at most MAX_KEPT_TABS', () => {
  const many = Array.from({ length: MAX_KEPT_TABS + 5 }, (_, i) => ({ url: `https://e.com/${i}`, at: i }));
  const kept = tabsToKeep([{ url: 'about:blank' }, ...many]);
  assert.equal(kept.length, MAX_KEPT_TABS);
  assert.equal(kept.at(-1)!.url, `https://e.com/${MAX_KEPT_TABS + 4}`);
  assert.equal(kept[0].url, 'https://e.com/5');
});

/** A fake Chrome: a blank start tab; createTarget opens a page. */
function fakeCdp(start: { targetId: string; type: string; url: string }[]) {
  const ev = new EventEmitter();
  let n = 0;
  const created: string[] = [];
  const cdp = {
    on: (e: string, fn: (...a: any[]) => void) => ev.on(e, fn),
    call: async (method: string, params?: any) => {
      if (method === 'Target.getTargets') return { targetInfos: start };
      if (method === 'Target.createTarget') {
        const targetId = `new${++n}`;
        created.push(params.url);
        ev.emit('event', 'Target.targetCreated', { targetInfo: { targetId, type: 'page', url: params.url } });
        return { targetId };
      }
      return {};
    },
  };
  return { cdp: cdp as any, ev, created };
}

test('a fresh Chrome gets the kept tabs back with their task; the list then follows the tabs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-tabs-'));
  const file = path.join(dir, 'open-tabs.json');
  fs.writeFileSync(file, JSON.stringify([{ url: 'https://a.example/', task: 't1', at: 1 }, { url: 'about:blank' }, { url: 'https://b.example/x', at: 2 }]));
  const { cdp, ev, created } = fakeCdp([{ targetId: 'blank', type: 'page', url: 'about:blank' }]);
  const claims: [string, string | undefined][] = [];
  const tasks = new Map<string, { task?: string; at?: number }>();
  await keepTabs({
    cdp,
    file,
    taskOf: (id) => tasks.get(id) ?? {},
    claim: (id, k) => {
      claims.push([id, k.task]);
      if (k.task) tasks.set(id, { task: k.task, at: k.at });
    },
    frozen: () => false,
  });
  assert.deepEqual(created, ['https://a.example/', 'https://b.example/x']);
  assert.deepEqual(claims, [['new1', 't1'], ['new2', undefined]]);
  ev.emit('event', 'Target.targetDestroyed', { targetId: 'new2' });
  await new Promise((r) => setTimeout(r, 1_300));
  assert.deepEqual(readKept(file), [{ url: 'https://a.example/', task: 't1', at: 1 }]);
});

test('a Chrome that already shows pages is left alone; a frozen list is not overwritten', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-tabs-'));
  const file = path.join(dir, 'open-tabs.json');
  fs.writeFileSync(file, JSON.stringify([{ url: 'https://a.example/' }]));
  const { cdp, ev, created } = fakeCdp([{ targetId: 'p', type: 'page', url: 'https://running.example/' }]);
  let frozen = false;
  await keepTabs({ cdp, file, taskOf: () => ({}), claim: () => {}, frozen: () => frozen, ignore: (u) => u === 'https://www.google.com/' });
  ev.emit('event', 'Target.targetCreated', { targetInfo: { targetId: 'g', type: 'page', url: 'https://www.google.com/' } });
  assert.deepEqual(created, []);
  await new Promise((r) => setTimeout(r, 1_300));
  frozen = true;
  ev.emit('event', 'Target.targetDestroyed', { targetId: 'p' });
  await new Promise((r) => setTimeout(r, 1_300));
  // The save right after start wrote the running page; the frozen close did not empty it.
  assert.deepEqual(readKept(file).map((t) => t.url), ['https://running.example/']);
});

test('tabs of a done task close; unused tabs close after a day; a watched tab and the last tab stay', () => {
  const now = 10 * TAB_IDLE_MS;
  const done = (task: string) => task === 'old';
  const tabs = [
    { id: 'a', url: 'https://a.example/', task: 'old', active: now },
    { id: 'b', url: 'https://b.example/', task: 'live', active: now - 1_000 },
    { id: 'c', url: 'https://c.example/', active: now - TAB_IDLE_MS },
    { id: 'd', url: 'https://d.example/', active: now - TAB_IDLE_MS + 60_000 },
    { id: 'e', url: 'https://e.example/', task: 'live', active: now - 2 * TAB_IDLE_MS },
    { id: 'f', url: 'https://f.example/', active: now - 2 * TAB_IDLE_MS },
  ];
  assert.deepEqual(tabsToClose(tabs, { now, taskDone: done, keep: new Set(['f']) }), { close: ['a', 'c', 'e'], needBlank: false });
  // Everything would close: a blank tab stays, else the caller opens one first.
  const all = [
    { id: 'x', url: 'https://x.example/', task: 'old', active: now },
    { id: 'blank', url: 'about:blank', active: 0 },
  ];
  assert.deepEqual(tabsToClose(all, { now, taskDone: done }), { close: ['x'], needBlank: false });
  assert.deepEqual(tabsToClose([all[0]], { now, taskDone: done }), { close: ['x'], needBlank: true });
  assert.deepEqual(tabsToClose([], { now, taskDone: done }), { close: [], needBlank: false });
});

test('watchTabs follows use and closes what tabsToClose picks', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-tabs-'));
  const file = path.join(dir, 'activity.json');
  const now = Date.now();
  // Known from before a service restart: 'old' unused for two days, 'gone' no longer open.
  fs.writeFileSync(file, JSON.stringify({ old: now - 2 * TAB_IDLE_MS, gone: 1 }));
  const { cdp, ev } = fakeCdp([
    { targetId: 'old', type: 'page', url: 'https://old.example/' },
    { targetId: 'mine', type: 'page', url: 'https://mine.example/' },
    { targetId: 'task', type: 'page', url: 'https://task.example/' },
  ]);
  const closed: string[] = [];
  const call = cdp.call;
  cdp.call = async (method: string, params?: any) => {
    if (method === 'Target.closeTarget') {
      closed.push(params.targetId);
      ev.emit('event', 'Target.targetDestroyed', { targetId: params.targetId });
      return {};
    }
    return call(method, params);
  };
  const activity = new TabActivity(file);
  const archived = new Set<string>();
  const { sweep } = await watchTabs({ cdp, activity, taskOf: (id) => (id === 'task' ? 't1' : undefined), taskDone: (t) => archived.has(t), keep: () => [] });
  assert.equal(activity.get('gone'), undefined);
  assert.ok(activity.get('mine')! >= now);
  assert.equal(await sweep(), 1);
  assert.deepEqual(closed, ['old']);
  archived.add('t1');
  assert.equal(await sweep(), 1);
  assert.deepEqual(closed, ['old', 'task']);
  // A new address is use: 'mine' moves on and stays.
  activity.touch('mine', now - 2 * TAB_IDLE_MS);
  ev.emit('event', 'Target.targetInfoChanged', { targetInfo: { targetId: 'mine', type: 'page', url: 'https://mine.example/next' } });
  assert.equal(await sweep(), 0);
});

test('a tab a task\'s page opened belongs to that task (opener chain), also two popups deep; cycles end', () => {
  const opener: Record<string, string> = { popup: 'studio', popup2: 'popup', loopA: 'loopB', loopB: 'loopA' };
  const task: Record<string, string> = { studio: 't1' };
  const of = (id: string) => openerTask(id, (x) => opener[x], (x) => task[x]);
  assert.equal(of('popup'), 't1');
  assert.equal(of('popup2'), 't1');
  assert.equal(of('studio'), undefined, 'its own task is not "opened by"');
  assert.equal(of('loopA'), undefined);
  assert.equal(of('stray'), undefined);
});

const chromeBin = ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((b) => fs.existsSync(b));

test('watchTabs: a window.open popup in a real Chrome reports its opener', { skip: !chromeBin && 'needs Chrome' }, async () => {
  const { CdpMux, PipeTransport } = await import('./cdpmux.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-popup-'));
  const proc = spawn(chromeBin!, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${path.join(dir, 'p')}`, '--no-first-run', '--no-sandbox', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const mux = new CdpMux(new PipeTransport(proc.stdio[3] as NodeJS.WritableStream, proc.stdio[4] as NodeJS.ReadableStream));
  try {
    const { cdp } = await mux.caller('internal');
    const opened: [string, string | undefined][] = [];
    await watchTabs({ cdp, activity: new TabActivity(path.join(dir, 'act.json')), taskOf: () => undefined, onOpened: (id, op) => opened.push([id, op]), taskDone: () => false, keep: () => [] });
    const { targetId: studio } = await cdp.call<{ targetId: string }>('Target.createTarget', { url: 'data:text/html,<title>studio</title>' });
    const { sessionId } = await cdp.call<{ sessionId: string }>('Target.attachToTarget', { targetId: studio, flatten: true });
    await cdp.call('Runtime.evaluate', { expression: `window.open('data:text/html,<title>verify</title>', 'verify', 'popup'); 1`, userGesture: true }, sessionId);
    for (let i = 0; i < 50 && !opened.some(([, o]) => o === studio); i++) await new Promise((r) => setTimeout(r, 100));
    const popup = opened.find(([, o]) => o === studio);
    assert.ok(popup, JSON.stringify(opened));
    assert.equal(openerTask(popup![0], (x) => (x === popup![0] ? studio : undefined), (x) => (x === studio ? 't1' : undefined)), 't1');
  } finally {
    // Chrome may have died already (then 'exit' never fires again, and awaiting it left the test pending).
    if (proc.exitCode === null && proc.signalCode === null) {
      const gone = new Promise((res) => proc.once('exit', res));
      proc.kill('SIGKILL');
      await gone;
    }
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      // Chrome's helpers may still write for a moment
    }
  }
});

