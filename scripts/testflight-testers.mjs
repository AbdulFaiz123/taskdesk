#!/usr/bin/env node
// Puts every member of the Apple developer team into the app's internal TestFlight group, so each new build reaches
// their iPhones (TestFlight app) without anyone adding them by hand. Someone who was just invited to the team shows up
// after accepting the invitation, on the next run. Run by .github/workflows/testflight-testers.yml (every 6 hours).
// Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_FILE (the .p8), ASC_BUNDLE_ID (the app's bundle id),
//      ASC_GROUP (default Team, made when missing).
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_FILE } = process.env;
const BUNDLE = process.env.ASC_BUNDLE_ID;
const GROUP = process.env.ASC_GROUP || 'Team';
if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_FILE || !BUNDLE) { console.error('ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_FILE and ASC_BUNDLE_ID are needed.'); process.exit(1); }

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
  const sig = sign('sha256', Buffer.from(head), { key: createPrivateKey(readFileSync(ASC_KEY_FILE)), dsaEncoding: 'ieee-p1363' });
  return `${head}.${sig.toString('base64url')}`;
}
async function api(method, path, body) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method, headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
if (!app) throw new Error(`No app with bundle id ${BUNDLE} in App Store Connect.`);
let group = (await api('GET', `/v1/apps/${app.id}/betaGroups?limit=200`)).data.find((g) => g.attributes.name === GROUP && g.attributes.isInternalGroup);
if (!group) {
  group = (await api('POST', '/v1/betaGroups', { data: { type: 'betaGroups', attributes: { name: GROUP, isInternalGroup: true, hasAccessToAllBuilds: true }, relationships: { app: { data: { type: 'apps', id: app.id } } } } })).data;
  console.log(`Made the internal group ${GROUP}.`);
}
const inGroup = new Set((await api('GET', `/v1/betaGroups/${group.id}/betaTesters?limit=200`)).data.map((t) => t.attributes.email?.toLowerCase()));
const users = (await api('GET', '/v1/users?limit=200')).data;
for (const u of users) {
  const email = u.attributes.username?.toLowerCase();
  if (!email || inGroup.has(email)) continue;
  await api('POST', '/v1/betaTesters', { data: { type: 'betaTesters', attributes: { email, firstName: u.attributes.firstName, lastName: u.attributes.lastName }, relationships: { betaGroups: { data: [{ type: 'betaGroups', id: group.id }] } } } });
  console.log(`Added ${email} to ${GROUP}: TestFlight sends them an invitation.`);
}
console.log(`${GROUP}: ${users.length} team member(s) get every build.`);

// The newest Xcode Cloud runs and TestFlight builds, so a run shows whether the last ios/ merge reached TestFlight.
try {
  const product = (await api('GET', `/v1/ciProducts?filter[app]=${app.id}&limit=1`)).data[0];
  if (product) {
    const runs = (await api('GET', `/v1/ciProducts/${product.id}/buildRuns?sort=-number&limit=5`).catch(() => api('GET', `/v1/ciProducts/${product.id}/buildRuns?limit=200`))).data.sort((a, b) => b.attributes.number - a.attributes.number).slice(0, 5);
    console.log('\nXcode Cloud runs (newest first):');
    for (const r of runs) console.log(`- #${r.attributes.number} ${r.attributes.sourceCommit?.commitSha?.slice(0, 7) ?? '?'} ${r.attributes.executionProgress} ${r.attributes.completionStatus ?? ''} (${r.attributes.createdDate})`);
  }
  const builds = (await api('GET', `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=3`)).data;
  console.log('\nTestFlight builds (newest first):');
  for (const b of builds) console.log(`- build ${b.attributes.version} ${b.attributes.processingState} uploaded ${b.attributes.uploadedDate}`);
} catch (e) {
  console.log(`\nCould not read the builds: ${e.message}`);
}
