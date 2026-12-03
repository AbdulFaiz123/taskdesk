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
