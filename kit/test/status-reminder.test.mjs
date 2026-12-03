// The status-reminder hook (hooks/status-reminder.mjs): stale status page, merged PRs still "In progress".
// Run: node --test test/*.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { findings, prsOf } from '../hooks/status-reminder.mjs'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'status-reminder.mjs')
const NOW = Date.parse('2026-11-15T15:00:00Z')
const minAgo = m => new Date(NOW - m * 60000).toISOString()
const open = () => 'OPEN'

test('fresh status: nothing to say', () => {
  assert.deepEqual(findings({ updatedAt: minAgo(3), inProgress: [{ title: 'Agent: fix login' }] }, { now: NOW, state: open }), [])
})

test('stale status with items in progress: reminder', () => {
  const f = findings({ updatedAt: minAgo(45), inProgress: [{ title: 'Agent: fix login' }, 'Agent: docs'] }, { now: NOW, state: open })
  assert.equal(f.length, 1)
  assert.match(f[0], /45 minutes ago while 2 item\(s\) are "In progress"/)
})

test('stale but nothing in progress: nothing to say', () => {
  assert.deepEqual(findings({ updatedAt: minAgo(120), inProgress: [], nextUp: ['x'] }, { now: NOW, state: open }), [])
})

test('merged or closed PR still in progress is flagged, open ones are not', () => {
  const seen = []
  const state = pr => (seen.push(pr), { 742: 'MERGED', 12: 'CLOSED', 99: 'OPEN' })[pr.n]
  const status = {
    updatedAt: minAgo(2),
    repos: ['owner/app'],
    inProgress: [{ title: '#742 fix 1: spend limits' }, { title: 'Docs', pr: 12, repo: 'owner/docs' }, { title: 'Open one (#99)' }, { title: 'No PR here, issue 5' }],
  }
  const f = findings(status, { now: NOW, state })
  assert.equal(f.length, 2, f.join('\n'))
  assert.match(f[0], /"#742 fix 1: spend limits" is still "In progress", but PR #742 \(owner\/app\) is merged/)
  assert.match(f[1], /PR #12 \(owner\/docs\) is closed/)
  assert.deepEqual(seen.map(p => p.n), [742, 12, 99])
})

test('gh missing or failing: PR check skipped silently', () => {
  assert.deepEqual(findings({ updatedAt: minAgo(1), inProgress: [{ title: '#742 x' }] }, { now: NOW, state: () => undefined }), [])
})

test('PR numbers: pr field and #n in the title, not other hashes', () => {
  assert.deepEqual(prsOf({ title: 'Fix #5 and (#6)', pr: 5 }, []).map(p => p.n), [5, 6])
  assert.deepEqual(prsOf({ title: 'color#fff, C#' }), [])
})

// End to end: the script with a temp claude-kit home, a fake gh and a transcript.
function sandbox({ updatedMin, inProgress, gh = 'echo OPEN', transcript = 'ran claude-kit status move progress 1 check' }) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ckstat-')))
  const kitHome = path.join(root, 'kit')
  const dir = path.join(root, 'coord')
  fs.mkdirSync(kitHome, { recursive: true })
  fs.mkdirSync(dir, { recursive: true })
  fs.mkdirSync(path.join(root, 'bin'))
  fs.writeFileSync(path.join(kitHome, 'config.json'), JSON.stringify({ coordinator: true, coordinatorDir: dir }))
  fs.writeFileSync(path.join(dir, 'STATUS.json'), JSON.stringify({ updatedAt: new Date(Date.now() - updatedMin * 60000).toISOString(), inProgress }))
  fs.writeFileSync(path.join(root, 'bin', 'gh'), `#!/bin/sh\n${gh}\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(root, 'transcript.jsonl'), transcript)
  const env = { ...process.env, CLAUDE_KIT_HOME: kitHome, PATH: `${path.join(root, 'bin')}:/usr/bin:/bin` }
  const run = extra =>
    spawnSync(process.execPath, [SCRIPT], {
      input: JSON.stringify({ hook_event_name: 'Stop', transcript_path: path.join(root, 'transcript.jsonl'), cwd: root, ...extra }),
      encoding: 'utf8',
      env,
    })
  return { run, done: () => fs.rmSync(root, { recursive: true, force: true }) }
}

test('hook: stale on Stop → exit 2 with the reminder for Claude; not twice in a row', () => {
  const s = sandbox({ updatedMin: 30, inProgress: [{ title: 'Agent: fix login' }] })
  let r = s.run()
  assert.equal(r.status, 2)
  assert.match(r.stderr, /status page is out of date/)
  assert.match(r.stderr, /claude-kit status/)
  r = s.run({ stop_hook_active: true })
  assert.equal(r.status, 0)
  assert.equal(r.stderr, '')
  s.done()
})

test('hook: on UserPromptSubmit the reminder goes to stdout, exit 0', () => {
  const s = sandbox({ updatedMin: 30, inProgress: [{ title: 'Agent: fix login' }] })
  const r = s.run({ hook_event_name: 'UserPromptSubmit' })
  assert.equal(r.status, 0)
  assert.match(r.stdout, /status page is out of date/)
  s.done()
})

test('hook: fresh status with a merged PR in progress (fake gh) → reminder', () => {
  const s = sandbox({ updatedMin: 1, inProgress: [{ title: '#742 fix 1' }], gh: 'echo MERGED' })
  const r = s.run()
  assert.equal(r.status, 2)
  assert.match(r.stderr, /PR #742 is merged/)
  s.done()
})

test('hook: fresh status, open PR → silent', () => {
  const s = sandbox({ updatedMin: 1, inProgress: [{ title: '#742 fix 1' }] })
  const r = s.run()
  assert.equal(r.status, 0)
  assert.equal(r.stderr + r.stdout, '')
  s.done()
})

test('hook: not a coordinator session (transcript never used the status page) → silent', () => {
  const s = sandbox({ updatedMin: 30, inProgress: [{ title: 'x' }], transcript: 'just a normal session' })
  assert.equal(s.run().status, 0)
  s.done()
})

test('hook: no STATUS.json or bad input → silent', () => {
  const r = spawnSync(process.execPath, [SCRIPT], { input: 'nope', encoding: 'utf8' })
  assert.equal(r.status, 0)
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ckstat-'))
  const r2 = spawnSync(process.execPath, [SCRIPT], { input: '{"hook_event_name":"Stop"}', encoding: 'utf8', env: { ...process.env, CLAUDE_KIT_HOME: root } })
  assert.equal(r2.status, 0)
  fs.rmSync(root, { recursive: true, force: true })
})
