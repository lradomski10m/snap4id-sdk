import { describe, expect, it } from 'vitest';
import * as protocol from '../src';
import {
  decodeAppStoreTransaction,
  decodePlayPurchase,
  isReceiptBoundTo,
  ReceiptKind,
  ReceiptSchema,
  receiptBinding,
  type Receipt,
} from '../src';
import { fakeJws, ZONED } from './helpers';

const REF = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const OTHER_REF = '16fd2706-8baf-433b-82eb-8c7fada847da';
const PRODUCT = 'dev.snap4id.test.photo';
const SIGNATURE = 'dGVzdC1zaWduYXR1cmU+/w==';

const fake = (accountToken: string = REF): Receipt => ({
  kind: 'fake',
  testOnly: true,
  transactionId: 't-1',
  productId: PRODUCT,
  accountToken,
  purchasedAt: '2026-11-13T10:00:00Z',
});

const appStore = (payload: object): Receipt => ({ kind: 'app-store', jws: fakeJws(payload) });

const playJson = (fields: Record<string, unknown> = {}): string =>
  JSON.stringify({
    orderId: 'GPA.3345-1234-5678-90123',
    packageName: 'dev.snap4id.mockhost',
    productId: PRODUCT,
    purchaseTime: 1763978400000,
    purchaseState: 0,
    purchaseToken: 'opaque-purchase-token',
    obfuscatedProfileId: REF,
    quantity: 1,
    acknowledged: false,
    ...fields,
  });

const play = (fields?: Record<string, unknown>): Receipt => ({
  kind: 'play',
  originalJson: playJson(fields),
  signature: SIGNATURE,
});

describe('receipt kinds', () => {
  it('declares fake, app-store and play', () => {
    expect(ReceiptKind).toEqual({ fake: 'fake', appStore: 'app-store', play: 'play' });
  });
  it('rejects an unknown kind', () => {
    expect(ReceiptSchema.safeParse({ kind: 'amazon', receipt: 'x' }).success).toBe(false);
  });
});

describe('fake receipts', () => {
  it('accepts a fake receipt marked testOnly', () => {
    expect(ReceiptSchema.safeParse(fake()).success).toBe(true);
  });
  it('requires testOnly: true', () => {
    expect(ReceiptSchema.safeParse({ ...fake(), testOnly: false }).success).toBe(false);
    const { testOnly: _drop, ...withoutMarker } = fake() as Record<string, unknown>;
    expect(ReceiptSchema.safeParse(withoutMarker).success).toBe(false);
  });
  it.each(['transactionId', 'productId', 'accountToken', 'purchasedAt'])('requires a non-empty %s', (field) => {
    expect(ReceiptSchema.safeParse({ ...fake(), [field]: '' }).success).toBe(false);
  });
  it('binds on accountToken', () => {
    expect(receiptBinding(fake())).toEqual({ transactionId: 't-1', productId: PRODUCT, bindingToken: REF });
    expect(isReceiptBoundTo(fake(), REF)).toBe(true);
    expect(isReceiptBoundTo(fake(REF.toUpperCase()), REF)).toBe(true);
    expect(isReceiptBoundTo(fake(OTHER_REF), REF)).toBe(false);
  });
});

describe('app-store receipts', () => {
  it('accepts a compact JWS and rejects anything else', () => {
    expect(ReceiptSchema.safeParse(appStore({ transactionId: '1', productId: PRODUCT })).success).toBe(true);
    for (const jws of ['only-one-part', 'a.b', 'a.b.c.d', 'a.b+c.d', '', 'a b.c.d']) {
      expect(ReceiptSchema.safeParse({ kind: 'app-store', jws }).success).toBe(false);
    }
    expect(ReceiptSchema.safeParse({ kind: 'app-store' }).success).toBe(false);
  });
  it('decodes the payload and stringifies a numeric transaction id', () => {
    const jws = fakeJws({ transactionId: 2000000123, productId: PRODUCT, appAccountToken: REF, price: 1990 });
    const transaction = decodeAppStoreTransaction(jws);
    expect(transaction.transactionId).toBe('2000000123');
    expect(transaction.price).toBe(1990); // unknown fields are kept
  });
  it('binds on appAccountToken in any case', () => {
    const receipt = appStore({ transactionId: 2000000123, productId: PRODUCT, appAccountToken: REF.toUpperCase() });
    expect(receiptBinding(receipt)).toEqual({ transactionId: '2000000123', productId: PRODUCT, bindingToken: REF });
    expect(isReceiptBoundTo(receipt, REF)).toBe(true);
    expect(isReceiptBoundTo(receipt, OTHER_REF)).toBe(false);
  });
  it('treats a transaction without a token as unbound', () => {
    const receipt = appStore({ transactionId: '1', productId: PRODUCT });
    expect(receiptBinding(receipt).bindingToken).toBeNull();
    expect(isReceiptBoundTo(receipt, REF)).toBe(false);
  });
  it('throws from receiptBinding but returns false from isReceiptBoundTo on an undecodable payload', () => {
    const notJson: Receipt = { kind: 'app-store', jws: 'aGVhZA.bm90LWpzb24.c2ln' };
    const missingFields = appStore({ appAccountToken: REF });
    for (const receipt of [notJson, missingFields]) {
      expect(() => receiptBinding(receipt)).toThrow();
      expect(isReceiptBoundTo(receipt, REF)).toBe(false);
    }
  });
});

describe('play receipts', () => {
  it('accepts originalJson with a base64 signature', () => {
    expect(ReceiptSchema.safeParse(play()).success).toBe(true);
  });
  it('rejects a Play receipt without a signature, with a non-base64 one or without originalJson', () => {
    const { signature: _drop, ...unsigned } = play() as Record<string, unknown>;
    expect(ReceiptSchema.safeParse(unsigned).success).toBe(false);
    expect(ReceiptSchema.safeParse({ ...play(), signature: '' }).success).toBe(false);
    expect(ReceiptSchema.safeParse({ ...play(), signature: 'not base64!' }).success).toBe(false);
    expect(ReceiptSchema.safeParse({ ...play(), originalJson: '' }).success).toBe(false);
    expect(ReceiptSchema.safeParse({ kind: 'play', signature: SIGNATURE }).success).toBe(false);
  });
  it('decodes purchase data and keeps unknown fields', () => {
    const purchase = decodePlayPurchase(playJson());
    expect(purchase).toMatchObject({
      orderId: 'GPA.3345-1234-5678-90123',
      purchaseToken: 'opaque-purchase-token',
      productId: PRODUCT,
      packageName: 'dev.snap4id.mockhost',
      purchaseState: 0,
      obfuscatedProfileId: REF,
      quantity: 1,
    });
  });
  it('reads a single entry of productIds', () => {
    expect(decodePlayPurchase(playJson({ productId: undefined, productIds: [PRODUCT] })).productId).toBe(PRODUCT);
    expect(() => decodePlayPurchase(playJson({ productId: undefined, productIds: [PRODUCT, 'other'] }))).toThrow();
    expect(() => decodePlayPurchase(playJson({ productId: undefined }))).toThrow();
  });
  it('uses orderId as the transaction id, else purchaseToken', () => {
    expect(receiptBinding(play())).toEqual({
      transactionId: 'GPA.3345-1234-5678-90123',
      productId: PRODUCT,
      bindingToken: REF,
    });
    expect(receiptBinding(play({ orderId: undefined })).transactionId).toBe('opaque-purchase-token');
    expect(receiptBinding(play({ orderId: '' })).transactionId).toBe('opaque-purchase-token');
  });
  it('binds on obfuscatedProfileId, not obfuscatedAccountId', () => {
    expect(isReceiptBoundTo(play(), REF)).toBe(true);
    expect(isReceiptBoundTo(play({ obfuscatedProfileId: REF.toUpperCase() }), REF)).toBe(true);
    expect(isReceiptBoundTo(play({ obfuscatedProfileId: OTHER_REF }), REF)).toBe(false);
    const accountOnly = play({ obfuscatedProfileId: undefined, obfuscatedAccountId: REF });
    expect(receiptBinding(accountOnly).bindingToken).toBeNull();
    expect(isReceiptBoundTo(accountOnly, REF)).toBe(false);
  });
  it('throws from receiptBinding but returns false from isReceiptBoundTo on malformed purchase data', () => {
    const malformed: Receipt[] = [
      { kind: 'play', originalJson: '{not json', signature: SIGNATURE },
      { kind: 'play', originalJson: '"a string"', signature: SIGNATURE },
      play({ purchaseToken: undefined }),
    ];
    for (const receipt of malformed) {
      expect(() => receiptBinding(receipt)).toThrow();
      expect(isReceiptBoundTo(receipt, REF)).toBe(false);
    }
  });
});

describe('isReceiptBoundTo', () => {
  it.each([
    ['an upper-case ref', REF.toUpperCase()],
    ['a job id', ZONED],
    ['a v1 uuid', '7c9e6679-7425-10de-944b-e07fc1f90ae7'],
    ['an empty string', ''],
  ])('is false for %s, for every kind', (_label, ref) => {
    for (const receipt of [
      fake(ref),
      appStore({ transactionId: '1', productId: PRODUCT, appAccountToken: ref }),
      play({ obfuscatedProfileId: ref }),
    ]) {
      expect(isReceiptBoundTo(receipt, ref)).toBe(false);
    }
  });
  it('never throws, even for data outside the schema', () => {
    const garbage = [
      null,
      undefined,
      {},
      { kind: 'app-store' },
      { kind: 'play', originalJson: 42 },
    ] as unknown as Receipt[];
    for (const receipt of garbage) expect(isReceiptBoundTo(receipt, REF)).toBe(false);
    expect(isReceiptBoundTo(fake(), 42 as unknown as string)).toBe(false);
  });
});

describe('removed in 1.0', () => {
  it('no longer exports accountTokenFor', () => {
    expect('accountTokenFor' in protocol).toBe(false);
  });
});
