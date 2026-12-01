/**
 * Fake store: a pure-TypeScript PurchaseProvider that behaves like StoreKit for the host — succeeded
 * purchases stay "unfinished" across restarts until `finish`, and a pending purchase succeeds later
 * (`approvePending`, a Settings debug action) and is reported through `onPurchaseUpdated`. Receipts are fake,
 * test-only and bound to the job through the account token. Works without any native module.
 */
import {
  randomUuid,
  ReceiptKind,
  type FakeReceipt,
  type ProductPrice,
  type ProductPrices,
} from '@snap4id-sdk/embed-protocol';
import { PurchasePortKind } from '../core/models';
import type {
  Clock,
  FakePurchaseDialog,
  JsonStore,
  PendingPurchase,
  PurchaseAttempt,
  PurchaseProvider,
  PurchaseRequest,
  UnfinishedPurchase,
} from '../core/ports';

export const FAKE_STORE_DOC = 'fake-store';
export const FAKE_DECLINE_REASON = 'fake store: payment declined';
/** The fake store's answer, in Play mode, to a product still owned (Play `ITEM_ALREADY_OWNED`). */
export const FAKE_ALREADY_OWNED_REASON = 'fake store: item already owned';
/** The fake store's display price for any product (it sells whatever the page asks for). */
export const FAKE_PRICE: ProductPrice = { display_price: '$4.99', amount_minor: 499, currency: 'USD' };

export interface FakeStoreOptions {
  /**
   * Google Play semantics: a product with a succeeded, unfinished purchase is still owned and cannot be bought again
   * (`ITEM_ALREADY_OWNED`) until it is finished (consumed). Default false (StoreKit: sold again before finishing).
   */
  blocksRebuyUntilFinished?: boolean;
  /** The display price of every product (`products`); default `FAKE_PRICE`, `null` = no prices (a store without them). */
  price?: ProductPrice | null;
}

const TxState = { pending: 'pending', succeeded: 'succeeded' } as const;
type TxState = (typeof TxState)[keyof typeof TxState];

interface FakeTransaction {
  transactionId: string;
  productId: string;
  accountToken: string;
  state: TxState;
  finished: boolean;
  purchasedAt: string;
}

interface FakeStoreState {
  transactions: FakeTransaction[];
}

const systemClock: Clock = { now: () => new Date() };

export class FakeStore implements PurchaseProvider {
  readonly kind = PurchasePortKind.fake;
  readonly blocksRebuyUntilFinished: boolean;
  private readonly price: ProductPrice | null;
  private readonly listeners = new Set<(purchase: UnfinishedPurchase) => void>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly dialog: FakePurchaseDialog,
    private readonly store: JsonStore,
    private readonly clock: Clock = systemClock,
    private readonly newId: () => string = randomUuid,
    options: FakeStoreOptions = {},
  ) {
    this.blocksRebuyUntilFinished = options.blocksRebuyUntilFinished === true;
    this.price = options.price === undefined ? FAKE_PRICE : options.price;
  }

  /** The same display price for every product, as the store port lists prices (none with `price: null`). */
  async products(ids: readonly string[]): Promise<ProductPrices> {
    const { price } = this;
    return price ? Object.fromEntries(ids.map((id) => [id, price])) : {};
  }

  async purchase(request: PurchaseRequest): Promise<PurchaseAttempt> {
    if (this.blocksRebuyUntilFinished) {
      const { transactions } = await this.load();
      const owned = transactions.some(
        (t) => t.productId === request.productId && t.state === TxState.succeeded && !t.finished,
      );
      if (owned) return { outcome: 'failed', reason: FAKE_ALREADY_OWNED_REASON };
    }
    const choice = await this.dialog.choose(request);
    if (choice === 'cancel') return { outcome: 'cancelled' };
    if (choice === 'fail') return { outcome: 'failed', reason: FAKE_DECLINE_REASON };
    const transaction: FakeTransaction = {
      transactionId: this.newId(),
      productId: request.productId,
      accountToken: request.storeBinding.appAccountToken,
      state: choice === 'pending' ? TxState.pending : TxState.succeeded,
      finished: false,
      purchasedAt: this.clock.now().toISOString(),
    };
    await this.mutate((state) => ({ transactions: [...state.transactions, transaction] }));
    if (transaction.state === TxState.pending) return { outcome: 'pending', transactionId: transaction.transactionId };
    return { outcome: 'succeeded', transactionId: transaction.transactionId, receipt: receiptOf(transaction) };
  }

  async unfinished(): Promise<UnfinishedPurchase[]> {
    const { transactions } = await this.load();
    return transactions.filter((t) => t.state === TxState.succeeded && !t.finished).map(toUnfinished);
  }

  async finish(transactionId: string): Promise<void> {
    await this.mutate((state) => ({
      transactions: state.transactions.map((t) => (t.transactionId === transactionId ? { ...t, finished: true } : t)),
    }));
  }

  onPurchaseUpdated(listener: (purchase: UnfinishedPurchase) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Pending purchases waiting for approval (e.g. "Ask to Buy"). */
  async pending(): Promise<string[]> {
    const { transactions } = await this.load();
    return transactions.filter((t) => t.state === TxState.pending).map((t) => t.transactionId);
  }

  /** The same, as the port lists them (`PurchaseProvider.pendingPurchases`). */
  async pendingPurchases(): Promise<PendingPurchase[]> {
    const { transactions } = await this.load();
    return transactions
      .filter((t) => t.state === TxState.pending)
      .map((t) => ({ transactionId: t.transactionId, productId: t.productId, boundRef: t.accountToken }));
  }

  /** Approves every pending purchase: each becomes succeeded (unfinished) and is reported to listeners. */
  async approvePending(): Promise<UnfinishedPurchase[]> {
    let approved: FakeTransaction[] = [];
    await this.mutate((state) => {
      approved = state.transactions
        .filter((t) => t.state === TxState.pending)
        .map((t) => ({ ...t, state: TxState.succeeded, purchasedAt: this.clock.now().toISOString() }));
      return {
        transactions: state.transactions.map((t) => approved.find((a) => a.transactionId === t.transactionId) ?? t),
      };
    });
    const purchases = approved.map(toUnfinished);
    for (const purchase of purchases) for (const listener of [...this.listeners]) listener(purchase);
    return purchases;
  }

  private async load(): Promise<FakeStoreState> {
    return (await this.store.read<FakeStoreState>(FAKE_STORE_DOC)) ?? { transactions: [] };
  }

  private mutate(change: (state: FakeStoreState) => FakeStoreState): Promise<void> {
    const run = this.queue.then(async () => {
      await this.store.write(FAKE_STORE_DOC, change(await this.load()));
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
}

function receiptOf(t: FakeTransaction): FakeReceipt {
  return {
    kind: ReceiptKind.fake,
    testOnly: true,
    transactionId: t.transactionId,
    productId: t.productId,
    accountToken: t.accountToken,
    purchasedAt: t.purchasedAt,
  };
}

function toUnfinished(t: FakeTransaction): UnfinishedPurchase {
  return {
    transactionId: t.transactionId,
    productId: t.productId,
    boundRef: t.accountToken,
    receipt: receiptOf(t),
  };
}
