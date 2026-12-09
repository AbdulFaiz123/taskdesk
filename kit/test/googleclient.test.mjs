import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { builtinSecret, googleClient, GOOGLE_KEYS } from '../lib/googleclient.mjs'

// A Taskdesk Cloud server's file (made up values).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gclient-'))
const file = path.join(dir, 'google.json')
const cloud = { phone: '100-phone.apps.googleusercontent.com', desktop: { id: '100-desk.apps.googleusercontent.com', secret: 'GOCSPX-example' } }
fs.writeFileSync(file, JSON.stringify(cloud))
const on = { TASKDESK_OAUTH_DIR: dir }
const none = () => null

test('no Google client of Taskdesk in the repository (Google APIs terms 4(b)(1): none in open source projects)', () => {
  assert.equal(fs.existsSync(new URL('../google-client.json', import.meta.url)), false)
})

test('a self-hosted install (no operator file) has no built-in client', () => {
  const missing = { TASKDESK_OAUTH_DIR: path.join(dir, 'nope') }
  assert.equal(googleClient(missing), null)
  assert.equal(builtinSecret('GOOGLE_OAUTH_CLIENT_ID', none, missing), null)
})

test("builtinSecret: the Cloud's Desktop client while the person stored neither key", () => {
  assert.equal(builtinSecret('GOOGLE_OAUTH_CLIENT_ID', none, on), cloud.desktop.id)
  assert.equal(builtinSecret('GOOGLE_OAUTH_CLIENT_SECRET', none, on), cloud.desktop.secret)
  assert.equal(builtinSecret('LINEAR_API_KEY', none, on), null)
  assert.equal(googleClient(on).phone, cloud.phone)
})

test('builtinSecret: never half of each client', () => {
  for (const own of GOOGLE_KEYS) {
    const stored = (n) => (n === own ? 'mine' : null)
    for (const k of GOOGLE_KEYS) assert.equal(builtinSecret(k, stored, on), null, `${own} stored, ${k}`)
  }
})

test('TASKDESK_GOOGLE_CLIENT=off turns the file off', () => {
  assert.equal(googleClient({ ...on, TASKDESK_GOOGLE_CLIENT: 'off' }), null)
  assert.equal(builtinSecret('GOOGLE_OAUTH_CLIENT_ID', none, { ...on, TASKDESK_GOOGLE_CLIENT: 'OFF' }), null)
})
