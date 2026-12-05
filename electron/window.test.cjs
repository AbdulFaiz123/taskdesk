const test = require('node:test');
const assert = require('node:assert/strict');
const { mainWindowOptions } = require('./window.cjs');

test('a click on the inactive window reaches the page (a card button works with Chrome in front)', () => {
  const o = mainWindowOptions({ x: 0, y: 0, width: 800, height: 600 }, '/app/preload.cjs');
  assert.equal(o.acceptFirstMouse, true);
  assert.equal(o.width, 800);
  assert.equal(o.webPreferences.preload, '/app/preload.cjs');
  assert.equal(o.webPreferences.contextIsolation, true);
  assert.equal(o.webPreferences.sandbox, true);
});

test('the Mac draws its buttons over the page; Windows and Linux keep the system title bar and get an icon', () => {
  const mac = mainWindowOptions({}, 'p', 'darwin');
  assert.equal(mac.titleBarStyle, 'hiddenInset');
  assert.equal(mac.icon, undefined);
  const win = mainWindowOptions({}, 'p', 'win32');
  assert.equal(win.titleBarStyle, undefined, 'hiddenInset on Windows would leave the window without buttons');
  assert.equal(win.trafficLightPosition, undefined);
  assert.equal(win.autoHideMenuBar, true);
  assert.match(win.icon, /assets[\\/]Taskdesk\.ico$/);
  assert.match(mainWindowOptions({}, 'p', 'linux').icon, /Taskdesk\.png$/);
});
