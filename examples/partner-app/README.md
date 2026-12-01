# Partner app (example)

A small Expo app that puts Snap4ID inside your app: the user taps **Get your photo**, takes or picks a photo in the
embedded Snap4ID page, pays through the device store, and the finished photo lands in **My photos** in your storage. It
is meant to be copied: every file is short and commented where your own code goes. Licence: Apache-2.0.

It uses only the published entry points of `@snap4id-sdk/app-embed` (the component and its Expo config plugin);
nothing here reaches into package internals. Concepts (the flow, payments, delivery and recovery) are on the docs site:
[React Native integration](../../docs/src/content/docs/integrate/react-native/index.md).

## Code layout

| Path | What it shows |
| --- | --- |
| `src/app/_layout.tsx` | starts the client once (recovery on every start) and mounts `<Snap4IdResume>` |
| `src/app/index.tsx` | "Get your photo" and the **My photos** list |
| `src/app/flow.tsx` | `<Snap4IdFlow>`: a new photo, or a job resumed by id |
| `src/app/photo/[jobId].tsx` | one order: every delivered file shown from your storage, with Save and Share per file |
| `src/snap4id.ts` | the one client, built from the settings (the setups below) |
| `src/photos.ts` | `onCompleted`: copy the files into your storage; list them |
| `src/photo-tile.tsx` | one delivered file: the image, or a PDF tile for the print sheet; Save (images) and Share with feedback |
| `src/app-purchases.ts` | the "app buys" variant: your own store code over `expo-iap` |
| `src/backend-client.ts` | the "backend trust" variant: your backend unlocks the job |
| `src/dev-test-store.ts` | development only: a fake store for simulators (see "Before production") |
| `src/settings.ts` | the build-time settings |
| `app.config.ts`, `plugins/` | Expo config: the component's plugin, StoreKit testing (development builds), Play upload signing (`APP_VARIANT=play`) |
| `ios-storekit/PartnerApp.storekit` | Xcode StoreKit configuration: one consumable, `dev.snap4id.test.photo` (the fake page's product) |
| `maestro/`, `scripts/e2e-fake-page.sh` | a Maestro UI test against the fake page, and its runner |
| `scripts/ios-storekit.sh` | prepares a StoreKit-testing run from Xcode |
| `__tests__/` | Jest tests (mocks of `expo-iap` and the component) |

Expo Router reads the screens from `src/app/` (file-based routes; the rest of `src/` is plain modules).

## Run it against the fake page

Prerequisites: Node (see `.nvmrc` at the repository root), Xcode (iOS) or Android Studio with an emulator, and
`npm ci` at the repository root. A development build is needed (the app uses native modules; Expo Go does not work).

The fake Snap4ID page (`tools/fake-snap4id-page/`, [README](../../tools/fake-snap4id-page/README.md)) runs on your
machine and accepts the fake store's purchases, so no Snap4ID or store account is needed:

```sh
npm run fake-page           # at the repository root: the page, on :8090 (leave it running)
cd examples/partner-app
APP_VARIANT=development \
EXPO_PUBLIC_SNAP4ID_ORIGIN=http://127.0.0.1:8090 \
EXPO_PUBLIC_SNAP4ID_PARTNER_ID=test-verifier \
EXPO_PUBLIC_SNAP4ID_TEST_STORE=1 \
npx expo run:ios            # Android emulator: http://10.0.2.2:8090 and `npx expo run:android`
```

The first build takes several minutes. Tap **Get your photo**; on the fake page tap **Create job** → **Process** →
**Request purchase**, choose **Buy** in the "Test purchase" alert, then **Complete** and **Back to app** (scroll down to
it): the order is in **My photos** with three files (the photo, the print sheet as JPG and as PDF). Kill the app right
after **Buy** and start it again: the photo still arrives, with no user action (recovery).

## UI test (Maestro)

`scripts/e2e-fake-page.sh` builds and installs the Debug app, starts Metro with the fake-page settings above and runs
[`maestro/fake-page-purchase.yaml`](maestro/fake-page-purchase.yaml) (get a photo, buy with the fake store; the order
in My photos with its order code, the photo and the print-sheet PDF tile). It needs [Maestro](https://maestro.dev) and the fake page running:

```sh
npm run --workspace examples/partner-app e2e:fake-page:ios       # booted simulator, else "iPhone 17 Pro"
npm run --workspace examples/partner-app e2e:fake-page:android   # first device `adb devices` lists
```

Env: `METRO_PORT` (default 8081), `IOS_SIMULATOR` (name or UDID; required when several simulators are booted),
`ANDROID_SERIAL`, `SKIP_BUILD=1` (reuse the installed
app). Output, screenshots on failure included: `out/`. To add a flow, put a `.yaml` next to the existing one and pass
it: `scripts/e2e-fake-page.sh ios maestro/<your-flow>.yaml`. The fake page's controls are found by their labels, the
app's by `testID` (`get-photo`, `photos-list`, `photo-row-<jobId>`, `tile-image-<code>`, `photo-order-code`).

## Real purchase sheet: StoreKit testing in Xcode (iOS)

Xcode's local StoreKit testing shows the real system purchase sheet with no App Store account, from a StoreKit
configuration file; the fake page accepts its receipts (environment `xcode`) for `dev.snap4id.test.photo`. General
background: [Test App Store purchases](../../docs/src/content/docs/test/app-store.md).

- `ios-storekit/PartnerApp.storekit` holds the product. Development builds wire it into the Xcode scheme
  (`plugins/with-storekit-config.js`, at `expo prebuild`); use your own file with `STOREKIT_CONFIG_FILE=<path>`.
- Xcode applies it only when **Xcode launches the app** (Product → Run); `expo run:ios` does not.

```sh
npm run fake-page                                   # at the repository root
npm run --workspace examples/partner-app storekit:ios
```

The script regenerates `ios/` (development variant; the UI test above uses the same folder), opens
`ios/Partnerappdev.xcworkspace` in Xcode (the development variant's name; `NO_OPEN=1` skips it) and keeps Metro running
without the fake store (`NO_METRO=1`: prepare only). Then: pick a simulator, Product → Run, open
`http://127.0.0.1:<METRO_PORT>` (default 8081) in the app's development launcher, and
buy as above: the system sheet replaces the "Test purchase" alert and its confirmation reads **[Environment: Xcode]**.
Debug → StoreKit → Manage Transactions shows each transaction, finished only once the job is unlocked. Without the
script: `APP_VARIANT=development npx expo prebuild --platform ios`, start Metro with the settings above minus
`EXPO_PUBLIC_SNAP4ID_TEST_STORE`, open `ios/Partnerappdev.xcworkspace` and Run.

## Google Play internal testing (Android)

Play Billing works only in a build installed from Google Play. Setup (product, track, license testers):
[Test Google Play purchases](../../docs/src/content/docs/test/google-play.md). To build the app bundle with your
upload key (`APP_VARIANT=play`: a release build, the real store, no fake store):

```sh
cd examples/partner-app
APP_VARIANT=play APP_BUNDLE_ID=<your package name> PLAY_VERSION_CODE=<higher for each upload> \
EXPO_PUBLIC_SNAP4ID_PARTNER_ID=<your partner id> \
npx expo prebuild --platform android --clean
cd android
ORG_GRADLE_PROJECT_PLAY_UPLOAD_STORE_FILE=<upload keystore .jks> ORG_GRADLE_PROJECT_PLAY_UPLOAD_KEY_ALIAS=<alias> \
ORG_GRADLE_PROJECT_PLAY_UPLOAD_STORE_PASSWORD=<password> ORG_GRADLE_PROJECT_PLAY_UPLOAD_KEY_PASSWORD=<password> \
./gradlew :app:bundleRelease   # → android/app/build/outputs/bundle/release/app-release.aab
```

Read the passwords from your keychain or secret store rather than writing them into a file. Upload the `.aab` to the
internal testing track; testers install it from the opt-in link. Leave `EXPO_PUBLIC_SNAP4ID_ORIGIN` unset (Snap4ID;
a sandbox window lets license-tester receipts through). For testing only, an `http://127.0.0.1:<port>` origin reached
with `adb reverse` also works in this build (cleartext and the component's test-only `allowLocalOrigins` turn on);
never ship such a build.

## Settings

Build-time `EXPO_PUBLIC_*` variables (Metro inlines them into the bundle, so nothing here is secret). An invalid set
shows a configuration error screen listing each problem instead of the app.

| Variable | Default | Meaning |
| --- | --- | --- |
| `EXPO_PUBLIC_SNAP4ID_PARTNER_ID` | required | your partner id |
| `EXPO_PUBLIC_SNAP4ID_ORIGIN` | `https://snap4.id` | the Snap4ID origin; release builds accept only Snap4ID's HTTPS origins (an `http` loopback origin, `127.0.0.1` / `10.0.2.2`, turns on the component's test-only `allowLocalOrigins`, for a release build against a local page), development builds also `http://127.0.0.1:<port>`, `http://10.0.2.2:<port>` and private LAN addresses |
| `EXPO_PUBLIC_SNAP4ID_PURCHASES` | `built-in` | `built-in` (the component runs the store) or `app` (your own store code) |
| `EXPO_PUBLIC_SNAP4ID_TRUST` | `verifier` | `verifier` (a verifier unlocks the job) or `backend` (your backend does); must match how Snap4ID configured your partner |
| `EXPO_PUBLIC_PARTNER_BACKEND_URL` | none | required with `backend` |
| `EXPO_PUBLIC_SNAP4ID_TEST_STORE` | `0` | `1`: the fake store, development builds only |
| `APP_VARIANT` | none | `development`: dev client, plain-HTTP local networking, StoreKit testing; `play`: the Play upload build |
| `APP_BUNDLE_ID` | `dev.snap4id.examples.partnerapp` | iOS bundle id and Android package |

## The setups in this code

The app configures no product. The product is the in-app purchase item you create in your store (App Store Connect,
Google Play Console); you give its id to Snap4ID at onboarding, one per store. The page names it and asks the
component for its store price, which it shows on its Order button (the fake store prices every product at `$4.99`).

Two independent choices; the default is the first of each. The rules behind them are on the docs site.

- **Built-in store, verifier trust** (the default, the least code): `createSnap4IdClient({ partnerId, purchases:
  'built-in', onCompleted, onError })` in `src/snap4id.ts`, one `<Snap4IdFlow>` screen and one
  `<Snap4IdResume>` near the root. `onCompleted` (`src/photos.ts`) runs at least once per paid job until it resolves:
  it copies the files with `client.downloadArtifacts`, which skips files already stored, so it is idempotent
  ([delivery and recovery](../../docs/src/content/docs/how-it-works/delivery-and-recovery.md),
  [receiving files](../../docs/src/content/docs/how-it-works/receiving-files.md)). Errors go to `onError`
  (`src/errors.ts` shows the latest as a banner); refund every `duplicate_purchase`.
- **App buys** (`EXPO_PUBLIC_SNAP4ID_PURCHASES=app`): `src/app-purchases.ts` passes your own store code over `expo-iap`,
  including `getPrice` (the store price of the product the page names)
  ([your own store code](../../docs/src/content/docs/integrate/react-native/own-store.md)).
- **Backend trust** (`EXPO_PUBLIC_SNAP4ID_TRUST=backend`): `src/backend-client.ts` posts `{ jobId, paymentRef, receipt,
  price? }` to your backend's `POST /purchases`, which verifies and unlocks
  ([your backend](../../docs/src/content/docs/set-up-payments/your-backend.md)). To try it locally, start
  `examples/partner-backend` ([README](../partner-backend/README.md); fake page partner `test-backend`, webhook to
  `:8012`), then use `EXPO_PUBLIC_SNAP4ID_PARTNER_ID=test-backend EXPO_PUBLIC_SNAP4ID_PURCHASES=app
  EXPO_PUBLIC_SNAP4ID_TRUST=backend EXPO_PUBLIC_PARTNER_BACKEND_URL=http://127.0.0.1:8012` (Android emulator:
  `http://10.0.2.2:8012`). The backend logs `POST /purchases 200`, copies the files, and the app lists the photo.

Consent, per-user `namespace` and permissions: the comments in `src/snap4id.ts` and `app.config.ts`, and
[component details](../../docs/src/content/docs/integrate/react-native/details.md).

## Before production

- **Delete `src/dev-test-store.ts`** and the block in `src/snap4id.ts` that requires it. The fake store is honoured only
  in development builds (`__DEV__`) and only with `EXPO_PUBLIC_SNAP4ID_TEST_STORE=1`, and Snap4ID production never
  accepts its receipts; a production app has no use for it. It is the only place that imports
  `@snap4id-sdk/app-embed/dev`.
- Set your real partner id, product ids and (for `backend`) your backend URL; leave `EXPO_PUBLIC_SNAP4ID_ORIGIN` unset.
- Replace the neutral screens and copy with your own; set your bundle id (`APP_BUNDLE_ID`) and create the store
  products.
- Add consent, per-user `namespace` and your own error reporting where the comments say so.

## Checks

```sh
npm run --workspace examples/partner-app test        # Jest
npm run --workspace examples/partner-app typecheck
npm run --workspace examples/partner-app lint
npm run --workspace examples/partner-app export      # the release JS bundles (iOS and Android) into dist/
```
