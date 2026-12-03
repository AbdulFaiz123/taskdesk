// The no-docker-desktop hook (hooks/no-docker-desktop.mjs): what it blocks and what it lets through.
// Run: node --test test/*.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { check } from '../hooks/no-docker-desktop.mjs'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'no-docker-desktop.mjs')
const bash = command => ({ tool_name: 'Bash', tool_input: { command } })
const run = call => spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(call), encoding: 'utf8' })

test('blocks starting Docker Desktop', () => {
  for (const cmd of [
    'open -a Docker',
    'open -a Docker; for i in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 2; done',
    'open -a "Docker"',
    'open -ga Docker',
    'open -g -a Docker.app',
    'open -a "Docker Desktop"',
    'open -a /Applications/Docker.app',
    'open /Applications/Docker.app',
    'open -b com.docker.docker',
    'cd ~/x && open -a Docker && docker compose up -d',
    'docker info >/dev/null 2>&1 || open -a Docker',
    'timeout 150 docker desktop start 2>&1 | tail -3',
    'docker desktop start',
    'docker desktop restart',
    'docker context use desktop-linux',
    'brew services start colima',
    'if ! docker info; then open -a Docker; fi',
  ]) assert.ok(check(bash(cmd)).length, cmd)
})

test('lets ordinary calls through', () => {
  for (const cmd of [
    'colima start',
    'colima status || colima start',
    'colima stop',
    'docker compose up -d',
    'docker info',
    'docker context use colima',
    'docker desktop status',
    'open -a Safari',
    'open -a DockerHelper',
    "grep -rn 'open -a Docker' docs/",
    'echo "do not run open -a Docker"',
    'brew services list',
    'brew install colima',
  ]) assert.deepEqual(check(bash(cmd)), [], cmd)
  assert.deepEqual(check({ tool_name: 'Read', tool_input: { file_path: '/x' } }), [])
})

test('as a hook: exit 2 with a reason when blocked, 0 otherwise, 0 on bad input', () => {
  let r = run(bash('open -a Docker'))
  assert.equal(r.status, 2)
  assert.match(r.stderr, /Blocked by claude-kit \(no-docker-desktop\).*colima start/)
  r = run(bash('colima start'))
  assert.equal(r.status, 0, r.stderr)
  r = spawnSync(process.execPath, [SCRIPT], { input: 'not json', encoding: 'utf8' })
  assert.equal(r.status, 0)
})
