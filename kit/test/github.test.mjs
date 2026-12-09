// Taskdesk's GitHub App sign-in (lib/github.mjs): device flow, token record, renewal, the repo choice.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { APP, INSTALL_URL, login, needsRenewal, onlyAppLogin, record, refresh } from '../lib/github.mjs'

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'td-gh-')), 'github-app.json')
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A fake GitHub: `routes` maps "METHOD path" to a function of the form body (or nothing) → answer. */
function fakeGithub(routes) {
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url)
    const key = `${init.method ?? 'GET'} ${u.pathname}${u.search}`
    const body = init.body ? Object.fromEntries(new URLSearchParams(init.body)) : null
    calls.push({ key, body, auth: init.headers?.Authorization })
    const route = routes[key] ?? routes[`${init.method ?? 'GET'} ${u.pathname}`]
    if (!route) return json({ message: 'Not Found' }, 404)
    return json(route(body, calls))
  }
  return { fetchImpl, calls }
}

test('record keeps the times as epoch ms and the login', () => {
  const r = record({ access_token: 'ghu_a', expires_in: 28800, refresh_token: 'ghr_b', refresh_token_expires_in: 15897600 }, 1000, 'octo')
  assert.deepEqual(r, { access_token: 'ghu_a', expires_at: 1000 + 28800_000, refresh_token: 'ghr_b', refresh_expires_at: 1000 + 15897600_000, login: 'octo' })
  assert.equal(record({ access_token: 'x' }, 5).expires_at, null)
})

test('renewal is due within the last hour of a token, never for one without an end', () => {
  assert.equal(needsRenewal({ expires_at: 10_000_000 }, 10_000_000 - 30 * 60_000), true)
  assert.equal(needsRenewal({ expires_at: 10_000_000 }, 10_000_000 - 2 * 3600_000), false)
  assert.equal(needsRenewal({ expires_at: null }, 0), false)
  assert.equal(needsRenewal(null, 0), false)
})

test('login: device code with the app\'s client id only (no secret), token to gh, then the repo choice', async () => {
  const file = tmp()
  let polls = 0
  const { fetchImpl, calls } = fakeGithub({
    'POST /login/device/code': () => ({ device_code: 'dev1', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 }),
    'POST /login/oauth/access_token': () => (++polls < 2 ? { error: 'authorization_pending' } : { access_token: 'ghu_tok', expires_in: 28800, refresh_token: 'ghr_ref', refresh_token_expires_in: 15897600 }),
    'GET /user': () => ({ login: 'octo' }),
    'GET /user/installations': (_, all) => ({ installations: all.filter((c) => c.key.startsWith('GET /user/installations')).length > 1 ? [{ id: 7 }] : [] }),
    'GET /user/installations/7/repositories': () => ({ repositories: [{ full_name: 'octo/app' }] }),
  })
  const lines = []
  const given = []
  const t = await login({ fetchImpl, file, log: (l) => lines.push(l), gh: (tok) => given.push(tok), cli: { token: () => 'ghu_tok', accounts: () => ['octo'], logout: () => assert.fail('nothing to sign out') }, pause: async () => {} })
  assert.equal(t.login, 'octo')
  assert.deepEqual(given, ['ghu_tok'])
  for (const c of calls.filter((c) => c.body)) {
    assert.equal(c.body.client_id, APP.clientId)
    assert.equal(c.body.client_secret, undefined)
  }
  // The terminal shows the code after the word "code" and the device page (web/termlinks.ts reads both), then the app's install page.
  const out = lines.join('\n')
  assert.match(out, /code: ABCD-1234/)
  assert.match(out, /https:\/\/github\.com\/login\/device/)
  assert.ok(out.indexOf(INSTALL_URL) > out.indexOf('login/device'))
  assert.match(out, /Taskdesk can use 1 repository/)
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(saved.refresh_token, 'ghr_ref')
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
})

test('login: a cancelled sign-in says so', async () => {
  const { fetchImpl } = fakeGithub({
    'POST /login/device/code': () => ({ device_code: 'd', user_code: 'A-B', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 }),
    'POST /login/oauth/access_token': () => ({ error: 'access_denied' }),
  })
  await assert.rejects(login({ fetchImpl, file: tmp(), log: () => {}, gh: () => {}, pause: async () => {} }), /cancelled/)
})

test('refresh: renews near the end with the refresh token and the client id only, and hands the new token to gh', async () => {
  const file = tmp()
  const now = 1_000_000_000
  fs.writeFileSync(file, JSON.stringify({ access_token: 'ghu_old', expires_at: now + 10 * 60_000, refresh_token: 'ghr_old', refresh_expires_at: now + 1e9, login: 'octo' }))
  const { fetchImpl, calls } = fakeGithub({
    'POST /login/oauth/access_token': () => ({ access_token: 'ghu_new', expires_in: 28800, refresh_token: 'ghr_new', refresh_token_expires_in: 15897600 }),
  })
  const given = []
  assert.equal(await refresh({ fetchImpl, file, now, gh: (t) => given.push(t) }), 'renewed')
  assert.deepEqual(calls[0].body, { client_id: APP.clientId, grant_type: 'refresh_token', refresh_token: 'ghr_old' })
  assert.deepEqual(given, ['ghu_new'])
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(saved.refresh_token, 'ghr_new')
  assert.equal(saved.login, 'octo')
})

test('refresh: nothing to do without a file or with a fresh token; a revoked one ends the sign-in', async () => {
  const none = await refresh({ file: tmp(), fetchImpl: () => assert.fail('no call'), gh: () => assert.fail('no gh') })
  assert.equal(none, 'none')
  const file = tmp()
  const now = 5_000_000_000
  fs.writeFileSync(file, JSON.stringify({ access_token: 'a', expires_at: now + 5 * 3600_000, refresh_token: 'r', refresh_expires_at: now + 1e9 }))
  assert.equal(await refresh({ file, now, fetchImpl: () => assert.fail('no call'), gh: () => {} }), 'fresh')
  const { fetchImpl } = fakeGithub({ 'POST /login/oauth/access_token': () => ({ error: 'bad_refresh_token' }) })
  assert.equal(await refresh({ file, now, force: true, fetchImpl, gh: () => assert.fail('no gh') }), 'expired')
})

/** A fake GitHub CLI: its active token, its accounts and what was signed out. */
function fakeCli(token, accounts) {
  const out = []
  return { out, cli: { token: () => token, accounts: () => accounts, logout: (u) => out.push(u) } }
}

test('one way only: a gh login that did not come through the app is signed out', () => {
  const file = tmp()
  const { cli, out } = fakeCli('gho_classic', ['octo', 'other'])
  assert.equal(onlyAppLogin({ file, cli, gh: () => assert.fail('no app token to hand over') }), 'removed')
  assert.deepEqual(out, ['octo', 'other'])
})

test('one way only: with the app\'s token saved, it replaces the old token of its account; other accounts go', () => {
  const file = tmp()
  fs.writeFileSync(file, JSON.stringify({ access_token: 'ghu_app', login: 'octo' }))
  const { cli, out } = fakeCli('ghp_pat', ['octo', 'other'])
  const given = []
  assert.equal(onlyAppLogin({ file, cli, gh: (t) => given.push(t) }), 'removed')
  assert.deepEqual(out, ['other'])
  assert.deepEqual(given, ['ghu_app'])
})

test('one way only: the app\'s own login stays; nothing to do without a login', () => {
  const file = tmp()
  fs.writeFileSync(file, JSON.stringify({ access_token: 'ghu_app', login: 'octo' }))
  const same = fakeCli('ghu_app', ['octo'])
  assert.equal(onlyAppLogin({ file, cli: same.cli, gh: () => assert.fail('no change') }), 'ok')
  assert.deepEqual(same.out, [])
  const none = fakeCli(null, [])
  assert.equal(onlyAppLogin({ file: tmp(), cli: none.cli }), 'none')
})
