import test from 'node:test';
import assert from 'node:assert/strict';
import { inferProvider, parseCodexRateLimits, parseOpenRouterUsage, type Provider } from './providers.ts';

const claude: Provider = { id: 'claude', kind: 'claude', name: 'Claude', models: ['opus', 'sonnet'] };
const openrouter: Provider = { id: 'openrouter', kind: 'openrouter', name: 'OpenRouter', models: ['moonshotai/kimi-k3.1-pro', 'shared/model'] };
const local: Provider = { id: 'ollama', kind: 'ollama', name: 'Ollama', models: ['shared/model'] };
const providers = [claude, openrouter, local];

test('a model-only task uses the one provider that offers the model', () => {
  assert.equal(inferProvider('moonshotai/kimi-k3.1-pro', 'claude', providers), 'openrouter');
  assert.equal(inferProvider(' opus ', 'openrouter', providers), 'claude');
});

test('an unlisted vendor/model id goes to the one OpenRouter provider', () => {
  assert.equal(inferProvider('moonshotai/kimi-k3.1-pro', 'claude', [claude, { ...openrouter, models: [] }]), 'openrouter');
  assert.equal(inferProvider('moonshotai/kimi-k3.1-pro', 'claude', [claude]), 'claude');
  assert.equal(inferProvider('moonshotai/kimi-k3.1-pro', 'claude', [claude, openrouter, { ...openrouter, id: 'or2' }]), 'claude');
});

test('an unknown or missing model keeps the default provider', () => {
  assert.equal(inferProvider('not-in-the-list', 'openrouter', providers), 'openrouter');
  assert.equal(inferProvider(undefined, 'openrouter', providers), 'openrouter');
  assert.equal(inferProvider('', 'openrouter', providers), 'openrouter');
});

test('a model offered by several providers keeps the default provider', () => {
  assert.equal(inferProvider('shared/model', 'claude', providers), 'claude');
});

test('Antigravity runs only here, like Codex, and keeps an empty "default model" entry', async () => {
  const { elsewhereProblem, KINDS, engineOf } = await import('./providers.ts');
  const agy: Provider = { id: 'antigravity', kind: 'antigravity', name: 'Google Antigravity', models: [''] };
  assert.equal(engineOf(agy), 'antigravity');
  assert.match(elsewhereProblem(agy, 'Build box', 'This Mac') ?? '', /runs only on This Mac/);
  assert.deepEqual(KINDS.antigravity.models, ['']);
  assert.equal(KINDS.antigravity.keyOptional, true);
});

test('parseCodexRateLimits reads single and multi-bucket Codex rate-limit snapshots', () => {
  assert.deepEqual(
    parseCodexRateLimits({
      rateLimits: {
        limitId: 'codex',
        primary: { usedPercent: 100, resetsAt: 1_796_485_410, windowDurationMins: 300 },
        secondary: { usedPercent: 42, resetsAt: 1_797_000_000, windowDurationMins: 10080 },
      },
    }),
    [
      { group: 'Codex', window: '5h', pct: 100, resetsAt: 1_796_485_410_000 },
      { group: 'Codex', window: 'week', pct: 42, resetsAt: 1_797_000_000_000 },
    ],
  );
  assert.deepEqual(
    parseCodexRateLimits({
      rateLimitsByLimitId: {
        codex: { limitId: 'codex', limitName: 'Codex', primary: { usedPercent: 25, resetsAt: 1_796_485_410, windowDurationMins: 300 } },
        spark: { limitId: 'spark', limitName: 'GPT-5.3 Spark', primary: { usedPercent: 100, resetsAt: 1_796_489_000, windowDurationMins: 1440 } },
      },
    }),
    [
      { group: 'Codex', window: '5h', pct: 25, resetsAt: 1_796_485_410_000 },
      { group: 'GPT-5.3 Spark', window: 'day', pct: 100, resetsAt: 1_796_489_000_000 },
    ],
  );
  assert.deepEqual(parseCodexRateLimits(null), []);
});

test('parseOpenRouterUsage turns resetting spending caps into usage windows and ignores prepaid balances', () => {
  // Saturday 2026-12-05T14:00:00Z
  const now = Date.UTC(2026, 11, 5, 14, 0, 0);
  assert.deepEqual(parseOpenRouterUsage({ limit: 50, limit_remaining: 0, limit_reset: 'daily' }, now), [
    { group: 'OpenRouter', window: 'day', pct: 100, resetsAt: Date.UTC(2026, 11, 6, 0, 0, 0) },
  ]);
  assert.deepEqual(parseOpenRouterUsage({ limit: 100, limit_remaining: 25, limit_reset: 'weekly' }, now), [
    { group: 'OpenRouter', window: 'week', pct: 75, resetsAt: Date.UTC(2026, 11, 7, 0, 0, 0) },
  ]);
  assert.deepEqual(parseOpenRouterUsage({ limit: 200, limit_remaining: 150, limit_reset: 'monthly' }, now), [
    { group: 'OpenRouter', window: 'month', pct: 25, resetsAt: Date.UTC(2027, 0, 1, 0, 0, 0) },
  ]);
  assert.deepEqual(parseOpenRouterUsage({ limit: 50, limit_remaining: 42.14, limit_reset: null }, now), []);
  assert.deepEqual(parseOpenRouterUsage({ limit: null, limit_remaining: null, limit_reset: null }, now), []);
});

test('codexPlanOf: the ChatGPT plan Codex reports with its rate limits; nothing else', async () => {
  const { codexPlanOf } = await import('./providers.ts');
  assert.equal(codexPlanOf({ rateLimits: { planType: 'plus', primary: { usedPercent: 3 } } }), 'plus');
  assert.equal(codexPlanOf({ rateLimits: { planType: 'unknown' } }), null);
  assert.equal(codexPlanOf({ rateLimits: {} }), null);
  assert.equal(codexPlanOf(null), null);
});
