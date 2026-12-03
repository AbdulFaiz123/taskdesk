// The server browser (server mode) and the Taskdesk Chrome profile on the Mac.
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import { caps, isServer } from '../mode.ts';
import { browserRoutes, browserStatus, hasProfile, importInto, issueTicket, ownedProfile, sensitiveStatus, setBrowserRoute, setSensitive } from '../browser.ts';
import { listSites, macBrowserStatus, openChrome, preview as previewLogin, saveConf as saveMacBrowser, sendToServer, startShare, stopShare } from '../macbrowser.ts';

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    // Server browser (server mode): status, a live view ticket, "Send login to server" from the Mac. Multiplayer: each
    // person only their own profile ("default" means it); another person's live view and imports are refused.
    if (parts[1] === 'browser' && isServer()) {
      if (method === 'GET' && parts.length === 2) return json(res, 200, await browserStatus(ctx));
      // Which exit a site goes through (browsernet.ts), and moving a site to one: e.g. "careful" (careful.ts).
      if (method === 'GET' && parts[2] === 'routes' && parts.length === 3) return json(res, 200, browserRoutes(ctx));
      if (method === 'POST' && parts[2] === 'routes' && parts.length === 3) {
        const body = await readBody(req);
        const exit = typeof body.exit === 'string' && body.exit && body.exit !== 'default' ? body.exit.toLowerCase() : null;
        try {
          return json(res, 200, await setBrowserRoute(ctx, String(body.site ?? ''), exit));
        } catch (e) {
          return json(res, 400, { error: (e as Error).message });
        }
      }
      // Sensitive sites (sensitive.ts): the list (always on for everyone); their sign-ins are wiped after use.
      if (method === 'GET' && parts[2] === 'sensitive' && parts.length === 3) return json(res, 200, sensitiveStatus(ctx));
      if (method === 'POST' && parts[2] === 'sensitive' && parts.length === 3) {
        const body = await readBody(req);
        try {
          return json(res, 200, setSensitive(ctx, { sites: body.sites }));
        } catch (e) {
          return json(res, 400, { error: (e as Error).message });
        }
      }
      if (method === 'POST' && parts[2] === 'ticket') {
        const body = await readBody(req);
        const profile = ownedProfile(ctx, String(body.profile || 'default'));
        if (!profile) return json(res, 403, { error: 'Only its owner can open this browser.' });
        if (!hasProfile(profile)) return json(res, 404, { error: 'The server browser is off or this profile does not exist.' });
        const ticket = issueTicket(profile, typeof body.url === 'string' ? body.url : undefined, ctx.person);
        return json(res, 200, { ticket, path: `/browser/${encodeURIComponent(profile)}?ticket=${ticket}` });
      }
      if (method === 'POST' && parts[3] === 'import' && parts.length === 4) {
        const profile = ownedProfile(ctx, decodeURIComponent(parts[2]));
        if (!profile) return json(res, 403, { error: 'Only its owner can send logins into this browser.' });
        try {
          return json(res, 200, await importInto(profile, await readBody(req, 16 * 1024 * 1024)));
        } catch (e) {
          return json(res, 400, { error: (e as Error).message });
        }
      }
    }
    // The Taskdesk Chrome profile (Mac mode): send one site's login to the server, share it over a tunnel.
    if (parts[1] === 'macbrowser' && caps.chromeLocal) {
      try {
        if (method === 'GET' && parts.length === 2) return json(res, 200, await macBrowserStatus());
        if (method === 'POST' && parts[2] === 'settings') {
          const body = await readBody(req);
          saveMacBrowser({
            ...(typeof body.server === 'string' ? { server: body.server } : {}),
            ...(typeof body.ssh === 'string' ? { ssh: body.ssh } : {}),
            ...(typeof body.passkeyProfile === 'string' ? { passkeyProfile: body.passkeyProfile } : {}),
            ...(Array.isArray(body.passkeySites) ? { passkeySites: body.passkeySites.map(String) } : {}),
            ...(typeof body.passkeyRelayPort === 'number' ? { passkeyRelayPort: body.passkeyRelayPort } : {}),
          });
          return json(res, 200, await macBrowserStatus());
        }
        if (method === 'POST' && parts[2] === 'open') {
          const body = await readBody(req);
          await openChrome(typeof body.url === 'string' && /^https?:\/\//.test(body.url) ? body.url : undefined);
          return json(res, 200, await macBrowserStatus());
        }
        if (method === 'GET' && parts[2] === 'sites') return json(res, 200, await listSites());
        if (method === 'GET' && parts[2] === 'preview') return json(res, 200, await previewLogin(url.searchParams.get('site') ?? ''));
        if (method === 'POST' && parts[2] === 'send') {
          const body = await readBody(req);
          return json(res, 200, await sendToServer(String(body.site ?? ''), typeof body.profile === 'string' && body.profile ? body.profile : 'default'));
        }
        if (method === 'POST' && parts[2] === 'share') {
          const body = await readBody(req);
          if (body.on) await startShare();
          else stopShare();
          return json(res, 200, await macBrowserStatus());
        }
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
    }
    return false;
  });
}
