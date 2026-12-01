import { Platform } from 'react-native';
import { ReceiptKind, type ProductPrices, type Receipt } from '@snap4id-sdk/embed-protocol';
import { PurchasePortKind } from '../core';
import type { PurchaseAttempt, PurchaseProvider, PurchaseRequest, UnfinishedPurchase } from '../core';

type IapModule = typeof import('expo-iap');
type IapPurchase = Parameters<Parameters<IapModule['purchaseUpdatedListener']>[0]>[0];
type IapError = Parameters<Parameters<IapModule['purchaseErrorListener']>[0]>[0];

const ERROR_CODE_CANCELLED = 'user-cancelled';
const ERROR_CODES_PENDING: readonly string[] = ['deferred-payment', 'pending'];

/** The built-in store was selected but its native module is missing: surfaced as `configuration_invalid`. */
export class ConfigurationInvalidError extends Error {
  readonly code = 'configuration_invalid';
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationInvalidError';
  }
}

/** expo-iap is loaded on first use so the app still runs (Fake mode) where the native module is absent. */
let cachedIap: IapModule | undefined;
function loadIap(): IapModule {
  if (cachedIap) return cachedIap;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedIap = require('expo-iap') as IapModule;
    return cachedIap;
  } catch (cause) {
    throw new ConfigurationInvalidError(
      `The in-app purchase module (expo-iap) is unavailable in this build: ${String(cause)}`,
    );
  }
}

interface Waiter {
  request: PurchaseRequest;
  settle(attempt: PurchaseAttempt): void;
}

type AndroidFields = {
  dataAndroid?: string | null;
  signatureAndroid?: string | null;
  obfuscatedProfileIdAndroid?: string | null;
};

function isAndroid(purchase: IapPurchase): purchase is IapPurchase & AndroidFields {
  return 'dataAndroid' in purchase || 'signatureAndroid' in purchase || 'obfuscatedProfileIdAndroid' in purchase;
}

/** The binding the store carried: App Store `appAccountToken`, Play `obfuscatedProfileId`. Undefined when unbound. */
function boundTo(purchase: IapPurchase): string | undefined {
  if (isAndroid(purchase)) return purchase.obfuscatedProfileIdAndroid ?? undefined;
  return ('appAccountToken' in purchase ? purchase.appAccountToken : undefined) ?? undefined;
}

function receiptOf(purchase: IapPurchase): Receipt | null {
  if (isAndroid(purchase)) {
    if (!purchase.dataAndroid || !purchase.signatureAndroid) return null;
    return { kind: ReceiptKind.play, originalJson: purchase.dataAndroid, signature: purchase.signatureAndroid };
  }
  return purchase.purchaseToken ? { kind: ReceiptKind.appStore, jws: purchase.purchaseToken } : null;
}

function toUnfinished(purchase: IapPurchase): UnfinishedPurchase | null {
  if (purchase.purchaseState === 'pending') return null;
  const receipt = receiptOf(purchase);
  if (!receipt) return null;
  return {
    transactionId: purchase.id,
    productId: purchase.productId,
    boundRef: boundTo(purchase) ?? '',
    receipt,
  };
}

/**
 * Only a transaction bound to the waiting request's payment ref is that request's purchase. An unbound transaction
 * cannot be attributed to a job: it goes to the listeners, which leave it unfinished, and start-up recovery reports it
 * as an orphan.
 */
function matchesRequest(purchase: IapPurchase, request: PurchaseRequest): boolean {
  if (purchase.productId !== request.productId) return false;
  const bound = boundTo(purchase);
  const expected = isAndroid(purchase)
    ? request.storeBinding.obfuscatedProfileId
    : request.storeBinding.appAccountToken;
  return !!bound && bound.toLowerCase() === expected.toLowerCase();
}

/** Minor units of a store price: the number in major units times 10^(currency's fraction digits). */
export function toMinorUnits(price: number, currency: string): number {
  let digits = 2;
  try {
    digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    // Unknown currency code: the store price is still shown; the amount assumes two fraction digits.
  }
  return Math.round(price * 10 ** digits);
}

export interface ExpoIapStoreOptions {
  /** Overrides the platform default (Google Play: true, App Store: false); tests only. */
  blocksRebuyUntilFinished?: boolean;
}

/** The built-in purchase port: the device's store (App Store on iOS, Google Play on Android) through `expo-iap`. */
export class ExpoIapStore implements PurchaseProvider {
  readonly kind = PurchasePortKind.builtIn;
  /** Google Play keeps a one-time product owned until it is consumed (`ITEM_ALREADY_OWNED`); StoreKit does not. */
  readonly blocksRebuyUntilFinished: boolean;

  private connected: Promise<void> | undefined;
  private waiter: Waiter | undefined;
  private readonly listeners = new Set<(purchase: UnfinishedPurchase) => void>();
  private readonly seen = new Map<string, IapPurchase>();

  constructor(private readonly options: ExpoIapStoreOptions = {}) {
    this.blocksRebuyUntilFinished = options.blocksRebuyUntilFinished ?? Platform.OS === 'android';
  }

  async purchase(request: PurchaseRequest): Promise<PurchaseAttempt> {
    let iap: IapModule;
    try {
      iap = loadIap();
      await this.connect(iap);
      const products = await iap.fetchProducts({ skus: [request.productId], type: 'in-app' });
      if (!products?.some((product) => product.id === request.productId)) {
        return { outcome: 'failed', reason: `Product ${request.productId} is not available from the store.` };
      }
    } catch (error) {
      return { outcome: 'failed', reason: describe(error) };
    }

    const result = new Promise<PurchaseAttempt>((resolve) => {
      this.waiter = { request, settle: resolve };
    });
    try {
      await iap.requestPurchase({
        request: {
          apple: { sku: request.productId, appAccountToken: request.storeBinding.appAccountToken },
          google: playBinding(request.productId, request.storeBinding.obfuscatedProfileId),
        },
        type: 'in-app',
      });
    } catch (error) {
      this.waiter?.settle(attemptFromError(error, request));
    }
    try {
      return await result;
    } finally {
      this.waiter = undefined;
    }
  }

  async unfinished(): Promise<UnfinishedPurchase[]> {
    const iap = loadIap();
    await this.connect(iap);
    const purchases = await iap.getAvailablePurchases({ onlyIncludeActiveItemsIOS: false });
    const found: UnfinishedPurchase[] = [];
    for (const purchase of purchases) {
      const unfinished = toUnfinished(purchase);
      if (!unfinished) continue;
      this.seen.set(purchase.id, purchase);
      found.push(unfinished);
    }
    return found;
  }

  async finish(transactionId: string): Promise<void> {
    const iap = loadIap();
    await this.connect(iap);
    let purchase = this.seen.get(transactionId);
    if (!purchase) {
      const available = await iap.getAvailablePurchases({ onlyIncludeActiveItemsIOS: false });
      purchase = available.find((candidate) => candidate.id === transactionId);
    }
    if (!purchase) return; // already finished: nothing to acknowledge
    await iap.finishTransaction({ purchase, isConsumable: true });
    this.seen.delete(transactionId);
  }

  async products(ids: readonly string[]): Promise<ProductPrices> {
    if (ids.length === 0) return {};
    const iap = loadIap();
    await this.connect(iap);
    const found = await iap.fetchProducts({ skus: [...ids], type: 'in-app' });
    const prices: ProductPrices = {};
    for (const product of found ?? []) {
      if (typeof product.price !== 'number' || !product.currency || !product.displayPrice) continue;
      prices[product.id] = {
        display_price: product.displayPrice,
        amount_minor: toMinorUnits(product.price, product.currency),
        currency: product.currency,
      };
    }
    return prices;
  }

  onPurchaseUpdated(listener: (purchase: UnfinishedPurchase) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private connect(iap: IapModule): Promise<void> {
    this.connected ??= (async () => {
      await iap.initConnection();
      iap.purchaseUpdatedListener((purchase) => this.handleUpdate(purchase));
      iap.purchaseErrorListener((error) => this.handleError(error));
    })().catch((error: unknown) => {
      this.connected = undefined;
      throw error;
    });
    return this.connected;
  }

  private handleUpdate(purchase: IapPurchase): void {
    this.seen.set(purchase.id, purchase);
    const waiter = this.waiter;
    const mine = waiter !== undefined && matchesRequest(purchase, waiter.request);
    if (purchase.purchaseState === 'pending') {
      if (mine) waiter.settle({ outcome: 'pending', transactionId: purchase.id });
      return;
    }
    const unfinished = toUnfinished(purchase);
    if (!unfinished) {
      if (mine) waiter.settle({ outcome: 'failed', reason: 'The store returned a purchase without a signed receipt.' });
      return;
    }
    if (mine) {
      waiter.settle({ outcome: 'succeeded', transactionId: purchase.id, receipt: unfinished.receipt });
      return;
    }
    for (const listener of this.listeners) listener(unfinished);
  }

  private handleError(error: IapError): void {
    const waiter = this.waiter;
    if (!waiter) return;
    if (error.productId && error.productId !== waiter.request.productId) return;
    waiter.settle(attemptFromError(error, waiter.request));
  }
}

/**
 * The Play purchase arguments. Play binds on `obfuscatedProfileId` (the payment ref), and a profile id must come with an
 * `obfuscatedAccountId`: a profile id alone is rejected with DEVELOPER_ERROR (response code 5) after the sheet opens. The
 * payment ref (a UUID: not PII, under Play's 64-character limit) is sent as both. The one-time purchase option's offer
 * token is left to Play Billing, which uses the product's only option.
 */
export function playBinding(
  productId: string,
  paymentRef: string,
): { skus: string[]; obfuscatedAccountId: string; obfuscatedProfileId: string } {
  return { skus: [productId], obfuscatedAccountId: paymentRef, obfuscatedProfileId: paymentRef };
}

const REASON_MAX = 300;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;

/**
 * A store failure as one line: the message, the store's code and response code, and Play's BillingResult debug message
 * (why Play rejected the arguments). Ids and e-mail addresses are redacted, the length is capped. expo-iap reports
 * errors as plain objects (not `Error`), which used to come out as "[object Object]".
 */
export function describeStoreError(error: unknown): string {
  let text: string;
  if (error instanceof Error) text = error.message;
  else if (typeof error === 'object' && error !== null) {
    const { message, code, responseCode, debugMessage } = error as {
      message?: unknown;
      code?: unknown;
      responseCode?: unknown;
      debugMessage?: unknown;
    };
    const base = typeof message === 'string' && message !== '' ? message : 'Store error';
    const details = [
      typeof code === 'string' && code !== '' ? `code ${code}` : undefined,
      typeof responseCode === 'number' ? `response code ${responseCode}` : undefined,
      typeof debugMessage === 'string' && debugMessage !== '' && debugMessage !== message
        ? `debug: ${debugMessage}`
        : undefined,
    ].filter((part): part is string => part !== undefined);
    text = details.length > 0 ? `${base} (${details.join('; ')})` : base;
  } else text = String(error);
  const redacted = text.replace(UUID, '<id>').replace(EMAIL, '<email>');
  return redacted.length > REASON_MAX ? `${redacted.slice(0, REASON_MAX - 1)}…` : redacted;
}

const describe = describeStoreError;

function attemptFromError(error: unknown, request: PurchaseRequest): PurchaseAttempt {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === ERROR_CODE_CANCELLED) return { outcome: 'cancelled' };
  if (ERROR_CODES_PENDING.includes(code)) {
    return { outcome: 'pending', transactionId: `deferred-${request.paymentRef}` };
  }
  const reason = describe(error);
  // Non-fatal diagnostic: the page shows the failure; the log keeps the store's reason (redacted) for support.
  console.warn(`[snap4id] store purchase failed: ${reason}`);
  return { outcome: 'failed', reason };
}
