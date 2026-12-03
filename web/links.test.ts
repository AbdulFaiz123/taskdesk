import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Task } from './api.ts';
import { linksInServerBrowser, plainClick, serverBrowserUrl } from './links.ts';

const o = 'https://myserver.tailxxxx.ts.net';
const t = (place?: string) => ({ id: 'a', place }) as Task;

test('only my server tasks in server mode send links to the server browser', () => {
  assert.equal(linksInServerBrowser(true, t(), true), true);
  assert.equal(linksInServerBrowser(true, t('gpu-box'), true), true);
  assert.equal(linksInServerBrowser(true, t('my-mac'), true), false);
  assert.equal(linksInServerBrowser(false, t(), true), false);
  assert.equal(linksInServerBrowser(true, t(), false), false);
  assert.equal(linksInServerBrowser(true, null, true), false);
});

test('web addresses go, Taskdesk pages, files and other schemes stay', () => {
  assert.equal(serverBrowserUrl('https://github.com/x/pull/1', o), 'https://github.com/x/pull/1');
  assert.equal(serverBrowserUrl('http://localhost:5173/', o), 'http://localhost:5173/');
  assert.equal(serverBrowserUrl('/api/media/x.png', o), null);
  assert.equal(serverBrowserUrl(`${o}/api/media/x.png`, o), null);
  assert.equal(serverBrowserUrl('file:///Users/x/a.mp4', o), null);
  assert.equal(serverBrowserUrl('mailto:a@b.c', o), null);
  assert.equal(serverBrowserUrl('taskdesk://tile', o), null);
  assert.equal(serverBrowserUrl('', o), null);
});

test('a modified or middle click opens on this device', () => {
  const c = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  assert.equal(plainClick(c), true);
  assert.equal(plainClick({ ...c, metaKey: true }), false);
  assert.equal(plainClick({ ...c, ctrlKey: true }), false);
  assert.equal(plainClick({ ...c, button: 1 }), false);
});
