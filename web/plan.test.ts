import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPlan, planHead, planOf, showPlan, stepText, type PlanEvent } from './plan.ts';

const tool = (name: string, input: unknown, result?: string, hidden?: string): PlanEvent => ({ kind: 'tool', name, input: JSON.stringify(input), ...(result ? { result } : {}), ...(hidden ? { hidden } : {}) });
const create = (subject: string, n?: number, activeForm?: string) => tool('TaskCreate', { subject, description: 'x', ...(activeForm ? { activeForm } : {}) }, n ? `Task #${n} created successfully: ${subject}` : undefined);
const update = (taskId: string, status: string) => tool('TaskUpdate', { taskId, status }, `Updated task #${taskId} status`);

test('TaskCreate and TaskUpdate build the list as Claude Code numbers it', () => {
  const plan = planOf([create('Write calc.py', 1, 'Writing calc.py'), create('Write README', 2), create('Add .gitignore', 3), update('1', 'in_progress'), update('1', 'completed'), update('2', 'in_progress')]);
  assert.deepEqual(plan?.map((p) => [p.id, p.status]), [['1', 'completed'], ['2', 'in_progress'], ['3', 'pending']]);
  assert.equal(stepText(plan![0]), 'Write calc.py');
  assert.deepEqual(planHead(plan!), { done: 1, of: 3, current: plan![1], index: 1 });
});

test('a TaskCreate whose result has not come yet takes the next number', () => {
  const plan = planOf([create('A'), create('B'), update('2', 'completed')]);
  assert.deepEqual(plan?.map((p) => [p.id, p.status]), [['1', 'pending'], ['2', 'completed']]);
});

test('ids after a deleted step stay right', () => {
  const plan = planOf([create('A', 1), create('B', 2), update('1', 'deleted'), create('C'), update('3', 'in_progress')]);
  assert.deepEqual(plan?.map((p) => [p.id, p.content, p.status]), [['2', 'B', 'pending'], ['3', 'C', 'in_progress']]);
});

test('a new session (#1 again) or a finished list starts a new list', () => {
  assert.deepEqual(planOf([create('A', 1), create('B', 2), update('1', 'in_progress'), create('New', 1)])?.map((p) => p.content), ['New']);
  assert.deepEqual(planOf([create('A', 1), create('B', 2), update('1', 'completed'), update('2', 'completed'), create('C', 3), create('D', 4)])?.map((p) => p.content), ['C', 'D']);
});

test('rewound (hidden) events do not count', () => {
  const plan = planOf([create('A', 1), create('B', 2), tool('TaskUpdate', { taskId: '1', status: 'completed' }, undefined, 'rewound')]);
  assert.equal(plan?.[0].status, 'pending');
});

test('TodoWrite replaces the list', () => {
  const plan = planOf([create('Old', 1), tool('TodoWrite', { todos: [{ content: 'Read', status: 'completed' }, { content: 'Build', activeForm: 'Building', status: 'in_progress' }] })]);
  assert.deepEqual(plan?.map((p) => [p.content, p.status]), [['Read', 'completed'], ['Build', 'in_progress']]);
  assert.equal(stepText(plan![1]), 'Building');
});

test('steps show from two on; other tools and bad input change nothing', () => {
  assert.equal(showPlan(planOf([create('Only', 1)])), false);
  assert.equal(showPlan(planOf([create('A', 1), create('B', 2)])), true);
  const p = planOf([create('A', 1)]);
  assert.equal(applyPlan(p, { kind: 'tool', name: 'Bash', input: '{}' }), p);
  assert.equal(applyPlan(p, { kind: 'tool', name: 'TaskUpdate', input: 'not json' }), p);
  assert.equal(planOf([]), null);
});

test('a list with nothing open has no current step', () => {
  const plan = planOf([create('A', 1), create('B', 2), update('1', 'completed'), update('2', 'completed')])!;
  assert.deepEqual(planHead(plan), { done: 2, of: 2, current: null, index: -1 });
});
