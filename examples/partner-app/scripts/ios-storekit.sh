#!/usr/bin/env bash
# Prepares a run of the example with Xcode's local StoreKit testing (the real system purchase sheet, no store account,
# no fake store) against the fake Snap4ID page: generates the iOS project with ios-storekit/PartnerApp.storekit in the
# scheme, opens it in Xcode and starts Metro in the foreground (Ctrl+C stops it). You then Run from Xcode.
#
# Usage: scripts/ios-storekit.sh
# Needs: the fake page running (`npm run fake-page` at the repository root, :8090), Xcode.
# Env:   METRO_PORT (8081), SNAP4ID_ORIGIN (http://127.0.0.1:8090; a phone needs the computer's LAN address and the page
#        started with FAKE_SNAP4ID_HOST=0.0.0.0), STOREKIT_CONFIG_FILE (your own .storekit file, relative to this
#        directory), NO_OPEN=1 (do not open Xcode), NO_METRO=1 (prepare only: no Metro; start it later as printed).
# It regenerates ios/ (the UI test's build uses the same folder; the installed app is not affected).
#
# Why Xcode: a StoreKit configuration is a scheme setting that only a launch from Xcode (Product → Run) applies;
# `expo run:ios` launches without it. The fake page accepts the resulting `xcode` receipts for `dev.snap4id.test.photo`.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
METRO_PORT="${METRO_PORT:-8081}"
ORIGIN="${SNAP4ID_ORIGIN:-http://127.0.0.1:8090}"
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

curl -fsS -o /dev/null "$ORIGIN/api/v1/embed/partners/test-verifier" 2>/dev/null \
  || die "the fake page is not answering at $ORIGIN (run \`npm run fake-page\` at the repository root)"
lsof -nP -iTCP:"$METRO_PORT" -sTCP:LISTEN >/dev/null 2>&1 && die "port $METRO_PORT is busy (stop that Metro or set METRO_PORT)"

echo "== Generating ios/ (development variant, StoreKit configuration in the scheme)"
(cd "$APP_DIR" && APP_VARIANT=development npx expo prebuild --platform ios)
WORKSPACE="$(ls -d "$APP_DIR"/ios/*.xcworkspace | head -1)"
[[ -n "$WORKSPACE" ]] || die "prebuild produced no workspace"
[[ "${NO_OPEN:-0}" == 1 ]] || open "$WORKSPACE"

cat <<MSG

== Next, in Xcode ($(basename "$WORKSPACE"))
1. Pick a simulator (or your iPhone) as the run destination, then Product → Run (⌘R).
2. In the app's development launcher, open http://127.0.0.1:$METRO_PORT (a phone: your computer's LAN address).
3. Get your photo → Create job → Process → Request purchase: the system purchase sheet opens; buy. The confirmation
   reads "[Environment: Xcode]"; Complete → Back to app: the photo is in My photos.
Debug → StoreKit → Manage Transactions lists the transactions (finished only after the unlock).

== Metro on :$METRO_PORT (no fake store; the page names its product, dev.snap4id.test.photo). Ctrl+C stops it.
MSG
cd "$APP_DIR"
if [[ "${NO_METRO:-0}" == 1 ]]; then
  echo "NO_METRO=1: start Metro yourself in $APP_DIR with:"
  echo "  APP_VARIANT=development EXPO_PUBLIC_SNAP4ID_ORIGIN=$ORIGIN EXPO_PUBLIC_SNAP4ID_PARTNER_ID=test-verifier \\"
  echo "  npx expo start --dev-client --port $METRO_PORT"
  exit 0
fi
APP_VARIANT=development EXPO_PUBLIC_SNAP4ID_ORIGIN="$ORIGIN" EXPO_PUBLIC_SNAP4ID_PARTNER_ID=test-verifier \
  exec npx expo start --dev-client --port "$METRO_PORT"
