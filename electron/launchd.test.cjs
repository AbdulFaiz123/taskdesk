const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePrint, serviceNeedsStart, updateCheck } = require('./launchd.cjs');

const print = (state, runs) => `gui/501/dev.taskdesk.service = {\n\tactive count = 0\n\tstate = ${state}\n\tinherited environment = {\n\t}\n\truns = ${runs}\n\tlast exit code = 0\n}`;

test('parsePrint reads state and runs; nothing is not loaded', () => {
  assert.deepEqual(parsePrint(print('running', 4)), { running: true, runs: 4 });
  assert.deepEqual(parsePrint(print('not running', 1)), { running: false, runs: 1 });
  assert.equal(parsePrint(''), null);
  assert.equal(parsePrint(null), null);
});

test('the service is started only when loaded and not running', () => {
  assert.equal(serviceNeedsStart(parsePrint(print('not running', 1))), true);
  assert.equal(serviceNeedsStart(parsePrint(print('running', 1))), false);
  assert.equal(serviceNeedsStart(null), false, 'not loaded: keepServiceLoaded bootstraps it');
});

test('the update job is started after 3 intervals without a run', () => {
  const job = { running: false, runs: 1 };
  let r = updateCheck(job, null, 0);
  assert.equal(r.start, false);
  r = updateCheck(job, r.seen, 10 * 60_000);
  assert.equal(r.start, false, '10 min: launchd may still run it');
  r = updateCheck(job, r.seen, 15 * 60_000);
  assert.equal(r.start, true, '15 min without a run');
  assert.equal(updateCheck(job, r.seen, 16 * 60_000).start, false, 'the clock starts again after a kickstart');
});

test('a run in between, or a running job, resets the clock', () => {
  const seen = { runs: 1, at: 0 };
  assert.deepEqual(updateCheck({ running: false, runs: 2 }, seen, 20 * 60_000), { seen: { runs: 2, at: 20 * 60_000 }, start: false });
  assert.equal(updateCheck({ running: true, runs: 1 }, seen, 20 * 60_000).start, false);
  assert.deepEqual(updateCheck(null, seen, 1), { seen: null, start: false });
});
