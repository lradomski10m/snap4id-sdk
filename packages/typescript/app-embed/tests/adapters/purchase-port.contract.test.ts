/**
 * One contract, two purchase ports: the same cases run against `FakeStore` and `ExpoIapStore`
 * (mocked `expo-iap`). A `Driver` scripts what the store does; the cases assert only what the port promises.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ReceiptKind, storeBindingFor } from '@snap4id-sdk/embed-protocol';
import { AppPurchasesPort } from '../../src/adapters/app-purchases';
import type {
  AppPurchases,
  FakeDialogChoice,
  PurchaseAttempt,
  PurchaseProvider,
  PurchaseRequest,
  UnfinishedPurchase,
} from '../../src/core';
import { FAKE_PRICE, FakeStore } from '../../src/testing/fake-store';
import { ManualClock, MemoryJsonStore, ScriptedDialog, TEST_PRODUCT, TEST_REF } from '../../src/testing';

type AnyFn = (...args: any[]) => any;
type Listener = (event: unknown) => void;

const request: PurchaseRequest = {
  jobId: 'eu-1111',
  productId: TEST_PRODUCT,
  paymentRef: TEST_REF,
  storeBinding: storeBindingFor(TEST_REF),
};

interface Driver {
  readonly store: PurchaseProvider;
  /** Runs one purchase the way the user answers it. */
  buy(choice: FakeDialogChoice): Promise<PurchaseAttempt>;
  /** Approves the pending purchase (Ask to Buy / Play pending) so it succeeds later. */
  approve(): Promise<void>;
  /** Acknowledges a purchase the way the core does (ports that hand it to the app get its recorded context). */
  finish(transactionId: string): Promise<void>;
  /** The binding the store was asked to carry for the request, as the store reports it back. */
  boundAccountToken(): string;
}

// ---------------------------------------------------------------------------------------------------------------
// FakeStore driver
// ---------------------------------------------------------------------------------------------------------------
function fakeDriver(): Driver {
  const dialog = new ScriptedDialog();
  const fake = new FakeStore(dialog, new MemoryJsonStore(), new ManualClock());
  return {
    store: fake,
    buy: (choice) => {
      dialog.answer(choice);
      return fake.purchase(request);
    },
    approve: async () => {
      await fake.approvePending();
    },
    finish: (transactionId) => fake.finish(transactionId),
    boundAccountToken: () => request.storeBinding.appAccountToken,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// AppPurchasesPort driver: the app's store code, scripted
// ---------------------------------------------------------------------------------------------------------------
function appDriver(): Driver {
  const held: UnfinishedPurchase[] = [];
  let pending: UnfinishedPurchase | undefined;
  let script: FakeDialogChoice = 'succeed';
  let seq = 0;
  let received: PurchaseRequest | undefined;
  /** What the core's record would hold: the receipt of each purchase. */
  const receipts = new Map<string, UnfinishedPurchase['receipt']>();
  const app: AppPurchases = {
    async onPurchaseRequest(req) {
      received = req;
      if (script === 'cancel') return { status: 'cancelled' };
      if (script === 'fail') return { status: 'failed', reason: 'declined' };
      seq += 1;
      const transactionId = `app-tx-${seq}`;
      const receipt = {
        kind: ReceiptKind.fake,
        testOnly: true,
        transactionId,
        productId: req.productId,
        accountToken: req.storeBinding.appAccountToken,
        purchasedAt: '2026-11-13T10:00:00.000Z',
      } as const;
      const purchase: UnfinishedPurchase = {
        transactionId,
        productId: req.productId,
        boundRef: req.storeBinding.appAccountToken,
        receipt,
      };
      receipts.set(transactionId, receipt);
      if (script === 'pending') {
        pending = purchase;
        return { status: 'pending', transactionId };
      }
      held.push(purchase);
      return { status: 'succeeded', transactionId, receipt };
    },
    async onConfirmPurchase(_receipt, ctx) {
      const index = held.findIndex((p) => p.transactionId === ctx.transactionId);
      if (index >= 0) held.splice(index, 1);
    },
    getUnfinishedPurchases: async () => [...held],
  };
  const port = new AppPurchasesPort(app);
  return {
    store: port,
    buy: (choice) => {
      script = choice;
      return port.purchase(request);
    },
    approve: async () => {
      if (!pending) return;
      held.push(pending);
      port.purchaseUpdated(pending);
      pending = undefined;
    },
    finish: (transactionId) => {
      const receipt = receipts.get(transactionId);
      return port.finish(transactionId, {
        jobId: request.jobId,
        paymentRef: request.paymentRef,
        ...(receipt ? { receipt } : {}),
      });
    },
    boundAccountToken: () => received?.storeBinding.appAccountToken ?? '',
  };
}

// ---------------------------------------------------------------------------------------------------------------
// ExpoIapStore driver: a stateful mock of expo-iap
// ---------------------------------------------------------------------------------------------------------------
interface IapPurchaseMock {
  id: string;
  productId: string;
  purchaseState: 'purchased' | 'pending';
  purchaseToken: string;
  appAccountToken: string | undefined;
}

const mockIap = {
  available: [] as IapPurchaseMock[],
  updated: undefined as Listener | undefined,
  failed: undefined as Listener | undefined,
  script: 'succeed' as FakeDialogChoice,
  seq: 0,
  requested: undefined as unknown,
  initConnection: jest.fn<AnyFn>(),
  fetchProducts: jest.fn<AnyFn>(),
  requestPurchase: jest.fn<AnyFn>(),
  getAvailablePurchases: jest.fn<AnyFn>(),
  finishTransaction: jest.fn<AnyFn>(),
  purchaseUpdatedListener: jest.fn<AnyFn>(),
  purchaseErrorListener: jest.fn<AnyFn>(),
};

jest.mock('expo-iap', () => mockIap);

function resetIap(): void {
  Object.assign(mockIap, {
    available: [],
    updated: undefined,
    failed: undefined,
    script: 'succeed',
    seq: 0,
    requested: undefined,
  });
  mockIap.initConnection.mockResolvedValue(true);
  mockIap.fetchProducts.mockImplementation(async ({ skus }: { skus: string[] }) =>
    skus.map((id) => ({ id, price: 4.99, currency: 'USD', displayPrice: '$4.99' })),
  );
  mockIap.getAvailablePurchases.mockImplementation(async () =>
    mockIap.available.filter((p) => p.purchaseState === 'purchased'),
  );
  mockIap.finishTransaction.mockImplementation(async ({ purchase }: { purchase: IapPurchaseMock }) => {
    mockIap.available = mockIap.available.filter((p) => p.id !== purchase.id);
  });
  mockIap.purchaseUpdatedListener.mockImplementation((listener: Listener) => {
    mockIap.updated = listener;
    return { remove: jest.fn<AnyFn>() };
  });
  mockIap.purchaseErrorListener.mockImplementation((listener: Listener) => {
    mockIap.failed = listener;
    return { remove: jest.fn<AnyFn>() };
  });
  mockIap.requestPurchase.mockImplementation(
    async (args: { request: { apple: { sku: string; appAccountToken: string } } }) => {
      mockIap.requested = args;
      const { sku, appAccountToken } = args.request.apple;
      if (mockIap.script === 'cancel')
        return mockIap.failed?.({ code: 'user-cancelled', message: 'cancelled', productId: sku });
      if (mockIap.script === 'fail')
        return mockIap.failed?.({ code: 'service-error', message: 'declined', productId: sku });
      mockIap.seq += 1;
      const purchase: IapPurchaseMock = {
        id: `tx-${mockIap.seq}`,
        productId: sku,
        purchaseState: mockIap.script === 'pending' ? 'pending' : 'purchased',
        purchaseToken: 'aaa.bbb.ccc',
        appAccountToken,
      };
      mockIap.available.push(purchase);
      return mockIap.updated?.(purchase);
    },
  );
}

function expoDriver(): Driver {
  let ExpoIapStore!: typeof import('../../src/adapters/expo-iap-store').ExpoIapStore;
  jest.isolateModules(() => {
    ({ ExpoIapStore } = require('../../src/adapters/expo-iap-store'));
  });
  const store = new ExpoIapStore();
  return {
    store,
    buy: (choice) => {
      mockIap.script = choice;
      return store.purchase(request);
    },
    approve: async () => {
      const pending = mockIap.available.find((p) => p.purchaseState === 'pending');
      if (!pending) return;
      pending.purchaseState = 'purchased';
      mockIap.updated?.(pending);
    },
    finish: (transactionId) => store.finish(transactionId),
    boundAccountToken: () =>
      (mockIap.requested as { request: { apple: { appAccountToken: string } } }).request.apple.appAccountToken,
  };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

describe.each([
  ['FakeStore', fakeDriver],
  ['ExpoIapStore', expoDriver],
  ['AppPurchasesPort', appDriver],
] as const)('purchase port contract: %s', (_name, makeDriver) => {
  let driver: Driver;
  beforeEach(() => {
    resetIap();
    driver = makeDriver();
  });

  it('carries the payment ref as the store binding and reports it back on the unfinished purchase', async () => {
    const attempt = await driver.buy('succeed');
    expect(attempt.outcome).toBe('succeeded');
    expect(driver.boundAccountToken()).toBe(TEST_REF);
    const [unfinished] = await driver.store.unfinished();
    expect(unfinished?.boundRef.toLowerCase()).toBe(TEST_REF);
  });

  it.each([
    ['succeed', 'succeeded'],
    ['cancel', 'cancelled'],
    ['fail', 'failed'],
    ['pending', 'pending'],
  ] as const)('maps the answer "%s" to the outcome "%s"', async (choice, outcome) => {
    const attempt = await driver.buy(choice);
    expect(attempt.outcome).toBe(outcome);
    if (attempt.outcome === 'succeeded' || attempt.outcome === 'pending') expect(attempt.transactionId).toBeTruthy();
    if (attempt.outcome === 'succeeded') expect(attempt.receipt.kind).toMatch(/fake|app-store|play/);
  });

  it('lists a succeeded purchase as unfinished until it is finished, and finish is idempotent', async () => {
    const attempt = await driver.buy('succeed');
    if (attempt.outcome !== 'succeeded') throw new Error(`unexpected ${attempt.outcome}`);
    await expect(driver.store.unfinished()).resolves.toMatchObject([{ transactionId: attempt.transactionId }]);
    await driver.finish(attempt.transactionId);
    await expect(driver.store.unfinished()).resolves.toEqual([]);
    await expect(driver.finish(attempt.transactionId)).resolves.toBeUndefined();
    await expect(driver.store.unfinished()).resolves.toEqual([]);
  });

  it('does not list a cancelled, failed or still pending purchase', async () => {
    await driver.buy('cancel');
    await driver.buy('fail');
    await driver.buy('pending');
    await expect(driver.store.unfinished()).resolves.toEqual([]);
  });

  it('delivers a purchase that succeeds later to the listener, until unsubscribed', async () => {
    const seen: UnfinishedPurchase[] = [];
    const off = driver.store.onPurchaseUpdated((purchase) => seen.push(purchase));
    const pending = await driver.buy('pending');
    if (pending.outcome !== 'pending') throw new Error(`unexpected ${pending.outcome}`);
    await driver.approve();
    await flush();
    expect(seen).toMatchObject([{ productId: TEST_PRODUCT }]);
    expect(seen[0]?.boundRef.toLowerCase()).toBe(TEST_REF);
    off();
    const second = await driver.buy('pending');
    if (second.outcome !== 'pending') throw new Error(`unexpected ${second.outcome}`);
    await driver.approve();
    await flush();
    expect(seen).toHaveLength(1);
  });
});

describe('purchase port contract: products(ids)', () => {
  it('ExpoIapStore maps the store products to display_price / amount_minor / currency', async () => {
    resetIap();
    const store = expoDriver().store;
    expect(await store.products?.([])).toEqual({});
    mockIap.fetchProducts.mockResolvedValueOnce([
      { id: TEST_PRODUCT, price: 4.99, currency: 'USD', displayPrice: '$4.99' },
    ]);
    const withIds = (await store.products?.([TEST_PRODUCT])) ?? {};
    expect(withIds).toEqual({ [TEST_PRODUCT]: { display_price: '$4.99', amount_minor: 499, currency: 'USD' } });
  });

  it('the fake store prices any product (FAKE_PRICE), or none with price null', async () => {
    const store = new FakeStore({ choose: async () => 'succeed' }, new MemoryJsonStore());
    expect(await store.products([TEST_PRODUCT, 'other'])).toEqual({ [TEST_PRODUCT]: FAKE_PRICE, other: FAKE_PRICE });
    const priceless = new FakeStore({ choose: async () => 'succeed' }, new MemoryJsonStore(), undefined, undefined, {
      price: null,
    });
    expect(await priceless.products([TEST_PRODUCT])).toEqual({});
  });
});
