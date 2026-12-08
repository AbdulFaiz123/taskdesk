import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPinned, withPins } from './pins.ts';

const a = { id: 'a' }, b = { id: 'b', pinned: 20 }, c = { id: 'c', pinned: 10, status: 'idle' }, d = { id: 'd', pinned: 5, status: 'archived' };

test('archived tasks are not in the Pinned group', () => {
  assert.equal(isPinned(d), false);
  assert.equal(isPinned(c), true);
  assert.equal(isPinned(a), false);
});

test('pinned tasks of every list come first, oldest pin first, once', () => {
  assert.deepEqual(withPins([a, b], [a, b, c, d], false).map((t) => t.id), ['c', 'b', 'a']);
});

test('Archive shows as it is', () => {
  assert.deepEqual(withPins([d], [a, b, c, d], true).map((t) => t.id), ['d']);
});

test('no pins: rows unchanged', () => {
  const rows = [a];
  assert.equal(withPins(rows, [a], false), rows);
});

import { pinSections, PINNED_HEAD, REST_HEAD } from './pins.ts';
const flat = <T,>(r: T[]) => r.map((t) => ({ t, head: null as string | null }));

test('pinSections: Pinned on top, then the rest under Tasks', () => {
  const out = pinSections([c, b, a], false, flat);
  assert.deepEqual(out.map((x) => [x.t.id, x.head]), [['c', PINNED_HEAD], ['b', null], ['a', REST_HEAD]]);
});

test('pinSections: the rest keeps its own heads (folders, groups)', () => {
  const out = pinSections([b, a], false, (r) => r.map((t) => ({ t, head: 'Work' })));
  assert.deepEqual(out.map((x) => x.head), [PINNED_HEAD, 'Work']);
});

test('pinSections: no pins or Archive: sectionize alone', () => {
  assert.deepEqual(pinSections([a], false, flat).map((x) => x.head), [null]);
  assert.deepEqual(pinSections([b], true, flat).map((x) => x.head), [null]);
});
