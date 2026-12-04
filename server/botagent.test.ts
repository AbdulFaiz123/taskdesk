// Agents may do in Bot settings what a person does (also a Bot on itself), except raise its budget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-botagent-'));
fs.mkdirSync(path.join(dir, 'data', 'events'), { recursive: true });
process.env.TASKDESK_DATA = path.join(dir, 'data');
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');

const store = await import('./store.ts');
const { callApi } = await import('./tools.ts');
const { LOCAL_CTX } = await import('./ctx.ts');

test('an agent renames its own Bot and changes its job; raising the budget is refused', async () => {
  const t = store.createTask({ prompt: 'x', cwd: dir, model: 'opus' });
  const person = await callApi(LOCAL_CTX, 'POST', `/api/tasks/${t.id}/bot`, { name: 'OSS Bot', face: '🤖', job: 'Keep the OSS repo healthy.', level: 1, budget: 10 });
  assert.equal(person.status, 200);
  assert.equal(store.getTask(t.id)!.title, '🤖 OSS Bot');
  const agent = { ...LOCAL_CTX, via: t.id };
  const rename = await callApi(agent, 'POST', `/api/tasks/${t.id}/bot`, { name: 'Linedesk OSS Manager', job: 'Own the public repo.' });
  assert.equal(rename.status, 200, JSON.stringify(rename.body));
  assert.equal(store.getTask(t.id)!.bot!.name, 'Linedesk OSS Manager');
  assert.equal(store.getTask(t.id)!.title, '🤖 Linedesk OSS Manager');
  assert.equal((await callApi(agent, 'POST', `/api/tasks/${t.id}/bot`, { level: 0, budget: 5 })).status, 200);
  assert.equal((await callApi(agent, 'POST', `/api/tasks/${t.id}/bot`, { level: 3 })).status, 200);
  assert.equal(store.getTask(t.id)!.bot!.level, 3);
  const up = await callApi(agent, 'POST', `/api/tasks/${t.id}/bot`, { budget: 50 });
  assert.equal(up.status, 403);
  assert.match(JSON.stringify(up.body), /budget/);
  assert.equal(store.getTask(t.id)!.bot!.budget, 5);
  assert.equal((await callApi(agent, 'POST', `/api/tasks/${t.id}/bot`, { off: true })).status, 200);
  assert.equal(store.getTask(t.id)!.bot, null);
});
