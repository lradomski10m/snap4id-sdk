---
title: Component details
description: The client fields that matter, the origin policy, Android specifics, files, users and headless recovery.
documents: [app-embed]
sidebar:
  label: Component details
---

## The client

`createSnap4IdClient(config)` once per app process; it throws `ConfigurationError` (`configuration_invalid`) for a bad
config. The fields that shape your integration (all fields: [component API](/reference/component-api/)):

| Field | Meaning |
| --- | --- |
| `partnerId` | from onboarding |
| `purchases` | `'built-in'`, or [your own store code](/integrate/react-native/own-store/) |
| `onVerifyPurchase` | present ⇒ your own backend checks purchases ([your own backend](/set-up-payments/your-backend/)); absent ⇒ the page has them checked (Snap4ID, or [our verifier server](/set-up-payments/our-verifier-server/)) |
| `onCompleted(completion)` | at least once per paid job until it resolves |
| `onError(error)` | typed errors: [error codes](/reference/errors/#component-onerror) |
| `namespace` | one per signed-in user, so each keeps their own jobs and purchases |
| `theme`, `copy` | optional [theme](/customize/theme/) and [text](/customize/texts/) overrides |
| `origin` | default `https://snap4.id`; leave it unset in release builds |

Call `client.start()` at every app start: it attaches the store listeners and runs recovery. For a background task
before any UI, `await recover(config)` does the same headless.

## The product and its price

The product is the in-app purchase item you create in your store (App Store Connect, Google Play Console). You give
its id to Snap4ID at onboarding, one per store; your app configures nothing. The page names the product and asks the
component for its store price, which it shows on its order button:

1. The page's `hello` carries your ids from your partner configuration: `{ "ios": "pl.example.app.idphoto", "android":
   "pl.example.app.idphoto" }`.
2. The component answers the `hello` at once, then looks up the price of the id for its store (the built-in store
   through `expo-iap`; [your own store code](/integrate/react-native/own-store/) through `getPrice`) and sends it to
   the page ([`price.result`](/reference/bridge-protocol/messages/#priceresult)):

   ```json
   { "products": { "pl.example.app.idphoto": { "amount_minor": 1999, "currency": "PLN", "display_price": "19,99 zł" } } }
   ```

No price (an id missing for this store, a product the store does not know, a store error) ⇒ the page shows the order
button without a price, and `onError` gets the non-fatal `price_unavailable` naming the id.

## The flow screen

- `onStateChange` reports the step (`capture`, `processing`, `payment`, `done`) and a title for your header.
- Android back goes to the page while it can go back, then `onClose({ reason: 'back' })`.
- `<Snap4IdResume client>` (once, near the root) reopens queued jobs in hidden WebViews one at a time.
- Done screen and Save / Share: [done screen](/customize/done-screen/).

## Origin policy

The flow opens only `https://snap4.id` in release builds (plus exact HTTPS origins in `trustedOrigins`, only for a
pre-production Snap4ID you were given). Development builds also allow `http://127.0.0.1:<port>`,
`http://10.0.2.2:<port>` (Android emulator) and private LAN addresses, so a phone can reach your dev machine.
A **test** release build (e.g. for StoreKit or Play testing against the [fake page](/test/fake-store/#the-fake-snap4id-page))
can load `http://127.0.0.1:<port>` and `http://10.0.2.2:<port>` with `allowLocalOrigins: true`, never public `http` or
LAN hosts; never set it in a build you ship. Anything else fails with `origin_rejected`. Messages and navigation are accepted from the allowed origin only. In a mobile app, do not
wrap the page in iframes of your own: the origin check sees the main frame only.

## Android

The bridge must exist before the page's first script. The package ships a small native module (autolinked; rebuild
after installing) that registers it with AndroidX WebKit `addDocumentStartJavaScript`. On a WebView without
`DOCUMENT_START_SCRIPT` the page still connects: it waits up to 1.5 s for a late bridge. The component also handles
camera capture, the Android file chooser and a lost WebView process (it reloads the job).

## Files

`onCompleted` receives `{ jobId, orderCode, artifacts }` ([every field](/how-it-works/receiving-files/#what-your-code-gets)).
The component never downloads by itself. Call its helper from `onCompleted`: it copies every file into
`snap4id/<namespace>/jobs/<jobId>/` in the app's documents directory, records them, skips files already stored, and
**rejects until every file is stored**, so the component calls `onCompleted` again (an expired link also makes it
reopen the job for fresh data).

```ts
// src/snap4id.ts
export const snap4id = createSnap4IdClient({
  partnerId: 'your-partner-id',
  purchases: 'built-in',
  onCompleted: (completion) => snap4id.downloadArtifacts(completion), // idempotent by jobId
});
```

The stored files are in `client.downloads`: `list()` and `forJob(jobId)` return a promise of the stored files;
`subscribe(listener)` calls `listener(files)` with the full, updated list after every change and returns an
unsubscribe function. Each file is `{ jobId, code, title, mimeType, filename, localUri, bytes }`.

```tsx
// A list that follows new deliveries.
const [files, setFiles] = useState<DownloadedFile[]>([]);
useEffect(() => {
  void snap4id.downloads.list().then(setFiles);
  return snap4id.downloads.subscribe(setFiles);
}, []);
```

```tsx
// Show a job's main photo, and save or share any file.
const files = await snap4id.downloads.forJob(jobId);
const photo = files.find((f) => f.mimeType === 'image/jpeg');

<Image source={{ uri: photo.localUri }} style={{ width: 120, height: 150 }} />;
await snap4id.files.save(jobId, photo.code);  // to the photo library
await snap4id.files.share(jobId, photo.code); // the system share sheet
```

`client.files` uses the stored copy, or a temporary copy of the job's last link when none was stored. Failures
throw; inside the flow the component reports them as `save_failed` / `share_failed`. A complete "My photos" screen
is in the SDK repository: [`examples/partner-app/src/photos.ts`](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-app/src/photos.ts).

## Logs

`onBridgeMessage` receives the redacted bridge traffic (no receipts, store secrets or signed link query strings). The
component writes no bridge traffic to storage; keep `persistBridgeLog` for development.

:::tip[Next step]
Set up the purchase check: [Snap4ID checks purchases](/set-up-payments/snap4id-checks/), [our verifier server](/set-up-payments/our-verifier-server/)
or [your own backend](/set-up-payments/your-backend/).
:::
