// The Inbox's sync in code (docs/inbox.md, "Sync"): every 2 minutes Taskdesk reads each person's Gmail and Slack
// channels itself, with their own connectors' sign-ins, and writes the threads into their Inbox. No agent, no model
// call: the reading is the kit's `taskdesk inbox-sync` (kit/lib/inboxsync.mjs), run as the person on a shared server
// (it reads their token files and keys), in this process elsewhere. Each channel keeps its cursor (`source.sync`), so a
// run reads only what is new. A new message from someone else starts that conversation's session (research in
// routes/inbox.ts), as before; automatic mail (notifications, newsletters that reach the inbox) comes as FYI and
// starts nothing. TASKDESK_INBOX_SYNC=off turns it off; TASKDESK_INBOX_SYNC_MS sets the interval (default 2 minutes).
import { readable, runSync, sendReply, type Readable, type SendInput, type SendResult, type SyncResult, type SyncSource } from '../kit/lib/inboxsync.mjs';
import { slackReplyTarget, type InboxThread } from '../web/inbox-rules.ts';
import { readInbox, retireAgent, setSourceSync, upsertThread } from './inbox.ts';
import { getTask } from './store.ts';
import { send } from './runner.ts';
import { kitJson } from './kit.ts';
import { getPerson, isMultiplayer, listPeople } from './people.ts';
import type { InboxSource } from '../web/inbox-rules.ts';

/** New sessions one run starts at most; the rest wait in Needs you, where "Draft it for me" starts one. */
export const MAX_SESSIONS = 5;

export const syncOn = (env: NodeJS.ProcessEnv = process.env) => env.TASKDESK_INBOX_SYNC !== 'off';
export const syncEvery = (env: NodeJS.ProcessEnv = process.env) => Math.max(30_000, Number(env.TASKDESK_INBOX_SYNC_MS) || 120_000);

/** The channels a run reads: mail and Slack with a connector; one the kit found no adapter for waits until its
 *  connector changes. Pure, tested. */
export function syncSources(sources: InboxSource[]): SyncSource[] {
  return sources
    .filter((s) => s.connector && (s.channel === 'email' || s.channel === 'slack'))
    .filter((s) => !(s.sync?.unsupported && s.sync.connector === s.connector))
    .map((s) => ({ id: s.id, channel: s.channel, connector: s.connector, account: s.account, ...(s.sync?.cursor ? { cursor: s.sync.cursor } : {}) }));
}

/** Runs the kit as the person (shared server) or here (this computer's one person). */
async function kit(person: string | null, input: Record<string, unknown>): Promise<unknown> {
  if (isMultiplayer()) {
    const p = person ? getPerson(person) : undefined;
    if (!p) throw new Error('no such person');
    return kitJson(p, ['inbox-sync'], { stdin: JSON.stringify(input), timeoutMs: 110_000 });
  }
  if (input.send) return sendReply(input.send as SendInput);
  return input.list ? readable() : runSync(input as { sources: SyncSource[] });
}

/** Whether Taskdesk sends this channel's replies itself (Gmail and Slack with a connector), not the thread's agent. */
export const sendsInCode = (s: InboxSource) => !!s.connector && (s.channel === 'email' || s.channel === 'slack');

/** What one Send gives the kit: the exact text and where it goes (Gmail: the thread; Slack: always a thread reply). Pure. */
// Always reply to all of the thread: a recipient an agent named (`draft.to`) is never used here, since the person approves
// the text and does not see the address (an injected mail could otherwise redirect the reply).
export function sendInput(t: Pick<InboxThread, 'ext' | 'messages'>, s: InboxSource, text: string): SendInput {
  const base = { channel: s.channel, connector: s.connector, account: s.account, text };
  if (s.channel === 'slack') {
    const r = slackReplyTarget(t);
    return { ...base, channelId: r.channel, threadTs: r.threadTs };
  }
  return { ...base, ext: t.ext };
}

/** Sends one approved draft with the person's own connector, in code: no agent, no model call. */
export async function sendInCode(person: string | null, input: SendInput): Promise<SendResult> {
  try {
    return (await kit(person, { send: input })) as SendResult;
  } catch (e) {
    // The kit itself failed or timed out: the send may have left already.
    return { ok: false, error: `Not sure it went out (${(e as Error).message}). Check the conversation before you send again.` };
  }
}

/** The person's connectors the Inbox can read, not yet added as a channel (one click in the Inbox page). */
export async function readableConnectors(person: string | null): Promise<Readable[]> {
  const r = (await kit(person, { list: true })) as { connectors?: Readable[] };
  const have = new Set(readInbox(person).sources.map((s) => `${s.channel}|${s.connector ?? ''}|${s.account.toLowerCase()}`));
  return (r.connectors ?? []).filter((c) => !have.has(`${c.channel}|${c.connector}|${c.account.toLowerCase()}`));
}

/**
 * Writes one run's results into the Inbox: the threads (merged by message id), each channel's cursor and state.
 * Returns the threads with a new message from someone else that need their session (not automatic mail).
 */
export function applyResults(person: string | null, results: SyncResult[], now = Date.now()): string[] {
  const research: string[] = [];
  let capped = 0;
  const sources = readInbox(person).sources;
  for (const r of results) {
    const src = sources.find((s) => s.id === r.id);
    if (!src) continue;
    if (!r.ok) {
      setSourceSync(person, r.id, { ...src.sync, at: now, ok: false, error: r.error ?? 'failed', unsupported: r.unsupported || undefined, connector: src.connector });
      continue;
    }
    let failed = false;
    for (const t of r.threads ?? []) {
      const before = readInbox(person).threads.find((x) => x.source === src.id && x.ext === t.ext);
      try {
        const up = upsertThread(person, {
          source: src.id,
          ext: t.ext,
          subject: t.subject,
          url: t.url,
          people: t.people,
          messages: t.messages,
          // Automatic mail: FYI when new, and it never opens a thread the person closed.
          ...(t.auto ? { state: before ? before.state : 'fyi' } : {}),
        });
        // A catch-up (first run, an outage) is history: it waits in Needs you without a session ("Draft it for me").
        if (up.incoming && !t.auto && !r.catchup) {
          if (research.length < MAX_SESSIONS) research.push(up.id);
          else capped++;
        }
      } catch (e) {
        failed = true;
        console.error(`[inbox-sync] ${src.id} ${t.ext}: ${(e as Error).message}`);
      }
    }
    // A thread that could not be written is read again next time: the cursor stays.
    setSourceSync(person, r.id, { cursor: failed ? src.sync?.cursor : (r.cursor ?? src.sync?.cursor), at: now, ok: true, connector: src.connector });
  }
  if (capped) console.log(`[inbox-sync] ${person ?? 'this computer'}: ${capped} more new conversations wait without a session (at most ${MAX_SESSIONS} per run)`);
  return research;
}

const running = new Set<string>();

/** One run for one person: read every channel, write the threads, start the sessions of new messages. */
export async function syncPerson(person: string | null, research: (person: string | null, threadId: string) => Promise<unknown>): Promise<void> {
  const k = person ?? '';
  if (!syncOn() || running.has(k)) return;
  const sources = syncSources(readInbox(person).sources);
  if (!sources.length) return;
  running.add(k);
  try {
    const out = (await kit(person, { sources })) as { results?: SyncResult[] };
    for (const id of applyResults(person, out.results ?? [])) await research(person, id).catch((e: Error) => console.error(`[inbox-sync] research ${id}: ${e.message}`));
  } catch (e) {
    console.error(`[inbox-sync] ${person ?? 'this computer'}: ${(e as Error).message}`);
  } finally {
    running.delete(k);
  }
}

/** Every person's channels, every 2 minutes (first run 20 s after the start). */
export function startInboxSync(research: (person: string | null, threadId: string) => Promise<unknown>) {
  if (!syncOn()) return;
  const people = () => (isMultiplayer() ? listPeople().map((p) => p.id) : [null]);
  // An Inbox agent of before would fill the Inbox a second time: tell it once to stop.
  for (const p of people()) {
    const old = retireAgent(p);
    const t = old ? getTask(old) : undefined;
    if (t && t.status !== 'archived')
      void send(t.id, 'Taskdesk now reads Gmail and Slack into the Inbox itself (docs/inbox.md, "Sync"). Stop writing threads to /api/inbox/threads: end the schedule jobs that only did that (unschedule) and keep only other work. Reply in one line what you changed.', 'continue', 'system').catch(() => {});
  }
  const all = () => {
    for (const p of people()) void syncPerson(p, research);
  };
  setTimeout(all, 20_000).unref();
  setInterval(all, syncEvery()).unref();
}
