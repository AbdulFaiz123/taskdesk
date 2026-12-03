// Claude in Chrome login per account, so `claude-kit use` switches the Chrome extension as well.
//
// How the extension is signed in (version 1.0.107): its OAuth tokens live only in memory
// (chrome.storage.session). What lasts is the account it belongs to, `accountUuid` (plus tokenOrg,
// tokenScope, lastActiveOrgHint and, behind a flag, diskRefreshToken) in its storage on disk:
// Profile/Local Extension Settings/<id>, a LevelDB. When Chrome starts, the extension signs in again
// by itself (OAuth `prompt=none`, `login_hint=<accountUuid>`), with the claude.ai login that Chrome
// profile has (its claude.ai cookies). The Desktop app and Claude Code only pair with an extension
// signed in to their own account.
//
// So a switch, per Chrome profile, with Chrome quit: the profile's claude.ai cookies and the
// extension's account keys are saved for the account it leaves (Keychain service "claude-kit-chrome",
// one item per profile and account), the saved ones of the target are put in, and Chrome starts again
// with its last session. A target never used in that profile gets accountUuid only and no claude.ai
// login: log in to claude.ai in that profile once, and the extension signs in by itself.
// Before each change the profile's Cookies file and the extension storage are copied to
// ~/.claude/backups/claude-kit-chrome-<time>/ (last 5 kept); if a step fails, they are put back.
// Token and cookie values are never decrypted, printed or logged.
// When macOS blocks this process from Chrome's data (privacy: Full Disk Access / other apps' data, seen
// as EPERM or EACCES), the whole Chrome step is skipped: nothing is quit, a profile changed so far is put
// back, and the result says `blocked`.
import fs from 'node:fs'
import path from 'node:path'
import { hasSession, readCookies, writeCookies } from './cookies.mjs'
import { readDb, writeDb } from './leveldb.mjs'
import { keychainRead, keychainWrite } from './secrets.mjs'
import { CONFIG_DIR, HOME, readJson, tryRun } from './util.mjs'

export const EXTENSION = 'fcoeoabgfenejglbffodgkkbkcdhcgfn' // Claude in Chrome
const CHROME = process.env.CLAUDE_KIT_CHROME_DIR ?? path.join(HOME, 'Library', 'Application Support', 'Google', 'Chrome') // env: tests
/** Tests point at a fake Chrome folder; then the real Chrome app is never looked for, quit or started. */
const FAKE = Boolean(process.env.CLAUDE_KIT_CHROME_DIR)
const APP = 'Google Chrome'
const BACKUPS = path.join(HOME, '.claude', 'backups')
const SERVICE = 'claude-kit-chrome'
/** The extension's keys that say which account it is signed in to; saved and put back per account. */
const ACCOUNT_KEYS = ['accountUuid', 'tokenOrg', 'tokenScope', 'lastActiveOrgHint', 'diskRefreshToken']
/** Half-finished sign-in state of the account being left; removed on a switch. */
const DROP_KEYS = ['signInState', 'oauthState', 'codeVerifier', 'lastAuthFailureReason', 'oauthOrgSwitch']

const storageDir = dir => path.join(CHROME, dir, 'Local Extension Settings', EXTENSION)
const cookieDb = dir => path.join(CHROME, dir, 'Cookies')
const slot = (dir, uuid) => `${dir}:${uuid}`
const parse = s => {
  try {
    return JSON.parse(s)
  } catch {
    return undefined
  }
}

export const chromeInstalled = () => fs.existsSync(path.join(CHROME, 'Local State'))
const uid = String(process.getuid?.() ?? '')
export const chromeRunning = () => !FAKE && tryRun('pgrep', ['-x', ...(uid ? ['-u', uid] : []), APP]).ok

/** macOS (or file modes) keep this process out of Chrome's data; sqlite3 (cookies) reports it as text. */
export const isBlocked = err =>
  ['EPERM', 'EACCES', 'CHROME_BLOCKED'].includes(err?.code) || /operation not permitted|permission denied|authorization denied/i.test(err?.message ?? '')

/** Thrown when Chrome's data cannot be read or written for lack of access. */
export class ChromeBlockedError extends Error {
  constructor(cause) {
    super(`no access to Chrome's data (${cause?.code ?? 'EPERM'})`)
    this.code = 'CHROME_BLOCKED'
    this.cause = cause
  }
}

/** What to tell the user when Chrome's data is blocked. */
export const blockedHint = (account = '<account>') =>
  `Chrome: not switched. macOS blocks access to Chrome's data for this app. Give it access in System Settings › Privacy & Security › Full Disk Access (the app that runs claude-kit, e.g. Terminal or Claude), then run \`claude-kit use ${account}\` again.`

/** Profile folders the switch may touch: config `chromeProfiles` (folders or names), else all. */
const chosen = () => readJson(path.join(CONFIG_DIR, 'config.json'), {}).chromeProfiles ?? null

/**
 * Chrome profiles with Claude in Chrome: [{ dir, name, accountUuid (null: signed out), included, error }].
 * Reads the storage as it is on disk; while Chrome runs that may lag a few seconds behind.
 * Throws ChromeBlockedError when macOS blocks access to Chrome's data (Local State or a profile's storage).
 */
export function extensionProfiles() {
  if (!chromeInstalled()) return []
  let info
  try {
    info = readJson(path.join(CHROME, 'Local State'), {}).profile?.info_cache ?? {}
  } catch (err) {
    if (isBlocked(err)) throw new ChromeBlockedError(err)
    throw err
  }
  const only = chosen()
  return Object.entries(info)
    .filter(([dir]) => fs.existsSync(path.join(storageDir(dir), 'CURRENT')))
    .map(([dir, p]) => {
      const out = { dir, name: p.name ?? dir, accountUuid: null, included: !only || only.includes(dir) || only.includes(p.name) }
      try {
        out.accountUuid = parse(readDb(storageDir(dir)).values.get('accountUuid') ?? 'null') ?? null
      } catch (err) {
        if (isBlocked(err)) throw new ChromeBlockedError(err)
        out.error = err.message
      }
      return out
    })
}

export function quitChrome() {
  if (FAKE || !chromeRunning()) return true
  tryRun('osascript', ['-e', `quit app "${APP}"`])
  for (let i = 0; i < 120 && chromeRunning(); i++) tryRun('sleep', ['0.25'])
  return !chromeRunning()
}

/** Starts Chrome with the windows and tabs it had (also when it is set to open a new tab page). */
export const startChrome = () => (FAKE ? { ok: true } : tryRun('open', ['-a', APP, '--args', '--restore-last-session']))

const COOKIE_FILES = ['Cookies', 'Cookies-journal', 'Cookies-wal']

/** A new backup folder for this run (the last 5 are kept). */
function backupRoot() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const dst = path.join(BACKUPS, `claude-kit-chrome-${stamp}`)
  fs.mkdirSync(dst, { recursive: true, mode: 0o700 })
  const old = fs.readdirSync(BACKUPS).filter(n => n.startsWith('claude-kit-chrome-')).sort().slice(0, -5)
  for (const o of old) fs.rmSync(path.join(BACKUPS, o), { recursive: true, force: true })
  return dst
}

function backup(root, dir) {
  const to = path.join(root, dir)
  fs.mkdirSync(to, { recursive: true, mode: 0o700 })
  for (const f of COOKIE_FILES) if (fs.existsSync(path.join(CHROME, dir, f))) fs.copyFileSync(path.join(CHROME, dir, f), path.join(to, f))
  fs.cpSync(storageDir(dir), path.join(to, 'storage'), { recursive: true })
}

/** Puts a profile back as it was (the storage via a copy and a rename, so it is never missing). */
function restore(root, dir) {
  const from = path.join(root, dir)
  for (const f of COOKIE_FILES) {
    if (fs.existsSync(path.join(from, f))) fs.copyFileSync(path.join(from, f), path.join(CHROME, dir, f))
    else fs.rmSync(path.join(CHROME, dir, f), { force: true })
  }
  const tmp = `${storageDir(dir)}.claude-kit-restore`
  fs.rmSync(tmp, { recursive: true, force: true })
  fs.cpSync(path.join(from, 'storage'), tmp, { recursive: true })
  const old = `${storageDir(dir)}.claude-kit-old`
  fs.rmSync(old, { recursive: true, force: true })
  fs.renameSync(storageDir(dir), old)
  fs.renameSync(tmp, storageDir(dir))
  fs.rmSync(old, { recursive: true, force: true })
}

/** One profile, Chrome quit: save the login it has, put in the target's. Returns 'restored' or 'fresh'. */
export function switchProfile(dir, to) {
  if (!process.env.CLAUDE_KIT_CHROME_DIR && chromeRunning()) throw new Error('Chrome runs again')
  const db = readDb(storageDir(dir))
  const from = parse(db.values.get('accountUuid') ?? 'null')
  if (from) {
    const cookies = readCookies(cookieDb(dir))
    const ext = Object.fromEntries(ACCOUNT_KEYS.filter(k => db.values.has(k)).map(k => [k, db.values.get(k)]))
    // The claude.ai cookies are saved only when they hold a session and the extension's last sign-in
    // did not fail (then they may be another account's), so they never overwrite a good saved login.
    const trusted = hasSession(cookies) && !db.values.has('lastAuthFailureReason') && !db.values.has('signInState')
    const old = parse(keychainRead(SERVICE, slot(dir, from)) ?? 'null')
    keychainWrite(SERVICE, slot(dir, from), JSON.stringify({ ext, cookies: trusted ? cookies : (old?.cookies ?? null), savedAt: Date.now() }))
  }
  const saved = parse(keychainRead(SERVICE, slot(dir, to.accountUuid)) ?? 'null')
  const ext = saved?.ext ?? {
    accountUuid: JSON.stringify(to.accountUuid),
    ...(to.orgUuid && { tokenOrg: JSON.stringify({ hybrid: false, uuid: to.orgUuid }), lastActiveOrgHint: JSON.stringify(to.orgUuid) }),
  }
  const ops = [
    ...ACCOUNT_KEYS.map(key => ({ key, value: ext[key] ?? null })),
    ...DROP_KEYS.map(key => ({ key, value: null })),
  ].filter(({ key, value }) => (value === null ? db.values.has(key) : db.values.get(key) !== value))
  writeCookies(cookieDb(dir), saved?.cookies ?? null)
  writeDb(storageDir(dir), ops)
  const check = readDb(storageDir(dir)).values
  if (parse(check.get('accountUuid') ?? 'null') !== to.accountUuid) throw new Error('the new account did not read back')
  return saved?.cookies && hasSession(saved.cookies) ? 'restored' : 'fresh'
}

/**
 * Switches Claude in Chrome to `to` ({ accountUuid, orgUuid }) in every included profile whose
 * extension is signed in to another of `known` (the saved accounts' uuids; other accounts and signed-out
 * extensions are left alone). Quits Chrome for it and starts it again with its last session.
 * Returns { changed: [{ dir, name, how }], unchanged, unreadable, failed, notQuit, blocked }.
 * blocked: macOS denied access to Chrome's data; then no profile is changed (any change so far is put
 * back from the backup) and Chrome is not quit, or started again if it was.
 */
export function switchChrome(to, known) {
  const none = () => ({ changed: [], unchanged: [], unreadable: [], failed: [], blocked: true })
  const plan = () => {
    const all = extensionProfiles()
    const todo = all.filter(p => p.included && known.includes(p.accountUuid) && p.accountUuid !== to.accountUuid && !p.error)
    return {
      todo,
      result: {
        changed: [],
        unchanged: all.filter(p => p.accountUuid === to.accountUuid),
        unreadable: all.filter(p => p.included && p.error),
        failed: [],
      },
    }
  }
  // While Chrome runs, the storage on disk may be mid-write: decide on it, but plan again once it is quit.
  let todo, result
  try {
    ;({ todo, result } = plan())
  } catch (err) {
    if (isBlocked(err)) return none()
    throw err
  }
  if (!todo.length && !result.unreadable.length) return result
  const wasRunning = chromeRunning()
  if (!quitChrome()) return { ...result, notQuit: true }
  try {
    try {
      ;({ todo, result } = plan())
    } catch (err) {
      if (isBlocked(err)) return none()
      throw err
    }
    if (!todo.length) return result
    const root = backupRoot()
    for (const p of todo) {
      let saved = false
      try {
        backup(root, p.dir)
        saved = true
        result.changed.push({ ...p, how: switchProfile(p.dir, to) })
      } catch (err) {
        if (saved) restore(root, p.dir)
        if (!isBlocked(err)) {
          result.failed.push({ ...p, error: err.message.trim().split('\n')[0] })
          continue
        }
        // No access: put back every profile changed so far, so Chrome stays as it was.
        for (const c of result.changed) restore(root, c.dir)
        return none()
      }
    }
  } finally {
    if (wasRunning) startChrome()
  }
  return result
}

export const hasSavedChromeLogin = (dir, uuid) => keychainRead(SERVICE, slot(dir, uuid)) !== null
