// Subscription fees (fees.ts): parsing, the env seed, the part of a month in the days shown, the file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DAYS_A_MONTH, feeFor, feeOf, feeRows, loadFees, parseFee, saveFee } from './fees.ts';

test('a fee: numbers and "$200", null clears, nonsense throws', () => {
  assert.equal(parseFee('$200'), 200);
  assert.equal(parseFee(' 1,000 '), 1000);
  assert.equal(parseFee(19.999), 20);
  assert.equal(parseFee(''), null);
  assert.equal(parseFee(null), null);
  assert.throws(() => parseFee('lots'));
  assert.throws(() => parseFee(-5));
});

test('spread over the days shown: a month is 365/12 days', () => {
  assert.equal(feeFor(200, DAYS_A_MONTH), 200);
  assert.ok(Math.abs(feeFor(200, 7) - (200 * 7 * 12) / 365) < 1e-9);
});

test('saved fee wins over TASKDESK_ACCOUNT_<LABEL>_PRICE; no fee is null', () => {
  const env = { TASKDESK_ACCOUNT_WORK_PRICE: '$100' };
  assert.equal(feeOf({}, 'work', 'WORK', env), 100);
  assert.equal(feeOf({ work: 200 }, 'work', 'WORK', env), 200);
  assert.equal(feeOf({}, 'home', 'HOME', env), null);
  const rows = feeRows([{ id: 'work', label: 'WORK', name: 'a@example.com', owner: 'alice' }, { id: 'home', label: 'HOME', name: 'HOME' }], {}, DAYS_A_MONTH, env);
  assert.deepEqual(rows, [
    { id: 'work', label: 'a@example.com', monthly: 100, inPeriod: 100, owner: 'alice' },
    { id: 'home', label: 'HOME', monthly: null, inPeriod: 0 },
  ]);
});

test('the file: set, change, clear', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-fees-'));
  try {
    assert.deepEqual(loadFees(dir), {});
    saveFee(dir, 'work', 200);
    saveFee(dir, 'home', 20);
    assert.deepEqual(loadFees(dir), { work: 200, home: 20 });
    saveFee(dir, 'work', null);
    assert.deepEqual(loadFees(dir), { home: 20 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
