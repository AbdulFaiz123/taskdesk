// Subscription fees for Settings › Usage: what each Claude account costs a month, so "actually paid" counts the
// subscriptions too, spread evenly over the days shown (a month = 365/12 days).
//
// Two things make a fee, and Taskdesk keeps no price list of its own:
// - The plan prices come from Anthropic's public pricing page (claude.com/pricing), fetched every 12 h. The page marks
//   each price with `data-plan="<plan>_monthly"`; `parsePricingPage` reads those (the plan's name from the page too).
//   When the page cannot be read (or no longer has those marks) the fees show as broken until an update fixes it.
// - The plan of each account: automatic when Anthropic tells it (a token with the profile scope, e.g. a full Claude
//   Code login: /api/oauth/profile's rate-limit tier and organization type). `claude setup-token` tokens (every shared
//   server's accounts) are refused there, so their plan is unknown until someone picks it on the Usage page. A picked
//   plan is kept with who and when (`<data>/usage/plans-set.json`) and the page says it was set by hand and may be out
//   of date (an upgrade or downgrade since). An automatic plan always wins over a picked one. Discounts and vouchers
//   are not known: the fee is the list price.
// Pure parts tested in fees.test.ts.
import fs from 'node:fs';
import path from 'node:path';

export const DAYS_A_MONTH = 365 / 12;
export const PRICING_URL = 'https://claude.com/pricing';
const REFRESH_MS = 12 * 3_600_000;
/** A list older than this (every refresh failed) counts as broken. */
const STALE_MS = 3 * 86_400_000;

/** One plan as the pricing page lists it: `id` from its data-plan mark (`max_5x`, `team_premium`), USD a month. */
export type Plan = { id: string; name: string; monthly: number };
export type PlanList = { plans: Plan[]; fetched: number };
/** A plan picked by hand on the Usage page. */
export type PlanPick = { plan: string; at: number; by: string };
export type Picks = Record<string, PlanPick>;

/** One account on the Usage page. `source`: where its plan comes from (`api`: Anthropic said so; `manual`: picked by
 *  hand); `monthly`: its list price (null: plan unknown or prices unavailable). */
export type FeeRow = {
  id: string;
  label: string;
  owner?: string;
  plan: string | null;
  planName: string | null;
  source: 'api' | 'manual' | null;
  setAt?: number;
  setBy?: string;
  monthly: number | null;
  inPeriod: number;
};

/** The part of a monthly fee that falls into `days` days. */
export const feeFor = (monthly: number, days: number) => (monthly * days) / DAYS_A_MONTH;

const decode = (s: string) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** The monthly plan prices on Anthropic's pricing page: every `data-plan="<id>_monthly[_per_seat]"` price, named by
 *  the plan heading (and seat name) before it. Empty when the page has none (changed: the caller shows it broken). */
export function parsePricingPage(html: string): Plan[] {
  const out: Plan[] = [];
  const re = /data-plan="([a-z0-9_]+?)_monthly(_per_seat)?"[^>]*>\s*(?:US)?\$([0-9][0-9,]*(?:\.[0-9]+)?)\s*</g;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const id = m[1];
    if (out.some((p) => p.id === id)) continue;
    const before = html.slice(Math.max(0, m.index - 6000), m.index);
    const last = (cls: string) => {
      const all = [...before.matchAll(new RegExp(`class="[^"]*__${cls}\\b[^"]*"[^>]*>([\\s\\S]{1,80}?)</`, 'g'))];
      const hit = all.at(-1);
      return hit ? { text: decode(hit[1]), at: hit.index ?? 0 } : null;
    };
    const plan = last('planName');
    const seat = last('seatName');
    const name = plan && seat && seat.at > plan.at ? `${plan.text} · ${seat.text}` : (plan?.text ?? id.replace(/_/g, ' '));
    const monthly = Number(m[3].replace(/,/g, ''));
    if (name && Number.isFinite(monthly) && monthly > 0) out.push({ id, name, monthly });
  }
  return out;
}

/** The plan an OAuth profile (/api/oauth/profile) names, as a pricing-page id; null when it does not say or is a plan
 *  the page has no price for (Enterprise, free). */
export function planFromProfile(j: unknown): string | null {
  const o = (j as { organization?: { organization_type?: unknown; rate_limit_tier?: unknown } } | null)?.organization;
  const type = typeof o?.organization_type === 'string' ? o.organization_type : '';
  const tier = typeof o?.rate_limit_tier === 'string' ? o.rate_limit_tier : '';
  const team = /team/i.test(type);
  if (/max_20x/i.test(tier)) return team ? null : 'max_20x';
  if (/max_5x/i.test(tier)) return team ? 'team_premium' : 'max_5x';
  if (team) return 'team';
  if (/claude_max/i.test(type)) return 'max_5x';
  if (/claude_pro/i.test(type)) return 'pro';
  return null;
}

/** The rows of the Usage page: per account its plan (automatic, else picked), its price and the part in `days` days.
 *  `plans` null: the prices are unavailable, so no fee is counted. */
export function feeRows(
  accounts: { id: string; label: string; owner?: string }[],
  detected: Record<string, string | null>,
  picks: Picks,
  plans: Plan[] | null,
  days: number,
): FeeRow[] {
  return accounts.map((a) => {
    const auto = detected[a.id] ?? null;
    const pick = auto ? undefined : picks[a.id];
    const planId = auto ?? pick?.plan ?? null;
    const p = planId ? plans?.find((x) => x.id === planId) : undefined;
    const monthly = p ? p.monthly : null;
    return {
      id: a.id,
      label: a.label,
      ...(a.owner ? { owner: a.owner } : {}),
      plan: planId,
      planName: p?.name ?? null,
      source: auto ? 'api' : pick ? 'manual' : null,
      ...(pick ? { setAt: pick.at, setBy: pick.by } : {}),
      monthly,
      inPeriod: monthly ? feeFor(monthly, days) : 0,
    };
  });
}

// ---- Files ----

const pricesFile = (dataDir: string) => path.join(dataDir, 'usage', 'plan-prices.json');
const picksFile = (dataDir: string) => path.join(dataDir, 'usage', 'plans-set.json');

function writeJson(file: string, v: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(v, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

export function loadPicks(dataDir: string): Picks {
  try {
    const raw = JSON.parse(fs.readFileSync(picksFile(dataDir), 'utf8')) as Record<string, Partial<PlanPick>>;
    const out: Picks = {};
    for (const [k, v] of Object.entries(raw)) if (typeof v?.plan === 'string' && typeof v.at === 'number') out[k] = { plan: v.plan, at: v.at, by: String(v.by ?? '') };
    return out;
  } catch {
    return {};
  }
}

/** Picks (or with null clears) one account's plan. */
export function savePick(dataDir: string, id: string, plan: string | null, by: string, now = Date.now()): Picks {
  const picks = loadPicks(dataDir);
  if (plan === null) delete picks[id];
  else picks[id] = { plan, at: now, by };
  writeJson(picksFile(dataDir), picks);
  return picks;
}

// ---- The price list: fetched, kept, broken ----

let dataDir: string | null = null;
let list: PlanList | null | undefined;
let lastError: string | null = null;

function loadList(): PlanList | null {
  if (list !== undefined) return list;
  list = null;
  if (!dataDir) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(pricesFile(dataDir), 'utf8')) as PlanList;
    if (Array.isArray(raw.plans) && raw.plans.length && typeof raw.fetched === 'number') list = raw;
  } catch {
    // none yet
  }
  return list;
}

/** The plan prices now: `plans` null when they are unavailable (never fetched, the page changed, or every refresh
 *  failed for days); `error` says why. */
export function planPrices(now = Date.now()): { plans: Plan[] | null; fetched: number | null; error: string | null } {
  const l = loadList();
  if (!l) return { plans: null, fetched: null, error: lastError ?? 'Not fetched yet.' };
  if (now - l.fetched > STALE_MS) return { plans: null, fetched: l.fetched, error: lastError ?? 'The prices are out of date.' };
  return { plans: l.plans, fetched: l.fetched, error: null };
}

/** Fetches the pricing page and keeps its plans; a page without plans is an error (the page changed). */
export async function refreshPlanPrices(fetcher: typeof fetch = fetch, now = Date.now()): Promise<boolean> {
  try {
    const r = await fetcher(PRICING_URL, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Taskdesk)' }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`The pricing page answered ${r.status}.`);
    const plans = parsePricingPage(await r.text());
    if (!plans.length) throw new Error('The pricing page no longer lists its plans the way Taskdesk reads them.');
    list = { plans, fetched: now };
    lastError = null;
    if (dataDir) writeJson(pricesFile(dataDir), list);
    return true;
  } catch (e) {
    lastError = (e as Error).message;
    return false;
  }
}

/** For tests: forget the list and the error. */
export function resetPlanPrices(dir: string | null = null) {
  dataDir = dir;
  list = undefined;
  lastError = null;
}

export function startPlanPrices(dir: string): void {
  resetPlanPrices(dir);
  if (process.env.TASKDESK_PRICES === 'off') return;
  const due = () => Date.now() - (loadList()?.fetched ?? 0) >= REFRESH_MS && void refreshPlanPrices();
  setTimeout(due, 6_000).unref();
  setInterval(due, 3_600_000).unref();
}

// ---- Plans Anthropic tells: the profile of a token that may read it ----

const PROFILE_URL = 'https://api.anthropic.com/api/oauth/profile';
const detectedCache = new Map<string, { plan: string | null; at: number; ok: boolean }>();

/** The plan of the account behind `token`, from its OAuth profile; null when the token may not read it. Cached a day
 *  per account (an hour after a network error). Never logs the token. */
export async function detectPlan(id: string, token: string | null, fetcher: typeof fetch = fetch, now = Date.now()): Promise<string | null> {
  const c = detectedCache.get(id);
  if (c && now - c.at < (c.ok ? 86_400_000 : 3_600_000)) return c.plan;
  if (!token) return null;
  try {
    const r = await fetcher(PROFILE_URL, { headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' }, signal: AbortSignal.timeout(5_000) });
    const plan = r.ok ? planFromProfile(await r.json()) : null;
    detectedCache.set(id, { plan, at: now, ok: r.ok || r.status === 401 || r.status === 403 });
    return plan;
  } catch {
    detectedCache.set(id, { plan: c?.plan ?? null, at: now, ok: false });
    return c?.plan ?? null;
  }
}

export const forgetDetected = () => detectedCache.clear();
