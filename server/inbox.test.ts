// The Inbox (server/inbox.ts, routes/inbox.ts, web/inbox-rules.ts): channels with their writing style, threads that
// merge by message id, drafts the agent never overwrites once the person edited them, Send through the agent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-inbox-'));
fs.mkdirSync(path.join(dir, 'data', 'events'), { recursive: true });
process.env.TASKDESK_DATA = path.join(dir, 'data');
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');

const rules = await import('../web/inbox-rules.ts');
const inbox = await import('./inbox.ts');
const { sendNote } = await import('./routes/inbox.ts');
const { callApi } = await import('./tools.ts');
const { LOCAL_CTX } = await import('./ctx.ts');
const { inboxNote } = await import('./prompts.ts');

const agentCtx = { ...LOCAL_CTX, via: 'agent-task' };
const api = async (method: 'GET' | 'POST' | 'DELETE', p: string, body?: Record<string, unknown>, ctx = LOCAL_CTX) => {
  const r = await callApi(ctx, method, p, body);
  return r as { status: number; body: any };
};

test('a channel needs a kind and an account; the same one twice is one channel', async () => {
  let r = await api('POST', '/api/inbox/sources', { channel: 'email' });
  assert.equal(r.status, 400);
  r = await api('POST', '/api/inbox/sources', { channel: 'Email', account: 'me@example.com', connector: 'google-work' });
  assert.equal(r.status, 200);
  assert.equal(r.body.created, true);
  assert.equal(r.body.source.channel, 'email');
  assert.equal(r.body.source.level, 1);
  assert.equal(r.body.studying, false, 'no agent yet: nothing studies the style');
  const again = await api('POST', '/api/inbox/sources', { channel: 'email', account: 'ME@example.com' });
  assert.equal(again.body.created, false);
  assert.equal(again.body.source.id, r.body.source.id);
});

test('threads merge by message id, oldest first, and a new message from someone else opens a done thread again', async () => {
  const src = inbox.readInbox(null).sources[0];
  let r = await api('POST', '/api/inbox/threads', { source: src.id, ext: 't1', subject: 'Pricing', messages: [{ id: 'b', from: 'Ann', at: 2000, text: 'second' }, { id: 'a', from: 'Ann', at: 1000, text: 'first' }] }, agentCtx);
  assert.equal(r.status, 200);
  const id = r.body.id;
  assert.equal(r.body.count, 2);
  assert.equal(r.body.messages.length, 1, 'the list carries only the newest message');
  // Seconds (Slack, Telegram) count as seconds.
  r = await api('POST', '/api/inbox/threads', { source: src.id, ext: 't1', messages: [{ id: 'a', from: 'Ann', at: 1000, text: 'first (edited)' }] }, agentCtx);
  let full = (await api('GET', `/api/inbox/threads/${id}`)).body;
  assert.deepEqual(full.messages.map((m: any) => m.text), ['first (edited)', 'second']);
  assert.equal(full.messages[0].at, 1000 * 1000);
  await api('POST', `/api/inbox/threads/${id}`, { state: 'done' });
  await api('POST', '/api/inbox/threads', { source: src.id, ext: 't1', messages: [{ id: 'c', from: 'Ann', at: 3000, text: 'third' }] }, agentCtx);
  full = (await api('GET', `/api/inbox/threads/${id}`)).body;
  assert.equal(full.state, 'needs');
  assert.equal(full.unread, true);
  r = await api('POST', '/api/inbox/threads', { source: 'nope', ext: 'x' }, agentCtx);
  assert.equal(r.status, 400);
});

test('a draft the person edited stays; Send goes through the agent, who reports it', async () => {
  const src = inbox.readInbox(null).sources[0];
  const t = (await api('POST', '/api/inbox/threads', { source: src.id, ext: 't2', messages: [{ id: 'x', from: 'Bob', at: 5, text: 'Can we talk?' }], draft: { text: 'Sure, Thursday?', note: 'calendar' } }, agentCtx)).body;
  assert.equal(t.state, 'draft');
  await api('POST', `/api/inbox/threads/${t.id}`, { draft: 'Sure, Friday 10:00?' });
  await api('POST', '/api/inbox/threads', { source: src.id, ext: 't2', draft: { text: 'Agent again' } }, agentCtx);
  let full = (await api('GET', `/api/inbox/threads/${t.id}`)).body;
  assert.equal(full.draft.text, 'Sure, Friday 10:00?');
  assert.equal(full.draft.by, 'person');
  // Without an agent, Send cannot go anywhere; an agent may never press Send itself.
  assert.equal((await api('POST', `/api/inbox/threads/${t.id}/send`, {})).status, 409);
  assert.equal((await api('POST', `/api/inbox/threads/${t.id}/send`, {}, agentCtx)).status, 403);
  const { thread, source } = inbox.requestSend(null, t.id);
  assert.equal(thread.draft?.state, 'sending');
  assert.throws(() => inbox.requestSend(null, t.id), /being sent/);
  const note = sendNote(thread, source, 'Alex');
  assert.match(note, /Sure, Friday 10:00\?/);
  assert.match(note, new RegExp(`/api/inbox/threads/${t.id}/sent`));
  await api('POST', `/api/inbox/threads/${t.id}/sent`, { error: 'token expired' }, agentCtx);
  full = (await api('GET', `/api/inbox/threads/${t.id}`)).body;
  assert.equal(full.draft.state, 'failed');
  inbox.requestSend(null, t.id);
  await api('POST', `/api/inbox/threads/${t.id}/sent`, { messageId: 'm9' }, agentCtx);
  full = (await api('GET', `/api/inbox/threads/${t.id}`)).body;
  assert.equal(full.draft, undefined);
  assert.equal(full.state, 'done');
  assert.equal(full.messages.at(-1).fromMe, true);
  assert.equal(full.messages.at(-1).text, 'Sure, Friday 10:00?');
});

test('the style profile: the agent saves it, the person edits it, the note carries it per channel', async () => {
  const src = inbox.readInbox(null).sources[0];
  const slack = (await api('POST', '/api/inbox/sources', { channel: 'slack', account: 'acme' })).body.source;
  let r = await api('POST', `/api/inbox/sources/${src.id}/style`, { style: '- Sie, formal\n- Sign-off: Beste Grüße', samples: 40 }, agentCtx);
  assert.equal(r.body.styleState, 'ready');
  assert.equal(r.body.style.samples, 40);
  r = await api('POST', `/api/inbox/sources/${slack.id}/style`, { error: 'no sent messages' }, agentCtx);
  assert.equal(r.body.styleState, 'failed');
  r = await api('POST', `/api/inbox/sources/${src.id}`, { style: '- Sie\n- Sign-off: VG' });
  assert.equal(r.body.style.by, 'person');
  const note = inboxNote('Alex', inbox.readInbox(null).sources);
  assert.match(note, /Sign-off: VG/);
  assert.match(note, new RegExp(`${slack.id}\\*\\* · slack`));
  assert.match(note, /not studied yet/);
  assert.equal((await api('POST', `/api/inbox/sources/${src.id}/study`)).status, 409, 'study needs the agent');
  const prompt = rules.styleStudyPrompt(src, 'Alex');
  for (const s of rules.STYLE_SECTIONS) assert.ok(prompt.includes(s));
  assert.match(prompt, new RegExp(`/api/inbox/sources/${src.id}/style`));
});

test('views, order, snooze and neighbours', () => {
  const now = 10_000;
  const t = (id: string, state: any, lastAt: number, snoozeUntil?: number) => ({ id, source: 's', ext: id, people: [], messages: [], state, updatedAt: 0, lastAt, snoozeUntil });
  const all = [t('a', 'fyi', 9), t('b', 'needs', 1), t('c', 'draft', 5), t('d', 'needs', 7), t('e', 'done', 8), t('f', 'needs', 9, now + 1)];
  assert.deepEqual(rules.viewThreads(all, 'inbox', now).map((x) => x.id), ['d', 'b', 'c', 'a']);
  assert.deepEqual(rules.viewThreads(all, 'done', now).map((x) => x.id), ['e']);
  assert.deepEqual(rules.viewThreads(all, 'snoozed', now).map((x) => x.id), ['f']);
  assert.equal(rules.needsCount(all, now), 3);
  const list = rules.viewThreads(all, 'inbox', now);
  assert.equal(rules.neighbour(list, 'b'), 'c');
  assert.equal(rules.neighbour(list, 'a'), 'c');
  assert.throws(() => rules.cleanState('open'));
  assert.equal(rules.cleanLevel(undefined), 1);
  assert.throws(() => rules.cleanLevel(5));
  assert.ok(rules.snoozeChoices(Date.now()).every((c) => c.until > Date.now()));
});

test('Slack sub-threads show under the message they answer', () => {
  const m = (id: string, at: number, reply?: string) => ({ id, from: 'x', at, text: id, reply });
  const shown = rules.threadOrder([m('r2', 3), m('root', 1), m('k1', 2, 'root'), m('k2', 4, 'root'), m('lost', 5, 'gone')]);
  assert.deepEqual(shown.map((x) => `${x.id}:${x.depth}`), ['root:0', 'k1:1', 'k2:1', 'r2:0', 'lost:0']);
});

test('snoozed threads come back when their time is up', async () => {
  const src = inbox.readInbox(null).sources[0];
  const t = (await api('POST', '/api/inbox/threads', { source: src.id, ext: 't3', state: 'fyi', messages: [{ id: 'z', from: 'C', at: 1, text: 'hi' }] }, agentCtx)).body;
  await api('POST', `/api/inbox/threads/${t.id}`, { snoozeUntil: Date.now() + 1000, unread: false });
  assert.equal(inbox.wakeSnoozed(null, Date.now()), 0);
  assert.equal(inbox.wakeSnoozed(null, Date.now() + 5000), 1);
  const full = inbox.findThread(null, t.id)!;
  assert.equal(full.state, 'needs');
  assert.equal(full.unread, true);
  assert.equal(full.snoozeUntil, undefined);
});
