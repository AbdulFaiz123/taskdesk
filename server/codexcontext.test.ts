import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compactCodexThread, forkCodexThread, lastCodexTurn, readCodexContext, revertCodexThread } from './codexcontext.ts';

function appServer() {
  const script = `
    const lines = require('node:readline').createInterface({ input: process.stdin });
    const reply = (value) => console.log(JSON.stringify(value));
    const usage = (threadId, totalTokens) => reply({
      method: 'thread/tokenUsage/updated',
      params: { threadId, tokenUsage: { last: { totalTokens }, modelContextWindow: 100 } },
    });
    lines.on('line', (line) => {
      const { id, method, params } = JSON.parse(line);
      if (method === 'thread/turns/list') {
        return reply({ id, result: { data: [{ id: 'previous', status: 'completed' }] } });
      }
      if (method === 'thread/revert') {
        return params.beforeTurnId === 'previous'
          ? reply({ id, result: { thread: { id: params.threadId } } })
          : reply({ id, error: { code: -32602 } });
      }
      if (method === 'thread/fork') {
        const forked = params.threadId === 'thread' && params.lastTurnId === 'previous';
        return reply({ id, result: { thread: { id: forked ? 'new-thread' : params.threadId } } });
      }
      if (id) reply({ id, result: {} });
      if (method === 'thread/resume') {
        usage('different-thread', 99);
        usage(params.threadId, 73);
      }
      if (method === 'thread/compact/start') {
        const { threadId } = params;
        reply({ method: 'turn/started', params: { threadId, turn: { id: 'compact' } } });
        usage(threadId, 14);
        reply({ method: 'turn/completed', params: { threadId, turn: { id: 'compact', status: 'completed' } } });
      }
    });
  `;
  return spawn(process.execPath, ['-e', script], { stdio: 'pipe' });
}

test('reads the saved context for the requested Codex thread', async () => {
  assert.deepEqual(await readCodexContext(appServer(), 'thread'), { used: 73, capacity: 100 });
});

test('waits for the compact turn and reports its context instead of the resumed context', async () => {
  assert.deepEqual(await compactCodexThread(appServer(), 'thread', new AbortController().signal), {
    usage: { used: 14, capacity: 100 },
  });
});

test('cancels a compact request without waiting for the engine', async () => {
  const controller = new AbortController();
  const result = compactCodexThread(appServer(), 'thread', controller.signal);
  controller.abort();
  assert.equal(await result, undefined);
});

test('uses the completed Codex turn as the inclusive native fork boundary', async () => {
  const turn = await lastCodexTurn(appServer(), 'thread');
  assert.equal(turn, 'previous');
  assert.equal(await forkCodexThread(appServer(), 'thread', turn), 'new-thread');
  assert.equal(await forkCodexThread(appServer(), 'thread', 'unknown'), undefined);
});

test('rewinds only when Codex confirms the native history replacement', async () => {
  assert.equal(await revertCodexThread(appServer(), 'thread', 'previous'), true);
  assert.equal(await revertCodexThread(appServer(), 'thread', 'unknown'), false);
});
