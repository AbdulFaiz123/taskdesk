// The API router and what the route modules share: the Host and Origin checks, JSON in and out, the demo data.
import crypto from 'node:crypto';
import type http from 'node:http';
import type net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import type { Ctx } from '../ctx.ts';
import { isServer, publicHosts } from '../mode.ts';

/** One route module's handler: true when it answered the request, false to let the next module try. */
export type Route = (ctx: Ctx, req: http.IncomingMessage, res: http.ServerResponse, url: URL) => Promise<boolean> | boolean;

export class Router {
  private routes: Route[] = [];

  add(route: Route) {
    this.routes.push(route);
  }

  async handle(ctx: Ctx, req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    for (const route of this.routes) if (await route(ctx, req, res, url)) return;
    json(res, 404, { error: 'Not found' });
  }
}

/** Host names the API, the media files and the web UI answer to. */
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', 'taskdesk.localhost'];
const PUBLIC_HOSTS = publicHosts();

/** Connections that came in on the unix socket (TASKDESK_SOCKET), not on the TCP port. */
const socketConns = new WeakSet<net.Socket>();
export const markSocketConn = (conn: net.Socket) => void socketConns.add(conn);
export const viaSocket = (req: http.IncomingMessage) => socketConns.has(req.socket);

/** The host name a request was sent to, without the port. On the unix socket the proxy in front (tailscale serve)
 * sends Host: localhost and the real name in X-Forwarded-Host, so that one counts there (missing = no host). */
export function requestHost(req: http.IncomingMessage): string {
  const raw = viaSocket(req) ? req.headers['x-forwarded-host'] : req.headers.host;
  if (typeof raw !== 'string' || raw.includes(',')) return '';
  return raw.replace(/:\d+$/, '');
}

export const allowedHost = (req: http.IncomingMessage) => {
  const host = requestHost(req);
  return LOCAL_HOSTS.includes(host) || PUBLIC_HOSTS.includes(host.toLowerCase());
};
/** The server's name on its Taskdesk network (docs/mesh.md), when it has one. */
const MESH_NAME = meshName();
export function meshName(env = process.env): string | null {
  const name = env.TASKDESK_MESH_NAME?.trim().toLowerCase();
  return isServer() && env.TASKDESK_MESH_CONTROL?.trim() && name && /^[a-z0-9.-]+$/.test(name) ? name : null;
}
/**
 * Pages served from this service: localhost, (server mode) the public names over https, and the server's name on its
 * Taskdesk network over plain http (no port): the desktop app's helper (mesh/meshclient) turns its own page's Origin
 * into that one, and the network itself is encrypted end to end. Without it the page's WebSocket is refused and the app
 * stays "offline · view only".
 */
export function originAllowed(origin: string, hosts: string[], mesh: string | null): boolean {
  if (/^http:\/\/(127\.0\.0\.1|localhost|[a-z0-9.-]+\.localhost)(:\d+)?$/.test(origin)) return true;
  const o = origin.toLowerCase();
  if (mesh && (o === `http://${mesh}` || o === `http://${mesh}:80`)) return true;
  const m = /^https:\/\/([a-z0-9.-]+)(:\d+)?$/.exec(o);
  return !!m && hosts.includes(m[1]);
}
export const allowedOrigin = (origin: string) => originAllowed(origin, PUBLIC_HOSTS, MESH_NAME);

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DIST = path.join(ROOT, 'dist');

/** Always true, so a route can `return json(...)` to say it answered. */
export function json(res: http.ServerResponse, status: number, body: unknown): true {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
  return true;
}

const gzip = promisify(zlib.gzip);

/** Like `json`, but gzips a large body when the client accepts it. A long chat is several MB of JSON; over Tailscale
 *  from a server that is the wait before a task opens (about 10x smaller with gzip). */
export async function jsonGz(req: http.IncomingMessage, res: http.ServerResponse, status: number, body: unknown): Promise<true> {
  const text = JSON.stringify(body);
  if (text.length < 16 * 1024 || !/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(text);
    return true;
  }
  const out = await gzip(text, { level: 6 });
  res.writeHead(status, { 'content-type': 'application/json', 'content-encoding': 'gzip', vary: 'accept-encoding' });
  res.end(out);
  return true;
}

/**
 * A list the apps load again and again (the task list, its archive pages): gzipped like `jsonGz` (small bodies too)
 * and with an ETag of its text, so an unchanged list answers `304 Not Modified` without a body. `no-cache` keeps a
 * browser asking every time (it revalidates with If-None-Match by itself); `private`: never a shared cache.
 */
export async function jsonCached(req: http.IncomingMessage, res: http.ServerResponse, body: unknown): Promise<true> {
  const text = JSON.stringify(body);
  const etag = `W/"${crypto.createHash('sha1').update(text).digest('base64url')}"`;
  const head = { 'content-type': 'application/json', etag, 'cache-control': 'private, no-cache', vary: 'accept-encoding' };
  const seen = String(req.headers['if-none-match'] ?? '');
  if (seen && seen.split(/\s*,\s*/).some((t) => t === etag || t === etag.slice(2))) {
    res.writeHead(304, head);
    res.end();
    return true;
  }
  if (text.length < 1024 || !/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    res.writeHead(200, head);
    res.end(text);
    return true;
  }
  const out = await gzip(text, { level: 6 });
  res.writeHead(200, { ...head, 'content-encoding': 'gzip' });
  res.end(out);
  return true;
}

const BODY_LIMIT = 1024 * 1024;

export async function readBody(req: http.IncomingMessage, limit = BODY_LIMIT): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) {
      req.destroy();
      throw new Error('The request is too large.');
    }
  }
  return raw ? JSON.parse(raw) : {};
}

export function expandHome(p: string, home = os.homedir()) {
  return p.startsWith('~') ? path.join(home, p.slice(1)) : p;
}

/** The URL of a request, or null when the request line is not a valid URL (`GET //a:b` makes `new URL` throw, which
 *  in a request or upgrade handler would end the whole service). */
export function requestUrl(req: http.IncomingMessage): URL | null {
  try {
    return new URL(req.url ?? '/', 'http://localhost');
  } catch {
    return null;
  }
}

/** The path parts (['api', ...]) and the method of a request. */
export function route(req: http.IncomingMessage, url: URL) {
  return { parts: url.pathname.split('/').filter(Boolean), method: req.method ?? 'GET' };
}

// TASKDESK_DEMO=1: made-up account, Chrome and connectors, for screenshots and videos of a test instance.
export const DEMO = process.env.TASKDESK_DEMO === '1';
export const DEMO_LOGIN = { email: 'alex@example.com', org: 'Example Inc.', plan: 'Max' };
export const DEMO_CONNECTIONS = ['github', 'linear', 'notion', 'sentry', 'slack'];
export const DEMO_SERVERS = [...DEMO_CONNECTIONS.map((name) => ({ name, local: false })), { name: 'mail-work', local: true }, { name: 'mail-home', local: true }, { name: 'crm', local: true }].sort((a, b) =>
  a.name.localeCompare(b.name),
);
