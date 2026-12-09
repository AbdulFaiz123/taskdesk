// Google's Taskdesk Cloud clients (kit/lib/cloudclients.mjs, docs/cloud-clients.md): the operator's
// /etc/taskdesk/oauth/google.json, never in the repository, shaped
//   { "phone": "<iOS client id>", "desktop": { "id": "<Desktop client id>", "secret": "<its secret>" } }
//   - `phone`: the iOS client of the phone apps (protected connectors, server/vault.ts; Android signs in with the same
//     client's redirect scheme, Google's Android client type has no browser redirect).
//   - `desktop`: the Desktop client of the open Google connector (workspace-mcp, kit/recipes.json `google`).
// A self-hosted server has no such file: each install uses a Google Cloud project of its own
// (kit/docs/connectors.md > Google). The person's own client always wins; TASKDESK_GOOGLE_CLIENT=off turns it off.
import { cloudClient } from './cloudclients.mjs'

/** Google's Taskdesk Cloud clients, or null (not Taskdesk Cloud, or turned off). */
export function googleClient(env = process.env) {
  return cloudClient('google', env)
}

/** The kit's key names of the open Google connector's client (one pair: both come from the same client). */
export const GOOGLE_KEYS = ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET']

/**
 * A built-in value for a key the person has not stored: the Cloud's Desktop client, only while neither key of the
 * pair is stored (an own client ID never runs with the Cloud's secret, or the other way round). `stored(name)` reads
 * the person's own store.
 */
export function builtinSecret(name, stored, env = process.env) {
  const i = GOOGLE_KEYS.indexOf(name)
  if (i < 0) return null
  if (GOOGLE_KEYS.some((k) => stored(k) != null)) return null
  const c = googleClient(env)?.desktop
  const v = i === 0 ? c?.id : c?.secret
  return typeof v === 'string' && v ? v : null
}
