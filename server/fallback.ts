// A provider other than Claude ran out of its quota or credits: the task moves to the next best provider that is ready
// and goes on by itself, like Taskdesk switches between Claude accounts. Claude first, then the agent engines, then the
// rest. A limited provider is skipped until its reset (or an hour). Pure, tested in fallback.test.ts.
import type { Kind } from './providers.ts';

/** Best first. Local models last: they are the weakest fallback. */
export const FALLBACK_ORDER: Kind[] = ['claude', 'codex', 'antigravity', 'openrouter', 'anthropic', 'ollama', 'lmstudio'];

export type Candidate = { id: string; kind: Kind; ready: boolean };

/** The providers a limited task may move to, best first: ready, not `from`, not limited. */
export function rankFallbacks(from: string, candidates: Candidate[], limited: (id: string) => boolean): string[] {
  const rank = (k: Kind) => {
    const i = FALLBACK_ORDER.indexOf(k);
    return i < 0 ? FALLBACK_ORDER.length : i;
  };
  const ok = candidates.filter((c) => c.id !== from && c.ready && !limited(c.id));
  ok.sort((a, b) => rank(a.kind) - rank(b.kind));
  return ok.map((c) => c.id);
}

/** The best of them. Null when none fits. */
export const pickFallback = (from: string, candidates: Candidate[], limited: (id: string) => boolean): string | null =>
  rankFallbacks(from, candidates, limited)[0] ?? null;

/**
 * The first of the ranked providers whose live check passes (signed in, server running): `check` is the provider's
 * status (providerStatus); a check that throws or does not answer within `ms` counts as not ready.
 */
export async function firstLive(ids: string[], check: (id: string) => Promise<boolean> | boolean, ms = 40_000): Promise<string | null> {
  for (const id of ids) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ok = await Promise.race([
      Promise.resolve().then(() => check(id)).catch(() => false),
      new Promise<boolean>((r) => (timer = setTimeout(() => r(false), ms))),
    ]);
    clearTimeout(timer);
    if (ok) return id;
  }
  return null;
}

/**
 * Providers not paid per use: a plan (Antigravity, Codex signed in with a ChatGPT plan, no API key or own endpoint) or
 * a local model. Only these take over when Claude itself is out of quota; a pay-per-use provider (OpenRouter, an API
 * key, a custom endpoint) never runs up a bill by itself.
 */
export function flatRate(p: { kind: Kind; baseUrl?: string }, hasKey: boolean): boolean {
  if (p.kind === 'antigravity' || p.kind === 'ollama' || p.kind === 'lmstudio') return true;
  if (p.kind === 'codex') return !hasKey && !p.baseUrl;
  return false;
}

/** "Resets in 4h55m16s" (Antigravity) or "try again in 2 hours 15 minutes" (Codex / APIs) → ms from now. */
export function resetsIn(text: string): number | null {
  const m = text.match(/(?:resets?|try again|retry|available(?: again)?)\s+in\s+((?:\d+\s*(?:days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|[dhms])\s*)+)/i);
  if (!m) return null;
  let ms = 0;
  for (const [, n, u] of m[1].matchAll(/(\d+)\s*(days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|[dhms])/gi)) {
    const unit = u[0].toLowerCase() as 'd' | 'h' | 'm' | 's';
    ms += Number(n) * { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 }[unit];
  }
  return ms || null;
}

/**
 * An agent engine (Antigravity, Codex) that says its quota is gone as the turn's last text instead of an error
 * ("⚠ Third-party quota reached. … Resets in 4h55m16s."). Only a short last text counts, not the agent's work.
 */
export function quotaText(text: string | undefined): boolean {
  const t = (text ?? '').trim();
  return t.length > 0 && t.length < 500 && /quota (reached|exceeded|exhausted)|out of (credits|quota)|upgrade your (subscription|plan) to increase|RESOURCE_EXHAUSTED/i.test(t);
}

/**
 * The turn failed because the task's provider (Antigravity, Codex) is signed out for its owner (agySignedOut,
 * codexSignedOut in runner.ts). Like a quota hit, the task then moves on to the next ready provider (Claude first).
 */
export const signedOutError = (error: string | null | undefined): boolean => !!error && / is not signed in for /.test(error);

/** Providers that hit their limit, per person, until when (ms). */
export class LimitBook {
  private map = new Map<string, number>();
  private key = (person: string | null, provider: string) => `${person ?? ''}\u0000${provider}`;
  mark(person: string | null, provider: string, until: number) {
    this.map.set(this.key(person, provider), until);
  }
  clear(person: string | null, provider: string) {
    this.map.delete(this.key(person, provider));
  }
  until(person: string | null, provider: string, now = Date.now()): number | null {
    const u = this.map.get(this.key(person, provider));
    return u !== undefined && u > now ? u : null;
  }
  limited(person: string | null, provider: string, now = Date.now()): boolean {
    return this.until(person, provider, now) !== null;
  }
}
