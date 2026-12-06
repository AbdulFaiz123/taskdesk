// Account switch from the limit dialog (lib/watch.mjs, lib/app.mjs): the desktop switch runs in a
// Terminal window, quitApp waits for the app's own quit question, the app is started again, and old limit
// lines from copied session files no longer bring the dialog. Nothing here quits or opens a real app:
// every osascript/open/pgrep call goes through fakes, and HOME / TASKDESK_KIT_HOME are temp folders.
// Run: node --test test/*.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ckswitch-')))
process.env.HOME = root
process.env.TASKDESK_KIT_HOME = path.join(root, 'kit')
const app = await import('../lib/app.mjs')
const watch = await import('../lib/watch.mjs')

/** A fake app that keeps running for `polls` checks after the quit event (the quit question is open). */
function fakeApp({ polls = 0, sendErr = '', startsAfter = 0 } = {}) {
  const s = { running: true, left: polls, sent: 0, opened: 0, slept: 0, said: [], startsAfter }
  return {
    s,
    io: {
      running: () => {
        if (s.running && s.sent && s.left-- <= 0) s.running = false
        return s.running
      },
      send: () => {
        s.sent++
        return sendErr ? { ok: false, err: sendErr } : { ok: true, err: '' }
      },
      open: () => {
        s.opened++
        if (s.opened > s.startsAfter) {
          s.running = true
          s.sent = 0
        }
        return { ok: true }
      },
      sleep: () => s.slept++,
      say: m => s.said.push(m),
    },
  }
}

test('quitApp waits while the app asks before quitting ("Claude is still working"), then goes on', () => {
  const { s, io } = fakeApp({ polls: 200 }) // about 50 s until the user clicks "Quit anyway"
  app.quitApp({ waitS: 600, io })
  assert.equal(s.running, false)
  assert.equal(s.sent, 1)
  assert.equal(s.said.length, 1, 'tells the user once what to click')
  assert.match(s.said[0], /asks before it quits .*"Quit anyway"/)
  assert.ok(fs.existsSync(app.SWITCHING), 'focus hook stays quiet until the app is started again')
})

test('quitApp gives up only after the wait, and leaves no switching lock behind', () => {
  const { io } = fakeApp({ polls: 1e9 }) // Cancel: the app never quits
  assert.throws(() => app.quitApp({ waitS: 5, io }), /did not quit within 1 min .*stays on the old account/)
  assert.equal(fs.existsSync(app.SWITCHING), false)
})

test('quitApp: macOS refusing the Apple Event is named, not waited out', () => {
  const { s, io } = fakeApp({ sendErr: 'execution error: Not authorized to send Apple events to Claude. (-1743)' })
  assert.throws(() => app.quitApp({ waitS: 600, io }), /Automation permission/)
  assert.equal(s.slept, 0)
  assert.equal(fs.existsSync(app.SWITCHING), false)
})

test('quitApp: nothing to do when the app is not running', () => {
  const { s, io } = fakeApp()
  s.running = false
  app.quitApp({ io })
  assert.equal(s.sent, 0)
})

test('startApp tries again when the first open comes too early, and clears the lock', () => {
  let f = fakeApp({ startsAfter: 1 })
  f.s.running = false
  fs.writeFileSync(app.SWITCHING, '')
  assert.equal(app.startApp({ io: f.io }), true)
  assert.equal(f.s.opened, 2)
  assert.equal(fs.existsSync(app.SWITCHING), false)
  f = fakeApp({ startsAfter: 99 })
  f.s.running = false
  assert.equal(app.startApp({ io: f.io }), false, 'reported, so restartApp can say so')
  assert.equal(f.s.opened, 5)
})

test('the desktop switch runs in a Terminal window: a self-deleting script that logs its result', () => {
  const dir = path.join(root, 'term')
  const opened = []
  const r = watch.openSwitchTerminal("o'neil@example.com", { dir, open: f => (opened.push(f), { ok: true }) })
  assert.equal(r.ok, true)
  assert.equal(opened.length, 1)
  assert.match(path.basename(opened[0]), /^switch-\d+\.command$/)
  assert.equal(fs.statSync(opened[0]).mode & 0o777, 0o700)
  const text = fs.readFileSync(opened[0], 'utf8')
  assert.match(text, /^#!\/bin\/sh\n/)
  assert.match(text, / use 'o'\\''neil@example\.com'; echo "exit \$\?"; \} 2>&1 \| tee /)
  // Run it with a fake node: output, exit line, log, and the script is gone afterwards.
  const node = path.join(root, 'fake-node')
  fs.writeFileSync(node, '#!/bin/sh\necho "args: $*"\nexit ${FAKE_EXIT:-0}\n', { mode: 0o755 })
  const log = path.join(root, 'last-switch.log')
  for (const [code, end] of [['0', /Done\. You can close this window\./], ['4', /The switch did not finish/]]) {
    const file = path.join(root, `s${code}.command`)
    fs.writeFileSync(file, watch.switchScript('t@example.com', { node, bin: '/kit/bin/taskdesk', log }), { mode: 0o700 })
    const out = spawnSync('/bin/sh', [file], { encoding: 'utf8', env: { ...process.env, FAKE_EXIT: code } })
    assert.match(out.stdout, /args: \/kit\/bin\/taskdesk use t@example\.com/)
    assert.match(out.stdout, end)
    assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').pop(), `exit ${code}`)
    assert.equal(fs.existsSync(file), false, 'deletes itself')
  }
  // Terminal does not open: the file is not left behind.
  const bad = watch.openSwitchTerminal('t@example.com', { dir, open: () => ({ ok: false, err: 'no Terminal' }) })
  assert.equal(bad.ok, false)
  assert.equal(fs.existsSync(bad.file), false)
})

test('old limit lines (a session file copied in by sync) do not count', () => {
  const now = Date.parse('2026-11-15T20:00:00Z')
  assert.equal(watch.isStale({ timestamp: '2026-11-15T19:55:00Z' }, now), false)
  assert.equal(watch.isStale({ timestamp: '2026-11-15T04:32:12Z' }, now), true)
  assert.equal(watch.isStale({}, now), false, 'no timestamp: counts as new')
})

test('watcher, desktop limit: the click opens the switch in Terminal (fake osascript and open)', async () => {
  const bin = path.join(root, 'fakebin')
  fs.mkdirSync(bin, { recursive: true })
  const calls = path.join(root, 'calls.log')
  fs.writeFileSync(path.join(bin, 'osascript'), `#!/bin/sh\necho "osascript $*" >> '${calls}'\ncase "$*" in *"display dialog"*) echo "button returned:Switch to b@example.com, gave up:false";; esac\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'open'), `#!/bin/sh\necho "open $*" >> '${calls}'\n`, { mode: 0o755 })
  fs.mkdirSync(process.env.TASKDESK_KIT_HOME, { recursive: true })
  fs.writeFileSync(path.join(process.env.TASKDESK_KIT_HOME, 'accounts.json'), JSON.stringify({ active: 'a@example.com', accounts: [{ email: 'a@example.com' }, { email: 'b@example.com' }] }))
  const PATH = process.env.PATH
  process.env.PATH = `${bin}:${PATH}`
  try {
    assert.equal(await watch._onLimit('desktop', 'Hit the 5-hour limit'), 'shown')
  } finally {
    process.env.PATH = PATH
  }
  const log = fs.readFileSync(calls, 'utf8')
  assert.match(log, /display dialog .*Switch to b@example\.com\? A Terminal window runs the switch.*Quit anyway/s)
  const open = log.split('\n').find(l => l.startsWith('open '))
  assert.match(open, /^open -a Terminal .*\/switch-\d+\.command$/)
  assert.match(fs.readFileSync(open.split(' ').pop(), 'utf8'), / use 'b@example\.com'/)
  assert.doesNotMatch(log, /quit app/, 'the watcher itself quits nothing')
})

test.after(() => fs.rmSync(root, { recursive: true, force: true }))
