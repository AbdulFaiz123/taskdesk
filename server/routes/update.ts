// GET /api/server-update: how this server updates itself (serverupdate.ts). POST: update now, switch the channel or
// automatic updates (an admin, or their agent through the `api` tool). Server mode only.
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import { isAdmin } from '../authz.ts';
import { isServer } from '../mode.ts';
import { readRequest, requestUpdate, serverUpdate } from '../serverupdate.ts';

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[1] !== 'server-update' || parts.length !== 2) return false;
    if (!isServer()) return json(res, 404, { error: 'Only a server updates this way. On a Mac: Taskdesk › Update Now.' });
    if (method === 'GET') return json(res, 200, { ...serverUpdate(), admin: isAdmin(ctx) });
    if (method !== 'POST') return false;
    if (!isAdmin(ctx)) return json(res, 403, { error: 'Only an admin of this server can update it.' });
    const r = readRequest(await readBody(req));
    if (typeof r === 'string') return json(res, 400, { error: r });
    const s = serverUpdate();
    if (!s.installed) {
      return json(res, 409, {
        error: 'Automatic updates are not set up on this server yet. Run once as root: sudo /opt/taskdesk-deploy/scripts/update-server.sh (or the install-server.sh of your checkout); after that every update goes through Taskdesk.',
      });
    }
    requestUpdate(r);
    return json(res, 200, { ...serverUpdate(), admin: true });
  });
}
