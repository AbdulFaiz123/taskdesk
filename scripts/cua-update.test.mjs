import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickUpdate, newer } from './cua-update.mjs'

const now = Date.parse('2026-12-07T12:00:00Z')
const rel = (tag, daysAgo, extra = {}) => ({ tag_name: tag, published_at: new Date(now - daysAgo * 86400_000).toISOString(), ...extra })

test('newest stable release that is 3+ days old and newer than the installed one', () => {
  const list = [
    rel('cua-driver-rs-v0.73.3', 1), // too new
    rel('nightly-cua-driver-rs-v0.73.4-nightly.20261207.1', 5),
    rel('cua-driver-rs-v0.73.1', 4),
    rel('cua-driver-rs-v0.72.0', 6),
    rel('cua-driver-rs-v0.73.2', 5, { draft: true }),
    rel('agent-v9.9.9', 10),
  ]
  assert.equal(pickUpdate(list, '0.70.6', now), '0.73.1')
  // trycua flags every cua-driver-rs release as a prerelease on GitHub: the tag decides, not the flag.
  assert.equal(pickUpdate([rel('cua-driver-rs-v0.73.1', 4, { prerelease: true })], '0.70.6', now), '0.73.1')
  assert.equal(pickUpdate(list, '0.73.1', now), null)
  assert.equal(pickUpdate(list, 'garbage', now), null)
  assert.equal(pickUpdate(null, '0.70.6', now), null)
})

test('version order', () => {
  assert.equal(newer('0.10.0', '0.9.9'), true)
  assert.equal(newer('0.9.9', '0.10.0'), false)
  assert.equal(newer('1.0.0', '1.0.0'), false)
})
