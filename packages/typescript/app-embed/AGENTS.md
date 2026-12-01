# @snap4id-sdk/app-embed

The React Native component (WebView, bridge, store purchases, file delivery, recovery) and its Expo config plugin.
API summary: `README.md`; behaviour and rules: the docs site, `docs/src/content/docs/integrate/react-native/` and
`docs/src/content/docs/reference/component-api.mdx`.

Commands (from this folder):

```sh
npm test               # Jest (jest-expo preset)
npm run typecheck
npm run lint
```

Layout:

- `src/index.ts`: the public entry; `src/client.ts`: `createSnap4IdClient` and `recover`.
- `src/core/`: the platform-free logic (session, purchase lifecycle, recovery); no React, React Native or Expo imports.
- `src/adapters/`: the device side (store over `expo-iap`, storage, files); `src/flow/`: `<Snap4IdFlow>`,
  `<Snap4IdResume>` and the WebView;
  `src/download/`: `downloadArtifacts` and file helpers.
- `src/dev/` (entry `./dev`: `createDevFakeStore`, development builds only), `src/testing/` (entry `./testing`:
  `FakeStore`, in-memory ports, `createTestClient` for unit tests).
- `plugin/` + `app.plugin.js`: the Expo config plugin; `android/`: the native module that registers the bridge shim at
  document start.
- `tests/`: Jest, mirroring `src/`.

Gotchas:

- Published as TypeScript source (no build step); apps compile it with their Metro/Babel setup.
- The native module needs a development build (not Expo Go); rebuild the app after changing `android/` or the plugin.
- Exported from Snap4ID's source repository: do not edit here (root `CONTRIBUTING.md`).
