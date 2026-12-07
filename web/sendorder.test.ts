import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterPrevious } from './sendorder.ts';

const later = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

test('a send waits for the one before it: a slow voice upload is not overtaken by a quick text', async () => {
  const got: string[] = [];
  const voice = afterPrevious(undefined, async () => {
    await later(40); // the upload
    got.push('voice');
  });
  const text = afterPrevious(voice, async () => void got.push('text'));
  await Promise.all([voice, text]);
  assert.deepEqual(got, ['voice', 'text']);
});

test('a failed send lets the next one go', async () => {
  const got: string[] = [];
  const bad = afterPrevious(undefined, async () => {
    throw new Error('offline');
  });
  await assert.rejects(bad);
  await afterPrevious(bad, async () => void got.push('next'));
  assert.deepEqual(got, ['next']);
});

test('a hung send holds the next one only for a while', async () => {
  const got: string[] = [];
  const hung = new Promise(() => {});
  await afterPrevious(hung, async () => void got.push('next'), 20);
  assert.deepEqual(got, ['next']);
});
