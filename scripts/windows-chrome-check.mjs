#!/usr/bin/env node
// CI (Windows runner, which has Chrome): starts Chrome, moves its window with the same script the app runs for
// "Taskdesk left, Chrome right" (electron/platform.cjs moveChromeScript) and checks where its visible edge is.
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const p = require('../electron/platform.cjs');

const chrome = p.findChrome();
if (!chrome) throw new Error('no Chrome on this runner');
const child = spawn(chrome, ['--no-first-run', '--no-default-browser-check', '--user-data-dir=' + process.env.RUNNER_TEMP + '\\chrome-check', 'about:blank'], { detached: true, stdio: 'ignore' });
child.unref();
const ps = (script) => execFileSync('powershell.exe', p.powershellArgs(script), { encoding: 'utf8', windowsHide: true }).trim();
const target = { x: 400, y: 50, width: 700, height: 500 };
let out = 'none';
for (let i = 0; i < 20 && out !== 'moved'; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  out = ps(p.moveChromeScript(target));
}
if (out !== 'moved') throw new Error(`Chrome window not moved: ${out}`);
await new Promise((r) => setTimeout(r, 500));
const seen = ps(`Add-Type @"
using System; using System.Runtime.InteropServices;
public static class TdChk { [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s); }
"@
[TdChk]::SetProcessDPIAware() | Out-Null
$h = (Get-Process -Name chrome | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle
$v = New-Object TdChk+RECT; [TdChk]::DwmGetWindowAttribute($h, 9, [ref]$v, 16) | Out-Null
"$($v.L),$($v.T),$($v.R - $v.L),$($v.B - $v.T)"`);
const [x, y, w, h] = seen.split(',').map(Number);
console.log(`visible Chrome window: ${seen} (wanted ${target.x},${target.y},${target.width},${target.height})`);
try { execFileSync('taskkill', ['/IM', 'chrome.exe', '/F'], { stdio: 'ignore' }); } catch {}
if (Math.abs(x - target.x) > 2 || Math.abs(y - target.y) > 2 || Math.abs(w - target.width) > 2 || Math.abs(h - target.height) > 2) {
  throw new Error('Chrome window is not where it should be');
}
console.log('Chrome placed on the right spot');
