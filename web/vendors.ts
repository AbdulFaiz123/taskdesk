// The providers on the Accounts page and ⇧A, grouped by who makes the models: Claude (its own list of accounts),
// then Google, OpenAI and open source. One rule for both lists; pure, tested in vendors.test.ts.
import type { ProviderKind, ProviderStatus } from './api.ts';

export type Vendor = 'google' | 'openai' | 'open';

export const VENDORS: { id: Vendor; label: string }[] = [
  { id: 'google', label: 'Google' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'open', label: 'Open source' },
];

export const vendorOf = (kind: ProviderKind): Vendor => (kind === 'antigravity' ? 'google' : kind === 'codex' ? 'openai' : 'open');

/** The providers other than Claude in sections, each in the order they were added; empty sections left out. */
export function byVendor<P extends Pick<ProviderStatus, 'kind'>>(providers: P[]): { vendor: (typeof VENDORS)[number]; providers: P[] }[] {
  return VENDORS.map((vendor) => ({ vendor, providers: providers.filter((p) => vendorOf(p.kind) === vendor.id) })).filter((s) => s.providers.length);
}

/** A plan window as the usage bar shows it: `name` "5 h" or "week", with the model group when there are several. */
export type Win = { name: string; pct: number; resetsAt: number | null };

export function providerWins(usage: ProviderStatus['usage']): Win[] {
  if (!usage?.length) return [];
  const groups = new Set(usage.map((u) => u.group)).size;
  return usage.map((u) => ({ name: `${groups > 1 ? `${u.group} ` : ''}${u.window === '5h' ? '5 h' : 'week'}`, pct: u.pct, resetsAt: u.resetsAt }));
}

/** The window that limits now: the fullest one (ties: the first). */
export const fullest = (wins: Win[]): Win | null => wins.reduce<Win | null>((best, w) => (!best || w.pct > best.pct ? w : best), null);
