import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCuaStatus } from './macperms.ts';

test('Cua Driver status: both switches must be true', () => {
  assert.deepEqual(parseCuaStatus('{"accessibility":true,"screen_recording":true,"daemon_running":true}'), { accessibility: true, screenRecording: true });
  assert.deepEqual(parseCuaStatus('{"accessibility":true,"screen_recording":false}'), { accessibility: true, screenRecording: false });
});

test('Cua Driver status: garbage or an old version counts as off', () => {
  assert.deepEqual(parseCuaStatus(''), { accessibility: false, screenRecording: false });
  assert.deepEqual(parseCuaStatus('not json'), { accessibility: false, screenRecording: false });
  assert.deepEqual(parseCuaStatus('{"accessibility":"yes"}'), { accessibility: false, screenRecording: false });
});
