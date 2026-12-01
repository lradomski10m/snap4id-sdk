/**
 * Ports between the React-Native-free core and the device. Core logic depends only on these; adapters in
 * src/adapters/ implement them on the device, src/core/testing/ implements them in memory for tests.
 * See docs/decisions/2026-11-13-host-core-with-ports.md.
 */
import type {
  HostToWebMessage,
  Money,
  ProductPrices,
  Receipt,
  StoreBinding,
} from '@snap4id-sdk/embed-protocol';
import type { PurchasePortKind } from './models';

/**
 * A stored document that is not valid JSON. The store has already set the bad content aside (or logged it), so the
 * reader may start the document over.
 */
export class CorruptDocumentError extends Error {
  constructor(
    readonly document: string,
    /** Where the bad content was kept, when the store could keep it. */
    readonly preservedAs?: string,
  ) {
    super(`Stored document "${document}" is corrupt${preservedAs ? `; kept as ${preservedAs}` : ''}`);
    this.name = 'CorruptDocumentError';
  }
}

/** Durable JSON documents by name (jobs, purchases, settings, bridge log, fake store state). Writes are atomic. */
export interface JsonStore {
  /** Null when absent. Throws CorruptDocumentError for unparseable content, other errors for I/O failures. */
  read<T>(name: string): Promise<T | null>;
  write<T>(name: string, value: T): Promise<void>;
  /** Removes every document. */
  clear(): Promise<void>;
}

export class DownloadError extends Error {
  constructor(
    message: string,
    /** HTTP status when the server answered; undefined for network failures (offline). */
    readonly status?: number,
  ) {
    super(message);
    this.name = 'DownloadError';
  }
  /** Snap4ID download links expire; a 403/410 means "get fresh links", not "give up". */
  get expired(): boolean {
    return this.status === 403 || this.status === 410;
  }
}

/** Finished files on the device, under one folder per job. */
export interface FileStore {
  /** Plain GET of `url` into the job's folder. Throws DownloadError. Overwrites a partial earlier copy. */
  download(url: string, jobId: string, filename: string): Promise<{ localUri: string; bytes: number }>;
  exists(localUri: string): Promise<boolean>;
  deleteJob(jobId: string): Promise<void>;
  deleteAll(): Promise<void>;
}

/** Native save / share of a stored file. */
export interface MediaPort {
  saveToLibrary(localUri: string, mimeType: string): Promise<void>;
  share(localUri: string, mimeType: string): Promise<void>;
}

export interface PurchaseRequest {
  jobId: string;
  productId: string;
  /** The page's ref for this payment attempt (protocol 1.0 `purchase.request.paymentRef`). */
  paymentRef: string;
  /** What the store binds: App Store `appAccountToken`, Play `obfuscatedProfileId` (both = `paymentRef`). */
  storeBinding: StoreBinding;
}

export type PurchaseAttempt =
  | { outcome: 'succeeded'; transactionId: string; receipt: Receipt; price?: Money }
  | { outcome: 'pending'; transactionId: string }
  | { outcome: 'cancelled' }
  | { outcome: 'failed'; reason: string };

/** What a port may need besides the transaction id to confirm a purchase (from its stored record). */
export interface FinishContext {
  jobId: string;
  paymentRef: string;
  /** Absent only for a record that never stored one (a succeeded purchase always has it). */
  receipt?: Receipt;
}

/** A store purchase that succeeded but has not been finished (acknowledged) yet. */
export interface UnfinishedPurchase {
  transactionId: string;
  productId: string;
  /**
   * The ref the store purchase is bound to (App Store `appAccountToken`, Play `obfuscatedProfileId`; = the payment ref
   * the purchase was made for); '' when it has none.
   */
  boundRef: string;
  receipt: Receipt;
  /** Store price, when the store reports one. */
  price?: Money;
}

/** A store purchase waiting for approval ("Ask to Buy", Play `PENDING`): not charged yet, may be approved later. */
export interface PendingPurchase {
  transactionId: string;
  productId: string;
  /** The ref the purchase is bound to (as `UnfinishedPurchase.boundRef`); '' when it has none. */
  boundRef: string;
}

/** One store (fake, App Store, later Google Play). Mirrors StoreKit semantics: unfinished until `finish`. */
export interface PurchaseProvider {
  /** Which port this is; stored on each record (`PurchaseRecord.port`) so confirmation goes back to it. */
  readonly kind: PurchasePortKind;
  /**
   * The store refuses a new purchase of a product while an earlier purchase of it is not finished (Google Play: a
   * one-time product stays owned until consumed, `ITEM_ALREADY_OWNED`). The core then never asks the store while such
   * a purchase exists: it finishes it first when its job's unlock was seen, else reopens that job and answers `busy`.
   * StoreKit sells a consumable again before `finishTransaction`: absent / false there.
   */
  readonly blocksRebuyUntilFinished?: boolean;
  purchase(request: PurchaseRequest): Promise<PurchaseAttempt>;
  /** Succeeded, not yet finished purchases; the store hands these back on every launch. */
  unfinished(): Promise<UnfinishedPurchase[]>;
  /**
   * Purchases waiting for approval, when the store can list them (Play can; StoreKit cannot: an "Ask to Buy" has no
   * transaction until approved). Used to settle a `started` record whose process died after the store answered
   * `pending`. Absent: the core cannot tell an interrupted attempt from a pending one and keeps such a
   * record `pending` until the 24 h bound.
   */
  pendingPurchases?(): Promise<PendingPurchase[]>;
  /**
   * Acknowledge after Snap4ID confirmed the unlock. Consumable. Idempotent. `context` is the recorded attempt, for a
   * port that hands it to the app (`onConfirmPurchase`); the device stores need only the transaction id.
   */
  finish(transactionId: string, context?: FinishContext): Promise<void>;
  /** Called when a pending purchase later succeeds. Returns an unsubscribe function. */
  onPurchaseUpdated(listener: (purchase: UnfinishedPurchase) => void): () => void;
  /**
   * Store display prices of the given products (the one the page named in `hello.productIds`, for this store), keyed
   * by product id; a product the store does not know is left out. Optional: without it the page shows no price.
   */
  products?(ids: readonly string[]): Promise<ProductPrices>;
}

/** A port whose store lives in the app: the app tells it about purchases (`client.purchaseUpdated`). */
export interface PushedPurchasePort extends PurchaseProvider {
  purchaseUpdated(purchase: UnfinishedPurchase): void;
}

/** The contract's name for a purchase provider (ports.md): `ExpoIapStore`, `AppPurchasesPort`, `FakeStore`. */
export type PurchasePort = PurchaseProvider;

/**
 * Backend trust (ports.md `TrustPort`): the partner's backend verifies the receipt and unlocks the job at Snap4ID.
 * Resolves once the job is unlocked, rejects with the reason otherwise. Absent => verifier trust.
 */
export interface TrustPort {
  verify(receipt: Receipt, context: { jobId: string; paymentRef: string; price?: Money }): Promise<void>;
}

/** The fake store's purchase dialog (UI). */
export type FakeDialogChoice = 'succeed' | 'cancel' | 'fail' | 'pending';
export interface FakePurchaseDialog {
  choose(request: PurchaseRequest): Promise<FakeDialogChoice>;
}

/** Sends to the page in one WebView session. */
export interface BridgeSender {
  send(message: HostToWebMessage): void;
}

/** What the backend needs besides the job and the receipt: the attempt's ref and the store price, if any. */
export interface ReceiptContext {
  paymentRef: string;
  price?: Money;
}

/** Backend trust mode: the test host backend's `POST /purchases { jobId, paymentRef, receipt, price? }`. */
export interface HostBackend {
  submitReceipt(
    jobId: string,
    receipt: Receipt,
    context: ReceiptContext,
  ): Promise<{ unlocked: true; transactionId: string }>;
}

export interface Clock {
  now(): Date;
}

export interface AppInfo {
  /** The device platform; `hello.platform` is `test` instead while the fake store is selected. */
  platform: 'ios' | 'android';
  appVersion: string;
  /**
   * The app's purchases make test receipts (a fake store behind app-buys callbacks, test hosts only): `hello.platform`
   * is `test`, as with the built-in fake store.
   */
  testStore?: boolean;
}
