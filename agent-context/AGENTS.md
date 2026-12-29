# Snap4ID embed: instructions for coding agents

This project embeds Snap4ID (ID / passport photos) in a mobile app or a website with the public Snap4ID SDK. Full docs
in one file: `llms-full.txt` at the root of the docs site (every link in it is an absolute URL you can fetch); in a
checkout of the SDK repository it is `docs/dist/llms-full.txt` after `npm run docs:build`, and the pages are the
Markdown files under `docs/src/content/docs/` (a site path `/test/fake-store/` is
`docs/src/content/docs/test/fake-store.md`). Production origin: `https://snap4.id` (the only one; never invent others).

One product, two forms: the Snap4ID page (`https://snap4.id/embed/{partnerId}`) runs inside the partner's **mobile app**
(a WebView) or **website** (an iframe, shown by one script). First find out which one this project is:

| The project | Read below | Skill |
| --- | --- | --- |
| a mobile app (React Native / Expo, iOS, Android, Flutter) | "Both", "Mobile apps" | `snap4id-integrate-embed` |
| a website, portal or web app | "Both", "Websites" | `snap4id-integrate-web` |
| a backend for either | "Both", then the part of its front end | `snap4id-verify-receipts-backend` or `snap4id-integrate-web` |

Never mix them: an app has no script tag or iframe; a website has no store purchase, receipt or bridge code.

## Both (rules, do not break)

- Only a server unlocks a photo, never the app or the browser.
- Partner private keys stay on the server, from the secret manager; never in an app bundle, a web page or the
  repository.
- `onCompleted` and webhook handling are idempotent, keyed by `jobId` / `event_id`. Copy files: links expire with the
  job (30 days).
- Webhooks: verify the raw body (no JSON body parser on that route); answer `401` on failure, `503` on
  `keys_unavailable`, never `410` unless deliberately stopping the event.
- Pass the `statistics` consent only from the user's real choice; omit it when unknown.
- Server package (Node only): `@snap4id-sdk/partner-api`: `createPartnerClient({ baseUrl: 'https://snap4.id',
  partnerId, keyId, privateKey })`, `unlock(jobId, …)`, `getJob(jobId)`, `verifyWebhook({ headers, rawBody })`.
- To test without an account: the SDK repository's fake Snap4ID page (`tools/fake-snap4id-page`, `npm run fake-page`,
  `http://127.0.0.1:8090`): `/try-it/`.

## Docs map (paths on the docs site)

Every page below also exists in Polish under `/pl/` (for example `/pl/how-it-works/flow/`), for Polish-speaking
partners; the Partner API reference is English only. Code, identifiers and message names are the same in both.

- Both, start: `/overview/app-or-website/` (what differs), `/try-it/` (the example app or the demo website against the
  fake page, no account), `/go-live/onboarding/` (getting a partner id), `/overview/glossary/`.
- Both, how it works: `/how-it-works/flow/`, `/how-it-works/payments-and-trust/` (who takes the payment, who unlocks),
  `/how-it-works/receiving-files/`, `/how-it-works/delivery-and-recovery/` (closing and coming back),
  `/how-it-works/privacy-and-consent/`.
- Mobile app: `/choose-your-setup/` (how the app shows the page × who checks the purchase). React Native:
  `/integrate/react-native/` (get started), `/integrate/react-native/own-store/`, `/integrate/react-native/details/`
  (files, options). Native hosts: `/integrate/native-app/` (the host contract), `/integrate/native-app/ios/`,
  `/integrate/native-app/android/`.
- Mobile app, store purchases: `/set-up-payments/store-purchases/` (every message, receipts, finishing, duplicates),
  `/set-up-payments/snap4id-checks/` (Snap4ID checks; what the partner sends Snap4ID),
  `/set-up-payments/our-verifier-server/` (the partner runs our verifier server), `/set-up-payments/your-backend/` (the
  partner's own backend).
- Mobile app, testing and launch: `/test/fake-store/`, `/test/app-store/`, `/test/google-play/`,
  `/test/your-backend/`, `/go-live/checklist/`.
- Website: `/integrate/web/` (get started), `/integrate/web/ways-to-show/` (our window, inline, your own dialog),
  `/integrate/web/payments/` (you unlock, or the user pays Snap4ID), `/integrate/web/your-backend/` (the unlock
  endpoint), `/integrate/web/security/` (allowed sites, headers), `/integrate/web/launch/` (tests and checklist),
  `/integrate/web/reference/` (attributes, options, events, errors).
- Both, look and texts: `/customize/theme/`, `/customize/texts/`, `/customize/done-screen/`.
- Both, backend: `/backend/` (keys, the Partner API client, copying files), `/set-up-payments/webhooks/`.
- Reference: `/reference/component-api/`, `/reference/bridge-protocol/`, `/reference/bridge-protocol/messages/`,
  `/reference/partner-api/`, `/reference/purchase-verifier/`, `/reference/errors/`. Help: `/help/troubleshooting/`,
  `/help/faq/`. Installing these instructions and skills in Claude Code, Codex, Antigravity or Cursor:
  `/reference/agent-context/`.

## Mobile apps

The model: the app shows the page in a WebView, answers its bridge messages and sells the photo through the App Store or
Google Play. React Native apps use `@snap4id-sdk/app-embed`, which does all of it; other native apps (iOS, Android,
Flutter) implement the bridge protocol themselves.

### Packages

- `@snap4id-sdk/app-embed`: React Native / Expo component. `createSnap4IdClient(config)` once per process,
  `client.start()` at every launch, `<Snap4IdResume client>` once near the root, `<Snap4IdFlow client … />` full screen.
  Expo plugins: `['@snap4id-sdk/app-embed', 'expo-iap']`. Needs a development build (`expo-dev-client`; not Expo Go).
  Install: `npx expo install expo-dev-client react-native-webview expo-iap expo-file-system expo-media-library
  expo-sharing expo-constants`, then `npm install @snap4id-sdk/app-embed`. The docs' snippets assume Expo Router (the
  default template); with another navigator, put the root-layout code in the root component.
- `@snap4id-sdk/app-embed/dev` (development builds only): `createDevFakeStore()`, a fake store with a "Test purchase"
  alert, passed as `createSnap4IdClient(config, { builtInStore: createDevFakeStore() })`.
- The fake Snap4ID page's app partners are `test-verifier` and `test-backend`, product `dev.snap4id.test.photo`
  (`/test/fake-store/`).
- `@snap4id-sdk/purchase-verifier` (Node backend only): `verifyReceipt`, `choosePrice`, `verifyAndUnlock`.
- `@snap4id-sdk/embed-protocol`: the bridge contract (types, JSON Schemas, `hostShimSource`, `deliverScript`); used
  directly by non-React-Native hosts.

### Setup choices (ask the user if unknown; they must match the partner configuration Snap4ID holds)

- Who buys: `purchases: 'built-in'` (recommended) or `{ onPurchaseRequest, onConfirmPurchase, getUnfinishedPurchases,
  getPendingPurchases }`.
- Who checks the purchase (always a server, never the app):
  1. Snap4ID checks: no `onVerifyPurchase`; the partner sent Snap4ID its iOS bundle id, Android package, product ids,
     Play licensing public key and accepted environments, and Snap4ID holds the verifier signing key.
  2. The partner checks, either (a) on our ready-made verifier server (configuration only; app set up as in 1; the
     page sends receipts to the partner's verifier URL), or (b) in its own backend (`onVerifyPurchase`; the backend
     verifies, optionally with `@snap4id-sdk/purchase-verifier`, and calls the Partner API `unlock`).
  On the bridge, 1 and 2a are trust mode `verifier`, 2b is `backend`; a mismatch fails with `trust_mode_mismatch`.

### Rules (do not break)

1. Bind every store purchase to the page's `paymentRef` (`storeBinding.appAccountToken` on iOS,
   `storeBinding.obfuscatedProfileId` on Android).
2. Finish / consume a purchase only in `onConfirmPurchase`. Never auto-finish (RevenueCat: observer mode).
3. Refund every `duplicate_purchase` (`onError`) and every `already_paid` unlock answer.
4. `@snap4id-sdk/app-embed/dev` and `/testing` only in tests and one deletable dev-only file, loaded under `__DEV__`.
   `EXPO_PUBLIC_*` variables are the app's own build settings: the component reads none.
5. Leave `origin` unset in release builds; `allowLocalOrigins` only in test builds that are never shipped.
6. Local App Store tests: a StoreKit configuration file applies only when Xcode launches the app (Product → Run, not
   `expo run:ios`); its `xcode` receipts are refused by production (fake page or test deployments only).

### Verify your work

- The app builds (`npx expo run:ios` / `run:android`) and a flow against a fake store reaches the done screen.
- Killing the app right after a test purchase still delivers the photo on the next start.
- Backend: unit tests for the webhook receiver with signed fixtures; an `already_paid` path that records a refund.

## Websites

The model: one script (`<script src="https://snap4.id/web-embed/v1.js" async>` plus
`<div data-snap4id="{partnerId}" data-unlock-url="…">`) shows the Snap4ID page in an iframe: in its own window,
inline, or inline inside your own dialog. Snap4ID sets who pays for the partner: `partner` (the partner's server
unlocks with a signed call) or `snap4id` (the user pays inside the page; no unlock endpoint). Only the sites Snap4ID
has listed can show the page.

Packages: `@snap4id-sdk/web-embed` (the script as npm: `open`, `mount`; React: `<Snap4ID>` from
`@snap4id-sdk/web-embed/react`), and `@snap4id-sdk/partner-api` on the server (example `examples/web-unlock.ts`). The
demo site is `examples/partner-portal` in the SDK repository.

Rules (do not break):

- Never treat `onCompleted` or any browser event as payment. Check on the server with `getJob`.
- One photo credit unlocks one photo. Reserve it for the job in one transaction before calling `unlock`, and keep it
  reserved until there is a clear answer. Copy `examples/web-unlock.ts` instead of writing this.
- The unlock endpoint checks the session, the `X-Snap4ID-Embed` header and `Origin`, and is safe to repeat.
- Unlock only a job saved for this user (saved from `onJobCreated`); else one user's credit pays for another's photo.
- On `transaction_already_used`: wait 1 s, try once more (the example does), then treat the credit as used.
- On `already_paid` the credit is free again; answer `unlocked`. Nothing to refund.
- Your own dialog around `mount`: keep the job id from `onJobCreated` yourself and pass it as `jobId` next time, and
  call `destroy()` when the dialog closes (else the camera stays on).

Verify: unlock success, the same request twice at once, no credit (`403`), another user's job (`404`), another site's
`Origin` refused, a lost answer then a repeat.
