/**
 * `@snap4id-sdk/app-embed`: the client (`createSnap4IdClient`, headless
 * `recover`), the components (`<Snap4IdFlow>`, `<Snap4IdResume>`), the opt-in download helper, the device adapters and
 * the platform-free core. Testing fakes live in `./testing`, the Expo config plugin in `./app.plugin.js`.
 */
export * from './core';
export * from './adapters';
export * from './flow';
export { clientDeps, createSnap4IdClient, recover, type ClientPlatform } from './client';
