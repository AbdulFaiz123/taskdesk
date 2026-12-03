#!/usr/bin/env node
// claude-kit merge-needs-green: a PreToolUse hook that stops a PR merge while its checks fail or still run.
// Branch protection needs a paid GitHub plan for private repos; this guards every agent's merge for free.
// Checked: `gh pr merge [<number|url|branch>] [-R owner/repo]` as a command, and the GitHub MCP tools
// `mcp__github*__merge_pull_request` (owner, repo, pullNumber). It asks `gh pr checks --json name,bucket`:
// a check in "fail" or "cancel" blocks, one in "pending" blocks (wait with `gh pr checks <n> --watch`).
// No checks, or gh cannot answer: the merge may run (the hook never blocks on its own error).
// A Mac build stands in for a slow macOS CI check that still runs: after the agent built and tested the PR's head commit
// on the person's Mac, it sets a commit status `mac-build/<check name>` = success on that commit (`MAC_BUILD` below).
// A check in "pending" with such a passing status no longer blocks; a failed check always blocks, and a new push needs
// a new Mac build (the status belongs to one commit).
// Turned on by a profile that lists "merge-needs-green" under "hooks" (profiles/team).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const AT = String.raw`(?:^|[;&|(\n]|\b(?:then|do|else)\s)\s*(?:(?:sudo|command|exec|nohup|env|timeout\s+\S+)\s+)*`
const MERGE = new RegExp(AT + String.raw`gh\s+pr\s+merge\b([^;&|\n]*)`)

/** The PR a tool call merges: { target, repo } (target '' = the current branch's PR), or null. */
export function mergeTarget(call) {
  const name = String(call?.tool_name ?? '')
  const input = call?.tool_input ?? {}
  if (/^mcp__github[^_]*__merge_pull_request$/.test(name)) {
    if (!input.owner || !input.repo || !input.pullNumber) return null
    return { target: String(input.pullNumber), repo: `${input.owner}/${input.repo}` }
  }
  if (name !== 'Bash') return null
  const m = MERGE.exec(String(input.command ?? ''))
  if (!m) return null
  const words = (m[1].match(/"[^"]*"|'[^']*'|\S+/g) ?? [])
  let target = ''
  let repo = null
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    if (w === '-R' || w === '--repo') { repo = words[++i] ?? null; continue }
    if (w.startsWith('--repo=')) { repo = w.slice(7); continue }
    if (/^-(t|b|F|A|-subject|-body|-body-file|-author-email|-match-head-commit)$/.test(w)) { i++; continue }
    if (w.startsWith('-')) continue
    if (!target) target = w.replace(/^['"]|['"]$/g, '')
  }
  return { target, repo }
}

/** The commit status context a Mac build sets for the CI check it stands in for. */
export const MAC_BUILD = 'mac-build/'

/** Why the merge must wait, or null: checks = [{ name, bucket }]. */
export function verdict(checks) {
  const bad = checks.filter((c) => c.bucket === 'fail' || c.bucket === 'cancel')
  if (bad.length) return `checks failed: ${bad.map((c) => c.name).join(', ')}. Fix them first; never merge red.`
  const onMac = new Set(checks.filter((c) => c.bucket === 'pass' && c.name.startsWith(MAC_BUILD)).map((c) => c.name.slice(MAC_BUILD.length)))
  const wait = checks.filter((c) => c.bucket === 'pending' && !onMac.has(c.name))
  if (wait.length) return `checks still run: ${wait.map((c) => c.name).join(', ')}. Wait with \`gh pr checks <n> --watch\`, then merge.`
  return null
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  let call = {}
  try { call = JSON.parse(fs.readFileSync(0, 'utf8') || '{}') } catch { process.exit(0) }
  const t = mergeTarget(call)
  if (!t) process.exit(0)
  const args = ['pr', 'checks', ...(t.target ? [t.target] : []), ...(t.repo ? ['--repo', t.repo] : []), '--json', 'name,bucket']
  const r = spawnSync('gh', args, { cwd: call.cwd || process.cwd(), encoding: 'utf8', timeout: 25_000 })
  let checks = []
  try { checks = JSON.parse(r.stdout || '[]') } catch { process.exit(0) }
  const why = Array.isArray(checks) ? verdict(checks) : null
  if (why) {
    process.stderr.write(`Blocked by claude-kit (merge-needs-green): PR ${t.target || '(current branch)'}: ${why}\n`)
    process.exit(2)
  }
  process.exit(0)
}
