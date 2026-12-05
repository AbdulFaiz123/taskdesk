import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, verify } from 'node:crypto';

process.env.TASKDESK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'td-push-'));
const { apnsConfig, cardOf, categoryOf, devicesFor, kindOf, message, providerToken, registerDevice, removeDevice, shouldNotify, shouldRetract, viewOf, wants } = await import('./push.ts');

const base = { status: 'input' as const, busy: false, pending: 'ask' as const, remindAt: null, workflow: null };

test('notifies when the agent stops for the person or a reminder is due', () => {
  assert.equal(shouldNotify('working', 'input', 'ask'), true);
  assert.equal(shouldNotify('working', 'input', 'done'), true);
  assert.equal(shouldNotify('reminders', 'input', 'reply'), true);
  assert.equal(shouldNotify(undefined, 'input', 'ask'), false); // known at startup
  assert.equal(shouldNotify('input', 'input', 'ask'), false);
  assert.equal(shouldNotify('working', 'input', 'stopped'), false); // the person stopped it
  assert.equal(shouldNotify('archived', 'input', 'done'), false); // the person unarchived it
  assert.equal(shouldNotify('working', 'workflows', null), false);
});

test('viewOf: busy wins over input, reminders and workflows', () => {
  assert.equal(viewOf(base), 'input');
  assert.equal(viewOf({ ...base, busy: true }), 'working');
  assert.equal(viewOf({ ...base, remindAt: Date.now() + 60_000 }), 'reminders');
  assert.equal(viewOf({ ...base, pending: null, workflow: { jobs: [{ id: 'j', cron: '* * * * *', prompt: '', nextRunAt: 0 }] } }), 'workflows');
});

test('viewOf: an archived workflow still runs, so it shows (and can notify) as a workflow', () => {
  const workflow = { jobs: [{ id: 'j', cron: '* * * * *', prompt: '', nextRunAt: 0 }] };
  assert.equal(viewOf({ ...base, status: 'archived', pending: null, workflow }), 'workflows');
  assert.equal(viewOf({ ...base, status: 'archived', pending: null }), 'archived');
  assert.equal(viewOf({ ...base, pending: 'done', workflow }), 'input', 'a done card still counts for the badge and the push');
  assert.equal(viewOf({ ...base, status: 'archived', pending: 'ask', workflow }), 'input', 'an archived workflow with a question needs the person');
  assert.equal(viewOf({ ...base, status: 'archived', pending: null, asking: true, workflow }), 'input');
  assert.equal(viewOf({ ...base, status: 'archived', pending: 'reply', workflow }), 'workflows');
});

test('viewOf: an open card shows the task under Needs input, also while its agent works', () => {
  assert.equal(viewOf({ ...base, status: 'working', busy: true, pending: null, asking: true }), 'input');
  assert.equal(viewOf({ ...base, status: 'working', busy: true, pending: null, asking: false }), 'working');
  assert.equal(viewOf({ ...base, busy: true, asking: true, remindAt: Date.now() + 60_000 }), 'reminders');
  assert.equal(shouldNotify(viewOf({ ...base, status: 'working', busy: true, pending: null }), viewOf({ ...base, status: 'working', busy: true, pending: null, asking: true }), null), true);
});

test('message: the open question, or why the task waits', () => {
  const task = { ...base, id: 't', title: 'Fix login', owner: undefined } as never;
  const ask = message(task, [{ id: 'e', at: 1, kind: 'ask', question: 'Merge **now**?', options: [], links: [], commands: [] }] as never);
  assert.deepEqual(ask, { title: 'Fix login', body: 'Merge now?' });
  assert.equal(message({ ...(task as object), pending: 'limit' } as never, []).body, 'Usage limit');
});

test('devices: one entry per token, each person gets only theirs', () => {
  const tok = (c: string) => c.repeat(64);
  registerDevice({ token: tok('a'), name: 'iPhone' }, 'ann');
  registerDevice({ token: tok('b'), env: 'production' }, 'bob');
  registerDevice({ token: tok('A').toLowerCase(), name: 'iPhone again' }, 'ann');
  assert.throws(() => registerDevice({ token: 'nope' }, null));
  const list = JSON.parse(fs.readFileSync(path.join(process.env.TASKDESK_DATA!, 'push-devices.json'), 'utf8'));
  assert.equal(list.length, 2);
  assert.deepEqual(devicesFor({ owner: 'ann' }, list).map((d: { name?: string }) => d.name), ['iPhone again']);
  assert.equal(devicesFor({ owner: undefined }, list).length, 2);
  assert.equal(devicesFor({ owner: 'ann' }, [{ token: tok('c'), env: 'development', person: null, at: 0 }]).length, 1); // single-user
  removeDevice(tok('b'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(process.env.TASKDESK_DATA!, 'push-devices.json'), 'utf8')).length, 1);
});

test('the phone’s own switch: a muted device gets nothing, and turning it on again (the next registration) brings it back', () => {
  const tok = 'd'.repeat(64);
  registerDevice({ token: tok, name: 'muted', muted: true }, 'ann');
  assert.equal(devicesFor({ owner: 'ann' }).some((d) => d.token === tok), false);
  registerDevice({ token: tok, name: 'on again' }, 'ann');
  assert.equal(devicesFor({ owner: 'ann' }).some((d) => d.token === tok), true);
  removeDevice(tok);
});

test('provider token: an ES256 JWT Apple can verify', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  assert.equal(apnsConfig({}), null);
  const c = apnsConfig({ TASKDESK_APNS_KEY: pem, TASKDESK_APNS_KEY_ID: 'KEYIDXXXXX', TASKDESK_APNS_TEAM_ID: 'TEAMIDXXXX' })!;
  assert.equal(c.topic, 'dev.taskdesk.mobile');
  // The server's env file holds it as base64 in one line.
  assert.ok(apnsConfig({ TASKDESK_SECRET_APNS_KEY: Buffer.from(pem).toString('base64'), TASKDESK_APNS_KEY_ID: 'K', TASKDESK_APNS_TEAM_ID: 'T' }));
  const jwt = providerToken(c, 1_800_000_000_000);
  const [h, p, s] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url').toString()), { alg: 'ES256', kid: 'KEYIDXXXXX' });
  assert.deepEqual(JSON.parse(Buffer.from(p, 'base64url').toString()), { iss: 'TEAMIDXXXX', iat: 1_800_000_000 });
  assert.equal(Buffer.from(s, 'base64url').length, 64);
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
});

test('cardOf: the open question and its first real option answer from the notification', () => {
  const ask = (extra: object) => ({ id: 'a1', at: 1, kind: 'ask', question: 'Ship?', links: [], commands: [], ...extra });
  const opts = [{ label: 'Later', kind: 'remind', at: '+1h' }, { label: 'Yes, ship (Recommended)', reply: 'Ship it.' }, { label: 'No' }];
  assert.deepEqual(cardOf({ pending: 'ask' } as never, [ask({ options: opts })] as never), { kind: 'ask', askId: 'a1', answer: 'Ship it.', answerLabel: 'Yes, ship (Recommended)' });
  // A text-field card: options are only suggestions, so no one-tap answer.
  assert.deepEqual(cardOf({ pending: 'ask' } as never, [ask({ options: opts, input: {} })] as never), { kind: 'ask', askId: 'a1' });
  // A merge, split or Mac proposal is Taskdesk's own question: never answered blind from the lock screen.
  assert.deepEqual(cardOf({ pending: 'ask', asking: true } as never, [ask({ options: [{ label: 'Split' }], proposal: { kind: 'split' } })] as never), { kind: 'ask', askId: 'a1' });
  // Answered or closed cards do not count; a done card does.
  assert.equal(cardOf({ pending: 'ask' } as never, [ask({ options: opts, answered: true })] as never), null);
  assert.deepEqual(cardOf({ pending: 'done' } as never, []), { kind: 'done' });
  assert.equal(categoryOf({ kind: 'ask', askId: 'a', answer: 'x', answerLabel: 'x' }), 'td-ask-option');
  assert.equal(categoryOf({ kind: 'ask', askId: 'a' }), 'td-task');
  assert.equal(categoryOf({ kind: 'done' }), 'td-done');
  assert.equal(categoryOf(null), 'td-task');
});

test('shouldRetract: only when a task leaves Needs input', () => {
  assert.equal(shouldRetract('input', 'working'), true);
  assert.equal(shouldRetract('input', 'archived'), true);
  assert.equal(shouldRetract('input', 'reminders'), true);
  assert.equal(shouldRetract('working', 'input'), false);
  assert.equal(shouldRetract(undefined, 'archived'), false);
});

test('kinds: each phone turns single kinds off; unknown kinds are dropped, a phone without a list gets all', () => {
  const tok = 'e'.repeat(64);
  const d = registerDevice({ token: tok, off: ['done', 'todo', 'nonsense'] }, 'ann');
  assert.deepEqual(d.off, ['done', 'todo']);
  assert.equal(wants(d, 'done'), false);
  assert.equal(wants(d, 'question'), true);
  assert.equal(wants({ muted: true }, 'question'), false);
  assert.equal(wants({}, 'approval'), true);
  assert.equal(registerDevice({ token: tok }, 'ann').off, undefined);
  removeDevice(tok);
});

test('kindOf: a due reminder, a done card, a problem, a passkey card, else a question', () => {
  const ask = (approval?: object) => [{ id: 'e', at: 1, kind: 'ask', question: 'Q?', options: [], links: [], commands: [], ...(approval ? { approval } : {}) }] as never;
  assert.equal(kindOf({ pending: 'done' }, [], 'reminders'), 'reminder');
  assert.equal(kindOf({ pending: 'done' }, [], 'working'), 'done');
  assert.equal(kindOf({ pending: 'error' }, [], 'working'), 'problem');
  assert.equal(kindOf({ pending: 'limit' }, [], 'working'), 'problem');
  assert.equal(kindOf({ pending: 'ask' }, ask({ url: 'https://example.com' }), 'working'), 'approval');
  assert.equal(kindOf({ pending: 'ask' }, ask(), 'working'), 'question');
  assert.equal(kindOf({ pending: 'reply' }, [], 'working'), 'question');
});
