import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realPointerUse, realPointerRefusal } from './macpointer.ts';

test('background calls pass', () => {
  assert.equal(realPointerUse('browser_click', { target_id: 't', tab_id: 'a', ref: 'p1:2' }), null);
  assert.equal(realPointerUse('click', { element_token: 's0000002a:11', delivery_mode: 'background' }), null);
  assert.equal(realPointerUse('get_desktop_state', { scope: 'desktop' }), null);
  assert.equal(realPointerUse('move_cursor', { x: 1, y: 2 }), null);
  assert.equal(realPointerUse('screenshot', undefined), null);
});

test('foreground delivery is refused on every tool', () => {
  assert.match(realPointerUse('browser_click', { delivery_mode: 'foreground' })!, /foreground/);
  assert.match(realPointerUse('browser_prepare', { delivery_mode: 'foreground' })!, /foreground/);
  assert.match(realPointerUse('press_key', { key: 'a', delivery_mode: 'foreground' })!, /foreground/);
});

test('desktop-scoped pointer actions are refused', () => {
  assert.match(realPointerUse('move_cursor', { x: 1, y: 2, scope: 'desktop' })!, /desktop/);
  assert.match(realPointerUse('click', { x: 1, y: 2, target: { kind: 'desktop', display_id: 'primary' } })!, /desktop/);
});

test('nested steps and scripts are checked', () => {
  assert.match(realPointerUse('run_steps', { steps: [{ tool: 'get_window_state', args: {} }, { tool: 'browser_click', args: { delivery_mode: 'foreground' } }] })!, /run_steps: browser_click/);
  assert.equal(realPointerUse('run_steps', { steps: [{ tool: 'click', args: { element_token: 's00000001:1' } }] }), null);
  assert.ok(realPointerUse('run_script', { script: 'await call("click", {delivery_mode: "foreground"})' }));
  assert.equal(realPointerUse('run_script', { script: 'await call("click", {element_token: t})' }), null);
});

test('the refusal is a tool error that names the person', () => {
  const r = realPointerRefusal('x', 'Sam');
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /Sam's real mouse/);
});
