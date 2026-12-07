import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMacFile } from './routes/passwords.ts';

test('an import from the computer needs an absolute or ~/ path and a paired computer', async () => {
  for (const bad of ['', 'export.csv', '../x', 'C:x', '/a\nb', 42]) {
    await assert.rejects(readMacFile('td-alice', 't1', bad), /absolute path/);
  }
  await assert.rejects(readMacFile('td-alice', 't1', '~/.taskdesk/mac-guard.json'), /own files/);
  await assert.rejects(readMacFile('td-alice', 't1', '/Users/a/.taskdesk'), /own files/);
  await assert.rejects(readMacFile('td-alice', 't1', '~/export.csv'), /No (Mac|computer) is paired|not connected/);
});
