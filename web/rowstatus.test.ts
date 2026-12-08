import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rowKind, rowMark, rowWord } from './rowstatus.ts';

const { cases } = JSON.parse(readFileSync(new URL('./rowstatus.cases.json', import.meta.url), 'utf8'));

test('every row status case', () => {
  assert.ok(cases.length > 10);
  for (const c of cases) {
    assert.equal(rowKind(c.task, c.view, c.needsYou), c.kind, `${c.name}: kind`);
    assert.equal(rowWord(c.task, c.view, c.needsYou, c.hasRun), c.word, `${c.name}: word`);
    assert.equal(rowMark(c.task, c.view, c.needsYou), c.mark, `${c.name}: mark`);
  }
});
