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

/**
 * Windows: a PowerShell script that puts the first open Chrome window on `rect` (physical pixels, from
 * screen.dipToScreenRect) and brings it forward; it prints "moved", or "none" when no Chrome window is open. Windows
 * 10/11 windows have an invisible resize border, so the window is made larger by it (DWM's extended frame bounds):
 * the visible edge then sits exactly on the half, without a gap. The process is DPI aware, so the numbers are pixels.
 */
function moveChromeScript(rect) {
  const r = { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) };
  return `$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class TdWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
}
"@
[TdWin]::SetProcessDPIAware() | Out-Null
$p = Get-Process -Name chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { 'none'; exit 0 }
$h = $p.MainWindowHandle
[TdWin]::ShowWindow($h, 9) | Out-Null
[TdWin]::SetWindowPos($h, [IntPtr]::Zero, ${r.x}, ${r.y}, ${r.w}, ${r.h}, 0x0044) | Out-Null
$o = New-Object TdWin+RECT; $v = New-Object TdWin+RECT
if ([TdWin]::GetWindowRect($h, [ref]$o) -and [TdWin]::DwmGetWindowAttribute($h, 9, [ref]$v, 16) -eq 0) {
  $l = $v.L - $o.L; $t = $v.T - $o.T; $rr = $o.R - $v.R; $b = $o.B - $v.B
  [TdWin]::SetWindowPos($h, [IntPtr]::Zero, ${r.x} - $l, ${r.y} - $t, ${r.w} + $l + $rr, ${r.h} + $t + $b, 0x0044) | Out-Null
}
[TdWin]::SetForegroundWindow($h) | Out-Null
'moved'`;
}

/** Windows: the PowerShell script that presses Ctrl+V in the app in front (dictated text into another app). */
const PASTE_SCRIPT = "(New-Object -ComObject WScript.Shell).SendKeys('^v')";

/** Arguments to run a PowerShell script without a window, a profile or quoting trouble (UTF-16LE base64). */
function powershellArgs(script) {
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
}

module.exports = { chromeCandidates, findChrome, chromeWindowArgs, chromeAppArgs, accel, serverArg, moveChromeScript, PASTE_SCRIPT, powershellArgs };
