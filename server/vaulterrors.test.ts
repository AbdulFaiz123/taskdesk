import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limited, readableConnectorError, readableVaultError } from './vaulterrors.ts';

test('1Password errors read as what to do; a rate limit names the time reads come back', () => {
  const until = new Date(2026, 11, 4, 14, 35).getTime();
  const r = readableVaultError('1Password: Too many requests', { vault: 'Linedesk · geschützt', until });
  assert.equal(r.limited, true);
  assert.equal(r.retry, false);
  assert.match(r.text, /^1Password limits reads of “Linedesk · geschützt” right now; try again after 14:35\./);
  assert.ok(limited('rate limit exceeded') && limited(new Error('HTTP 429')) && !limited('A JavaScript exception occurred'));
  assert.match(readableVaultError('A JavaScript exception occurred').text, /1Password reader stopped/);
  assert.equal(readableVaultError('A JavaScript exception occurred').retry, true);
  const net = readableVaultError('1Password: authentication error: request library compatibility issue, check that the your environment uses compatible versions: reqwest library: error sending request');
  assert.match(net.text, /could not be reached \(network\)/);
  assert.match(readableVaultError('1Password: item is not in an active state').text, /archived or deleted/);
  assert.equal(readableVaultError('1Password: invalid service account token', { vault: 'X' }).retry, false);
  assert.match(readableVaultError('something new').text, /^something new$/);
  assert.equal(readableConnectorError('invalid_grant: token expired').retry, false);
  assert.match(readableConnectorError('The Internet connection appears to be offline.').text, /network/);
});
