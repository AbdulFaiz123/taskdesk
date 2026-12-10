// The glue of the nightly beta (scripts/release-gh.mjs planNightly) against a fake `gh`: answers come from a fixture of
// API paths (already in the shape the --jq filters give), so the skip paths run end to end without GitHub.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'fake-gh-'))
const fixture = join(dir, 'fixture.json')
// The fake gh: the last argument is the API path; an array answers as JSON lines (what --jq gives), else one JSON value.
writeFileSync(join(dir, 'gh'), `#!/usr/bin/env node
const f = JSON.parse(require('fs').readFileSync(process.env.FAKE_GH_FIXTURE, 'utf8'))
const path = process.argv[process.argv.length - 1]
if (!(path in f)) { process.stderr.write('gh: Not Found (HTTP 404) ' + path); process.exit(1) }
const v = f[path]
process.stdout.write(Array.isArray(v) ? v.map((x) => JSON.stringify(x)).join('\\n') + '\\n' : JSON.stringify(v))
`)
chmodSync(join(dir, 'gh'), 0o755)
process.env.PATH = `${dir}:${process.env.PATH}`
process.env.FAKE_GH_FIXTURE = fixture
process.env.GITHUB_REPOSITORY = 'acme/app'
process.env.RELEASE_BRANCH = 'master'
const { planNightly } = await import('./release-gh.mjs')
test.after(() => rmSync(dir, { recursive: true, force: true }))

const R = 'repos/acme/app'
const sha = (c) => c.repeat(40)
const hoursAgo = (h) => new Date(Date.now() - h * 36e5).toISOString()
/** A repository with a beta on A, a newer commit B and the iPhone build of the beta on A. */
function repo({ beta = true, betaHours = 30, regressions = [], desktopRuns = [{ status: 'in_progress', conclusion: null }] } = {}) {
  const refs = [
    { ref: 'refs/tags/v0.3.2', sha: sha('a'), type: 'commit' },
    { ref: 'refs/tags/ios-b2100', sha: sha('a'), type: 'commit' },
    ...(beta ? [{ ref: 'refs/tags/v0.3.3-beta.1', sha: sha('a'), type: 'commit' }] : []),
  ]
  const f = {
    [`${R}/git/matching-refs/tags/?per_page=100`]: refs,
    [`${R}/commits/master`]: [{ sha: sha('b'), date: hoursAgo(1), subject: 'B' }],
    [`${R}/commits?sha=master&per_page=100`]: [{ sha: sha('b'), date: hoursAgo(1), subject: 'B' }, { sha: sha('a'), date: hoursAgo(40), subject: 'A' }],
    [`${R}/issues?labels=regression&state=open&per_page=100`]: regressions,
    [`${R}/releases/tags/v0.3.3-beta.1`]: { published_at: hoursAgo(betaHours), assets: [] },
    [`${R}/actions/workflows/desktop-release.yml/runs?head_sha=${sha('b')}&per_page=5`]: desktopRuns,
  }
  writeFileSync(fixture, JSON.stringify(f))
}

test('a night with a beta less than 20 h old makes none, and retries that beta\'s iPhone build', async () => {
  repo({ betaHours: 5 })
  const p = await planNightly()
  assert.match(p.skip, /only 5 h old/)
  assert.equal(p.ios.build, 2100)
  assert.equal(p.since, 'v0.3.3-beta.1')
})

test('an open regression skips the night', async () => {
  repo({ regressions: [{ number: 7, title: 'x', url: '', createdAt: hoursAgo(2) }] })
  assert.match((await planNightly()).skip, /regression.*#7/)
})

test('the newest commit\'s desktop build still runs and nothing older is new: skip, with the reason', async () => {
  repo()
  const p = await planNightly()
  assert.match(p.skip, /no commit since the last beta has a complete desktop build.*running/)
})

test('with no beta tag yet a skipped night submits nothing (never the stable\'s iPhone build)', async () => {
  repo({ beta: false })
  const p = await planNightly()
  assert.ok(p.skip)
  assert.equal(p.ios, null)
})
