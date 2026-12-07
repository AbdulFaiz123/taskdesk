// The Taskdesk network (server mode): Taskdesk's own replacement for a Tailscale account. The server runs its own
// coordination server (Headscale) and a node of its own on it (a second tailscaled, userspace), set up by
// scripts/server/mesh.sh; the desktop and phone apps carry the client inside (mesh/, Go). docs/mesh.md is the spec.
//
// Here: who may join and how. Each person is one Headscale user named `<person id>@taskdesk.invalid` (`.invalid` can
// never be a real email domain, so no Tailscale login can look like it); `tailscale serve` on the mesh node forwards
// that name as Tailscale-User-Login, and personByLogin (people.ts) maps it to the person. Only Taskdesk makes these
// users (through Headscale's unix socket, which only root and the service may open), so the name is a fact, not a claim.
//
// A join code carries the control URL, the server's name on the mesh and a one-time key of the person's own user,
// valid for 30 minutes. Only the person may get one (never an agent: an agent could add a machine it controls as the
// person's device). The key never goes into a log or a task event.
import { execFile } from 'node:child_process';
import type { Ctx } from './ctx.ts';
import { isMultiplayer } from './people.ts';

export const MESH_DOMAIN = 'taskdesk.invalid';
/** The Headscale user of the single person of a server without people.json. */
export const SOLO_USER = 'owner';

/** The mesh is set up on this server: the control URL (https://<public host>) and the server's name on it. */
export function meshConfig(env = process.env): { control: string; target: string; mobileTarget: string } | null {
  const control = env.TASKDESK_MESH_CONTROL?.trim();
  const name = env.TASKDESK_MESH_NAME?.trim();
  if (!control || !name || !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(control) || !/^[a-z0-9.-]+$/i.test(name)) return null;
  return { control, target: `${name}:80`, mobileTarget: `${name}:${Number(env.TASKDESK_MOBILE_PORT ?? 5272)}` };
}

/** The login the mesh node names for a person's devices. */
export const meshLogin = (personId: string) => `${personId}@${MESH_DOMAIN}`;

/** The person id a mesh login stands for, or null (not a mesh login). */
export function personOfMeshLogin(login: string): string | null {
  const m = /^([a-z0-9][a-z0-9-]{0,62})@taskdesk\.invalid$/.exec(login.toLowerCase());
  return m ? m[1] : null;
}

/** Runs the Headscale CLI (JSON output). Tests swap it. */
export type Headscale = (args: string[]) => Promise<unknown>;
const HEADSCALE_BIN = () => process.env.TASKDESK_HEADSCALE_BIN || '/usr/local/bin/headscale';
const realHeadscale: Headscale = (args) =>
  new Promise((resolve, reject) => {
    execFile(HEADSCALE_BIN(), [...args, '-o', 'json', '--force'], { timeout: 15_000, env: { PATH: '/usr/bin:/bin' } }, (err, out, errOut) => {
      if (err) return reject(new Error(`headscale ${args[0]} ${args[1] ?? ''}: ${String(errOut || err.message).trim().split('\n')[0]}`));
      try {
        resolve(JSON.parse(String(out) || 'null'));
      } catch {
        reject(new Error(`headscale ${args[0]}: unexpected output`));
      }
    });
  });
let headscale: Headscale = realHeadscale;
export function setHeadscaleForTest(fn: Headscale | null) {
  headscale = fn ?? realHeadscale;
}

type HsUser = { id: number | string; name: string };
type HsNode = { id: number | string; name?: string; given_name?: string; givenName?: string; user?: { name?: string }; ip_addresses?: string[]; ipAddresses?: string[]; last_seen?: unknown; lastSeen?: unknown; online?: boolean; tags?: string[] };

/** An agent (or another task's agent through `api`) asks: never for joining or removing devices. Single-user: the
 *  person's own clicks act as 'system' (LOCAL_CTX), an agent as 'agent' or with `via`. */
const byAgent = (ctx: Ctx) => ctx.actor.kind === 'agent' || !!ctx.via;

/** The Headscale user of a context (the person, or the one owner of a server without people.json). */
function userFor(ctx: Ctx): string | null {
  if (isMultiplayer()) return ctx.person ? meshLogin(ctx.person) : null;
  return ctx.person === null ? meshLogin(SOLO_USER) : null;
}

async function userId(name: string, create: boolean): Promise<string | null> {
  const users = ((await headscale(['users', 'list'])) as HsUser[] | null) ?? [];
  const hit = users.find((u) => u.name === name);
  if (hit) return String(hit.id);
  if (!create) return null;
  const made = (await headscale(['users', 'create', name])) as HsUser;
  return String(made.id);
}

export type JoinResult = { ok: true; code: string; control: string; target: string; expires: string } | { ok: false; status: number; error: string };

/** A join code for one new device of the person. `kind`: which server address the device needs (the phone apps
 *  talk to the phone listener). */
export async function joinCode(ctx: Ctx, kind: 'desktop' | 'phone' = 'desktop', now = Date.now()): Promise<JoinResult> {
  const cfg = meshConfig();
  if (!cfg) return { ok: false, status: 409, error: 'The Taskdesk network is not set up on this server (scripts/server/mesh.sh).' };
  if (byAgent(ctx)) return { ok: false, status: 403, error: 'Only the person can add a device: Settings › Taskdesk network.' };
  const user = userFor(ctx);
  if (!user) return { ok: false, status: 403, error: 'Forbidden' };
  const id = await userId(user, true);
  const key = (await headscale(['preauthkeys', 'create', '--user', String(id), '--expiration', '30m'])) as { key?: string };
  if (!key?.key) return { ok: false, status: 502, error: 'Headscale made no key.' };
  const target = kind === 'phone' ? cfg.mobileTarget : cfg.target;
  const q = new URLSearchParams({ control: cfg.control, target, key: key.key });
  return { ok: true, code: `taskdesk://join?${q.toString()}`, control: cfg.control, target, expires: new Date(now + 30 * 60_000).toISOString() };
}

export type MeshDevice = { id: string; name: string; ip: string | null; online: boolean; lastSeen: string | null };

/** The person's own devices on the mesh. */
export async function meshDevices(ctx: Ctx): Promise<MeshDevice[]> {
  const user = userFor(ctx);
  if (!user || !meshConfig()) return [];
  const nodes = ((await headscale(['nodes', 'list'])) as HsNode[] | null) ?? [];
  return nodes
    .filter((n) => n.user?.name === user && !(n.tags ?? []).length)
    .map((n) => {
      const seen = (n.last_seen ?? n.lastSeen) as { seconds?: number | string } | string | undefined;
      const lastSeen = typeof seen === 'string' ? seen : seen?.seconds ? new Date(Number(seen.seconds) * 1000).toISOString() : null;
      return { id: String(n.id), name: n.given_name ?? n.givenName ?? n.name ?? '', ip: (n.ip_addresses ?? n.ipAddresses ?? [])[0] ?? null, online: n.online === true, lastSeen };
    });
}

/** Removes one of the person's own devices from the mesh (it can no longer reach the server). */
export async function removeDevice(ctx: Ctx, id: string): Promise<boolean> {
  if (byAgent(ctx) || !/^\d+$/.test(id)) return false;
  const mine = await meshDevices(ctx);
  if (!mine.some((d) => d.id === id)) return false;
  await headscale(['nodes', 'delete', '--identifier', id]);
  return true;
}
