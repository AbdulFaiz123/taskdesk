// GET /api/server-update: how this server updates itself (serverupdate.ts) and how far it is behind the newest
// Taskdesk (serverversion.ts, `version`). POST: update now (everyone of the server), switch the channel or automatic updates (an
// admin, or their agent through the `api` tool). Server mode only.
// GET /api/version: the code this service runs and how far it is behind (both modes; the desktop app asks it to tell
// an old server apart: a server without this route predates it).
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import { isAdmin } from '../authz.ts';
import { publicPeople } from '../people.ts';
import { isServer } from '../mode.ts';
import { readRequest, requestUpdate, serverUpdate } from '../serverupdate.ts';
import { versionInfo } from '../serverversion.ts';

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[1] === 'version' && parts.length === 2 && method === 'GET') {
      return json(res, 200, { mode: isServer() ? 'server' : 'mac', ...versionInfo(isServer() ? serverUpdate().channel : 'trunk') });
    }
    if (parts[1] !== 'server-update' || parts.length !== 2) return false;
    if (!isServer()) return json(res, 404, { error: 'Only a server updates this way. On a Mac: Taskdesk › Update Now.' });
    if (method === 'GET') {
      const s = serverUpdate();
      const admin = isAdmin(ctx);
      // Who can change channel and automatic updates (named to the others).
      const admins = admin ? undefined : publicPeople().filter((p) => p.admin).map((p) => p.name);
      return json(res, 200, { ...s, admin, ...(admins ? { admins } : {}), version: versionInfo(s.channel) });
    }
    if (method !== 'POST') return false;
    const r = readRequest(await readBody(req));
    if (typeof r === 'string') return json(res, 400, { error: r });
    // Everyone of the server may update it now (only merged code goes live, working tasks resume); the channel and
    // automatic updates stay an admin's choice.
    const admin = isAdmin(ctx);
    if (!admin && (r.channel !== undefined || r.auto !== undefined)) return json(res, 403, { error: 'Only an admin of this server can change the channel or automatic updates.' });
    const s = serverUpdate();
    if (!s.installed) {
      return json(res, 409, {
        error: 'Automatic updates are not set up on this server yet. Run once as root: sudo /opt/taskdesk-deploy/scripts/update-server.sh (or the install-server.sh of your checkout); after that every update goes through Taskdesk.',
      });
    }
    requestUpdate(r);
    return json(res, 200, { ...serverUpdate(), admin });
  });
}
