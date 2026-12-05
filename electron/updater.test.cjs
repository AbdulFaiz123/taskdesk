const { test } = require('node:test');
const assert = require('node:assert/strict');
const { squirrelEvent, pickRelease, newer, updateExe } = require('./updater.cjs');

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
    rel('desktop-v0.1.13'),
  ];
  assert.deepEqual(pickRelease(list, '0.1.10', 'o/r'), { version: '0.1.13', feed: 'https://github.com/o/r/releases/download/desktop-v0.1.13' });
  assert.equal(pickRelease(list, '0.1.13', 'o/r'), null);
  assert.equal(pickRelease(null, '0.1.0'), null);
});

test('updateExe sits one folder above app-<version>', () => {
  const p = updateExe('/x/taskdesk/app-0.1.5/Taskdesk.exe');
  assert.ok(p.replace(/\\/g, '/').endsWith('/x/taskdesk/Update.exe'), p);
});
