import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byVendor, fullest, providerWins, vendorOf } from './vendors.ts';

test('providers group by vendor: Google, OpenAI, open source; empty sections are left out', () => {
  assert.equal(vendorOf('antigravity'), 'google');
  assert.equal(vendorOf('codex'), 'openai');
  for (const k of ['openrouter', 'ollama', 'lmstudio', 'anthropic'] as const) assert.equal(vendorOf(k), 'open');
  const s = byVendor([{ kind: 'openrouter' }, { kind: 'antigravity' }, { kind: 'ollama' }] as const);
  assert.deepEqual(
    s.map((x) => [x.vendor.label, x.providers.map((p) => p.kind)]),
    [
      ['Google', ['antigravity']],
      ['Open source', ['openrouter', 'ollama']],
    ],
  );
  assert.deepEqual(byVendor([]), []);
});

test('provider usage: group names only with several groups, the fullest window limits', () => {
  const one = providerWins([
    { group: 'Gemini', window: '5h', pct: 12, resetsAt: 1 },
    { group: 'Gemini', window: 'week', pct: 30, resetsAt: 2 },
  ]);
  assert.deepEqual(one.map((w) => w.name), ['5 h', 'week']);
  assert.equal(fullest(one)?.name, 'week');
  const two = providerWins([
    { group: 'Gemini', window: '5h', pct: 1, resetsAt: 1 },
    { group: 'Claude and GPT', window: 'week', pct: 0, resetsAt: null },
  ]);
  assert.deepEqual(two.map((w) => w.name), ['Gemini 5 h', 'Claude and GPT week']);
  assert.equal(fullest(two)?.name, 'Gemini 5 h');
  assert.deepEqual(providerWins(undefined), []);
  assert.equal(fullest([]), null);
});
