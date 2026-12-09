import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cloudClient, cloudProviders, oauthDir, OAUTH_DIR } from '../lib/cloudclients.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oauth-'))
fs.writeFileSync(path.join(dir, 'google.json'), JSON.stringify({ phone: 'g-phone' }))
fs.writeFileSync(path.join(dir, 'microsoft.json'), JSON.stringify({ phone: { clientId: 'm' } }))
fs.writeFileSync(path.join(dir, 'broken.json'), '{nope')
fs.writeFileSync(path.join(dir, 'list.json'), '[1]')
const env = { TASKDESK_OAUTH_DIR: dir }

test('the operator folder: /etc/taskdesk/oauth unless TASKDESK_OAUTH_DIR', () => {
  assert.equal(OAUTH_DIR, '/etc/taskdesk/oauth')
  assert.equal(oauthDir({}), OAUTH_DIR)
  assert.equal(oauthDir(env), dir)
})

test('one file per provider; missing, broken or not an object is none', () => {
  assert.deepEqual(cloudClient('google', env), { phone: 'g-phone' })
  assert.equal(cloudClient('microsoft', env).phone.clientId, 'm')
  assert.equal(cloudClient('slack', env), null)
  assert.equal(cloudClient('broken', env), null)
  assert.equal(cloudClient('list', env), null)
  assert.equal(cloudClient('../etc/passwd', env), null)
  assert.deepEqual(cloudProviders(env), ['google', 'microsoft'])
})

test('a self-hosted server (no folder) has none', () => {
  const none = { TASKDESK_OAUTH_DIR: path.join(dir, 'missing') }
  assert.equal(cloudClient('google', none), null)
  assert.deepEqual(cloudProviders(none), [])
})

test('off switches: all, or one provider', () => {
  assert.equal(cloudClient('google', { ...env, TASKDESK_CLOUD_CLIENTS: 'off' }), null)
  assert.deepEqual(cloudProviders({ ...env, TASKDESK_CLOUD_CLIENTS: 'OFF' }), [])
  assert.equal(cloudClient('google', { ...env, TASKDESK_GOOGLE_CLIENT: 'off' }), null)
  assert.ok(cloudClient('microsoft', { ...env, TASKDESK_GOOGLE_CLIENT: 'off' }))
  assert.deepEqual(cloudProviders({ ...env, TASKDESK_MICROSOFT_CLIENT: 'off' }), ['google'])
})
