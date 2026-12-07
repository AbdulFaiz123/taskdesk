import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atTrigger, folderLabel, homePath, insertFolder, matchFolders, pickedLabels } from './folderrefs.ts';

test('atTrigger: only an @ at the start of a word', () => {
  assert.equal(atTrigger('@', 1), 0);
  assert.equal(atTrigger('look at @', 9), 8);
  assert.equal(atTrigger('line\n@', 6), 5);
  assert.equal(atTrigger('tim@', 4), -1);
  assert.equal(atTrigger('@x', 2), -1);
  assert.equal(atTrigger('', 0), -1);
});

test('insertFolder: replaces the typed @, adds spaces only where needed', () => {
  assert.deepEqual(insertFolder('see @', 4, 5, '@web/'), { text: 'see @web/ ', caret: 10 });
  assert.deepEqual(insertFolder('see @ now', 4, 5, '@web/'), { text: 'see @web/ now', caret: 9 });
  assert.deepEqual(insertFolder('see', 3, 3, '@web/'), { text: 'see @web/ ', caret: 10 });
  assert.deepEqual(insertFolder('', 0, 0, '@web/'), { text: '@web/ ', caret: 6 });
});

test('folderLabel and homePath', () => {
  assert.equal(folderLabel('web/components'), '@web/components/');
  assert.equal(folderLabel('~/Source/app/'), '@~/Source/app/');
  assert.equal(homePath('/home/td-alice/Source/app'), '~/Source/app');
  assert.equal(homePath('/Users/alice'), '~');
  assert.equal(homePath('/srv/app'), '/srv/app');
});

test('matchFolders: every word, name starts first, then shallow', () => {
  const all = ['docs', 'server', 'web', 'server/routes', 'web/components', 'web/components/routes-old', 'ios/Routes'];
  assert.deepEqual(matchFolders(all, ''), all);
  assert.deepEqual(matchFolders(all, 'rout'), ['server/routes', 'ios/Routes', 'web/components/routes-old']);
  assert.deepEqual(matchFolders(all, 'web comp'), ['web/components', 'web/components/routes-old']);
  assert.deepEqual(matchFolders(all, 'web/comp'), ['web/components', 'web/components/routes-old']);
  assert.deepEqual(matchFolders(all, 'zzz'), []);
});

test('pickedLabels: folders end with /, files not, home as ~', () => {
  assert.equal(
    pickedLabels([{ path: '/Users/alice/Documents/Plans', dir: true }, { path: '/Users/alice/notes.md', dir: false }], false),
    '@~/Documents/Plans/ @~/notes.md',
  );
  assert.equal(pickedLabels([], false), '');
});

test('pickedLabels: on a server the paths are on the computer', () => {
  assert.equal(pickedLabels([{ path: '/Users/alice/Desktop', dir: true }], true), '@~/Desktop/ (on my computer)');
});
