import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LimitBook, flatRate, pickFallback, quotaText, resetsIn } from './fallback.ts';

const c = (id: string, kind: any, ready = true) => ({ id, kind, ready });
const none = () => false;

test('pickFallback: Claude first, never the limited provider itself', () => {
  const all = [c('claude', 'claude'), c('or', 'openrouter'), c('agy', 'antigravity'), c('codex', 'codex')];
  assert.equal(pickFallback('agy', all, none), 'claude');
  assert.equal(pickFallback('agy', [c('claude', 'claude', false), ...all.slice(1)], none), 'codex');
  assert.equal(pickFallback('codex', all.slice(1), (id) => id === 'agy'), 'or');
});

test('pickFallback: local models last, null when nothing is ready', () => {
  assert.equal(pickFallback('agy', [c('ol', 'ollama'), c('or', 'openrouter')], none), 'or');
  assert.equal(pickFallback('agy', [c('agy', 'antigravity'), c('claude', 'claude', false)], none), null);
});

test('resetsIn reads Antigravity reset times', () => {
  assert.equal(resetsIn('Third-party quota reached. Resets in 4h55m16s.'), (4 * 3600 + 55 * 60 + 16) * 1000);
  assert.equal(resetsIn('resets in 30m'), 30 * 60_000);
  assert.equal(resetsIn('quota reached'), null);
});

test('quotaText: the short quota note counts, the agent work does not', () => {
  assert.equal(quotaText('⚠ Third-party quota reached. Please switch to Gemini models or upgrade your subscription to increase your limits. Resets in 4h55m16s.'), true);
  assert.equal(quotaText('Now the App edits.'), false);
  assert.equal(quotaText(''), false);
  assert.equal(quotaText(`${'x'.repeat(600)} quota reached`), false);
});

test('LimitBook: per person and provider, until the time', () => {
  const b = new LimitBook();
  b.mark('ann', 'agy', 1000);
  assert.equal(b.limited('ann', 'agy', 999), true);
  assert.equal(b.limited('ann', 'agy', 1000), false);
  assert.equal(b.limited('bob', 'agy', 0), false);
});

test('flatRate: plans and local models, never pay per use', () => {
  assert.equal(flatRate({ kind: 'antigravity' }, false), true);
  assert.equal(flatRate({ kind: 'ollama' }, false), true);
  assert.equal(flatRate({ kind: 'lmstudio' }, false), true);
  assert.equal(flatRate({ kind: 'codex' }, false), true);
  assert.equal(flatRate({ kind: 'codex' }, true), false);
  assert.equal(flatRate({ kind: 'codex', baseUrl: 'https://example.com' }, false), false);
  assert.equal(flatRate({ kind: 'openrouter' }, true), false);
  assert.equal(flatRate({ kind: 'anthropic' }, false), false);
});
