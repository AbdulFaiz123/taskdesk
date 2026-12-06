// First app login (lib/first-login.mjs): waits for the new account folder, syncs, asks once to restart.
// Nothing real is quit, opened or synced: every effect goes through fakes, HOME is a temp folder.
// Run: node --test test/*.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ckfirst-')))
process.env.HOME = root
process.env.TASKDESK_KIT_HOME = path.join(root, 'kit')
const { afterFirstLogin } = await import('../lib/first-login.mjs')

function fakes({ appearsAfter = 0, changes = 3, button = 'Restart' } = {}) {
  const s = { checks: 0, synced: 0, asked: 0, quit: 0, started: 0, said: [] }
  return {
    s,
    io: {
      has: () => s.checks++ >= appearsAfter,
      sleep: () => {},
      sync: () => (s.synced++, Array(changes).fill('x')),
      ask: async () => (s.asked++, button),
      quit: () => s.quit++,
      start: () => (s.started++, true),
      say: m => s.said.push(m),
    },
  }
}

test('syncs once the folder appears, then restarts on click', async () => {
  const f = fakes({ appearsAfter: 3 })
  assert.equal(await afterFirstLogin('u', 'a@b.c', { io: f.io }), 'restarted')
  assert.deepEqual([f.s.synced, f.s.asked, f.s.quit, f.s.started], [1, 1, 1, 1])
})

test('"Not now" leaves the app running', async () => {
  const f = fakes({ button: null })
  assert.equal(await afterFirstLogin('u', 'a@b.c', { io: f.io }), 'later')
  assert.equal(f.s.quit, 0)
})

test('no dialog when the sync had nothing to copy', async () => {
  const f = fakes({ changes: 0 })
  assert.equal(await afterFirstLogin('u', 'a@b.c', { io: f.io }), 'nothing')
  assert.equal(f.s.asked, 0)
})

test('gives up when nobody logs in', async () => {
  const f = fakes({ appearsAfter: Infinity })
  assert.equal(await afterFirstLogin('u', 'a@b.c', { waitMin: 1, io: f.io }), 'timeout')
  assert.equal(f.s.synced, 0)
})
