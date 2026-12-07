// Pairing the phone app (iPhone and Android) from the web UI (no Mac, no SSH): the person's own pairing link for a QR code.
//   GET /api/mobile/pair   → { url, host, port }: taskdesk://pair?host=<Tailscale IPv4>&port=<mobile port>&token=…
// Only on the web UI's listeners with their identity checks (identity.ts); the iPhone listener (mobile.ts) does not
// allow it. Multiplayer: only a person, only their own token. Never logged, never cached.
import type { Router } from './router.ts';
import { route } from './router.ts';
import { pairLink } from '../mobile.ts';

export function register(router: Router) {
  router.add((ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[0] !== 'api' || parts[1] !== 'mobile' || parts[2] !== 'pair' || parts.length !== 3 || method !== 'GET') return false;
    const r = pairLink(ctx);
    res.writeHead(r.ok ? 200 : r.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(r.ok ? { url: r.url, host: r.host, port: r.port } : { error: r.error }));
    return true;
  });
}
