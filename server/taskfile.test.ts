import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromDisk, intern, keepOnly, listsKey, toDisk } from './taskfile.ts';

const list = () => [{ name: 'review', description: 'Review a PR' }, { name: 'init', description: 'Make CLAUDE.md' }];

test('the same list is one shared array', () => {
  const a = intern(list());
  const b = intern(list());
  assert.equal(a, b);
  assert.notEqual(intern([{ name: 'other' }]), a);
});

test('tasks.json names each list once and reads back the same tasks', () => {
  const tasks = [
    { id: 't1', commands: list() },
    { id: 't2', commands: list() },
    { id: 't3', commands: [{ name: 'x' }] },
    { id: 't4' },
    { id: 't5', commands: [] },
  ];
  const disk = toDisk(tasks);
  assert.equal(Object.keys(disk.commands).length, 2);
  assert.ok(disk.tasks.every((t) => !('commands' in t) || (t as { commands: unknown[] }).commands.length === 0));
  assert.equal((disk.tasks[0] as { commandsRef?: string }).commandsRef, (disk.tasks[1] as { commandsRef?: string }).commandsRef);
  assert.deepEqual(tasks[0].commands, list(), 'the tasks in memory keep their lists');
  const back = fromDisk(JSON.parse(JSON.stringify(disk.tasks)), JSON.parse(JSON.stringify(disk.commands)));
  assert.deepEqual(back, JSON.parse(JSON.stringify(tasks)));
  assert.equal(back[0].commands, back[1].commands, 'read back as one shared array');
});

test('an older tasks.json with lists inline still loads, and a missing list leaves none', () => {
  const back = fromDisk([{ id: 'a', commands: list() }, { id: 'b', commandsRef: 'gone' }] as { id: string; commands?: unknown[]; commandsRef?: string }[], {});
  assert.deepEqual(back[0].commands, list());
  assert.equal(back[1].commands, undefined);
  assert.equal('commandsRef' in back[1], false);
});

test('the lists file is written again only when the set of lists changes', () => {
  const one = toDisk([{ id: 'a', commands: list() }]).commands;
  const same = toDisk([{ id: 'a', commands: list() }, { id: 'b', commands: list() }]).commands;
  assert.equal(listsKey(one), listsKey(same));
  assert.notEqual(listsKey(one), listsKey(toDisk([{ id: 'a', commands: [{ name: 'new' }] }]).commands));
});

test('a list forgotten while unused works again when a task uses it', () => {
  const a = intern([{ name: 'old' }]);
  keepOnly({});
  const disk = toDisk([{ id: 'a', commands: a }]);
  const ref = (disk.tasks[0] as unknown as { commandsRef: string }).commandsRef;
  assert.deepEqual(disk.commands[ref], [{ name: 'old' }]);
});
