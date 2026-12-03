// Bots (bots.ts, docs/bots.md): settings, budget, stats, the wake-up note, and that tick() stops a Bot over budget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-bots-'));
process.env.TASKDESK_DATA = path.join(dir, 'data');
fs.mkdirSync(process.env.TASKDESK_DATA, { recursive: true });

const bots = await import('./bots.ts');
const store = await import('./store.ts');
const { tick, botSpent } = await import('./runner.ts');

test('botFrom: name and job needed for a new Bot; defaults; a change keeps the rest', () => {
  assert.deepEqual(bots.botFrom({ job: 'x' }, null, 'abcdef12'), { error: 'Give the Bot a name.' });
  assert.ok('error' in bots.botFrom({ name: 'CI Keeper' }, null, 'abcdef12'));
  const b = bots.botFrom({ name: 'CI Keeper!', job: 'Keep master green.' }, null, 'abcdef12', 1000);
  assert.ok(!('error' in b));
  if ('error' in b) return;
  assert.equal(b.budget, 0, 'no company budget unless given');
  assert.equal(b.level, 1);
  assert.equal(b.dir, '~/.claude/bots/ci-keeper-abcdef');
  assert.ok(b.face);
  const c = bots.botFrom({ level: 2, metric: 'green' }, b, 'abcdef12', 2000);
  assert.ok(!('error' in c));
  if ('error' in c) return;
  assert.equal(c.name, 'CI Keeper!');
  assert.equal(c.level, 2);
  assert.deepEqual(c.metric, { text: 'green', at: 2000 });
  assert.equal(c.dir, b.dir, 'the folder stays when the name changes');
  assert.ok('error' in bots.botFrom({ level: 7 }, b, 'abcdef12'));
  assert.ok('error' in bots.botFrom({ budget: -1 }, b, 'abcdef12'));
});

test('spend: the Bot records company payments; budget is per month; bad input refused', () => {
  const b = bots.botFrom({ name: 'Outbound', job: 'j', budget: 150 }, null, 't1', 1000);
  if ('error' in b) throw new Error(b.error);
  assert.equal(b.budget, 150);
  const now = new Date(2026, 11, 3, 12).getTime();
  const one = bots.botFrom({ spend: { usd: 12.5, what: 'domain acme-mail.com, Namecheap' } }, b, 't1', now);
  if ('error' in one) throw new Error(one.error);
  const two = bots.botFrom({ spend: { usd: 30, what: '5 mailboxes, Google Workspace' } }, one, 't1', now + 1000);
  if ('error' in two) throw new Error(two.error);
  assert.equal(two.spends?.length, 2);
  assert.equal(bots.spentThisMonth(two, now + 2000), 42.5);
  assert.equal(bots.spentThisMonth(two, new Date(2027, 0, 2).getTime()), 0, 'a new month starts at 0');
  assert.match(bots.budgetLine(two, now + 2000), /\$42\.50 of \$150 spent this month, \$107\.50 left/);
  assert.ok('error' in bots.botFrom({ spend: { usd: -1, what: 'x' } }, b, 't1'));
  assert.ok('error' in bots.botFrom({ spend: { usd: 5 } }, b, 't1'));
  const none = bots.botFrom({ name: 'A', job: 'j' }, null, 't2');
  if ('error' in none) throw new Error(none.error);
  assert.equal(none.budget, 0);
  assert.match(bots.budgetLine(none), /every payment is a card first/);
});

test('weekStart is Monday 00:00 local', () => {
  const thu = new Date(2026, 11, 3, 15, 30).getTime();
  assert.equal(new Date(bots.weekStart(thu)).getDay(), 1);
  assert.equal(bots.weekKey(thu), '2026-11-30');
  const mon = new Date(2026, 10, 30, 0, 0).getTime();
  assert.equal(bots.weekStart(mon), mon);
});

test('familyOf follows workers of workers; spentOf sums only them', () => {
  const tasks = [{ id: 'bot' }, { id: 'w1', parentTaskId: 'bot' }, { id: 'w2', parentTaskId: 'w1' }, { id: 'other' }];
  const ids = bots.familyOf('bot', tasks);
  assert.deepEqual([...ids].sort(), ['bot', 'w1', 'w2']);
  const row = (task: string) => ({ t: 1, task, k: 'task' as const, m: 'claude-sonnet-4-5', i: 1_000_000, o: 0, cr: 0, cw: 0 });
  const one = bots.spentOf(new Set(['bot']), [row('bot')]);
  assert.ok(one > 0);
  assert.equal(bots.spentOf(ids, [row('bot'), row('w2'), row('other')]), Math.round(one * 2 * 100) / 100);
});

test('shippedOf counts distinct PR links of the last week', () => {
  const ev = (at: number, text: string) => ({ id: String(at), at, kind: 'assistant' as const, text });
  const events = [
    ev(10, 'old https://github.com/acme/app/pull/1'),
    ev(200, 'merged https://github.com/acme/app/pull/2 and https://github.com/acme/app/pull/2'),
    { id: 'd', at: 300, kind: 'done' as const, summary: 'done', links: [{ label: 'PR', url: 'https://github.com/acme/app/pull/3' }] },
  ];
  assert.deepEqual(bots.shippedOf(events, 100), ['https://github.com/acme/app/pull/2', 'https://github.com/acme/app/pull/3']);
});

test('the wake-up note names the folder, the level rule and the status call, and is the same every run', () => {
  const b = bots.botFrom({ name: 'OSS Manager', job: 'Run our open-source repo.', level: 1 }, null, 'task1234');
  if ('error' in b) throw new Error(b.error);
  const a = bots.botNote({ id: 'task1234', title: 'x', bot: b }, 'Alice');
  assert.equal(a, bots.botNote({ id: 'task1234', title: 'x', bot: b }, 'Alice'));
  assert.match(a, /~\/\.claude\/bots\/oss-manager-task12/);
  assert.match(a, /Run our open-source repo\./);
  assert.match(a, /messages to other people are cards/);
  assert.match(a, /POST \/api\/tasks\/task1234\/bot/);
  assert.match(a, /run_input/);
});

test('statsOf: next wake-up, needs you, stuck over budget', () => {
  const now = new Date(2026, 11, 3, 12).getTime();
  const t = store.createTask({ prompt: 'p', cwd: dir, model: 'sonnet' });
  const b0 = bots.botFrom({ name: 'S', job: 'j', budget: 10 }, null, t.id);
  if ('error' in b0) throw new Error(b0.error);
  const b = bots.botFrom({ spend: { usd: 12, what: 'tool' } }, b0, t.id, now - 1000);
  if ('error' in b) throw new Error(b.error);
  store.updateTask(t.id, { bot: b, asking: true, workflow: { jobs: [{ id: 'j1', cron: '0 9 * * *', prompt: 'x', nextRunAt: now + 5000, lastRunAt: now - 5000 }] } });
  const s = bots.statsOf(store.getTask(t.id)!, [], 2, now);
  assert.equal(s.nextWake, now + 5000);
  assert.equal(s.lastWake, now - 5000);
  assert.equal(s.needsYou, true);
  assert.equal(s.spent, 12);
  assert.equal(s.budgetState, 'over');
  assert.equal(s.aiCost, 2, 'Claude use is shown apart');
  assert.equal(s.stuck, null, 'company spend never stops a Bot');
});

test('tick: Claude use never stops a Bot; it wakes up with its budget line', () => {
  const t = store.createTask({ prompt: 'p', cwd: dir, model: 'sonnet' });
  const b = bots.botFrom({ name: 'Busy', job: 'j', budget: 5 }, null, t.id);
  if ('error' in b) throw new Error(b.error);
  store.updateTask(t.id, { status: 'input', pending: 'done', bot: b, workflow: { jobs: [{ id: 'j1', cron: '0 9 * * *', prompt: 'x', nextRunAt: Date.now() - 1000, fresh: true }] } });
  const day = new Date().toISOString().slice(0, 10);
  fs.mkdirSync(path.join(process.env.TASKDESK_DATA!, 'usage'), { recursive: true });
  fs.appendFileSync(path.join(process.env.TASKDESK_DATA!, 'usage', `${day}.jsonl`), JSON.stringify({ t: Date.now() - 60_000, task: t.id, k: 'workflow', m: 'claude-opus-4-1', i: 1_000_000, o: 100_000, cr: 0, cw: 0 }) + '\n');
  assert.ok(botSpent(t.id) > 5);
  tick();
  const after = store.getTask(t.id)!;
  assert.ok(after.freshRun, 'it woke up');
  assert.match(after.freshRun?.input ?? '', /Company budget: \$0\.00 of \$5/);
  assert.equal(store.getEvents(t.id).filter((e) => e.kind === 'ask').length, 0, 'no budget card');
});

test('botsOn: off by default, on for everyone, or only the people named', () => {
  assert.equal(bots.botsOn('alice', undefined), false);
  assert.equal(bots.botsOn('alice', 'off'), false);
  assert.equal(bots.botsOn(null, 'on'), true);
  assert.equal(bots.botsOn('bob', 'all'), true);
  assert.equal(bots.botsOn('alice', 'alice, carol'), true);
  assert.equal(bots.botsOn('bob', 'alice,carol'), false);
  assert.equal(bots.botsOn(null, 'alice'), false);
});
