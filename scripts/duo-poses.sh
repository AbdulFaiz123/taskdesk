#!/usr/bin/env bash
# The iPhone Duo's poses (Mac only, local): fold, unfold and partly fold the Duo simulator around an open task and the
# ways it closes, and check that nothing is left behind. Before one split view served every pose, a pose change or a closing chat could leave
# the chat's bar buttons as empty glass circles at the bottom (docs/cards.md); every past fix covered one trigger only.
#
# Needs: the Duo simulator (iOS 27.1 runtime, a device named "Duo"), Xcode's Device Hub (the poses have no simctl
# command: this script presses Device Hub's Closed / Partially Open / Open buttons through System Events, so the
# calling app needs Accessibility), and the simulator build in ios/build (see .github/workflows/ios.yml).
# Writes PNGs to ios-shots/duo-poses/; exits 1 when a check finds something left behind.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/ios-shots/duo-poses"; mkdir -p "$OUT"; rm -f "$OUT"/*.png
DEV="${DUO_DEVICE:-$(xcrun simctl list devices available -j | python3 -c 'import json,sys; d=json.load(sys.stdin)["devices"]; print(next(x["udid"] for k,v in d.items() for x in v if x["name"] in ("Duo", "iPhone Duo")))')}"
xcrun simctl boot "$DEV" 2>/dev/null || true
xcrun simctl bootstatus "$DEV" -b >/dev/null 2>&1 || true
open -g -a /Applications/Xcode.app/Contents/Applications/DeviceHub.app; sleep 6

# The demo server and the app (ios-shots.sh in serve mode), until this script ends.
SHOTS_ONLY=serve SHOTS_DEVICE="$DEV" "$ROOT/scripts/ios-shots.sh" > "$OUT/serve.log" 2>&1 &
SERVE=$!
trap 'kill $SERVE 2>/dev/null; pkill -f "$ROOT/server/index.ts" 2>/dev/null || true' EXIT
for _ in $(seq 1 180); do grep -q "^serving:" "$OUT/serve.log" 2>/dev/null && break; sleep 1; done
grep -q "^serving:" "$OUT/serve.log" || { tail -20 "$OUT/serve.log"; echo "demo server did not start"; exit 1; }
SHOT="$ROOT/ios-shots/shot.sh"

# Device Hub's pose buttons sit five levels under its window (a full walk of the window takes a minute).
pose() {
  local _
  for _ in 1 2 3 4 5 6; do
    osascript - "$1" <<'AS' >/dev/null 2>&1 && { sleep 5; return 0; }
on press(l, want)
  repeat with x in l
    if class of x is list then
      if my press(x, want) then return true
    else
      try
        tell application "System Events"
          if help of x is want then
            click x
            return true
          end if
        end tell
      end try
    end if
  end repeat
  return false
end press
on run argv
  tell application "System Events" to tell process "Device Hub"
    set l to every button of UI elements of (UI elements of (UI elements of (UI elements of (UI elements of window 1))))
  end tell
  if not my press(l, item 1 of argv) then error "no pose button"
end run
AS
    sleep 5   # Device Hub still loading the device
  done
  echo "Device Hub: no pose button $1"; exit 1
}
# The app, launched with a task open.
launch() {
  SHOTS_DISPLAY=primary "$SHOT" _launch 7 -demoOpen demo-long -demoCloseWatch 1 >/dev/null 2>&1 || true; rm -f "$ROOT/ios-shots/_launch.png"
}
# The open task closes (as back, archive or "nothing else needs you" close it).
close_task() { touch "$(xcrun simctl get_app_container "$DEV" dev.taskdesk.mobile data)/tmp/demoCloseNow"; sleep 4; }
inner() { xcrun simctl io "$DEV" screenshot --display=primary-1 --mask=black "$OUT/$1.png" >/dev/null 2>&1; }
outer() { xcrun simctl io "$DEV" screenshot --display=primary --mask=black "$OUT/$1.png" >/dev/null 2>&1; }

FAIL=0
# The open Duo with no task open: the bottom of the right page (left of the side strip) is plain background.
# Left-behind bar buttons show there as glass circles and capsules.
cat > "$OUT/check.py" <<'PY'
import struct, sys, zlib
def png(path):
    d = open(path, 'rb').read(); i = 8; w = h = 0; ct = 0; idat = b''
    while i < len(d):
        n, t = struct.unpack('>I4s', d[i:i + 8]); c = d[i + 8:i + 8 + n]; i += 12 + n
        if t == b'IHDR': w, h, _, ct = struct.unpack('>IIBB', c[:10])
        elif t == b'IDAT': idat += c
    bpp = {2: 3, 6: 4}[ct]; raw = zlib.decompress(idat); s = w * bpp; rows = []; prev = bytearray(s); p = 0
    for _ in range(h):
        f = raw[p]; line = bytearray(raw[p + 1:p + 1 + s]); p += 1 + s
        for x in range(s):
            a = line[x - bpp] if x >= bpp else 0; b = prev[x]; cc = prev[x - bpp] if x >= bpp else 0
            if f == 1: line[x] = (line[x] + a) & 255
            elif f == 2: line[x] = (line[x] + b) & 255
            elif f == 3: line[x] = (line[x] + (a + b) // 2) & 255
            elif f == 4:
                pa, pb, pc = abs(b - cc), abs(a - cc), abs(a + b - 2 * cc)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else cc)) & 255
        rows.append(line); prev = line
    return w, h, bpp, rows
w, h, bpp, rows = png(sys.argv[1])
x0, x1, y0, y1 = map(float, sys.argv[2:6])
px = [tuple(rows[y][x * bpp:x * bpp + 3]) for y in range(int(h * y0), int(h * y1), 2) for x in range(int(w * x0), int(w * x1), 2)]
bg = sorted(px)[len(px) // 2]
# Glass is nearly the background's color: its rim and shadow differ by a few levels only.
off = sum(1 for q in px if max(abs(q[k] - bg[k]) for k in range(3)) > 5)
print(f'{off / len(px):.4f}')
PY
# clear <shot> <what> x0 x1 y0 y1: that part of the shot (fractions of its size) is plain background.
clear() {
  local r; r="$(python3 "$OUT/check.py" "$OUT/$1.png" "$3" "$4" "$5" "$6")"
  if python3 -c "import sys; sys.exit(0 if float('$r') < 0.003 else 1)"; then echo "ok    $1 ($2 clear)"; else echo "FAIL  $1: something is drawn $2 ($r)"; FAIL=1; fi
}
# The open Duo with no task open: the bottom of the right page, left of the side strip.
clear_bottom() { clear "$1" "at the bottom of the empty right page" .45 .88 .80 .97; }
# The closed Duo with the chat open: below the reply box, above the home indicator (the back button belongs in the strip).
clear_under_reply() { clear "$1" "under the reply box" .30 .60 .945 .965; }

# 1. Open: a task closes in the split view.
pose Open; launch; inner 1-open-chat; close_task; inner 1-closed-task; clear_bottom 1-closed-task
# 2. Open → Closed → Open → Closed → Open with a task open, then it closes.
launch; pose Closed; outer 2-closed-chat; clear_under_reply 2-closed-chat; pose Open; inner 2-reopened-chat; pose Closed; outer 2-closed-again; clear_under_reply 2-closed-again; pose Open
inner 2-open-chat; close_task; inner 2-closed-task; clear_bottom 2-closed-task
# 3. Closed: back to the list, then unfold.
pose Closed; launch; close_task; outer 3-closed-list; pose Open; inner 3-opened-list; clear_bottom 3-opened-list
# 4. Partly folded and back with a task open, then it closes.
launch; pose "Partially Open"; inner 4-partly-chat; pose Open; pose Closed; outer 4-closed-chat; clear_under_reply 4-closed-chat; pose Open
close_task; inner 4-closed-task; clear_bottom 4-closed-task
# 5. Folded and unfolded while the app is in the background, then the task closes.
pose Closed; launch; xcrun simctl launch "$DEV" com.apple.Preferences >/dev/null; sleep 2
pose Open; xcrun simctl launch "$DEV" dev.taskdesk.mobile >/dev/null; sleep 4; inner 5-back-chat
close_task; inner 5-closed-task; clear_bottom 5-closed-task
echo "shots: $OUT"
exit $FAIL
