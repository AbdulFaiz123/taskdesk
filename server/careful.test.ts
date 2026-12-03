import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { CdpMux } from './cdpmux.ts';
import { NAV_GAP_MS, Pacer, pacedMethod } from './careful.ts';

test('pacing: a click and typing wait a moment, moves and other calls go at once', () => {
  const p = new Pacer(() => 0.5, () => 0);
  assert.equal(p.delay('x.com', 'Input.dispatchMouseEvent', { type: 'mouseMoved' }), 0);
  const press = p.delay('x.com', 'Input.dispatchMouseEvent', { type: 'mousePressed' });
  assert.ok(press >= 350 && press <= 900, String(press));
  assert.equal(p.delay('x.com', 'Input.dispatchMouseEvent', { type: 'mouseReleased' }), 0);
  assert.ok(p.delay('x.com', 'Input.insertText', { text: 'abc' }) < p.delay('x.com', 'Input.insertText', { text: 'a'.repeat(30) }));
  assert.equal(p.delay('x.com', 'Input.insertText', { text: 'a'.repeat(5000) }), 2_500, 'typing is capped');
  assert.equal(p.delay('x.com', 'Runtime.evaluate', {}), 0);
  assert.ok(pacedMethod('Page.navigate') && !pacedMethod('DOM.getDocument'));
});

test('pacing: page loads on one site keep a gap, another site is not held back', () => {
  let now = 10_000;
  const p = new Pacer(() => 0, () => now);
  assert.equal(p.delay('a.com', 'Page.navigate'), 200, 'the first load only gets the small pause');
  const second = p.delay('a.com', 'Page.navigate');
  assert.ok(second >= NAV_GAP_MS, String(second));
  assert.equal(p.delay('b.com', 'Page.navigate'), 200);
  now += 60_000;
  assert.equal(p.delay('a.com', 'Page.reload'), 200, 'after a while no extra wait');
});

class FakeChrome extends EventEmitter {
  sent: { method: string; at: number }[] = [];
  send(s: string) {
    const m = JSON.parse(s) as { id: number; method: string; sessionId?: string };
    this.sent.push({ method: m.method, at: Date.now() });
    const result = m.method === 'Target.attachToBrowserTarget' ? { sessionId: 'browser-1' } : {};
    setImmediate(() => this.emit('message', JSON.stringify({ id: m.id, result, ...(m.sessionId ? { sessionId: m.sessionId } : {}) })));
  }
}

test('the mux holds an agent call by the pace, keeps the order and leaves the live view alone', async () => {
  const chrome = new FakeChrome();
  const mux = new CdpMux(chrome);
  mux.pace = (target, method) => (target === 'tab-1' && method === 'Input.dispatchMouseEvent' ? 150 : 0);
  const got: number[] = [];
  const agent = await mux.addClient('agent', (t) => got.push(JSON.parse(t).id));
  const view = await mux.addClient('view', () => {});
  for (const c of [agent, view]) c.sessions.add(`s-${c.kind}`);
  mux.targets.set('s-agent', 'tab-1');
  mux.targets.set('s-view', 'tab-1');
  const t0 = Date.now();
  mux.fromClient(agent, JSON.stringify({ id: 1, method: 'Input.dispatchMouseEvent', params: { type: 'mousePressed', x: 1, y: 1, button: 'left' }, sessionId: 's-agent' }));
  mux.fromClient(agent, JSON.stringify({ id: 2, method: 'Input.dispatchKeyEvent', params: { type: 'keyDown' }, sessionId: 's-agent' }));
  mux.fromClient(view, JSON.stringify({ id: 3, method: 'Input.dispatchMouseEvent', params: { type: 'mousePressed', x: 1, y: 1, button: 'left' }, sessionId: 's-view' }));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(chrome.sent.filter((s) => s.method.startsWith('Input.')).length, 1, 'only the live view went at once');
  await new Promise((r) => setTimeout(r, 250));
  const input = chrome.sent.filter((s) => s.method.startsWith('Input.'));
  assert.equal(input.length, 3);
  assert.deepEqual(input.slice(1).map((s) => s.method), ['Input.dispatchMouseEvent', 'Input.dispatchKeyEvent'], 'the agent order stays');
  assert.ok(input[1].at - t0 >= 140, 'the click waited');
  assert.deepEqual(got.sort(), [1, 2]);
});
