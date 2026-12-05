#!/usr/bin/env node
// Revokes the throwaway "Apple Development: Created via API" certificates. Every TestFlight run signs on a fresh
// runner, so xcodebuild's cloud signing makes a new development certificate each time; its private key ends with
// the runner. Apple allows only a few per team, and once the limit is reached every archive fails ("Your account has
// reached the maximum number of certificates"). Run before each archive (.github/workflows/testflight.yml); people's
// own certificates ("Apple Development: <name>") and every other kind are never touched.
// Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_FILE (the .p8). KEEP_MINUTES (default 60): younger ones stay, in case a
// build elsewhere is using one right now. --dry-run lists only.
import { createPrivateKey, sign, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_FILE } = process.env;
if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_FILE) { console.error('ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_FILE are needed.'); process.exit(1); }
const keep = Number(process.env.KEEP_MINUTES ?? 60) * 60_000;
const dry = process.argv.includes('--dry-run');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
  const sig = sign('sha256', Buffer.from(head), { key: createPrivateKey(readFileSync(ASC_KEY_FILE)), dsaEncoding: 'ieee-p1363' });
  return `${head}.${sig.toString('base64url')}`;
}
async function api(method, path) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { method, headers: { authorization: `Bearer ${token()}` } });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const certs = (await api('GET', '/v1/certificates?limit=200')).data;
const made = (c) => {
  try {
    return new Date(new X509Certificate(Buffer.from(c.attributes.certificateContent, 'base64')).validFrom).getTime();
  } catch {
    return 0;
  }
};
const old = certs.filter((c) => c.attributes.certificateType === 'DEVELOPMENT' && c.attributes.name === 'Apple Development: Created via API' && Date.now() - made(c) > keep);
for (const c of old) {
  if (!dry) await api('DELETE', `/v1/certificates/${c.id}`);
  console.log(`${dry ? 'Would revoke' : 'Revoked'} ${c.id} (made ${new Date(made(c)).toISOString().slice(0, 16)})`);
}
console.log(`${old.length} throwaway development certificate(s) ${dry ? 'to revoke' : 'revoked'}, ${certs.length - old.length} left.`);
