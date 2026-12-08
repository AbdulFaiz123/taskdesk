import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tourSignIn } from './tourSignIn.ts';

test('Claude: wait for a complete OAuth link and show the code field only if requested', () => {
  const url = 'https://claude.ai/oauth/authorize?state=demo';
  assert.equal(tourSignIn('Opening browser\r\n' + url, 'claude'), null);
  assert.deepEqual(tourSignIn(url + '\r\nPaste code here if prompted > ', 'claude'), { url, pasteCode: true });
});

test('Codex: browser callback and device code both stay out of the terminal', () => {
  const browser = 'https://auth.openai.com/oauth/authorize?state=demo';
  const device = 'https://auth.openai.com/codex/device';
  assert.deepEqual(tourSignIn('Callback http://localhost:1455\n' + browser + '\n', 'codex'), { url: browser, pasteCode: false });
  assert.deepEqual(tourSignIn(device + '\nEnter this one-time code\nAB12-CD34E\n', 'codex'), { url: device, code: 'AB12-CD34E', pasteCode: false });
});

test('Google: show a code field and ignore documentation and untrusted links', () => {
  const url = 'https://accounts.google.com/o/oauth2/auth?state=demo';
  const output = url + '\nhttps://accounts.google.com.example.org/sign-in\nOr, paste the authorization code here and press Enter:\n';
  assert.deepEqual(tourSignIn(output, 'antigravity'), { url, pasteCode: true });
  assert.equal(tourSignIn('https://demo' + '@accounts.google.com/sign-in\n', 'antigravity'), null);
  assert.equal(tourSignIn('http://accounts.google.com/sign-in\n', 'antigravity'), null);
});

test('GitHub: recognize the device code and start the prompt without a visible terminal', () => {
  const url = 'https://github.com/login/device';
  const output = '! First copy your one-time code: 1A2B-3C4D\r\nPress Enter to open ' + url + ' in your browser... ';
  assert.deepEqual(tourSignIn(output, 'github'), { url, code: '1A2B-3C4D', pasteCode: false, startDevicePrompt: true });
  assert.equal(tourSignIn('See https://github.com/settings/tokens\n', 'github'), null);
});
