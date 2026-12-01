import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { PurchasePortKind } from '../../src/core';
type AnyFn = (...args: any[]) => any;

type Listener<T> = (event: T) => void;

const mockIap = {
  initConnection: jest.fn<AnyFn>(),
  fetchProducts: jest.fn<AnyFn>(),
  requestPurchase: jest.fn<AnyFn>(),
  getAvailablePurchases: jest.fn<AnyFn>(),
  finishTransaction: jest.fn<AnyFn>(),
  purchaseUpdatedListener: jest.fn<AnyFn>(),
  purchaseErrorListener: jest.fn<AnyFn>(),
};

jest.mock('expo-iap', () => mockIap);

const REF = '11111111-1111-4111-8111-111111111111';
const REQUEST = {
  jobId: 'eu-1111',
  productId: 'dev.snap4id.test.photo',
  paymentRef: REF,
  storeBinding: { appAccountToken: REF, obfuscatedProfileId: REF },
  accountToken: REF,
};
const JWS = 'aaa.bbb.ccc';
const purchase = (over: object = {}) => ({
  id: 'tx-1',
  productId: REQUEST.productId,
  purchaseState: 'purchased',
  purchaseToken: JWS,
  appAccountToken: REF,
  ...over,
});

let onUpdated: Listener<unknown>;
let onError: Listener<unknown>;

function freshProvider() {
  let ExpoIapStore!: typeof import('../../src/adapters/expo-iap-store').ExpoIapStore;
  jest.isolateModules(() => {
    ({ ExpoIapStore } = require('../../src/adapters/expo-iap-store'));
  });
  return new ExpoIapStore();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockIap.initConnection.mockResolvedValue(true);
  mockIap.fetchProducts.mockResolvedValue([{ id: REQUEST.productId }]);
  mockIap.getAvailablePurchases.mockResolvedValue([]);
  mockIap.finishTransaction.mockResolvedValue(undefined);
  mockIap.purchaseUpdatedListener.mockImplementation((l: Listener<unknown>) => {
    onUpdated = l;
    return { remove: jest.fn<AnyFn>() };
  });
  mockIap.purchaseErrorListener.mockImplementation((l: Listener<unknown>) => {
    onError = l;
    return { remove: jest.fn<AnyFn>() };
  });
  mockIap.requestPurchase.mockResolvedValue(null);
});

const flush = () => new Promise<void>((r) => setImmediate(r));

const androidPurchase = (over: object = {}) => ({
  id: 'GPA.1',
  productId: REQUEST.productId,
  purchaseState: 'purchased',
  purchaseToken: 'play-token',
  dataAndroid: '{"orderId":"GPA.1","obfuscatedProfileId":"' + REF + '"}',
  signatureAndroid: 'c2ln',
  obfuscatedProfileIdAndroid: REF,
  ...over,
});

describe('ExpoIapStore on Android and products', () => {
  it('maps a Play purchase to a play receipt bound by obfuscatedProfileId', async () => {
    const provider = freshProvider();
    const promise = provider.purchase(REQUEST);
    await flush();
    onUpdated(androidPurchase());
    await expect(promise).resolves.toEqual({
      outcome: 'succeeded',
      transactionId: 'GPA.1',
      receipt: { kind: 'play', originalJson: androidPurchase().dataAndroid, signature: 'c2ln' },
    });
  });

  it('lists unfinished Play purchases and skips ones without purchase data', async () => {
    mockIap.getAvailablePurchases.mockResolvedValue([
      androidPurchase(),
      androidPurchase({ id: 'GPA.2', dataAndroid: null }),
    ]);
    await expect(freshProvider().unfinished()).resolves.toMatchObject([
      { transactionId: 'GPA.1', boundRef: REF, receipt: { kind: 'play' } },
    ]);
  });

  it('maps store products to display_price / amount_minor / currency', async () => {
    mockIap.fetchProducts.mockResolvedValue([
      { id: REQUEST.productId, price: 4.99, currency: 'USD', displayPrice: '$4.99' },
      { id: 'yen', price: 500, currency: 'JPY', displayPrice: '¥500' },
      { id: 'no-price', currency: 'USD', displayPrice: '?' },
    ]);
    await expect(freshProvider().products([REQUEST.productId, 'yen', 'no-price'])).resolves.toEqual({
      [REQUEST.productId]: { display_price: '$4.99', amount_minor: 499, currency: 'USD' },
      yen: { display_price: '¥500', amount_minor: 500, currency: 'JPY' },
    });
    expect(mockIap.fetchProducts).toHaveBeenCalledWith({
      skus: [REQUEST.productId, 'yen', 'no-price'],
      type: 'in-app',
    });
  });

  it('reports configuration_invalid when the native module is missing', async () => {
    jest.resetModules();
    jest.doMock('expo-iap', () => {
      throw new Error('Cannot find native module');
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ExpoIapStore: Store } = require('../../src/adapters/expo-iap-store');
    await expect(new Store().unfinished()).rejects.toMatchObject({ code: 'configuration_invalid' });
    jest.doMock('expo-iap', () => mockIap);
  });
});

describe('ExpoIapStore', () => {
  it('is the built-in purchase port', () => {
    expect(freshProvider().kind).toBe(PurchasePortKind.builtIn);
  });

  it('binds the account token and maps a purchase to a receipt', async () => {
    const provider = freshProvider();
    const promise = provider.purchase(REQUEST);
    await flush();
    expect(mockIap.requestPurchase).toHaveBeenCalledWith({
      request: {
        apple: { sku: REQUEST.productId, appAccountToken: REF },
        google: { skus: [REQUEST.productId], obfuscatedAccountId: REF, obfuscatedProfileId: REF },
      },
      type: 'in-app',
    });
    onUpdated(purchase());
    await expect(promise).resolves.toEqual({
      outcome: 'succeeded',
      transactionId: 'tx-1',
      receipt: { kind: 'app-store', jws: JWS },
    });
  });

  it('maps user cancellation to cancelled', async () => {
    const provider = freshProvider();
    const promise = provider.purchase(REQUEST);
    await flush();
    onError({ code: 'user-cancelled', message: 'cancelled', productId: REQUEST.productId });
    await expect(promise).resolves.toEqual({ outcome: 'cancelled' });
  });

  it('maps a thrown cancellation and other errors', async () => {
    mockIap.requestPurchase.mockRejectedValueOnce({ code: 'user-cancelled', message: 'x' });
    await expect(freshProvider().purchase(REQUEST)).resolves.toEqual({ outcome: 'cancelled' });
    mockIap.requestPurchase.mockRejectedValueOnce(new Error('boom'));
    await expect(freshProvider().purchase(REQUEST)).resolves.toEqual({ outcome: 'failed', reason: 'boom' });
  });

  it('sends Play an obfuscatedAccountId with the obfuscatedProfileId (a profile id alone is DEVELOPER_ERROR)', () => {
    const { playBinding } = require('../../src/adapters/expo-iap-store');
    const binding = playBinding(REQUEST.productId, REF);
    expect(binding).toEqual({ skus: [REQUEST.productId], obfuscatedAccountId: REF, obfuscatedProfileId: REF });
    expect(binding.obfuscatedAccountId.length).toBeLessThanOrEqual(64);
  });

  it("reports a store error object with its code, response code and Play's debug message, redacted", async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const provider = freshProvider();
    const promise = provider.purchase(REQUEST);
    await flush();
    onError({
      code: 'developer-error',
      message: 'Invalid arguments provided to the API',
      responseCode: 5,
      debugMessage: `Profile ${REF} of user a.b@example.com needs an account id`,
      productId: REQUEST.productId,
    });
    const reason =
      'Invalid arguments provided to the API (code developer-error; response code 5; ' +
      'debug: Profile <id> of user <email> needs an account id)';
    await expect(promise).resolves.toEqual({ outcome: 'failed', reason });
    expect(warn).toHaveBeenCalledWith(`[snap4id] store purchase failed: ${reason}`);
    warn.mockRestore();
  });

  it('describes errors of every shape and caps the length', () => {
    const { describeStoreError } = require('../../src/adapters/expo-iap-store');
    expect(describeStoreError(new Error('boom'))).toBe('boom');
    expect(describeStoreError({})).toBe('Store error');
    expect(describeStoreError({ message: 'm', debugMessage: 'm' })).toBe('m');
    expect(describeStoreError('plain')).toBe('plain');
    const long = describeStoreError({ message: 'x'.repeat(1000) });
    expect(long).toHaveLength(300);
    expect(long.endsWith('…')).toBe(true);
  });

  it('maps deferred payments and pending purchases to pending', async () => {
    const provider = freshProvider();
    const deferred = provider.purchase(REQUEST);
    await flush();
    onError({ code: 'deferred-payment', message: 'ask to buy' });
    await expect(deferred).resolves.toMatchObject({ outcome: 'pending' });

    const pending = provider.purchase(REQUEST);
    await flush();
    onUpdated(purchase({ purchaseState: 'pending' }));
    await expect(pending).resolves.toEqual({ outcome: 'pending', transactionId: 'tx-1' });
  });

  it('fails when the product is not available', async () => {
    mockIap.fetchProducts.mockResolvedValueOnce([]);
    await expect(freshProvider().purchase(REQUEST)).resolves.toMatchObject({ outcome: 'failed' });
    expect(mockIap.requestPurchase).not.toHaveBeenCalled();
  });

  it('lists unfinished purchases with their account token', async () => {
    mockIap.getAvailablePurchases.mockResolvedValue([purchase(), purchase({ id: 'tx-2', purchaseToken: null })]);
    await expect(freshProvider().unfinished()).resolves.toEqual([
      {
        transactionId: 'tx-1',
        productId: REQUEST.productId,
        boundRef: REF,
        receipt: { kind: 'app-store', jws: JWS },
      },
    ]);
  });

  it('finishes a consumable once and is idempotent', async () => {
    const provider = freshProvider();
    mockIap.getAvailablePurchases.mockResolvedValueOnce([purchase()]);
    await provider.finish('tx-1');
    expect(mockIap.finishTransaction).toHaveBeenCalledWith({ purchase: purchase(), isConsumable: true });
    await provider.finish('tx-1');
    expect(mockIap.finishTransaction).toHaveBeenCalledTimes(1);
  });

  it('hands later-resolved purchases to listeners and supports unsubscribe', async () => {
    const provider = freshProvider();
    const listener = jest.fn<AnyFn>();
    const off = provider.onPurchaseUpdated(listener);
    await provider.unfinished();
    onUpdated(purchase());
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ transactionId: 'tx-1', boundRef: REF }));
    off();
    onUpdated(purchase({ id: 'tx-9' }));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('never settles the waiting purchase with an unbound transaction: it goes to the listeners', async () => {
    const provider = freshProvider();
    const listener = jest.fn<AnyFn>();
    provider.onPurchaseUpdated(listener);
    let settled = false;
    const promise = provider.purchase(REQUEST).then((attempt) => {
      settled = true;
      return attempt;
    });
    await flush();
    onUpdated(purchase({ id: 'tx-unbound', appAccountToken: undefined }));
    await flush();
    expect(settled).toBe(false);
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ transactionId: 'tx-unbound', boundRef: '' }));

    onUpdated(purchase());
    await expect(promise).resolves.toMatchObject({ outcome: 'succeeded', transactionId: 'tx-1' });
  });
});
