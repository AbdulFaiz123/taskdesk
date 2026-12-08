// Taskdesk's Inbox reads Gmail and Slack itself, in code, with no agent and no model call (docs/inbox.md, "Sync").
// `taskdesk inbox-sync --json` reads {sources: [{id, channel, connector, account, cursor}]} on stdin and prints
// {results: [{id, ok, cursor, threads, error?, unsupported?}]}. It runs as the person (their own kit, their own sign-ins):
//   - Gmail (a connector of recipe google): the connector's token file (refresh token + its OAuth client) gives an
//     access token; the Gmail API's history since the cursor (first run: the inbox of the last 3 days) names the
//     threads with new mail, threads.get reads them whole. Promotions and Social stay out; Updates, Forums and
//     automatic senders come as `auto` (the Inbox shows them as FYI and starts no research).
//   - Slack (a connector of recipe slack): the connector's user token; search.messages since the cursor, kept to DMs,
//     group DMs and @mentions of the person from someone else; then the DM's recent history or the thread's replies.
// Tokens stay in this process (a cached Google access token in ~/.cache/taskdesk/inbox-sync, mode 600); nothing logs them.
import fs from 'node:fs'
import path from 'node:path'
import { getSecret } from './secrets.mjs'
import { emailOf, googleAccount, tokenFile } from './signin.mjs'
import { CACHE_DIR, CONFIG_DIR, fill, readJson, writeJson } from './util.mjs'

const CACHE = path.join(CACHE_DIR, 'inbox-sync')
const DAY = 86_400_000
export const FIRST_DAYS = 3
export const MAX_THREADS = 25
const OVERLAP_S = 300
const MAX_TEXT = 6000

// ---- shared ----

const connectorsOf = (dir = CONFIG_DIR) => readJson(path.join(dir, 'connectors.json'), { connectors: {} }).connectors ?? {}

async function getJson(fetcher, url, token, init = {}) {
  const r = await fetcher(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(20_000) })
  const text = await r.text()
  let j = null
  try {
    j = JSON.parse(text)
  } catch {}
  if (!r.ok) {
    const e = new Error(`${new URL(url).hostname} ${r.status}${j?.error?.message ? `: ${j.error.message}` : ''}`)
    e.status = r.status
    throw e
  }
  return j
}

/** Plain text for the Inbox: entities decoded, at most MAX_TEXT characters. */
const clip = s => String(s ?? '').replace(/\r/g, '').trim().slice(0, MAX_TEXT)

// ---- Gmail ----

const b64 = s => Buffer.from(String(s ?? '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')

const header = (p, name) => p?.headers?.find(h => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''

/** "Jane Weber <jane@example.com>" → { name: "Jane Weber", email: "jane@example.com" }. */
export function parseAddress(v) {
  const s = String(v ?? '').trim()
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/)
  if (m) return { name: m[1].trim() || m[2].trim(), email: m[2].trim().toLowerCase() }
  return { name: s, email: s.toLowerCase() }
}

function htmlToText(h) {
  return String(h)
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
}

/** The readable body of a Gmail message payload: text/plain first, else text/html as text. */
export function bodyOf(payload) {
  const walk = (p, type) => {
    if (!p) return null
    if (p.mimeType === type && p.body?.data) return b64(p.body.data)
    for (const c of p.parts ?? []) {
      const t = walk(c, type)
      if (t) return t
    }
    return null
  }
  const plain = walk(payload, 'text/plain')
  if (plain) return plain
  const html = walk(payload, 'text/html')
  return html ? htmlToText(html) : ''
}

/** Cuts the quoted earlier mail off a reply ("On … wrote:", "Am … schrieb …:", "> " lines, Outlook's "From:" block). */
export function stripQuoted(text) {
  const lines = String(text).split('\n')
  const out = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (/^\s*(On .{4,200} wrote:|Am .{4,200} schrieb .{1,200}:)\s*$/.test(l)) break
    if (/^\s*-{2,}\s*(Original Message|Ursprüngliche Nachricht)\s*-{2,}/i.test(l)) break
    if (/^\s*(From|Von):\s/.test(l) && /^\s*(Sent|Gesendet|Date|Datum):\s/.test(lines[i + 1] ?? '')) break
    if (/^\s*>/.test(l)) continue
    out.push(l)
  }
  return out.join('\n').trim()
}

const SKIP = ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL']
const AUTO_LABELS = ['CATEGORY_UPDATES', 'CATEGORY_FORUMS']
const AUTO_FROM = /(^|[.+_-])(no-?reply|do-?not-?reply|notifications?|mailer-daemon|bounce|alerts?)([.+_-]|@)/i

/** One Gmail thread (threads.get, format full) → the Inbox's thread, or null when it is not for the Inbox. */
export function gmailThread(th, me) {
  const msgs = th?.messages ?? []
  if (!msgs.length) return null
  if (!msgs.some(m => (m.labelIds ?? []).includes('INBOX'))) return null
  const mine = m => (m.labelIds ?? []).includes('SENT') || parseAddress(header(m.payload, 'From')).email === me
  const last = [...msgs].reverse().find(m => !mine(m))
  if (!last) return null
  const labels = last.labelIds ?? []
  if (labels.some(l => SKIP.includes(l))) return null
  const from = parseAddress(header(last.payload, 'From'))
  const auto = labels.some(l => AUTO_LABELS.includes(l)) || AUTO_FROM.test(from.email) || !!header(last.payload, 'List-Unsubscribe')
  const messages = msgs.map(m => {
    const f = parseAddress(header(m.payload, 'From'))
    return {
      id: m.id,
      from: f.name || f.email,
      fromMe: mine(m),
      at: Number(m.internalDate) || Date.now(),
      text: clip(stripQuoted(bodyOf(m.payload)) || m.snippet || ''),
      to: header(m.payload, 'To').slice(0, 400) || undefined,
    }
  })
  const people = [...new Set(msgs.filter(m => !mine(m)).map(m => parseAddress(header(m.payload, 'From')).name))].slice(0, 10)
  return {
    ext: th.id,
    subject: header(msgs[0].payload, 'Subject') || '(no subject)',
    url: `https://mail.google.com/mail/?authuser=${encodeURIComponent(me)}#all/${th.id}`,
    people,
    messages,
    auto,
  }
}

/** A fresh access token for a Google connector: the cached one, the token file's own, or a refresh. */
async function googleToken(c, fetcher, dir) {
  const file = tokenFile(c, dir)
  if (!file) throw new Error('not a Google account connector')
  const t = readJson(file, null)
  if (!t?.refresh_token) throw new Error('signed out: sign in to the connector again')
  const cacheFile = path.join(CACHE, `google-${path.basename(file)}`)
  const cached = readJson(cacheFile, null)
  const now = Date.now()
  if (cached?.token && cached.exp - now > 120_000) return cached.token
  const own = Date.parse(t.expiry ?? '')
  if (t.token && Number.isFinite(own) && own - now > 120_000) return t.token
  const r = await fetcher(t.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: t.client_id, client_secret: t.client_secret ?? '', refresh_token: t.refresh_token, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(15_000),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in could not be renewed (${j.error ?? r.status}): sign in to the connector again`)
  fs.mkdirSync(CACHE, { recursive: true, mode: 0o700 })
  writeJson(cacheFile, { token: j.access_token, exp: now + (Number(j.expires_in) || 3600) * 1000 })
  return j.access_token
}

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me'

export async function syncGmail(src, c, { fetcher = fetch, dir = CONFIG_DIR, now = Date.now() } = {}) {
  const token = await googleToken(c, fetcher, dir)
  const get = p => getJson(fetcher, `${GMAIL}${p}`, token)
  const profile = await get('/profile')
  const me = String(profile.emailAddress ?? src.account ?? '').toLowerCase()
  let ids = null
  // The mailbox's history id before reading: what is added while this run reads comes in the next run.
  const cursor = String(profile.historyId ?? '')
  if (src.cursor) {
    try {
      ids = new Set()
      let page = ''
      let done = false
      for (let i = 0; i < 5; i++) {
        const h = await get(`/history?startHistoryId=${encodeURIComponent(src.cursor)}&historyTypes=messageAdded&labelId=INBOX&maxResults=500${page ? `&pageToken=${page}` : ''}`)
        for (const e of h.history ?? []) for (const a of e.messagesAdded ?? []) if (a.message?.threadId) ids.add(a.message.threadId)
        if (!h.nextPageToken) {
          done = true
          break
        }
        page = h.nextPageToken
      }
      // More than one run can read (a long outage, a mail burst): a catch-up of the newest threads instead.
      if (!done || ids.size > MAX_THREADS) ids = null
    } catch (e) {
      if (e.status !== 404) throw e
      ids = null // the cursor is too old: read the recent inbox again
    }
  }
  // First run, an expired cursor or a catch-up: the recent inbox, as history (no sessions start for it).
  const catchup = !ids
  if (!ids) {
    const days = Math.max(1, Math.ceil((now - (src.since ?? now - FIRST_DAYS * DAY)) / DAY))
    const q = `in:inbox newer_than:${days}d -category:promotions -category:social`
    const l = await get(`/threads?maxResults=${MAX_THREADS}&q=${encodeURIComponent(q)}`)
    ids = new Set((l.threads ?? []).map(t => t.id))
  }
  const threads = []
  for (const id of [...ids].slice(0, MAX_THREADS)) {
    try {
      const t = gmailThread(await get(`/threads/${id}?format=full`), me)
      if (t) threads.push(t)
    } catch (e) {
      if (e.status !== 404) throw e
    }
  }
  return { cursor, threads, ...(catchup ? { catchup: true } : {}) }
}

// ---- Slack ----

const SLACK = 'https://slack.com/api/'

async function slackCall(fetcher, token, method, params = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]))
  const j = await getJson(fetcher, `${SLACK}${method}?${qs}`, token)
  if (!j?.ok) throw new Error(`Slack ${method}: ${j?.error ?? 'failed'}`)
  return j
}

/** Slack's markup as plain text: mentions and channels by name, links as "label (url)", entities decoded. */
export function slackText(text, names = {}) {
  return String(text ?? '')
    .replace(/<@([A-Z0-9]+)(\|[^>]*)?>/g, (_, id) => `@${names[id] ?? id}`)
    .replace(/<#[A-Z0-9]+\|([^>]*)>/g, '#$1')
    .replace(/<!(here|channel|everyone)>/g, '@$1')
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2 ($1)')
    .replace(/<(https?:[^>]+)>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/** The thread a search hit belongs to: thread_ts from its permalink, else none. */
export const threadTsOf = hit => {
  try {
    return new URL(hit.permalink).searchParams.get('thread_ts') || null
  } catch {
    return null
  }
}

/** The search hits that are for the person: DMs and group DMs, and @mentions; never their own; newer than the cursor. */
export function slackHits(matches, me, cursor) {
  return (matches ?? []).filter(m => {
    if (!m?.ts || !m.channel?.id) return false
    if (cursor && Number(m.ts) <= Number(cursor)) return false
    if (!m.user || m.user === me) return false
    return Boolean(m.channel.is_im || m.channel.is_mpim || String(m.text ?? '').includes(`<@${me}>`))
  })
}

/** Groups hits into conversations: a thread (channel:thread_ts), a DM (channel), or a channel mention (channel:ts). */
export function slackConversations(hits) {
  const out = new Map()
  for (const h of hits) {
    const thread = threadTsOf(h)
    const dm = h.channel.is_im || h.channel.is_mpim
    const key = thread ? `${h.channel.id}:${thread}` : dm ? h.channel.id : `${h.channel.id}:${h.ts}`
    const c = out.get(key) ?? { ext: key, channel: h.channel, thread: thread ?? (dm ? null : h.ts), permalink: h.permalink, latest: h.ts }
    if (Number(h.ts) >= Number(c.latest)) {
      c.latest = h.ts
      c.permalink = h.permalink
    }
    out.set(key, c)
  }
  return [...out.values()]
}

async function slackNames(fetcher, token, team, ids) {
  const file = path.join(CACHE, `slack-users2-${team}.json`) // names, and `bot:<id>` for apps
  const cache = readJson(file, {})
  let changed = false
  for (const id of ids) {
    if (cache[id]) continue
    try {
      const u = (await slackCall(fetcher, token, 'users.info', { user: id })).user
      cache[id] = u?.profile?.real_name || u?.real_name || u?.profile?.display_name || u?.name || id
      if (u?.is_bot || u?.is_app_user) cache[`bot:${id}`] = '1'
      changed = true
    } catch {
      cache[id] = id
    }
  }
  if (changed) {
    fs.mkdirSync(CACHE, { recursive: true, mode: 0o700 })
    writeJson(file, cache)
  }
  return cache
}

const slackToken = c => {
  const v = c.env?.SLACK_MCP_XOXP_TOKEN ?? c.env?.SLACK_USER_TOKEN ?? ''
  const t = fill(String(v), n => getSecret(n) ?? '')
  if (!t) throw new Error('the Slack key is not stored: Settings › Connectors › Replace key')
  return t
}

export async function syncSlack(src, c, { fetcher = fetch, now = Date.now() } = {}) {
  const token = slackToken(c)
  const auth = await slackCall(fetcher, token, 'auth.test')
  const me = auth.user_id
  const since = src.cursor ?? String((now - FIRST_DAYS * DAY) / 1000)
  // Slack's search index lags a little: every run looks 5 minutes back too (messages merge by id, nothing doubles).
  const from = String(Number(since) - (src.cursor ? OVERLAP_S : 0))
  // search's after: is by day and exclusive; a day earlier, then the exact cut by ts.
  const day = new Date(Number(from) * 1000 - DAY).toISOString().slice(0, 10)
  const matches = []
  let complete = false
  for (let page = 1; page <= 3; page++) {
    const r = await slackCall(fetcher, token, 'search.messages', { query: `after:${day}`, sort: 'timestamp', sort_dir: 'desc', count: 100, page })
    const got = r.messages?.matches ?? []
    matches.push(...got)
    // Newest first: done once a page reaches back past the cut, or there is no next page.
    if (page >= (r.messages?.paging?.pages ?? 1) || got.some(m => Number(m.ts) <= Number(from))) {
      complete = true
      break
    }
  }
  const hits = slackHits(matches, me, from)
  let cursor = since
  for (const h of hits) if (Number(h.ts) > Number(cursor)) cursor = h.ts
  const all = slackConversations(hits).sort((a, b) => Number(b.latest) - Number(a.latest))
  // More than one run can read: the newest conversations as a catch-up (no sessions start for them).
  const catchup = !src.cursor || !complete || all.length > MAX_THREADS
  const convs = all.slice(0, MAX_THREADS)
  const raw = []
  for (const cv of convs) {
    const r = cv.thread
      ? await slackCall(fetcher, token, 'conversations.replies', { channel: cv.channel.id, ts: cv.thread, limit: 50 })
      : await slackCall(fetcher, token, 'conversations.history', { channel: cv.channel.id, limit: 20 })
    raw.push({ cv, msgs: (r.messages ?? []).filter(m => m.ts && (m.text || m.files)) })
  }
  const ids = new Set([me])
  for (const { cv, msgs } of raw) {
    for (const m of msgs) {
      if (m.user) ids.add(m.user)
      for (const x of String(m.text ?? '').matchAll(/<@([A-Z0-9]+)/g)) ids.add(x[1])
    }
    if (cv.channel.is_im && cv.channel.user) ids.add(cv.channel.user)
  }
  const names = await slackNames(fetcher, token, auth.team_id ?? 'team', [...ids])
  const threads = raw.map(({ cv, msgs }) => slackThread(cv, msgs, me, names, auth.url))
  return { cursor, threads, ...(catchup ? { catchup: true } : {}) }
}

/** One Slack conversation → the Inbox's thread. Thread replies carry `reply` = the thread's root ts. */
export function slackThread(cv, msgs, me, names, teamUrl = '') {
  const messages = msgs.map(m => ({
    id: m.ts,
    from: m.user ? names[m.user] ?? m.user : m.username || m.bot_profile?.name || 'Bot',
    fromMe: m.user === me,
    at: Math.round(Number(m.ts) * 1000),
    text: clip(slackText(m.text, names)) || (m.files?.length ? `[${m.files.length} file${m.files.length > 1 ? 's' : ''}]` : ''),
    ...(cv.thread && m.ts !== cv.thread ? { reply: cv.thread } : {}),
  }))
  const people = [...new Set(messages.filter(m => !m.fromMe).map(m => m.from))].slice(0, 10)
  const ch = cv.channel
  const root = cv.thread ? msgs.find(m => m.ts === cv.thread) : null
  const where = ch.is_im ? `${people[0] ?? 'DM'} (DM)` : ch.is_mpim ? 'Group DM' : `#${ch.name ?? ch.id}`
  const subject = root ? `${where}: ${slackText(root.text, names).split('\n')[0].slice(0, 80)}` : where
  // Only apps wrote (Linear, Sentry, a CI bot): FYI, no session, like automatic mail.
  const others = msgs.filter(m => m.user !== me)
  const auto = others.length > 0 && others.every(m => (m.user ? names[`bot:${m.user}`] : m.bot_id || m.subtype === 'bot_message')) // a person's message sent through an app has bot_id too
  return { ext: cv.ext, subject, url: cv.permalink || `${teamUrl}archives/${ch.id}`, people, messages, ...(auto ? { auto: true } : {}) }
}

// ---- the command ----

/** Which adapter reads a source: gmail, slack, or null (none in code). */
export function adapterOf(src, c) {
  if (!c) return null
  if (src.channel === 'email' && c.recipe === 'google') return 'gmail'
  if (src.channel === 'slack' && c.recipe === 'slack') return 'slack'
  return null
}

/** The connectors the Inbox can read in code, as channels to add with one click: Google accounts (Gmail) and Slack
 *  workspaces (the workspace's name from Slack itself; a key that does not work still lists, named by the connector). */
export async function readable({ fetcher = fetch, dir = CONFIG_DIR } = {}) {
  const out = []
  for (const [name, c] of Object.entries(connectorsOf(dir))) {
    if (adapterOf({ channel: 'email' }, c) && googleAccount(c)) out.push({ connector: name, channel: 'email', account: emailOf(c), label: emailOf(c) })
    else if (adapterOf({ channel: 'slack' }, c)) {
      let team = name.replace(/^slack-?/i, '').replace(/^./, x => x.toUpperCase()) || 'Slack'
      try {
        team = (await slackCall(fetcher, slackToken(c), 'auth.test')).team || team
      } catch {}
      out.push({ connector: name, channel: 'slack', account: team, label: `Slack ${team}` })
    }
  }
  return { connectors: out }
}

export async function runSync(input, { fetcher = fetch, dir = CONFIG_DIR, now = Date.now() } = {}) {
  if (input?.list) return readable({ fetcher, dir })
  const conns = connectorsOf(dir)
  const results = []
  for (const src of input?.sources ?? []) {
    const c = src.connector ? conns[src.connector] : null
    const kind = adapterOf(src, c)
    if (!kind) {
      // No adapter for this connector: not asked again until it changes. A missing connector is an error (it may come back).
      results.push(c ? { id: src.id, ok: false, unsupported: true, error: `no code adapter for ${src.channel} through ${c.recipe ?? src.connector}` } : { id: src.id, ok: false, error: `no connector ${src.connector ?? ''}: add it again under Connectors`.trim() })
      continue
    }
    try {
      const r = kind === 'gmail' ? await syncGmail(src, c, { fetcher, dir, now }) : await syncSlack(src, c, { fetcher, now })
      results.push({ id: src.id, ok: true, ...r })
    } catch (e) {
      results.push({ id: src.id, ok: false, error: String(e.message ?? e).slice(0, 300) })
    }
  }
  return { results }
}

export async function inboxSyncCommand() {
  let text = ''
  for await (const chunk of process.stdin) text += chunk
  const input = text.trim() ? JSON.parse(text) : { sources: [] }
  console.log(JSON.stringify(await runSync(input)))
}
