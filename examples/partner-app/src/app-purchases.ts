import { ReceiptKind, type Money, type Receipt } from '@snap4id-sdk/embed-protocol';
import {
  describeStoreError,
  playBinding,
  toMinorUnits,
  type AppPurchaseAnswer,
  type AppPurchases,
  type PendingPurchase,
  type PurchaseRequestInput,
  type UnfinishedPurchase,
} from '@snap4id-sdk/app-embed';

/**
 * App buys: your own store code behind the two callbacks of `AppPurchases`, here over `expo-iap`. The rules:
 *
 *  1. Bind the purchase to the page's `paymentRef` (App Store `appAccountToken`, Play `obfuscatedProfileId`). Play
 *     rejects a profile id without an account id (DEVELOPER_ERROR, code 5): `playBinding` sends the ref as both.
 *  2. Never finish (acknowledge) a purchase yourself. `onConfirmPurchase` is the only place, and the component calls
 *     it only after the job is unlocked. A purchase finished before that can be lost.
 *  3. Be idempotent: `onConfirmPurchase` may run again for a purchase that is already finished.
 *  4. Hand back purchases that are not finished (`getUnfinishedPurchases`) so recovery can unlock them after a kill.
 *  5. Price the product the page names (`getPrice`): the page shows that price on its Order button.
 *
 * With RevenueCat or another purchase layer, run it so that it does not finish purchases by itself (observer mode).
 */
type Iap = typeof import('expo-iap');
type IapPurchase = Parameters<Parameters<Iap['purchaseUpdatedListener']>[0]>[0];

export interface AppStore {
  purchases: AppPurchases;
  /** Purchases that resolve later (an approved "Ask to Buy"): pass each to `client.purchaseUpdated`. */
  subscribe(listener: (purchase: UnfinishedPurchase) => void): () => void;
}

interface Waiter {
  request: PurchaseRequestInput;
  settle(answer: AppPurchaseAnswer): void;
}

type AndroidFields = {
  dataAndroid?: string | null;
  signatureAndroid?: string | null;
  obfuscatedProfileIdAndroid?: string | null;
};

const isAndroid = (purchase: IapPurchase): purchase is IapPurchase & AndroidFields =>
  'dataAndroid' in purchase || 'signatureAndroid' in purchase || 'obfuscatedProfileIdAndroid' in purchase;

function boundRef(purchase: IapPurchase): string {
  if (isAndroid(purchase)) return purchase.obfuscatedProfileIdAndroid ?? '';
  return ('appAccountToken' in purchase ? purchase.appAccountToken : undefined) ?? '';
}

function receiptOf(purchase: IapPurchase): Receipt | null {
  if (isAndroid(purchase)) {
    if (!purchase.dataAndroid || !purchase.signatureAndroid) return null;
    return { kind: ReceiptKind.play, originalJson: purchase.dataAndroid, signature: purchase.signatureAndroid };
  }
  return purchase.purchaseToken ? { kind: ReceiptKind.appStore, jws: purchase.purchaseToken } : null;
}

/** expo-iap errors are plain objects: keep their code and Play's debug message (redacted) as the failure reason. */
const describe = describeStoreError;

function answerFromError(error: unknown, request: PurchaseRequestInput): AppPurchaseAnswer {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === 'user-cancelled') return { status: 'cancelled' };
  if (code === 'deferred-payment' || code === 'pending') {
    return { status: 'pending', transactionId: `deferred-${request.paymentRef}` };
  }
  return { status: 'failed', reason: describe(error) };
}

export function createAppPurchases(): AppStore {
  // Loaded on first use, so the app also runs where the native module is absent (the development fake store).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const load = (): Iap => require('expo-iap') as Iap;
  const listeners = new Set<(purchase: UnfinishedPurchase) => void>();
  const seen = new Map<string, IapPurchase>();
  let connected: Promise<void> | undefined;
  let waiter: Waiter | undefined;

  const toUnfinished = (purchase: IapPurchase): UnfinishedPurchase | null => {
    const receipt = receiptOf(purchase);
    if (purchase.purchaseState === 'pending' || !receipt) return null;
    return { transactionId: purchase.id, productId: purchase.productId, boundRef: boundRef(purchase), receipt };
  };

  const connect = (iap: Iap): Promise<void> => {
    connected ??= (async () => {
      await iap.initConnection();
      iap.purchaseUpdatedListener((purchase) => {
        seen.set(purchase.id, purchase);
        const request = waiter?.request;
        const mine =
          request !== undefined &&
          purchase.productId === request.productId &&
          boundRef(purchase).toLowerCase() ===
            (isAndroid(purchase)
              ? request.storeBinding.obfuscatedProfileId
              : request.storeBinding.appAccountToken
            ).toLowerCase();
        if (purchase.purchaseState === 'pending') {
          if (mine) waiter?.settle({ status: 'pending', transactionId: purchase.id });
          return;
        }
        const unfinished = toUnfinished(purchase);
        if (mine && unfinished)
          waiter?.settle({ status: 'succeeded', transactionId: purchase.id, receipt: unfinished.receipt });
        else if (mine) waiter?.settle({ status: 'failed', reason: 'The store returned no signed receipt.' });
        else if (unfinished) for (const listener of listeners) listener(unfinished);
      });
      iap.purchaseErrorListener((error) => {
        if (waiter && (!error.productId || error.productId === waiter.request.productId)) {
          waiter.settle(answerFromError(error, waiter.request));
        }
      });
    })().catch((error: unknown) => {
      connected = undefined;
      throw error;
    });
    return connected;
  };

  /** Everything the store still lists as bought, finished or not. */
  const available = async (): Promise<IapPurchase[]> => {
    const iap = load();
    await connect(iap);
    return iap.getAvailablePurchases({ onlyIncludeActiveItemsIOS: false });
  };

  const purchases: AppPurchases = {
    async onPurchaseRequest(request) {
      let iap: Iap;
      let price: Money | undefined;
      try {
        iap = load();
        await connect(iap);
        const products = await iap.fetchProducts({ skus: [request.productId], type: 'in-app' });
        const product = products?.find((candidate) => candidate.id === request.productId);
        if (!product) return { status: 'failed', reason: `Product ${request.productId} is not available.` };
        if (typeof product.price === 'number' && product.currency) {
          price = { amount_minor: toMinorUnits(product.price, product.currency), currency: product.currency };
        }
      } catch (error) {
        return { status: 'failed', reason: describe(error) };
      }
      const result = new Promise<AppPurchaseAnswer>((resolve) => {
        waiter = { request, settle: resolve };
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
        waiter?.settle(answerFromError(error, request));
      }
      try {
        const answer = await result;
        // The store's price is forwarded to Snap4ID with the purchase (the host's price rule).
        return answer.status === 'succeeded' && price ? { ...answer, price } : answer;
      } finally {
        waiter = undefined;
      }
    },

    async onConfirmPurchase(_receipt, { transactionId }) {
      const purchase =
        seen.get(transactionId) ?? (await available()).find((candidate) => candidate.id === transactionId);
      if (!purchase) return; // already finished: nothing to acknowledge
      await load().finishTransaction({ purchase, isConsumable: true });
      seen.delete(transactionId);
    },

    async getUnfinishedPurchases() {
      return (await available()).flatMap((purchase) => {
        const unfinished = toUnfinished(purchase);
        if (unfinished) seen.set(purchase.id, purchase);
        return unfinished ? [unfinished] : [];
      });
    },

    async getPrice(productId) {
      const iap = load();
      await connect(iap);
      const products = await iap.fetchProducts({ skus: [productId], type: 'in-app' });
      const product = products?.find((candidate) => candidate.id === productId);
      if (!product || typeof product.price !== 'number' || !product.currency || !product.displayPrice) return null;
      return {
        display_price: product.displayPrice,
        amount_minor: toMinorUnits(product.price, product.currency),
        currency: product.currency,
      };
    },

    async getPendingPurchases() {
      return (await available())
        .filter((purchase) => purchase.purchaseState === 'pending')
        .map((p): PendingPurchase => ({ transactionId: p.id, productId: p.productId, boundRef: boundRef(p) }));
    },
  };

  return {
    purchases,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
