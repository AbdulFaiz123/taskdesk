import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_PICK,
  createModelFields,
  formatModelName,
  isAutoPick,
  parseSavedDefault,
  resolveSessionModel,
  serializeSavedDefault,
} from './defaultModel.ts';

test('saved default round-trip and validation', () => {
  const neon = { provider: 'antigravity', model: 'gemini-4-neon' };
  const models = [{ provider: 'antigravity', id: 'gemini-4-neon', label: 'Gemini 4 Neon' }];
  const providers = [{ id: 'antigravity', name: 'Google Antigravity', kind: 'antigravity' as const }];

  const snap = serializeSavedDefault(neon, models, providers);
  assert.deepEqual(snap, {
    use: neon,
    modelLabel: 'Gemini 4 Neon',
    providerName: 'Google Antigravity',
    providerKind: 'antigravity',
  });
  assert.deepEqual(parseSavedDefault(JSON.stringify(snap)), snap);

  // Preserves prior label/provider metadata when re-serialized before lists have loaded.
  const kept = serializeSavedDefault(neon, [], [], snap);
  assert.deepEqual(kept, snap);

  // Drops stale modelLabel when switching to another model on the same provider.
  const otherModel = serializeSavedDefault({ provider: 'antigravity', model: 'gemini-3-pro' }, [], [], snap);
  assert.deepEqual(otherModel, {
    use: { provider: 'antigravity', model: 'gemini-3-pro' },
    providerName: 'Google Antigravity',
    providerKind: 'antigravity',
  });

  // Automatic saves cleanly without provider metadata.
  assert.deepEqual(serializeSavedDefault(AUTO_PICK, models, providers, snap), { use: AUTO_PICK });

  // Corrupt or empty storage returns null.
  assert.equal(parseSavedDefault(null), null);
  assert.equal(parseSavedDefault(''), null);
  assert.equal(parseSavedDefault('{bad'), null);
  assert.equal(parseSavedDefault(JSON.stringify({ use: { provider: '', model: 'x' } })), null);
});

test('formatModelName uses saved metadata before lists arrive', () => {
  const neon = { provider: 'antigravity', model: 'gemini-4-neon' };
  const saved = {
    use: neon,
    modelLabel: 'Gemini 4 Neon',
    providerName: 'Google Antigravity',
    providerKind: 'antigravity' as const,
  };
  assert.equal(formatModelName([], [], neon, saved), 'Gemini 4 Neon · Google Antigravity');
  assert.equal(formatModelName([], [], AUTO_PICK, saved), 'Automatic');
  // Live lists override saved metadata once loaded.
  assert.equal(
    formatModelName(
      [{ provider: 'antigravity', id: 'gemini-4-neon', label: 'Gemini 4 Neon (High)' }],
      [{ id: 'antigravity', name: 'Antigravity' }],
      neon,
      saved,
    ),
    'Gemini 4 Neon (High) · Antigravity',
  );
});

test('resolveSessionModel and createModelFields never fall back to Automatic while unknown', () => {
  const neon = { provider: 'antigravity', model: 'gemini-4-neon' };
  const sonnet = { provider: 'claude', model: 'sonnet' };

  // Still loading on cold start: null (never AUTO_PICK!), and POST omits provider so server applies getSettings().use.
  assert.equal(resolveSessionModel(null, null, false), null);
  assert.deepEqual(createModelFields(null, null, false), { model: '' });
  assert.deepEqual(createModelFields(null, null, true), { model: '' });

  // Default loaded: uses default immediately.
  assert.deepEqual(resolveSessionModel(null, neon, false), neon);
  assert.deepEqual(createModelFields(null, neon, false), { provider: 'antigravity', model: 'gemini-4-neon' });

  // Manual pick wins over default (and stays immune to background default updates).
  assert.deepEqual(resolveSessionModel(sonnet, neon, false), sonnet);
  assert.deepEqual(createModelFields(sonnet, neon, false), { provider: 'claude', model: 'sonnet' });

  // Incognito restricts non-Claude defaults to Claude Opus, keeps Automatic and Claude picks.
  assert.deepEqual(resolveSessionModel(null, neon, true), { provider: 'claude', model: 'opus' });
  assert.deepEqual(createModelFields(null, neon, true), { provider: 'claude', model: 'opus' });
  assert.deepEqual(createModelFields(null, AUTO_PICK, true), { provider: 'auto', model: 'auto' });
  assert.deepEqual(createModelFields(sonnet, neon, true), { provider: 'claude', model: 'sonnet' });
  assert.equal(isAutoPick(null), false);
});
