// SMS codes from the person's iPhone (`sms_code`, tools.ts). iOS lets no app read SMS, so the iPhone gets them in
// one of two ways (ios/Taskdesk/SMSCodes.swift): a Shortcuts automation ("When I get a message containing Code / TAN")
// hands the message to the app's intent, which keeps it on the phone for a few minutes; or the person taps iOS's own
// code suggestion above the keyboard in the request's code field. Either way the code reaches the server only when an
// agent asked for one and the person approved that request with Face ID on the phone (`/api/vault/sms/<id>/approve`,
// only on the phone's listener, mobile.ts). The server keeps the code in memory only, types it once into the task's
// tab (loginfill.ts) and drops it; the agent never sees it. Requests are in memory too: a restart ends them.
import { randomBytes } from 'node:crypto';

export type SmsState = 'pending' | 'approved' | 'used' | 'denied' | 'expired';
export type SmsRequest = {
  id: string;
  person: string;
  taskId: string;
  taskTitle: string;
  reason: string;
  /** The registrable site (tk.de) and the exact host of the tab when the agent asked. */
  site: string;
  host: string;
  /** Who should send it, as the agent knows it (e.g. "TK"); shown on the phone. */
  from?: string;
  state: SmsState;
  createdAt: number;
  decidedAt?: number;
  /** The SMS sender the phone took the code from (shown in the activity row; never the code). */
  sender?: string;
  /** How the code came: from the Shortcuts automation, or typed / picked from the keyboard. */
  via?: 'automation' | 'typed';
};

/** A request waits this long for the person. */
export const PENDING_MS = 10 * 60_000;
/** An approved code is typed within this time or dropped. */
export const CODE_MS = 5 * 60_000;
const CODE = /^[A-Za-z0-9]{3,12}$/;

const requests = new Map<string, SmsRequest>();
/** The codes of approved requests: memory only, gone after the fill or CODE_MS. */
const codes = new Map<string, string>();
const waiters = new Map<string, Set<() => void>>();
type Listener = (r: SmsRequest, change: 'requested' | 'decided' | 'used') => void;
const listeners = new Set<Listener>();
export const onSmsChange = (fn: Listener) => void listeners.add(fn);
const tell = (r: SmsRequest, change: Parameters<Listener>[1]) => {
  for (const fn of listeners) {
    try {
      fn(r, change);
    } catch (e) {
      console.log(`[sms] listener: ${(e as Error).message}`);
    }
  }
};
const wake = (id: string) => {
  for (const fn of waiters.get(id) ?? []) fn();
  waiters.delete(id);
};

function finish(r: SmsRequest, state: SmsState, now = Date.now()) {
  r.state = state;
  r.decidedAt ??= now;
  codes.delete(r.id);
  wake(r.id);
  tell(r, state === 'used' ? 'used' : 'decided');
}

export function sweepSms(now = Date.now()) {
  for (const r of requests.values()) {
    if (r.state === 'pending' && now - r.createdAt > PENDING_MS) finish(r, 'expired', now);
    else if (r.state === 'approved' && now - (r.decidedAt ?? r.createdAt) > CODE_MS) finish(r, 'expired', now);
  }
  // Keep the last 20 per person for the phone's "Earlier"; older ones go.
  const ended = [...requests.values()].filter((r) => r.state !== 'pending' && r.state !== 'approved').sort((a, b) => b.createdAt - a.createdAt);
  const per = new Map<string, number>();
  for (const r of ended) {
    const n = (per.get(r.person) ?? 0) + 1;
    per.set(r.person, n);
    if (n > 20 || now - r.createdAt > 24 * 3600_000) requests.delete(r.id);
  }
}
setInterval(() => sweepSms(), 30_000).unref();

/** A new request, or the task's open one for the same site (an agent that calls again does not ask twice). */
export function requestSms(input: { person: string; taskId: string; taskTitle: string; reason: string; site: string; host: string; from?: string }, now = Date.now()): { req: SmsRequest; joined: boolean } {
  sweepSms(now);
  const open = [...requests.values()].find((r) => r.taskId === input.taskId && r.site === input.site && r.state === 'pending');
  if (open) {
    open.host = input.host;
    return { req: open, joined: true };
  }
  const reason = input.reason.trim().slice(0, 200);
  const from = input.from?.trim().slice(0, 40) || undefined;
  const r: SmsRequest = { id: `sms_${randomBytes(6).toString('hex')}`, person: input.person, taskId: input.taskId, taskTitle: input.taskTitle.slice(0, 120), reason, site: input.site, host: input.host, ...(from ? { from } : {}), state: 'pending', createdAt: now };
  requests.set(r.id, r);
  tell(r, 'requested');
  return { req: r, joined: false };
}

export const getSms = (id: string) => requests.get(id);

/** The task's approved request for this site whose code waits to be typed. */
/** A task handed over to another person: its SMS code requests of the old owner end. */
export function endTaskSms(taskId: string): number {
  const open = [...requests.values()].filter((r) => r.taskId === taskId && (r.state === 'pending' || r.state === 'approved'));
  for (const r of open) finish(r, 'expired');
  return open.length;
}

export function approvedSms(taskId: string, site: string, now = Date.now()): SmsRequest | undefined {
  sweepSms(now);
  return [...requests.values()].find((r) => r.taskId === taskId && r.site === site && r.state === 'approved' && codes.has(r.id));
}

/** The code, cleaned: spaces and dashes go (123 456, 123-456). */
export function cleanCode(v: unknown): string {
  const c = String(v ?? '').replace(/[\s-]/g, '');
  if (!CODE.test(c)) throw new Error('The code must be 3 to 12 letters or digits.');
  return c;
}

/** Phone listener only (mobile.ts): the person approved with Face ID and sends the code. */
export function approveSms(person: string, id: string, input: { code?: unknown; sender?: unknown; via?: unknown }, now = Date.now()): SmsRequest {
  sweepSms(now);
  const r = requests.get(id);
  if (!r || r.person !== person) throw new Error('No such request.');
  if (r.state !== 'pending') throw new Error(`This request is ${r.state} already.`);
  const code = cleanCode(input.code);
  const sender = typeof input.sender === 'string' && input.sender.trim() ? input.sender.trim().slice(0, 60) : undefined;
  if (sender) r.sender = sender;
  r.via = input.via === 'automation' ? 'automation' : 'typed';
  codes.set(r.id, code);
  r.state = 'approved';
  r.decidedAt = now;
  wake(r.id);
  tell(r, 'decided');
  return r;
}

export function denySms(person: string, id: string, now = Date.now()): SmsRequest {
  const r = requests.get(id);
  if (!r || r.person !== person) throw new Error('No such request.');
  if (r.state === 'pending' || r.state === 'approved') finish(r, 'denied', now);
  return r;
}

/** Takes the code for the one fill: afterwards it is gone, whatever the page does. */
export function takeCode(id: string): string | null {
  const r = requests.get(id);
  const c = codes.get(id);
  if (!r || r.state !== 'approved' || !c) return null;
  finish(r, 'used');
  return c;
}

/** Waits until the request is decided (or ms passed). */
export function waitForSms(id: string, ms: number): Promise<SmsRequest | undefined> {
  const r = requests.get(id);
  if (!r || r.state !== 'pending') return Promise.resolve(r);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t);
      waiters.get(id)?.delete(done);
      resolve(requests.get(id));
    };
    const t = setTimeout(done, ms);
    t.unref?.();
    if (!waiters.has(id)) waiters.set(id, new Set());
    waiters.get(id)!.add(done);
  });
}

/** What the phone shows (never a code): open requests first, then the last ended ones. */
export function smsView(person: string, now = Date.now()) {
  sweepSms(now);
  return [...requests.values()]
    .filter((r) => r.person === person)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 20)
    .map((r) => ({ id: r.id, taskId: r.taskId, taskTitle: r.taskTitle, reason: r.reason, site: r.site, host: r.host, from: r.from ?? null, state: r.state, createdAt: r.createdAt, decidedAt: r.decidedAt ?? null, sender: r.sender ?? null, until: r.createdAt + PENDING_MS }));
}

export function _resetSms() {
  requests.clear();
  codes.clear();
  waiters.clear();
}
