// How a remote MCP server wants you to log in, read from its public OAuth metadata (RFC 9728 / 8414):
//   login    OAuth that lets a client register itself: a one-time browser login via /mcp just works
//   own-app  OAuth without self-registration: it needs an OAuth app of your own (client ID)
//   open     answers without any login
//   unknown  nothing readable (Claude Code will still try when you connect)

async function getJson(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { accept: 'application/json' } })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

async function serverMetadata(issuer) {
  const i = new URL(issuer)
  const p = i.pathname.replace(/\/$/, '')
  const tries = [`${i.origin}/.well-known/oauth-authorization-server${p}`, `${i.origin}/.well-known/openid-configuration${p}`]
  if (p) tries.push(`${i.origin}/.well-known/oauth-authorization-server`, `${i.origin}${p}/.well-known/openid-configuration`)
  for (const t of tries) {
    const m = await getJson(t)
    if (m?.authorization_endpoint || m?.token_endpoint) return m
  }
  return null
}

export async function loginMethod(url) {
  let u
  try {
    u = new URL(url)
  } catch {
    return 'unknown'
  }
  const path = u.pathname.replace(/\/$/, '')
  const resource =
    (await getJson(`${u.origin}/.well-known/oauth-protected-resource${path}`)) ?? (await getJson(`${u.origin}/.well-known/oauth-protected-resource`))
  const issuers = resource?.authorization_servers?.length ? resource.authorization_servers : [u.origin]
  for (const iss of issuers) {
    const m = await serverMetadata(iss)
    if (m) return m.registration_endpoint ? 'login' : 'own-app'
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-kit', version: '1' } } }),
      signal: AbortSignal.timeout(8000),
    })
    if (res.ok) return 'open'
  } catch {}
  return 'unknown'
}

export const LOGIN_TEXT = {
  login: 'browser login',
  'own-app': 'needs an OAuth app of your own',
  open: 'no login',
  unknown: 'login unknown',
  key: 'key',
  local: 'local',
}
