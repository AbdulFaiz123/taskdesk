// The `api` tool's list of app calls, read from web/api.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appApiCalls } from './tools.ts';

test('the app calls are read from web/api.ts', () => {
  const calls = appApiCalls();
  assert.ok(calls.length > 40, `found ${calls.length}`);
  const add = calls.find((c) => c.name === 'addAccount');
  assert.deepEqual(add && { method: add.method, path: add.path }, { method: 'POST', path: '/api/accounts/add' });
  assert.ok(calls.some((c) => c.name === 'addAccountCode' && c.path.includes('/code')));
});

test('one line of api.ts gives name, method, path and arguments', () => {
  const src = "  rename: (id: string, title: string) => call<Task>('POST', `/api/tasks/${id}/rename`, { title }),\n  tasks: () => call<Task[]>('GET', '/api/tasks'),";
  assert.deepEqual(appApiCalls(src), [
    { name: 'rename', args: 'id: string, title: string', method: 'POST', path: '/api/tasks/${id}/rename' },
    { name: 'tasks', args: '', method: 'GET', path: '/api/tasks' },
  ]);
});
