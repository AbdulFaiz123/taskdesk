// First app login to an account (claude-kit use → the app opens at its sign-in page).
//
// The app makes the account's session folder (claude-code-sessions/<account>/<org>) only after the
// login, so the sync in `use` has nothing to copy into yet, and the app reads its session files only
// at start. Without this step the sidebar stays empty: the 10-minute sync job copies the sessions in
// later, but the running app does not see them until it starts again.
// `claude-kit use` starts this as a detached background process (so the app quitting cannot end it):
// it waits for the folder, syncs, and asks once whether to restart the app.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { quitApp, startApp } from './app.mjs'
import { sync } from './sync.mjs'
import { ask } from './watch.mjs'
import { BIN, CONFIG_DIR, HOME, NODE, tryRun } from './util.mjs'

export const SESSIONS = path.join(HOME, 'Library', 'Application Support', 'Claude', 'claude-code-sessions')
export const FIRST_LOGIN_LOG = path.join(CONFIG_DIR, 'first-login.log')
const WAIT_MIN = 30

const orgDirs = uuid => {
  try {
    return fs.readdirSync(path.join(SESSIONS, uuid), { withFileTypes: true }).filter(e => e.isDirectory())
  } catch {
    return []
  }
}

/** Starts `claude-kit _first-login` detached; its output goes to ~/.config/claude-kit/first-login.log. */
export function startFirstLoginWatch(uuid, email) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  const out = fs.openSync(FIRST_LOGIN_LOG, 'w')
  spawn(NODE, [BIN, '_first-login', uuid, email], { detached: true, stdio: ['ignore', out, out] }).unref()
  fs.closeSync(out)
}

/**
 * Waits for the account's session folder, syncs, and offers an app restart when the sync wrote anything.
 * Resolves with 'timeout', 'nothing', 'later' or 'restarted'. `io` is for tests.
 */
export async function afterFirstLogin(uuid, email, { waitMin = WAIT_MIN, io = {} } = {}) {
  const has = io.has ?? (() => orgDirs(uuid).length > 0)
  const sleep = io.sleep ?? (s => tryRun('sleep', [String(s)]))
  const doSync = io.sync ?? (() => sync({ apply: true }))
  const dialog = io.ask ?? ask
  const quit = io.quit ?? quitApp
  const start = io.start ?? startApp
  const say = io.say ?? (msg => console.log(`${new Date().toLocaleString('sv-SE')} ${msg}`))

  say(`waiting up to ${waitMin} min for the first app login as ${email}`)
  let waited = 0
  for (; !has(); waited += 5) {
    if (waited >= waitMin * 60) return say('no login seen; the sync job copies the sessions later, restart the app then'), 'timeout'
    sleep(5)
  }
  sleep(10) // let the app finish writing its new account folder
  const changes = doSync()
  say(`${changes.length} changes written`)
  if (!changes.length) return 'nothing'
  const button = await dialog(
    `Your sessions are now copied to ${email}. The Claude app shows them after a restart.\n\nRestart the Claude app now?`,
    ['Not now', 'Restart'],
  )
  if (!button) return say('restart declined; the sessions show at the next app start'), 'later'
  quit()
  if (!start()) say('! the Claude app did not start again; open it by hand')
  say('app restarted')
  return 'restarted'
}
