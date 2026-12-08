import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOUR_SCREEN_KEY, forgetScreen, keepScreen, resumeScreen } from './tourresume.ts';

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};
const SCREENS = ['hello', 'use', 'model', 'access', 'practice'] as const;

test('starts at the first screen without a saved one', () => {
  assert.equal(resumeScreen(SCREENS, mem()), 'hello');
  assert.equal(resumeScreen(SCREENS, null), 'hello');
});

test('a restart goes on at the saved screen', () => {
  const s = mem();
  keepScreen('access', s);
  assert.equal(s.m.get(TOUR_SCREEN_KEY), 'access');
  assert.equal(resumeScreen(SCREENS, s), 'access');
});

test('a screen this tour does not have starts at the beginning', () => {
  const s = mem();
  keepScreen('access', s);
  assert.equal(resumeScreen(['hello', 'use', 'model', 'practice'], s), 'hello');
});

test('the end of the tour forgets the screen', () => {
  const s = mem();
  keepScreen('practice', s);
  forgetScreen(s);
  assert.equal(resumeScreen(SCREENS, s), 'hello');
});

test('broken storage never breaks the tour', () => {
  const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
  keepScreen('access', bad);
  forgetScreen(bad);
  assert.equal(resumeScreen(SCREENS, bad), 'hello');
});
