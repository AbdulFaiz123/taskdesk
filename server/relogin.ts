// Automatic re-login of a server Claude account (multiplayer). When Claude rejects an account's login ("Not logged in",
// an expired or revoked token), the tasks already go on with the person's next account (accounts.ts); this signs the
// account in again without the person: one "Claude account re-login" task per person (whose task hit it, else the account's
// owner, else the first admin) gets a run that does the "Sign in again" flow itself: POST /api/accounts/add, the claude.ai sign-in in
// the server browser, the sign-in mail from the person's work mailbox (Gmail connectors), the code back to Taskdesk.
// The person hears of it only when it fails or needs a 2FA code from their own device. At most one run per account per
// RETRY_MS (relogin.json), so a sign-in that keeps failing does not loop. TASKDESK_RELOGIN=off turns it off.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, addEvent, createTask, getTask, updateTask } from './store.ts';
import { getPerson, isMultiplayer, listPeople } from './people.ts';
import { personHome } from './authz.ts';
import { isServer } from './mode.ts';
import { reloginIntro, reloginRunPrompt } from './prompts.ts';

const FILE = path.join(DATA_DIR, 'relogin.json');
export const RETRY_MS = 6 * 3600_000;
const COMPANY = 'company';

type State = { tasks: Record<string, string>; last: Record<string, number> };
function load(): State {
  try {
    const s = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return { tasks: s.tasks ?? {}, last: s.last ?? {} };
  } catch {
    return { tasks: {}, last: {} };
  }
}
const save = (s: State) => fs.writeFileSync(FILE, JSON.stringify(s, null, 2));

/** Who signs an account in again (their Mac and mailboxes do it): the person who asked or whose task hit the rejected
 * login, else the account's owner when that is a person, else the first admin. (It was the owner or the first admin
 * only: a company account then went to an admin whose Mac and mail had nothing to do with it.) */
export function reloginPerson(owner: string, person: string | null = null): string | null {
  if (person && getPerson(person)) return person;
  if (owner !== COMPANY && getPerson(owner)) return owner;
  return listPeople().find((p) => p.admin)?.id ?? null;
}

/** The person's re-login task: the one made before (not deleted), else a new one, parked in Needs input → done. */
function taskFor(state: State, person: string): string {
  const known = state.tasks[person];
  if (known && getTask(known)) return known;
  const p = getPerson(person)!;
  const task = createTask({
    prompt: reloginIntro(p.name),
    cwd: personHome(p),
    model: 'sonnet',
    provider: 'claude',
    title: 'Claude account re-login',
    owner: person,
    createdBy: { kind: 'person', person },
  });
  updateTask(task.id, { status: 'input', pending: 'done' });
  addEvent(task.id, { kind: 'done', summary: task.prompt, links: [] });
  state.tasks[person] = task.id;
  return task.id;
}

type Deliver = (taskId: string, text: string) => Promise<unknown> | unknown;

/**
 * Start the re-login of one account (Claude rejected its login, or someone asked for it). Returns the task that does
 * it, or null when it is off, not a shared server, nobody may do it, or a run for this account started less than
 * RETRY_MS ago (unless `force`).
 */
export function requestRelogin(account: { id: string; email: string; owner: string }, deliver: Deliver, opts: { force?: boolean; now?: number; person?: string | null } = {}): string | null {
  if (process.env.TASKDESK_RELOGIN === 'off' || !isServer() || !isMultiplayer()) return null;
  const now = opts.now ?? Date.now();
  const state = load();
  if (!opts.force && now - (state.last[account.id] ?? 0) < RETRY_MS) return null;
  const person = reloginPerson(account.owner, opts.person ?? null);
  if (!person) return null;
  const taskId = taskFor(state, person);
  state.last[account.id] = now;
  save(state);
  console.warn(`taskdesk: signing account ${account.id} in again by itself (task ${taskId})`);
  void Promise.resolve(deliver(taskId, reloginRunPrompt(account.email))).catch((e) => console.error('taskdesk: re-login run:', e));
  return taskId;
}
