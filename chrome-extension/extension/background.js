// Taskdesk Chrome Bridge: emulates a browser-level CDP endpoint on top of chrome.debugger.
// Protocol with Taskdesk server (/chromebridge) or standalone bridge.mjs:
//   in:  {cid, label?, id, method, params, sessionId} | {cid, helloClient:{label}} | {cid, clientGone:true} | {reload:true} | {pong:1}
//   out: {cid, id, result|error} | {cid, method, params, sessionId} | {hello:...} | {tabs:n} | {claims:[...]} | {ping:1}
// Several clients (agents) can connect at once; per-tab claims keep two agents from driving the same tab simultaneously.
import { CONFIG } from './config.js'
import { validServer } from './shared.js'

const CLAIM_IDLE_MS = 5 * 60_000
const PING_MS = 20_000
const STALE_WS_MS = 50_000

let ws = null
let tabCount = 0
let reconnectTimer = null
let lastRx = 0
const clients = new Map() // cid -> {label, discover, autoAttach, sessions: Map<sessionId, tabId>, tabSession: Map<tabId, sessionId>}
const claims = new Map() // tabId -> {cid, label, since, lastAt, targetId, title, url}
const attached = new Set() // tabIds the debugger is attached to
const childTab = new Map() // child (oopif) sessionId -> tabId
const known = new Map() // tabId -> targetId, for destroyed events
const log = (...a) => console.log('[taskdesk-bridge]', ...a)

function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)) }
function state(cid, label) {
  if (!clients.has(cid)) clients.set(cid, { label: label || '', discover: false, autoAttach: false, sessions: new Map(), tabSession: new Map() })
  const s = clients.get(cid)
  if (label) s.label = label
  return s
}

// Where to connect: what the confirm page saved (chrome.storage.local {server, token}), else a config.js written by
// a developer install (the store build ships an empty one). Disconnect saves {off: true}: then config.js is ignored too.
let cfg = { server: '', token: '' }
let cfgLoaded = false
async function loadCfg() {
  const s = await chrome.storage.local.get(['server', 'token', 'off'])
  if (s.server && s.token) cfg = { server: s.server, token: s.token }
  else if (!s.off && CONFIG.server && CONFIG.token) cfg = { server: CONFIG.server, token: CONFIG.token }
  else cfg = { server: '', token: '' }
  cfgLoaded = true
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !('server' in changes || 'token' in changes || 'off' in changes)) return
  void loadCfg().then(() => {
    if (ws) { try { ws.close(4003, 'config changed') } catch {} ws = null }
    connect()
  })
})

function wsUrl() {
  const base = String(cfg.server || '').replace(/\/+$/, '')
  const sep = base.includes('?') ? '&' : '?'
  // Built-in Taskdesk endpoint ends with /chromebridge; standalone bridge.mjs expects /ext.
  const endpoint = /\/(chromebridge|ext)$/i.test(base) ? base : `${base}/ext`
  return `${endpoint}${sep}token=${encodeURIComponent(cfg.token || '')}`
}
function configured() {
  // The standalone bridge.mjs (testing) uses a plain base URL; the store extension only Taskdesk's /chromebridge.
  return !!(cfg.server && cfg.token && (validServer(cfg.server) || CONFIG.server === cfg.server))
}

// --- connection ---------------------------------------------------------------
function connect() {
  clearTimeout(reconnectTimer)
  if (!cfgLoaded) { void loadCfg().then(connect); return }
  if (!configured()) {
    if (ws) { try { ws.close(4003, 'not configured') } catch {} ws = null }
    return
  }
  if (ws) {
    if (ws.readyState === 1 && Date.now() - lastRx > STALE_WS_MS) {
      try { ws.close(4002, 'stale') } catch {}
      ws = null
    } else if (ws.readyState <= 1) {
      return
    }
  }
  try { ws = new WebSocket(wsUrl()) } catch { return retry() }
  lastRx = Date.now()
  ws.onopen = async () => {
    lastRx = Date.now()
    log('connected')
    const tabs = await pageTargets().catch(() => [])
    for (const t of tabs) known.set(t.tabId, t.id)
    send({
      hello: {
        version: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? 'Chrome',
        userAgent: navigator.userAgent,
        extensionVersion: chrome.runtime.getManifest().version,
        tabCount: tabs.length,
      },
    })
    tabCount = tabs.length
    publishClaims()
  }
  ws.onmessage = (e) => {
    lastRx = Date.now()
    let m; try { m = JSON.parse(e.data) } catch { return }
    onMessage(m)
  }
  const me = ws
  ws.onclose = () => {
    log('closed')
    if (ws !== me) return // replaced by a newer connection (config changed)
    ws = null
    tabCount = 0
    for (const cid of [...clients.keys()]) dropClient(cid)
    claims.clear()
    retry()
  }
  ws.onerror = () => {}
}
function retry() { clearTimeout(reconnectTimer); reconnectTimer = setTimeout(connect, 3000) }
setInterval(() => {
  if (ws && ws.readyState === 1) {
    if (Date.now() - lastRx > STALE_WS_MS) {
      try { ws.close(4002, 'stale') } catch {}
      return
    }
    send({ ping: 1 })
  } else {
    connect()
  }
}, PING_MS)
chrome.alarms.create('reconnect', { periodInMinutes: 0.5 })
chrome.alarms.onAlarm.addListener(() => connect())
chrome.runtime.onStartup.addListener(connect)
chrome.runtime.onInstalled.addListener(connect)
connect()

// --- the popup asks for the status (only the extension's own pages can send this) ------------------------------
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || m?.type !== 'status') return
  const now = Date.now()
  const inUse = [...claims.values()].filter((c) => now - c.lastAt < CLAIM_IDLE_MS && clients.has(c.cid))
  reply({
    configured: configured(),
    server: cfg.server,
    connected: !!(ws && ws.readyState === 1),
    tabs: tabCount,
    claims: inUse.map((c) => ({ label: c.label || 'An agent', url: c.url || '' })),
  })
})

// --- targets & claims ---------------------------------------------------------
async function pageTargets() {
  const all = await chrome.debugger.getTargets()
  // Chrome refuses debugger access to its own pages and other extensions' pages, so those are not offered
  return all.filter((t) => t.type === 'page' && t.tabId != null && !/^(chrome|chrome-extension|chrome-untrusted|devtools|edge|about:(?!blank)|view-source|chrome-search)/.test(t.url))
}
const info = (t) => ({ targetId: t.id, type: 'page', title: t.title, url: t.url, attached: Boolean(t.attached), canAccessOpener: false, browserContextId: 'default' })
async function targetForTab(tabId, tries = 10) {
  for (let i = 0; i < tries; i++) {
    const t = (await pageTargets()).find((x) => x.tabId === tabId)
    if (t) return t
    await new Promise((r) => setTimeout(r, 150))
  }
}
async function targetById(id) { return (await pageTargets()).find((t) => t.id === id) }

function publishClaims() {
  const now = Date.now()
  const list = []
  for (const [tabId, c] of claims) {
    if (now - c.lastAt >= CLAIM_IDLE_MS || !clients.has(c.cid)) {
      claims.delete(tabId)
      continue
    }
    list.push({ tabId, targetId: c.targetId, title: c.title, url: c.url, cid: c.cid, label: c.label, since: c.since })
  }
  send({ claims: list })
}

let tabCountTimer = null
function scheduleTabCount() {
  if (tabCountTimer) return
  tabCountTimer = setTimeout(async () => {
    tabCountTimer = null
    const tabs = await pageTargets().catch(() => null)
    if (tabs) { tabCount = tabs.length; send({ tabs: tabs.length }) }
  }, 500)
}

function acquireClaim(tabId, cid, label, meta) {
  const now = Date.now()
  const s = state(cid, label)
  const existing = claims.get(tabId)
  if (existing) {
    if (existing.cid === cid) {
      existing.lastAt = now
      if (s.label) existing.label = s.label
      if (meta?.id) existing.targetId = meta.id
      if (meta?.title != null) existing.title = meta.title
      if (meta?.url != null) existing.url = meta.url
      return
    }
    const holderAlive = clients.has(existing.cid) && (now - existing.lastAt < CLAIM_IDLE_MS)
    if (holderAlive) {
      const who = existing.label || `agent #${existing.cid}`
      const tabDesc = meta?.title || existing.title || meta?.url || existing.url
      const what = tabDesc ? `Tab "${tabDesc}"` : 'This tab'
      throw new Error(`${what} is currently claimed by another agent (${who}). Open a new tab or wait until it finishes.`)
    }
    // Stale claim: detach old client cleanly before handing the tab over.
    const old = clients.get(existing.cid)
    const oldSid = old?.tabSession.get(tabId)
    if (old && oldSid) {
      old.sessions.delete(oldSid)
      old.tabSession.delete(tabId)
      send({ cid: existing.cid, method: 'Target.detachedFromTarget', params: { sessionId: oldSid, reason: 'claim_expired' } })
    }
  }
  claims.set(tabId, {
    cid,
    label: s.label,
    since: now,
    lastAt: now,
    targetId: meta?.id || known.get(tabId) || '',
    title: meta?.title || '',
    url: meta?.url || '',
  })
  publishClaims()
}

function releaseClaim(tabId, cid) {
  const existing = claims.get(tabId)
  if (!existing) return
  if (cid != null && existing.cid !== cid) return
  claims.delete(tabId)
  publishClaims()
}

function newSession(cid, tabId) {
  const s = state(cid)
  const existing = s.tabSession.get(tabId)
  if (existing) return existing
  const sessionId = `c${cid}t${tabId}`
  s.sessions.set(sessionId, tabId); s.tabSession.set(tabId, sessionId)
  return sessionId
}
const attaching = new Map() // tabId -> the attach in flight
async function ensureAttached(tabId) {
  if (attached.has(tabId)) return
  // Clients send several commands at once to a new session (Network.enable, Page.enable, ...): they all wait for one
  // attach. A second chrome.debugger.attach fails with "Another debugger is already attached".
  let p = attaching.get(tabId)
  if (!p) {
    p = chrome.debugger.attach({ tabId }, '1.3').then(() => {
      attached.add(tabId)
      // keep timers/rendering running although the tab is in the background
      chrome.debugger.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
    }).finally(() => attaching.delete(tabId))
    attaching.set(tabId, p)
  }
  await p
}
async function maybeDetach(tabId) {
  for (const s of clients.values()) if (s.tabSession.has(tabId)) return
  if (attached.delete(tabId)) chrome.debugger.detach({ tabId }).catch(() => {})
}
function dropClient(cid) {
  const s = clients.get(cid); if (!s) return
  clients.delete(cid)
  let changed = false
  for (const [tabId, c] of [...claims]) {
    if (c.cid === cid) { claims.delete(tabId); changed = true; maybeDetach(tabId) }
  }
  for (const tabId of s.tabSession.keys()) maybeDetach(tabId)
  if (changed) publishClaims()
}
async function virtualAttach(cid, t) {
  const sessionId = newSession(cid, t.tabId)
  send({ cid, method: 'Target.attachedToTarget', params: { sessionId, targetInfo: { ...info(t), attached: true }, waitingForDebugger: false } })
  return sessionId
}

// --- command handling ---------------------------------------------------------
async function onMessage(m) {
  if (m.ping || m.pong) return
  if (m.reload) return chrome.runtime.reload()
  if (m.helloClient && m.cid != null) { state(m.cid, m.helloClient.label); return }
  if (m.clientGone) return dropClient(m.cid)
  const { cid, label, id, method, params = {}, sessionId } = m
  const reply = (result) => send({ cid, id, result })
  const fail = (e) => send({ cid, id, error: { code: -32000, message: String(e?.message ?? e) } })
  const s = state(cid, label)
  try {
    if (sessionId) {
      const tabId = s.sessions.get(sessionId) ?? childTab.get(sessionId)
      if (tabId == null) throw new Error('unknown session ' + sessionId)
      acquireClaim(tabId, cid, s.label)
      if (method === 'Page.bringToFront') return reply({}) // never steal focus
      try {
        await ensureAttached(tabId)
        const target = s.sessions.has(sessionId) ? { tabId } : { tabId, sessionId }
        return reply(await chrome.debugger.sendCommand(target, method, params))
      } catch (e) {
        // a tab Chrome does not let us control (restricted page): answer enable-style calls so clients do not give up
        if (/Cannot access|Cannot attach|not allowed/i.test(String(e?.message)) && /\.(enable|setAutoAttach|runIfWaitingForDebugger)$/.test(method)) return reply({})
        throw e
      }
    }
    switch (method) {
      case 'Browser.getVersion':
        return reply({ protocolVersion: '1.3', product: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? 'Chrome', revision: '', userAgent: navigator.userAgent, jsVersion: '' })
      case 'Target.setDiscoverTargets':
        s.discover = params.discover
        reply({})
        if (s.discover) for (const t of await pageTargets()) send({ cid, method: 'Target.targetCreated', params: { targetInfo: info(t) } })
        return
      case 'Target.setAutoAttach':
        s.autoAttach = params.autoAttach
        reply({})
        // existing tabs are only discovered, not auto-attached: attach happens lazily when a client asks for one
        // (keeps the 'debugging' banner and CPU cost off the tabs nobody works on)
        return
      case 'Target.getTargets':
        return reply({ targetInfos: (await pageTargets()).map(info) })
      case 'Target.getTargetInfo': {
        const t = params.targetId ? await targetById(params.targetId) : (await pageTargets())[0]
        if (!t) throw new Error('no such target')
        return reply({ targetInfo: info(t) })
      }
      case 'Target.attachToTarget': {
        const t = await targetById(params.targetId); if (!t) throw new Error('no such target')
        acquireClaim(t.tabId, cid, s.label, t)
        const sid = newSession(cid, t.tabId)
        reply({ sessionId: sid })
        return
      }
      case 'Target.detachFromTarget': {
        const tabId = s.sessions.get(params.sessionId)
        if (tabId != null) {
          s.sessions.delete(params.sessionId)
          s.tabSession.delete(tabId)
          releaseClaim(tabId, cid)
          maybeDetach(tabId)
        }
        return reply({})
      }
      case 'Target.createTarget': {
        const tab = await chrome.tabs.create({ url: params.url || 'about:blank', active: false })
        acquireClaim(tab.id, cid, s.label, { url: params.url || 'about:blank' })
        const t = await targetForTab(tab.id)
        if (!t) { releaseClaim(tab.id, cid); throw new Error('tab did not appear') }
        acquireClaim(tab.id, cid, s.label, t)
        reply({ targetId: t.id })
        return
      }
      case 'Target.closeTarget': {
        const t = await targetById(params.targetId); if (!t) throw new Error('no such target')
        acquireClaim(t.tabId, cid, s.label, t)
        await chrome.tabs.remove(t.tabId)
        releaseClaim(t.tabId)
        return reply({ success: true })
      }
      case 'Target.activateTarget': return reply({}) // background only: never switch the user's tab
      case 'Target.getBrowserContexts': return reply({ browserContextIds: [] })
      case 'Target.createBrowserContext': return reply({ browserContextId: 'default' })
      default:
        log('browser-level method not handled, answering {}:', method)
        return reply({})
    }
  } catch (e) { fail(e) }
}

// --- events: debugger -> clients ----------------------------------------------
chrome.debugger.onEvent.addListener((source, method, params) => {
  const tabId = source.tabId; if (tabId == null) return
  if (method === 'Target.attachedToTarget' && params?.sessionId) childTab.set(params.sessionId, tabId)
  for (const [cid, s] of clients) {
    const top = s.tabSession.get(tabId); if (!top) continue
    send({ cid, method, params, sessionId: source.sessionId ?? top })
  }
})
chrome.debugger.onDetach.addListener((source, reason) => {
  const tabId = source.tabId; attached.delete(tabId)
  releaseClaim(tabId)
  for (const [cid, s] of clients) {
    const top = s.tabSession.get(tabId); if (!top) continue
    send({ cid, method: 'Target.detachedFromTarget', params: { sessionId: top, reason } })
    s.sessions.delete(top); s.tabSession.delete(tabId)
  }
})

// --- events: tabs -> clients --------------------------------------------------
chrome.tabs.onCreated.addListener(async (tab) => {
  scheduleTabCount()
  const t = await targetForTab(tab.id); if (!t) return
  known.set(t.tabId, t.id)
  const owner = claims.get(tab.id)?.cid ?? null
  for (const [cid, s] of clients) {
    if (s.discover) send({ cid, method: 'Target.targetCreated', params: { targetInfo: info(t) } })
    // Never auto-attach another agent to a tab claimed by a different client.
    if (s.autoAttach && (owner == null || owner === cid)) await virtualAttach(cid, t)
  }
})
chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  if (!change.url && !change.title) return
  const t = await targetForTab(tabId, 2); if (!t) return
  known.set(t.tabId, t.id)
  const c = claims.get(tabId)
  if (c && (change.url || change.title)) {
    if (t.title) c.title = t.title
    if (t.url) c.url = t.url
    publishClaims()
  }
  for (const [cid, s] of clients) if (s.discover) send({ cid, method: 'Target.targetInfoChanged', params: { targetInfo: info(t) } })
})
chrome.tabs.onRemoved.addListener((tabId) => {
  scheduleTabCount()
  attached.delete(tabId)
  releaseClaim(tabId)
  for (const [cid, s] of clients) {
    const top = s.tabSession.get(tabId)
    if (top) { s.sessions.delete(top); s.tabSession.delete(tabId) }
    const targetId = known.get(tabId)
    if (s.discover && targetId) send({ cid, method: 'Target.targetDestroyed', params: { targetId } })
  }
  known.delete(tabId)
})
setInterval(async () => { for (const t of await pageTargets().catch(() => [])) known.set(t.tabId, t.id) }, 5000)
