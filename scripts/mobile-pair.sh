#!/usr/bin/env bash
# Pairs the Taskdesk phone app (iPhone and Android): shows a QR code with this machine's Tailscale address and the
# mobile token. Scan it on the app's pairing screen (the iPhone's Camera app opens taskdesk://pair?… in the app too). The token stays on your devices.
# Whoever has the token controls Taskdesk (and so this machine): never share the QR code or the link.
# On a Linux server (server mode) run it as the service user: sudo -u taskdesk -H /srv/taskdesk/app/scripts/mobile-pair.sh
set -euo pipefail
LINUX=0; [ "$(uname)" = Linux ] && LINUX=1
if [ -n "${TASKDESK_DATA:-}" ]; then DATA="$TASKDESK_DATA"
elif [ "$LINUX" = 1 ] && [ -d /srv/taskdesk/data ] && [ ! -d "$HOME/.taskdesk" ]; then DATA=/srv/taskdesk/data
else DATA="$HOME/.taskdesk"; fi
PORT="${TASKDESK_MOBILE_PORT:-5272}"
TS=$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)
IP=$("$TS" ip -4 2>/dev/null | head -1) || true
[ -n "$IP" ] || { echo "Tailscale is not running on this machine." >&2; exit 1; }
# Multiplayer (people.json): each person has their own token; name the person: mobile-pair.sh <person>
TOKEN_FILE="$DATA/mobile-token"
if [ -e "$DATA/people.json" ]; then
  PERSON="${1:-}"
  [[ "$PERSON" =~ ^[a-z0-9][a-z0-9-]{0,62}$ ]] || { echo "Shared Taskdesk: name the person, e.g. $0 <person> (the id in people.json)." >&2; exit 1; }
  shift
  TOKEN_FILE="$DATA/mobile-tokens/$PERSON"
fi
if [ ! -r "$TOKEN_FILE" ]; then
  [ "$LINUX" = 1 ] && [ -e "$TOKEN_FILE" ] && { echo "Run it as the service user: sudo -u taskdesk -H $0" >&2; exit 1; }
  echo "No $TOKEN_FILE yet: is the person in people.json? The service makes the tokens when it starts (pnpm restart, or sudo systemctl restart taskdesk)." >&2; exit 1
fi
TOKEN=$(tr -d '\n' < "$TOKEN_FILE")
URL="taskdesk://pair?host=$IP&port=$PORT&token=$TOKEN"
if [ "$LINUX" = 1 ]; then
  # A server has no screen: the QR code in this terminal (qrencode, installed by install-server.sh).
  command -v qrencode >/dev/null || { echo "qrencode is missing: sudo apt-get install qrencode" >&2; exit 1; }
  printf '%s' "$URL" | qrencode -t ansiutf8 -m 2
  echo "Scan the QR code on the phone app's pairing screen (iPhone: or with the Camera app), then press Enter (the screen is cleared)."
  read -r _
  clear
  exit 0
fi
if [ "${1:-}" = "--device" ]; then
  # A phone on the USB cable: open the pairing link in the installed app directly.
  xcrun devicectl device process launch --device "$2" --terminate-existing --payload-url "$URL" "${TASKDESK_BUNDLE_ID:-dev.taskdesk.mobile}" >/dev/null
  echo "Sent the pairing to the device ($IP:$PORT). Confirm it in the app."
  exit 0
fi
DIR="$(mktemp -d -t taskdesk-pair)"
trap 'rm -rf "$DIR"' EXIT
cat > "$DIR/qr.swift" <<'SWIFT'
import CoreImage; import AppKit
let url = readLine() ?? ""
let f = CIFilter(name: "CIQRCodeGenerator")!
f.setValue(url.data(using: .utf8), forKey: "inputMessage")
f.setValue("M", forKey: "inputCorrectionLevel")
let img = f.outputImage!.transformed(by: CGAffineTransform(scaleX: 12, y: 12))
let rep = NSBitmapImageRep(cgImage: CIContext().createCGImage(img, from: img.extent)!)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
SWIFT
printf '%s\n' "$URL" | swift "$DIR/qr.swift" "$DIR/pair.png"
open "$DIR/pair.png"
echo "Scan the QR code on the phone app's pairing screen (iPhone: or with the Camera app), then press Enter (the QR code is deleted)."
read -r _
