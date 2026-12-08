// The phone apps' Settings › Devices and places: which mesh and place calls the phone listener lets through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed } from './mobile.ts';

test('the phone may list, add and remove its person\'s network devices', () => {
  assert.equal(allowed('GET', ['api', 'mesh']), true);
  assert.equal(allowed('POST', ['api', 'mesh', 'join']), true);
  assert.equal(allowed('DELETE', ['api', 'mesh', 'devices', '7']), true);
  assert.equal(allowed('GET', ['api', 'mesh', 'join']), false);
  assert.equal(allowed('POST', ['api', 'mesh', 'devices', '7']), false);
  assert.equal(allowed('DELETE', ['api', 'mesh', 'devices']), false);
});

test('places stay a list on the phone', () => {
  assert.equal(allowed('GET', ['api', 'places']), true);
  assert.equal(allowed('POST', ['api', 'places']), false);
  assert.equal(allowed('POST', ['api', 'places', 'default']), false);
  assert.equal(allowed('POST', ['api', 'places', 'x', 'remove']), false);
});
