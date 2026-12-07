// The Taskdesk network (mesh.ts, docs/mesh.md): the person's devices on the server's own network.
//   GET    /api/mesh                 → { on, control, devices }
//   POST   /api/mesh/join {kind}     → { code, control, target, expires }: a one-time code for a new device (the person
//                                       only, never an agent)
//   DELETE /api/mesh/devices/:id     → the person's own device leaves the network
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import { joinCode, meshConfig, meshDevices, removeDevice } from '../mesh.ts';
import { isMultiplayer } from '../people.ts';
import { mobileToken, mobileTokenFor } from '../mobile.ts';

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[0] !== 'api' || parts[1] !== 'mesh') return false;
    const cfg = meshConfig();
    try {
      if (method === 'GET' && parts.length === 2) {
        return json(res, 200, { on: !!cfg, control: cfg?.control ?? null, devices: cfg ? await meshDevices(ctx) : [] });
      }
      if (method === 'POST' && parts[2] === 'join' && parts.length === 3) {
        const body = (await readBody(req)) as { kind?: unknown };
        const phone = body?.kind === 'phone';
        const r = await joinCode(ctx, phone ? 'phone' : 'desktop');
        res.setHeader('cache-control', 'no-store');
        if (!r.ok) return json(res, r.status, { error: r.error });
        // The phone app also needs the person's phone-listener token (as in /api/mobile/pair): one scan does both.
        const code = phone ? `${r.code}&token=${encodeURIComponent(isMultiplayer() && ctx.person ? mobileTokenFor(ctx.person) : mobileToken())}` : r.code;
        return json(res, 200, { code, control: r.control, target: r.target, expires: r.expires });
      }
      if (method === 'DELETE' && parts[2] === 'devices' && parts.length === 4) {
        return (await removeDevice(ctx, parts[3])) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'No such device of yours.' });
      }
    } catch (e) {
      return json(res, 502, { error: (e as Error).message });
    }
    return false;
  });
}
