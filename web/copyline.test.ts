import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { copyLine } from './copyline.ts';

const { cases } = JSON.parse(fs.readFileSync(new URL('./copyline.cases.json', import.meta.url), 'utf8'));

for (const c of cases)
  test(`copyLine: ${c.name}`, () => {
    const r = copyLine(c.src);
    if (c.code === null) assert.equal(r, null);
    else assert.deepEqual(r, { code: c.code, note: c.note });
  });
