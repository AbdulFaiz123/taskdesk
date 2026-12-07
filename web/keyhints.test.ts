import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, OFF_KEY, isHintId, onKey, onMouse, readState } from './keyhints.ts';

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};
const key = (k: string, more: Partial<{ code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
  key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...more,
});

test('first mouse use shows the hint, a second one right after does not', () => {
  const s = mem();
  assert.equal(onMouse(s, 'archive', 1000), true);
  assert.equal(onMouse(s, 'archive', 2000), false);
  assert.equal(onMouse(s, 'voice', 3000), false, 'one hint at most every few minutes');
  assert.equal(onMouse(s, 'voice', 1000 + LIMITS.gap), true);
});

test('the same hint at most once a day and five times in all', () => {
  const s = mem();
  let t = 0;
  const shown = [];
  for (let i = 0; i < 8; i++) {
    shown.push(onMouse(s, 'archive', t));
    t += LIMITS.same;
  }
  assert.deepEqual(shown, [true, true, true, true, true, false, false, false]);
  assert.equal(onMouse(s, 'archive', t + LIMITS.same / 2), false);
});

test('a learned key is never hinted again', () => {
  const s = mem();
  for (let i = 0; i < LIMITS.learned; i++) onKey(s, key('e'));
  assert.equal(onMouse(s, 'archive', 0), false);
  assert.equal(onMouse(s, 'later', 0), true);
  assert.equal(readState(s).per.archive?.used, LIMITS.learned);
});

test('keys with a modifier count only for their own hint', () => {
  const s = mem();
  onKey(s, key('e', { metaKey: true }));
  onKey(s, key('®', { code: 'KeyR', ctrlKey: true, altKey: true }));
  const st = readState(s);
  assert.equal(st.per.archive, undefined);
  assert.equal(st.per.voice?.used, 1);
});

test('off on this device: no hints', () => {
  const s = mem();
  s.setItem(OFF_KEY, '0');
  assert.equal(onMouse(s, 'archive', 0), false);
});

test('broken storage never throws', () => {
  const bad = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.equal(onMouse(bad, 'archive', 0), false);
  onKey(bad, key('e'));
  assert.equal(isHintId('archive'), true);
  assert.equal(isHintId('toString'), false);
});
