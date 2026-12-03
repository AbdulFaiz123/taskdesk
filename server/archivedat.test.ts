// archivedAt: set when a task is archived, kept while it stays archived, gone when it comes back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TASKDESK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'td-archivedat-'));
const store = await import('./store.ts');

test('archivedAt follows the archive, not later changes', async () => {
  const t = store.createTask({ prompt: 'p', cwd: '/tmp', model: 'm' });
  assert.equal(t.archivedAt, undefined);
  store.updateTask(t.id, { status: 'archived', pending: null });
  const at = store.getTask(t.id)!.archivedAt;
  assert.ok(at);
  await new Promise((r) => setTimeout(r, 5));
  store.updateTask(t.id, { title: 'renamed', busy: false });
  assert.equal(store.getTask(t.id)!.archivedAt, at);
  assert.ok(store.getTask(t.id)!.updatedAt > at!);
  store.updateTask(t.id, { status: 'input', pending: 'reply' });
  assert.equal(store.getTask(t.id)!.archivedAt, undefined);
});
