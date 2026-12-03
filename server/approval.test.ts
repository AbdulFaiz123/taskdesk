import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatEvent } from './store.ts';
import { approvedNote, checkApprovals, checkOnce, httpsUrl, openApproval, parseApproval, WATCH_MS, watched, type Approval } from './approval.ts';

const GUARD = 'https://guard.example.ts.net:8443/?r=ab12';
const CHECK = 'https://guard.example.ts.net:8443/api/proof/ab12';

const ask = (over: Partial<Extract<ChatEvent, { kind: 'ask' }>> & { approval?: Approval } = {}): ChatEvent => ({
  id: 'a1',
  at: 1_000,
  kind: 'ask',
  question: 'Approve the release',
  options: [],
  links: [],
  commands: [],
  approval: { url: GUARD, label: 'Production release v0.2.7', check: CHECK },
  ...over,
});

test('parseApproval: only https pages, not this machine; check optional', () => {
  assert.deepEqual(parseApproval({ url: GUARD, label: ' Release v1 ', check: CHECK }), { url: GUARD, label: 'Release v1', check: CHECK });
  assert.deepEqual(parseApproval({ url: GUARD }), { url: GUARD });
  assert.equal(typeof parseApproval({ url: 'http://guard.example/' }), 'string');
  assert.equal(typeof parseApproval({ url: 'https://localhost:8443/' }), 'string');
  assert.equal(typeof parseApproval({ url: 'https://127.0.0.1/' }), 'string');
  assert.equal(typeof parseApproval({ url: GUARD, check: 'javascript:alert(1)' }), 'string');
  assert.equal(typeof parseApproval(null), 'string');
  assert.equal(httpsUrl('https://'), null);
});

test('watched: open cards with a check, not done, not answered, not too old', () => {
  assert.equal(watched([ask()], 2_000).length, 1);
  assert.equal(watched([ask({ answered: true })], 2_000).length, 0);
  assert.equal(watched([ask({ closed: 'x' })], 2_000).length, 0);
  assert.equal(watched([ask({ deciding: true })], 2_000).length, 0);
  assert.equal(watched([ask({ approval: { url: GUARD } })], 2_000).length, 0);
  assert.equal(watched([ask({ approval: { url: GUARD, check: CHECK, done: 5 } })], 2_000).length, 0);
  assert.equal(watched([ask()], 1_000 + WATCH_MS + 1).length, 0);
});

test('openApproval: the label of the open approval card for the lists', () => {
  assert.equal(openApproval([ask()]), 'Production release v0.2.7');
  assert.equal(openApproval([ask({ approval: { url: GUARD } })]), 'Approve the release');
  assert.equal(openApproval([ask({ answered: true })]), null);
  assert.equal(openApproval([ask({ approval: undefined })]), null);
});

test('checkOnce: 2xx is a yes; 404, redirects and errors are no', async () => {
  const f = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;
  assert.equal(await checkOnce(CHECK, f(200)), true);
  assert.equal(await checkOnce(CHECK, f(404)), false);
  assert.equal(await checkOnce(CHECK, f(302)), false);
  assert.equal(await checkOnce(CHECK, (async () => { throw new Error('down'); }) as unknown as typeof fetch), false);
});

test('checkApprovals: a yes answers the card once; a no leaves it', async () => {
  let events: ChatEvent[] = [ask()];
  let status = 404;
  const calls: string[] = [];
  const done: string[] = [];
  const deps = {
    tasks: () => [{ id: 't1', asking: true, status: 'input' }],
    events: () => events,
    approved: (taskId: string, a: { id: string }) => {
      done.push(`${taskId}:${a.id}`);
      events = events.map((e) => (e.id === a.id ? ({ ...e, answered: true } as ChatEvent) : e));
    },
    fetcher: (async (url: string) => {
      calls.push(url);
      return new Response(null, { status });
    }) as unknown as typeof fetch,
  };
  await checkApprovals(deps, 2_000);
  assert.deepEqual(done, []);
  status = 200;
  await checkApprovals(deps, 2_000);
  await checkApprovals(deps, 2_000);
  assert.deepEqual(done, ['t1:a1']);
  assert.deepEqual(calls, [CHECK, CHECK]);
});

test('approvedNote names what was approved and says to continue', () => {
  const a = ask() as Extract<ChatEvent, { kind: 'ask' }> & { approval: Approval };
  assert.match(approvedNote(a, 'Alex'), /Alex approved "Production release v0.2.7".*Continue\./);
});
