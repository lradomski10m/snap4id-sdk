import type { PurchaseRequestInput } from '@snap4id-sdk/app-embed';
import { createAppPurchases } from '../src/app-purchases';

type Listener = (value: unknown) => void;
const mockIap = {
  updated: undefined as Listener | undefined,
  failed: undefined as Listener | undefined,
  initConnection: jest.fn(async () => true),
  purchaseUpdatedListener: jest.fn((listener: Listener) => {
    mockIap.updated = listener;
    return { remove: jest.fn() };
  }),
  purchaseErrorListener: jest.fn((listener: Listener) => {
    mockIap.failed = listener;
    return { remove: jest.fn() };
  }),
  fetchProducts: jest.fn(async () => [{ id: 'p1', price: 19.99, currency: 'PLN' }]),
  requestPurchase: jest.fn(async () => undefined),
  finishTransaction: jest.fn(async () => undefined),
  getAvailablePurchases: jest.fn(async () => [] as unknown[]),
};
jest.mock('expo-iap', () => mockIap);

const request: PurchaseRequestInput = {
  jobId: 'eu-1',
  productId: 'p1',
  paymentRef: 'ref-1',
  storeBinding: { appAccountToken: 'ACCT-1', obfuscatedProfileId: 'prof-1' } as PurchaseRequestInput['storeBinding'],
};
const iosPurchase = (over: object = {}) => ({
  id: 'tx-1',
  productId: 'p1',
  purchaseToken: 'jws.token.value',
  appAccountToken: 'acct-1',
  purchaseState: 'purchased',
  ...over,
});
const androidPurchase = (over: object = {}) => ({
  id: 'tx-2',
  productId: 'p1',
  dataAndroid: '{"orderId":"1"}',
  signatureAndroid: 'sig',
  obfuscatedProfileIdAndroid: 'prof-1',
  purchaseState: 'purchased',
  ...over,
});

describe('createAppPurchases', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIap.requestPurchase.mockResolvedValue(undefined);
    mockIap.getAvailablePurchases.mockResolvedValue([]);
  });

  it('binds the purchase to the payment ref and answers with an App Store receipt and the store price', async () => {
    const { purchases } = createAppPurchases();
    mockIap.requestPurchase.mockImplementation(async () => {
      setTimeout(() => mockIap.updated?.(iosPurchase()), 0);
    });
    const answer = await purchases.onPurchaseRequest(request);
    expect(mockIap.requestPurchase).toHaveBeenCalledWith({
      request: {
        apple: { sku: 'p1', appAccountToken: 'ACCT-1' },
        google: { skus: ['p1'], obfuscatedAccountId: 'prof-1', obfuscatedProfileId: 'prof-1' },
      },
      type: 'in-app',
    });
    expect(answer).toEqual({
      status: 'succeeded',
      transactionId: 'tx-1',
      receipt: { kind: 'app-store', jws: 'jws.token.value' },
      price: { amount_minor: 1999, currency: 'PLN' },
    });
  });

  it('answers with a Play receipt for an Android purchase', async () => {
    const { purchases } = createAppPurchases();
    mockIap.requestPurchase.mockImplementation(async () => {
      setTimeout(() => mockIap.updated?.(androidPurchase()), 0);
    });
    expect(await purchases.onPurchaseRequest(request)).toMatchObject({
      status: 'succeeded',
      receipt: { kind: 'play', originalJson: '{"orderId":"1"}', signature: 'sig' },
    });
  });

  it('answers cancelled, pending and failed', async () => {
    const { purchases } = createAppPurchases();
    mockIap.requestPurchase.mockRejectedValueOnce({ code: 'user-cancelled' });
    expect(await purchases.onPurchaseRequest(request)).toEqual({ status: 'cancelled' });

    mockIap.requestPurchase.mockImplementationOnce(async () => {
      setTimeout(() => mockIap.updated?.(iosPurchase({ purchaseState: 'pending' })), 0);
    });
    expect(await purchases.onPurchaseRequest(request)).toEqual({ status: 'pending', transactionId: 'tx-1' });

    mockIap.requestPurchase.mockRejectedValueOnce(new Error('store offline'));
    expect(await purchases.onPurchaseRequest(request)).toEqual({ status: 'failed', reason: 'store offline' });
  });

  it("fails with Play's reason when the store rejects the arguments (an error object, not an Error)", async () => {
    const { purchases } = createAppPurchases();
    mockIap.requestPurchase.mockImplementationOnce(async () => {
      setTimeout(
        () =>
          mockIap.failed?.({
            code: 'developer-error',
            message: 'Invalid arguments provided to the API',
            responseCode: 5,
            debugMessage: 'Account id missing',
            productId: 'p1',
          }),
        0,
      );
    });
    expect(await purchases.onPurchaseRequest(request)).toEqual({
      status: 'failed',
      reason:
        'Invalid arguments provided to the API (code developer-error; response code 5; debug: Account id missing)',
    });
  });

  it('fails when the store does not sell the product', async () => {
    const { purchases } = createAppPurchases();
    mockIap.fetchProducts.mockResolvedValueOnce([]);
    expect(await purchases.onPurchaseRequest(request)).toMatchObject({ status: 'failed' });
    expect(mockIap.requestPurchase).not.toHaveBeenCalled();
  });

  it('prices the product the page names (getPrice), null when the store has no price for it', async () => {
    const { purchases } = createAppPurchases();
    mockIap.fetchProducts.mockResolvedValueOnce([
      { id: 'p1', price: 19.99, currency: 'PLN', displayPrice: '19,99 zł' },
    ] as never);
    expect(await purchases.getPrice?.('p1')).toEqual({
      display_price: '19,99 zł',
      amount_minor: 1999,
      currency: 'PLN',
    });
    expect(mockIap.fetchProducts).toHaveBeenLastCalledWith({ skus: ['p1'], type: 'in-app' });
    mockIap.fetchProducts.mockResolvedValueOnce([]);
    expect(await purchases.getPrice?.('p1')).toBeNull();
  });

  it('finishes a transaction only from onConfirmPurchase, and is idempotent', async () => {
    const { purchases } = createAppPurchases();
    mockIap.requestPurchase.mockImplementationOnce(async () => {
      setTimeout(() => mockIap.updated?.(iosPurchase()), 0);
    });
    await purchases.onPurchaseRequest(request);
    expect(mockIap.finishTransaction).not.toHaveBeenCalled();

    const ctx = { jobId: 'eu-1', paymentRef: 'ref-1', transactionId: 'tx-1' };
    await purchases.onConfirmPurchase({ kind: 'app-store', jws: 'x' }, ctx);
    expect(mockIap.finishTransaction).toHaveBeenCalledTimes(1);
    await purchases.onConfirmPurchase({ kind: 'app-store', jws: 'x' }, ctx);
    expect(mockIap.finishTransaction).toHaveBeenCalledTimes(1);
  });

  it('lists unfinished and pending purchases', async () => {
    const { purchases } = createAppPurchases();
    mockIap.getAvailablePurchases.mockResolvedValue([
      iosPurchase(),
      iosPurchase({ id: 'tx-3', purchaseState: 'pending' }),
    ]);
    expect(await purchases.getUnfinishedPurchases?.()).toEqual([
      {
        transactionId: 'tx-1',
        productId: 'p1',
        boundRef: 'acct-1',
        receipt: { kind: 'app-store', jws: 'jws.token.value' },
      },
    ]);
    expect(await purchases.getPendingPurchases?.()).toEqual([
      { transactionId: 'tx-3', productId: 'p1', boundRef: 'acct-1' },
    ]);
  });

  it('hands a purchase that resolves later to subscribers (for client.purchaseUpdated)', async () => {
    const store = createAppPurchases();
    const seen: unknown[] = [];
    store.subscribe((purchase) => seen.push(purchase));
    await store.purchases.getUnfinishedPurchases?.(); // connects
    mockIap.updated?.(iosPurchase({ appAccountToken: 'other' }));
    expect(seen).toEqual([expect.objectContaining({ transactionId: 'tx-1', boundRef: 'other' })]);
  });
});
