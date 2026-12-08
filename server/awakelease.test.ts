import assert from 'node:assert/strict';
import { test } from 'node:test';
import { awakeCount, isToolSpawn, LEASE_MS, Leases } from './awakelease.ts';

test('a lease holds while the tool is used and always ends after the last use', () => {
  const l = new Leases();
  assert.equal(l.touch('cua', 0), true);
  assert.equal(l.active(1000), 1);
  assert.equal(l.touch('cua', 30_000), false); // renewed, not new
  assert.equal(l.active(30_000 + LEASE_MS - 1), 1);
  assert.equal(l.active(30_000 + LEASE_MS), 0); // let go without any call
  assert.equal(l.nextEnd(30_000 + LEASE_MS), null);
  const m = new Leases();
  m.touch('a', 0);
  m.touch('b', 10_000);
  assert.equal(m.nextEnd(5_000), LEASE_MS);
  assert.equal(m.drop('a'), true); // the process exited
  assert.equal(m.active(5_000), 1);
});

test('the switches decide which reasons count', () => {
  const n = { working: 1, sessions: 2, tools: 1 };
  assert.equal(awakeCount({ keepAwake: true, awakeServer: true, awakeComputerUse: true }, n), 4);
  assert.equal(awakeCount({ keepAwake: true, awakeServer: false, awakeComputerUse: true }, n), 2);
  assert.equal(awakeCount({ keepAwake: true, awakeServer: true, awakeComputerUse: false }, n), 3);
  assert.equal(awakeCount({ keepAwake: false, awakeServer: true, awakeComputerUse: true }, n), 0);
});

test('tool spawns: by the server\'s word, else Cua Driver by name', () => {
  assert.equal(isToolSpawn({ kind: 'tool', argv: ['npx'] }), true);
  assert.equal(isToolSpawn({ kind: 'session', argv: ['cua-driver'] }), false);
  assert.equal(isToolSpawn({ argv: ['cua-driver', 'mcp'] }), true);
  assert.equal(isToolSpawn({ argv: ['claude'] }), false);
});
