import {
  createAppInfo,
  createSnap4IdClient,
  type ClientPlatform,
  type ComponentCompletion,
  type ComponentError,
  type Snap4IdClient,
  type Snap4IdConfig,
} from '@snap4id-sdk/app-embed';
import { createAppPurchases, type AppStore } from './app-purchases';
import { verifyWithBackend } from './backend-client';
import type { TestStore } from './dev-test-store';
import { errors } from './errors';
import { savePhotos } from './photos';
import type { Settings } from './settings';
import { partnerTheme } from './theme';

/**
 * The one Snap4ID client of the app, built from the build-time settings (see README "Settings"). Four setups:
 *
 *   purchases   built-in  the component runs the device store (recommended)
 *               app       your own store code (`src/app-purchases.ts`)
 *   trust       verifier  Snap4ID's hosted verifier unlocks the job (recommended)
 *               backend   your backend unlocks it (`src/backend-client.ts`)
 *
 * No product ids here: the product is the in-app purchase item you created in your store, and Snap4ID has its id (one
 * per store) from your onboarding. The page names it and asks the component for its store price.
 *
 * Where your app has them, add here: `namespace` (one per signed-in user, so each keeps their own photos) and the
 * `consent` prop on `<Snap4IdFlow>` (analytics stay off until you pass what the user allowed).
 */
export interface ClientHooks {
  /** `onCompleted`; the client is passed in because it does not exist yet when the config is built. */
  onCompleted(completion: ComponentCompletion): Promise<void>;
  onError(error: ComponentError): void;
}

export interface Built {
  config: Snap4IdConfig;
  platform: ClientPlatform | undefined;
  /** App-buys store, when `purchases=app`: its later purchases go to `client.purchaseUpdated`. */
  appStore: AppStore | undefined;
}

export function buildConfig(settings: Settings, hooks: ClientHooks, testStore?: TestStore): Built {
  const appStore = settings.purchases === 'app' ? (testStore ? testStore.appStore() : createAppPurchases()) : undefined;
  const config: Snap4IdConfig = {
    partnerId: settings.partnerId,
    origin: settings.origin,
    ...(settings.allowLocalOrigins ? { allowLocalOrigins: true } : {}),
    ...(settings.trustedOrigins.length > 0 ? { trustedOrigins: settings.trustedOrigins } : {}),
    purchases: appStore ? appStore.purchases : 'built-in',
    theme: partnerTheme,
    ...(settings.trust === 'backend' && settings.backendUrl
      ? { onVerifyPurchase: verifyWithBackend(settings.backendUrl) }
      : {}),
    onCompleted: hooks.onCompleted,
    onError: hooks.onError,
  };
  let platform: ClientPlatform | undefined;
  if (testStore) {
    platform = appStore ? { app: { ...createAppInfo(), testStore: true } } : { builtInStore: testStore.builtInStore };
  }
  return { config, platform, appStore };
}

export function createClient(settings: Settings): Snap4IdClient {
  // Development only: delete this line and `src/dev-test-store.ts` for a production app.
  const testStore = settings.testStore
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require('./dev-test-store') as typeof import('./dev-test-store')).createTestStore()
    : undefined;
  // The hooks run after the client exists (they are events), so they may refer to it.
  const hooks: ClientHooks = {
    onCompleted: async (c) => {
      await savePhotos(client, c);
      errors.jobDelivered(c.jobId); // a delivered job: earlier error banners no longer apply
    },
    onError: (e) => errors.report(e),
  };
  const { config, platform, appStore } = buildConfig(settings, hooks, testStore);
  const client = createSnap4IdClient(config, platform);
  appStore?.subscribe((purchase) => client.purchaseUpdated(purchase));
  return client;
}

let shared: Snap4IdClient | undefined;

/** Created on first use, once per app process. */
export function getClient(settings: Settings): Snap4IdClient {
  shared ??= createClient(settings);
  return shared;
}

const started = new WeakSet<Snap4IdClient>();

/** Starts recovery once per client (an effect can run twice in development). Returns a cleanup for the effect. */
export function startOnce(client: Snap4IdClient): () => void {
  if (!started.has(client)) void client.start();
  started.add(client);
  return () => undefined;
}
