// scripts/ios-profile.py: which provisioning profile mobile-install.sh signs with when Xcode has no Apple ID. The
// profiles here are made-up decoded plists (what `security cms -D` gives), so this runs on Linux too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.join(import.meta.dirname, '..', 'scripts', 'ios-profile.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-iosprofile-'));
const NOW = '2026-11-20T12:00:00Z';
let n = 0;

type Prof = { appId: string; team?: string; expires?: string; devices?: string[]; name?: string; groups?: string[] };
function profile(p: Prof): string {
  const file = path.join(dir, `p${n++}.plist`);
  const team = p.team ?? 'TEAMIDXXXX';
  const devices = (p.devices ?? []).map((d) => `<string>${d}</string>`).join('');
  const groups = (p.groups ?? [`${team}.*`]).map((g) => `<string>${g}</string>`).join('');
  fs.writeFileSync(
    file,
    `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Name</key><string>${p.name ?? `Profile ${n}`}</string>
<key>UUID</key><string>uuid-${n}</string>
<key>TeamIdentifier</key><array><string>${team}</string></array>
<key>ExpirationDate</key><date>${p.expires ?? '2026-11-26T16:21:12Z'}</date>
<key>ProvisionedDevices</key><array>${devices}</array>
<key>DeveloperCertificates</key><array><data>Y2VydA==</data></array>
<key>Entitlements</key><dict>
  <key>application-identifier</key><string>${p.appId}</string>
  <key>com.apple.developer.team-identifier</key><string>${team}</string>
  <key>get-task-allow</key><true/>
  <key>keychain-access-groups</key><array>${groups}</array>
</dict></dict></plist>`,
  );
  return file;
}

/** Runs the picker; returns its assignments as an object, or the error text. */
function pick(files: string[], opts: { bundle?: string; devices?: string[]; entitlements?: string } = {}) {
  const args = [SCRIPT, '--team', 'TEAMIDXXXX', '--bundle', opts.bundle ?? 'dev.taskdesk.mobile', '--devices', (opts.devices ?? []).join(','), '--now', NOW];
  if (opts.entitlements) args.push('--entitlements', opts.entitlements);
  const r = spawnSync('python3', [...args, ...files], { encoding: 'utf8' });
  if (r.status !== 0) return { error: r.stderr.trim() };
  const out: Record<string, string> = {};
  for (const line of r.stdout.trim().split('\n')) {
    const i = line.indexOf('=');
    out[line.slice(0, i)] = line.slice(i + 1).replace(/^'(.*)'$/, '$1');
  }
  return out;
}

test('the exact bundle id wins; expired profiles and other teams never count', () => {
  const files = [
    profile({ appId: 'TEAMIDXXXX.dev.taskdesk.mobile', expires: '2026-11-01T00:00:00Z' }),
    profile({ appId: 'OTHERTEAM1.dev.taskdesk.mobile', team: 'OTHERTEAM1' }),
    profile({ appId: 'TEAMIDXXXX.*' }),
    profile({ appId: 'TEAMIDXXXX.dev.taskdesk.mobile', devices: ['IPHONE-1'] }),
  ];
  const r = pick(files, { devices: ['IPHONE-1', 'IPHONE-2'] });
  assert.equal(r.P_FILE, '3');
  assert.equal(r.P_BUNDLE, 'dev.taskdesk.mobile');
  assert.equal(r.P_DEVICES, 'IPHONE-1', 'only the devices the profile has');
  assert.equal(r.P_EXPIRES, '2026-11-26');
  assert.match(r.P_CERTS ?? '', /^[0-9A-F]{40}$/);
});

test('a free team’s own bundle id is found when the default one has no profile (today’s case)', () => {
  const files = [profile({ appId: 'TEAMIDXXXX.dev.taskdesk.mobile.b7jj', devices: ['IPHONE-1'] })];
  const ent = path.join(dir, 'ent.plist');
  const r = pick(files, { devices: ['IPHONE-1'], entitlements: ent });
  assert.equal(r.P_BUNDLE, 'dev.taskdesk.mobile.b7jj');
  const xml = fs.readFileSync(ent, 'utf8');
  assert.match(xml, /TEAMIDXXXX\.dev\.taskdesk\.mobile\.b7jj/);
  assert.doesNotMatch(xml, /TEAMIDXXXX\.\*/, 'the wildcard keychain group becomes the app’s own');
});

test('a wildcard profile signs the requested id; a set bundle id is never swapped', () => {
  const wild = [profile({ appId: 'TEAMIDXXXX.*', devices: ['IPHONE-1'] })];
  assert.equal(pick(wild, { bundle: 'dev.example.app' }).P_BUNDLE, 'dev.example.app');
  const other = [profile({ appId: 'TEAMIDXXXX.dev.taskdesk.mobile.b7jj' })];
  assert.match(pick(other, { bundle: 'dev.example.app' }).error ?? '', /No valid profile/);
});

test('two different suffixed apps: it asks for TASKDESK_BUNDLE_ID instead of guessing', () => {
  const files = [profile({ appId: 'TEAMIDXXXX.dev.taskdesk.mobile.aaaa' }), profile({ appId: 'TEAMIDXXXX.dev.taskdesk.mobile.bbbb' })];
  assert.match(pick(files).error ?? '', /TASKDESK_BUNDLE_ID/);
});

test('the profile that covers the most devices is picked', () => {
  const files = [
    profile({ appId: 'TEAMIDXXXX.dev.taskdesk.mobile', devices: ['IPHONE-1'], expires: '2027-01-01T00:00:00Z' }),
    profile({ appId: 'TEAMIDXXXX.dev.taskdesk.mobile', devices: ['IPHONE-1', 'IPHONE-2'] }),
  ];
  assert.equal(pick(files, { devices: ['IPHONE-1', 'IPHONE-2'] }).P_DEVICES, 'IPHONE-1,IPHONE-2');
});

test('no profile at all: a clear reason', () => {
  assert.match(pick([]).error ?? '', /No provisioning profile of team TEAMIDXXXX/);
});

test('mobile-install.sh is valid bash', () => {
  execFileSync('bash', ['-n', path.join(import.meta.dirname, '..', 'scripts', 'mobile-install.sh')]);
});
