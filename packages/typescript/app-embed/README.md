# @snap4id-sdk/app-embed

React Native component that embeds Snap4ID in a WebView (bridge, store purchases, file delivery, recovery) and its Expo
config plugin. The guide and every rule are on the docs site:
[React Native integration](../../../docs/src/content/docs/integrate/react-native/index.md),
[component details](../../../docs/src/content/docs/integrate/react-native/details.md),
[your own store code](../../../docs/src/content/docs/integrate/react-native/own-store.md) and the
[component API reference](../../../docs/src/content/docs/reference/component-api.mdx).

Expo app config: `plugins: ['@snap4id-sdk/app-embed', 'expo-iap']` (camera and photo-library usage texts, the
Android camera permission; options `cameraPermission`, `photosPermission`, `savePhotosPermission`). It needs a
development build (`expo-dev-client`), not Expo Go: the package ships an Android native module.

## Quick start (component buys, verifier trust)

```tsx
import { createSnap4IdClient, Snap4IdFlow, Snap4IdResume } from '@snap4id-sdk/app-embed';

// Once per app process (per app user: `namespace`).
export const snap4id = createSnap4IdClient({
  partnerId: 'your-partner-id',
  purchases: 'built-in', // the device store through expo-iap; no product ids here (the page names the product)
  onCompleted: async (completion) => {
    // Called until it resolves; must be idempotent (key by completion.jobId). Links expire with the job (30 days):
    // keep the files, e.g. with downloadArtifacts (or copy completion.artifacts into your own storage).
    await snap4id.downloadArtifacts(completion);
  },
  onError: (error) => console.warn(error.code, error.message),
});
// At every app start, e.g. in an effect of the root layout: store listeners, unfinished purchases, jobs to resume.
void snap4id.start();

// A screen (statisticsConsent: your app's own analytics choice, boolean | undefined; undefined: analytics off):
<Snap4IdFlow
  client={snap4id}
  consent={{ statistics: statisticsConsent }}
  onClose={({ reason }) => navigation.goBack()}   // 'page' | 'fatal' | 'back'
  onStateChange={({ title }) => setHeaderTitle(title)}
/>;
// Resume a job: <Snap4IdFlow client={snap4id} jobId={jobId} … />

// Mounted once near the root: reopens jobs recovery queued (paid but not delivered) in hidden WebViews.
<Snap4IdResume client={snap4id} />;
```

## API summary

| Export | Entry | Purpose |
| --- | --- | --- |
| `createSnap4IdClient(config, deps?)` | `.` | the one client per app process: `start()`, `downloadArtifacts`, `files`, `downloads`, `purchaseUpdated` |
| `<Snap4IdFlow client … />` | `.` | the full-screen flow for a new photo or a job (`jobId`); `consent`, `theme`, `copy`, `onClose`, `onStateChange` |
| `<Snap4IdResume client />` | `.` | mounted once near the root: reopens paid, undelivered jobs in hidden WebViews |
| `recover(config)` | `.` | headless recovery (a background task before any UI) |
| `Snap4IdConfig` | `.` | `partnerId`, `purchases` (`'built-in'` or your store callbacks, `getPrice` for the page's price), `onCompleted`, `onError`, `onVerifyPurchase` (backend trust), `namespace`, `theme`, `copy`, `trustedOrigins`, `allowLocalOrigins` |
| `createDevFakeStore()` | `./dev` | development builds only: a fake store with a "Test purchase" alert, for simulators |
| `FakeStore`, in-memory ports, `createTestClient` | `./testing` | unit tests of your integration |

The product is the in-app purchase item you create in your store; you give its id to Snap4ID at onboarding, one per
store. Your app configures no product: the page names it and asks the component for its store price (the built-in
store looks it up; with your own store code, `getPrice`).

The rules that matter most: `onCompleted` and `onConfirmPurchase` run at least once and must be idempotent; finish a
store purchase only in `onConfirmPurchase` (after the unlock; RevenueCat in observer mode); refund every
`duplicate_purchase` reported to `onError`.

## Develop

From this folder: `npm test` (Jest), `npm run typecheck`, `npm run lint`.
