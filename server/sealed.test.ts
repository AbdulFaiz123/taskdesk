// The purpose-bound AAD of sealed tokens (sealed.ts, docs/logins.md "Sealed tokens"). server/sealed.cases.json holds
// boxes made by sealed.ts (scripts/sealed-cases.ts); the iPhone and Android tests open the very same boxes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SEAL_PURPOSES, type SealPurpose, type Sealed, aadFor, isSealed, open, seal } from './sealed.ts';

type Cases = { d: string; publicKey: string; boxes: { purpose: SealPurpose; person: string; vault: string; plain: string; aad: string; sealed: Sealed }[]; legacy: { person: string; vault: string; sealed: unknown } };
const cases = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'sealed.cases.json'), 'utf8')) as Cases;
const priv = Buffer.from(cases.d, 'hex');
const other = (p: SealPurpose) => SEAL_PURPOSES.filter((x) => x !== p);

test('sealed.cases.json: every box opens for its own purpose, person and vault only', () => {
  assert.equal(cases.boxes.length, 4);
  assert.deepEqual([...new Set(cases.boxes.map((b) => b.purpose))].sort(), ['keep', 'release']);
  for (const b of cases.boxes) {
    assert.equal(aadFor(b.purpose, b.person, b.vault).toString('utf8'), b.aad, 'the AAD text the phones build too');
    assert.ok(isSealed(b.sealed, cases.publicKey));
    assert.equal(open(priv, cases.publicKey, b.sealed, aadFor(b.purpose, b.person, b.vault)), b.plain);
    for (const p of other(b.purpose)) assert.throws(() => open(priv, cases.publicKey, b.sealed, aadFor(p, b.person, b.vault)), `${b.purpose} box opened as ${p}`);
    assert.throws(() => open(priv, cases.publicKey, b.sealed, aadFor(b.purpose, 'td-bob', b.vault)));
    assert.throws(() => open(priv, cases.publicKey, b.sealed, aadFor(b.purpose, b.person, 'work')));
  }
});

test('a box of before (v 1, AAD without purpose) counts as missing and opens for no purpose', () => {
  const l = cases.legacy;
  assert.equal(isSealed(l.sealed, cases.publicKey), false);
  for (const p of SEAL_PURPOSES) assert.throws(() => open(priv, cases.publicKey, l.sealed as Sealed, aadFor(p, l.person, l.vault)));
});

test('replay: a phone-only token handed to the phone as an on-request one does not open', () => {
  // A broken-into server sets the item vault "privat" to tier "request" and hands the phone its own keep box in the
  // approval's `sealed`: the phone opens on-request boxes only as "release", so nothing leaves the phone.
  const keep = cases.boxes.find((b) => b.purpose === 'keep' && b.vault === 'privat')!;
  assert.throws(() => open(priv, cases.publicKey, keep.sealed, aadFor('release', keep.person, keep.vault)));
  // And the other way: a release box (the Mac copy, or the phone's on-request copy) is no token for the phone to keep.
  const s = seal(cases.publicKey, 'ops_x', aadFor('release', 'td-alice', 'privat'));
  assert.throws(() => open(priv, cases.publicKey, s, aadFor('keep', 'td-alice', 'privat')));
  assert.equal(open(priv, cases.publicKey, s, aadFor('release', 'td-alice', 'privat')), 'ops_x');
});

test('aadFor: known purposes only, no line breaks in its fields', () => {
  assert.equal(aadFor('keep', '', 'vault').toString(), 'taskdesk-seal/v2\nkeep\n\nvault');
  assert.throws(() => aadFor('share' as SealPurpose, 'td-alice', 'privat'), /purpose/);
  assert.throws(() => aadFor('' as SealPurpose, 'td-alice', 'privat'), /purpose/);
  // A field with a line break could make two different (purpose, person, vault) give the same AAD.
  assert.throws(() => aadFor('keep', 'td-alice\nrelease', 'privat'), /line break/);
  assert.throws(() => aadFor('release', 'td-alice', 'privat\r'), /line break/);
});
