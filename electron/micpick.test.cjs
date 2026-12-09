const test = require('node:test');
const assert = require('node:assert/strict');
const { nextDevice } = require('./micpick.cjs');

const dev = (deviceId, kind = 'audioinput') => ({ deviceId, kind });

test('skips the aliases, outputs and inputs already tried', () => {
  const all = [dev('default'), dev('communications'), dev('spk', 'audiooutput'), dev('usb'), dev('builtin')];
  assert.equal(nextDevice(all, ['usb']).deviceId, 'builtin');
  assert.equal(nextDevice(all, []).deviceId, 'usb');
});

test('nothing left to try', () => {
  assert.equal(nextDevice([dev('default'), dev('usb')], ['usb']), null);
  assert.equal(nextDevice([], []), null);
  assert.equal(nextDevice([dev('')], []), null);
});
