// fillTab tries the main frame first, then child frames (a code field in a dialog's iframe), skips frames it cannot
// enter (cross-site), and returns the main frame's answer when no frame fills.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillTab, framesOf } from './loginfill.ts';

type R = { ok: boolean; host: string; filled: string[]; fields: object; submitted: boolean; error?: string };
const fake = (tree: unknown, perFrame: Record<string, R | 'throw'>) => {
  const calls: string[] = [];
  let ctx = 0;
  const ctxFrame = new Map<number, string>();
  return {
    calls,
    cdp: {
      call: async (method: string, params: Record<string, unknown> = {}) => {
        calls.push(method);
        if (method === 'Target.attachToTarget') return { sessionId: 's' };
        if (method === 'Page.getFrameTree') return { frameTree: tree };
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
