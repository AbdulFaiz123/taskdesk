// Subscription fees for Settings › Usage: what each Claude account costs a month, so "actually paid" counts the
// subscriptions too, spread evenly over the days shown (a month = 365/12 days). The fees live in
// `<data>/usage/fees.json` ({ "<account id>": <USD a month> }); TASKDESK_ACCOUNT_<LABEL>_PRICE seeds an account that
// has no entry yet. On a shared server the accounts are the registry's (serveraccounts.ts); elsewhere one Claude
// login, id "claude". Admins (or the single person) set them on the Usage page (POST /api/usage/fees). Pure parts
// tested in fees.test.ts.
import fs from 'node:fs';
import path from 'node:path';

export type Fees = Record<string, number>;
/** One account on the Usage page: its fee a month and what of it falls into the days shown. */
export type FeeRow = { id: string; label: string; monthly: number | null; inPeriod: number; owner?: string };

export const DAYS_A_MONTH = 365 / 12;

/** The part of a monthly fee that falls into `days` days. */
export const feeFor = (monthly: number, days: number) => (monthly * days) / DAYS_A_MONTH;

/** A fee as given (a number or text like "$200"): USD a month, null to clear it. Throws on nonsense. */
export function parseFee(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,\s]|USD/gi, ''));
  if (!Number.isFinite(n) || n < 0 || n > 100_000) throw new Error('The fee is a number of dollars a month (0 to 100000).');
  return Math.round(n * 100) / 100;
}

/** The fee of an account: saved, else the environment's TASKDESK_ACCOUNT_<LABEL>_PRICE, else none. */
export function feeOf(fees: Fees, id: string, label: string, env: NodeJS.ProcessEnv = process.env): number | null {
  if (typeof fees[id] === 'number') return fees[id];
  const raw = env[`TASKDESK_ACCOUNT_${label.toUpperCase()}_PRICE`];
  try {
    return raw ? parseFee(raw) : null;
  } catch {
    return null;
  }
}

/** The rows of the Usage page for `accounts` over `days` days. */
export function feeRows(accounts: { id: string; label: string; name: string; owner?: string }[], fees: Fees, days: number, env: NodeJS.ProcessEnv = process.env): FeeRow[] {
  return accounts.map((a) => {
    const monthly = feeOf(fees, a.id, a.label, env);
    return { id: a.id, label: a.name, monthly, inPeriod: monthly ? feeFor(monthly, days) : 0, ...(a.owner ? { owner: a.owner } : {}) };
  });
}

const file = (dataDir: string) => path.join(dataDir, 'usage', 'fees.json');

export function loadFees(dataDir: string): Fees {
  try {
    const raw = JSON.parse(fs.readFileSync(file(dataDir), 'utf8')) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v >= 0)) as Fees;
  } catch {
    return {};
  }
}

/** Sets (or with null clears) one account's fee. */
export function saveFee(dataDir: string, id: string, monthly: number | null): Fees {
  const fees = loadFees(dataDir);
  if (monthly === null) delete fees[id];
  else fees[id] = monthly;
  fs.mkdirSync(path.dirname(file(dataDir)), { recursive: true });
  fs.writeFileSync(`${file(dataDir)}.tmp`, JSON.stringify(fees, null, 2));
  fs.renameSync(`${file(dataDir)}.tmp`, file(dataDir));
  return fees;
}
