// Taskdesk Chrome Bridge: emulates a browser-level CDP endpoint on top of chrome.debugger.
// Protocol with bridge.mjs: {cid, id, method, params, sessionId} in; {cid, id, result|error} and
// {cid, method, params, sessionId} (events) or {broadcast:true,...} out. Several clients (cid) at once.
import { CONFIG } from './config.js'

let ws = null
let reconnectTimer = null
const clients = new Map() // cid -> {discover, autoAttach, sessions: Map<sessionId, tabId>, tabSession: Map<tabId, sessionId>}
const attached = new Set() // tabIds the debugger is attached to
const childTab = new Map() // child (oopif) sessionId -> tabId
const log = (...a) => console.log('[taskdesk-bridge]', ...a)

function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)) }
function state(cid) {
  if (!clients.has(cid)) clients.set(cid, { discover: false, autoAttach: false, sessions: new Map(), tabSession: new Map() })
  return clients.get(cid)
}

// --- connection ---------------------------------------------------------------
function connect() {
  clearTimeout(reconnectTimer)
  if (ws && ws.readyState <= 1) return
  try { ws = new WebSocket(`${CONFIG.server}/ext?token=${CONFIG.token}`) } catch (e) { return retry() }
  ws.onopen = () => {
    log('connected')
    send({ hello: { version: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? 'Chrome', userAgent: navigator.userAgent } })
  }
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data) } catch { return } onMessage(m) }
  ws.onclose = () => { log('closed'); ws = null; for (const cid of [...clients.keys()]) dropClient(cid); retry() }
  ws.onerror = () => {}
}
function retry() { clearTimeout(reconnectTimer); reconnectTimer = setTimeout(connect, 3000) }
setInterval(() => send({ ping: 1 }), 20000) // keeps the service worker alive while connected
chrome.alarms.create('reconnect', { periodInMinutes: 0.5 })
chrome.alarms.onAlarm.addListener(() => connect())
chrome.runtime.onStartup.addListener(connect)
chrome.runtime.onInstalled.addListener(connect)
connect()

// --- targets --------------------------------------------------------------------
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

function newSession(cid, tabId) {
  const s = state(cid)
  const existing = s.tabSession.get(tabId)
  if (existing) return existing
  const sessionId = `c${cid}t${tabId}`
  s.sessions.set(sessionId, tabId); s.tabSession.set(tabId, sessionId)
  return sessionId
}
async function ensureAttached(tabId) {
  if (attached.has(tabId)) return
  await chrome.debugger.attach({ tabId }, '1.3')
  attached.add(tabId)
  // keep timers/rendering running although the tab is in the background
  chrome.debugger.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
}
async function maybeDetach(tabId) {
  for (const s of clients.values()) if (s.tabSession.has(tabId)) return
  if (attached.delete(tabId)) chrome.debugger.detach({ tabId }).catch(() => {})
}
function dropClient(cid) {
  const s = clients.get(cid); if (!s) return
  clients.delete(cid)
  for (const tabId of s.tabSession.keys()) maybeDetach(tabId)
}
async function virtualAttach(cid, t) {
  const sessionId = newSession(cid, t.tabId)
  send({ cid, method: 'Target.attachedToTarget', params: { sessionId, targetInfo: { ...info(t), attached: true }, waitingForDebugger: false } })
  return sessionId
}

// --- command handling ----------------------------------------------------------------
async function onMessage(m) {
  if (m.ping) return
  if (m.reload) return chrome.runtime.reload()
  if (m.clientGone) return dropClient(m.cid)
  const { cid, id, method, params = {}, sessionId } = m
  const reply = (result) => send({ cid, id, result })
  const fail = (e) => send({ cid, id, error: { code: -32000, message: String(e?.message ?? e) } })
  const s = state(cid)
  try {
    if (sessionId) {
      const tabId = s.sessions.get(sessionId) ?? childTab.get(sessionId)
      if (tabId == null) throw new Error('unknown session ' + sessionId)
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
        const sid = newSession(cid, t.tabId)
        reply({ sessionId: sid })
        return
      }
      case 'Target.detachFromTarget': {
        const tabId = s.sessions.get(params.sessionId)
        if (tabId != null) { s.sessions.delete(params.sessionId); s.tabSession.delete(tabId); maybeDetach(tabId) }
        return reply({})
      }
      case 'Target.createTarget': {
        const tab = await chrome.tabs.create({ url: params.url || 'about:blank', active: false })
        const t = await targetForTab(tab.id)
        if (!t) throw new Error('tab did not appear')
        reply({ targetId: t.id })
        return
      }
      case 'Target.closeTarget': {
        const t = await targetById(params.targetId); if (!t) throw new Error('no such target')
        await chrome.tabs.remove(t.tabId)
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

// --- events: debugger -> clients --------------------------------------------------------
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
  for (const [cid, s] of clients) {
    const top = s.tabSession.get(tabId); if (!top) continue
    send({ cid, method: 'Target.detachedFromTarget', params: { sessionId: top, reason } })
    s.sessions.delete(top); s.tabSession.delete(tabId)
  }
})

// --- events: tabs -> clients ------------------------------------------------------------------
chrome.tabs.onCreated.addListener(async (tab) => {
  const t = await targetForTab(tab.id); if (!t) return
  for (const [cid, s] of clients) {
    if (s.discover) send({ cid, method: 'Target.targetCreated', params: { targetInfo: info(t) } })
    if (s.autoAttach) await virtualAttach(cid, t)
  }
})
chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  if (!change.url && !change.title) return
  const t = await targetForTab(tabId, 2); if (!t) return
  for (const [cid, s] of clients) if (s.discover) send({ cid, method: 'Target.targetInfoChanged', params: { targetInfo: info(t) } })
})
const known = new Map() // tabId -> targetId, for destroyed events
chrome.tabs.onRemoved.addListener((tabId) => {
  attached.delete(tabId)
  for (const [cid, s] of clients) {
    const top = s.tabSession.get(tabId)
    if (top) { s.sessions.delete(top); s.tabSession.delete(tabId) }
    const targetId = known.get(tabId)
    if (s.discover && targetId) send({ cid, method: 'Target.targetDestroyed', params: { targetId } })
  }
  known.delete(tabId)
})
setInterval(async () => { for (const t of await pageTargets()) known.set(t.tabId, t.id) }, 5000)
