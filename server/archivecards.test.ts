// Archiving a task with a schedule closes its open cards, so it leaves Needs input (Bob, 28.11.: an archived inbox
// workflow stayed under Needs you). A plain task keeps its card for an unarchive; a later run's card still shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TASKDESK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'td-archivecards-'));
const store = await import('./store.ts');
const { viewOf } = await import('./push.ts');

const job = () => ({ jobs: [{ id: 'j', cron: '0 8 * * *', prompt: 'p', nextRunAt: Date.now() + 3600_000 }] });
const ask = (id: string) => store.addEvent(id, { kind: 'ask', question: 'All good?', options: [], links: [], commands: [] } as never);

test('archive closes the open card of a workflow task and it leaves Needs input', () => {
  const t = store.createTask({ prompt: 'p', cwd: '/tmp', model: 'm' });
  store.updateTask(t.id, { workflow: job(), status: 'input', pending: 'ask' });
  ask(t.id);
  store.syncAsking(t.id);
  assert.equal(store.getTask(t.id)!.asking, true);
  store.updateTask(t.id, { status: 'archived', pending: null, remindAt: null });
  const after = store.getTask(t.id)!;
  assert.equal(after.asking, false);
  assert.equal(store.hasOpenCard(t.id), false);
  assert.equal(viewOf(after), 'workflows');
  // a card a later scheduled run puts up still brings it to Needs input
  ask(t.id);
  store.syncAsking(t.id);
  assert.equal(viewOf(store.getTask(t.id)!), 'input');
});

test('a plain task keeps its open card when archived', () => {
  const t = store.createTask({ prompt: 'p', cwd: '/tmp', model: 'm' });
  ask(t.id);
  store.syncAsking(t.id);
  store.updateTask(t.id, { status: 'archived', pending: null });
  assert.equal(store.hasOpenCard(t.id), true);
  assert.equal(viewOf(store.getTask(t.id)!), 'archived');
});
