/**
 * The client from the app's configuration ("Client"): `createSnap4IdClient(config)` and the
 * headless `recover(config)`. Resolves the config onto the device adapters; the decision logic stays in `src/core`.
 */
import {
  ConfigurationError,
  PurchaseMode,
  PurchasePortKind,
  recoverWith,
  resolveConfig,
  Snap4IdClient,
  trustPortFrom,
  originOf,
  type AppInfo,
  type Clock,
  type ComponentError,
  type FileStore,
  type JsonStore,
  type MediaPort,
  type Providers,
  type PurchaseProvider,
  type RecoveryReport,
  type Snap4IdClientDeps,
  type Snap4IdConfig,
  type Timeouts,
} from './core';
import { AppPurchasesPort } from './adapters/app-purchases';
import { createAppInfo } from './adapters/app-info';
import { DeviceFileStore } from './adapters/device-file-store';
import { DeviceMedia } from './adapters/device-media';
import { ExpoIapStore } from './adapters/expo-iap-store';
import { FileJsonStorage } from './adapters/file-json-storage';

/**
 * Overrides of what the client runs on, for development and test builds (a test host, `./testing`). A release app
 * passes none.
 */
export interface ClientPlatform {
  store?: JsonStore;
  files?: FileStore;
  media?: MediaPort;
  clock?: Clock;
  app?: AppInfo;
  /**
   * Replaces the device store behind `purchases: 'built-in'`, e.g. `./testing`'s `FakeStore` (then `hello.platform`
   * is `test`). Ignored in app-buys mode.
   */
  builtInStore?: PurchaseProvider | undefined;
  timeouts?: Partial<Timeouts>;
  /** A development build (default `__DEV__`): local origins allowed, development hooks honoured. */
  dev?: boolean;
  /** Persist the redacted bridge log in the store across restarts (default off; the test host's log screen). */
  persistBridgeLog?: boolean;
}

const systemClock: Clock = { now: () => new Date() };

function isDevBuild(): boolean {
  return typeof __DEV__ !== 'undefined' && __DEV__ === true;
}

/** The client's resolved dependencies (exported for `recover` and tests of the resolution). */
export function clientDeps(config: Snap4IdConfig, platform: ClientPlatform = {}): Snap4IdClientDeps {
  const resolved = resolveConfig(config);
  const origin = resolved.origin.replace(/\/+$/, '');
  if (originOf(origin) !== origin.toLowerCase()) {
    throw new ConfigurationError(`origin must be a scheme://host[:port] origin, got ${JSON.stringify(config.origin)}`);
  }
  const dev = platform.dev ?? isDevBuild();
  const onError = (error: ComponentError): void => {
    try {
      config.onError?.(error);
    } catch {
      // The app's error callback failed; nothing more to do.
    }
  };

  let providers: Providers;
  let purchaseMode: PurchaseMode;
  if (resolved.purchaseMode === 'app') {
    const appPurchases = config.purchases as Exclude<Snap4IdConfig['purchases'], 'built-in'>;
    providers = { [PurchaseMode.app]: new AppPurchasesPort(appPurchases, { onError }) };
    purchaseMode = PurchaseMode.app;
  } else {
    const store = platform.builtInStore ?? new ExpoIapStore();
    purchaseMode = store.kind === PurchasePortKind.fake ? PurchaseMode.fake : PurchaseMode.appStore;
    providers = { [purchaseMode]: store };
  }

  let devHooks = config.devHooks;
  if (devHooks && !dev) {
    console.warn('[snap4id] devHooks are ignored outside development builds');
    devHooks = undefined;
  }

  return {
    partnerId: resolved.partnerId,
    origin: origin.toLowerCase(),
    dev,
    trustedOrigins: resolved.trustedOrigins,
    allowLocalOrigins: resolved.allowLocalOrigins === true,
    store: platform.store ?? config.storage ?? new FileJsonStorage(resolved.namespace),
    files: platform.files ?? new DeviceFileStore(resolved.namespace),
    media: platform.media ?? new DeviceMedia(),
    providers,
    purchaseMode,
    ...(config.onVerifyPurchase ? { trust: trustPortFrom(config.onVerifyPurchase.bind(config), onError) } : {}),
    clock: platform.clock ?? systemClock,
    app: platform.app ?? createAppInfo(),
    onCompleted: (completion) => config.onCompleted(completion),
    onError,
    ...(config.onBridgeMessage ? { onBridgeMessage: config.onBridgeMessage.bind(config) } : {}),
    ...(devHooks ? { devHooks } : {}),
    ...(config.theme ? { theme: config.theme } : {}),
    ...(config.copy ? { copy: config.copy } : {}),
    ...(platform.timeouts ? { timeouts: platform.timeouts } : {}),
    ...(platform.persistBridgeLog ? { persistBridgeLog: true } : {}),
  };
}

/**
 * The app's one client (create once per app process / app user). Throws `ConfigurationError`
 * (`configuration_invalid`) for an invalid configuration: not exactly one purchase mode, no partner, no `onCompleted`,
 * an origin that is not an origin. Call `start()` once at app start (recovery).
 */
export function createSnap4IdClient(config: Snap4IdConfig, platform?: ClientPlatform): Snap4IdClient {
  return new Snap4IdClient(clientDeps(config, platform));
}

/**
 * Headless recovery, e.g. from a background task before any UI: creates a client on `config`, runs `start()`
 * and stops it again. Backend-trust unlocks and confirmations happen here; verifier-mode jobs in `resume` still need a
 * page (`<Snap4IdResume>` on the next UI start queues them again).
 */
export function recover(config: Snap4IdConfig, platform?: ClientPlatform): Promise<RecoveryReport> {
  return recoverWith(clientDeps(config, platform));
}
