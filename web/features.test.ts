import { test } from 'node:test';
import assert from 'node:assert/strict';
import { featureOn, featuresOf } from './features.ts';

test('a side product is off until it is in use, and the own switch wins', () => {
  assert.equal(featureOn('inbox', {}, {}), false);
  assert.equal(featureOn('inbox', undefined, { inbox: true }), true);
  assert.equal(featureOn('inbox', { inbox: false }, { inbox: true }), false);
  assert.equal(featureOn('passwords', { passwords: true }, {}), true);
  assert.equal(featureOn('assistant', { inbox: true }, {}), false);
});

test('featuresOf keeps only known features with a boolean', () => {
  assert.deepEqual(featuresOf({ inbox: true, assistant: 'yes', x: true, passwords: false }), { inbox: true, passwords: false });
  assert.deepEqual(featuresOf(null), {});
});
