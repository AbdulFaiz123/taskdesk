import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextPct, moveBy, moveTo, orderOf, SECTIONS, toggleFold } from './panelorder.ts';

test('orderOf keeps a saved order, drops unknown and repeated ids, adds missing ones at their default place', () => {
  assert.deepEqual(orderOf(null), [...SECTIONS]);
  assert.deepEqual(orderOf(['env', 'work', 'bogus', 'env']), ['env', 'work', 'linear', 'outputs', 'context']);
  assert.deepEqual(orderOf(['outputs', 'work']), ['outputs', 'context', 'env', 'work', 'linear']);
  assert.deepEqual(orderOf(['linear']), ['work', 'linear', 'outputs', 'context', 'env']);
});

test('moveTo puts a section in front of another or at the end', () => {
  assert.deepEqual(moveTo([...SECTIONS], 'env', 'work'), ['env', 'work', 'linear', 'outputs', 'context']);
  assert.deepEqual(moveTo([...SECTIONS], 'work', null), ['linear', 'outputs', 'context', 'env', 'work']);
  assert.deepEqual(moveTo([...SECTIONS], 'work', 'work'), [...SECTIONS]);
});

test('moveBy skips sections that are not shown and stops at the ends', () => {
  const shown = ['work', 'outputs', 'env'] as const;
  assert.deepEqual(moveBy([...SECTIONS], 'env', -1, [...shown]), ['work', 'linear', 'env', 'outputs', 'context']);
  assert.deepEqual(moveBy([...SECTIONS], 'work', 1, [...shown]), ['linear', 'outputs', 'context', 'work', 'env']);
  assert.deepEqual(moveBy([...SECTIONS], 'work', -1), [...SECTIONS]);
  assert.deepEqual(moveBy([...SECTIONS], 'env', 1), [...SECTIONS]);
});

test('toggleFold and contextPct', () => {
  assert.deepEqual(toggleFold([], 'env'), ['env']);
  assert.deepEqual(toggleFold(['env', 'work'], 'env'), ['work']);
  assert.equal(contextPct(undefined, 400_000), null);
  assert.equal(contextPct(100_000, 400_000), 25);
  assert.equal(contextPct(900_000, 400_000), 100);
});
