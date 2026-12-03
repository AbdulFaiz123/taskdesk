import { test } from 'node:test';
import assert from 'node:assert/strict';
import { platformScript } from './uapersona.ts';

test('the platform script makes navigator.platform say the persona and stays quiet on errors', () => {
  class Navigator {}
  Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'Linux x86_64', configurable: true });
  const nav = new Navigator() as { platform: string };
  new Function('Navigator', platformScript('MacIntel'))(Navigator);
  assert.equal(nav.platform, 'MacIntel');
  assert.doesNotThrow(() => new Function('Navigator', platformScript('MacIntel'))(undefined));
  assert.match(platformScript('a"b'), /"a\\"b"/);
});
