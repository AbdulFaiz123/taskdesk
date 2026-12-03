// `claude-kit run`: args only a newly launched shared daemon accepts (cua-driver --grant) (lib/connectors.mjs).
// Run: node --test test/*.test.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { launchArgs } from '../lib/connectors.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'launch-'))
// A fake daemon CLI: `status` exits 0 once the marker file exists.
function cli(dir) {
  const bin = path.join(dir, 'fake-driver')
  fs.writeFileSync(bin, `#!/bin/sh\n[ -e "${dir}/up" ]\n`, { mode: 0o755 })
  return bin
}
const conn = command => ({ command, launchArgs: { check: ['status'], args: ['--grant', 'existing-profile'] } })

test('no launchArgs: nothing added', () => {
  assert.deepEqual(launchArgs('x', { command: 'true' }, process.env), [])
})

test('daemon already runs: grant left out', () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'up'), '')
  assert.deepEqual(launchArgs('x', conn(cli(dir)), process.env, { lockDir: path.join(dir, 'lock') }), [])
})

test('no daemon: the first session passes the grant', () => {
  const dir = tmp()
  assert.deepEqual(launchArgs('x', conn(cli(dir)), process.env, { lockDir: path.join(dir, 'lock') }), ['--grant', 'existing-profile'])
})

test('no daemon, another session launching: waits and leaves the grant out once it runs', () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'lock'))
  // launchArgs blocks the event loop, so the "other session" brings the daemon up from a shell.
  spawn('/bin/sh', ['-c', `sleep 0.5; touch "${dir}/up"`], { stdio: 'ignore', detached: true }).unref()
  const t = Date.now()
  assert.deepEqual(launchArgs('x', conn(cli(dir)), process.env, { lockDir: path.join(dir, 'lock'), waitMs: 5000 }), [])
  assert.ok(Date.now() - t >= 400)
})

test('no daemon, lock held but nothing comes up: grant after the wait', () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'lock'))
  assert.deepEqual(launchArgs('x', conn(cli(dir)), process.env, { lockDir: path.join(dir, 'lock'), waitMs: 300 }), ['--grant', 'existing-profile'])
})

test('stale lock from an earlier launch is taken over', () => {
  const dir = tmp()
  const lock = path.join(dir, 'lock')
  fs.mkdirSync(lock)
  const old = new Date(Date.now() - 60000)
  fs.utimesSync(lock, old, old)
  assert.deepEqual(launchArgs('x', conn(cli(dir)), process.env, { lockDir: lock, waitMs: 5000 }), ['--grant', 'existing-profile'])
})

test('start: the first session starts the daemon itself and adds nothing', () => {
  const dir = tmp()
  const c = { ...conn(cli(dir)), launchArgs: { ...conn('').launchArgs, start: ['/bin/sh', '-c', `touch "${dir}/up"`] } }
  assert.deepEqual(launchArgs('x', c, process.env, { lockDir: path.join(dir, 'lock'), waitMs: 2000 }), [])
  assert.ok(fs.existsSync(path.join(dir, 'up')))
})

test('start fails: the grant is passed as before', () => {
  const dir = tmp()
  const c = { ...conn(cli(dir)), launchArgs: { ...conn('').launchArgs, start: ['/bin/sh', '-c', 'exit 1'] } }
  assert.deepEqual(launchArgs('x', c, process.env, { lockDir: path.join(dir, 'lock'), waitMs: 300 }), ['--grant', 'existing-profile'])
})
