import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WIDGET_CSP, readWidgetMsg, widgetDoc } from './widget.ts';

const t = { ink: '#111', muted: '#555', line: '#ddd', surface: '#fff', soft: '#eee', accent: '#46a', add: '#0a0', del: '#a00', font: 'Inter', dark: false };

test('the frame blocks the network and carries the theme and the bridge', () => {
  const doc = widgetDoc('<b>Hi</b>', 'w1', t);
  assert.ok(doc.includes(WIDGET_CSP));
  assert.match(WIDGET_CSP, /default-src 'none'/);
  assert.ok(!/connect-src|https?:/.test(WIDGET_CSP));
  assert.ok(doc.includes('--ink:#111'));
  assert.ok(doc.includes('"w1"'));
  assert.ok(doc.endsWith('<body><b>Hi</b></body></html>'));
  // The CSP meta comes before the agent's HTML.
  assert.ok(doc.indexOf('Content-Security-Policy') < doc.indexOf('<b>Hi</b>'));
});

test('messages: only the frame id, height capped, prompt trimmed', () => {
  assert.equal(readWidgetMsg({ taskdeskWidget: 'other', height: 300 }, 'w1'), null);
  assert.deepEqual(readWidgetMsg({ taskdeskWidget: 'w1', height: 5000 }, 'w1'), { height: 640 });
  assert.deepEqual(readWidgetMsg({ taskdeskWidget: 'w1', height: 3 }, 'w1'), { height: 40 });
  assert.deepEqual(readWidgetMsg({ taskdeskWidget: 'w1', prompt: '  Explain this  ' }, 'w1'), { prompt: 'Explain this' });
  assert.equal(readWidgetMsg({ taskdeskWidget: 'w1', prompt: '   ' }, 'w1'), null);
  assert.equal(readWidgetMsg('x', 'w1'), null);
});
