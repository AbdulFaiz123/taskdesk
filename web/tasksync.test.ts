import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadRetryMs, mergeLoaded } from './tasksync.ts';

const t = (id: string, createdAt: number, updatedAt: number, status = 'input') => ({ id, createdAt, updatedAt, status });

test('the loaded list replaces a stale one: missing tasks come back, gone ones go', () => {
  const live = [t('a', 1, 5, 'working'), t('gone', 1, 2)];
  const loaded = [t('new1', 10, 12), t('a', 1, 9, 'input')];
  assert.deepEqual(mergeLoaded(live, loaded, 20), loaded);
});

test('a live change newer than the load keeps the live copy', () => {
  const live = [t('a', 1, 30, 'input')];
  const loaded = [t('a', 1, 25, 'working')];
  assert.equal(mergeLoaded(live, loaded, 20)[0].status, 'input');
});

test('equal times: the loaded copy wins', () => {
  const live = [t('a', 1, 25, 'working')];
  const loaded = [t('a', 1, 25, 'input')];
  assert.equal(mergeLoaded(live, loaded, 20)[0].status, 'input');
});

test('a task created while the load ran stays; an old one the load lacks goes', () => {
  const live = [t('made', 21, 21), t('old', 5, 5)];
  const loaded = [t('x', 1, 1)];
  assert.deepEqual(mergeLoaded(live, loaded, 20).map((x) => x.id), ['made', 'x']);
});

test('retry waits grow and stop at 30 s', () => {
  assert.deepEqual([0, 1, 2, 5, 10].map(loadRetryMs), [1000, 2000, 4000, 30_000, 30_000]);
});
