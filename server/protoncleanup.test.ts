// Proton Pass leftovers in the server browser: what the startup cleanup removes on disk and in a running Chrome.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanupProtonLive, cleanupProtonOnDisk, dropFromPrefs, isProtonHost, protonDone, PROTON_PASS_ID } from './protoncleanup.ts';
import type { CdpMux } from './cdpmux.ts';

const ID = PROTON_PASS_ID;

function browserDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-proton-'));
  fs.writeFileSync(path.join(dir, 'extensions.json'), JSON.stringify({ alice: [], bob: ['proton-pass'] }));
  fs.mkdirSync(path.join(dir, 'extensions', ID, '1.0.0'), { recursive: true });
  for (const p of ['alice', 'bob']) {
    const d = path.join(dir, 'profiles', p, 'Default');
    fs.mkdirSync(path.join(d, 'Local Extension Settings', ID), { recursive: true });
    fs.mkdirSync(path.join(d, 'Local Extension Settings', 'otherextensionidaaaaaaaaaaaaaaaa'), { recursive: true });
    fs.mkdirSync(path.join(d, 'IndexedDB', `chrome-extension_${ID}_0.indexeddb.leveldb`), { recursive: true });
    fs.mkdirSync(path.join(d, 'IndexedDB', 'https_example.com_0.indexeddb.leveldb'), { recursive: true });
    fs.writeFileSync(
      path.join(d, 'Preferences'),
      JSON.stringify({
        extensions: { settings: { [ID]: { path: '/x' }, keep: {} }, pinned_extensions: [ID], commands: { 'linux:Ctrl+Shift+X': { extension: ID } } },
        protection: { macs: { extensions: { settings: { [ID]: 'm', keep: 'k' }, settings_encrypted_hash: { [ID]: 'h' } } } },
        other: 1,
      }),
    );
  }
  return dir;
}

test('Proton hosts', () => {
  for (const h of ['.proton.me', 'account.proton.me', 'protonmail.com', '.pass.proton.me']) assert.ok(isProtonHost(h), h);
  for (const h of ['notproton.me', 'proton.me.evil.com', 'example.com']) assert.ok(!isProtonHost(h), h);
});

test('on disk: package, extensions.json, the extension folders and its preferences go; nothing else', () => {
  const dir = browserDir();
  cleanupProtonOnDisk(dir);
  assert.ok(!fs.existsSync(path.join(dir, 'extensions')));
  assert.ok(!fs.existsSync(path.join(dir, 'extensions.json')));
  for (const p of ['alice', 'bob']) {
    const d = path.join(dir, 'profiles', p, 'Default');
    assert.ok(!fs.existsSync(path.join(d, 'Local Extension Settings', ID)));
    assert.ok(fs.existsSync(path.join(d, 'Local Extension Settings', 'otherextensionidaaaaaaaaaaaaaaaa')));
    assert.ok(!fs.existsSync(path.join(d, 'IndexedDB', `chrome-extension_${ID}_0.indexeddb.leveldb`)));
    assert.ok(fs.existsSync(path.join(d, 'IndexedDB', 'https_example.com_0.indexeddb.leveldb')));
    const prefs = fs.readFileSync(path.join(d, 'Preferences'), 'utf8');
    assert.ok(!prefs.includes(ID), 'no trace in Preferences');
    const j = JSON.parse(prefs);
    assert.deepEqual(j.extensions.settings, { keep: {} });
    assert.deepEqual(j.protection.macs.extensions.settings, { keep: 'k' });
    assert.equal(j.other, 1);
  }
  assert.equal(dropFromPrefs(path.join(dir, 'profiles', 'bob', 'Default', 'Preferences')), false, 'a second run changes nothing');
});

test('live: uninstall, Proton cookies only, once per profile', async () => {
  const dir = browserDir();
  const calls: { method: string; params?: any }[] = [];
  const cookies = [
    { name: 'AUTH', value: 'v', domain: '.proton.me', path: '/' },
    { name: 'Session', value: 'v', domain: 'account.proton.me', path: '/' },
    { name: 'sid', value: 'v', domain: '.example.com', path: '/' },
  ];
  const cdp = {
    call: async (method: string, params?: any) => {
      calls.push({ method, params });
      if (method === 'Storage.getCookies') return { cookies };
      if (method === 'Target.createTarget') return { targetId: 't1' };
      if (method === 'Target.attachToTarget') return { sessionId: 's1' };
      return {};
    },
  };
  const mux = { dead: false, caller: async () => ({ client: { close() {} }, cdp }) } as unknown as CdpMux;
  await cleanupProtonLive(dir, 'bob', mux);
  assert.ok(calls.some((c) => c.method === 'Extensions.uninstall' && c.params.id === ID));
  const deleted = calls.filter((c) => c.method === 'Network.deleteCookies').map((c) => c.params.domain);
  assert.deepEqual(deleted, ['.proton.me', 'account.proton.me']);
  assert.ok(calls.some((c) => c.method === 'Target.closeTarget'));
  assert.ok(protonDone(dir, 'bob'));
  assert.ok(!protonDone(dir, 'alice'));
  assert.ok(!fs.existsSync(path.join(dir, 'profiles', 'bob', 'Default', 'Local Extension Settings', ID)));
  calls.length = 0;
  await cleanupProtonLive(dir, 'bob', mux);
  assert.equal(calls.length, 0, 'done profiles are left alone');
});
