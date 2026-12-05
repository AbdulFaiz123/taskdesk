import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { needsYou, viewOf, type ViewTask } from './view.ts';

type Case = { name: string; task: Omit<ViewTask, 'remindAt' | 'workflow'> & { remindIn?: number; workflow?: boolean }; view: string };
const { cases } = JSON.parse(fs.readFileSync(new URL('./view.cases.json', import.meta.url), 'utf8')) as { cases: Case[] };

const NOW = 1_800_000_000_000;
const taskOf = ({ remindIn, workflow, ...t }: Case['task']): ViewTask => ({
  ...t,
  remindAt: remindIn === undefined ? null : NOW + remindIn * 1000,
  workflow: workflow ? { jobs: [{ id: 'j', cron: '0 9 5 12 *', prompt: '', nextRunAt: NOW + 86_400_000 }] } : null,
});

for (const c of cases) test(`view: ${c.name}`, () => assert.equal(viewOf(taskOf(c.task), NOW), c.view));

test('view: a schedule never hides an agent at work (the bug of 28.11.)', () => {
  const run = taskOf({ status: 'working', busy: true, pending: null, workflow: true });
  assert.equal(viewOf(run, NOW), 'working');
  assert.equal(viewOf({ ...run, busy: false }, NOW), 'working', 'between its own turns');
  assert.equal(viewOf({ ...run, busy: false, status: 'input' }, NOW), 'workflows', 'idle between runs');
});

test('needsYou: not while the agent works, unless a card is open', () => {
  assert.equal(needsYou({ status: 'working', busy: false, pending: 'done' }), false);
  assert.equal(needsYou({ status: 'input', busy: true, pending: 'done' }), false);
  assert.equal(needsYou({ status: 'working', busy: true, pending: null, asking: true }), true);
  assert.equal(needsYou({ status: 'input', busy: false, pending: 'reply' }), false);
  assert.equal(needsYou({ status: 'archived', busy: false, pending: 'ask' }), true);
});

test('needsPerson: a Bot asks its manager (default the owner), or everyone on its team', async () => {
  const { needsPerson, inBotTeam } = await import('./view.ts');
  const plain = { owner: 'tim' };
  assert.equal(needsPerson(plain, 'tim'), true);
  assert.equal(needsPerson(plain, 'janik'), false);
  const bot = { owner: 'tim', bot: { team: ['janik'] } };
  assert.equal(needsPerson(bot, 'tim'), true, 'default manager: the owner');
  assert.equal(needsPerson(bot, 'janik'), false);
  assert.equal(inBotTeam(bot, 'janik'), true);
  assert.equal(inBotTeam(bot, 'nina'), false);
  const managed = { owner: 'tim', bot: { team: ['janik'], manager: 'janik' } };
  assert.equal(needsPerson(managed, 'janik'), true);
  assert.equal(needsPerson(managed, 'tim'), false, 'the owner is not asked when someone else manages it');
  const all = { owner: 'tim', bot: { team: ['janik'], notify: 'team' as const } };
  assert.equal(needsPerson(all, 'tim'), true);
  assert.equal(needsPerson(all, 'janik'), true);
  assert.equal(needsPerson(all, 'nina'), false);
  assert.equal(needsPerson({ owner: undefined }, 'anyone'), true, 'a task without an owner is shared');
  const started = { owner: 'tim', followers: ['janik'] };
  assert.equal(needsPerson(started, 'janik'), true, 'a task a Bot started asks its followers too');
  assert.equal(needsPerson(started, 'tim'), true);
  assert.equal(needsPerson(started, 'nina'), false);
});
