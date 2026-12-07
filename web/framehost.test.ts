import assert from 'node:assert/strict';
import { test } from 'node:test';
import { framePlace } from './framehost.ts';

const O = 'https://box.tailxxxx.ts.net';
const start = '/preview/AbCdEfGhIjKlMnOpQrStUv/index.html';

test('the page may say where it is only under its own preview token', () => {
  assert.equal(framePlace(start, `${O}/preview/AbCdEfGhIjKlMnOpQrStUv/docs/a.html#x`, O), `${O}/preview/AbCdEfGhIjKlMnOpQrStUv/docs/a.html#x`);
  for (const bad of [
    "javascript:fetch('/api/tasks')",
    `${O}/preview/OtherTokenOtherToken12/x.html`,
    `${O}/api/tasks`,
    'https://evil.example/preview/AbCdEfGhIjKlMnOpQrStUv/x.html',
    'data:text/html,<script>1</script>',
    'not a url',
    `${O}/preview/AbCdEfGhIjKlMnOpQrStUvX/x.html`,
  ])
    assert.equal(framePlace(start, bad, O), null, bad);
});
