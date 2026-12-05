// What the desktop app does differently outside macOS (Windows, also Linux). Pure functions (no Electron), tested in
// platform.test.cjs. On macOS main.cjs keeps its AppleScript, `open` and launchd paths; elsewhere it uses these.

const path = require('node:path');

/** Where Google Chrome usually is on Windows: per machine (64- and 32-bit) and per person. */
function chromeCandidates(env = process.env) {
  const rel = path.win32.join('Google', 'Chrome', 'Application', 'chrome.exe');
  return [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).map((dir) => path.win32.join(dir, rel));
}

/** Google Chrome on this computer, or null (then links open in the default browser). */
function findChrome(platform = process.platform, env = process.env, exists = require('node:fs').existsSync) {
  if (platform === 'win32') return chromeCandidates(env).find((p) => exists(p)) || null;
  if (platform === 'linux') {
    const dirs = String(env.PATH || '').split(path.posix.delimiter).filter(Boolean);
    for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
      for (const dir of dirs) {
        const p = path.posix.join(dir, name);
        if (exists(p)) return p;
      }
    }
  }
  return null;
}

/** Chrome arguments for a new window on `bounds` ({x, y, width, height}), optionally with one address. */
function chromeWindowArgs(bounds, url) {
  const args = ['--new-window'];
  if (bounds) args.push(`--window-position=${Math.round(bounds.x)},${Math.round(bounds.y)}`, `--window-size=${Math.round(bounds.width)},${Math.round(bounds.height)}`);
  if (url) args.push(url);
  return args;
}

/** Chrome arguments for the small app window of an approval card (approval.cjs has the why), like `openArgs` there. */
function chromeAppArgs(macArgs) {
  // approval.openArgs gives `open` arguments: ['-na', 'Google Chrome', '--args', ...chromeArgs].
  const i = macArgs.indexOf('--args');
  return i >= 0 ? macArgs.slice(i + 1) : [];
}

/** The application menu's accelerator for this platform: ⌘ on the Mac, Ctrl elsewhere. */
function accel(spec, platform = process.platform) {
  if (!spec || platform === 'darwin') return spec;
  return spec.replace(/\bCmd\b/g, 'Ctrl');
}

/**
 * The server address from the command line (`Taskdesk.exe --server=https://…`), else null. The Windows app has no
 * install script that writes server.json, so this (or the field on the start page) sets it once; it is then saved.
 */
function serverArg(argv) {
  for (const a of argv || []) {
    const m = /^--server=(.+)$/.exec(String(a));
    if (m) return m[1];
  }
  return null;
}

module.exports = { chromeCandidates, findChrome, chromeWindowArgs, chromeAppArgs, accel, serverArg };
