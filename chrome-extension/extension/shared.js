// Helpers shared by the popup, the confirm page and the service worker. No remote code, no eval.

/** A bridge address we accept: wss://<host>[:port]/chromebridge, or ws:// only on this computer (a local dev server). */
export function validServer(s) {
  const v = String(s || '').trim()
  return /^wss:\/\/[A-Za-z0-9.\-[\]:]+\/chromebridge$/.test(v) || /^ws:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/chromebridge$/.test(v)
}

/** The host a person recognizes (no scheme, no path). */
export function hostOf(server) {
  try { return new URL(String(server).replace(/^ws/, 'http')).host } catch { return '' }
}

/** Where the confirm page trades the code for a token: https://<host>/chromebridge/pair. */
export function pairUrl(server) {
  return String(server).replace(/^ws/, 'http') + '/pair'
}

/** Reads a pasted connect code `tdc1.<base64url {s, c}>`; null when it is not one. */
export function parseCode(text) {
  const m = /^tdc1\.([A-Za-z0-9_-]+)$/.exec(String(text || '').trim())
  if (!m) return null
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/')
    const j = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)))
    if (!validServer(j.s) || !/^[0-9a-f]{32}$/.test(String(j.c))) return null
    return { server: j.s, code: j.c }
  } catch { return null }
}

/** The server as host:port, the port always shown, so the person sees exactly which server asks. */
export function originOf(server) {
  try {
    const u = new URL(String(server).replace(/^ws/, 'http'))
    return `${u.hostname}:${u.port || (u.protocol === 'https:' ? '443' : '80')}`
  } catch { return '' }
}

/** How long the confirm page keeps its Connect button off after it became visible (no fast-click into it). */
export const ARM_MS = 1000

/**
 * What the confirm page may show. It refuses inside a frame (a hostile page could lay it, invisible, over a button of
 * its own) and outside a tab of its own; `current` is the server this Chrome is connected to now ('' when none).
 */
export function confirmState({ framed, inTab, server, code, current }) {
  if (framed) return { state: 'framed' }
  if (!inTab) return { state: 'no-tab' }
  if (!validServer(server) || !/^[0-9a-f]{32}$/.test(String(code || ''))) return { state: 'bad' }
  const replaces = current && validServer(current) && originOf(current) !== originOf(server) ? originOf(current) : ''
  return replaces ? { state: 'replace', replaces } : { state: 'ask', replaces: '' }
}
