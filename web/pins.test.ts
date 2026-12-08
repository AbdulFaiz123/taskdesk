import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isPinned, pinnedAt, pinsAfter, pinSections, PINNED_HEAD, REST_HEAD, withPins } from './pins.ts';

const a = { id: 'a' };
const b = { id: 'b', pins: { alice: 20 } };
const c = { id: 'c', pins: { alice: 10, bob: 30 }, status: 'idle' };
const d = { id: 'd', pins: { alice: 5 }, status: 'archived' };

test('a pin is the person’s own', () => {
  assert.equal(isPinned(b, 'alice'), true);
  assert.equal(isPinned(b, 'bob'), false);
  assert.equal(isPinned(c, 'bob'), true);
});

test('archived tasks are not in the Pinned group', () => {
  assert.equal(isPinned(d, 'alice'), false);
  assert.equal(isPinned(a, 'alice'), false);
});

test('the older one-for-all pin counts as the owner’s (single-user: "")', () => {
  assert.equal(pinnedAt({ id: 'x', pinned: 7, owner: 'alice' }, 'alice'), 7);
  assert.equal(pinnedAt({ id: 'x', pinned: 7, owner: 'alice' }, 'bob'), 0);
  assert.equal(pinnedAt({ id: 'x', pinned: 7 }, ''), 7);
});

test('pinsAfter: pins and unpins for one person, keeps the others, moves the older pin to the owner', () => {
  assert.deepEqual(pinsAfter(b, 'bob', true, 99), { alice: 20, bob: 99 });
  assert.deepEqual(pinsAfter(c, 'alice', false, 99), { bob: 30 });
  assert.deepEqual(pinsAfter(b, 'alice', true, 99), { alice: 20 }, 'pinning again keeps its place');
  assert.deepEqual(pinsAfter({ id: 'x', pinned: 7, owner: 'alice' }, 'bob', true, 99), { alice: 7, bob: 99 });
  assert.deepEqual(pinsAfter({ id: 'x', pinned: 7, owner: 'alice' }, 'alice', false, 99), {});
});

test('withPins: the viewer’s pins of every list come first, oldest pin first, once', () => {
  assert.deepEqual(withPins([a, b], [a, b, c, d], false, 'alice').map((t) => t.id), ['c', 'b', 'a']);
  assert.deepEqual(withPins([a, b], [a, b, c, d], false, 'bob').map((t) => t.id), ['c', 'a', 'b']);
});

test('withPins: Archive shows as it is; no pins: rows unchanged', () => {
  assert.deepEqual(withPins([d], [a, b, c, d], true, 'alice').map((t) => t.id), ['d']);
  const rows = [a];
  assert.equal(withPins(rows, [a], false, 'alice'), rows);
});

const flat = <T,>(r: T[]) => r.map((t) => ({ t, head: null as string | null }));

test('pinSections: Pinned on top, then the rest under Tasks', () => {
  const out = pinSections([c, b, a], false, 'alice', flat);
  assert.deepEqual(out.map((x) => [x.t.id, x.head]), [['c', PINNED_HEAD], ['b', null], ['a', REST_HEAD]]);
});

test('pinSections: the rest keeps its own heads; no pins or Archive: sectionize alone', () => {
  assert.deepEqual(pinSections([b, a], false, 'alice', (r) => r.map((t) => ({ t, head: 'Work' }))).map((x) => x.head), [PINNED_HEAD, 'Work']);
  assert.deepEqual(pinSections([b, a], false, 'carol', flat).map((x) => x.head), [null, null]);
  assert.deepEqual(pinSections([b], true, 'alice', flat).map((x) => x.head), [null]);
});

test('every case of pins.cases.json (the phones run them too)', () => {
  const file = JSON.parse(readFileSync(new URL('./pins.cases.json', import.meta.url), 'utf8'));
  const byId = new Map(file.tasks.map((t: { id: string }) => [t.id, t]));
  for (const c of file.cases) {
    const t = byId.get(c.task) as Parameters<typeof pinnedAt>[0];
    assert.equal(pinnedAt(t, c.who), c.at, `${c.name}: at`);
    assert.equal(isPinned(t, c.who), c.pinned, `${c.name}: pinned`);
  }
  for (const c of file.after) {
    assert.deepEqual(pinsAfter(byId.get(c.task) as Parameters<typeof pinsAfter>[0], c.who, c.on, c.now), c.pins, c.name);
  }
  for (const c of file.order) {
    assert.deepEqual(withPins([], file.tasks, false, c.who).map((t: { id: string }) => t.id), c.ids, c.name);
  }
});
