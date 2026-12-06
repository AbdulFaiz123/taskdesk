// cleanEnv: what agent sessions, terminals and their commands inherit from the service.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanEnv } from './env.ts';

test('sessions and terminals never get the service sockets', () => {
  const saved = { ...process.env };
  try {
    process.env.TASKDESK_SOCKET = '/tmp/td-env-test/http.sock';
    process.env.TASKDESK_ADMIN_SOCKET = '/tmp/td-env-test/admin.sock';
    process.env.TASKDESK_SECRET_X = 'secret';
    process.env.TASKDESK_SOCKETS = '1';
    process.env.TASKDESK_DATA_HINT = 'kept';
    const env = cleanEnv({ TERM: 'xterm' });
    assert.equal(env.TASKDESK_SOCKET, undefined);
    assert.equal(env.TASKDESK_ADMIN_SOCKET, undefined);
    assert.equal(env.TASKDESK_SECRET_X, undefined);
    // Only the exact names go; other TASKDESK_ variables stay as before.
    assert.equal(env.TASKDESK_SOCKETS, '1');
    assert.equal(env.TASKDESK_DATA_HINT, 'kept');
    assert.equal(env.TERM, 'xterm');
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});
