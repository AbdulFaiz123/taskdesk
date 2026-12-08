// fillTab tries the main frame first, then child frames (a code field in a dialog's iframe), skips frames it cannot
// enter (cross-site), and returns the main frame's answer when no frame fills.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { childFrameTargets, fillTab, framesOf } from './loginfill.ts';

type R = { ok: boolean; host: string; filled: string[]; fields: object; submitted: boolean; error?: string };
const fake = (tree: unknown, perFrame: Record<string, R | 'throw'>, targets: { targetId: string; type: string; parentId?: string }[] = [], trees: Record<string, unknown> = {}) => {
  const calls: string[] = [];
  let ctx = 0;
  const ctxFrame = new Map<number, string>();
  return {
    calls,
    cdp: {
      call: async (method: string, params: Record<string, unknown> = {}, sessionId?: string) => {
        calls.push(method);
        if (method === 'Target.attachToTarget') return { sessionId: `s:${params.targetId}` };
        if (method === 'Target.getTargets') return { targetInfos: targets };
        if (method === 'Page.getFrameTree') return { frameTree: trees[String(sessionId).slice(2)] ?? tree };
        if (method === 'Page.createIsolatedWorld') {
          if (perFrame[params.frameId as string] === 'throw') throw new Error('no frame');
          ctx++;
          ctxFrame.set(ctx, params.frameId as string);
          return { executionContextId: ctx };
        }
        if (method === 'Runtime.callFunctionOn') return { result: { value: perFrame[ctxFrame.get(params.executionContextId as number)!] } };
        return {};
      },
    } as never,
  };
};
const none = (host: string): R => ({ ok: false, host, filled: [], fields: {}, submitted: false, error: 'nofields' });
const filled = (host: string): R => ({ ok: true, host, filled: ['otp'], fields: {}, submitted: true });
const tree = { frame: { id: 'main' }, childFrames: [{ frame: { id: 'ads' } }, { frame: { id: 'dialog' }, childFrames: [{ frame: { id: 'deep' } }] }] };

test('frames: main first, breadth-first', () => {
  assert.deepEqual(framesOf(tree), ['main', 'ads', 'dialog', 'deep']);
});

test('a code field in an iframe is filled', async () => {
  const f = fake(tree, { main: none('www.tk.de'), ads: 'throw', dialog: filled('www.tk.de'), deep: none('x') });
  const r = await fillTab(f.cdp, 'T', { hosts: ['www.tk.de'], tabHost: 'www.tk.de', otp: '123456', submit: true });
  assert.equal(r.ok, true);
  assert.equal(f.calls.filter((c) => c === 'Runtime.callFunctionOn').length, 2);
  assert.equal(f.calls.at(-1), 'Target.detachFromTarget');
});

test('the main frame fills: no other frame is touched', async () => {
  const f = fake(tree, { main: filled('www.tk.de'), ads: none('a'), dialog: none('b'), deep: none('c') });
  assert.equal((await fillTab(f.cdp, 'T', { hosts: ['www.tk.de'], otp: '1', submit: false })).ok, true);
  assert.equal(f.calls.filter((c) => c === 'Runtime.callFunctionOn').length, 1);
});

test('no frame fills: the main frame answers (e.g. host)', async () => {
  const f = fake(tree, { main: { ...none('evil.example'), error: 'host' }, ads: none('a'), dialog: none('b'), deep: 'throw' });
  const r = await fillTab(f.cdp, 'T', { hosts: ['www.tk.de'], otp: '1', submit: false });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'host');
});

// Chrome 158 gives payments.google.com its own process: the code dialog's frame on chrome.google.com is an iframe
// target of its own and not in the tab's frame tree.
test('out-of-process iframes: their targets are filled after the tab', async () => {
  const targets = [
    { targetId: 'T', type: 'page' },
    { targetId: 'other-tab-frame', type: 'iframe', parentId: 'U' },
    { targetId: 'pay', type: 'iframe', parentId: 'T' },
    { targetId: 'nested', type: 'iframe', parentId: 'pay' },
  ];
  assert.deepEqual(childFrameTargets(targets, 'T'), ['pay', 'nested']);
  const trees = { T: { frame: { id: 'main' } }, pay: { frame: { id: 'payframe' } }, nested: { frame: { id: 'nestedframe' } } };
  const f = fake(null, { main: none('chrome.google.com'), payframe: filled('payments.google.com'), nestedframe: none('x') }, targets, trees);
  const r = await fillTab(f.cdp, 'T', { hosts: ['google.com'], otp: '123456', submit: true });
  assert.equal(r.ok, true);
  assert.equal(r.host, 'payments.google.com');
  assert.equal(f.calls.filter((c) => c === 'Target.attachToTarget').length, 2, 'the tab, then the payments frame; the nested one is not needed');
  assert.equal(f.calls.filter((c) => c === 'Target.detachFromTarget').length, 2);
});

test('out-of-process iframes fill nothing: the main frame answers', async () => {
  const targets = [{ targetId: 'pay', type: 'iframe', parentId: 'T' }];
  const f = fake(null, { main: none('chrome.google.com'), payframe: none('payments.google.com') }, targets, { T: { frame: { id: 'main' } }, pay: { frame: { id: 'payframe' } } });
  const r = await fillTab(f.cdp, 'T', { hosts: ['google.com'], otp: '1', submit: false });
  assert.equal(r.ok, false);
  assert.equal(r.host, 'chrome.google.com');
});

test('the main frame moved to another host: its out-of-process frames get nothing', async () => {
  const targets = [{ targetId: 'pay', type: 'iframe', parentId: 'T' }];
  const f = fake(null, { main: { ...none('attacker.example'), error: 'host' }, payframe: filled('accounts.example.com') }, targets, { T: { frame: { id: 'main' } }, pay: { frame: { id: 'payframe' } } });
  const r = await fillTab(f.cdp, 'T', { hosts: ['accounts.example.com'], tabHost: 'accounts.example.com', otp: '1', submit: true });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'host');
  assert.equal(f.calls.includes('Target.getTargets'), false);
});
