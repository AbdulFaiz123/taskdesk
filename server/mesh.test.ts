// The Taskdesk network (mesh.ts): join codes, devices, and mesh logins as people.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-mesh-'));
after(() => fs.rmSync(data, { recursive: true, force: true }));
process.env.TASKDESK_DATA = data;
const { joinCode, joinedWithOwnCode, meshConfig, meshDevices, removeDevice, personOfMeshLogin, setHeadscaleForTest, meshLogin } = await import('./mesh.ts');
const { reloadPeople, personByLogin } = await import('./people.ts');

const person = (id: string, logins: string[], port: number) => ({
  id,
  name: id,
  logins,
  linuxUser: `td-${id}`,
  admin: false,
  git: { name: id, email: `${id}@example.com` },
  gateway: { port },
  accountOrder: [],
  allowAgentWake: 'no',
});
const peopleFile = path.join(data, 'people.json');
function setPeople(list: unknown[] | null) {
  if (list === null) fs.rmSync(peopleFile, { force: true });
  else fs.writeFileSync(peopleFile, JSON.stringify({ people: list }));
  reloadPeople();
}

const alice = { person: 'alice', actor: { kind: 'person' as const, person: 'alice' } };
const aliceAgent = { person: 'alice', actor: { kind: 'agent' as const, taskId: 't1', person: 'alice' } } as never;

/** A fake Headscale: users and nodes in memory, every call recorded. */
function fakeHeadscale() {
  const calls: string[][] = [];
  let nextKey = 42;
  const users: { id: number; name: string }[] = [{ id: 1, name: 'taskdesk' }];
  const nodes = [
    { id: 1, given_name: 'taskdesk', user: { name: 'tagged-devices' }, tags: ['tag:taskdesk'], ip_addresses: ['100.64.0.1'], online: true },
    { id: 2, given_name: 'alice-mac', user: { name: 'alice@taskdesk.invalid' }, ip_addresses: ['100.64.0.2'], online: true, last_seen: { seconds: 1796650953 }, pre_auth_key: { id: 42 } },
    { id: 3, given_name: 'bob-phone', user: { name: 'bob@taskdesk.invalid' }, ip_addresses: ['100.64.0.3'], online: false },
  ];
  setHeadscaleForTest(async (args) => {
    calls.push(args);
    const [what, verb] = args;
    if (what === 'users' && verb === 'list') return users;
    if (what === 'users' && verb === 'create') {
      const u = { id: users.length + 10, name: args[2] };
      users.push(u);
      return u;
    }
    if (what === 'preauthkeys' && verb === 'create') return { key: 'hskey-auth-TEST', id: nextKey++ };
    if (what === 'nodes' && verb === 'list') return nodes;
    if (what === 'nodes' && verb === 'delete') return {};
    throw new Error(`unexpected ${args.join(' ')}`);
  });
  return { calls, users };
}

beforeEach(() => {
  process.env.TASKDESK_MESH_CONTROL = 'https://mesh.example.com';
  process.env.TASKDESK_MESH_NAME = 'taskdesk.mesh.internal';
  setPeople([person('alice', ['alice@example.com'], 7400), person('bob', ['bob@example.com'], 7401)]);
});
after(() => setHeadscaleForTest(null));

test('meshConfig: only an https control URL and a plain name', () => {
  assert.deepEqual(meshConfig({ TASKDESK_MESH_CONTROL: 'https://mesh.example.com', TASKDESK_MESH_NAME: 'taskdesk.mesh.internal' }), {
    control: 'https://mesh.example.com',
    target: 'taskdesk.mesh.internal:80',
    mobileTarget: 'taskdesk.mesh.internal:5272',
  });
  assert.equal(meshConfig({ TASKDESK_MESH_CONTROL: 'http://mesh.example.com', TASKDESK_MESH_NAME: 'x' }), null);
  assert.equal(meshConfig({ TASKDESK_MESH_CONTROL: 'https://mesh.example.com/evil?x', TASKDESK_MESH_NAME: 'x' }), null);
  assert.equal(meshConfig({ TASKDESK_MESH_NAME: 'x' }), null);
});

test('mesh logins: only <id>@taskdesk.invalid', () => {
  assert.equal(meshLogin('alice'), 'alice@taskdesk.invalid');
  assert.equal(personOfMeshLogin('alice@taskdesk.invalid'), 'alice');
  assert.equal(personOfMeshLogin('Alice@TASKDESK.invalid'), 'alice');
  assert.equal(personOfMeshLogin('alice@taskdesk.invalid.example.com'), null);
  assert.equal(personOfMeshLogin('alice@github'), null);
});

test('personByLogin: a mesh login is its person while the network is on, nobody else', () => {
  assert.equal(personByLogin('alice@taskdesk.invalid')?.id, 'alice');
  assert.equal(personByLogin('bob@taskdesk.invalid')?.id, 'bob');
  assert.equal(personByLogin('carol@taskdesk.invalid'), undefined);
  assert.equal(personByLogin('alice@example.com')?.id, 'alice');
  delete process.env.TASKDESK_MESH_CONTROL;
  assert.equal(personByLogin('alice@taskdesk.invalid'), undefined);
});

test('joinCode: makes the person\'s user once, a 30-minute key, a taskdesk://join link', async () => {
  const hs = fakeHeadscale();
  const r = await joinCode(alice, 'desktop', Date.parse('2026-12-07T12:00:00Z'));
  assert.ok(r.ok);
  if (!r.ok) return;
  const u = new URL(r.code);
  assert.equal(u.protocol, 'taskdesk:');
  assert.equal(u.searchParams.get('control'), 'https://mesh.example.com');
  assert.equal(u.searchParams.get('target'), 'taskdesk.mesh.internal:80');
  assert.equal(u.searchParams.get('key'), 'hskey-auth-TEST');
  assert.equal(r.expires, '2026-12-07T12:30:00.000Z');
  assert.ok(hs.users.some((x) => x.name === 'alice@taskdesk.invalid'));
  const key = hs.calls.find((c) => c[0] === 'preauthkeys')!;
  assert.deepEqual(key.slice(2), ['--user', '11', '--expiration', '30m']);
  // Again: the user is not made twice.
  await joinCode(alice);
  assert.equal(hs.users.filter((x) => x.name === 'alice@taskdesk.invalid').length, 1);
});

test('joinCode: the phone gets the phone listener as its target', async () => {
  fakeHeadscale();
  const r = await joinCode(alice, 'phone');
  assert.ok(r.ok && new URL(r.code).searchParams.get('target') === 'taskdesk.mesh.internal:5272');
});

test('joinCode: never for an agent, nobody, or without the network', async () => {
  const hs = fakeHeadscale();
  assert.equal(((await joinCode(aliceAgent)) as { status: number }).status, 403);
  assert.equal(((await joinCode({ person: null, actor: { kind: 'person', person: null } } as never)) as { status: number }).status, 403);
  assert.equal(hs.calls.length, 0);
  delete process.env.TASKDESK_MESH_CONTROL;
  assert.equal(((await joinCode(alice)) as { status: number }).status, 409);
});

test('devices: only my own untagged nodes; I can remove only those', async () => {
  const hs = fakeHeadscale();
  const mine = await meshDevices(alice);
  assert.deepEqual(mine, [{ id: '2', name: 'alice-mac', ip: '100.64.0.2', online: true, lastSeen: new Date(1796650953 * 1000).toISOString() }]);
  assert.equal(await removeDevice(alice, '3'), false); // bob's
  assert.equal(await removeDevice(alice, '1'), false); // the server
  assert.equal(await removeDevice(aliceAgent, '2'), false);
  assert.equal(await removeDevice(alice, '2; rm -rf /'), false);
  assert.ok(!hs.calls.some((c) => c[1] === 'delete'));
  assert.equal(await removeDevice(alice, '2'), true);
  assert.deepEqual(hs.calls.at(-1), ['nodes', 'delete', '--identifier', '2']);
});

test('single-user server: the one person is "owner"', async () => {
  setPeople(null);
  const hs = fakeHeadscale();
  const r = await joinCode({ person: null, actor: { kind: 'system' } });
  assert.ok(r.ok);
  assert.equal(((await joinCode({ person: null, actor: { kind: 'agent', taskId: 't', person: null } } as never)) as { status: number }).status, 403);
  assert.ok(hs.users.some((x) => x.name === 'owner@taskdesk.invalid'));
});

test('a computer that joined with the person\'s own desktop code is known as theirs; nothing else is', async () => {
  fs.rmSync(path.join(data, 'mesh-keys.json'), { force: true });
  fakeHeadscale();
  assert.equal(await joinedWithOwnCode('alice', '2'), false, 'no code made yet');
  const r = await joinCode(alice, 'desktop');
  assert.ok(r.ok);
  assert.ok(!JSON.stringify(JSON.parse(fs.readFileSync(path.join(data, 'mesh-keys.json'), 'utf8'))).includes('hskey'), 'the key itself is never kept');
  assert.equal(await joinedWithOwnCode('alice', '2'), true);
  assert.equal(await joinedWithOwnCode('bob', '2'), false, 'another person');
  assert.equal(await joinedWithOwnCode('alice', 'nTailscale'), false, 'not a mesh node');
  assert.equal(await joinedWithOwnCode('alice', '3'), false, 'another person\'s node');
  // A phone code never pairs a computer (the node's key 42 is a phone code this time).
  fs.rmSync(path.join(data, 'mesh-keys.json'), { force: true });
  fakeHeadscale();
  assert.ok((await joinCode(alice, 'phone')).ok);
  assert.equal(await joinedWithOwnCode('alice', '2'), false);
  // Headscale away: no.
  setHeadscaleForTest(async () => {
    throw new Error('down');
  });
  assert.equal(await joinedWithOwnCode('alice', '2'), false);
});
