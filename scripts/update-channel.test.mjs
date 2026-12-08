// The update channel (scripts/update-channel.sh) and update-mac.sh with it, against throwaway git repositories.
// update-mac.sh runs for real with stubs for uname, launchctl and the copy's install.sh, so nothing is installed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const SCRIPTS = path.dirname(new URL(import.meta.url).pathname)
const HELPER = path.join(SCRIPTS, 'update-channel.sh')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'td-channel-'))
const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { env: { ...process.env, ...GIT_ENV }, encoding: 'utf8' }).trim()

/** Runs a bash snippet with the helper sourced. */
function sh(script, env = {}) {
  const r = spawnSync('bash', ['-c', `set -euo pipefail; . "${HELPER}"; ${script}`], { env: { ...process.env, ...GIT_ENV, TASKDESK_UPDATE_CHANNEL: '', ...env }, encoding: 'utf8' })
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }
}

/** A repository with commits a, b, c on master (each writes a stub install.sh that logs its commit). */
function repo() {
  const dir = tmp()
  git(dir, 'init', '-q', '-b', 'master')
  const ids = {}
  for (const name of ['a', 'b', 'c']) {
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'scripts/install.sh'), `#!/bin/bash\necho "installed ${name}" >> "$HOME/installed.log"\n`, { mode: 0o755 })
    fs.writeFileSync(path.join(dir, name), name)
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', name)
    ids[name] = git(dir, 'rev-parse', 'HEAD')
  }
  return { dir, ids }
}

test('channel: environment, file, existing install, the repository default, else stable', () => {
  const d = tmp()
  const file = path.join(d, 'data/update-channel')
  const checkout = path.join(d, 'checkout')
  fs.mkdirSync(path.join(checkout, 'scripts'), { recursive: true })
  const ch = (existing, env) => sh(`td_update_channel "${file}" ${existing} "${checkout}"`, env)

  assert.equal(ch(0).out, 'stable')
  assert.equal(fs.readFileSync(file, 'utf8'), 'stable\n', 'the decision is kept')
  assert.equal(ch(1).out, 'stable', 'the file wins over an existing install')
  assert.equal(ch(0, { TASKDESK_UPDATE_CHANNEL: 'trunk' }).out, 'trunk', 'the environment wins over the file')
  assert.equal(fs.readFileSync(file, 'utf8'), 'stable\n', 'the environment is not written')

  fs.rmSync(file)
  assert.equal(ch(1).out, 'trunk', 'an install from before channels stays on trunk')
  assert.equal(fs.readFileSync(file, 'utf8'), 'trunk\n')

  fs.rmSync(file)
  fs.writeFileSync(path.join(checkout, 'scripts/update-channel.default'), 'trunk\n')
  assert.equal(ch(0).out, 'trunk', 'a local default file says trunk')

  fs.writeFileSync(file, 'nightly\n')
  const bad = ch(0)
  assert.equal(bad.code, 2)
  assert.match(bad.err, /Unknown update channel "nightly"/)
})

test('newest release: vX.Y.Z compared as numbers, no pre-releases', () => {
  const r = sh(`printf '%s\\n' v0.9.3 v0.10.0 v0.10.0-rc1 v1.0 vfoo v0.2.11 latest | td_newest_release`)
  assert.equal(r.out, 'v0.10.0')
  assert.equal(sh(`printf 'v1.0.0-rc1\\nfoo\\n' | td_newest_release`).out, '')
})

test('target: trunk, the newest release, never back, releases off the trunk refused', () => {
  const { dir, ids } = repo()
  const target = (ch, cur, trunk = ids.c) => sh(`g() { git -C "${dir}" "$@"; }; td_update_target g ${ch} "${cur}" ${trunk}`)

  assert.equal(target('trunk', ids.a).out, `${ids.c} trunk`)
  assert.equal(target('stable', ids.a).code, 4, 'no release yet')

  git(dir, 'tag', 'v0.1.0', ids.a)
  git(dir, 'tag', 'v0.2.0', ids.b)
  git(dir, 'tag', 'v0.3.0-rc1', ids.c)
  assert.equal(target('stable', ids.a).out, `${ids.b} v0.2.0`)
  assert.equal(target('stable', '').out, `${ids.b} v0.2.0`, 'a fresh clone')
  assert.equal(target('stable', ids.c).out, `${ids.c} v0.2.0`, 'from trunk to stable: stays on the newer running commit')

  git(dir, 'checkout', '-q', '-b', 'side', ids.a)
  fs.writeFileSync(path.join(dir, 'side'), 'x')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'side')
  git(dir, 'tag', 'v9.0.0')
  const off = target('stable', ids.a)
  assert.equal(off.code, 5)
  assert.match(off.err, /v9\.0\.0 is not on the trunk/)
})

/** Runs update-mac.sh against an origin repository, with stubs for the Mac-only commands. */
function updateMac(origin, home, env = {}) {
  const bin = path.join(home, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  fs.writeFileSync(path.join(bin, 'uname'), '#!/bin/sh\necho Darwin\n', { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'launchctl'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const r = spawnSync('bash', [path.join(SCRIPTS, 'update-mac.sh'), ...(env.ARGS ? [env.ARGS] : [])], {
    env: { ...process.env, ...GIT_ENV, HOME: home, PATH: `${bin}:${process.env.PATH}`, UPDATE_FROM: origin, TASKDESK_APP_DIR: path.join(home, '.taskdesk/app'), TASKDESK_UPDATE_CHANNEL: '', ...env },
    encoding: 'utf8',
  })
  const log = path.join(home, 'installed.log')
  return { code: r.status, out: r.stdout + r.stderr, installed: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] }
}

test('update-mac.sh: a new install follows releases, never goes back, and an older install stays on trunk', () => {
  const { dir: origin, ids } = repo()
  git(origin, 'tag', 'v0.1.0', ids.b)
  const home = tmp()
  const app = path.join(home, '.taskdesk/app')

  let r = updateMac(origin, home)
  assert.equal(r.code, 0, r.out)
  assert.equal(git(app, 'rev-parse', 'HEAD'), ids.b, 'stable: the release, not the newer trunk')
  assert.equal(fs.readFileSync(path.join(home, '.taskdesk/update-channel'), 'utf8'), 'stable\n')
  assert.deepEqual(r.installed, ['installed b'])

  // A new trunk commit without a release changes nothing.
  fs.writeFileSync(path.join(origin, 'd'), 'd')
  git(origin, 'add', '-A')
  git(origin, 'commit', '-q', '-m', 'd')
  r = updateMac(origin, home, { ARGS: '--auto', FORCE: '0' })
  assert.equal(r.code, 0, r.out)
  assert.equal(git(app, 'rev-parse', 'HEAD'), ids.b)

  // Switched to trunk: the newest commit. Back to stable: stays there until a newer release.
  r = updateMac(origin, home, { TASKDESK_UPDATE_CHANNEL: 'trunk' })
  assert.equal(r.code, 0, r.out)
  const d = git(origin, 'rev-parse', 'HEAD')
  assert.equal(git(app, 'rev-parse', 'HEAD'), d)
  git(origin, 'tag', 'v0.2.0', ids.c)
  r = updateMac(origin, home)
  assert.equal(r.code, 0, r.out)
  assert.equal(git(app, 'rev-parse', 'HEAD'), d, 'never back to the older release')

  // An install from before channels (a copy, no channel file) stays on trunk.
  fs.rmSync(path.join(home, '.taskdesk/update-channel'))
  fs.writeFileSync(path.join(origin, 'e'), 'e')
  git(origin, 'add', '-A')
  git(origin, 'commit', '-q', '-m', 'e')
  r = updateMac(origin, home)
  assert.equal(r.code, 0, r.out)
  assert.equal(git(app, 'rev-parse', 'HEAD'), git(origin, 'rev-parse', 'HEAD'))
  assert.equal(fs.readFileSync(path.join(home, '.taskdesk/update-channel'), 'utf8'), 'trunk\n')
})

test('update-mac.sh: a clone with an update-channel.default follows the trunk', () => {
  const { dir: origin, ids } = repo()
  fs.writeFileSync(path.join(origin, 'scripts/update-channel.default'), 'trunk\n')
  git(origin, 'add', '-A')
  git(origin, 'commit', '-q', '-m', 'private')
  git(origin, 'tag', 'v0.1.0', ids.a)
  const home = tmp()
  const r = updateMac(origin, home)
  assert.equal(r.code, 0, r.out)
  assert.equal(git(path.join(home, '.taskdesk/app'), 'rev-parse', 'HEAD'), git(origin, 'rev-parse', 'HEAD'))
  assert.equal(fs.readFileSync(path.join(home, '.taskdesk/update-channel'), 'utf8'), 'trunk\n')
})

test('update-mac.sh: a fresh public install before the first release takes the trunk', () => {
  const { dir: origin, ids } = repo()
  const home = tmp()
  const r = updateMac(origin, home)
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /No release \(vX\.Y\.Z tag\) yet: installing the trunk/)
  assert.equal(git(path.join(home, '.taskdesk/app'), 'rev-parse', 'HEAD'), ids.c)
})

test('update-mac.sh: one update at a time (a lock with the pid; a lock of a gone run is taken over)', async () => {
  const { dir: origin } = repo()
  const home = tmp()
  const lock = path.join(home, '.taskdesk/update.lock')
  fs.mkdirSync(lock, { recursive: true })
  // Another update holds the lock: the job's quiet run leaves it, a run by hand waits and then gives up.
  const other = spawn('sleep', ['60'])
  try {
    fs.writeFileSync(path.join(lock, 'pid'), `${other.pid}\n`)
    let r = updateMac(origin, home, { ARGS: '--auto', TASKDESK_UPDATE_CHANNEL: 'trunk' })
    assert.equal(r.code, 0, r.out)
    assert.deepEqual(r.installed, [])
    r = updateMac(origin, home, { TASKDESK_UPDATE_CHANNEL: 'trunk', TASKDESK_UPDATE_LOCK_WAIT: '2' })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /another update is running/)
    assert.deepEqual(r.installed, [])
    assert.equal(fs.readFileSync(path.join(lock, 'pid'), 'utf8').trim(), String(other.pid), 'the other run keeps its lock')
  } finally {
    // Reaped before the next run, else it would still count as running (a zombie answers kill -0).
    const gone = new Promise((resolve) => other.once('exit', resolve))
    other.kill()
    await gone
  }
  // Its run is gone: the next one takes the lock over, installs and leaves no lock behind.
  const r = updateMac(origin, home, { TASKDESK_UPDATE_CHANNEL: 'trunk' })
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(r.installed, ['installed c'])
  assert.equal(fs.existsSync(lock), false)
})
