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
const { sendNote, draftModel } = await import('./routes/inbox.ts');
const { getTask, listTasks } = await import('./store.ts');
const { callApi } = await import('./tools.ts');
const { LOCAL_CTX } = await import('./ctx.ts');
const { inboxNote, inboxThreadNote } = await import('./prompts.ts');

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
  assert.equal(r.body.studying, true, 'a session of its own studies the style');
  const studyTask = listTasks().find((t) => t.channel === 'inbox' && t.title.startsWith('Writing style'));
  assert.ok(studyTask, 'the study runs in an Inbox session, out of the task lists');
  assert.equal(studyTask!.model, 'sonnet', 'on the cheaper model');
  // The rest of these tests write threads by hand: no sessions on their own.
  assert.equal((await api('POST', '/api/inbox/auto', { on: false }, agentCtx)).status, 403, 'only the person turns it off');
  assert.equal((await api('POST', '/api/inbox/auto', { on: false })).body.on, false);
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
  // An agent may never press Send itself. The person's Send goes to the conversation's own session (made now).
  assert.equal((await api('POST', `/api/inbox/threads/${t.id}/send`, {}, agentCtx)).status, 403);
  const sent = await api('POST', `/api/inbox/threads/${t.id}/send`, {});
  assert.equal(sent.status, 200);
  const thread = inbox.findThread(null, t.id)!;
  const source = inbox.readInbox(null).sources.find((x) => x.id === thread.source)!;
  assert.equal(thread.draft?.state, 'sending');
  assert.equal(getTask(thread.task!)?.channel, 'inbox');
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
  // The sync agent's note lists the channels; each conversation's session gets its own channel's style only.
  const note = inboxNote('Alex', inbox.readInbox(null).sources);
  assert.match(note, new RegExp(`${slack.id}\\*\\* · slack`));
  assert.doesNotMatch(note, /Sign-off/);
  const fresh = inbox.readInbox(null).sources;
  const conv = { id: 'x1', people: ['Ann'] };
  assert.match(inboxThreadNote('Alex', conv, fresh.find((x) => x.id === src.id)), /Sign-off: VG/);
  assert.match(inboxThreadNote('Alex', conv, fresh.find((x) => x.id === slack.id)), /Not studied yet/);
  assert.equal((await api('POST', `/api/inbox/sources/${src.id}/study`)).status, 200, 'study runs in a session of its own');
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

test('a new message from someone else: its own session researches it and drafts, on the cheaper model', async () => {
  assert.deepEqual(await draftModel(null), { provider: 'claude', model: 'sonnet' });
  await api('POST', '/api/inbox/auto', { on: true });
  const src = inbox.readInbox(null).sources[0];
  // Only my own message: nothing to answer, no session.
  let t = (await api('POST', '/api/inbox/threads', { source: src.id, ext: 'a1', messages: [{ id: 'm1', from: 'Me', fromMe: true, at: 1, text: 'Hi Ann' }] }, agentCtx)).body;
  assert.equal(inbox.findThread(null, t.id)!.task, undefined);
  // Ann answers: a session starts on the thread and researches.
  t = (await api('POST', '/api/inbox/threads', { source: src.id, ext: 'a1', messages: [{ id: 'm2', from: 'Ann', at: 2, text: 'Price for 12 months?' }] }, agentCtx)).body;
  const full = inbox.findThread(null, t.id)!;
  assert.ok(full.task && full.researching);
  const task = getTask(full.task!)!;
  assert.equal(task.channel, 'inbox');
  assert.equal(task.model, 'sonnet');
  assert.equal(inbox.threadOfTask(null, task.id)?.id, t.id);
  // The same message again (a sync repeats itself) starts nothing new.
  const count = listTasks().length;
  await api('POST', '/api/inbox/threads', { source: src.id, ext: 'a1', messages: [{ id: 'm2', from: 'Ann', at: 2, text: 'Price for 12 months?' }] }, agentCtx);
  assert.equal(listTasks().length, count);
  // The session's result: what it needs, then a draft (either ends "Researching").
  let r = await api('POST', `/api/inbox/threads/${t.id}`, { waits: 'Which discount may I offer?' }, agentCtx);
  assert.equal(r.body.waits, 'Which discount may I offer?');
  assert.equal(r.body.researching, undefined);
  assert.equal(r.body.state, 'needs');
  r = await api('POST', `/api/inbox/threads/${t.id}`, { draft: { text: '20% for 12 months.' } }, agentCtx);
  assert.equal(r.body.waits, undefined);
  assert.equal(r.body.state, 'draft');
  // Its note: this thread, its channel's style, no cards.
  await api('POST', `/api/inbox/sources/${src.id}`, { style: '- Sie\n- Sign-off: VG' });
  const note = inboxThreadNote('Alex', full, inbox.readInbox(null).sources.find((x) => x.id === src.id));
  assert.match(note, new RegExp(`Thread ${t.id}`));
  assert.match(note, /Sign-off: VG/);
  assert.match(note, /No cards/);
  // A model of the person's choice wins; read-only channels get no drafts.
  await api('POST', '/api/inbox/auto', { model: 'haiku' });
  assert.deepEqual(await draftModel(null), { provider: 'claude', model: 'haiku' });
  await api('POST', `/api/inbox/sources/${src.id}`, { level: 0 });
  const quiet = (await api('POST', '/api/inbox/threads', { source: src.id, ext: 'a2', messages: [{ id: 'q', from: 'Bo', at: 3, text: 'hi' }] }, agentCtx)).body;
  assert.equal(inbox.findThread(null, quiet.id)!.task, undefined);
});
