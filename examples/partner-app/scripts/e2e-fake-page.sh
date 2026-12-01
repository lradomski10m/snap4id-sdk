#!/usr/bin/env bash
# Runs the example's Maestro flows against the fake Snap4ID page, with the development fake store, on an iOS simulator
# or an Android emulator: builds and installs the Debug app (development variant), starts Metro with the fake-page
# settings, then runs each flow (default: maestro/fake-page-purchase.yaml).
#
# Usage: scripts/e2e-fake-page.sh ios|android [flow.yaml ...]
# Needs: the fake page running (`npm run fake-page` at the repository root, :8090), Maestro (https://maestro.dev),
#        Xcode with a simulator (ios) or adb with a running emulator (android).
# Env:   METRO_PORT (8081), IOS_SIMULATOR (name or UDID; default: the one booted simulator, else "iPhone 17 Pro";
#        required when several are booted),
#        ANDROID_SERIAL (default: the first device adb lists), SKIP_BUILD=1 (reuse the installed Debug app),
#        FAKE_PAGE_PORT (8090). Logs and Maestro output: out/ in this directory.
#
# The settings are build-time (EXPO_PUBLIC_*, inlined by Metro) and the fake store and the local-origin policy are
# development-build (`__DEV__`) features, so the flows run the Debug build against this script's Metro. On Android,
# `adb reverse` maps the page and Metro ports, so the app reaches both at 127.0.0.1.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$APP_DIR/out"
APP_ID="dev.snap4id.examples.partnerapp"
PLATFORM="${1:-}"
shift || true
FLOWS=("$@")
((${#FLOWS[@]})) || FLOWS=("$APP_DIR/maestro/fake-page-purchase.yaml")
METRO_PORT="${METRO_PORT:-8081}"
PAGE_PORT="${FAKE_PAGE_PORT:-8090}"

log() { printf '\n== %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

[[ "$PLATFORM" == ios || "$PLATFORM" == android ]] || die "usage: scripts/e2e-fake-page.sh ios|android [flow.yaml ...]"
export MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true PATH="$HOME/.maestro/bin:$PATH"
command -v maestro >/dev/null 2>&1 || die "maestro not found (install: https://maestro.dev)"
curl -fsS -o /dev/null "http://127.0.0.1:$PAGE_PORT/api/v1/embed/partners/test-verifier" 2>/dev/null \
  || die "the fake page is not answering on :$PAGE_PORT (run \`npm run fake-page\` at the repository root)"
lsof -nP -iTCP:"$METRO_PORT" -sTCP:LISTEN >/dev/null 2>&1 && die "port $METRO_PORT is busy (stop that Metro or set METRO_PORT)"
mkdir -p "$OUT_DIR"

if [[ "$PLATFORM" == ios ]]; then
  if [[ -z "${DEVELOPER_DIR:-}" && "$(xcode-select -p)" == */CommandLineTools ]]; then
    export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
  fi
  DEVICE="$(xcrun simctl list devices available -j | python3 -c '
import json, sys
wanted = sys.argv[1]
devices = [d for ds in json.load(sys.stdin)["devices"].values() for d in ds]
booted = [d for d in devices if d["state"] == "Booted"]
if not wanted and len(booted) > 1: sys.exit(2)
pick = [d for d in devices if wanted in (d["name"], d["udid"])] if wanted else \
       booted or [d for d in devices if d["name"] == "iPhone 17 Pro"]
print(pick[0]["udid"]) if pick else sys.exit(1)' "${IOS_SIMULATOR:-}")" \
  || die "no simulator chosen: none found, or several booted (set IOS_SIMULATOR to a name or UDID)"
  xcrun simctl boot "$DEVICE" 2>/dev/null || true
  xcrun simctl bootstatus "$DEVICE" -b >/dev/null
else
  command -v adb >/dev/null 2>&1 || die "adb not found (Android SDK platform-tools)"
  DEVICE="${ANDROID_SERIAL:-$(adb devices | awk 'NR>1 && $2=="device" {print $1; exit}')}"
  [[ -n "$DEVICE" ]] || die "no running emulator or device (start one, or set ANDROID_SERIAL)"
  adb -s "$DEVICE" wait-for-device
  for port in "$PAGE_PORT" "$METRO_PORT"; do adb -s "$DEVICE" reverse tcp:"$port" tcp:"$port" >/dev/null; done
fi

if [[ "${SKIP_BUILD:-0}" != 1 ]]; then
  log "Building and installing the Debug app on $DEVICE (the first build takes several minutes; log: $OUT_DIR/build-$PLATFORM.log)"
  (cd "$APP_DIR" && APP_VARIANT=development npx expo "run:$PLATFORM" --device "$DEVICE" --no-bundler) \
    >"$OUT_DIR/build-$PLATFORM.log" 2>&1 </dev/null || die "build failed (see $OUT_DIR/build-$PLATFORM.log)"
  # `expo run` launches the app at the default Metro port (8081, possibly another project's Metro): stop it; the flows
  # start it again against this script's Metro.
  if [[ "$PLATFORM" == ios ]]; then xcrun simctl terminate "$DEVICE" "$APP_ID" 2>/dev/null || true
  else adb -s "$DEVICE" shell am force-stop "$APP_ID" || true; fi
fi

METRO_PID=""
stop_metro() { [[ -n "$METRO_PID" ]] && kill "$METRO_PID" 2>/dev/null; true; }
trap stop_metro EXIT
log "Metro on :$METRO_PORT (fake page http://127.0.0.1:$PAGE_PORT, partner test-verifier, fake store)"
(cd "$APP_DIR" && APP_VARIANT=development EXPO_PUBLIC_SNAP4ID_ORIGIN="http://127.0.0.1:$PAGE_PORT" \
  EXPO_PUBLIC_SNAP4ID_PARTNER_ID=test-verifier \
  EXPO_PUBLIC_SNAP4ID_TEST_STORE=1 exec npx expo start --dev-client --port "$METRO_PORT" --host localhost) \
  >"$OUT_DIR/metro-$PLATFORM.log" 2>&1 &
METRO_PID=$!
until curl -fsS -o /dev/null "http://127.0.0.1:$METRO_PORT/status" 2>/dev/null; do
  kill -0 "$METRO_PID" 2>/dev/null || die "Metro stopped (see $OUT_DIR/metro-$PLATFORM.log)"
  sleep 1
done
log "Building the JS bundle (the first request builds it)"
bundle_url="$(curl -fsS -H "expo-platform: $PLATFORM" "http://127.0.0.1:$METRO_PORT/" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["launchAsset"]["url"])')" || die "no manifest from Metro"
curl -fsS -o /dev/null --max-time 900 "$bundle_url" || die "Metro could not build the bundle"
DEV_URL="exp+partner-app://?__expo_url=http%3A%2F%2F127.0.0.1%3A$METRO_PORT&__expo_disable_fab=1&__expo_disable_auto_launch=1&__expo_disable_onboarding=1"

failures=0
for flow in "${FLOWS[@]}"; do
  name="$(basename "$flow" .yaml)"
  log "Maestro $name ($PLATFORM)"
  if maestro --platform "$PLATFORM" --device "$DEVICE" test --no-ansi --format junit \
      --output "$OUT_DIR/junit-$PLATFORM-$name.xml" --debug-output "$OUT_DIR/debug-$PLATFORM-$name" \
      --flatten-debug-output -e DEV_URL="$DEV_URL" "$flow"; then
    echo "PASS $PLATFORM $name"
  else
    echo "FAIL $PLATFORM $name (screenshots and logs: $OUT_DIR/debug-$PLATFORM-$name)"
    failures=$((failures + 1))
  fi
done
((failures == 0))
