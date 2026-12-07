// Cua Driver on a Windows PC (cuadriver.cjs): which release, the checks before the installer runs, its command line,
// the daily rhythm, the switches, and a whole install and update against a fake GitHub and a fake installer. Runs on
// Linux and in the Windows CI job (the platform is passed in; nothing here runs PowerShell).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const c = require('./cuadriver.cjs');

const DAY = 24 * 3600_000;
const NOW = Date.parse('2026-12-10T12:00:00Z');
const rel = (tag, daysAgo, extra = {}) => ({ tag_name: tag, published_at: new Date(NOW - daysAgo * DAY).toISOString(), prerelease: true, draft: false, assets: [], ...extra });

test('release: the newest stable one out for 3 days, newer than the installed one; the tag decides, not the prerelease flag', () => {
  const list = [rel('cua-driver-rs-v0.73.3', 0.5), rel('cua-driver-rs-v0.73.0', 7), rel('cua-driver-rs-v0.72.0', 8), rel('nightly-cua-driver-rs-v0.74.0', 9), rel('cua-driver-v9.0.0', 9), rel('cua-driver-rs-v0.80.0', 9, { draft: true })];
  assert.equal(c.pickRelease(list, null, NOW)?.version, '0.73.0', 'a first install takes the newest old-enough one');
  assert.equal(c.pickRelease(list, '0.72.0', NOW)?.version, '0.73.0');
  assert.equal(c.pickRelease(list, '0.73.0', NOW), null, 'nothing newer is old enough');
  assert.equal(c.pickRelease(list, '0.74.0', NOW), null, 'never back');
  assert.equal(c.pickRelease(list, 'garbage', NOW), null);
  assert.equal(c.pickRelease('nope', null, NOW), null);
  assert.equal(c.pickRelease([rel('cua-driver-rs-v0.73.3', 3)], '0.72.0', NOW)?.version, '0.73.3', 'exactly 3 days counts');
});

test('versions and checksum files', () => {
  assert.equal(c.versionOf('cua-driver 0.72.0\n'), '0.72.0');
  assert.equal(c.versionOf(''), null);
  assert.ok(c.newer('0.10.0', '0.9.9'));
  assert.ok(!c.newer('0.9.9', '0.10.0'));
  const sums = c.parseSums(`${'a'.repeat(64)}  install.ps1\r\n${'B'.repeat(64)} *cua.zip\n\`\`\`\nnot a line\n`);
  assert.equal(sums.get('install.ps1'), 'a'.repeat(64));
  assert.equal(sums.get('cua.zip'), 'b'.repeat(64));
  assert.equal(sums.size, 2);
});

const hex = (b) => crypto.createHash('sha256').update(b).digest('hex');

test('the zip is used only when it matches SHA256SUMS and GitHub\'s digests (both required)', () => {
  const name = 'cua-driver-rs-0.73.0-windows-x86_64.zip';
  const zip = Buffer.from('zip bytes');
  const sums = Buffer.from(`${hex(zip)}  ${name}\n${'0'.repeat(64)}  other.zip\n`);
  const zipAsset = { name, digest: `sha256:${hex(zip)}` };
  const sumsAsset = { name: 'SHA256SUMS', digest: `sha256:${hex(sums)}` };
  assert.equal(c.checkDownloads({ zip, name, sums, zipAsset, sumsAsset }), null);
  assert.match(c.checkDownloads({ zip, name, sums, zipAsset: { name }, sumsAsset }), /no digest on GitHub/);
  assert.match(c.checkDownloads({ zip, name, sums, zipAsset, sumsAsset: {} }), /SHA256SUMS has no digest/);
  assert.match(c.checkDownloads({ zip: Buffer.from('evil'), name, sums, zipAsset, sumsAsset }), /does not match SHA256SUMS/);
  assert.match(c.checkDownloads({ zip, name, sums: Buffer.from(`${'0'.repeat(64)}  other.zip\n`), zipAsset, sumsAsset }), /not in the release/);
  assert.match(c.checkDownloads({ zip, name, sums, zipAsset: { digest: `sha256:${'1'.repeat(64)}` }, sumsAsset }), /GitHub's digest/);
  assert.match(c.checkDownloads({ zip, name, sums, zipAsset, sumsAsset: { digest: `sha256:${'1'.repeat(64)}` } }), /SHA256SUMS does not match/);
});

test('the unpack step: Windows PowerShell by its full path, a fixed script, paths only in the env, signatures checked', () => {
  assert.equal(c.zipName('0.73.0', 'x64'), 'cua-driver-rs-0.73.0-windows-x86_64.zip');
  assert.equal(c.zipName('0.73.0', 'arm64'), 'cua-driver-rs-0.73.0-windows-arm64.zip');
  assert.equal(c.zipName('0.73.0', 'ia32'), null);
  const cmd = c.unpackCommand('C:\\T\\x.zip', 'C:\\L\\Taskdesk\\cua-driver\\.stage', { SystemRoot: 'C:\\Windows' });
  assert.equal(cmd.bin, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.deepEqual(cmd.args, ['-NoProfile', '-NonInteractive', '-Command', c.UNPACK]);
  assert.deepEqual(cmd.env, { TD_CUA_ZIP: 'C:\\T\\x.zip', TD_CUA_DEST: 'C:\\L\\Taskdesk\\cua-driver\\.stage' });
  assert.ok(!c.UNPACK.includes('C:\\'), 'no path inside the script text');
  assert.match(c.UNPACK, /ZipFile\]::ExtractToDirectory/);
  assert.match(c.UNPACK, /Get-AuthenticodeSignature/);
  assert.match(c.UNPACK, /Cua AI, Inc/);
  assert.doesNotMatch(c.UNPACK, /Invoke-WebRequest|Invoke-Expression|iex |https?:/, 'nothing is fetched');
  assert.deepEqual(c.UNPACK.match(/Import-Module .*/g), ["Import-Module (Join-Path $PSHOME 'Modules\\Microsoft.PowerShell.Security\\Microsoft.PowerShell.Security.psd1')"], 'only Windows PowerShell\'s own module');
  assert.equal(c.windowsBin({ LOCALAPPDATA: 'C:\\Users\\ann\\AppData\\Local' }), 'C:\\Users\\ann\\AppData\\Local\\Programs\\Cua\\cua-driver\\bin\\cua-driver.exe');
  assert.equal(c.ownRoot({ LOCALAPPDATA: 'C:\\L' }, path.win32), 'C:\\L\\Taskdesk\\cua-driver');
  assert.equal(c.windowsBin({}), null);
});

test('switches and the daily rhythm', () => {
  assert.deepEqual(c.wanted({}), { on: true, install: true, update: true });
  assert.deepEqual(c.wanted({ TASKDESK_CUA_UPDATE: '0' }), { on: true, install: true, update: false });
  assert.deepEqual(c.wanted({ TASKDESK_CUA: '0' }), { on: false, install: false, update: false });
  assert.ok(c.due({}, NOW));
  assert.ok(!c.due({ checked: NOW - DAY + 1000 }, NOW));
  assert.ok(c.due({ checked: NOW - DAY }, NOW));
  assert.ok(c.due({ checked: NOW + DAY }, NOW), 'a clock set back does not stop it for long');
});

test('find: the installed .exe on Windows, a cua-driver on the PATH or in ~/.local/bin on Linux, nothing when off', () => {
  const env = { LOCALAPPDATA: 'C:\\L' };
  const exe = c.windowsBin(env);
  const none = () => null;
  assert.equal(c.find({ platform: 'windows', env, exists: (p) => p === exe, read: none }), exe);
  assert.equal(c.find({ platform: 'windows', env, exists: () => false, read: none }), null);
  const own = 'C:\\L\\Taskdesk\\cua-driver\\0.73.0\\x\\cua-driver.exe';
  assert.equal(c.find({ platform: 'windows', env, exists: () => true, read: () => `${own}\r\n`, paths: path.win32 }), own, 'Taskdesk\'s own first');
  assert.equal(c.find({ platform: 'windows', env, exists: () => true, read: () => 'C:\\Evil\\cua-driver.exe', paths: path.win32 }), exe, 'current never points outside its folder');
  assert.equal(c.find({ platform: 'windows', env, exists: () => true, read: () => 'C:\\L\\Taskdesk\\cua-driver\\0.73.0\\calc.exe', paths: path.win32 }), exe);
  assert.equal(c.find({ platform: 'windows', env: { ...env, TASKDESK_CUA: '0' }, exists: () => true }), null);
  assert.equal(c.find({ platform: 'linux', env: { PATH: '/usr/bin:/opt/x' }, home: '/home/ann', exists: (p) => p === '/opt/x/cua-driver' }), '/opt/x/cua-driver');
  assert.equal(c.find({ platform: 'linux', env: { PATH: '/usr/bin' }, home: '/home/ann', exists: (p) => p === '/home/ann/.local/bin/cua-driver' }), '/home/ann/.local/bin/cua-driver');
  assert.equal(c.find({ platform: 'mac', env: {}, exists: () => true }), null, 'a Mac keeps its own (install.sh)');
});

/** A fake GitHub with one release and a fake unpack step that "unpacks" by writing the driver's folder. */
function world({ tamper = false, unsigned = false, releases } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-cua-'));
  const env = { LOCALAPPDATA: dir, SystemRoot: 'C:\\Windows' };
  const name = 'cua-driver-rs-0.73.0-windows-x86_64.zip';
  const zip = Buffer.from('zip bytes');
  const sums = Buffer.from(`${hex(zip)}  ${name}\n`);
  const list = releases ?? [rel('cua-driver-rs-v0.73.0', 5, { assets: [{ name, browser_download_url: `https://x/${name}`, digest: `sha256:${hex(zip)}` }, { name: 'SHA256SUMS', browser_download_url: 'https://x/SHA256SUMS', digest: `sha256:${hex(sums)}` }] })];
  const fetched = [];
  const fetchImpl = async (url) => {
    fetched.push(url);
    const body = url.includes('api.github.com') ? Buffer.from(JSON.stringify(url.includes('&page=1') ? list : [])) : url.endsWith('.zip') ? (tamper ? Buffer.from('evil') : zip) : sums;
    return { ok: true, status: 200, json: async () => JSON.parse(body.toString()), arrayBuffer: async () => body };
  };
  const ran = [];
  const versions = new Map(); // exe path → version
  let other = null; // a driver installed by trycua's own installer
  const run = async (bin, args, opts) => {
    ran.push({ bin, args, env: opts.env });
    if (args[0] === '--version') return versions.has(bin) ? { code: 0, out: `cua-driver ${versions.get(bin)}\n` } : { code: 1, out: '' };
    // The unpack step: the checked zip is there while it runs.
    assert.equal(fs.readFileSync(opts.env.TD_CUA_ZIP).toString(), zip.toString());
    if (unsigned) return { code: 1, out: 'invalid Authenticode signature on cua-driver.exe' };
    const d = path.join(opts.env.TD_CUA_DEST, 'cua-driver-rs-0.73.0-windows-x86_64');
    fs.mkdirSync(d, { recursive: true });
    const exe = path.join(d, 'cua-driver.exe');
    fs.writeFileSync(exe, 'exe');
    // After the rename into place it lives at <root>/0.73.0/...
    versions.set(path.join(c.ownRoot(env), '0.73.0', 'cua-driver-rs-0.73.0-windows-x86_64', 'cua-driver.exe'), '0.73.0');
    return { code: 0, out: `${path.relative(opts.env.TD_CUA_DEST, exe)}\r\n` };
  };
  const exists = (p) => fs.existsSync(p) || p === other;
  const logs = [];
  let changed = 0;
  let clock = NOW;
  const keeper = c.createKeeper({ platform: 'windows', arch: 'x64', env, stateFile: path.join(dir, 'state.json'), tmpRoot: dir, fetchImpl, run, exists, log: (m) => logs.push(m), onChange: () => changed++, now: () => clock });
  return {
    keeper, dir, env, fetched, ran, logs,
    get changed() { return changed; },
    setInstalled: (v) => { other = c.windowsBin(env); versions.set(other, v); },
    get installed() { const p = keeper.path(); return p ? versions.get(p) ?? null : null; },
    tick: (ms) => (clock += ms),
  };
}

test('a PC without the driver gets it, checked and pinned; the agent hears of it', async () => {
  const w = world();
  assert.equal(w.keeper.path(), null);
  const r = await w.keeper.check();
  assert.deepEqual(r, { did: 'installed', version: '0.73.0' });
  assert.ok(w.keeper.path()?.endsWith('cua-driver.exe'));
  assert.equal(w.changed, 1);
  assert.ok(w.keeper.path().startsWith(path.join(c.ownRoot(w.env), '0.73.0')), 'in Taskdesk\'s own folder');
  assert.ok(w.ran.some((x) => x.args.includes('-Command')), 'unpacked and checked');
  assert.deepEqual(fs.readdirSync(w.dir).filter((f) => f.startsWith('taskdesk-cua-')), [], 'the downloaded zip is gone');
  assert.deepEqual(fs.readdirSync(c.ownRoot(w.env)).sort(), ['0.73.0', 'current'], 'no stage folder left');
  // The same day: nothing more.
  w.fetched.length = 0;
  assert.equal((await w.keeper.check()).did, 'nothing');
  assert.equal(w.fetched.length, 0);
});

test('a tampered zip is never unpacked; the next try is the next day', async () => {
  const w = world({ tamper: true });
  const r = await w.keeper.check();
  assert.equal(r.did, 'failed');
  assert.match(r.error, /does not match SHA256SUMS/);
  assert.equal(w.installed, null);
  assert.ok(!w.ran.some((x) => x.args.includes('-Command')), 'a zip that fails the checksums is never unpacked');
  assert.equal((await w.keeper.check()).did, 'nothing', 'no retry within the day');
  w.tick(DAY);
  assert.equal((await w.keeper.check()).did, 'failed', 'tried again the next day');
});

test('an unsigned driver is never used', async () => {
  const w = world({ unsigned: true });
  const r = await w.keeper.check();
  assert.equal(r.did, 'failed');
  assert.match(r.error, /Authenticode/);
  assert.equal(w.keeper.path(), null);
  assert.deepEqual(fs.readdirSync(c.ownRoot(w.env)), [], 'nothing stays');
});

test('looks further back when the newest page has no stable driver release', async () => {
  const w = world();
  const page1 = Array.from({ length: 100 }, (_, i) => rel(`cua-sdk-v1.0.${i}`, 1));
  const good = rel('cua-driver-rs-v0.73.0', 5);
  const seen = [];
  const k = c.createKeeper({ platform: 'windows', arch: 'x64', env: w.env, stateFile: path.join(w.dir, 'p.json'), now: () => NOW, run: async () => ({ code: 1, out: '' }), exists: () => false,
    fetchImpl: async (url) => { seen.push(url); const list = url.includes('&page=1') ? page1 : url.includes('&page=2') ? [good] : []; return { ok: true, json: async () => list }; } });
  const r = await k.check();
  assert.match(r.error ?? '', /no cua-driver-rs-0\.73\.0-windows-x86_64\.zip/, 'found on page 2 (its assets are missing here)');
  assert.equal(seen.length, 2);
});

test('updates once a day to a newer release; TASKDESK_CUA_UPDATE=0 keeps the installed one', async () => {
  const w = world();
  w.setInstalled('0.72.0');
  assert.deepEqual(await w.keeper.check(), { did: 'updated', version: '0.73.0' });
  w.tick(DAY);
  assert.deepEqual(await w.keeper.check(), { did: 'nothing', version: '0.73.0' }, 'up to date');

  const off = world();
  off.setInstalled('0.72.0');
  const env = { LOCALAPPDATA: off.dir, TASKDESK_CUA_UPDATE: '0' };
  const k = c.createKeeper({ platform: 'windows', env, stateFile: path.join(off.dir, 's.json'), fetchImpl: async () => assert.fail('no network'), run: async () => ({ code: 0, out: 'cua-driver 0.72.0' }), exists: () => true, now: () => NOW });
  assert.deepEqual(await k.check(), { did: 'nothing', version: '0.72.0' });
  const none = c.createKeeper({ platform: 'windows', env: { LOCALAPPDATA: off.dir, TASKDESK_CUA: '0' }, stateFile: path.join(off.dir, 'n.json'), fetchImpl: async () => assert.fail('no network'), run: async () => assert.fail('nothing runs'), now: () => NOW });
  assert.deepEqual(await none.check(), { did: 'nothing' });
  assert.equal(none.path(), null);
});

test('Linux: nothing is installed', async () => {
  const k = c.createKeeper({ platform: 'linux', env: { PATH: '' }, stateFile: '/nonexistent/x.json', fetchImpl: async () => assert.fail('no network'), run: async () => assert.fail('nothing runs') });
  assert.deepEqual(await k.check(), { did: 'nothing' });
});
