---
name: run-example-ios
description: Build and run the partner-app example on an iOS simulator (or Android emulator) against the fake Snap4ID page with the development fake store, by hand or as the Maestro UI test. Use to see the example work end to end.
---

# Run the partner app against the fake page

Needs: macOS with Xcode and a simulator (Android: an emulator and `adb`), `npm ci` at the root, the fake page running
(skill `run-fake-page`). If `xcode-select -p` prints `/Library/Developer/CommandLineTools`, set
`DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`.

## Automated (Maestro)

Needs Maestro (`curl -fsSL https://get.maestro.mobile.dev | bash`). From the repository root:

```sh
npm run --workspace examples/partner-app e2e:fake-page:ios       # or e2e:fake-page:android
```

It builds and installs the Debug app (several minutes the first time), starts Metro with the fake-page settings and
runs `examples/partner-app/maestro/fake-page-purchase.yaml`: Get your photo → Create job → Process → Request purchase →
Buy (fake store) → Complete → Back to app → the order and its files in My photos. Prints `PASS ios
fake-page-purchase`. Env: `METRO_PORT` (default 8081; set another when it is taken), `IOS_SIMULATOR` (name or UDID; required when several simulators are booted),
`ANDROID_SERIAL`, `SKIP_BUILD=1`. On failure: screenshots and logs in `examples/partner-app/out/`.

## By hand

```sh
cd examples/partner-app
APP_VARIANT=development EXPO_PUBLIC_SNAP4ID_ORIGIN=http://127.0.0.1:8090 \
EXPO_PUBLIC_SNAP4ID_PARTNER_ID=test-verifier \
EXPO_PUBLIC_SNAP4ID_TEST_STORE=1 npx expo run:ios
```

Then tap the same steps; choose **Buy** in the "Test purchase" alert. Android emulator: origin
`http://10.0.2.2:8090` and `npx expo run:android`. Details: `examples/partner-app/README.md`.
