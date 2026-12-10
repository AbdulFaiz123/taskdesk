const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const linux = require('./linux.cjs');

test('installKind: AppImage, a package, or a plain folder', () => {
  const none = () => {
    throw new Error('ENOENT');
  };
  assert.equal(linux.installKind({ env: { APPIMAGE: '/h/Taskdesk.AppImage' }, exists: () => true, read: none }), 'appimage');
  // APPIMAGE left in the environment by an AppImage that started this one: the file must be there.
  assert.equal(linux.installKind({ env: { APPIMAGE: '/gone' }, exists: () => false, read: none }), 'portable');
  assert.equal(linux.installKind({ env: {}, resourcesPath: '/opt/Taskdesk/resources', read: (p) => (p === '/opt/Taskdesk/resources/package-type' ? 'deb\n' : none()) }), 'deb');
  assert.equal(linux.installKind({ env: {}, resourcesPath: '/r', read: () => 'rpm' }), 'rpm');
  assert.equal(linux.installKind({ env: {}, resourcesPath: '/r', read: () => 'snap' }), 'portable');
  assert.equal(linux.installKind({ env: {}, resourcesPath: '/r', read: none }), 'portable');
});

test('desktop entries: the menu entry handles taskdesk://, the sign-in entry does not', () => {
  const menu = linux.desktopEntry({ exec: '/home/a b/Taskdesk-x86_64.AppImage' });
  assert.match(menu, /^\[Desktop Entry\]\n/);
  assert.match(menu, /^Exec="\/home\/a b\/Taskdesk-x86_64\.AppImage" %U$/m);
  assert.match(menu, /^MimeType=x-scheme-handler\/taskdesk;$/m);
  assert.match(menu, /^StartupWMClass=taskdesk$/m);
  const auto = linux.desktopEntry({ exec: '/usr/bin/taskdesk-desktop', autostart: true });
  assert.match(auto, /^Exec=\/usr\/bin\/taskdesk-desktop$/m);
  assert.doesNotMatch(auto, /MimeType|%U/);
  assert.equal(linux.execQuote('/a/$x"`\\'), '"/a/\\$x\\"\\`\\\\"');
});

test('autostartPlan: writes it, keeps it when turned off or already right', () => {
  const want = linux.desktopEntry({ exec: '/x/T.AppImage', autostart: true });
  assert.equal(linux.autostartPlan(null, '/x/T.AppImage'), want);
  assert.equal(linux.autostartPlan(want, '/x/T.AppImage'), null);
  // The AppImage moved: the entry follows.
  assert.equal(linux.autostartPlan(linux.desktopEntry({ exec: '/old/T.AppImage', autostart: true }), '/x/T.AppImage'), want);
  assert.equal(linux.autostartPlan(`${want}Hidden=true\n`, '/x/T.AppImage'), null);
  assert.equal(linux.autostartPlan(want.replace('X-GNOME-Autostart-enabled=true', 'X-GNOME-Autostart-enabled=false'), '/x/T.AppImage'), null);
});

test('protocolUrl and launcher', () => {
  assert.equal(linux.protocolUrl(['/opt/Taskdesk/taskdesk', '--no-sandbox', 'taskdesk://tile']), 'taskdesk://tile');
  assert.equal(linux.protocolUrl(['x', 'https://example.com']), null);
  assert.equal(linux.launcher('appimage', { env: { APPIMAGE: '/a/T.AppImage' } }), '/a/T.AppImage');
  assert.equal(linux.launcher('deb'), '/usr/bin/taskdesk-desktop');
  assert.equal(linux.launcher('portable', { execPath: '/x/taskdesk' }), '/x/taskdesk');
});

test('integrate writes the sign-in start and, for the AppImage, the menu entry and icon', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-linux-'));
  const icon = path.join(home, 'icon.png');
  fs.writeFileSync(icon, 'png');
  const ran = [];
  const env = { APPIMAGE: path.join(home, 'Taskdesk-x86_64.AppImage') };
  linux.integrate({ kind: 'appimage', icon, env, home, run: (cmd, args) => ran.push([cmd, ...args]) });
  const entry = fs.readFileSync(path.join(home, '.local/share/applications/taskdesk.desktop'), 'utf8');
  assert.match(entry, new RegExp(`^Exec=${env.APPIMAGE.replace(/[.]/g, '\\.')} %U$`, 'm'));
  assert.equal(fs.readFileSync(path.join(home, '.local/share/icons/hicolor/512x512/apps/taskdesk.png'), 'utf8'), 'png');
  assert.match(fs.readFileSync(path.join(home, '.config/autostart/taskdesk.desktop'), 'utf8'), /X-GNOME-Autostart-enabled=true/);
  assert.deepEqual(ran.map((r) => r[0]), ['update-desktop-database', 'xdg-mime']);
  // Unchanged: nothing runs again. Turned off by the person: stays off.
  const auto = path.join(home, '.config/autostart/taskdesk.desktop');
  fs.writeFileSync(auto, 'Hidden=true\n');
  linux.integrate({ kind: 'appimage', icon, env, home, run: (cmd) => ran.push([cmd]) });
  assert.equal(ran.length, 2);
  assert.equal(fs.readFileSync(auto, 'utf8'), 'Hidden=true\n');
  // A package: only the sign-in start (the package has the menu entry).
  const home2 = fs.mkdtempSync(path.join(os.tmpdir(), 'td-linux-'));
  linux.integrate({ kind: 'deb', env: {}, home: home2, run: () => assert.fail('no menu entry for a package') });
  assert.match(fs.readFileSync(path.join(home2, '.config/autostart/taskdesk.desktop'), 'utf8'), /^Exec=\/usr\/bin\/taskdesk-desktop$/m);
  assert.equal(fs.existsSync(path.join(home2, '.local/share/applications')), false);
  linux.integrate({ kind: 'portable', env: {}, home: home2 });
});

test('relaunchOptions: an AppImage starts again from its file, not from its mount', () => {
  const argv = ['/tmp/.mount_TaskdeXYZ/taskdesk/taskdesk', '--no-sandbox'];
  assert.equal(linux.relaunchOptions(null, undefined, argv), undefined, 'not an AppImage: Electron\'s default');
  assert.deepEqual(linux.relaunchOptions(null, { args: ['--x'] }, argv), { args: ['--x'] });
  assert.deepEqual(linux.relaunchOptions('/home/a/Downloads/Taskdesk-x86_64.AppImage', undefined, argv), { execPath: '/home/a/Downloads/Taskdesk-x86_64.AppImage', args: ['--no-sandbox'] });
  assert.deepEqual(linux.relaunchOptions('/h/T.AppImage', { args: [] }, argv), { execPath: '/h/T.AppImage', args: [] });
});

test('main.cjs restarts only through relaunch (the AppImage-safe one)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'main.cjs'), 'utf8');
  const direct = src.split('\n').filter((l) => /app\.relaunch\(/.test(l));
  assert.equal(direct.length, 1, direct.join('\n'));
  assert.match(direct[0], /linux\.relaunchOptions\(APPIMAGE/);
});
