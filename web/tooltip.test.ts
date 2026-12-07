import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeTip } from './tooltip.ts';

const tip = { width: 200, height: 24 };

test('a tip goes below its element, centred', () => {
  assert.deepEqual(placeTip({ left: 400, top: 100, width: 40, height: 30 }, tip, 1200, 800), { left: 320, top: 136, above: false });
});

test('at the window bottom (the reply box) it goes above', () => {
  const p = placeTip({ left: 400, top: 760, width: 32, height: 32 }, tip, 1200, 800);
  assert.equal(p.above, true);
  assert.equal(p.top, 760 - 6 - 24);
});

test('it never leaves the window at the sides', () => {
  assert.equal(placeTip({ left: 0, top: 100, width: 30, height: 30 }, tip, 1200, 800).left, 8);
  assert.equal(placeTip({ left: 1180, top: 100, width: 20, height: 30 }, tip, 1200, 800).left, 1200 - 8 - 200);
});

test('a tip taller than both sides stays inside the window', () => {
  const p = placeTip({ left: 100, top: 40, width: 30, height: 700 }, { width: 200, height: 100 }, 1200, 800);
  assert.ok(p.top >= 8 && p.top + 100 <= 792);
});
