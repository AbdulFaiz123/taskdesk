// GET /api/usage?days=7: where the Claude capacity went (usagelog.ts). Admins see everyone; others only their own tasks.
// "Actually paid" = the calls paid per use + the subscription fees of the Claude accounts in the days shown (fees.ts);
// POST /api/usage/fees {account, monthly} sets a fee (admins; the single person outside a shared server).
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import { feeRows, loadFees, parseFee, saveFee, type FeeRow } from '../fees.ts';
import { DATA_DIR } from '../store.ts';
import { accountName, loadRegistry } from '../serveraccounts.ts';
import type { Ctx } from '../ctx.ts';
import { isAdmin } from '../authz.ts';
import { getPerson, isMultiplayer, listPeople } from '../people.ts';
import { readKeyFor } from '../providers.ts';
import { userName } from '../settings.ts';
import { categoryFor, classifyMissing, loadRows, summarize, titleOf, unsortedTasks } from '../usagelog.ts';

const KEY = 'OPENROUTER_API_KEY';

/** The classifier's OpenRouter key: the asker's own, else anyone's on this server (categories are shared). */
function classifierKey(person: string | null): string | null {
  if (!isMultiplayer()) return readKeyFor(KEY);
  const order = [person, ...listPeople().sort((a, b) => Number(b.admin) - Number(a.admin)).map((p) => p.id)].filter((x): x is string => !!x);
  for (const p of order) {
    const k = readKeyFor(KEY, p);
    if (k) return k;
  }
  return null;
}

/** The Claude accounts whose fees count for this person: on a shared server the registry's (admins: all, others: their
 *  own), elsewhere the one Claude login. */
function feeAccounts(ctx: Ctx, all: boolean): { id: string; label: string; name: string; owner?: string }[] {
  if (!isMultiplayer()) return [{ id: 'claude', label: 'CLAUDE', name: 'Claude subscription' }];
  return loadRegistry()
    .accounts.filter((a) => all || (!!ctx.person && a.owner === ctx.person))
    .map((a) => ({ id: a.id, label: a.label, name: accountName(a), owner: a.owner }));
}

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[1] !== 'usage') return false;
    if (parts[2] === 'fees' && parts.length === 3 && method === 'POST') {
      if (isMultiplayer() && !isAdmin(ctx)) return json(res, 403, { error: 'Only an admin can set what the accounts cost.' });
      const body = await readBody(req);
      const id = String(body.account ?? '');
      if (!feeAccounts(ctx, true).some((a) => a.id === id)) return json(res, 400, { error: `No account "${id}".` });
      try {
        saveFee(DATA_DIR, id, parseFee(body.monthly));
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
      return json(res, 200, { ok: true });
    }
    if (parts.length !== 2 || method !== 'GET') return false;
    const days = Math.min(60, Math.max(1, Number(url.searchParams.get('days')) || 7));
    const to = Date.now();
    const from = to - days * 86_400_000;
    const all = isAdmin(ctx);
    const rows = loadRows(from, to).filter((r) => all || (!!ctx.person && r.p === ctx.person));
    void classifyMissing(unsortedTasks(rows), classifierKey(ctx.person));
    const summary = summarize(rows, {
      from,
      to,
      names: (id) => getPerson(id)?.name ?? (id === 'unknown' ? (isMultiplayer() ? 'Unknown' : userName()) : id),
      title: titleOf,
      category: categoryFor,
    });
    const fees: FeeRow[] = feeRows(feeAccounts(ctx, all), loadFees(DATA_DIR), days);
    const subs = fees.reduce((x, f) => x + f.inPeriod, 0);
    const perDay = subs / days;
    return json(res, 200, {
      ...summary,
      total: { ...summary.total, perUse: summary.total.paid, subscriptions: subs, paid: summary.total.paid + subs },
      daily: summary.daily.map((d) => ({ ...d, paid: d.paid + perDay })),
      fees,
      feesEditable: !isMultiplayer() || all,
      scope: all ? 'all' : 'mine',
    });
  });
}
