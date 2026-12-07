// Cua Driver (github.com/trycua/cua) on a Windows PC, kept by the desktop app, so the server's agents can use the PC's
// apps in the background (`cua_pc`), as they use a Mac's through `cua_mac` (there scripts/install.sh and
// scripts/cua-maintain.sh keep it). Started by main.cjs while the app shows a Taskdesk server (computeragent.cjs).
//
//   - Missing: installed. Present: once a day, updated to the newest stable release (`cua-driver-rs-v<x.y.z>`, the
//     tag decides: trycua marks every release as a prerelease on GitHub) that is out for 3 days (the repo's
//     supply-chain rule), never an older one.
//   - How: the release's own zip of exactly that version for this PC (`cua-driver-rs-<v>-windows-<arch>.zip`), checked
//     against the release's SHA256SUMS and GitHub's digest of both files, unpacked by .NET's ZipFile (it refuses
//     entries outside the folder) into a folder of Taskdesk's own (%LOCALAPPDATA%\Taskdesk\cua-driver\<version>), and
//     used only when every .exe in it carries a valid Authenticode signature of Cua AI, Inc. (as trycua's install.ps1
//     checks). No script of trycua runs: install.ps1 loads a helper module from the cua.ai website, unpinned and
//     unchecked. No admin, no UAC prompt, no daemon (a bare `cua-driver mcp` owns its runtime on Windows), no change
//     to the PATH or to other agents' settings. `current` in that folder names the driver in use; older versions go.
//   - Quiet: never blocks the app, never asks; one line per step in the app's log. A failed try is tried again the
//     next day. TASKDESK_CUA=0: nothing (no install, no computer use); TASKDESK_CUA_UPDATE=0: no updates (as on a Mac).
//
// Linux desktops: nothing is installed (no signed Linux installer we can run unattended); a `cua-driver` the person
// installed themselves is found and offered all the same (`find`). Pure parts are exported for cuadriver.test.cjs.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const DAY = 24 * 3600_000;
/** A release is used only once it is out this long (pnpm's minimumReleaseAge, Dependabot's cooldown). */
const MIN_AGE_MS = 3 * DAY;
const RELEASES = 'https://api.github.com/repos/trycua/cua/releases?per_page=100';
/** trycua's monorepo publishes many kinds of releases (100 are about 10 days): look further back, up to this many pages. */
const RELEASE_PAGES = 5;
const INSTALL_TIMEOUT_MS = 10 * 60_000;

const parse = (v) => /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v ?? '').trim())?.slice(1).map(Number) ?? null;
/** a > b (x.y.z). */
function newer(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/**
 * The release to install: the newest stable one out for 3 days, newer than `installed` (none installed: the newest
 * such one), or null. The same rule as scripts/cua-update.mjs on a Mac: no check of GitHub's prerelease flag (trycua
 * sets it on every cua-driver-rs release), the tag tells stable (`cua-driver-rs-v1.2.3`) from nightly.
 */
function pickRelease(releases, installed, now = Date.now()) {
  if (!Array.isArray(releases)) return null;
  if (installed != null && !parse(installed)) return null;
  let best = null;
  for (const r of releases) {
    const v = /^cua-driver-rs-v(\d+\.\d+\.\d+)$/.exec(r?.tag_name ?? '')?.[1];
    if (!v || r.draft) continue;
    const at = Date.parse(r.published_at ?? '');
    if (!Number.isFinite(at) || now - at < MIN_AGE_MS) continue;
    if (installed != null && !newer(v, installed)) continue;
    if (!best || newer(v, best.version)) best = { version: v, release: r };
  }
  return best;
}

/** The version in `cua-driver --version`'s output ("cua-driver 0.72.0"), or null. */
const versionOf = (out) => /(\d+\.\d+\.\d+)/.exec(String(out ?? ''))?.[1] ?? null;

/** SHA256SUMS ("<hex>  <name>" lines; also the older checksums.txt inside a Markdown fence) as name → hex. */
function parseSums(text) {
  const out = new Map();
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^([a-f0-9]{64})\s+\*?(\S+)\s*$/i.exec(line.trim());
    if (m) out.set(m[2], m[1].toLowerCase());
  }
  return out;
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
/** GitHub's own digest of an asset ("sha256:<hex>"), or null when the release has none. */
const digestOf = (asset) => /^sha256:([a-f0-9]{64})$/i.exec(asset?.digest ?? '')?.[1].toLowerCase() ?? null;

/** The zip of this PC's build ("x64" → x86_64, "arm64"), or null when trycua has none for it. */
function zipName(version, arch = process.arch) {
  const a = arch === 'x64' ? 'x86_64' : arch === 'arm64' ? 'arm64' : null;
  return a ? `cua-driver-rs-${version}-windows-${a}.zip` : null;
}

/**
 * Why these downloads must not be used, or null: the zip must be listed in SHA256SUMS with its exact hash, and both
 * files must match GitHub's own digest of the asset (required: every cua-driver-rs release has them).
 */
function checkDownloads({ zip, name, sums, zipAsset, sumsAsset }) {
  const want = parseSums(sums.toString('utf8')).get(name);
  if (!want) return `${name} is not in the release's SHA256SUMS`;
  if (sha256(zip) !== want) return `${name} does not match SHA256SUMS`;
  const d1 = digestOf(zipAsset);
  if (!d1) return `${name} has no digest on GitHub`;
  if (sha256(zip) !== d1) return `${name} does not match GitHub's digest`;
  const d2 = digestOf(sumsAsset);
  if (!d2) return 'SHA256SUMS has no digest on GitHub';
  if (sha256(sums) !== d2) return 'SHA256SUMS does not match GitHub\'s digest';
  return null;
}

/** Where trycua's own installer puts the driver (a person who installed it themselves), or null. */
function windowsBin(env = process.env) {
  return env.LOCALAPPDATA ? path.win32.join(env.LOCALAPPDATA, 'Programs', 'Cua', 'cua-driver', 'bin', 'cua-driver.exe') : null;
}

/** Taskdesk's own folder for the driver: one folder per version, `current` names the .exe in use. */
function ownRoot(env = process.env, paths = path) {
  return env.LOCALAPPDATA ? paths.join(env.LOCALAPPDATA, 'Taskdesk', 'cua-driver') : null;
}

/** Windows PowerShell by its full path (always there on Windows 10 and 11): no program of the PATH stands in for it. */
function powershellPath(env = process.env) {
  return path.win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/**
 * Unpacks the checked zip into `dest` and checks it: nothing outside `dest`, a cua-driver.exe, and every .exe signed
 * by Cua AI, Inc. (valid Authenticode). A fixed script; the paths go in through the environment, never into its text.
 */
const UNPACK = [
  "$ErrorActionPreference = 'Stop'",
  // From Windows PowerShell's own folder: a PSModulePath inherited from PowerShell 7 (the app started from pwsh)
  // otherwise hides Get-AuthenticodeSignature.
  "Import-Module (Join-Path $PSHOME 'Modules\\Microsoft.PowerShell.Security\\Microsoft.PowerShell.Security.psd1')",
  'Add-Type -AssemblyName System.IO.Compression.FileSystem',
  '[System.IO.Compression.ZipFile]::ExtractToDirectory($env:TD_CUA_ZIP, $env:TD_CUA_DEST)',
  "$root = [System.IO.Path]::GetFullPath($env:TD_CUA_DEST).TrimEnd('\\') + '\\'",
  '$files = @(Get-ChildItem -LiteralPath $env:TD_CUA_DEST -Recurse -File -Force)',
  'foreach ($f in $files) { if (-not $f.FullName.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) { throw "outside the folder: $($f.FullName)" } }',
  "$exes = @($files | Where-Object { $_.Extension -eq '.exe' })",
  "$main = @($exes | Where-Object { $_.Name -eq 'cua-driver.exe' })",
  "if ($main.Count -ne 1) { throw 'no single cua-driver.exe in the zip' }",
  'foreach ($f in $exes) {',
  '  $s = Get-AuthenticodeSignature -LiteralPath $f.FullName',
  '  if ($s.Status -ne \'Valid\') { throw "invalid Authenticode signature on $($f.Name): $($s.StatusMessage)" }',
  '  if ($s.SignerCertificate.Subject -notmatch \'CN="?Cua AI, Inc\\."?\') { throw "unexpected signer on $($f.Name): $($s.SignerCertificate.Subject)" }',
  '}',
  // Relative to the folder: Windows may name the same folder in its short (8.3) and long form.
  'Write-Output $main[0].FullName.Substring($root.Length)',
].join('\n');

/** The unpack step's command line: Windows PowerShell by its full path, the fixed script, the paths in the env. */
function unpackCommand(zip, dest, env = process.env) {
  return {
    bin: powershellPath(env),
    args: ['-NoProfile', '-NonInteractive', '-Command', UNPACK],
    env: { TD_CUA_ZIP: zip, TD_CUA_DEST: dest },
  };
}

/** Cua Driver sends no telemetry from Taskdesk's runs (as private.ts does on a Mac). */
const TELEMETRY_OFF = { CUA_DRIVER_RS_TELEMETRY_ENABLED: '0', DO_NOT_TRACK: '1' };

/** What the person turned off: TASKDESK_CUA=0 everything, TASKDESK_CUA_UPDATE=0 the updates. */
function wanted(env = process.env) {
  const on = env.TASKDESK_CUA !== '0';
  return { on, install: on, update: on && env.TASKDESK_CUA_UPDATE !== '0' };
}

/** A check is due once a day (from the last try, failed or not). */
const due = (state, now = Date.now()) => !(Number(state?.checked) > 0) || now - Number(state.checked) >= DAY || Number(state.checked) > now;

const readText = (p) => {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
};

/**
 * The driver here: Windows the one Taskdesk keeps (`current`, only a path inside its own folder), else one trycua's
 * installer put there; Linux a `cua-driver` on the PATH or in ~/.local/bin. null when none.
 */
function find({ platform, env = process.env, home = os.homedir(), exists = fs.existsSync, read = readText, paths = path } = {}) {
  if (!wanted(env).on) return null;
  if (platform === 'windows') {
    const root = ownRoot(env, paths);
    const cur = root ? String(read(paths.join(root, 'current')) ?? '').trim() : '';
    const rel = cur && paths.isAbsolute(cur) ? paths.relative(root, cur) : '';
    if (rel && !rel.startsWith('..') && !paths.isAbsolute(rel) && paths.basename(cur).toLowerCase() === 'cua-driver.exe' && exists(cur)) return cur;
    const p = windowsBin(env);
    return p && exists(p) ? p : null;
  }
  if (platform !== 'linux') return null;
  for (const dir of [...String(env.PATH || '').split(':').filter(Boolean), path.posix.join(home, '.local', 'bin')]) {
    const p = path.posix.join(dir, 'cua-driver');
    if (exists(p)) return p;
  }
  return null;
}

function runFile(bin, args, { env, timeout }) {
  return new Promise((resolve) => {
    execFile(bin, args, { env: { ...process.env, ...env }, timeout, windowsHide: true, maxBuffer: 8 << 20 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : null) : 0, out: `${stdout || ''}${stderr || ''}`, error: err && typeof err.code !== 'number' ? err.message : null });
    });
  });
}

async function download(fetchImpl, url) {
  const res = await fetchImpl(url, { redirect: 'follow', headers: { 'user-agent': 'taskdesk-desktop' }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Keeps the driver on this computer. `onChange` after an install or update (the computer agent then tells the server
 * at once). Everything is injectable for the tests.
 */
function createKeeper({ platform, arch = process.arch, env = process.env, stateFile, tmpRoot = os.tmpdir(), fetchImpl = globalThis.fetch, run = runFile, exists = fs.existsSync, read = readText, log = () => {}, onChange = () => {}, now = Date.now, firstAfter = 60_000, every = 3600_000 } = {}) {
  let busy = null;
  let timer = null;
  let first = null;
  const readState = () => {
    try {
      return JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {};
    } catch {
      return {};
    }
  };
  const writeState = (s) => {
    try {
      fs.mkdirSync(path.dirname(stateFile), { recursive: true });
      fs.writeFileSync(stateFile, JSON.stringify(s));
    } catch {
      // next time
    }
  };
  const bin = () => find({ platform, env, exists, read });

  async function installedVersion(p) {
    const r = await run(p, ['--version'], { env: TELEMETRY_OFF, timeout: 20_000 });
    return r.code === 0 ? versionOf(r.out) : null;
  }

  async function checkNow() {
    const want = wanted(env);
    if (platform !== 'windows' || !want.install) return { did: 'nothing' };
    const have = bin();
    const version = have ? await installedVersion(have) : null;
    const state = readState();
    // Installed but unreadable (a broken install): install again like a missing one.
    if (have && version && (!want.update || !due(state, now()))) return { did: 'nothing', version };
    // Missing (or broken): at once, but after a failed try only the next day.
    if (!version && state.failed && !due(state, now())) return { did: 'nothing' };
    writeState({ ...state, checked: now() });
    let pick = null;
    for (let page = 1; page <= RELEASE_PAGES && !pick; page++) {
      const res = await fetchImpl(`${RELEASES}&page=${page}`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'taskdesk-desktop' }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`GitHub releases: HTTP ${res.status}`);
      const list = await res.json();
      pick = pickRelease(list, version, now());
      // A newer stable release on a later page than an older one is not possible (newest first): the first hit wins.
      if (!Array.isArray(list) || list.length < 100) break;
    }
    if (!pick) return { did: 'nothing', version };
    const name = zipName(pick.version, arch);
    if (!name) throw new Error(`Cua Driver has no Windows build for ${arch}`);
    const root = ownRoot(env);
    if (!root) throw new Error('no LOCALAPPDATA');
    const assets = Array.isArray(pick.release.assets) ? pick.release.assets : [];
    const zipAsset = assets.find((x) => x?.name === name);
    const sumsAsset = assets.find((x) => x?.name === 'SHA256SUMS');
    if (!zipAsset || !sumsAsset) throw new Error(`${pick.version} has no ${name} or SHA256SUMS`);
    log(`${version ? `updating ${version} →` : 'installing'} ${pick.version}`);
    const [zip, sums] = await Promise.all([download(fetchImpl, zipAsset.browser_download_url), download(fetchImpl, sumsAsset.browser_download_url)]);
    const bad = checkDownloads({ zip, name, sums, zipAsset, sumsAsset });
    if (bad) throw new Error(`refused: ${bad}`);
    // A folder of its own for the checked zip; the driver goes into a fresh folder, renamed into place once checked.
    const tmp = fs.mkdtempSync(path.join(tmpRoot, 'taskdesk-cua-'));
    fs.mkdirSync(root, { recursive: true });
    const stage = fs.mkdtempSync(path.join(root, `.stage-${pick.version}-`));
    const dest = path.join(root, pick.version);
    let exe;
    try {
      const file = path.join(tmp, name);
      fs.writeFileSync(file, zip);
      const cmd = unpackCommand(file, stage, env);
      const r = await run(cmd.bin, cmd.args, { env: cmd.env, timeout: INSTALL_TIMEOUT_MS });
      if (r.code !== 0) throw new Error(`unpack exit ${r.code ?? 'none'}${r.error ? ` (${r.error})` : ''}: ${String(r.out).trim().split(/\r?\n/).slice(-3).join(' | ')}`);
      const rel = (String(r.out).trim().split(/\r?\n/).pop() ?? '').trim();
      if (!rel || path.isAbsolute(rel) || path.normalize(rel).split(/[\\/]/).includes('..') || path.basename(rel).toLowerCase() !== 'cua-driver.exe') throw new Error(`unpack named ${rel || 'nothing'}`);
      fs.rmSync(dest, { recursive: true, force: true });
      fs.renameSync(stage, dest);
      exe = path.join(dest, rel);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.rmSync(stage, { recursive: true, force: true });
    }
    const got = await installedVersion(exe);
    if (got !== pick.version) throw new Error(`unpacked, but cua-driver reports ${got ?? 'nothing'} instead of ${pick.version}`);
    fs.writeFileSync(path.join(root, 'current'), exe);
    // Older versions go (one still running keeps its files locked: it goes the next time).
    for (const d of fs.readdirSync(root)) {
      if (d === pick.version || d === 'current') continue;
      try {
        fs.rmSync(path.join(root, d), { recursive: true, force: true });
      } catch {
        // in use
      }
    }
    writeState({ checked: now(), version: got });
    log(`ready: ${got}`);
    onChange();
    return { did: version ? 'updated' : 'installed', version: got };
  }

  /** One check (never two at once); errors go to the log, never further. */
  function check() {
    busy ??= checkNow()
      .catch((e) => {
        const s = readState();
        writeState({ ...s, failed: true });
        log(`failed: ${e?.message || e} (trying again tomorrow)`);
        return { did: 'failed', error: String(e?.message || e) };
      })
      .finally(() => (busy = null));
    return busy;
  }

  return {
    check,
    /** The driver's path when it is there (and not turned off), else null. */
    path: bin,
    start() {
      if (platform !== 'windows' || !wanted(env).install || timer || first) return;
      first = setTimeout(() => void check(), firstAfter);
      first.unref?.();
      timer = setInterval(() => void check(), every);
      timer.unref?.();
    },
    stop() {
      clearTimeout(first);
      clearInterval(timer);
      first = timer = null;
    },
  };
}

module.exports = { MIN_AGE_MS, newer, pickRelease, versionOf, parseSums, zipName, checkDownloads, windowsBin, ownRoot, powershellPath, unpackCommand, UNPACK, wanted, due, find, createKeeper, TELEMETRY_OFF };
