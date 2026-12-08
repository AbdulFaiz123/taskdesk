import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Sidebar } from './api.ts';
import { DEFAULT_SIDEBAR, NO_FOLDER, addFolder, moveToFolder, removeFolder, sectionize } from './sidesort.ts';

const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
const groups: Record<string, string> = { a: 'Work', b: 'Personal', c: 'Work', d: 'Personal' };
const heads = (r: { t: { id: string }; head: string | null }[]) => r.map((x) => `${x.head ? `[${x.head}] ` : ''}${x.t.id}`);

test('one list by default: no headings, order kept', () => {
  assert.deepEqual(heads(sectionize(list, DEFAULT_SIDEBAR, (t) => groups[t.id], ['Personal', 'Work'])), ['a', 'b', 'c', 'd']);
});

test('groups: sections in the order of the groups, each keeps the list order', () => {
  const r = sectionize(list, { ...DEFAULT_SIDEBAR, sort: 'groups' }, (t) => groups[t.id], ['Personal', 'Work']);
  assert.deepEqual(heads(r), ['[Personal] b', 'd', '[Work] a', 'c']);
});

test('groups with only one group shown: no heading', () => {
  const r = sectionize(list, { ...DEFAULT_SIDEBAR, sort: 'groups' }, () => 'Work', ['Personal', 'Work']);
  assert.deepEqual(heads(r), ['a', 'b', 'c', 'd']);
});

test('folders: own folders first, the rest under No folder', () => {
  let s: Sidebar = { ...DEFAULT_SIDEBAR, sort: 'folders' };
  s = addFolder(addFolder(s, 'Launch'), ' Later ');
  s = moveToFolder(moveToFolder(s, 'c', 'Launch'), 'b', 'Later');
  assert.deepEqual(heads(sectionize(list, s, () => '', [])), ['[Launch] c', '[Later] b', `[${NO_FOLDER}] a`, 'd']);
  s = removeFolder(s, 'Launch');
  assert.deepEqual(s.taskFolders, { b: 'Later' });
  assert.deepEqual(heads(sectionize(list, s, () => '', [])), ['[Later] b', `[${NO_FOLDER}] a`, 'c', 'd']);
});

test('folders: no duplicates, unknown folder ignored, null moves out', () => {
  let s = addFolder(addFolder(DEFAULT_SIDEBAR, 'X'), 'X');
  assert.deepEqual(s.folders, ['X']);
  assert.equal(addFolder(s, NO_FOLDER), s);
  s = moveToFolder(s, 'a', 'Nope');
  assert.deepEqual(s.taskFolders, {});
  s = moveToFolder(moveToFolder(s, 'a', 'X'), 'a', null);
  assert.deepEqual(s.taskFolders, {});
});

test('groups: a task in no group goes last, under No group', () => {
  const r = sectionize(list, { ...DEFAULT_SIDEBAR, sort: 'groups' }, (t) => (t.id === 'a' ? '' : groups[t.id]), ['Personal', 'Work']);
  assert.deepEqual(heads(r), ['[Personal] b', 'd', '[Work] c', '[No group] a']);
});
