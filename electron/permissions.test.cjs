const { test } = require('node:test');
const assert = require('node:assert/strict');
const { describe, paneUrl, KINDS } = require('./permissions.cjs');

test('each permission has its own System Settings pane', () => {
  for (const k of KINDS) assert.match(paneUrl(k), /^x-apple\.systempreferences:com\.apple\.preference\.security\?Privacy_/);
  assert.equal(paneUrl('camera'), null);
});

test('the state: a plain yes or no, Input Monitoring unknown until the fn helper says', () => {
  assert.deepEqual(describe({ accessibility: true, microphone: 'granted', helper: 'ready' }), { accessibility: true, microphone: true, inputMonitoring: true });
  assert.deepEqual(describe({ accessibility: false, microphone: 'not-determined', helper: 'noperm' }), { accessibility: false, microphone: false, inputMonitoring: false });
  assert.equal(describe({ accessibility: true, microphone: 'denied', helper: 'starting' }).inputMonitoring, null);
  assert.equal(describe({ accessibility: true, microphone: 'denied', helper: 'missing' }).inputMonitoring, null);
});
