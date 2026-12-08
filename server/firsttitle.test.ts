import { test } from 'node:test';
import assert from 'node:assert/strict';
import { briefTitlePrompt, cleanTitle, mayRetitle, parseBriefTitle, promptTitle } from './firsttitle.ts';

test('promptTitle: first line, cut at 80, New task when empty', () => {
  assert.equal(promptTitle('  fix the login\nmore text'), 'fix the login');
  assert.equal(promptTitle('x'.repeat(100)), `${'x'.repeat(77)}…`);
  assert.equal(promptTitle('   \n  '), 'New task');
});

test('parseBriefTitle: reads both lines and cleans the title', () => {
  const r = parseBriefTitle('Title: "Fix login redirect on mobile."\nSummary: Fix the redirect after login on phones.');
  assert.deepEqual(r, { title: 'Fix login redirect on mobile', brief: 'Fix the redirect after login on phones.' });
});

test('parseBriefTitle: markdown bold labels', () => {
  const r = parseBriefTitle('**Title:** Plan trip to Lisbon\n**Summary:** Plan a weekend trip to Lisbon.');
  assert.equal(r.title, 'Plan trip to Lisbon');
  assert.equal(r.brief, 'Plan a weekend trip to Lisbon.');
});

test('parseBriefTitle: a bare sentence is a summary only', () => {
  assert.deepEqual(parseBriefTitle('Fix the login.'), { title: '', brief: 'Fix the login.' });
  assert.deepEqual(parseBriefTitle(''), { title: '', brief: '' });
});

test('cleanTitle: refuses empty and too long titles', () => {
  assert.equal(cleanTitle('Title:   '), '');
  assert.equal(cleanTitle('a'.repeat(61)), '');
  assert.equal(cleanTitle('Title: `Explain  task naming`'), 'Explain task naming');
});

test('mayRetitle: only while the title is the automatic one', () => {
  assert.equal(mayRetitle({ title: 'fix the login', prompt: 'fix the login\nplease' }), true);
  assert.equal(mayRetitle({ title: 'Login fix', prompt: 'fix the login\nplease' }), false);
  assert.equal(mayRetitle({ title: 'New task', prompt: '' }), true);
});

test('briefTitlePrompt names the owner and caps the text', () => {
  const p = briefTitlePrompt('Alice', 'y'.repeat(7000));
  assert.match(p, /Task as Alice wrote it/);
  assert.ok(!p.includes('y'.repeat(6001)));
  assert.match(p, /Title:/);
  assert.match(p, /Summary:/);
});

test('briefTitlePrompt: the task language by default, a fixed one when given', () => {
  assert.match(briefTitlePrompt('Alice', 'Hallo'), /language the task is written in/);
  const en = briefTitlePrompt('Alice', 'Hallo', 'English');
  assert.match(en, /Write it in English\./);
  assert.ok(!/language the task is written in/.test(en));
  assert.ok(!/English sentence/.test(briefTitlePrompt('Alice', 'Hallo')));
});
