// Private sessions (private.ts) on the Claude accounts of the Taskdesk server. The Mac's own Claude login is one
// account; the server has the person's whole set (long-lived `claude setup-token` tokens, which do not renew, so the
// server and the Mac can use the same one without signing each other out). Each turn of a private session asks the
// server over the Mac channel (macagent.ts askServer → macchannel.ts) for the account it would use for the person's
// tasks now and gets its token for that one session. Nothing of the task goes to the server: only "a login, please"
// and, when a turn hits a usage limit or a problem with that account, which account and when it resets.
// The token is kept nowhere on the Mac (not in a file, not in the Keychain): it lives only in the session's env.
// Without the server (offline, not paired, no usable account) the session uses the Mac's own Claude login as before.
// TASKDESK_PRIVATE_SERVER_LOGINS=0 turns this off.
import { askServer, tellServer } from './macagent.ts';
import { privateMode } from './private.ts';

/** Accounts of the server start with this, so the runner can tell them from the Mac's own login. */
const PREFIX = 'server:';
const names = new Map<string, string>();

export const isServerAccount = (account: string | null | undefined): account is string => !!account?.startsWith(PREFIX);
/** The name the app shows for a server account a private session used. */
export const serverAccountName = (account: string) => names.get(account) ?? account.slice(PREFIX.length);

/** The login for one turn of a private session: an account of the server, or null (the Mac's own login then). */
export async function privateServerLogin(): Promise<{ env: Record<string, string>; account: string; email: string } | null> {
  if (process.env.TASKDESK_PRIVATE_SERVER_LOGINS === '0' || !privateMode()) return null;
  const r = await askServer({ t: 'claude-login' });
  const token = typeof r?.token === 'string' ? r.token : '';
  const id = typeof r?.account === 'string' ? r.account : '';
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(token) || !id) return null;
  const account = PREFIX + id;
  const email = typeof r?.email === 'string' && r.email ? r.email.slice(0, 200) : id;
  names.set(account, email);
  return { env: { CLAUDE_CODE_OAUTH_TOKEN: token }, account, email };
}

/** A turn on a server account hit a usage limit or a problem with the account: this person's private sessions skip it for a while (the server checks nothing of it and marks it for nobody else). */
export function reportServerAccount(account: string, what: { limit: { resetsAt: number | null } } | { problem: true }): void {
  const id = account.slice(PREFIX.length);
  if ('limit' in what) tellServer({ t: 'claude-account', kind: 'limit', account: id, resetsAt: what.limit.resetsAt });
  else tellServer({ t: 'claude-account', kind: 'problem', account: id });
}
