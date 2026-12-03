// The open coding models on OpenRouter: newest release per family, zero-data-retention endpoints only, newcomers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TASKDESK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'td-open-'));
const { familyOf, nextTiers, openModel, SEED } = await import('./openmodels.ts');

const m = (id: string, o: { open?: boolean; price?: number; created?: number } = {}) => ({
  id,
  created: o.created ?? 1,
  hugging_face_id: o.open === false ? null : `hf/${id}`,
  pricing: { prompt: String((o.price ?? 1) / 1e6) },
  supported_parameters: ['tools'],
});
const z = (...ids: string[]) => ids.map((model_id) => ({ model_id, supported_parameters: ['tools'] }));

test('familyOf: versions and dated snapshots fold together', () => {
  assert.equal(familyOf('z-ai/glm-5.4'), familyOf('z-ai/glm-5.5'));
  assert.equal(familyOf('deepseek/deepseek-v4.1-flash'), familyOf('deepseek/deepseek-v4.1-flash-1017'));
  assert.notEqual(familyOf('z-ai/glm-5.4'), familyOf('z-ai/glm-5.3-flash'));
  assert.notEqual(familyOf('deepseek/deepseek-v4-pro'), familyOf('deepseek/deepseek-v4-flash'));
});

test('nextTiers: the newest open release with a ZDR endpoint', () => {
  const models = [m('z-ai/glm-5.4'), m('z-ai/glm-5.5', { created: 2 }), m('moonshotai/kimi-k3.1-pro'), m('deepseek/deepseek-v4-pro'), m('qwen/qwen3-coder-next'), m('deepseek/deepseek-v4.1-flash'), m('deepseek/deepseek-v4.1-flash-1017')];
  const r = nextTiers(SEED, models, z('z-ai/glm-5.4', 'z-ai/glm-5.5', 'moonshotai/kimi-k3.1-pro', 'qwen/qwen3-coder-next', 'deepseek/deepseek-v4.1-flash-1017'), []);
  assert.deepEqual(r.best, ['moonshotai/kimi-k3.1-pro', 'z-ai/glm-5.5']);
  assert.deepEqual(r.cheap, ['qwen/qwen3-coder-next', 'deepseek/deepseek-v4.1-flash-1017'], 'a snapshot only when the plain id has no ZDR endpoint');
  assert.deepEqual(r.dropped.map((d) => d.id), ['deepseek/deepseek-v4-pro']);
});

test('nextTiers: a newer release without ZDR does not replace one with it', () => {
  const r = nextTiers({ best: ['z-ai/glm-5.4'], cheap: [] }, [m('z-ai/glm-5.4'), m('z-ai/glm-5.5')], z('z-ai/glm-5.4'), []);
  assert.deepEqual(r.best, ['z-ai/glm-5.4']);
});

test('nextTiers: open newcomers from the programming ranking join by price; closed ones never', () => {
  const models = [m('z-ai/glm-5.4'), m('minimax/minimax-m4', { price: 0.5 }), m('tencent/hy4-flash', { price: 0.07 }), m('openai/gpt-6-luna', { open: false })];
  const r = nextTiers({ best: ['z-ai/glm-5.4'], cheap: [] }, models, z('z-ai/glm-5.4', 'minimax/minimax-m4', 'tencent/hy4-flash', 'openai/gpt-6-luna'), ['openai/gpt-6-luna', 'tencent/hy4-flash', 'minimax/minimax-m4', 'z-ai/glm-5.4']);
  assert.deepEqual(r.best, ['z-ai/glm-5.4', 'minimax/minimax-m4']);
  assert.deepEqual(r.cheap, ['tencent/hy4-flash']);
});

test('openModel: the seed until the first refresh', () => {
  assert.equal(openModel(), 'moonshotai/kimi-k3.1-pro');
  assert.equal(openModel('cheap'), 'qwen/qwen3-coder-next');
});
