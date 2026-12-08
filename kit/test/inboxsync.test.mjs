// The Inbox's sync in code (lib/inboxsync.mjs): Gmail and Slack read with the person's own sign-ins, no agent. Pure
// parts with fixtures, then runSync end to end against a fake Gmail and a fake Slack. HOME / TASKDESK_KIT_HOME are temp.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ckinbox-')))
process.env.HOME = root
process.env.TASKDESK_KIT_HOME = path.join(root, 'kit')
const dir = process.env.TASKDESK_KIT_HOME
fs.mkdirSync(path.join(dir, 'google'), { recursive: true })
const s = await import('../lib/inboxsync.mjs')

const enc = t => Buffer.from(t).toString('base64').replace(/\+/g, '-').replace(/\//g, '_')
const msg = (id, from, text, labels = ['INBOX'], extra = {}) => ({
  id,
  threadId: 't1',
  labelIds: labels,
  internalDate: String(1_700_000_000_000 + Number(id.replace(/\D/g, '') || 0) * 1000),
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: from }, { name: 'Subject', value: 'Pilot price' }, { name: 'To', value: 'me@example.com' }, ...(extra.headers ?? [])], body: { data: enc(text) } },
})

test('parseAddress and stripQuoted', () => {
  assert.deepEqual(s.parseAddress('"Jane Weber" <Jane@Example.com>'), { name: 'Jane Weber', email: 'jane@example.com' })
  assert.deepEqual(s.parseAddress('bob@example.com'), { name: 'bob@example.com', email: 'bob@example.com' })
  assert.equal(s.stripQuoted('Sounds good.\n\nOn Mon, 1 Dec 2026 at 10:00, Jane <j@example.com> wrote:\n> old'), 'Sounds good.')
  assert.equal(s.stripQuoted('Passt.\nAm 01.12.2026 um 10:00 schrieb Jane <j@example.com>:\nalt'), 'Passt.')
  assert.equal(s.stripQuoted('a\n> quoted\nb'), 'a\nb')
})

test('bodyOf: text/plain first, html as text', () => {
  assert.equal(s.bodyOf({ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/html', body: { data: enc('<p>Hi</p>') } }, { mimeType: 'text/plain', body: { data: enc('Hi plain') } }] }), 'Hi plain')
  assert.equal(s.bodyOf({ mimeType: 'text/html', body: { data: enc('<p>Hi &amp; bye</p><br>x') } }).trim(), 'Hi & bye\n\nx')
})

test('gmailThread: the whole thread, own mail marked, promotions out, automatic mail flagged', () => {
  const th = { id: 't1', messages: [msg('m1', 'Jane <jane@example.com>', 'Can we talk price?'), msg('m2', 'Me <me@example.com>', 'Sure', ['SENT']), msg('m3', 'Jane <jane@example.com>', 'Great, Friday?')] }
  const t = s.gmailThread(th, 'me@example.com')
  assert.equal(t.ext, 't1')
  assert.equal(t.subject, 'Pilot price')
  assert.deepEqual(t.people, ['Jane'])
  assert.deepEqual(t.messages.map(m => [m.id, m.fromMe]), [['m1', false], ['m2', true], ['m3', false]])
  assert.equal(t.auto, false)
  assert.match(t.url, /#all\/t1$/)
  assert.equal(s.gmailThread({ id: 't2', messages: [msg('m1', 'Shop <deals@example.com>', 'Sale', ['INBOX', 'CATEGORY_PROMOTIONS'])] }, 'me@example.com'), null)
  assert.equal(s.gmailThread({ id: 't3', messages: [msg('m1', 'Jane <jane@example.com>', 'x', ['UNREAD'])] }, 'me@example.com'), null, 'not in the inbox (archived)')
  assert.equal(s.gmailThread({ id: 't4', messages: [msg('m1', 'Me <me@example.com>', 'x', ['INBOX', 'SENT'])] }, 'me@example.com'), null, 'only own mail')
  assert.equal(s.gmailThread({ id: 't5', messages: [msg('m1', 'GitHub <notifications@github.com>', 'x')] }, 'me@example.com').auto, true)
  assert.equal(s.gmailThread({ id: 't6', messages: [msg('m1', 'News <news@example.com>', 'x', ['INBOX', 'CATEGORY_UPDATES'])] }, 'me@example.com').auto, true)
})

test('slackText, slackHits, slackConversations', () => {
  assert.equal(s.slackText('hi <@U2> see <https://example.com|this> in <#C1|general> &amp; more', { U2: 'Tim' }), 'hi @Tim see this (https://example.com) in #general & more')
  const im = { id: 'D1', is_im: true }
  const ch = { id: 'C1', name: 'eng' }
  const matches = [
    { ts: '10.1', user: 'U1', channel: im, text: 'hey', permalink: 'https://x.slack.com/archives/D1/p101' },
    { ts: '11.1', user: 'ME', channel: im, text: 'mine' },
    { ts: '12.1', user: 'U1', channel: ch, text: 'no mention' },
    { ts: '13.1', user: 'U1', channel: ch, text: 'ping <@ME>', permalink: 'https://x.slack.com/archives/C1/p131?thread_ts=12.5&cid=C1' },
    { ts: '14.1', user: 'U3', channel: ch, text: '<@ME> top level', permalink: 'https://x.slack.com/archives/C1/p141' },
    { ts: '5.1', user: 'U1', channel: im, text: 'old' },
  ]
  const hits = s.slackHits(matches, 'ME', '9.0')
  assert.deepEqual(hits.map(h => h.ts), ['10.1', '13.1', '14.1'])
  const convs = s.slackConversations(hits)
  assert.deepEqual(convs.map(c => [c.ext, c.thread]), [['D1', null], ['C1:12.5', '12.5'], ['C1:14.1', '14.1']])
  const t = s.slackThread(convs[1], [{ ts: '12.5', user: 'U1', text: 'root' }, { ts: '13.1', user: 'U1', text: 'ping <@ME>' }, { ts: '13.9', user: 'ME', text: 'on it' }], 'ME', { U1: 'Jane', ME: 'Tim' })
  assert.equal(t.subject, '#eng: root')
  assert.deepEqual(t.messages.map(m => [m.id, m.from, m.fromMe, m.reply ?? null]), [['12.5', 'Jane', false, null], ['13.1', 'Jane', false, '12.5'], ['13.9', 'Tim', true, '12.5']])
  assert.equal(t.messages[1].text, 'ping @Tim')
  assert.equal(t.messages[0].at, 12500)
})

test('adapterOf: Gmail through a Google connector, Slack through a Slack connector, nothing else', () => {
  assert.equal(s.adapterOf({ channel: 'email' }, { recipe: 'google' }), 'gmail')
  assert.equal(s.adapterOf({ channel: 'slack' }, { recipe: 'slack' }), 'slack')
  assert.equal(s.adapterOf({ channel: 'email' }, { recipe: 'ms365' }), null)
  assert.equal(s.adapterOf({ channel: 'telegram' }, null), null)
})

/** A fake Gmail + Slack; records the paths it was asked for. */
function fakeApis() {
  const asked = []
  const th1 = { id: 't1', messages: [msg('m1', 'Jane <jane@example.com>', 'Can we talk price?')] }
  const fetcher = async (url, init = {}) => {
    const u = new URL(url)
    asked.push(u.pathname + u.search)
    const ok = j => new Response(JSON.stringify(j), { status: 200 })
    if (u.hostname === 'oauth2.googleapis.com') {
      assert.match(String(init.body), /grant_type=refresh_token/)
      return ok({ access_token: 'ya29.fresh', expires_in: 3600 })
    }
    if (u.hostname === 'gmail.googleapis.com') {
      assert.equal(init.headers.Authorization, 'Bearer ya29.fresh')
      if (u.pathname.endsWith('/profile')) return ok({ emailAddress: 'me@example.com', historyId: '500' })
      if (u.pathname.endsWith('/history')) {
        const from = u.searchParams.get('startHistoryId')
        if (from === 'old') return new Response('{}', { status: 404 })
        // 'burst': more history than one run reads (a page token every time).
        return ok({ historyId: '510', history: [{ messagesAdded: [{ message: { id: 'm1', threadId: 't1' } }] }], ...(from === 'burst' ? { nextPageToken: 'p' } : {}) })
      }
      if (u.pathname.endsWith('/threads')) return ok({ threads: [{ id: 't1' }] })
      if (u.pathname.endsWith('/threads/t1')) return ok(th1)
    }
    if (u.hostname === 'slack.com') {
      assert.equal(init.headers.Authorization, 'Bearer xoxp-test')
      const m = u.pathname.slice('/api/'.length)
      if (m === 'auth.test') return ok({ ok: true, user_id: 'ME', team_id: 'T1', url: 'https://x.slack.com/' })
      if (m === 'search.messages') return ok({ ok: true, messages: { matches: [{ ts: '1796690000.1', user: 'U1', channel: { id: 'D1', is_im: true }, text: 'hey <@ME>', permalink: 'https://x.slack.com/archives/D1/p1' }], paging: { pages: 1 } } })
      if (m === 'conversations.history') return ok({ ok: true, messages: [{ ts: '1796690000.1', user: 'U1', text: 'hey <@ME>' }] })
      if (m === 'users.info') return ok({ ok: true, user: { real_name: u.searchParams.get('user') === 'U1' ? 'Jane Weber' : 'Tim' } })
    }
    return new Response('{}', { status: 404 })
  }
  return { fetcher, asked }
}

test('runSync: Gmail and Slack end to end, cursors, an old cursor, an unsupported channel', async () => {
  fs.writeFileSync(path.join(dir, 'connectors.json'), JSON.stringify({ connectors: {
    'google-work': { recipe: 'google', type: 'stdio', email: 'me@example.com', env: { USER_GOOGLE_EMAIL: 'me@example.com', WORKSPACE_MCP_CREDENTIALS_DIR: '${TASKDESK_KIT_HOME}/google' } },
    'slack-acme': { recipe: 'slack', type: 'stdio', env: { SLACK_MCP_XOXP_TOKEN: 'xoxp-test' } },
    'ms': { recipe: 'ms365', type: 'stdio', env: {} },
  } }))
  fs.writeFileSync(path.join(dir, 'google', 'me@example.com.json'), JSON.stringify({ token: 'ya29.old', expiry: '2000-01-01T00:00:00Z', refresh_token: 'r', client_id: 'c', client_secret: 'x', token_uri: 'https://oauth2.googleapis.com/token' }))
  const { fetcher, asked } = fakeApis()
  const sources = [
    { id: 'g', channel: 'email', connector: 'google-work', account: 'me@example.com' },
    { id: 's', channel: 'slack', connector: 'slack-acme', account: 'Acme' },
    { id: 'o', channel: 'email', connector: 'ms', account: 'me@example.org' },
  ]
  const now = 1796690100_000
  const { results } = await s.runSync({ sources }, { fetcher, dir, now })
  const [g, sl, o] = results
  assert.equal(g.ok, true)
  assert.equal(g.cursor, '500', 'first run: the profile history id')
  assert.equal(g.catchup, true, 'first run: history, no sessions')
  assert.deepEqual(g.threads.map(t => t.ext), ['t1'])
  assert.ok(asked.some(a => a.includes('/threads?') && decodeURIComponent(a).includes('newer_than:3d')))
  assert.equal(sl.ok, true)
  assert.equal(sl.cursor, '1796690000.1')
  assert.equal(sl.catchup, true)
  assert.deepEqual(sl.threads.map(t => [t.ext, t.subject, t.people]), [['D1', 'Jane Weber (DM)', ['Jane Weber']]])
  assert.equal(sl.threads[0].messages[0].text, 'hey @Tim')
  assert.deepEqual([o.ok, o.unsupported], [false, true])
  // Next run: Gmail goes by history from its cursor; the access token comes from the cache (no second refresh).
  asked.length = 0
  const r2 = (await s.runSync({ sources: [{ ...sources[0], cursor: '490' }] }, { fetcher, dir, now })).results[0]
  assert.deepEqual([r2.cursor, r2.catchup, r2.threads.length], ['500', undefined, 1], 'the history id from before the read')
  assert.ok(asked.some(a => a.startsWith('/gmail/v1/users/me/history?startHistoryId=490')))
  // More history than one run reads: a catch-up of the recent inbox, never a cursor past unread mail.
  const rb = (await s.runSync({ sources: [{ ...sources[0], cursor: 'burst' }] }, { fetcher, dir, now })).results[0]
  assert.deepEqual([rb.ok, rb.catchup, rb.cursor], [true, true, '500'])
  // Slack's next run looks 5 minutes back (its search index lags) and is not a catch-up.
  asked.length = 0
  const s2 = (await s.runSync({ sources: [{ ...sources[1], cursor: '1796690100.0' }] }, { fetcher, dir, now })).results[0]
  assert.deepEqual([s2.ok, s2.catchup, s2.cursor, s2.threads.length], [true, undefined, '1796690100.0', 1])
  assert.ok(!asked.some(a => a.startsWith('/token')), 'cached access token')
  // A cursor Gmail no longer knows: the recent inbox again, no error.
  const r3 = (await s.runSync({ sources: [{ ...sources[0], cursor: 'old' }] }, { fetcher, dir, now })).results[0]
  assert.deepEqual([r3.ok, r3.threads.length, r3.catchup], [true, 1, true])
  // Signed out (no token file): a clear error for that source only.
  fs.rmSync(path.join(dir, 'google', 'me@example.com.json'))
  const r4 = (await s.runSync({ sources: [sources[0]] }, { fetcher, dir, now })).results[0]
  assert.equal(r4.ok, false)
  assert.match(r4.error, /sign in/)
})

test('readable: Google accounts and Slack workspaces to add with one click', async () => {
  fs.writeFileSync(path.join(dir, 'connectors.json'), JSON.stringify({ connectors: {
    'google-work': { recipe: 'google', type: 'stdio', email: 'me@example.com', env: { USER_GOOGLE_EMAIL: 'me@example.com', WORKSPACE_MCP_CREDENTIALS_DIR: '${TASKDESK_KIT_HOME}/google' } },
    'slack-acme': { recipe: 'slack', type: 'stdio', env: { SLACK_MCP_XOXP_TOKEN: 'xoxp-test' } },
    'linear': { recipe: 'linear', type: 'http', url: 'https://example.com/mcp' },
  } }))
  const fetcher = async () => new Response(JSON.stringify({ ok: true, team: 'Acme Inc' }), { status: 200 })
  const { connectors } = await s.runSync({ list: true }, { fetcher, dir })
  assert.deepEqual(connectors, [
    { connector: 'google-work', channel: 'email', account: 'me@example.com', label: 'me@example.com' },
    { connector: 'slack-acme', channel: 'slack', account: 'Acme Inc', label: 'Slack Acme Inc' },
  ])
})

test('slackThread: a thread only apps wrote in is automatic (FYI), one with a person is not', async () => {
  const { slackThread } = await import('../lib/inboxsync.mjs')
  const cv = { ext: 'D1', channel: { id: 'D1', is_im: true } }
  const names = { U1: 'Ann', B1: 'Linear', 'bot:B1': '1' }
  assert.equal(slackThread(cv, [{ ts: '1.0', user: 'B1', text: 'Issue moved' }], 'ME', names).auto, true)
  assert.equal(slackThread(cv, [{ ts: '1.0', bot_id: 'X', text: 'CI failed' }, { ts: '2.0', user: 'ME', text: 'ok' }], 'ME', names).auto, true)
  assert.equal(slackThread(cv, [{ ts: '1.0', user: 'U1', text: 'hi' }], 'ME', names).auto, undefined)
})
