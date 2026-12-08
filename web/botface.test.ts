import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withFace } from './botface.ts';

test('a Bot task title gets the face once; other tasks stay as they are', () => {
  assert.equal(withFace('Finish the checkout', { face: '📈' }), '📈 Finish the checkout');
  assert.equal(withFace('🩺 Linedesk Health', { face: '🩺' }), '🩺 Linedesk Health');
  assert.equal(withFace('Fix the login', null), 'Fix the login');
  assert.equal(withFace('Fix the login', { face: '' }), 'Fix the login');
  assert.equal(withFace('Release Manager', { face: 'g:ghost:blue' }), 'Release Manager');
});
