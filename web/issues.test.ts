// The To-dos page's filter (web/issues.ts): Mine · All · Agents, the columns each shows, the quick add under Mine and
// the sidebar's count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanWho, lanesFor, myOpenCount, nextWho, quickAddHow, shownFor, WHO } from './issues.ts';

const items = [
  { status: 'todo', assignee: 'me' },
  { status: 'progress', assignee: 'agent' },
  { status: 'backlog', assignee: null },
  { status: 'done', assignee: 'me' },
  { status: 'canceled', assignee: 'me' },
  { status: 'todo', assignee: 'bob' },
];

test('Mine is the default; a saved filter reads back; the old "only mine" switch maps over', () => {
  assert.equal(cleanWho(null), 'mine');
  assert.equal(cleanWho('junk'), 'mine');
  assert.equal(cleanWho('all'), 'all');
  assert.equal(cleanWho('agents'), 'agents');
  assert.equal(cleanWho(null, '1'), 'mine');
  assert.equal(cleanWho(null, '0'), 'all', 'the old switch off was everything');
  assert.deepEqual(WHO.map((w) => w.id), ['mine', 'all', 'agents']);
  assert.deepEqual([nextWho('mine'), nextWho('all'), nextWho('agents')], ['all', 'agents', 'mine']);
});

test('what each filter shows', () => {
  const ids = (who: Parameters<typeof shownFor>[1]) => items.filter((i) => shownFor(i, who, 'me')).map((i) => `${i.status}:${i.assignee}`);
  assert.deepEqual(ids('mine'), ['todo:me', 'done:me', 'canceled:me']);
  assert.deepEqual(ids('agents'), ['progress:agent']);
  assert.equal(ids('all').length, items.length);
});

test('the board columns per filter; the quick add under Mine goes to me', () => {
  assert.deepEqual(lanesFor('mine'), ['people', 'done']);
  assert.deepEqual(lanesFor('agents'), ['agents', 'done']);
  assert.deepEqual(lanesFor('all'), ['backlog', 'people', 'agents', 'done']);
  assert.equal(quickAddHow('mine', 'backlog'), 'me');
  assert.equal(quickAddHow('all', 'backlog'), 'backlog');
  assert.equal(quickAddHow('mine', 'agent'), 'agent');
});

test('the sidebar count: my open ones only', () => {
  assert.equal(myOpenCount(items, 'me'), 1);
  assert.equal(myOpenCount(items, 'bob'), 1);
  assert.equal(myOpenCount([], 'me'), 0);
});
