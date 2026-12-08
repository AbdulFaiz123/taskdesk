import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DE } from './i18n/de.ts';
import { langOf, translate } from './i18n.ts';

test('German keeps every placeholder of its English key', () => {
  const marks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const [en, de] of Object.entries(DE)) assert.equal(marks(de), marks(en), en);
});

test('translate: German text, English fallback, placeholders filled', () => {
  assert.equal(translate('de', 'Settings'), 'Einstellungen');
  assert.equal(translate('de', 'Not in the list'), 'Not in the list');
  assert.equal(translate('en', 'Settings'), 'Settings');
  assert.equal(translate('de', 'No task here matches “{q}”.', { q: 'x' }), 'Keine Aufgabe hier passt zu „x“.');
  assert.equal(translate('en', 'No task here matches “{q}”.', { q: 'x' }), 'No task here matches “x”.');
});

test('langOf: only en and de', () => {
  assert.equal(langOf('de'), 'de');
  assert.equal(langOf('fr'), 'en');
  assert.equal(langOf(undefined), 'en');
});
