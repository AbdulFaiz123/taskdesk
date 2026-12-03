// SMS codes from the iPhone: a request per task + site, approval only with a code, one fill per approval, the code
// never in the agent's text, and the time limits.
import { after, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TASKDESK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'td-sms-'));
const sms = await import('./smscode.ts');
const flow = await import('./smsflow.ts');
import type { FillRequest } from './loginfill.ts';

// The module's timers are unref'd (they never hold the service open): keep the loop alive while a call waits.
const keep = setInterval(() => {}, 1_000);
after(() => clearInterval(keep));

const CODE = '482913';
const ctx = { person: 'alice', taskId: 't1', taskTitle: 'TK login', name: 'Alice' };
let url = 'https://login.tk.de/auth/sms';
let fills: FillRequest[] = [];
const deps = (waitMs = 50) => ({
  tab: async () => ({ profile: 'default', targetId: 'T', url, title: 'TK' }) as never,
  fill: async (_p: string, _t: string, req: FillRequest) => {
    fills.push(req);
    return { ok: true, host: new URL(url).hostname, filled: ['otp' as const], fields: { username: false, password: false, otp: true }, submitted: req.submit };
  },
  waitMs,
});

beforeEach(() => {
  sms._resetSms();
  fills = [];
  url = 'https://login.tk.de/auth/sms';
});

test('asks, waits, and types the approved code once', async () => {
  const p = flow.smsCode(ctx, { reason: 'Sign in to TK', from: 'TK' }, deps(2_000));
  await new Promise((r) => setTimeout(r, 20));
  const [req] = sms.smsView('alice');
  assert.equal(req.state, 'pending');
  assert.equal(req.site, 'tk.de');
  assert.equal(req.from, 'TK');
  assert.ok(!('code' in req));
  sms.approveSms('alice', req.id, { code: '482 913', sender: 'TK', via: 'automation' });
  const out = await p;
  assert.ok(!out.isError, out.text);
  assert.ok(!out.text.includes(CODE), 'the agent never sees the code');
  assert.equal(fills.length, 1);
  assert.equal(fills[0].otp, CODE);
  assert.equal(fills[0].tabHost, 'login.tk.de');
  assert.equal(sms.smsView('alice')[0].state, 'used');
  // Used up: a second call asks again.
  const again = await flow.smsCode(ctx, { reason: 'Sign in to TK' }, deps());
  assert.ok(again.waiting);
  assert.equal(fills.length, 1);
});

test('without an answer the call returns waiting; a later call fills', async () => {
  const out = await flow.smsCode(ctx, { reason: 'Sign in to TK' }, deps());
  assert.ok(out.waiting);
  assert.equal(flow.smsWaited(out.waiting!), false);
  sms.approveSms('alice', out.waiting!, { code: CODE });
  const next = await flow.smsCode(ctx, {}, deps());
  assert.ok(!next.isError, next.text);
  assert.equal(fills[0].otp, CODE);
});

test('the same task and site share one open request', async () => {
  const a = await flow.smsCode(ctx, { reason: 'one' }, deps());
  const b = await flow.smsCode(ctx, { reason: 'two' }, deps());
  assert.equal(a.waiting, b.waiting);
  assert.equal(sms.smsView('alice').length, 1);
});

test('needs a reason, https and a real site', async () => {
  assert.ok((await flow.smsCode(ctx, {}, deps())).isError);
  url = 'http://login.tk.de/';
  assert.ok((await flow.smsCode(ctx, { reason: 'x y z' }, deps())).isError);
  url = 'https://127.0.0.1/';
  assert.ok((await flow.smsCode(ctx, { reason: 'x y z' }, deps())).isError);
});

test('a tab on another site gets nothing, and the code stays for the right one', async () => {
  const out = await flow.smsCode(ctx, { reason: 'Sign in to TK' }, deps());
  sms.approveSms('alice', out.waiting!, { code: CODE });
  url = 'https://evil.example/tk.de';
  const wrong = await flow.smsCode(ctx, {}, deps());
  assert.ok(wrong.waiting || wrong.isError);
  assert.equal(fills.length, 0);
  url = 'https://login.tk.de/auth/sms';
  assert.ok(!(await flow.smsCode(ctx, {}, deps())).isError);
  assert.equal(fills[0].otp, CODE);
});

test('only the owner approves, only a code-like value, deny ends it', () => {
  const { req } = sms.requestSms({ ...ctx, reason: 'r', site: 'tk.de', host: 'login.tk.de' });
  assert.throws(() => sms.approveSms('bob', req.id, { code: CODE }));
  assert.throws(() => sms.approveSms('alice', req.id, { code: '12' }));
  assert.throws(() => sms.approveSms('alice', req.id, { code: '<script>' }));
  sms.denySms('alice', req.id);
  assert.equal(sms.getSms(req.id)?.state, 'denied');
  assert.throws(() => sms.approveSms('alice', req.id, { code: CODE }));
});

test('requests and codes run out', () => {
  const t0 = Date.now();
  const { req } = sms.requestSms({ ...ctx, reason: 'r', site: 'tk.de', host: 'login.tk.de' }, t0);
  sms.sweepSms(t0 + sms.PENDING_MS + 1);
  assert.equal(sms.getSms(req.id)?.state, 'expired');
  const { req: b } = sms.requestSms({ ...ctx, reason: 'r', site: 'tk.de', host: 'login.tk.de' }, t0);
  sms.approveSms('alice', b.id, { code: CODE }, t0);
  assert.ok(sms.approvedSms('t1', 'tk.de', t0 + 1000));
  sms.sweepSms(t0 + sms.CODE_MS + 1);
  assert.equal(sms.getSms(b.id)?.state, 'expired');
  assert.equal(sms.takeCode(b.id), null);
});
