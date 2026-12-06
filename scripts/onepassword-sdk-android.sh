#!/bin/sh
# The 1Password SDK for the Android app (android/.../vault/OnePassword.kt runs it in a WebView): the same pinned and
# checked files as the iPhone's, into the app's generated assets (android/app/build/onepassword, not in git).
# Run before a Gradle build that should approve website logins (the Android workflow runs it).
set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
exec "$ROOT/scripts/onepassword-sdk-ios.sh" "$ROOT/android/app/build/onepassword/OnePasswordSDK"
