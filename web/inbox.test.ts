import { test } from 'node:test';
import assert from 'node:assert/strict';
import { upNext } from './inbox.ts';

test('up next: the task that waits longest, never the current one', () => {
  const tasks = [
    { id: 'a', title: 'A', updatedAt: 30 },
    { id: 'b', title: 'B', updatedAt: 10 },
    { id: 'c', title: 'C', updatedAt: 20 },
  ];
  assert.equal(upNext(tasks, null)?.id, 'b');
  assert.equal(upNext(tasks, 'b')?.id, 'c');
  assert.equal(upNext([tasks[0]], 'a'), null);
  assert.equal(upNext([], null), null);
});
