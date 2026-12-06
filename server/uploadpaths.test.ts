// The upload paths a message names, also with spaces in the file name (a macOS screenshot).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uploadPaths } from './uploadpaths.ts';

const root = '/srv/taskdesk/data/uploads/';
const files = new Set([
  `${root}2026-11-20/mwpc4yp5-Bildschirmfoto 2026-11-20 um 10.51.22.png`,
  `${root}2026-11-20/ab12-plain.png`,
]);
const isFile = (p: string) => files.has(p);

test('a file name with spaces is found whole', () => {
  const msg = `Center it.\n\nAttached files (open them with the Read tool):\n- ${root}2026-11-20/mwpc4yp5-Bildschirmfoto 2026-11-20 um 10.51.22.png\n- ${root}2026-11-20/ab12-plain.png`;
  assert.deepEqual(uploadPaths(msg, root, isFile), [...files]);
});

test('a path inside a sentence stops before the following words', () => {
  const msg = `See ${root}2026-11-20/ab12-plain.png, and fix it.`;
  assert.deepEqual(uploadPaths(msg, root, isFile), [`${root}2026-11-20/ab12-plain.png`]);
});

test('quoted path and unknown paths', () => {
  assert.deepEqual(uploadPaths(`open "${root}2026-11-20/ab12-plain.png" now`, root, isFile), [`${root}2026-11-20/ab12-plain.png`]);
  assert.deepEqual(uploadPaths(`${root}nope.png and more`, root, isFile), []);
});

test('an image number after the path is not part of it, also with spaces in the name', () => {
  const msg = `Center [image #1].\n\nAttached files (open them with the Read tool):\n- ${root}2026-11-20/mwpc4yp5-Bildschirmfoto 2026-11-20 um 10.51.22.png (image #1)\n- ${root}2026-11-20/ab12-plain.png (image #2)`;
  assert.deepEqual(uploadPaths(msg, root, isFile), [...files]);
});
