// Server mode: Proton Pass is gone from the server browser (28.11.2026; website logins come from 1Password,
// sitelogins.ts). This removes what it left, once per profile:
//   - on disk, before Chrome starts: extensions.json, the unpacked package ($TASKDESK_DATA/browser/extensions), and in
//     every profile the extension's folders (Local Extension Settings/<id>, IndexedDB of chrome-extension://<id>, ...);
//     in a profile no Chrome holds also its entries in Preferences;
//   - in a running Chrome (a Chrome the browser host kept through the deploy still has it loaded): Extensions.uninstall
//     (Chrome drops its preferences and data itself), then the proton.me cookies and storage.
// A profile counts as done in $TASKDESK_DATA/browser/proton-removed.json once its running Chrome was cleaned.
import fs from 'node:fs';
import path from 'node:path';
import type { CdpMux } from './cdpmux.ts';
import { profileInUse, STORAGE_TYPES } from './sensitive.ts';
import { bareHost, type Cookie } from './sitefilter.ts';

export const PROTON_PASS_ID = 'ghmbeldphafepmbegfdlkpapadhbakde';
/** Proton's sites: their cookies and storage go too (the extension's sign-in and the account pages). */
const PROTON_SITES = ['proton.me', 'protonmail.com', 'proton.ch'];
const PROTON_ORIGINS = ['https://proton.me', 'https://account.proton.me', 'https://pass.proton.me', 'https://mail.proton.me'];

export const isProtonHost = (domain: string) => {
  const h = bareHost(domain);
  return PROTON_SITES.some((s) => h === s || h.endsWith(`.${s}`));
};

const doneFile = (browserDir: string) => path.join(browserDir, 'proton-removed.json');
const doneList = (browserDir: string): string[] => {
  try {
    const j = JSON.parse(fs.readFileSync(doneFile(browserDir), 'utf8'));
    return Array.isArray(j) ? j.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
export const protonDone = (browserDir: string, profile: string) => doneList(browserDir).includes(profile);
function markDone(browserDir: string, profile: string) {
  const list = [...new Set([...doneList(browserDir), profile])];
  fs.writeFileSync(doneFile(browserDir), JSON.stringify(list), { mode: 0o600 });
}

/** Removes every file or folder below dir (two levels deep) whose name holds the extension's ID. Returns how many. */
function removeIdEntries(dir: string, depth = 2): number {
  let n = 0;
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return 0;
  }
  for (const f of names) {
    const p = path.join(dir, f);
    if (f.includes(PROTON_PASS_ID)) {
      fs.rmSync(p, { recursive: true, force: true });
      n++;
    } else if (depth > 1) {
      try {
        if (fs.lstatSync(p).isDirectory()) n += removeIdEntries(p, depth - 1);
      } catch {}
    }
  }
  return n;
}

/** Drops the extension from a Preferences file (only for a profile no Chrome holds: a running one rewrites it). */
export function dropFromPrefs(file: string): boolean {
  let j: Record<string, any>;
  try {
    j = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
  const before = JSON.stringify(j);
  const ext = j.extensions;
  if (ext?.settings) delete ext.settings[PROTON_PASS_ID];
  if (Array.isArray(ext?.pinned_extensions)) ext.pinned_extensions = ext.pinned_extensions.filter((x: unknown) => x !== PROTON_PASS_ID);
  if (ext?.commands && typeof ext.commands === 'object') for (const k of Object.keys(ext.commands)) if (ext.commands[k]?.extension === PROTON_PASS_ID) delete ext.commands[k];
  const macs = j.protection?.macs?.extensions;
  if (macs?.settings) delete macs.settings[PROTON_PASS_ID];
  if (macs?.settings_encrypted_hash) delete macs.settings_encrypted_hash[PROTON_PASS_ID];
  if (JSON.stringify(j) === before) return false;
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(j), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return true;
}

/** Before the browsers start: the package, extensions.json and every profile's folders (and Preferences where no Chrome runs). */
export function cleanupProtonOnDisk(browserDir: string): void {
  for (const f of [path.join(browserDir, 'extensions'), path.join(browserDir, 'extensions.json')]) {
    if (!fs.existsSync(f)) continue;
    fs.rmSync(f, { recursive: true, force: true });
    console.log(`[browser] Proton Pass: removed ${path.basename(f)}`);
  }
  let profiles: string[] = [];
  try {
    profiles = fs.readdirSync(path.join(browserDir, 'profiles'));
  } catch {}
  for (const name of profiles) {
    const dir = path.join(browserDir, 'profiles', name);
    const n = removeIdEntries(path.join(dir, 'Default'));
    let prefs = 0;
    if (!profileInUse(dir)) for (const f of ['Preferences', 'Secure Preferences']) if (dropFromPrefs(path.join(dir, 'Default', f))) prefs++;
    if (n || prefs) console.log(`[browser ${name}] Proton Pass: removed ${n} folder(s)${prefs ? `, ${prefs} preferences file(s)` : ''} (on disk)`);
  }
}

/** In a running Chrome, once per profile: uninstall the extension, delete Proton's cookies and storage. */
export async function cleanupProtonLive(browserDir: string, profile: string, mux: CdpMux | null): Promise<void> {
  if (!mux || mux.dead || protonDone(browserDir, profile)) return;
  const { client, cdp } = await mux.caller();
  try {
    // Chrome drops its preferences and data itself; "not found" when this Chrome never had it loaded.
    await cdp.call('Extensions.uninstall', { id: PROTON_PASS_ID }).catch(() => {});
    const { cookies } = await cdp.call<{ cookies: Cookie[] }>('Storage.getCookies');
    const proton = cookies.filter((c) => isProtonHost(c.domain));
    // Network.deleteCookies and Storage.clearDataForOrigin work only in a page's session: a blank background tab.
    const { targetId } = await cdp.call<{ targetId: string }>('Target.createTarget', { url: 'about:blank', background: true });
    try {
      const { sessionId } = await cdp.call<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
      let n = 0;
      for (const c of proton) {
        try {
          await cdp.call('Network.deleteCookies', { name: c.name, domain: c.domain, path: c.path || '/', ...(c.partitionKey ? { partitionKey: c.partitionKey } : {}) }, sessionId);
          n++;
        } catch {}
      }
      const origins = new Set([...PROTON_ORIGINS, ...proton.map((c) => `https://${bareHost(c.domain)}`)]);
      for (const origin of origins) await cdp.call('Storage.clearDataForOrigin', { origin, storageTypes: STORAGE_TYPES }, sessionId).catch(() => {});
      console.log(`[browser ${profile}] Proton Pass: uninstalled, ${n} Proton cookie(s) deleted, storage of ${origins.size} origin(s) cleared`);
    } finally {
      await cdp.call('Target.closeTarget', { targetId }).catch(() => {});
    }
  } finally {
    client.close();
  }
  removeIdEntries(path.join(browserDir, 'profiles', profile, 'Default'));
  markDone(browserDir, profile);
}
