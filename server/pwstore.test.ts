// Taskdesk's own password manager (pwstore.ts): vault levels, sealed fields, the website-login wiring, agent changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createECDH } from 'node:crypto';

process.env.TASKDESK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'td-pw-'));
process.env.TASKDESK_SECRETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'td-pw-secrets-'));
const sl = await import('./sitelogins.ts');
const sealed = await import('./sealed.ts');
const pw = await import('./pwstore.ts');
const { managerFor, managerOfToken } = await import('./pwmanagers.ts');
const { readLoginToken } = await import('./tokenstore.ts');

const P = 'alice';
const PASSWORD = ['fake', 'pass', 'one', '9'].join('-');
const phone = createECDH('prime256v1');
phone.generateKeys();
const phonePub = phone.getPublicKey().toString('base64');

test('a free vault fills at once: its key is in the service-only store, its items are website logins', async () => {
  const v = pw.createVault(P, { name: 'Agents', level: 'free' });
  assert.equal(v.level, 'free');
  const it = pw.putItem(P, v.slug, { title: 'GitHub', urls: ['https://github.com/login'], username: 'bot@example.com', password: PASSWORD, otp: 'JBSWY3DPEHPK3PXP' });
  // Nothing secret on disk in the clear.
  const raw = fs.readFileSync(path.join(process.env.TASKDESK_DATA!, 'passwords', P, `${v.slug}.json`), 'utf8');
  assert.ok(!raw.includes(PASSWORD) && !raw.includes('bot@example.com'));
  const lv = sl.vaultsOf(P).find((x) => x.slug === v.slug)!;
  assert.equal(lv.manager, 'taskdesk');
  assert.equal(lv.tier, 'free');
  assert.deepEqual(lv.index?.map((m) => [m.title, m.hosts[0], m.user]), [['GitHub', 'github.com', 'bot@example.com']]);
  const token = readLoginToken(P, v.slug)!;
  assert.equal(managerOfToken(token), 'taskdesk');
  const m = await managerFor('taskdesk');
  const got = await m.getItem(token, v.name, it.id);
  assert.deepEqual(got.secrets, { username: 'bot@example.com', password: PASSWORD, otp: 'JBSWY3DPEHPK3PXP' });
  assert.equal(pw.revealItem(P, v.slug, it.id).password, PASSWORD);
});

test('a vault that asks: the key is only sealed to the phone for release, and what the phone hands back opens it', async () => {
  sl.setPhoneKey(P, phonePub, undefined);
  const v = pw.createVault(P, { name: 'Private', level: 'approval' });
  const it = pw.putItem(P, v.slug, { title: 'Bank', urls: ['bank.example.com'], username: 'alice', password: PASSWORD });
  const card = pw.putItem(P, v.slug, { kind: 'card', title: 'Visa', card: { number: '4111 1111 1111 1111', expMonth: '7', expYear: '29', cvc: '123' } });
  assert.equal(readLoginToken(P, v.slug), null);
  assert.throws(() => pw.revealItem(P, v.slug, it.id), /only opens on your phone/);
  const lv = sl.vaultsOf(P).find((x) => x.slug === v.slug)!;
  assert.equal(lv.tier, 'request');
  // Usernames of vaults that ask stay off the server.
  assert.equal(lv.index?.[0].user, undefined);
  assert.deepEqual(lv.cards?.map((c) => [c.last4, c.exp]), [['1111', '07/2029']]);
  const token = sealed.open(phone.getPrivateKey(), phonePub, lv.sealed!, sealed.aadFor('release', P, v.slug));
  assert.equal(sl.tokenHashOf(token), lv.tokenHash);
  const m = await managerFor('taskdesk');
  assert.equal((await m.getItem(token, v.name, it.id)).secrets.password, PASSWORD);
  assert.equal((await m.getCard(token, v.name, card.id)).secrets?.number, '4111111111111111');
  // The keep copy is the phone's own (a release AAD does not open it).
  const stored = pw.storedVaults(P).find((x) => x.slug === v.slug)!;
  assert.throws(() => sealed.open(phone.getPrivateKey(), phonePub, stored.keep!, sealed.aadFor('release', P, v.slug)));
  assert.equal(sealed.open(phone.getPrivateKey(), phonePub, stored.keep!, sealed.aadFor('keep', P, v.slug)), token);
});

test('a key of another vault, or a made-up one, opens nothing', async () => {
  const m = await managerFor('taskdesk');
  const fake = pw._tokenOf(P, 'agents', createECDH('prime256v1').generateKeys() && Buffer.alloc(32, 7));
  await assert.rejects(m.listItems(fake, 'Agents'), /does not open/);
  const other = readLoginToken(P, 'agents')!;
  assert.throws(() => pw.revealItem(P, 'private', 'x', other), /another vault/);
});

test('levels: up works here, down only with the key', () => {
  const v = pw.createVault(P, { name: 'Moving', level: 'free' });
  pw.setLevel(P, v.slug, 'approval');
  assert.equal(sl.vaultsOf(P).find((x) => x.slug === v.slug)?.tier, 'request');
  assert.equal(readLoginToken(P, v.slug), null);
  assert.throws(() => pw.setLevel(P, v.slug, 'free'), /Only your phone/);
  pw.setLevel(P, v.slug, 'never');
  assert.equal(sl.vaultsOf(P).find((x) => x.slug === v.slug), undefined);
  // The phone hands the key back: down again.
  const keep = pw.storedVaults(P).find((x) => x.slug === v.slug)!.keep!;
  const token = sealed.open(phone.getPrivateKey(), phonePub, keep, sealed.aadFor('keep', P, v.slug));
  pw.setLevel(P, v.slug, 'free', token);
  assert.equal(sl.vaultsOf(P).find((x) => x.slug === v.slug)?.tier, 'free');
  assert.ok(readLoginToken(P, v.slug));
});

test('agent changes: create with a generated password, an edit keeps the history, a delete archives', () => {
  const made = pw.agentChange(P, { op: 'create', vault: 'agents', fields: { url: 'https://app.example.com/signup', username: 'bot', generate: true } });
  assert.match(made.text, /new strong password/);
  const first = pw.revealItem(P, 'agents', made.item).password!;
  assert.ok(first.length >= 24);
  pw.agentChange(P, { op: 'edit', vault: 'agents', item_id: made.item, fields: { password: PASSWORD } });
  assert.equal(pw.revealItem(P, 'agents', made.item).password, PASSWORD);
  const stored = pw.storedVaults(P).find((x) => x.slug === 'agents')!.items.find((i) => i.id === made.item)!;
  assert.equal(stored.history?.length, 1);
  assert.throws(() => pw.agentChange(P, { op: 'delete', vault: 'agents', item_id: made.item, archive: false }), /for good/);
  pw.agentChange(P, { op: 'delete', vault: 'agents', item_id: made.item });
  assert.ok(!sl.vaultsOf(P).find((x) => x.slug === 'agents')!.index!.some((m) => m.id === made.item));
  assert.ok(pw.restoreItem(P, 'agents', made.item));
  // Out of a protected vault: only the person.
  const bank = pw.storedVaults(P).find((x) => x.slug === 'private')!.items[0];
  assert.throws(() => pw.agentChange(P, { op: 'move', vault: 'private', item_id: bank.id, to: 'agents' }), /Only the person/);
});

test('an import updates the same item instead of adding it twice', () => {
  const v = pw.createVault(P, { name: 'Imported', level: 'free' });
  const items = [{ kind: 'login' as const, title: 'Shop', urls: ['https://shop.example.com'], username: 'alice', password: 'one' }];
  assert.deepEqual(pw.importItems(P, v.slug, items, 'chrome-csv'), { added: 1, updated: 0, failed: 0 });
  assert.deepEqual(pw.importItems(P, v.slug, [{ ...items[0], password: 'two' }], 'chrome-csv'), { added: 0, updated: 1, failed: 0 });
  const it = pw.itemsOf(P, v.slug)[0];
  assert.equal(pw.revealItem(P, v.slug, it.id).password, 'two');
});

test('a name a connected vault uses already is refused', () => {
  sl.putVault(P, { name: 'Work', account: 'x', tier: 'free', token: `ops_${'W'.repeat(60)}` });
  assert.throws(() => pw.createVault(P, { name: 'Work', level: 'free' }), /connected vault/);
});

test('generated passwords have every kind of character', () => {
  for (let i = 0; i < 20; i++) {
    const s = pw.generatePassword(16);
    assert.equal(s.length, 16);
    assert.match(s, /[a-z]/);
    assert.match(s, /[A-Z]/);
    assert.match(s, /[0-9]/);
  }
});
