# Which icon Windows really shows for the installed Taskdesk: starts it from its Start menu shortcut (like a person),
# reads the icons of its window (WM_GETICON, the window class) and of the shortcut, compares each with our
# assets/Taskdesk.ico and with Electron's own icon, and saves them plus a screenshot of the taskbar to -Out.
#
#   pwsh scripts/windows-icon-check.ps1 -Out dist-desktop/icons     (after windows-install-check.ps1)
param([string] $Out = 'dist-desktop/icons', [string] $ElectronExe = 'node_modules/electron/dist/electron.exe')
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$Out = (Resolve-Path $Out).Path
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class W {
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", EntryPoint="GetClassLongPtrW")] public static extern IntPtr GetClassLongPtr(IntPtr h, int i);
}
'@
$env:TASKDESK_SMOKE = $null
$env:TASKDESK_URL = 'http://127.0.0.1:9'
Get-Process Taskdesk -ErrorAction SilentlyContinue | Stop-Process -Force
$programs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$lnk = Get-ChildItem -Path $programs -Recurse -Filter 'Taskdesk*.lnk' | Select-Object -First 1
$sc = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk.FullName)
Write-Host "shortcut: $($lnk.FullName)"
Write-Host "  target: $($sc.TargetPath) $($sc.Arguments)"
Write-Host "  icon:   $($sc.IconLocation)"
$folder = (New-Object -ComObject Shell.Application).Namespace($lnk.DirectoryName)
Write-Host "  AppUserModelID: $($folder.ParseName($lnk.Name).ExtendedProperty('System.AppUserModel.ID'))"
Start-Process -FilePath $lnk.FullName

$win = [IntPtr]::Zero
for ($i = 0; $i -lt 60 -and $win -eq [IntPtr]::Zero; $i++) {
  Start-Sleep -Seconds 1
  $p = Get-Process Taskdesk -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
  if ($p) { $win = $p.MainWindowHandle; Write-Host "window: '$($p.MainWindowTitle)' of $($p.Path)" }
}
if ($win -eq [IntPtr]::Zero) { throw 'No Taskdesk window' }
Start-Sleep -Seconds 4

function Bmp([System.Drawing.Icon] $icon) {
  $b = [System.Drawing.Bitmap]::new(32, 32)
  $g = [System.Drawing.Graphics]::FromImage($b)
  [void] $g.Clear([System.Drawing.Color]::White)
  [void] $g.DrawIcon($icon, [System.Drawing.Rectangle]::new(0, 0, 32, 32))
  [void] $g.Dispose()
  return ,$b
}
function PixelDiff($a, $b) {
  $d = 0
  for ($x = 0; $x -lt 32; $x++) { for ($y = 0; $y -lt 32; $y++) {
    $p = $a.GetPixel($x, $y); $q = $b.GetPixel($x, $y)
    $d += [math]::Abs($p.R - $q.R) + [math]::Abs($p.G - $q.G) + [math]::Abs($p.B - $q.B)
  } }
  $d
}
$ours = Bmp ([System.Drawing.Icon]::new((Resolve-Path 'assets/Taskdesk.ico').Path, 32, 32))
$theirs = Bmp ([System.Drawing.Icon]::ExtractAssociatedIcon((Resolve-Path $ElectronExe).Path))
$ours.Save("$Out/ours.png"); $theirs.Save("$Out/electron.png")

$found = @{}
foreach ($k in @(@{ n = 'WM_GETICON big'; h = { [W]::SendMessage($win, 0x7F, [IntPtr]1, [IntPtr]::Zero) } },
                 @{ n = 'WM_GETICON small'; h = { [W]::SendMessage($win, 0x7F, [IntPtr]0, [IntPtr]::Zero) } },
                 @{ n = 'class icon'; h = { [W]::GetClassLongPtr($win, -14) } },
                 @{ n = 'class small icon'; h = { [W]::GetClassLongPtr($win, -34) } })) {
  $h = & $k.h
  if ($h -eq [IntPtr]::Zero) { Write-Host "$($k.n): none"; continue }
  $b = Bmp ([System.Drawing.Icon]::FromHandle($h))
  $b.Save("$Out/$($k.n -replace ' ', '-').png")
  $o = PixelDiff $b $ours; $e = PixelDiff $b $theirs
  $found[$k.n] = $o -lt $e
  Write-Host "$($k.n): $(if ($o -lt $e) { 'ours' } else { 'ELECTRON' }) (diff ours $o, electron $e)"
}
$iconFile = ($sc.IconLocation -split ',')[0]
if ($iconFile -and (Test-Path $iconFile)) {
  $b = Bmp ([System.Drawing.Icon]::ExtractAssociatedIcon($iconFile)); $b.Save("$Out/shortcut.png")
  $o = PixelDiff $b $ours; $e = PixelDiff $b $theirs
  $found['shortcut'] = $o -lt $e
  Write-Host "shortcut icon: $(if ($o -lt $e) { 'ours' } else { 'ELECTRON' }) (diff ours $o, electron $e)"
} else { Write-Host "shortcut icon file missing: '$iconFile'"; $found['shortcut'] = $false }

$s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$shot = New-Object System.Drawing.Bitmap $s.Width, $s.Height
$g = [System.Drawing.Graphics]::FromImage($shot); $g.CopyFromScreen($s.Location, [System.Drawing.Point]::Empty, $s.Size); $g.Dispose()
$shot.Save("$Out/screen.png")
Get-Process Taskdesk -ErrorAction SilentlyContinue | Stop-Process -Force
$bad = @($found.Keys | Where-Object { -not $found[$_] })
if ($bad.Count) { throw "Not our icon: $($bad -join ', ')" }
Write-Host 'ok: window and shortcut show our icon'
