import test from 'node:test';
import assert from 'node:assert/strict';
import { inferProvider, type Provider } from './providers.ts';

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
