// Taskdesk Chrome bridge (standalone server for manual use; Taskdesk itself embeds server/chromebridge.ts).
// Clients (chrome-devtools-mcp, puppeteer, cdp.mjs) speak normal CDP to 127.0.0.1:9333.
// The Chrome extension on the computer connects out to EXT_PORT with a token and emulates a browser-level CDP endpoint.
// Several clients (agents) can be connected at once; each gets its own client id (cid) and per-tab claims.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { WebSocketServer } from 'ws'

const CLIENT_PORT = Number(process.env.BRIDGE_CLIENT_PORT ?? 9333)
const EXT_PORT = Number(process.env.BRIDGE_EXT_PORT ?? 5710)
const DIR = path.join(os.homedir(), '.config', 'taskdesk-chrome')
const TOKEN_FILE = path.join(DIR, 'token')
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
if (!fs.existsSync(TOKEN_FILE)) fs.writeFileSync(TOKEN_FILE, crypto.randomBytes(24).toString('hex'), { mode: 0o600 })
const TOKEN = fs.readFileSync(TOKEN_FILE, 'utf8').trim()

let ext = null // the extension's websocket
let extInfo = { version: 'Chrome/unknown', userAgent: '', extensionVersion: '', tabCount: null }
let extClaims = []
const clients = new Map() // cid -> { ws, label }
let nextCid = 1
const log = (...a) => console.log(new Date().toISOString(), ...a)

// --- extension side ---------------------------------------------------------
const PKG_NONCE = path.join(DIR, 'pkg-nonce'), PKG = path.join(DIR, 'pkg.tgz')
const extServer = http.createServer((req, res) => {
  const m = req.url.match(/^\/pkg\/([0-9a-f]{32})$/)
  if (m && fs.existsSync(PKG_NONCE) && fs.readFileSync(PKG_NONCE, 'utf8').trim() === m[1] && fs.existsSync(PKG)) {
    fs.unlinkSync(PKG_NONCE); res.setHeader('content-type', 'application/gzip'); return res.end(fs.readFileSync(PKG))
  }
  res.writeHead(404).end()
})
const extWss = new WebSocketServer({ noServer: true })
extServer.on('upgrade', (req, sock, head) => {
  const u = new URL(req.url, 'http://x')
  const given = Buffer.from(u.searchParams.get('token') ?? '')
  const want = Buffer.from(TOKEN)
  if ((u.pathname !== '/ext' && u.pathname !== '/chromebridge') || given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    sock.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return sock.destroy()
  }
  extWss.handleUpgrade(req, sock, head, (ws) => onExt(ws))
})
function onExt(ws) {
  if (ext && ext.readyState === 1) ext.close(4000, 'replaced')
  ext = ws
  log('extension connected')
  ws.on('message', (data) => {
    let m; try { m = JSON.parse(data) } catch { return }
    if (m.ping) { ws.send(JSON.stringify({ pong: 1 })); return }
    if (m.hello) { extInfo = { ...extInfo, ...m.hello }; return }
    if (typeof m.tabs === 'number') { extInfo.tabCount = m.tabs; return }
    if (Array.isArray(m.claims)) { extClaims = m.claims; return }
    if (m.cid != null) { clients.get(m.cid)?.ws.send(JSON.stringify(strip(m))); return }
    if (m.broadcast) for (const c of clients.values()) c.ws.send(JSON.stringify(strip(m)))
  })
  ws.on('close', () => { if (ext === ws) { ext = null; extClaims = [] } log('extension disconnected') })
  ws.on('ping', () => ws.pong())
}
const strip = ({ cid, broadcast, ...rest }) => rest

// --- client side ------------------------------------------------------------
const clientServer = http.createServer((req, res) => {
  const j = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)) }
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/json/version') {
    if (!ext) { res.writeHead(503); return res.end('extension not connected') }
    return j({
      Browser: extInfo.version, 'Protocol-Version': '1.3', 'User-Agent': extInfo.userAgent,
      webSocketDebuggerUrl: `ws://127.0.0.1:${CLIENT_PORT}/devtools/browser/relay`,
    })
  }
  if (u.pathname === '/reload') { ext?.send(JSON.stringify({ reload: true })); return j({ ok: Boolean(ext) }) }
  if (u.pathname === '/status') return j({ extension: Boolean(ext), clients: clients.size, tabCount: extInfo.tabCount, claims: extClaims })
  res.writeHead(404).end()
})
const clientWss = new WebSocketServer({ server: clientServer, path: '/devtools/browser/relay' })
clientWss.on('connection', (ws, req) => {
  const u = new URL(req.url ?? '/', 'http://x')
  const cid = nextCid++
  const label = u.searchParams.get('label') || u.searchParams.get('task') || `agent #${cid}`
  clients.set(cid, { ws, label })
  if (ext?.readyState === 1) ext.send(JSON.stringify({ cid, helloClient: { label } }))
  log('client', cid, 'connected', label)
  ws.on('message', (data) => {
    let m; try { m = JSON.parse(data) } catch { return }
    if (!ext || ext.readyState !== 1) return ws.send(JSON.stringify({ id: m.id, error: { code: -32000, message: 'Chrome extension not connected' } }))
    ext.send(JSON.stringify({ cid, label, ...m }))
  })
  ws.on('close', () => {
    clients.delete(cid)
    if (ext?.readyState === 1) ext.send(JSON.stringify({ cid, clientGone: true }))
    log('client', cid, 'gone')
  })
})

extServer.listen(EXT_PORT, '127.0.0.1', () => log('extension port', EXT_PORT))
clientServer.listen(CLIENT_PORT, '127.0.0.1', () => log('client port', CLIENT_PORT))
