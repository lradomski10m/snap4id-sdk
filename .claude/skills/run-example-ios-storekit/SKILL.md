---
name: run-example-ios-storekit
description: Run the partner-app example with Xcode's local StoreKit testing (the real iOS purchase sheet, [Environment: Xcode], no store account) against the fake Snap4ID page. Use to test App Store purchases locally.
---

# Real purchase sheet with StoreKit testing

What it is: a StoreKit configuration file (`.storekit`) declares products locally; when Xcode launches the app with
that file in its scheme, purchases show the real system sheet, need no account, and their receipts carry environment
`xcode`. The fake page accepts such receipts for `dev.snap4id.test.photo` (Snap4ID production refuses them).

Needs: Xcode, `npm ci` at the root, the fake page running (skill `run-fake-page`). From the repository root:

```sh
npm run --workspace examples/partner-app storekit:ios     # METRO_PORT=<port> when 8081 is taken
```

It runs `expo prebuild` (development variant; `examples/partner-app/plugins/with-storekit-config.js` puts
`examples/partner-app/ios-storekit/PartnerApp.storekit` into the scheme), opens `examples/partner-app/ios/Partnerappdev.xcworkspace` in
Xcode (`NO_OPEN=1` to skip) and keeps Metro running without the fake store (`NO_METRO=1`: prepare only, no Metro). It
regenerates `ios/`, which the UI test's build shares. Then, a person in Xcode: choose a simulator,
Product → Run; in the app's development launcher open `http://127.0.0.1:<METRO_PORT>`; Get your photo → Create job →
Process → Request purchase → buy in the system sheet: the confirmation reads `[Environment: Xcode]`; Complete → Back to
app. Debug → StoreKit → Manage Transactions shows the transaction, finished only after the unlock.

`expo run:ios` does not apply the StoreKit file (only Xcode's Run does). Your own products: a `.storekit` file of your
own via `STOREKIT_CONFIG_FILE=<path relative to examples/partner-app>` at prebuild. Background:
`docs/src/content/docs/test/app-store.md`; example details: `examples/partner-app/README.md`.
