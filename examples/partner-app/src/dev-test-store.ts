/**
 * DEVELOPMENT ONLY. Delete this file and its one `require` in `src/snap4id.ts` for a production app.
 *
 * A fake store for simulators (no App Store / Play account needed): a "Test purchase" alert with Buy / Pending / Fail /
 * Cancel. It is used only when `EXPO_PUBLIC_SNAP4ID_TEST_STORE=1` in a development build (`__DEV__`); the fake receipts
 * it makes are accepted only by a Snap4ID test deployment (the local fake page, a DEV partner), never by production.
 */
import { createDevFakeStore, type FakeStore } from '@snap4id-sdk/app-embed/dev';
import type { AppStore } from './app-purchases';

export interface TestStore {
  /** The fake store as the component's built-in store (`purchases: 'built-in'`). */
  builtInStore: FakeStore;
  /** The same fake store behind the app-buys callbacks (`purchases: 'app'`). */
  appStore(): AppStore;
}

export function createTestStore(): TestStore {
  // A "Test purchase" alert (Buy / Pending / Fail / Cancel), transactions kept in a file, the device store's rebuy rule.
  const store = createDevFakeStore();

  return {
    builtInStore: store,
    appStore: () => ({
      purchases: {
        async onPurchaseRequest(request) {
          const attempt = await store.purchase(request);
          switch (attempt.outcome) {
            case 'succeeded':
              return {
                status: 'succeeded',
                transactionId: attempt.transactionId,
                receipt: attempt.receipt,
                ...(attempt.price ? { price: attempt.price } : {}),
              };
            case 'pending':
              return { status: 'pending', transactionId: attempt.transactionId };
            case 'cancelled':
              return { status: 'cancelled' };
            case 'failed':
              return { status: 'failed', reason: attempt.reason };
          }
        },
        onConfirmPurchase: (_receipt, { transactionId }) => store.finish(transactionId),
        getUnfinishedPurchases: () => store.unfinished(),
        getPendingPurchases: () => store.pendingPurchases(),
        // The fake store's price for any product the page names.
        getPrice: async (productId) => (await store.products([productId]))[productId] ?? null,
      },
      subscribe: (listener) => store.onPurchaseUpdated(listener),
    }),
  };
}
