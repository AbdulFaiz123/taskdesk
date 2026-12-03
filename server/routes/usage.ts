// GET /api/usage?days=7: where the Claude capacity went (usagelog.ts). Admins see everyone; others only their own tasks.
import type { Router } from './router.ts';
import { json, route } from './router.ts';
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

export function register(router: Router) {
  router.add((ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[1] !== 'usage' || parts.length !== 2 || method !== 'GET') return false;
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
    return json(res, 200, { ...summary, scope: all ? 'all' : 'mine' });
  });
}
