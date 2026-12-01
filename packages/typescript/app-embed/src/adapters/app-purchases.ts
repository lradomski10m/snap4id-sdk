import {
  componentError,
  ComponentErrorCode,
  PurchaseOutcome,
  PurchasePortKind,
  type AppPurchases,
  type ComponentError,
  type FinishContext,
  type PendingPurchase,
  type PurchaseAttempt,
  type PurchaseRequest,
  type PushedPurchasePort,
  type UnfinishedPurchase,
} from '../core';
import type { ProductPrices } from '@snap4id-sdk/embed-protocol';

export interface AppPurchasesPortOptions {
  /** Receives `purchase_callback_failed` when one of the app's callbacks throws. */
  onError?: (error: ComponentError) => void;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * App buys: the purchase port over the app's own store code. `onPurchaseRequest`'s answer is the attempt (a
 * throw is a failed attempt, reported as `purchase_callback_failed`); `finish` is `onConfirmPurchase` (a throw leaves
 * the purchase unconfirmed, so it is called again); unfinished purchases come from `getUnfinishedPurchases` (none when
 * the app gave no such callback), pending ones from `getPendingPurchases` (not listed when the app gave no such
 * callback: see `PurchaseProvider.pendingPurchases`); store prices from `getPrice` (none without it);
 * `client.purchaseUpdated` feeds `onPurchaseUpdated`.
 */
export class AppPurchasesPort implements PushedPurchasePort {
  readonly kind = PurchasePortKind.app;
  private readonly listeners = new Set<(purchase: UnfinishedPurchase) => void>();

  /** Present only when the app lists its pending purchases (`getPendingPurchases`). */
  readonly pendingPurchases?: () => Promise<PendingPurchase[]>;
  /** Present only when the app prices products (`getPrice`); a product it has no price for is left out. */
  readonly products?: (ids: readonly string[]) => Promise<ProductPrices>;

  constructor(
    private readonly purchases: AppPurchases,
    private readonly options: AppPurchasesPortOptions = {},
  ) {
    const listPending = purchases.getPendingPurchases?.bind(purchases);
    if (listPending) this.pendingPurchases = () => listPending();
    const getPrice = purchases.getPrice?.bind(purchases);
    if (getPrice) {
      this.products = async (ids) => {
        const prices: ProductPrices = {};
        for (const id of ids) {
          const price = await getPrice(id);
          if (price) prices[id] = price;
        }
        return prices;
      };
    }
  }

  async purchase(request: PurchaseRequest): Promise<PurchaseAttempt> {
    try {
      const answer = await this.purchases.onPurchaseRequest({
        jobId: request.jobId,
        productId: request.productId,
        paymentRef: request.paymentRef,
        storeBinding: request.storeBinding,
      });
      switch (answer.status) {
        case 'succeeded':
          return {
            outcome: PurchaseOutcome.succeeded,
            transactionId: answer.transactionId,
            receipt: answer.receipt,
            ...(answer.price ? { price: answer.price } : {}),
          };
        case 'pending':
          return { outcome: PurchaseOutcome.pending, transactionId: answer.transactionId };
        case 'cancelled':
          return { outcome: PurchaseOutcome.cancelled };
        case 'failed':
          return { outcome: PurchaseOutcome.failed, reason: answer.reason };
      }
    } catch (error) {
      this.report(error, { jobId: request.jobId, paymentRef: request.paymentRef });
      return { outcome: PurchaseOutcome.failed, reason: message(error) };
    }
  }

  async unfinished(): Promise<UnfinishedPurchase[]> {
    return (await this.purchases.getUnfinishedPurchases?.()) ?? [];
  }

  async finish(transactionId: string, context?: FinishContext): Promise<void> {
    if (!context?.receipt) throw new Error(`cannot confirm ${transactionId}: no receipt recorded`);
    try {
      await this.purchases.onConfirmPurchase(context.receipt, {
        jobId: context.jobId,
        paymentRef: context.paymentRef,
        transactionId,
      });
    } catch (error) {
      this.report(error, { jobId: context.jobId, paymentRef: context.paymentRef, transactionId });
      throw error;
    }
  }

  onPurchaseUpdated(listener: (purchase: UnfinishedPurchase) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** The app's report of a purchase that resolved later (`client.purchaseUpdated`). */
  purchaseUpdated(purchase: UnfinishedPurchase): void {
    for (const listener of [...this.listeners]) listener(purchase);
  }

  private report(error: unknown, ids: Pick<ComponentError, 'jobId' | 'paymentRef' | 'transactionId'>): void {
    try {
      this.options.onError?.(componentError(ComponentErrorCode.purchase_callback_failed, message(error), ids));
    } catch {
      // The app's error callback failed; nothing more to do.
    }
  }
}
