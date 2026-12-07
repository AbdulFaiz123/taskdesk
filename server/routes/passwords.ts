// Taskdesk's own password manager (server/pwstore.ts, docs/passwords.md): Settings › Passwords.
//   GET  /api/passwords                     { available, vaults, formats, phone, connected }
//   GET  /api/passwords/<slug>/items        the items of a vault, no secrets (a free vault's usernames)
//   POST /api/passwords/vault               { name, level }: a new vault
//   POST /api/passwords/level               { slug, level }: more protection (less: only the phone app)
//   POST /api/passwords/delete-vault        { slug }
//   POST /api/passwords/item                { slug, id?, kind, title, urls, folder, username, password, otp, notes, card }
//   POST /api/passwords/delete-item         { slug, id, archive? }   POST /api/passwords/restore-item { slug, id }
//   POST /api/passwords/move                { slug, id, to }
//   POST /api/passwords/reveal              { slug, id }: the secrets of a free vault's item
//   POST /api/passwords/preview             { fileName, data (base64), format? }: what an import would read
//   POST /api/passwords/import              { slug, fileName, data (base64), format? }
//   POST /api/passwords/copy                { from, to, sync }: copy a connected vault in (and keep it in sync)
//   POST /api/passwords/stop-sync           { slug }
//   POST /api/passwords/generate            { length?, symbols? }: a strong password
// Who: the person for everything; their own agents may only add items, import and generate (nothing an agent can
// call reads a secret or loses one: an agent's change goes through login_change, which keeps the history). Revealing a
// password is the person's own click in the app only (never an agent, never a request from this server itself).
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import type { Ctx } from '../ctx.ts';
import { isMultiplayer } from '../people.ts';
import { isServer } from '../mode.ts';
import { fromThisMachine } from '../identity.ts';
import { broadcast } from '../store.ts';
import { phoneKeyOf, vaultsOf } from '../sitelogins.ts';
import { FORMATS, type ImportFormat, parseImport } from '../pwimport.ts';
import { copyConnected, createVault, deleteItem, deleteVault, generatePassword, importItems, itemsOf, moveItem, overviewOf, putItem, restoreItem, revealItem, setLevel, stopSync, syncDue } from '../pwstore.ts';

const AGENT_OK = new Set(['item', 'import', 'preview', 'generate']);

function personOf(ctx: Ctx): string | null {
  if (!isMultiplayer()) return '';
  if (!ctx.person) return null;
  if (ctx.actor.kind === 'person' && ctx.actor.person === ctx.person) return ctx.person;
  return ctx.actor.kind === 'agent' && ctx.actor.person === ctx.person ? ctx.person : null;
}
const byAgent = (ctx: Ctx) => ctx.actor.kind === 'agent' || !!ctx.via;
const changed = (p: string) => broadcast({ type: 'site-logins', ...(p ? { person: p } : {}) });
const fileOf = (body: Record<string, unknown>) => {
  if (typeof body.data !== 'string' || !body.data) throw new Error('No file.');
  const data = Buffer.from(body.data, 'base64');
  if (data.length > 30 * 1024 * 1024) throw new Error('The file is larger than 30 MB.');
  const format = typeof body.format === 'string' && FORMATS.some((f) => f.id === body.format) ? (body.format as ImportFormat) : undefined;
  return parseImport(String(body.fileName ?? 'export').slice(0, 200), data, format);
};

let timer: NodeJS.Timeout | null = null;

export function register(router: Router) {
  // Connected vaults kept in sync: checked every 30 minutes, each copied again when its 6 hours are up.
  if (!timer && isServer() && process.env.TASKDESK_PASSWORD_SYNC !== 'off') {
    timer = setInterval(() => void syncDue().catch((e) => console.log(`[passwords] sync: ${(e as Error).message}`)), 30 * 60_000);
    timer.unref?.();
  }
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[0] !== 'api' || parts[1] !== 'passwords' || parts.length > 4) return false;
    if (!isServer()) return json(res, 200, { available: false });
    const p = personOf(ctx);
    if (p === null) return json(res, 403, { error: 'Forbidden' });
    try {
      if (method === 'GET' && parts.length === 2) {
        return json(res, 200, {
          available: true,
          vaults: overviewOf(p),
          formats: FORMATS,
          phone: !!phoneKeyOf(p),
          connected: vaultsOf(p)
            .filter((v) => v.manager !== 'taskdesk')
            .map((v) => ({ slug: v.slug, name: v.name, manager: v.manager ?? 'onepassword', tier: v.tier, items: v.index?.length ?? null })),
        });
      }
      if (method === 'GET' && parts.length === 4 && parts[3] === 'items') return json(res, 200, { items: itemsOf(p, parts[2]) });
      if (method !== 'POST' || parts.length !== 3) return json(res, 404, { error: 'Not found' });
      const what = parts[2];
      if (byAgent(ctx) && !AGENT_OK.has(what)) return json(res, 403, { error: 'Only the person does that, in Settings › Passwords. Agents save and change logins with login_change.' });
      const body = await readBody(req, 45 * 1024 * 1024);
      // An agent adds; changing an item is login_change (which keeps the old values).
      if (what === 'item' && byAgent(ctx) && body.id !== undefined) return json(res, 403, { error: 'Change an item with login_change: it keeps the old values in the history.' });
      if (what === 'reveal' && isMultiplayer() && fromThisMachine(req)) return json(res, 403, { error: 'Passwords are shown in the app only.' });
      switch (what) {
        case 'vault': {
          const v = createVault(p, { name: body.name, level: body.level });
          changed(p);
          return json(res, 200, { vault: { slug: v.slug, name: v.name, level: v.level } });
        }
        case 'level': {
          const v = setLevel(p, body.slug, body.level);
          changed(p);
          return json(res, 200, { vault: { slug: v.slug, name: v.name, level: v.level } });
        }
        case 'delete-vault':
          deleteVault(p, body.slug);
          changed(p);
          return json(res, 200, { ok: true });
        case 'item': {
          const it = putItem(p, body.slug, body);
          changed(p);
          return json(res, 200, { item: { id: it.id, title: it.title } });
        }
        case 'delete-item':
          return json(res, 200, { ok: deleteItem(p, body.slug, body.id, body.archive !== false) });
        case 'restore-item':
          return json(res, 200, { ok: restoreItem(p, body.slug, body.id) });
        case 'move': {
          const it = moveItem(p, body.slug, body.id, body.to);
          return json(res, 200, { item: { id: it.id, title: it.title } });
        }
        case 'reveal':
          return json(res, 200, { secrets: revealItem(p, body.slug, body.id) });
        case 'preview': {
          const r = fileOf(body);
          const n = (k: string) => r.items.filter((i) => i.kind === k).length;
          return json(res, 200, { format: r.format, label: FORMATS.find((f) => f.id === r.format)?.label ?? r.format, logins: n('login'), cards: n('card'), notes: n('note'), skipped: r.skipped, warnings: r.warnings, folders: [...new Set(r.items.map((i) => i.folder).filter(Boolean))].slice(0, 50) });
        }
        case 'import': {
          const r = fileOf(body);
          const done = importItems(p, body.slug, r.items, r.format, byAgent(ctx)); // an agent's import only adds
          console.log(`[passwords] ${p || 'single'}: imported ${done.added} new, ${done.updated} updated from ${r.format} into ${String(body.slug)}`);
          changed(p);
          return json(res, 200, { ...done, skipped: r.skipped, format: r.format });
        }
        case 'copy': {
          const r = await copyConnected(p, body.from, body.to, body.sync === true);
          changed(p);
          return json(res, 200, r);
        }
        case 'stop-sync':
          stopSync(p, body.slug);
          return json(res, 200, { ok: true });
        case 'generate':
          return json(res, 200, { password: generatePassword(typeof body.length === 'number' ? body.length : 24, body.symbols !== false) });
      }
      return json(res, 404, { error: 'Not found' });
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
  });
}

export const _personOf = personOf;
