// GET /api/bots: the person's Bots (bots.ts, docs/bots.md) with their stats: spent this week, shipped, last and next
// wake-up, needs you, stuck. Multiplayer: everyone's Bots for an admin, else the person's own.
import type { Router } from './router.ts';
import { json, route } from './router.ts';
import { isAdmin } from '../authz.ts';
import { getEvents, listTasks } from '../store.ts';
import { loadRows } from '../usagelog.ts';
import { botsOn, familyOf, spentOf, statsOf, weekStart } from '../bots.ts';

export function register(router: Router) {
  router.add((ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[1] !== 'bots' || parts.length !== 2 || method !== 'GET') return false;
    // Behind the feature flag (botsOn): without it, no Bots.
    if (!botsOn(ctx.person)) return json(res, 200, []);
    const all = listTasks();
    const mine = all.filter((t) => t.bot && t.status !== 'archived' && (ctx.person === null || t.owner === ctx.person || (isAdmin(ctx) && url.searchParams.get('all') === '1')));
    const now = Date.now();
    const rows = mine.length ? loadRows(weekStart(now), now) : [];
    const bots = mine.map((t) => statsOf(t, getEvents(t.id), spentOf(familyOf(t.id, all), rows), now));
    bots.sort((a, b) => Number(b.needsYou) - Number(a.needsYou) || a.bot.name.localeCompare(b.bot.name));
    return json(res, 200, bots);
  });
}
