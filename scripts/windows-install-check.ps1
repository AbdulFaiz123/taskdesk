# Checks the Windows installer on a clean Windows (CI): TaskdeskSetup.exe of build A installs Taskdesk per person, the
# app starts once (TASKDESK_SMOKE=1: it draws its first page and quits), the Start menu shortcut is there, and
# Update.exe updates it from build B's RELEASES and .nupkg, the files the app's updater downloads (electron/updater.cjs).
#
#   pwsh scripts/windows-install-check.ps1 -A dist-desktop/a/installer -VersionA 0.0.1 -B dist-desktop/b/installer -VersionB 0.0.2
#   -B https://github.com/<owner>/<repo>/releases/download/desktop-v0.1.12   (update from a published release)
#   -Clean   removes an earlier install first
param(
  [Parameter(Mandatory)] [string] $A,
  [Parameter(Mandatory)] [string] $VersionA,
  [string] $B,
  [string] $VersionB,
  [switch] $Clean
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-props.ps1"
$env:TASKDESK_SMOKE = '1'
$env:TASKDESK_URL = 'http://127.0.0.1:9'
$root = Join-Path $env:LOCALAPPDATA 'taskdesk'
if ($Clean -and (Test-Path $root)) {
  Get-Process Taskdesk -ErrorAction SilentlyContinue | Stop-Process -Force
  if (Test-Path (Join-Path $root 'Update.exe')) { Start-Process -FilePath (Join-Path $root 'Update.exe') -ArgumentList '--uninstall' -Wait }
  Start-Sleep -Seconds 3
  Remove-Item -Recurse -Force $root -ErrorAction SilentlyContinue
  Write-Host 'ok: earlier install removed'
}

function Wait-For([string] $what, [scriptblock] $ok, [int] $seconds = 180) {
  for ($i = 0; $i -lt $seconds; $i += 2) {
    if (& $ok) { Write-Host "ok: $what"; return }
    Start-Sleep -Seconds 2
  }
  throw "Timed out: $what"
}

# 1. Install A (silent, per person, no admin).
Start-Process -FilePath (Join-Path $A 'TaskdeskSetup.exe') -ArgumentList '--silent' -Wait
Wait-For "app-$VersionA installed" { Test-Path (Join-Path $root "app-$VersionA\Taskdesk.exe") }
Wait-For 'Update.exe' { Test-Path (Join-Path $root 'Update.exe') }
$programs = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
Wait-For 'Start menu shortcut' { Get-ChildItem -Path $programs -Recurse -Filter 'Taskdesk*.lnk' -ErrorAction SilentlyContinue }

# The shortcut carries the id the app claims (electron/updater.cjs SQUIRREL_ID; the taskbar takes the button's icon
# from the shortcut of that id) and an icon file that is there (the stub in the install folder, not app-<version>\).
function Check-Shortcut([string] $when) {
  $lnk = Get-ChildItem -Path $programs -Recurse -Filter 'Taskdesk*.lnk' | Select-Object -First 1
  $sc = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk.FullName)
  $id = [AppModel]::OfFile($lnk.FullName, 5)
  if ($id -cne 'com.squirrel.taskdesk.Taskdesk') { throw "Shortcut ($when) has AppUserModelID '$id', the app claims com.squirrel.taskdesk.Taskdesk" }
  $icon = ($sc.IconLocation -split ',')[0]
  if (-not $icon -or -not (Test-Path $icon)) { throw "Shortcut ($when) icon file '$icon' is not there" }
  if ($icon -match '\\app-[0-9]') { throw "Shortcut ($when) icon '$icon' is in a version folder an update deletes" }
  Write-Host "ok: shortcut ($when) id $id, icon $icon"
}
Check-Shortcut 'installed'

# 2. The installed exe carries our icon and version (rcedit), not Electron's.
$info = (Get-Item (Join-Path $root "app-$VersionA\Taskdesk.exe")).VersionInfo
if ($info.ProductName -ne 'Taskdesk') { throw "ProductName is '$($info.ProductName)'" }
if (-not $info.FileVersion.StartsWith($VersionA)) { throw "FileVersion is '$($info.FileVersion)'" }
Write-Host "ok: Taskdesk.exe $($info.FileVersion)"

# 3. The installed app starts and draws its first page.
$p = Start-Process -FilePath (Join-Path $root "app-$VersionA\Taskdesk.exe") -PassThru -Wait
if ($p.ExitCode -ne 0) { throw "The installed app exited with $($p.ExitCode)" }
Write-Host 'ok: installed app starts'

# 4. Update to B from its release files: a folder, or a GitHub release's download address (what the app's updater uses).
if ($B) {
  $feed = if ($B -match '^https://') { $B } else { (Resolve-Path $B).Path }
  & (Join-Path $root 'Update.exe') "--update=$feed" | Out-Host
  Wait-For "updated to app-$VersionB" { Test-Path (Join-Path $root "app-$VersionB\Taskdesk.exe") }
  $p = Start-Process -FilePath (Join-Path $root "app-$VersionB\Taskdesk.exe") -PassThru -Wait
  if ($p.ExitCode -ne 0) { throw "The updated app exited with $($p.ExitCode)" }
  Write-Host 'ok: updated app starts'
  Check-Shortcut 'updated'
}
Get-Process Taskdesk -ErrorAction SilentlyContinue | Stop-Process -Force
