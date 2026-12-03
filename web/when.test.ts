import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWhen } from './when.ts';

// Friday 20 Nov 2026, 12:08 local time.
const NOW = new Date(2026, 10, 20, 12, 8).getTime();
const d = (y: number, mo: number, day: number, h = 9, m = 0) => new Date(y, mo - 1, day, h, m).getTime();
const H = 3600_000;

test('relative times, also written out (like Superhuman)', () => {
  for (const s of ['2 days', 'in 2 days', '2d', '2 Days', 'two days', '2 tage']) assert.equal(parseWhen(s, NOW), NOW + 48 * H, s);
  assert.equal(parseWhen('3h', NOW), NOW + 3 * H);
  assert.equal(parseWhen('an hour', NOW), NOW + H);
  assert.equal(parseWhen('in 30 min', NOW), NOW + 30 * 60_000);
  assert.equal(parseWhen('1 week', NOW), NOW + 7 * 24 * H);
  assert.equal(parseWhen('2 weeks', NOW), NOW + 14 * 24 * H);
  assert.equal(parseWhen('1 month', NOW), d(2026, 12, 20, 12, 8));
  assert.equal(parseWhen('2 days 9am', NOW), d(2026, 11, 22, 9));
  assert.equal(parseWhen('2 hours 9am', NOW), null);
});

test('days and parts of the day', () => {
  assert.equal(parseWhen('tomorrow', NOW), d(2026, 11, 21));
  assert.equal(parseWhen('tomorrow morning', NOW), d(2026, 11, 21));
  assert.equal(parseWhen('tomorrow evening', NOW), d(2026, 11, 21, 18));
  assert.equal(parseWhen('tonight', NOW), d(2026, 11, 20, 18));
  assert.equal(parseWhen('this evening', NOW), d(2026, 11, 20, 18));
  assert.equal(parseWhen('evening', NOW), d(2026, 11, 20, 18));
  assert.equal(parseWhen('morning', NOW), d(2026, 11, 21, 9));
  assert.equal(parseWhen('mon', NOW), d(2026, 11, 23));
  assert.equal(parseWhen('monday 3pm', NOW), d(2026, 11, 23, 15));
  assert.equal(parseWhen('fri 9:30', NOW), d(2026, 11, 27, 9, 30));
  assert.equal(parseWhen('next week', NOW), d(2026, 11, 23));
  assert.equal(parseWhen('weekend', NOW), d(2026, 11, 21));
  assert.equal(parseWhen('next month', NOW), d(2026, 12, 1));
  assert.equal(parseWhen('day after tomorrow', NOW), d(2026, 11, 22));
  assert.equal(parseWhen('übermorgen 10', NOW), d(2026, 11, 22, 10));
});

test('times and dates', () => {
  assert.equal(parseWhen('14:00', NOW), d(2026, 11, 20, 14));
  assert.equal(parseWhen('3pm', NOW), d(2026, 11, 20, 15));
  assert.equal(parseWhen('10', NOW), d(2026, 11, 21, 10));
  assert.equal(parseWhen('24.12.', NOW), d(2026, 12, 24));
  assert.equal(parseWhen('24.12. 15', NOW), d(2026, 12, 24, 15));
  assert.equal(parseWhen('1.1.', NOW), d(2027, 1, 1));
  assert.equal(parseWhen('dec 24', NOW), d(2026, 12, 24));
  assert.equal(parseWhen('24 dec 3pm', NOW), d(2026, 12, 24, 15));
  assert.equal(parseWhen('jan 5th', NOW), d(2027, 1, 5));
  assert.equal(parseWhen('2026-12-24 9', NOW), d(2026, 12, 24));
  assert.equal(parseWhen('31.2.', NOW), null);
  assert.equal(parseWhen('banana', NOW), null);
  assert.equal(parseWhen('', NOW), null);
});

test('autocomplete: short forms complete, unclear input lists every reading', async () => {
  const { suggestWhen } = await import('./when.ts');
  const labels = (q: string) => suggestWhen(q, NOW).map((s) => s.label);
  assert.deepEqual(suggestWhen('2d', NOW), [{ label: 'In 2 days', at: NOW + 48 * H }]);
  assert.deepEqual(labels('2 da'), ['In 2 days']);
  assert.deepEqual(labels('2'), ['In 2 hours', 'In 2 days', 'In 2 weeks', 'In 2 months', 'In 2 minutes', '2 PM', '2 AM']);
  assert.deepEqual(labels('2 m'), ['In 2 minutes', 'In 2 months']);
  assert.deepEqual(labels('a w'), ['In a week']);
  assert.deepEqual(labels('tom'), ['Tomorrow morning', 'Tomorrow afternoon', 'Tomorrow evening']);
  assert.deepEqual(labels('tom eve'), ['Tomorrow evening']);
  assert.deepEqual(labels('fri 3'), ['Friday 3 PM', 'Friday 3 AM']);
  assert.deepEqual(suggestWhen('fri 3', NOW)[0].at, d(2026, 11, 27, 15));
  assert.deepEqual(labels('next'), ['Next week', 'Next month']);
  assert.deepEqual(labels('next fr'), ['Next Friday']);
  assert.deepEqual(labels('3pm'), ['3 PM']);
  assert.deepEqual(labels('dec 24'), ['Dec 24']);
  assert.deepEqual(labels('banana'), []);
});
