// Bot settings › Owner (handover.ts): the owner offers a Bot to someone on its team; only their own click takes it.
// Then it runs as their user (folder in their home, a new session), its cards go to them, the old owner leaves it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-bothandover-'));
const data = path.join(dir, 'data');
fs.mkdirSync(path.join(data, 'events'), { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');
process.env.TASKDESK_PEOPLE_HOME = path.join(dir, 'home');
const person = (id: string, name: string, admin: boolean) => ({ id, name, logins: [`${id}@example.com`], linuxUser: `td-${id}`, admin, git: { name, email: `${id}@example.com` }, gateway: { port: 7400 }, accountOrder: [], allowAgentWake: 'no' });
fs.writeFileSync(path.join(data, 'people.json'), JSON.stringify({ people: [person('ann', 'Ann', false), person('bob', 'Bob', false), person('cid', 'Cid', true)] }));

const store = await import('./store.ts');
const { callApi } = await import('./tools.ts');
const { needsPerson } = await import('../web/view.ts');
const ctx = (p: string) => ({ person: p, actor: { kind: 'person' as const, person: p } });

const agentOf = (p: string, taskId: string) => ({ person: p, actor: { kind: 'agent' as const, taskId, person: p } });
const offer = (c: Parameters<typeof callApi>[0], id: string, owner: string) => callApi(c, 'POST', `/api/tasks/${id}/bot`, { owner });
const take = (c: Parameters<typeof callApi>[0], id: string, no = false) => callApi(c, 'POST', `/api/tasks/${id}/take-bot`, no ? { no: true } : {});
fs.mkdirSync(path.join(dir, 'home', 'td-bob', 'Source'), { recursive: true });

function bot(cwd = path.join(dir, 'home', 'td-ann', 'Source')) {
  const t = store.createTask({ prompt: 'x', cwd, model: 'opus', owner: 'ann' });
  store.updateTask(t.id, { sessionId: 'old-session', accountPin: 'acc1', bot: { name: 'Credits', face: '💳', job: 'Get credits.', budget: 0, level: 3, dir: '~/.claude/bots/c', since: 1, metric: null, spends: [], team: ['bob'], manager: 'bob' } as never });
  return t;
}

test('the owner offers, the new owner takes it: new owner, folder in their home, new session, old owner out', async () => {
  const t = bot();
  const o = await offer(ctx('ann'), t.id, 'bob');
  assert.equal(o.status, 200, JSON.stringify(o.body));
  assert.equal(store.getTask(t.id)!.owner, 'ann', 'an offer changes nothing yet');
  assert.deepEqual(store.getTask(t.id)!.ownerOffer?.to, 'bob');
  const r = await take(ctx('bob'), t.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const now = store.getTask(t.id)!;
  assert.equal(now.owner, 'bob');
  assert.equal(now.cwd, path.join(dir, 'home', 'td-bob', 'Source'));
  assert.equal(now.sessionId, null);
  assert.equal(now.accountPin, null);
  assert.equal(now.ownerOffer, null);
  assert.deepEqual(now.ownerFrom, { person: 'ann', cwd: path.join(dir, 'home', 'td-ann', 'Source') });
  assert.equal(now.bot!.team, undefined, 'bob is the owner now, ann is out');
  assert.equal(now.bot!.manager, undefined, 'the manager is the owner');
  assert.equal(needsPerson(now, 'bob'), true);
  assert.equal(needsPerson(now, 'ann'), false);
});

test('a folder the new owner does not have: their home', async () => {
  const t = bot(path.join(dir, 'home', 'td-ann', 'only-ann'));
  assert.equal((await offer(ctx('ann'), t.id, 'bob')).status, 200);
  assert.equal((await take(ctx('bob'), t.id)).status, 200);
  assert.equal(store.getTask(t.id)!.cwd, path.join(dir, 'home', 'td-bob'));
});

test('no agent offers or takes, only someone on the team gets it, only they take it', async () => {
  const t = bot();
  assert.equal((await offer(agentOf('ann', t.id), t.id, 'bob')).status, 403, 'the Bot itself');
  assert.equal((await offer(agentOf('ann', 'other-task'), t.id, 'bob')).status, 403, 'another agent of the owner');
  assert.equal((await offer({ ...ctx('ann'), via: 'other-task' }, t.id, 'bob')).status, 403, 'an agent acting for the owner');
  assert.equal((await offer(ctx('bob'), t.id, 'bob')).status, 403, 'a team member');
  assert.equal((await offer(ctx('cid'), t.id, 'cid')).status, 403, 'an admin of another person’s Bot');
  assert.equal((await offer(ctx('ann'), t.id, 'cid')).status, 400, 'not on the team');
  assert.equal((await offer(ctx('ann'), t.id, 'zed')).status, 400);
  assert.equal(store.getTask(t.id)!.ownerOffer ?? null, null);
  assert.equal((await offer(ctx('ann'), t.id, 'bob')).status, 200);
  assert.equal((await take(agentOf('bob', 'bobs-task'), t.id)).status, 403, 'an agent of the new owner');
  assert.equal((await take(ctx('ann'), t.id)).status, 403, 'the old owner');
  assert.equal(store.getTask(t.id)!.owner, 'ann');
  assert.equal((await take(ctx('bob'), t.id, true)).status, 200, 'bob says no');
  assert.equal(store.getTask(t.id)!.ownerOffer, null);
  assert.equal((await take(ctx('bob'), t.id)).status, 400, 'nothing to take');
  assert.equal(store.getTask(t.id)!.owner, 'ann');
});

test('the owner takes an offer back', async () => {
  const t = bot();
  assert.equal((await offer(ctx('ann'), t.id, 'bob')).status, 200);
  const back = await offer(ctx('ann'), t.id, 'ann');
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(store.getTask(t.id)!.ownerOffer, null);
  assert.equal((await take(ctx('bob'), t.id)).status, 400);
});

test('the open tasks the Bot started go along; archived ones and other people’s stay', async () => {
  const t = bot();
  const child = (extra: Partial<Parameters<typeof store.updateTask>[1]> = {}) => {
    const c = store.createTask({ prompt: 'child', cwd: path.join(dir, 'home', 'td-ann', 'Source'), model: 'opus', owner: 'ann', createdBy: { kind: 'agent', taskId: t.id } });
    store.updateTask(c.id, { sessionId: 's', ...extra });
    return c;
  };
  const open = child();
  const busy = child({ busy: true });
  const done = child({ status: 'archived' });
  const mine = store.createTask({ prompt: 'ann’s own', cwd: dir, model: 'opus', owner: 'ann' });
  assert.equal((await offer(ctx('ann'), t.id, 'bob')).status, 200);
  const r = await take(ctx('bob'), t.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((r.body as { tasks: number; later: number }).tasks, 1);
  assert.equal((r.body as { tasks: number; later: number }).later, 1);
  assert.equal(store.getTask(open.id)!.owner, 'bob');
  assert.equal(store.getTask(open.id)!.sessionId, null);
  assert.equal(store.getTask(done.id)!.owner, 'ann');
  assert.equal(store.getTask(mine.id)!.owner, 'ann');
  assert.equal(store.getTask(busy.id)!.owner, 'ann', 'it works: it moves when its turn ends');
  store.updateTask(busy.id, { busy: false });
  const { afterTurnHandover } = await import('./handover.ts');
  afterTurnHandover(busy.id);
  assert.equal(store.getTask(busy.id)!.owner, 'bob');
  assert.equal(store.getTask(busy.id)!.ownerOffer, null);
});

test('routines pause on take-over; an offer ends when its person leaves the team', async () => {
  const t = bot();
  store.updateTask(t.id, { workflow: { jobs: [{ id: 'j1', cron: '0 9 * * 1', prompt: 'x', nextRunAt: 0, gate: 'true' }] } });
  assert.equal((await offer(ctx('ann'), t.id, 'bob')).status, 200);
  assert.equal((await take(ctx('bob'), t.id)).status, 200);
  assert.ok(store.getTask(t.id)!.workflow!.jobs[0].paused, 'paused until bob resumes it');

  const u = bot();
  assert.equal((await offer(ctx('ann'), u.id, 'bob')).status, 200);
  assert.equal((await callApi(ctx('ann'), 'POST', `/api/tasks/${u.id}/bot`, { team: [], manager: null })).status, 200);
  assert.equal(store.getTask(u.id)!.ownerOffer, null);
  assert.equal((await take(ctx('bob'), u.id)).status, 400);
  assert.equal(store.getTask(u.id)!.owner, 'ann');
});

test('an admin changes team and manager of someone else’s Bot, nothing else; others still may not', async () => {
  const t = bot();
  const set = (c: Parameters<typeof callApi>[0], body: Record<string, unknown>) => callApi(c, 'POST', `/api/tasks/${t.id}/bot`, body);
  // Bob (on the team, no admin) may not.
  assert.equal((await set(ctx('bob'), { team: ['bob', 'cid'] })).status, 403);
  // Cid (admin) adds himself and becomes the manager; a full save from Bot settings with the rest unchanged passes.
  const b = store.getTask(t.id)!.bot!;
  const r = await set(ctx('cid'), { face: b.face, name: b.name, job: b.job, company: '', budget: b.budget, level: b.level, team: ['bob', 'cid'], manager: 'cid', notify: 'team' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const now = store.getTask(t.id)!;
  assert.deepEqual(now.bot!.team, ['bob', 'cid']);
  assert.equal(now.bot!.manager, 'cid');
  assert.equal(now.bot!.notify, 'team');
  assert.equal(now.owner, 'ann');
  const row = store.getEvents(t.id).findLast((e) => e.kind === 'activity') as { text: string; who?: string };
  assert.match(row.text, /team Bob, Cid/);
  assert.equal(row.who, 'by Cid', 'the row names the admin who changed it');
  // His agent may do the same (acting for the admin).
  assert.equal((await set(agentOf('cid', 'some-task'), { team: ['bob'], manager: null })).status, 200);
  assert.deepEqual(store.getTask(t.id)!.bot!.team, ['bob']);
  // Anything else stays the owner's: budget, level, name, job, an offer, ending it.
  for (const body of [{ budget: 50 }, { level: 0 }, { name: 'Mine' }, { job: 'Other.' }, { team: ['bob'], owner: 'bob' }, { off: true }, { metric: 'x' }]) {
    assert.equal((await set(ctx('cid'), body)).status, 403, JSON.stringify(body));
  }
  assert.equal(store.getTask(t.id)!.bot!.budget, 0);
  assert.equal(store.getTask(t.id)!.bot!.name, 'Credits');
});
