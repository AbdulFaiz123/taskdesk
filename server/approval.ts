// Approval cards: a passkey OK on a page of another site (a production guard, a release gate).
//
// The passkey is bound to that page's origin, so Taskdesk cannot do the WebAuthn step itself. The card has one button
// that opens the page on the device the person uses: a popup window on the web, a small Chrome app window from the
// Mac app (Electron has no iCloud Keychain passkeys), a Safari sheet in the iPhone app (SFSafariViewController). The
// card closes by itself: Taskdesk asks the agent's `check` address every few seconds while the card is open, and once
// it answers 2xx the card is answered and the agent goes on. Without `check` the person taps "Approved", or the agent
// watches the state itself and closes the card (close_question).
import type { ChatEvent } from './store.ts';

export type Approval = {
  /** The approval page (https), opened in-app on the person's device. */
  url: string;
  /** What waits, e.g. "Production release v0.2.7". */
  label?: string;
  /** An https address that answers 2xx once the approval is given (e.g. the guard's proof of this request). */
  check?: string;
  /** When Taskdesk saw `check` answer 2xx. */
  done?: number;
};

type AskEv = Extract<ChatEvent, { kind: 'ask' }>;

/** Taskdesk stops asking `check` this long after the card came up (a release waits 30 min at most). */
export const WATCH_MS = 3 * 3_600_000;
export const POLL_MS = 5_000;
export const APPROVED_LABEL = 'Approved';

const LOCAL = /^(localhost|127\.|0\.0\.0\.0$|\[::1?\]$|::1?$)/i;

/** An https URL that is not this machine; null otherwise. */
export function httpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^https:\/\//i.test(raw.trim()) || !URL.canParse(raw.trim())) return null;
  const u = new URL(raw.trim());
  if (!u.hostname || LOCAL.test(u.hostname)) return null;
  return u.toString();
}

/** The agent's `approval` argument, checked: an error text for the agent, or the approval to store. */
export function parseApproval(raw: unknown): Approval | string {
  if (!raw || typeof raw !== 'object') return 'approval must be an object with url (https).';
  const r = raw as Record<string, unknown>;
  const url = httpsUrl(r.url);
  if (!url) return 'approval.url must be the https address of the approval page (not localhost).';
  const check = r.check === undefined || r.check === '' ? undefined : httpsUrl(r.check);
  if (check === null) return 'approval.check must be an https address (not localhost) that answers 2xx once the approval is given, or left out.';
  const label = typeof r.label === 'string' && r.label.trim() ? r.label.trim().slice(0, 120) : undefined;
  return { url, ...(label ? { label } : {}), ...(check ? { check } : {}) };
}

/** The option every approval card gets: the person says it is done (also when `check` is slow or missing). */
export const approvedOption = (who: string) => ({
  label: APPROVED_LABEL,
  reply: `${who} approved it with the passkey. Check that it went through, then continue.`,
});

/** What the agent reads when Taskdesk saw the approval. */
export const approvedNote = (ask: Pick<AskEv, 'question'> & { approval?: Approval }, who: string) =>
  `[Taskdesk] ${who} approved "${ask.approval?.label ?? ask.question}" with the passkey: ${ask.approval?.check} answered OK. The card is closed. Continue.`;

/** The open approval cards whose `check` Taskdesk still asks. */
export function watched(events: ChatEvent[], now = Date.now()): (AskEv & { approval: Approval & { check: string } })[] {
  return events.filter(
    (e): e is AskEv & { approval: Approval & { check: string } } => {
      if (e.kind !== 'ask') return false;
      const a = (e as { approval?: Approval }).approval;
      return !!a?.check && !a.done && !e.answered && !e.closed && !e.deciding && now - e.at < WATCH_MS;
    },
  );
}

/** The label of the task's open approval card (Task.approval: the lists show "Passkey"), else null. */
export function openApproval(events: ChatEvent[]): string | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.kind !== 'ask' || e.answered || e.closed || e.deciding) continue;
    const a = (e as { approval?: Approval }).approval;
    if (a) return a.label ?? e.question;
  }
  return null;
}

/** Whether the check address says yes: 2xx. Redirects do not count (a sign-in page is no approval). */
export async function checkOnce(url: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    const r = await fetcher(url, { method: 'GET', redirect: 'manual', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(4_000) });
    await r.body?.cancel().catch(() => {});
    return r.status >= 200 && r.status < 300;
  } catch {
    return false;
  }
}

export type ApprovalDeps = {
  tasks: () => { id: string; asking?: boolean; status: string }[];
  events: (taskId: string) => ChatEvent[];
  /** Marks the card approved and answers it (the agent goes on). */
  approved: (taskId: string, ask: AskEv & { approval: Approval & { check: string } }) => void;
  fetcher?: typeof fetch;
};

const inFlight = new Set<string>();

/** One round: asks every watched card's `check`; an approval answers its card and the agent goes on. */
export async function checkApprovals(d: ApprovalDeps, now = Date.now()) {
  const jobs: Promise<void>[] = [];
  for (const t of d.tasks()) {
    if (!t.asking || t.status === 'archived') continue;
    for (const ask of watched(d.events(t.id), now)) {
      if (inFlight.has(ask.id)) continue;
      inFlight.add(ask.id);
      jobs.push(
        checkOnce(ask.approval.check, d.fetcher)
          .then((ok) => {
            if (!ok) return;
            // The person or the agent may have answered it while the request ran.
            const cur = d.events(t.id).find((e) => e.id === ask.id);
            if (!cur || cur.kind !== 'ask' || cur.answered || cur.closed) return;
            d.approved(t.id, ask);
          })
          .finally(() => inFlight.delete(ask.id)),
      );
    }
  }
  await Promise.all(jobs);
}
