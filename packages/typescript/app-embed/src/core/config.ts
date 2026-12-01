/** Client configuration ("Client"). Platform-free. */
import type {
  Artifact,
  Consent,
  DoneScreen,
  HostCopy,
  HostTheme,
  Money,
  ProductPrice,
  Receipt,
  StoreBinding,
} from '@snap4id-sdk/embed-protocol';
import { parseHostCopy } from '@snap4id-sdk/embed-protocol';
import { ConfigurationError, type ComponentError } from './errors';
import { DEFAULT_ORIGIN, parseTrustedOrigins } from './origin';
import type { BridgeLogEntry } from './models';
import type { JsonStore, PendingPurchase, UnfinishedPurchase } from './ports';

export type PurchaseRequestInput = { jobId: string; productId: string; paymentRef: string; storeBinding: StoreBinding };

export type AppPurchaseAnswer =
  | { status: 'succeeded'; transactionId: string; receipt: Receipt; price?: Money }
  | { status: 'pending'; transactionId: string }
  | { status: 'cancelled' }
  | { status: 'failed'; reason: string };

/** App-buys mode: the app runs its own store library. */
export interface AppPurchases {
  onPurchaseRequest(req: PurchaseRequestInput): Promise<AppPurchaseAnswer>;
  /** Called only after the job is unlocked; at least once until it resolves; must be idempotent. */
  onConfirmPurchase(receipt: Receipt, ctx: { jobId: string; paymentRef: string; transactionId: string }): Promise<void>;
  getUnfinishedPurchases?(): Promise<UnfinishedPurchase[]>;
  /**
   * Purchases waiting for approval ("Ask to Buy", Play `PENDING`), when your store can list them. Without it, an attempt
   * whose process was killed while the store sheet was open is kept pending until the 24 h bound (it may be an ask that
   * is approved later), so the user cannot buy again for that job meanwhile.
   */
  getPendingPurchases?(): Promise<PendingPurchase[]>;
  /**
   * The store price of a product, for the page's display: the page names the product (your store product id that
   * Snap4ID has for your app) and the component asks you here. Resolve `null` when your store has no price for it.
   * Without this callback the page shows no price.
   */
  getPrice?(productId: string): Promise<ProductPrice | null>;
}

/** What the app receives when a job completes: exactly the page's job-completed payload. */
export interface Completion {
  jobId: string;
  orderCode: string;
  artifacts: Artifact[];
}

/** What a development hook may decide. */
export const DevHookDecision = { continue: 'continue', halt: 'halt', drop: 'drop' } as const;

/**
 * Development hooks (`./testing` builds them): honoured only in development builds (`__DEV__`), ignored
 * with a warning otherwise. `halt` reproduces "kill after payment" (the succeeded purchase is stored, no result is
 * sent); `drop` reproduces "drop next completion" (one job.completed is ignored).
 */
export interface DevHooks {
  afterPurchaseRecorded?(context: { jobId: string; paymentRef: string; transactionId: string }): 'continue' | 'halt';
  beforeCompletion?(context: { jobId: string }): 'continue' | 'drop';
}

/**
 * One bridge message for the app's observer (`onBridgeMessage`): numbered in arrival order (`seq`); an entry whose
 * `seq` was seen already is that entry again with a note added after handling (e.g. `duplicate`). Redacted like the
 * log: receipts are `{kind, redacted: true}`; store secrets, JWS, PEM and URL query strings never appear.
 */
export type BridgeMessageEntry = BridgeLogEntry;

export interface Snap4IdConfig {
  partnerId: string;
  /** Snap4ID origin; default `DEFAULT_ORIGIN`. Checked by the origin policy. */
  origin?: string;
  /**
   * Extra Snap4ID origins the origin policy accepts, in every build: exact `https://host[:port]` origins only (no
   * cleartext, no paths). Only for a pre-production Snap4ID environment Snap4ID gave you; set it at build time (e.g.
   * from an `EXPO_PUBLIC_*` variable), never from runtime input. Default: none, production (`SNAP4ID_ORIGINS`) only.
   */
  trustedOrigins?: readonly string[];
  /**
   * TEST-ONLY. Lets a release build load `http://127.0.0.1[:port]` / `http://10.0.2.2[:port]` (a local Snap4ID reached
   * through `adb reverse` / the emulator alias), which release builds refuse otherwise. Never public `http`, never LAN
   * hosts. Default `false`; set it at build time and only in a build you will not ship to production users.
   */
  allowLocalOrigins?: boolean;
  /** Exactly one of the two. */
  purchases: 'built-in' | AppPurchases;
  /** Present => backend trust; absent => verifier trust. */
  onVerifyPurchase?(receipt: Receipt, ctx: { jobId: string; paymentRef: string; price?: Money }): Promise<void>;
  /**
   * At least once per completed job, until it resolves. Must be idempotent: a process killed after it resolved but
   * before the delivery was recorded calls it again for the same job on the next start (README).
   */
  onCompleted(completion: Completion): Promise<void> | void;
  onError?(error: ComponentError): void;
  onBridgeMessage?(entry: BridgeMessageEntry): void;
  /** Default: JSON files under `snap4id/<namespace>/` in the documents directory. */
  storage?: JsonStore;
  /** Per app user; default `DEFAULT_NAMESPACE`. */
  namespace?: string;
  /** From `./testing`; ignored unless `__DEV__`. */
  devHooks?: DevHooks;
  /**
   * Partner-theme overrides for every session (`hello.theme`): token path → value, the same keys and format as
   * your embed config's theme (e.g. `{ 'color.accent.primary': '#a855f7' }`). The page merges them over your config
   * theme (yours here win per key) and ignores unknown keys / an invalid theme. A flow's `theme` prop wins per key.
   */
  theme?: HostTheme;
  /**
   * Text overrides for every session (`hello.copy`): copy id → { lowercase locale: plain text }, ids in
   * `HOST_COPY_IDS` (e.g. `{ 'payment.order': { pl: 'Kup w Auto', 'en-us': 'Buy in Auto' } }`). Plain text only;
   * invalid entries are dropped (with a warning). A flow's `copy` prop wins per id.
   */
  copy?: HostCopy;
}

/** Per-session inputs from the flow component's props. */
export interface FlowProps {
  consent?: Consent;
  doneScreen?: DoneScreen;
  capabilities?: { save?: boolean; share?: boolean };
  /** Per-session theme overrides, merged over the client config's `theme` (this wins per key). */
  theme?: HostTheme;
  /** Per-session copy overrides, merged over the client config's `copy` (this wins per id). */
  copy?: HostCopy;
}

/** Client-level `theme` with the session's on top (per key); undefined when neither has a key. */
export function mergeHostTheme(base?: HostTheme, session?: HostTheme): HostTheme | undefined {
  const merged = { ...base, ...session };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/** Client-level `copy` with the session's on top (per id: a session id replaces all its locales). */
export function mergeHostCopy(base?: HostCopy, session?: HostCopy): HostCopy | undefined {
  const merged: HostCopy = { ...base, ...session };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/**
 * The copy the hello carries: only the entries the page would accept (`parseHostCopy`); each dropped one is a
 * development warning (the page would drop it too, so nothing breaks).
 */
export function cleanCopy(copy?: HostCopy): HostCopy | undefined {
  if (!copy) return undefined;
  const { copy: valid, issues } = parseHostCopy(copy);
  for (const issue of issues) {
    console.warn(`[snap4id] copy ${issue.id ?? ''}${issue.locale ? ` (${issue.locale})` : ''} dropped: ${issue.code}`);
  }
  return Object.keys(valid).length > 0 ? valid : undefined;
}

export const DEFAULT_NAMESPACE = 'default';

export type PurchaseModeName = 'built-in' | 'app';

/** Exactly one purchase mode: `'built-in'` or an `AppPurchases` object with both required callbacks. */
export function purchaseModeOf(config: Pick<Snap4IdConfig, 'purchases'>): PurchaseModeName {
  const purchases: unknown = config.purchases;
  if (purchases === 'built-in') return 'built-in';
  if (
    typeof purchases === 'object' &&
    purchases !== null &&
    typeof (purchases as AppPurchases).onPurchaseRequest === 'function' &&
    typeof (purchases as AppPurchases).onConfirmPurchase === 'function'
  ) {
    return 'app';
  }
  throw new ConfigurationError(
    "purchases must be exactly one of 'built-in' or an object with onPurchaseRequest and onConfirmPurchase",
  );
}

/** Validates a config (throws `ConfigurationError`) and returns it with defaults applied. */
export function resolveConfig(config: Snap4IdConfig): Snap4IdConfig & {
  origin: string;
  trustedOrigins: string[];
  namespace: string;
  purchaseMode: PurchaseModeName;
} {
  if (typeof config.partnerId !== 'string' || config.partnerId.trim() === '') {
    throw new ConfigurationError('partnerId is required');
  }
  if (typeof config.onCompleted !== 'function') throw new ConfigurationError('onCompleted is required');
  const purchaseMode = purchaseModeOf(config);
  const namespace = config.namespace ?? DEFAULT_NAMESPACE;
  if (!/^[A-Za-z0-9._-]+$/.test(namespace)) throw new ConfigurationError('namespace has unsupported characters');
  if (config.allowLocalOrigins !== undefined && typeof config.allowLocalOrigins !== 'boolean') {
    throw new ConfigurationError('allowLocalOrigins must be a boolean');
  }
  const trusted = parseTrustedOrigins(config.trustedOrigins ?? []);
  if ('error' in trusted) throw new ConfigurationError(trusted.error);
  return {
    ...config,
    origin: config.origin ?? DEFAULT_ORIGIN,
    trustedOrigins: trusted.origins,
    namespace,
    purchaseMode,
  };
}
