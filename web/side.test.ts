import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampShare, openTodoCount, readSide } from './side.ts';

test('the saved value reads back, anything else is off', () => {
  assert.equal(readSide('todos'), true);
  assert.equal(readSide('workflows'), false);
  assert.equal(readSide(''), false);
  assert.equal(readSide(null), false);
});

test('the width stays between 30 and 70 percent; junk is half', () => {
  assert.equal(clampShare(0.1), 0.3);
  assert.equal(clampShare(0.9), 0.7);
  assert.equal(clampShare(0.42), 0.42);
  assert.equal(clampShare(Number.NaN), 0.5);
  assert.equal(clampShare(0), 0.5);
});

test('the count: only mine and open; not the agent\'s, the inbox, done or someone else\'s', () => {
  const n = openTodoCount(
    [
      { status: 'todo', assignee: 'me' },
      { status: 'progress', assignee: 'agent' },
      { status: 'backlog', assignee: null },
      { status: 'done', assignee: 'me' },
      { status: 'canceled', assignee: null },
      { status: 'todo', assignee: 'janik' },
    ],
    'me',
  );
  assert.equal(n, 1);
});
