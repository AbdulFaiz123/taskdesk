// `claude auth status` decides whether a Claude login counts as ready (Mac mode): a name left in ~/.claude.json after
// the token expired must not let the first-start tour end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAuthStatus } from './modelready.ts';

test('auth status: logged in or out as the CLI says', () => {
  assert.equal(parseAuthStatus('{"loggedIn":true,"authMethod":"oauth_token"}'), true);
  assert.equal(parseAuthStatus('{\n  "loggedIn": false,\n  "authMethod": "none"\n}'), false);
});

test('auth status: no usable answer is null (the caller then goes by "configured")', () => {
  assert.equal(parseAuthStatus(''), null);
  assert.equal(parseAuthStatus('error: unknown command auth'), null);
  assert.equal(parseAuthStatus('{"loggedIn":"yes"}'), null);
  assert.equal(parseAuthStatus('{}'), null);
});
