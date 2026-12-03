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
