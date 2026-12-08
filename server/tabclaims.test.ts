import test from 'node:test';
import assert from 'node:assert/strict';
import { TabClaims } from './tabclaims.ts';

test('claims: acquire, refresh, and conflict between two agents', () => {
  const c = new TabClaims(60_000);
  const t0 = 1_000_000;

  const a1 = c.acquire('tab-1', 1, 'Checkout fix', { title: 'Stripe', url: 'https://dashboard.stripe.com' }, t0);
  assert.equal(a1.ok, true);
  assert.equal(a1.created, true);

  // Same client refreshes cleanly without conflict.
  const a2 = c.acquire('tab-1', 1, 'Checkout fix', undefined, t0 + 5_000);
  assert.equal(a2.ok, true);
  assert.equal(a2.created, false);
  assert.equal(a2.claim.lastAt, t0 + 5_000);

  // Different client is refused with a clear message naming the holder and tab.
  const b1 = c.acquire('tab-1', 2, 'Docs review', undefined, t0 + 10_000);
  assert.equal(b1.ok, false);
  assert.equal(b1.holder.cid, 1);
  assert.match(b1.message, /Stripe/);
  assert.match(b1.message, /Checkout fix/);
  assert.match(b1.message, /Open a new tab/);

  // Different client can claim another tab at the same time.
  const b2 = c.acquire('tab-2', 2, 'Docs review', { title: 'Docs' }, t0 + 10_000);
  assert.equal(b2.ok, true);
  assert.equal(c.list(t0 + 10_000).length, 2);
});

test('claims: release on detach, disconnect, and idle expiry', () => {
  const c = new TabClaims(30_000);
  const t0 = 2_000_000;

  c.acquire('tab-1', 1, 'Agent A', undefined, t0);
  c.acquire('tab-2', 1, 'Agent A', undefined, t0);

  // Wrong client cannot release another client's tab.
  assert.equal(c.release('tab-1', 2), false);
  assert.equal(c.ownerOf('tab-1', t0 + 1_000)?.cid, 1);

  // Owner release frees the tab immediately for another client.
  assert.equal(c.release('tab-1', 1), true);
  assert.equal(c.acquire('tab-1', 2, 'Agent B', undefined, t0 + 1_000).ok, true);

  // Disconnecting client 1 releases its remaining tabs.
  const gone = c.releaseClient(1);
  assert.deepEqual(gone, ['tab-2']);
  assert.equal(c.ownerOf('tab-2', t0 + 2_000), null);

  // Stale claim expires after idleMs and yields cleanly to another client.
  const takeover = c.acquire('tab-1', 3, 'Agent C', undefined, t0 + 1_000 + 30_000);
  assert.equal(takeover.ok, true);
  assert.equal(takeover.created, true);
  assert.equal(takeover.expiredFrom, 2);
  assert.equal(c.ownerOf('tab-1', t0 + 31_001)?.cid, 3);
});

test('claims: clear drops everything on extension disconnect', () => {
  const c = new TabClaims();
  c.acquire('tab-1', 1, 'A');
  c.acquire('tab-2', 2, 'B');
  c.clear();
  assert.deepEqual(c.list(), []);
});
