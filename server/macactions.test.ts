// How named actions become an argv (never a shell line).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionArgv, actionLabel, checkAction } from './macactions.ts';

test('action arguments are checked and stay one argument each', () => {
  assert.ok('error' in checkAction({ name: 'nope' }));
  assert.ok('error' in checkAction({ name: 'account.rm' }), 'missing argument');
  assert.ok('error' in checkAction({ name: 'account.rm', args: { account: '--force' } }), 'no options');
  assert.ok('error' in checkAction({ name: 'account.rm', args: { account: 'a', other: 'b' } }), 'unknown argument');
  assert.ok('error' in checkAction({ name: 'account.rm', args: { account: 'a\nb' } }), 'no newlines');
  const ok = checkAction({ name: 'account.rm', args: { account: 'me@example.com; rm -rf ~' } });
  assert.ok('action' in ok);
  assert.deepEqual(actionArgv(ok.action), ['account', 'rm', 'me@example.com; rm -rf ~']);
  assert.equal(actionLabel(ok.action), "taskdesk account rm 'me@example.com; rm -rf ~'");
  assert.deepEqual(actionArgv({ name: 'account.list' }), ['account', 'list']);
  assert.deepEqual(actionArgv({ name: 'desktop.use', args: { account: 'a@b.c' } }), ['use', 'a@b.c', '--no-chrome']);
  const w = checkAction({ name: 'file.write', args: { path: '~/x.txt', content: 'line 1\nline 2' } });
  assert.ok('action' in w, 'file content may have newlines');
  assert.equal(actionLabel(w.action), 'write ~/x.txt (13 bytes)');
});


test('actions per platform: a Mac has every one, Windows and Linux only the file actions (no kit there)', async () => {
  const { actionNames, actionsHelp } = await import('./macactions.ts');
  assert.ok(actionNames('mac').includes('kit.doctor'));
  for (const p of ['windows', 'linux'] as const) {
    assert.deepEqual(actionNames(p), ['file.read', 'file.write']);
    assert.doesNotMatch(actionsHelp(p), /kit|launchd|Chrome/);
  }
  assert.match(actionsHelp('mac'), /jobs\.setup/);
});
