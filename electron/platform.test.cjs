const test = require('node:test');
const assert = require('node:assert/strict');
const p = require('./platform.cjs');

test('Chrome on Windows: per machine first, then per person; none found means the default browser', () => {
  const env = { PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\alice\\AppData\\Local' };
  assert.deepEqual(p.chromeCandidates(env), [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Users\\alice\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe',
  ]);
  const perPerson = 'C:\\Users\\alice\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe';
  assert.equal(p.findChrome('win32', env, (f) => f === perPerson), perPerson);
  assert.equal(p.findChrome('win32', env, () => false), null);
  assert.equal(p.findChrome('darwin', env, () => true), null, 'the Mac uses open -a');
});

test('Chrome on Linux comes from the PATH', () => {
  assert.equal(p.findChrome('linux', { PATH: '/usr/local/bin:/usr/bin' }, (f) => f === '/usr/bin/chromium'), '/usr/bin/chromium');
});

test('a new Chrome window on the right half, and the approval window without open -a', () => {
  assert.deepEqual(p.chromeWindowArgs({ x: 960, y: 0, width: 960.4, height: 1040 }), ['--new-window', '--window-position=960,0', '--window-size=960,1040']);
  assert.deepEqual(p.chromeWindowArgs(null, 'https://example.com'), ['--new-window', 'https://example.com']);
  assert.deepEqual(p.chromeAppArgs(['-na', 'Google Chrome', '--args', '--app=https://example.com/', '--window-size=460,720']), ['--app=https://example.com/', '--window-size=460,720']);
});

test('menu keys: ⌘ on the Mac, Ctrl elsewhere', () => {
  assert.equal(p.accel('Cmd+N', 'darwin'), 'Cmd+N');
  assert.equal(p.accel('Cmd+N', 'win32'), 'Ctrl+N');
  assert.equal(p.accel('Alt+Cmd+L', 'win32'), 'Alt+Ctrl+L');
  assert.equal(p.accel('Shift+A', 'win32'), 'Shift+A');
  assert.equal(p.accel(undefined, 'win32'), undefined);
});

test('--server=… from the command line', () => {
  assert.equal(p.serverArg(['Taskdesk.exe', '--server=https://taskdesk.example.com']), 'https://taskdesk.example.com');
  assert.equal(p.serverArg(['Taskdesk.exe']), null);
});

test('Windows: the Chrome window goes on the half without the invisible border, PowerShell runs it encoded', () => {
  const s = p.moveChromeScript({ x: 960.4, y: 0, width: 960, height: 1040 });
  assert.match(s, /SetProcessDPIAware/);
  assert.match(s, /SetWindowPos\(\$h, \[IntPtr\]::Zero, 960, 0, 960, 1040, 0x0044\)/);
  assert.match(s, /DwmGetWindowAttribute\(\$h, 9,/, 'DWMWA_EXTENDED_FRAME_BOUNDS');
  assert.match(s, /'none'; exit 0/);
  const args = p.powershellArgs(p.PASTE_SCRIPT);
  assert.deepEqual(args.slice(0, 2), ['-NoProfile', '-NonInteractive']);
  assert.equal(Buffer.from(args.at(-1), 'base64').toString('utf16le'), p.PASTE_SCRIPT);
});

test('macOS-only app calls stay behind a Mac check (app.isActive threw in the main process on Windows)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const macOnly = /\bapp\.(isActive|isHidden|setActivationPolicy|dock)\b/;
  const bad = [];
  for (const f of fs.readdirSync(__dirname).filter((n) => n.endsWith('.cjs') && !n.endsWith('.test.cjs'))) {
    fs.readFileSync(path.join(__dirname, f), 'utf8').split('\n').forEach((line, i) => {
      if (macOnly.test(line) && !/^\s*\/\//.test(line) && !/\bMAC\b|darwin/.test(line)) bad.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, []);
});
