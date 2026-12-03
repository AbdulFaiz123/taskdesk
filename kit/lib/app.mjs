// Desktop app login per account, so `claude-kit use` switches the app as well, without a new login.
//
// The app's claude.ai login is its claude.ai/claude.com/anthropic.com cookies (App folder/Cookies,
// encrypted with the app's own Keychain key "Claude Safe Storage", the same for every account) plus
// three entries in App folder/config.json (oauth:tokenCache, oauth:tokenCacheV2, lastKnownAccountUuid).
// With the app quit, the login of the account being left is saved (Keychain service "claude-kit-app",
// one item per account uuid) and the saved login of the target is put in its place. An account that was never
// logged in to the app here gets an empty login: the app opens at its sign-in page, once.
// Before every change both files are copied to ~/.claude/backups/claude-kit-app-<time>/ (last 5 kept).
import fs from 'node:fs'
import path from 'node:path'
import { hasSession, readCookies, writeCookies } from './cookies.mjs'
import { keychainRead, keychainWrite } from './secrets.mjs'
import { CONFIG_DIR, HOME, readJson, tryRun, writeJson } from './util.mjs'

const APP = path.join(HOME, 'Library', 'Application Support', 'Claude')
const COOKIES = path.join(APP, 'Cookies')
const CONFIG = path.join(APP, 'config.json')
const BACKUPS = path.join(HOME, '.claude', 'backups')
const SERVICE = 'claude-kit-app'
const CONFIG_KEYS = ['oauth:tokenCache', 'oauth:tokenCacheV2', 'lastKnownAccountUuid']
// While it exists, hooks/focus-claude.sh does not open the app (a session ending as the app quits
// would otherwise start it again in the middle of a switch).
export const SWITCHING = path.join(CONFIG_DIR, 'app-switching')

export const appInstalled = () => fs.existsSync(COOKIES) && fs.existsSync(CONFIG)
export const appRunning = () => tryRun('pgrep', ['-x', 'Claude']).ok
/** Account uuid the app was last logged in to (null when logged out). */
export const appAccountUuid = () => readJson(CONFIG, {}).lastKnownAccountUuid ?? null
export const hasSavedLogin = accountUuid => keychainRead(SERVICE, accountUuid) !== null

// How long quitApp waits for the app to end. The app asks before it quits while Claude still works or
// background commands run ("Claude is still working": Quit anyway / Wait for Claude / Cancel). That is
// the normal case at the limit dialog (the grace notice and the 98% warning come mid-turn), so the wait
// covers the user's answer, and "Wait for Claude" until the turn ends. It used to be 20 seconds: the
// switch gave up while the question was still open, and the app then quit with nobody to start it again.
export const QUIT_WAIT_S = Number(process.env.CLAUDE_KIT_QUIT_WAIT_S) || 600
const ASKS_AFTER_S = 3

/**
 * Quits the app and waits until it has ended. Throws when it still runs after `waitS` (the user chose
 * Cancel, or macOS refused the Apple Event); the app then keeps running on its old login.
 * `io` is for tests: { running, send, sleep, say }.
 */
export function quitApp({ waitS = QUIT_WAIT_S, io = {} } = {}) {
  const running = io.running ?? appRunning
  const send = io.send ?? (() => tryRun('osascript', ['-e', 'quit app "Claude"']))
  const sleep = io.sleep ?? (s => tryRun('sleep', [String(s)]))
  const say = io.say ?? (msg => console.log(msg))
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  fs.writeFileSync(SWITCHING, '')
  if (!running()) return
  const r = send()
  if (!r.ok && /-1743|not authori[sz]ed|Not allowed/i.test(r.err ?? '')) {
    fs.rmSync(SWITCHING, { force: true })
    throw new Error(
      'macOS did not let claude-kit quit the Claude app (Automation permission). Allow it in System Settings › Privacy & Security › Automation (Terminal or node › Claude), then run the switch again.',
    )
  }
  let asked = false
  for (let waited = 0; running(); waited += 0.25) {
    if (waited >= waitS) {
      fs.rmSync(SWITCHING, { force: true })
      throw new Error(`The Claude app did not quit within ${Math.round(waitS / 60) || 1} min (Cancel in its quit question?); it stays on the old account. Run the switch again when it may quit.`)
    }
    if (!asked && waited >= ASKS_AFTER_S) {
      asked = true
      say('The Claude app asks before it quits (Claude is still working). Click "Quit anyway", or "Wait for Claude" to let the turn finish; the switch goes on by itself and starts the app again.')
    }
    sleep(0.25)
  }
}

/** Starts the app again; tries a few times, since `open` right after a quit can come too early. */
export function startApp({ io = {} } = {}) {
  const running = io.running ?? appRunning
  const open = io.open ?? (() => tryRun('open', ['-a', 'Claude']))
  const sleep = io.sleep ?? (s => tryRun('sleep', [String(s)]))
  try {
    for (let i = 0; i < 5; i++) {
      open()
      for (let j = 0; j < 12 && !running(); j++) sleep(0.25)
      if (running()) return true
    }
    return false
  } finally {
    fs.rmSync(SWITCHING, { force: true })
  }
}

/** The app's current claude.ai login: cookie rows as SQL literals plus the config entries. */
function readLogin() {
  const cfg = readJson(CONFIG, {})
  const config = Object.fromEntries(CONFIG_KEYS.filter(k => k in cfg).map(k => [k, cfg[k]]))
  return { ...readCookies(COOKIES), config }
}

/** Puts a login in place (null: no login, the app shows its sign-in page). The app must be quit. */
function writeLogin(login) {
  writeCookies(COOKIES, login)
  const cfg = readJson(CONFIG, {})
  for (const k of CONFIG_KEYS) delete cfg[k]
  Object.assign(cfg, login?.config ?? {})
  writeJson(CONFIG, cfg, { indent: 2, mode: 0o600 })
}

function backup() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const dst = path.join(BACKUPS, `claude-kit-app-${stamp}`)
  fs.mkdirSync(dst, { recursive: true, mode: 0o700 })
  for (const f of [COOKIES, CONFIG]) fs.copyFileSync(f, path.join(dst, path.basename(f)))
  const old = fs.readdirSync(BACKUPS).filter(n => n.startsWith('claude-kit-app-')).sort().slice(0, -5)
  for (const o of old) fs.rmSync(path.join(BACKUPS, o), { recursive: true, force: true })
  return dst
}

/**
 * Switches the app to the account `accountUuid`. The login the app has now is saved first, under its
 * own account. The app must be quit. Returns 'restored', or 'empty' when the target has no saved login.
 */
export function switchApp(accountUuid) {
  quitApp() // again, in case something started the app since
  const current = readLogin()
  const dst = backup()
  const from = current.config.lastKnownAccountUuid
  if (from && hasSession(current)) keychainWrite(SERVICE, from, JSON.stringify({ ...current, savedAt: Date.now() }))
  let target = null
  try {
    target = JSON.parse(keychainRead(SERVICE, accountUuid) ?? 'null')
  } catch {}
  try {
    writeLogin(target)
  } catch (err) {
    for (const f of [COOKIES, CONFIG]) fs.copyFileSync(path.join(dst, path.basename(f)), f)
    throw new Error(`Could not switch the app (${err.message.trim()}); the previous login was put back.`)
  }
  return target ? 'restored' : 'empty'
}
