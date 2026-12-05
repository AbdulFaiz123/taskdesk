// POST /api/client-error: an error of the web app's window (web/errors.ts), kept by clienterrors.ts.
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import { recordClientError } from '../clienterrors.ts';

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[1] !== 'client-error' || parts.length !== 2 || method !== 'POST') return false;
    // Only the app's own windows report; an agent has nothing to report here.
    if (ctx.actor.kind === 'agent') return json(res, 403, { error: 'Only the app reports its errors.' });
    const body = await readBody(req, 16 * 1024);
    return json(res, 200, { kept: recordClientError(ctx.person, body) });
  });
}
