// `claude-kit secret check <NAME> [--service s]`: one cheap read-only request that says whether a key still works.
// Never prints or stores the value; the result (ok, HTTP status, a short reason) goes into secrets-meta.json.
// Which request: secret-checks.json next to the store ({ "<service>/<name>" | "<NAME>": { url, auth, method } }),
// else a built-in one by the value's well-known prefix. No check known: { ok: null }.
import path from 'node:path'
import { CONFIG_DIR, readJson } from './util.mjs'
import { DEFAULT_SERVICE, getItem, touchMeta } from './secrets.mjs'

export const CHECKS = path.join(CONFIG_DIR, 'secret-checks.json')

/** Built-in checks by prefix: a GET (or tiny POST) that needs the key and changes nothing. */
const BUILTIN = [
  { re: /^(sk|rk)_(live|test)_/, what: 'Stripe', url: 'https://api.stripe.com/v1/balance', auth: 'bearer', forbiddenOk: true },
  { re: /^(ghp_|gho_|ghu_|ghs_|github_pat_)/, what: 'GitHub', url: 'https://api.github.com/user', auth: 'bearer' },
  { re: /^lin_api_/, what: 'Linear', url: 'https://api.linear.app/graphql', auth: 'raw', method: 'POST', body: '{"query":"{ viewer { id } }"}' },
  { re: /^xox[bpe]-/, what: 'Slack', url: 'https://slack.com/api/auth.test', auth: 'bearer', method: 'POST', slack: true },
  { re: /^re_/, what: 'Resend', url: 'https://api.resend.com/domains', auth: 'bearer', restrictedOk: true },
  { re: /^sk-or-/, what: 'OpenRouter', url: 'https://openrouter.ai/api/v1/key', auth: 'bearer' },
  { re: /^sk-(proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}$/, what: 'OpenAI', url: 'https://api.openai.com/v1/models', auth: 'bearer', not: /^sk-(or|ant)-/ },
  { re: /^pat-(na|eu)\d-/, what: 'HubSpot', url: 'https://api.hubapi.com/account-info/v3/details', auth: 'bearer' },
  { re: /^cal_(live_)?[a-z0-9]/, what: 'Cal.com', url: 'https://api.cal.com/v2/me', auth: 'bearer' },
  { re: /^KEY[0-9A-F]{20,}_/, what: 'Telnyx', url: 'https://api.telnyx.com/v2/balance', auth: 'bearer' },
]

/** The check for this key: from secret-checks.json, else built in; null when none is known. */
export function checkFor(service, name, value, file = readJson(CHECKS, {})) {
  const own = file[`${service}/${name}`] ?? (service === DEFAULT_SERVICE ? file[name] : undefined)
  if (own && typeof own === 'object' && typeof own.url === 'string') {
    let u
    try {
      u = new URL(own.url)
    } catch {
      return null
    }
    if (u.protocol !== 'https:' || u.username || u.password) return null
    return { what: own.what ?? u.hostname, url: u.toString(), auth: own.auth ?? 'bearer', method: own.method === 'POST' ? 'POST' : 'GET', ...(typeof own.body === 'string' ? { body: own.body } : {}) }
  }
  return BUILTIN.find(b => b.re.test(value) && !b.not?.test(value)) ?? null
}

/** Whether a check is known for this key (so a Check button can do something); never the value. */
export function hasCheck(service, name) {
  try {
    const value = getItem(service, name)
    return value !== null && checkFor(service, name, value) !== null
  } catch {
    return false
  }
}

/** The request headers for a check (the value only ever goes into a header of an https request to that service). */
export function headersFor(c, value) {
  const h = { accept: 'application/json', 'user-agent': 'claude-kit-secret-check' }
  if (c.body) h['content-type'] = 'application/json'
  if (c.auth === 'bearer') h.authorization = `Bearer ${value}`
  else if (c.auth === 'raw') h.authorization = value
  else if (c.auth === 'basic') h.authorization = `Basic ${Buffer.from(`${value}:`).toString('base64')}`
  else if (typeof c.auth === 'string' && c.auth.startsWith('header:')) h[c.auth.slice(7).toLowerCase()] = value
  return h
}

/** Runs the check and records it. Returns { service, name, ok: true|false|null, status?, detail, at }. */
export async function checkSecret(service, name, { f = fetch, now = () => new Date() } = {}) {
  const value = getItem(service, name)
  if (value === null) throw new Error(`No key ${service === DEFAULT_SERVICE ? name : `${service}/${name}`}`)
  const c = checkFor(service, name, value)
  const at = now().toISOString()
  if (!c) return { service, name, ok: null, detail: 'no check known for this key', at }
  let ok = null // unreachable: unknown, not broken
  let status
  let detail
  try {
    const r = await f(c.url, { method: c.method ?? 'GET', headers: headersFor(c, value), ...(c.body ? { body: c.body } : {}), redirect: 'manual', signal: AbortSignal.timeout(15_000) })
    status = r.status
    const j = await r.json().catch(() => null)
    if (c.slack) ok = r.ok && j?.ok === true
    else if (c.forbiddenOk && r.status === 403) ok = true // a restricted key without this permission: it works
    else if (c.restrictedOk && r.status === 401 && /restricted/i.test(JSON.stringify(j ?? {}))) ok = true
    else ok = r.status >= 200 && r.status < 300
    const why = c.slack ? j?.error : (j?.errors?.[0]?.message ?? j?.error?.message ?? (typeof j?.message === 'string' ? j.message : null))
    detail = ok ? `${c.what} accepted it` : `${c.what} refused it (${r.status}${why ? `: ${String(why).slice(0, 120)}` : ''})`
  } catch (e) {
    detail = `${c.what} not reachable (${e.name === 'TimeoutError' ? 'timeout' : 'network'})`
  }
  const check = { ok, at, detail, ...(status ? { status } : {}) }
  touchMeta(service, name, { check })
  return { service, name, ...check }
}
