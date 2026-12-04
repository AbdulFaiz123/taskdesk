// `claude-kit export-to <ssh host>`: the same Claude setup on a Taskdesk server, for one person's own Linux user
// (td-<person>), and the server becomes the one owner of every connector. Runs on the Mac. It links the server's kit
// (/opt/taskdesk/kit, installed by Taskdesk's install-server.sh), copies the connectors, their keys from the Keychain, the Google logins, Claude Code's connector logins
// (mcpOAuth, into the gateway's own store), the global CLAUDE.md (plus a server addendum), the skills, the memory and
// the portable parts of ~/.claude/settings.json, and starts the connector gateway (lib/gateway.mjs) as a service.
// Keys travel only inside ssh's stdin, never as arguments and never on the screen. With --use-server the Mac then
// reaches every connector through the gateway (useServer below), so only the server ever refreshes a login.
// The server side is `claude-kit _import` (importBundle below): it writes everything, registers, and prints names.
import { applyPluginServersQuietly } from './plugins.mjs'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { GATEWAY_TOKEN, blockers, thisMachine, loadConnectors, loginsOf, register, saveConnectors, secretsOf, serverMode, setServerMode } from './connectors.mjs'
import { DEFAULT_PORT, GATEWAY_FILE, LOGINS, loadLogins, validPerson, validPort } from './gateway.mjs'
import os from 'node:os'
import { getSecret, hasSecret, secretExists, setSecret, setSecrets } from './secrets.mjs'
import { CONFIG_DIR, HOME, KIT, readJson, tryRun, writeJson } from './util.mjs'
import { localSide, remoteSide, saveMemoryConfig, sshRemote, syncSides, targetOf } from './memsync.mjs'

/** HTTP connectors that log in with OAuth in Claude Code (no key of ours in their headers). */
export const isOAuth = c => (c.type === 'http' || c.type === 'sse') && !secretsOf(c).length

/** Settings that make sense on a Linux server. Hooks are left out: the kit's are macOS-only (focus, lid-awake). */
const SETTINGS_KEYS = ['permissions', 'enabledPlugins', 'extraKnownMarketplaces', 'skipDangerousModePermissionPrompt', 'cleanupPeriodDays']
/** Skills not copied: the desktop app's own (synced per account) and Taskdesk's, which Taskdesk installs on the server. */
export const SKIP_SKILLS = ['synced', 'ui-walkthrough']
/** CLAUDE.md on the server: the Mac's, then this import of the server's kit (assets/server-claude.md). */
export const SERVER_ADDENDUM = '@~/Source/claude-kit/assets/server-claude.md\n' // on a Taskdesk server ~/Source/claude-kit links to /opt/taskdesk/kit

/** The Mac's imports of the kit's profile rules (`@/Users/…/kit/profiles/<p>/CLAUDE.md`) point to a Mac path the
 *  server does not have; on a Taskdesk server the kit is at ~/Source/claude-kit, so they point there (pure). */
export const serverImports = md => md.replace(/^@\S*\/profiles\/([A-Za-z0-9_-]+)\/CLAUDE\.md[ \t]*$/gm, '@~/Source/claude-kit/profiles/$1/CLAUDE.md')

/** A path inside this kit (a skill linked by setup): its path relative to the kit, else null. */
export function kitPath(p, kit = KIT) {
  try {
    const real = fs.realpathSync(p)
    const k = fs.realpathSync(kit)
    return real.startsWith(`${k}${path.sep}`) ? path.relative(k, real) : null
  } catch {
    return null
  }
}
/** The memory folder every session on the server shares (settings.autoMemoryDirectory). */
export const SERVER_MEMORY = '~/.claude/memory'

/**
 * What goes to the server. Pure: everything it reads comes in as arguments.
 * connectors: the kit's; claudeJson: ~/.claude.json (for connectors added outside the kit); secret(name) → value;
 * google: { file name → content } of the Google login folder; creds: Claude Code's credentials item (parsed).
 */
export function collect({ connectors, claudeJson = {}, secret, google = {}, logins = {}, settings = {}, marketplaces = {}, claudeMd = null, addendum = '', withLogins = true }) {
  const out = { connectors: structuredClone(connectors), secrets: {}, google: {}, logins: {}, settings: {}, claudeMd: null }
  const report = { missing: [], signIn: [], extra: [] }
  // HTTP servers registered in Claude Code by hand (e.g. a second Stripe login): the same, as a URL connector.
  for (const [name, s] of Object.entries(claudeJson.mcpServers ?? {})) {
    if (out.connectors[name] || !(s.type === 'http' || s.type === 'sse') || !s.url || s.headers || s.headersHelper) continue
    out.connectors[name] = { source: 'url', type: s.type, url: s.url, login: 'login' }
    report.extra.push(name)
  }
  for (const c of Object.values(out.connectors)) {
    for (const n of secretsOf(c)) {
      if (n in out.secrets) continue
      const v = secret(n)
      if (v == null || v === '') report.missing.push(n)
      else out.secrets[n] = v
    }
  }
  // On the server each person's Google logins sit in their own folder.
  for (const c of Object.values(out.connectors))
    for (const [k, v] of Object.entries(c.env ?? {})) if (typeof v === 'string') c.env[k] = v.replace('${HOME}/.config/claude-kit/', '${CLAUDE_KIT_HOME}/')
  const googleOnes = Object.entries(out.connectors).filter(([, c]) => c.recipe === 'google')
  if (googleOnes.length) {
    for (const [f, content] of Object.entries(google)) if (f.endsWith('.json') && f !== 'oauth_states.json') out.google[f] = content
    for (const [name, c] of googleOnes) if (c.email && !out.google[`${c.email}.json`]) report.signIn.push(name)
  }
  // Claude Code keys its logins "name|hash"; the gateway keeps one per connector: the one for its URL, the newest.
  const norm = u => (u ?? '').replace(/\/+$/, '')
  for (const [name, c] of Object.entries(out.connectors)) {
    if (!isOAuth(c)) continue
    const mine = withLogins ? Object.entries(logins).filter(([k, v]) => k.split('|')[0] === name && v?.accessToken && (!v.serverUrl || norm(v.serverUrl) === norm(c.url))) : []
    mine.sort(([, a], [, b]) => (b.expiresAt ?? 0) - (a.expiresAt ?? 0))
    if (mine.length) out.logins[name] = { serverUrl: c.url, ...mine[0][1] }
    else report.signIn.push(name)
  }
  for (const k of SETTINGS_KEYS) if (settings[k] !== undefined) out.settings[k] = settings[k]
  out.settings.autoMemoryDirectory = SERVER_MEMORY
  // Marketplaces added with `claude plugin marketplace add` live outside settings; the plugins need them too.
  out.marketplaces = { ...Object.fromEntries(Object.entries(marketplaces).map(([k, v]) => [k, { source: v.source }])), ...(settings.extraKnownMarketplaces ?? {}) }
  if (claudeMd != null) out.claudeMd = `${serverImports(claudeMd).replace(/\s*$/, '')}\n\n${addendum}`.replace(/\s*$/, '\n')
  report.signIn.sort()
  return { bundle: out, report }
}

/**
 * The server side: writes what collect() made, hands the logins to the gateway, registers the connectors (through
 * the gateway when b.gateway is set). Logins and Google files the server has already are kept (the server refreshes
 * them; the Mac's copies are older), unless b.force. Returns lines to print.
 */
export function importBundle(b, { claude = 'claude', plugins = true } = {}) {
  const lines = []
  const ok = (what, name) => lines.push(`  ✓ ${what} ${name}`)
  const bad = (what, name, why) => lines.push(`  ✗ ${what} ${name}: ${why}`)
  // One Linux user per person: this user is that person, its agents (Taskdesk's sessions: CLAUDE.md, settings,
  // connectors in ~/.claude.json) are theirs, gateway.json says so. Their connectors go through the gateway too.
  const forAgents = b.agents !== false
  if (!validPerson(b.person) || !validPort(b.port)) throw new Error('An import needs person and port.')
  writeJson(GATEWAY_FILE, { person: b.person, port: b.port })
  ok('gateway.json:', `${b.person}, port ${b.port}`)
  const stored = setSecrets(b.secrets ?? {})
  lines.push(`  ✓ ${stored.length} key(s) in the file store${stored.length ? `: ${stored.sort().join(', ')}` : ''}`)

  const connectors = { ...loadConnectors(), ...(b.connectors ?? {}) }
  saveConnectors(connectors)
  ok('connectors.json:', `${Object.keys(b.connectors ?? {}).length} connector(s)`)

  const gdir = path.join(CONFIG_DIR, 'google')
  if (Object.keys(b.google ?? {}).length) {
    fs.mkdirSync(gdir, { recursive: true, mode: 0o700 })
    fs.chmodSync(gdir, 0o700)
    for (const [f, content] of Object.entries(b.google)) {
      if (f !== path.basename(f)) throw new Error(`Bad file name: ${f}`)
      const dest = path.join(gdir, f)
      if (fs.existsSync(dest) && !b.force) {
        ok('Google login', `${f.replace(/\.json$/, '')} (kept the server's)`)
        continue
      }
      fs.writeFileSync(`${dest}.tmp`, content, { mode: 0o600 })
      fs.renameSync(`${dest}.tmp`, dest)
      ok('Google login', f.replace(/\.json$/, ''))
    }
  }

  if (forAgents && b.claudeMd != null) {
    fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true })
    fs.writeFileSync(path.join(HOME, '.claude', 'CLAUDE.md'), b.claudeMd, { mode: 0o644 })
    lines.push('  ✓ ~/.claude/CLAUDE.md')
  }
  const settingsFile = path.join(HOME, '.claude', 'settings.json')
  if (forAgents && Object.keys(b.settings ?? {}).length) {
    writeJson(settingsFile, { ...readJson(settingsFile, {}), ...b.settings }, { mode: 0o644 })
    ok('settings:', Object.keys(b.settings).join(', '))
  }

  const have = loadLogins()
  const fresh = Object.fromEntries(Object.entries(b.logins ?? {}).filter(([n]) => b.force || !have[n]?.accessToken))
  if (Object.keys(fresh).length) writeJson(LOGINS, { ...have, ...fresh })
  for (const n of Object.keys(b.logins ?? {})) ok('login', `${n}${fresh[n] ? '' : " (kept the server's)"}`)
  if (!Object.keys(b.logins ?? {}).length) lines.push('  · no connector logins to add')

  if (b.gateway) {
    setServerMode(b.gateway)
    ok('connectors through the gateway', b.gateway)
  }
  // Like `apply`, but one connector that fails does not stop the others.
  for (const name of forAgents ? Object.keys(b.connectors ?? {}) : []) {
    const c = connectors[name]
    const missing = blockers(c)
    if (missing.length) {
      bad('connector', name, `waits for ${missing.join(', ')}`)
      continue
    }
    try {
      ok('connector', `${name}${register(name, c) ? '' : ' (already registered)'}`)
    } catch (e) {
      bad('connector', name, e.message.split('\n')[0])
    }
  }

  if (plugins && forAgents) {
    for (const [mk, m] of Object.entries(b.marketplaces ?? b.settings?.extraKnownMarketplaces ?? {})) {
      const src = m?.source?.repo ?? m?.source?.url ?? m?.source?.path
      if (!src) continue
      const r = tryRun(claude, ['plugin', 'marketplace', 'add', src])
      r.ok || /already/i.test(r.out + r.err) ? ok('plugin marketplace', mk) : bad('plugin marketplace', mk, (r.err || r.out).trim().split('\n').pop())
    }
    for (const [id, on] of Object.entries(b.settings?.enabledPlugins ?? {})) {
      if (!on) continue
      const r = tryRun(claude, ['plugin', 'install', id, '--scope', 'user'])
      r.ok || /already/i.test(r.out + r.err) ? ok('plugin', id) : bad('plugin', id, (r.err || r.out).trim().split('\n').pop())
    }
  }
  // A plugin may bring its own copy of a connector the gateway already has (lib/plugins.mjs): off by name.
  if (forAgents) for (const l of applyPluginServersQuietly()) lines.push(`  ${l.startsWith('!') ? '✗' : '✓'} ${l.slice(2)}`)
  return lines
}

const sq = s => `'${String(s).replace(/'/g, `'\\''`)}'`

/** A command for ssh: runs `cmd` with bash as that user, in its home, with ~/.local/bin first on the PATH. */
export const asUser = (user, cmd) => `sudo -u ${sq(user)} -H env PATH="$(getent passwd ${sq(user)} | cut -d: -f6)/.local/bin:/usr/local/bin:/usr/bin:/bin" bash -c ${sq(`set -euo pipefail; cd ~; ${cmd}`)}`

/** What runs on the server (as the user), each with its stdin: skills and memory (tar). */
export const REMOTE = {
  // The kit of the server's Taskdesk (/opt/taskdesk/kit, updated with every Taskdesk deploy), linked as ~/Source/claude-kit.
  kit: 'k=~/Source/claude-kit; K=/opt/taskdesk/kit; [ -x "$K/bin/claude-kit" ] || { echo "  ✗ no Taskdesk kit in $K: install Taskdesk on the server first (scripts/install-server.sh)"; exit 1; }; mkdir -p ~/Source ~/.local/bin; if [ -e "$k" ] && [ "$(readlink "$k")" != "$K" ]; then echo "  ✗ $k is not a link to $K: sudo scripts/kit-adopt-server.sh $(id -un)"; exit 1; fi; ln -sfn "$K" "$k"; ln -sfn "$K/bin/claude-kit" ~/.local/bin/claude-kit; echo "  ✓ ~/Source/claude-kit = the kit of the server\'s Taskdesk ($K, updated with every Taskdesk deploy)"',
  uv: 'if command -v uvx >/dev/null; then echo "  ✓ uv $(uv --version | cut -d" " -f2)"; else curl -LsSf https://astral.sh/uv/install.sh | env UV_NO_MODIFY_PATH=1 sh >/dev/null 2>&1 && echo "  ✓ uv installed in ~/.local/bin"; fi',
  // Into the user's own ~/.config/claude-kit (700): the kit's normal layout there (docs/server.md › Several people).
  import: 'umask 077; mkdir -p ~/.config/claude-kit; chmod 700 ~/.config/claude-kit; node ~/Source/claude-kit/bin/claude-kit _import',
  // The port this user's gateway has (gateway.json, no secret in it) and the ports in use: one JSON line.
  ports: 'g=$(cat ~/.config/claude-kit/gateway.json 2>/dev/null || echo null); u=$(ss -ltnH 2>/dev/null | awk \'{n=split($4,a,":"); print a[n]}\' | sort -un | paste -sd, -); echo "{\\"gateway\\":$g,\\"used\\":[$u]}"',
  // Skills of the kit itself (links into the kit on the Mac): links into the server's kit, so they update with it.
  // stdin: one "name<TAB>path in the kit" per line.
  skillLinks: 'd=~/.claude/skills; mkdir -p "$d"; while IFS="\t" read -r n rel; do [ -n "$n" ] || continue; case "$n/$rel" in *..*|*//*|*" "*|/*|*/*/*/*/*/*/*/*) echo "  ✗ skill $n: bad path"; continue;; esac; [ -e ~/Source/claude-kit/"$rel" ] || { echo "  ✗ skill $n: not in the server\'s kit ($rel)"; continue; }; rm -rf "$d/$n" && ln -sfn ~/Source/claude-kit/"$rel" "$d/$n" && echo "  ✓ skill $n → ~/Source/claude-kit/$rel" || echo "  ✗ skill $n: could not link"; done',
  skills: 'd=~/.claude/skills; t=$(mktemp -d); tar -xf - -C "$t" --warning=no-unknown-keyword; mkdir -p "$d"; for s in "$t"/*; do n=$(basename "$s"); rm -rf "$d/$n"; mv "$s" "$d/$n"; done; rm -rf "$t"; echo "  ✓ skills: $(ls "$d" | tr "\\n" " ")"',
}

/**
 * Reads what export-to sends, on this Mac. Secret values stay in memory and go only into ssh's stdin.
 * names: a dry run reads no value at all (key names, Google file names; connector logins are not looked at).
 */
export function gatherLocal({ withLogins = true, names: namesOnly = false } = {}) {
  const gdir = path.join(CONFIG_DIR, 'google')
  const google = {}
  try {
    for (const f of fs.readdirSync(gdir)) if (f.endsWith('.json')) google[f] = namesOnly ? '' : fs.readFileSync(path.join(gdir, f), 'utf8')
  } catch {}
  const connectors = loadConnectors()
  const claudeJson = readJson(path.join(HOME, '.claude.json'), {})
  const names = [...new Set([...Object.keys(connectors), ...Object.keys(claudeJson.mcpServers ?? {})])]
  let claudeMd = null
  try {
    claudeMd = fs.readFileSync(path.join(HOME, '.claude', 'CLAUDE.md'), 'utf8')
  } catch {}
  return {
    connectors,
    claudeJson,
    secret: namesOnly ? n => (secretExists(n) ? '(set)' : null) : getSecret,
    google,
    logins: withLogins && !namesOnly ? loginsOf(names) : {},
    settings: readJson(path.join(HOME, '.claude', 'settings.json'), {}),
    marketplaces: readJson(path.join(HOME, '.claude', 'plugins', 'known_marketplaces.json'), {}),
    claudeMd,
    withLogins,
  }
}

/** The memory folder this Mac's sessions use: autoMemoryDirectory, else ~/Source's project (where the kit's sessions start), else the current folder's. */
export function localMemory(settings, cwd = process.cwd()) {
  if (settings.autoMemoryDirectory) return settings.autoMemoryDirectory.replace(/^~(?=\/|$)/, HOME)
  const key = p => path.join(HOME, '.claude', 'projects', p.replace(/[^a-zA-Z0-9]/g, '-'), 'memory')
  return [key(path.join(HOME, 'Source')), key(cwd)].find(d => fs.existsSync(d)) ?? null
}

/** The port of a person's own gateway: --port, else the one it has, else the first free from 7391 (pure). */
export function pickPort({ asked, current, used = [] }) {
  if (asked !== undefined) {
    if (!validPort(asked)) throw new Error(`--port: not a port (1024-65535): ${asked}`)
    if (asked !== current && used.includes(asked)) throw new Error(`--port ${asked} is in use on the server.`)
    return asked
  }
  if (validPort(current)) return current
  let p = DEFAULT_PORT
  while (used.includes(p)) p++
  return p
}

/** The gateway's address on the tailnet: http://<MagicDNS name of the host>:<port> (asks the server's tailscale). */
export function gatewayUrl(host, port = DEFAULT_PORT) {
  if (/^https?:\/\//.test(host)) return host.replace(/\/$/, '')
  const r = spawnSync('ssh', ['-o', 'ConnectTimeout=15', host, 'tailscale status --json'], { encoding: 'utf8' })
  const name = r.status === 0 ? JSON.parse(r.stdout).Self?.DNSName?.replace(/\.$/, '') : null
  if (!name) throw new Error(`Could not read the Tailscale name of ${host} (tailscale status on the server).`)
  return `http://${name}:${port}`
}

/** This Mac's person on the server: --person, else the login name. */
export function defaultPerson() {
  const p = os.userInfo().username.toLowerCase().replace(/[^a-z0-9-]/g, '-')
  if (!validPerson(p)) throw new Error('Give the person with --person <name> (a-z, 0-9, -).')
  return p
}

/** HTTP connectors registered in Claude Code by hand (not in connectors.json): taken into the kit, so they can switch too. */
function adoptExtras() {
  const connectors = loadConnectors()
  const { bundle, report } = collect({ connectors, claudeJson: readJson(path.join(HOME, '.claude.json'), {}), secret: () => null, withLogins: false })
  if (report.extra.length) saveConnectors({ ...connectors, ...Object.fromEntries(report.extra.map(n => [n, bundle.connectors[n]])) })
  return report.extra
}

/**
 * `claude-kit use-server <host|url>`: this Mac reaches every connector through the server's gateway. The local
 * definitions are replaced (re-registered as http to the gateway, key from `claude-kit headers`); nothing local is
 * deleted: the old logins stay unused in the Keychain and are listed, so they can be removed by hand later.
 */
export async function useServer(target, { person = defaultPerson(), port, say = console.log, f = fetch } = {}) {
  // Without --port: the port this Mac used for that server before, else 7391.
  const before = serverMode()
  const base = gatewayUrl(target, port ?? (before ? Number(new URL(before).port) || DEFAULT_PORT : DEFAULT_PORT))
  const url = /\/u\/[^/]+$/.test(base) ? base : `${base}/u/${person}`
  const token = getSecret(GATEWAY_TOKEN)
  if (!token) throw new Error(`No ${GATEWAY_TOKEN} on this Mac: run claude-kit export-to <host> first.`)
  let names
  try {
    const r = await f(`${url}/connectors`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    names = (await r.json()).connectors
  } catch (e) {
    throw new Error(`The gateway at ${url} does not answer (${e.message}). Is Tailscale on, and did export-to run?`)
  }
  const extra = adoptExtras()
  if (extra.length) say(`  taken into the kit: ${extra.join(', ')}`)
  setServerMode(url)
  const connectors = loadConnectors()
  for (const [name, c] of Object.entries(connectors)) {
    if (thisMachine(c)) {
      register(name, c, { keepLogins: true })
      say(`  · ${name}: stays on this Mac (it drives this machine)`)
      continue
    }
    if (!names.includes(name)) {
      say(`  ✗ ${name}: not on the server (run export-to again); it switches with the next apply`)
      continue
    }
    try {
      register(name, c, { keepLogins: true })
      say(`  ✓ ${name} → ${url}/mcp/${name}`)
    } catch (e) {
      say(`  ✗ ${name}: ${e.message.split('\n')[0]}`)
    }
  }
  const keys = [...new Set(Object.values(connectors).flatMap(secretsOf))].filter(n => n !== GATEWAY_TOKEN && hasSecret(n)).sort()
  const logins = [...new Set(Object.keys(loginsOf(Object.keys(connectors))).map(k => k.split('|')[0]))].sort()
  say(`\nThis Mac now uses the connectors on the server (${url}). Restart open Claude sessions and the desktop app, so they connect there too.`)
  say('Unused on this Mac from now on (kept; delete by hand once the server works, or keep them for claude-kit use-local):')
  if (keys.length) say(`  keys in the Keychain (service "claude-kit"): ${keys.join(', ')}  →  claude-kit secret rm NAME`)
  if (fs.existsSync(path.join(CONFIG_DIR, 'google'))) say(`  Google logins: ${path.join(CONFIG_DIR, 'google').replace(HOME, '~')}`)
  if (logins.length) say(`  connector logins in Claude Code's Keychain item: ${logins.join(', ')}`)
}

/** `claude-kit use-local`: back to connectors on this Mac (its own keys and logins; a login the server renewed since may ask again). */
export function useLocal({ say = console.log } = {}) {
  if (!serverMode()) return say('This Mac already runs its connectors itself.')
  setServerMode(null)
  for (const [name, c] of Object.entries(loadConnectors())) {
    const missing = blockers(c)
    if (missing.length) {
      say(`  ✗ ${name}: waits for ${missing.join(', ')}`)
      continue
    }
    try {
      register(name, c, { keepLogins: true })
      say(`  ✓ ${name} (on this Mac)`)
    } catch (e) {
      say(`  ✗ ${name}: ${e.message.split('\n')[0]}`)
    }
  }
  say('Restart open Claude sessions and the desktop app. A connector whose login the server renewed may ask for a login again (/mcp).')
}

/** One Linux user per person: the user td-<person> belongs to that person. Without --user: td-<--person or login name>. */
export function layoutFor(user, person) {
  if (!user) {
    const p = person ?? defaultPerson()
    if (!validPerson(p)) throw new Error('--person: a-z, 0-9 and -, up to 40 characters.')
    return { user: `td-${p}`, person: p }
  }
  const own = user.match(/^td-([a-z0-9][a-z0-9-]{0,39})$/)?.[1]
  if (!own) throw new Error(`--user ${user}: each person has their own Linux user td-<person> on the server.`)
  if (person && person !== own) throw new Error(`The user ${user} belongs to ${own}, not ${person}.`)
  return { user, person: own }
}

/** `claude-kit export-to <host> [--user td-<person>] [--port n] [--use-server] [--no-logins] [--force] [--restart] [--dry-run]` */
export async function exportTo(host, { user: askedUser, person: asked, port: askedPort, withLogins = true, restart = null, dryRun = false, memory, switchMac = false, force = false, agents = true } = {}) {
  const { user, person } = layoutFor(askedUser, asked)
  const say = s => console.log(s)
  const ssh = (cmd, input, stdio = ['pipe', 'inherit', 'inherit']) => spawnSync('ssh', ['-o', 'ConnectTimeout=15', host, cmd], { input, stdio, maxBuffer: 1 << 28 })
  const as = cmd => asUser(user, cmd)
  const local = gatherLocal({ withLogins, names: dryRun })
  // The server part of CLAUDE.md is an import of the server's own kit, so a kit update reaches it without an export.
  const addendum = SERVER_ADDENDUM
  const { bundle, report } = collect({ ...local, addendum })
  const memDir = memory ?? localMemory(local.settings)
  const skillsDir = path.join(HOME, '.claude', 'skills')
  const allSkills = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir).filter(s => !s.startsWith('.') && !SKIP_SKILLS.includes(s)) : []
  const kitSkills = Object.fromEntries(allSkills.map(s => [s, kitPath(path.join(skillsDir, s))]).filter(([, rel]) => rel))
  const skills = allSkills.filter(s => !kitSkills[s])

  say(`claude-kit export-to ${host} (user ${user}, person ${person})`)
  say(`  connectors: ${Object.keys(bundle.connectors).sort().join(', ')}`)
  if (report.extra.length) say(`  also (registered outside the kit): ${report.extra.join(', ')}`)
  say(`  keys: ${Object.keys(bundle.secrets).sort().join(', ') || '(none)'}`)
  if (report.missing.length) say(`  ✗ keys missing on this Mac (connectors that need them stay off): ${report.missing.join(', ')}`)
  say(`  Google logins: ${Object.keys(bundle.google).map(f => f.replace(/\.json$/, '')).join(', ') || '(none)'}`)
  say(`  connector logins: ${dryRun ? '(dry run: not read)' : Object.keys(bundle.logins).sort().join(', ') || '(none)'}`)
  say(`  skills: ${allSkills.join(', ') || '(none)'}${Object.keys(kitSkills).length ? ` (from the kit, linked: ${Object.keys(kitSkills).join(', ')})` : ''}; memory: ${memDir ? memDir.replace(HOME, '~') : '(none)'} ⇄ ${SERVER_MEMORY} (merged, the server's is the main copy)`)
  say(`  gateway: service taskdesk-gateway@${user} on 127.0.0.1 and the Tailscale address, port ${askedPort ?? 'its own (or the first free from 7391)'}, /u/${person}/${switchMac ? '; then this Mac switches to it' : ''}`)
  if (dryRun) return say('Dry run: no key, login or file content read, nothing sent.')

  const r = spawnSync('ssh', ['-o', 'ConnectTimeout=15', host, asUser(user, REMOTE.ports)], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`The user ${user} on ${host} is not there or not reachable with sudo (exit ${r.status}).`)
  const s = JSON.parse(r.stdout)
  const port = pickPort({ asked: askedPort, current: s.gateway?.port, used: s.used })

  // The gateway's key: made here once, kept in this Mac's Keychain and in the server's store.
  if (!hasSecret(GATEWAY_TOKEN)) setSecret(GATEWAY_TOKEN, crypto.randomBytes(32).toString('base64url'))
  bundle.secrets[GATEWAY_TOKEN] = getSecret(GATEWAY_TOKEN)
  bundle.gateway = `http://127.0.0.1:${port}/u/${person}`
  bundle.person = person
  bundle.port = port
  bundle.agents = agents
  bundle.force = force

  const step = (label, r) => {
    if (r.status !== 0) throw new Error(`${label} failed (exit ${r.status ?? r.signal ?? r.error?.message})`)
  }
  say('\n1. kit')
  step('kit', ssh(as(REMOTE.kit), ''))
  if (Object.values(bundle.connectors).some(c => c.requires?.includes('uvx'))) step('uv', ssh(as(REMOTE.uv)))

  say('\n2. keys, connectors, logins, CLAUDE.md, settings')
  step('import', ssh(as(REMOTE.import), JSON.stringify(bundle)))

  say('\n3. skills and memory')
  if (Object.keys(kitSkills).length) {
    const list = Object.entries(kitSkills).map(([n, rel]) => `${n}\t${rel}\n`).join('')
    step('skill links', ssh(as(REMOTE.skillLinks), list))
  }
  if (skills.length) {
    const tar = spawnSync('tar', ['-C', skillsDir, '-chf', '-', '--no-xattrs', ...skills], { env: { ...process.env, COPYFILE_DISABLE: '1' }, maxBuffer: 1 << 28 })
    step('tar skills', tar)
    step('skills', ssh(as(REMOTE.skills), tar.stdout))
  }
  // The server's memory is the main copy: never copied over, merged both ways (lib/memsync.mjs), and from now on
  // the Mac's sync job keeps the two the same.
  if (memDir && fs.existsSync(memDir)) {
    const lines = syncSides(localSide(memDir), remoteSide(sshRemote(host, user), SERVER_MEMORY), { target: targetOf(host, user, SERVER_MEMORY, memDir) })
    say(lines.length ? lines.map(l => `  ✓ memory: ${l}`).join('\n') : `  ✓ memory: the same on both sides (${SERVER_MEMORY})`)
    saveMemoryConfig({ host, user, remote: SERVER_MEMORY, local: memory ?? null })
    say(`  ✓ memory sync with ${host} (${user}) every 10 minutes from the sync job (claude-kit memory)`)
  }

  say('\n4. connector gateway')
  step('gateway', ssh(gatewayInstall(user, { port }), ''))

  if (restart) {
    say(`\n   restart ${restart}`)
    step('restart', ssh(`if systemctl cat ${sq(restart)} >/dev/null 2>&1; then sudo systemctl restart ${sq(restart)} && echo "  ✓ restarted"; else echo "  · no service ${restart}"; fi`))
  }
  if (switchMac) {
    say('\n5. this Mac → the gateway')
    await useServer(host, { person, port })
  } else say(`\nThis Mac still runs its connectors itself. Switch it with: claude-kit use-server ${host} --person ${person}${port !== DEFAULT_PORT ? ` --port ${port}` : ''}`)
  if (report.signIn.length) {
    say(`\nSign in once on the server (no login on this Mac to copy): ${report.signIn.join(', ')}`)
    say(`  In a Taskdesk terminal (or ssh ${host}, then sudo -u ${user} -i): claude-kit gateway login <name>`)
  }
  return report
}

/**
 * Root part of export-to: Taskdesk's template unit taskdesk-gateway@.service (scripts/install-server.sh), instance =
 * the user (its home must be /home/<user>; the port comes from the user's gateway.json), enabled and (re)started,
 * then where it listens.
 */
export function gatewayInstall(user, { port = DEFAULT_PORT } = {}) {
  const u = `taskdesk-gateway@${user}`
  return (
    `set -e; [ -f /etc/systemd/system/taskdesk-gateway@.service ] || { echo "  ✗ taskdesk-gateway@.service is not installed: install Taskdesk on the server first (scripts/install-server.sh)"; exit 1; }; ` +
    `[ "$(getent passwd ${sq(user)} | cut -d: -f6)" = /home/${user} ] || { echo "  ✗ the home of ${user} is not /home/${user}"; exit 1; }; ` +
    `sudo systemctl enable ${sq(u)} >/dev/null 2>&1; sudo systemctl restart ${sq(u)}; ` +
    `for i in $(seq 20); do curl -fsS -o /dev/null http://127.0.0.1:${port}/health 2>/dev/null && break; sleep 0.5; done; ` +
    `curl -fsS -o /dev/null http://127.0.0.1:${port}/health && echo "  ✓ ${u} running" || { echo "  ✗ ${u} does not answer: journalctl -u ${u}"; exit 1; }; ` +
    `echo "  ✓ listens on: $(ss -ltnH "sport = :${port}" | awk '{print $4}' | tr '\\n' ' ')"`
  )
}
