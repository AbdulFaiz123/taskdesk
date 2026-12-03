// merge-needs-green (hooks/merge-needs-green.mjs): which calls are merges, and when the checks block them.
// Run: node --test test/*.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergeTarget, verdict } from '../hooks/merge-needs-green.mjs'

const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } })

test('gh pr merge is found with its target and repo', () => {
  assert.deepEqual(mergeTarget(bash('gh pr merge 194 --squash --delete-branch')), { target: '194', repo: null })
  assert.deepEqual(mergeTarget(bash('cd x && gh pr merge --squash -R linedesk/taskdesk 12')), { target: '12', repo: 'linedesk/taskdesk' })
  assert.deepEqual(mergeTarget(bash('gh pr merge --squash')), { target: '', repo: null })
  assert.deepEqual(mergeTarget(bash('gh pr merge -t "a title" 7')), { target: '7', repo: null })
  assert.deepEqual(mergeTarget({ tool_name: 'mcp__github-acme__merge_pull_request', tool_input: { owner: 'o', repo: 'r', pullNumber: 5 } }), { target: '5', repo: 'o/r' })
})

test('other commands are not merges', () => {
  assert.equal(mergeTarget(bash('gh pr view 194')), null)
  assert.equal(mergeTarget(bash('echo "gh pr merge 1"')), null)
  assert.equal(mergeTarget(bash('git merge main')), null)
  assert.equal(mergeTarget({ tool_name: 'Read', tool_input: {} }), null)
})

test('failed or running checks block, green or none pass', () => {
  assert.match(verdict([{ name: 'test', bucket: 'fail' }, { name: 'scan', bucket: 'pass' }]), /failed: test/)
  assert.match(verdict([{ name: 'test', bucket: 'pending' }]), /still run: test/)
  assert.match(verdict([{ name: 'x', bucket: 'cancel' }]), /failed/)
  assert.equal(verdict([{ name: 'test', bucket: 'pass' }, { name: 'lint', bucket: 'skipping' }]), null)
  assert.equal(verdict([]), null)
})

test('a passing Mac build stands in for its pending CI check, never for a failed one', () => {
  const ios = { name: 'Build and screenshots', bucket: 'pending' }
  const mac = { name: 'mac-build/Build and screenshots', bucket: 'pass' }
  assert.equal(verdict([ios, mac, { name: 'Typecheck', bucket: 'pass' }]), null)
  assert.match(verdict([ios, mac, { name: 'Typecheck', bucket: 'pending' }]), /still run: Typecheck/)
  assert.match(verdict([{ ...ios, bucket: 'fail' }, mac]), /failed: Build and screenshots/)
  assert.match(verdict([ios, { ...mac, bucket: 'pending' }]), /still run: Build and screenshots/)
  assert.match(verdict([ios, { name: 'mac-build/Other', bucket: 'pass' }]), /still run: Build and screenshots/)
})
