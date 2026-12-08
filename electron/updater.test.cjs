const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { squirrelEvent, pickRelease, newer, downloadedBytes, updateExe, windowsIdentity, SQUIRREL_ID } = require('./updater.cjs');

test('squirrelEvent reads the installer’s start arguments', () => {
  assert.equal(squirrelEvent(['Taskdesk.exe', '--squirrel-install', '0.1.5']), 'install');
  assert.equal(squirrelEvent(['Taskdesk.exe', '--squirrel-updated', '0.1.6']), 'updated');
  assert.equal(squirrelEvent(['Taskdesk.exe', '--squirrel-uninstall']), 'uninstall');
  assert.equal(squirrelEvent(['Taskdesk.exe', '--squirrel-obsolete']), 'obsolete');
  assert.equal(squirrelEvent(['Taskdesk.exe', '--squirrel-firstrun']), null);
  assert.equal(squirrelEvent(['Taskdesk.exe', '--server=https://example.com']), null);
  assert.equal(squirrelEvent(undefined), null);
});

test('newer compares X.Y.Z', () => {
  assert.equal(newer('0.1.10', '0.1.9'), true);
  assert.equal(newer('0.2.0', '0.1.99'), true);
  assert.equal(newer('0.1.9', '0.1.9'), false);
  assert.equal(newer('0.1.8', '0.1.9'), false);
  assert.equal(newer('bad', '0.1.0'), false);
});

const rel = (tag, extra = {}) => ({ tag_name: tag, draft: false, prerelease: false, assets: [{ name: 'RELEASES' }, { name: 'taskdesk-x-full.nupkg' }], ...extra });

test('pickRelease takes the newest desktop release with a RELEASES file', () => {
  const list = [
    rel('v0.3.0'), // a release of the service, not the app
    rel('desktop'), // the rolling download link
    rel('desktop-v0.1.12'),
    rel('desktop-v0.1.14', { assets: [{ name: 'TaskdeskSetup.exe' }] }), // still uploading
    rel('desktop-v0.1.15', { draft: true }),
    rel('desktop-v0.1.16', { prerelease: true }),
    rel('desktop-v0.1.13', { assets: [{ name: 'RELEASES' }, { name: 'taskdesk-0.1.13-full.nupkg', size: 104857600 }] }),
  ];
  assert.deepEqual(pickRelease(list, '0.1.10', 'o/r'), { version: '0.1.13', feed: 'https://github.com/o/r/releases/download/desktop-v0.1.13', size: 104857600 });
  assert.equal(pickRelease([rel('desktop-v0.1.12')], '0.1.10', 'o/r').size, 0); // no package listed: size unknown
  assert.equal(pickRelease(list, '0.1.13', 'o/r'), null);
  assert.equal(pickRelease(null, '0.1.0'), null);
});

test('updateExe sits one folder above app-<version>', () => {
  const p = updateExe('/x/taskdesk/app-0.1.5/Taskdesk.exe');
  assert.ok(p.replace(/\\/g, '/').endsWith('/x/taskdesk/Update.exe'), p);
});

test('the installed app claims the id Squirrel writes into its shortcuts', () => {
  // Squirrel.Windows: com.squirrel.<nuspec id>.<exe without .exe>, from the installer options of build-desktop.mjs.
  const build = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'build-desktop.mjs'), 'utf8');
  const id = /createWindowsInstaller\(\{[\s\S]*?\n\s+name: '([^']+)'/.exec(build)?.[1];
  const exe = /const exeName = platform === 'win32' \? '([^']+)'/.exec(build)?.[1];
  assert.ok(id && exe, 'installer name and exe found in build-desktop.mjs');
  assert.equal(SQUIRREL_ID, `com.squirrel.${id.replace(/ /g, '')}.${exe.replace(/\.exe$/, '').replace(/ /g, '')}`);
});

test('windowsIdentity: installed by Squirrel, the shortcuts’ id and the install’s stable files', () => {
  const exe = path.join('/x', 'taskdesk', 'app-0.2.7', 'Taskdesk.exe');
  const id = windowsIdentity(exe, (p) => p === path.resolve('/x', 'taskdesk', 'Update.exe'));
  assert.equal(id.installed, true);
  assert.equal(id.appId, 'com.squirrel.taskdesk.Taskdesk');
  assert.deepEqual(id.details, {
    appId: 'com.squirrel.taskdesk.Taskdesk',
    appIconPath: path.resolve('/x', 'taskdesk', 'Taskdesk.exe'), // the stub, not app-0.2.7\ (an update deletes it)
    appIconIndex: 0,
    relaunchCommand: `"${path.resolve('/x', 'taskdesk', 'Update.exe')}" --processStart "Taskdesk.exe"`,
    relaunchDisplayName: 'Taskdesk',
  });
});

test('windowsIdentity: the zip (no Update.exe) never claims the Squirrel id', () => {
  const exe = path.join('/x', 'Downloads', 'Taskdesk-win32-x64', 'Taskdesk.exe');
  const id = windowsIdentity(exe, () => false);
  assert.equal(id.installed, false);
  assert.notEqual(id.appId, SQUIRREL_ID);
  assert.match(id.appId, /^Taskdesk\.Desktop\.Portable\.[0-9a-f]{10}$/);
  assert.deepEqual(id.details, { appId: id.appId, appIconPath: exe, appIconIndex: 0, relaunchCommand: `"${exe}"`, relaunchDisplayName: 'Taskdesk' });
  // The same folder keeps its id; another copy gets its own.
  assert.equal(windowsIdentity(exe, () => false).appId, id.appId);
  assert.notEqual(windowsIdentity(path.join('/y', 'Taskdesk-win32-x64', 'Taskdesk.exe'), () => false).appId, id.appId);
  // An app-<version> folder without Update.exe next to it is not an install.
  assert.equal(windowsIdentity(path.join('/x', 'app-0.2.7', 'Taskdesk.exe'), () => false).installed, false);
  // Update.exe one folder up but not in app-<version>\ (the zip unpacked into another folder): not an install either.
  assert.equal(windowsIdentity(path.join('/x', 'taskdesk', 'zip', 'Taskdesk.exe'), () => true).installed, false);
});

test('downloadedBytes: the biggest package of that version in the packages folder', () => {
  const entries = [
    { name: 'RELEASES', size: 90 },
    { name: 'taskdesk-0.1.12-full.nupkg', size: 99_000_000 }, // the version installed now
    { name: 'taskdesk-0.1.13-full.nupkg', size: 41_000_000 },
    { name: 'taskdesk-0.1.13-delta.nupkg', size: 2_000_000 },
  ];
  assert.equal(downloadedBytes(entries, '0.1.13'), 41_000_000);
  assert.equal(downloadedBytes(entries, '0.1.14'), 0);
  assert.equal(downloadedBytes(null, '0.1.13'), 0);
});

// ---- Linux ----
const { linuxAsset, pickLinuxRelease, parseSums, swapAppImage, setupLinux } = require('./updater.cjs');
const crypto = require('node:crypto');
const os = require('node:os');

test('linuxAsset names the file each install updates from', () => {
  assert.equal(linuxAsset('appimage', 'x64'), 'Taskdesk-x86_64.AppImage');
  assert.equal(linuxAsset('appimage', 'arm64'), 'Taskdesk-aarch64.AppImage');
  assert.equal(linuxAsset('deb', 'x64'), 'taskdesk_amd64.deb');
  assert.equal(linuxAsset('rpm', 'arm64'), 'taskdesk-aarch64.rpm');
  assert.equal(linuxAsset('portable'), null);
  // The packaging script writes the same names (scripts/desktop-linux.mjs).
  const pkg = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'desktop-linux.mjs'), 'utf8');
  assert.match(pkg, /`Taskdesk-\$\{names\.appimage\}\.AppImage`/);
  assert.match(pkg, /`taskdesk_\$\{names\.deb\}\.deb`/);
  assert.match(pkg, /`taskdesk-\$\{names\.rpm\}\.rpm`/);
});

const lrel = (tag, names = ['Taskdesk-x86_64.AppImage', 'SHA256SUMS'], extra = {}) => ({ tag_name: tag, draft: false, prerelease: false, html_url: `https://example.com/${tag}`, assets: names.map((name) => ({ name, browser_download_url: `https://example.com/${tag}/${name}`, digest: name === 'SHA256SUMS' ? null : `sha256:${'a'.repeat(64)}` })), ...extra });

test('pickLinuxRelease: newest release with the file and SHA256SUMS', () => {
  const list = [
    lrel('desktop'),
    lrel('desktop-v0.2.9', ['Taskdesk-x86_64.AppImage']), // no sums: skipped
    lrel('desktop-v0.2.8'),
    lrel('desktop-v0.2.10', ['TaskdeskSetup.exe', 'RELEASES', 'SHA256SUMS']), // Windows only
    lrel('desktop-v0.2.11', undefined, { draft: true }),
    lrel('desktop-v0.2.7'),
  ];
  const p = pickLinuxRelease(list, '0.2.5', 'Taskdesk-x86_64.AppImage', 'o/r');
  assert.deepEqual(p, { version: '0.2.8', tag: 'desktop-v0.2.8', url: 'https://example.com/desktop-v0.2.8/Taskdesk-x86_64.AppImage', sums: 'https://example.com/desktop-v0.2.8/SHA256SUMS', digest: 'a'.repeat(64), page: 'https://example.com/desktop-v0.2.8' });
  assert.equal(pickLinuxRelease(list, '0.2.8', 'Taskdesk-x86_64.AppImage'), null);
  assert.equal(pickLinuxRelease(list, '0.2.0', 'taskdesk_amd64.deb'), null);
});

test('parseSums reads sha256sum output', () => {
  const t = `${'b'.repeat(64)}  Taskdesk-x86_64.AppImage\n${'C'.repeat(64)} *taskdesk_amd64.deb\n`;
  assert.equal(parseSums(t, 'Taskdesk-x86_64.AppImage'), 'b'.repeat(64));
  assert.equal(parseSums(t, 'taskdesk_amd64.deb'), 'c'.repeat(64));
  assert.equal(parseSums(t, 'Taskdesk-aarch64.AppImage'), null);
});

const bodyOf = (buf) => new Response(buf);

test('swapAppImage: checked by SHA-256, swapped in one rename, the old file kept on a mismatch', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-upd-'));
  const app = path.join(dir, 'Taskdesk-x86_64.AppImage');
  fs.writeFileSync(app, 'old');
  const fresh = Buffer.from('new version');
  const want = crypto.createHash('sha256').update(fresh).digest('hex');
  const fetch = async () => bodyOf(fresh);
  await assert.rejects(swapAppImage({ fetch, url: 'u', want: 'f'.repeat(64), appImage: app }), /SHA-256 does not match/);
  assert.equal(fs.readFileSync(app, 'utf8'), 'old');
  assert.deepEqual(fs.readdirSync(dir), ['Taskdesk-x86_64.AppImage']); // no partial file left
  await assert.rejects(swapAppImage({ fetch, url: 'u', want, digest: 'e'.repeat(64), appImage: app }), /disagree/);
  await assert.rejects(swapAppImage({ fetch, url: 'u', want: null, appImage: app }), /no SHA-256/);
  const seen = [];
  const sized = async () => new Response(fresh, { headers: { 'content-length': String(fresh.length) } });
  await swapAppImage({ fetch: sized, url: 'u', want, digest: want, appImage: app, onProgress: (p) => seen.push(p) });
  assert.equal(fs.readFileSync(app, 'utf8'), 'new version');
  assert.deepEqual(seen, [{ received: fresh.length, total: fresh.length }]); // Update Now's progress bar
  if (process.platform !== 'win32') assert.equal(fs.statSync(app).mode & 0o777, 0o755); // Windows has no exec bits
});

test('setupLinux: the AppImage downloads and is ready; a .deb only hears of it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-upd-'));
  const app = path.join(dir, 'Taskdesk-x86_64.AppImage');
  fs.writeFileSync(app, 'old');
  const fresh = Buffer.from('v2');
  const sum = crypto.createHash('sha256').update(fresh).digest('hex');
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  const debArch = process.arch === 'arm64' ? 'arm64' : 'amd64';
  const list = [lrel('desktop-v0.3.1', [`Taskdesk-${arch}.AppImage`, `taskdesk_${debArch}.deb`, 'SHA256SUMS'], {})];
  list[0].assets.forEach((a) => (a.digest = null));
  const net = {
    fetch: async (u) => {
      if (u === 'api') return new Response(JSON.stringify(list), { headers: { etag: 'e1' } });
      if (u.endsWith('SHA256SUMS')) return new Response(`${sum}  Taskdesk-${arch}.AppImage\n`);
      return bodyOf(fresh);
    },
  };
  const relaunched = [];
  const fakeApp = { getVersion: () => '0.3.0', relaunch: (o) => relaunched.push(o), exit: () => relaunched.push('exit') };
  const u = setupLinux({ app: fakeApp, net, shell: {}, kind: 'appimage', appImage: app, api: 'api', every: 0 });
  assert.equal(u.state(), 'idle');
  assert.equal(await u.now(), 'restarting');
  assert.equal(fs.readFileSync(app, 'utf8'), 'v2');
  assert.equal(relaunched[0].execPath, app);
  assert.equal(relaunched[1], 'exit');

  const opened = [];
  const told = [];
  const d = setupLinux({ app: fakeApp, net, shell: { openExternal: async (p) => opened.push(p) }, kind: 'deb', api: 'api', every: 0, notify: (v, p) => told.push([v, p]) });
  assert.equal(await d.check(), true);
  assert.equal(d.state(), 'available');
  await d.check();
  assert.deepEqual(told, [['0.3.1', 'https://example.com/desktop-v0.3.1']]); // told once per version
  assert.equal(await d.now(), 'notice');
  assert.deepEqual(opened, ['https://example.com/desktop-v0.3.1']);

  assert.equal(setupLinux({ app: fakeApp, net, shell: {}, kind: 'portable', every: 0 }).state(), 'off');
  assert.equal(setupLinux({ app: fakeApp, net, shell: {}, kind: 'appimage', appImage: path.join(dir, 'gone'), every: 0 }).state(), 'off');
});

test('pickMacRelease: the newest release with the Mac zip and its feed, fed as RELEASES.json', () => {
  const { pickMacRelease } = require('./updater.cjs');
  const rel = (tag, names, extra = {}) => ({ tag_name: tag, assets: names.map((name) => ({ name, size: 7 })), ...extra });
  const releases = [
    rel('desktop-v0.4.0', ['RELEASES', 'Taskdesk-darwin-universal.zip']), // no feed yet: still uploading
    rel('desktop-v0.3.2', ['RELEASES.json', 'Taskdesk-darwin-universal.zip']),
    rel('desktop-v0.3.5', ['RELEASES.json', 'Taskdesk-darwin-universal.zip'], { draft: true }),
    rel('desktop-v0.3.1', ['RELEASES.json', 'Taskdesk-darwin-universal.zip']),
    rel('v9.9.9', ['RELEASES.json', 'Taskdesk-darwin-universal.zip']),
  ];
  assert.deepEqual(pickMacRelease(releases, '0.3.0', 'acme/td'), { version: '0.3.2', feed: 'https://github.com/acme/td/releases/download/desktop-v0.3.2/RELEASES.json', size: 7 });
  assert.equal(pickMacRelease(releases, '0.3.2'), null);
  assert.equal(pickMacRelease(null, '0.0.1'), null);
});
