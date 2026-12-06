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
  // Squirrel.Windows: com.squirrel.<nuspec id>.<exe without .exe>, from the installer options of build-windows.mjs.
  const build = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'build-windows.mjs'), 'utf8');
  const id = /createWindowsInstaller\(\{[\s\S]*?\n\s+name: '([^']+)'/.exec(build)?.[1];
  const exe = /const exeName = platform === 'win32' \? '([^']+)'/.exec(build)?.[1];
  assert.ok(id && exe, 'installer name and exe found in build-windows.mjs');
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
