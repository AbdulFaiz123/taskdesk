// Protected connectors: the same connectors as every other one (same MCP servers, same tools), but their sign-in
// lives only on the person's iPhone (Taskdesk's server/vault.ts, ios VaultView). Nothing here holds a refresh token.
//
// - `claude-kit protect add google|microsoft --name n --email e` writes the connector with `protected` set; it is
//   never registered in ~/.claude.json (connectors.mjs `register`), so no session reaches it on its own.
// - Taskdesk gives a task's session the connector through its own endpoint and asks the person to approve it on
//   the phone; the phone then mints a short-lived access token and Taskdesk sends it with each call to this gateway
//   (x-claude-kit-grant, x-claude-kit-grant-token, x-claude-kit-grant-mode). The gateway uses it for that call
//   only and keeps it nowhere but in the running server process of that approval.
// - Without an approval only initialize and tools/list answer, from the list saved at the last approval (tool names
//   and descriptions, no data), so a session sees the tools before it asks.
// - A read-only approval only lets tools through that the server marks readOnlyHint.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadConnectors, saveConnectors } from './connectors.mjs'
import { readJson, writeJson } from './util.mjs'

const NAME = /^[a-z0-9][a-z0-9-]{1,39}$/
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/

/** The server of each provider: the same ones the open connectors use, started with the approval's access. */
export const PROTECTED_SPECS = {
  google: email => ({
    source: 'recipe',
    recipe: 'google',
    type: 'stdio',
    command: 'uvx',
    args: ['workspace-mcp@2.7.0', '--tool-tier', 'complete'],
    requires: ['uvx'],
    env: { USER_GOOGLE_EMAIL: email, WORKSPACE_MCP_PORT_FALLBACK_COUNT: '20' },
  }),
  microsoft: () => ({
    source: 'recipe',
    recipe: 'ms365',
    type: 'stdio',
    command: 'npx',
    args: ['-y', '@softeria/ms-365-mcp-server@0.193.0'],
    requires: ['npx'],
    env: { MS365_MCP_TENANT_ID: 'consumers' },
  }),
}

/** Adds (or updates) a protected connector. Returns its entry. */
export function protectConnector({ provider, name, email }, { load = loadConnectors, save = saveConnectors } = {}) {
  if (!PROTECTED_SPECS[provider]) throw new Error('protect add: google or microsoft')
  if (!NAME.test(name ?? '')) throw new Error('protect add: --name like google-private (a-z, 0-9, -)')
  const mail = String(email ?? '').trim().toLowerCase()
  if (!EMAIL.test(mail)) throw new Error('protect add: --email <address>')
  const all = load()
  if (all[name] && !all[name].protected) throw new Error(`${name} is an open connector already; pick another name`)
  const c = { ...PROTECTED_SPECS[provider](mail), email: mail, protected: { provider, email: mail } }
  all[name] = c
  save(all)
  return { name, ...c }
}

/** The approval's access as environment for `claude-kit run` (CLAUDE_KIT_GRANT_ENV), per provider. */
export function grantEnv(c, token, { dir, expiresAt, scopes } = {}) {
  const p = c.protected?.provider
  if (p === 'microsoft') return { env: { MS365_MCP_OAUTH_TOKEN: token } }
  if (p === 'google') {
    // workspace-mcp reads its login from a file: one with this access token only (no refresh token), in a folder of
    // this approval that goes when the approval's server stops.
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const file = path.join(dir, `${c.protected.email}.json`)
    fs.writeFileSync(file, JSON.stringify({ token, refresh_token: null, token_uri: 'https://oauth2.googleapis.com/token', client_id: 'taskdesk-protected', client_secret: '', scopes: scopes ?? null, expiry: new Date(expiresAt ?? Date.now() + 3600_000).toISOString().replace('Z', '') }), { mode: 0o600 })
    return { env: { WORKSPACE_MCP_CREDENTIALS_DIR: dir, GOOGLE_OAUTH_CLIENT_ID: 'taskdesk-protected', GOOGLE_OAUTH_CLIENT_SECRET: 'none' }, dir }
  }
  return { env: {} }
}

/** Where an approval's files live: tmpfs when there is one (gone at a reboot too). */
export function grantDir(person, grant) {
  const base = fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir()
  return path.join(base, `claude-kit-grant-${process.getuid?.() ?? 'u'}`, person, grant.replace(/[^a-z0-9_-]/gi, ''))
}

/** The tool list saved at the last approval (names, descriptions, schemas, annotations; no data). */
const cacheFile = (store, name) => path.join(store.dir, 'protected-cache', `${name}.json`)
export const readCache = (store, name) => readJson(cacheFile(store, name), null)
export function writeCache(store, name, cache) {
  fs.mkdirSync(path.dirname(cacheFile(store, name)), { recursive: true, mode: 0o700 })
  writeJson(cacheFile(store, name), cache)
}

/** Is this tool marked read only by its server (the cached list)? Unknown tools count as writing. */
export function readOnlyTool(cache, tool) {
  return cache?.tools?.find(t => t.name === tool)?.annotations?.readOnlyHint === true
}

/** The approval headers Taskdesk sends with a call, or null. */
export function grantOf(req) {
  const id = req.headers['x-claude-kit-grant']
  const token = req.headers['x-claude-kit-grant-token']
  const mode = req.headers['x-claude-kit-grant-mode'] === 'write' ? 'write' : 'read'
  const exp = Number(req.headers['x-claude-kit-grant-expires'])
  const scopes = typeof req.headers['x-claude-kit-grant-scopes'] === 'string' ? req.headers['x-claude-kit-grant-scopes'].split(/\s+/).filter(Boolean) : null
  if (typeof id !== 'string' || !/^[a-z0-9_-]{6,80}$/i.test(id) || typeof token !== 'string' || token.length < 10) return null
  return { id, token, mode, scopes, expiresAt: Number.isFinite(exp) ? exp : undefined }
}

/** Stops an approval's server and removes its files. */
export function dropGrantFiles(dir) {
  if (dir) fs.rmSync(dir, { recursive: true, force: true })
}

export const _spawn = spawn
