import { describe, expect, it } from 'vitest';
import { MoneySchema, ProductPricesSchema } from '../src/money';
import { PaymentRefSchema, StoreBindingSchema, storeBindingFor } from '../src/binding';

const REF = '3f2b8c1e-5a4d-4e6f-9a0b-1c2d3e4f5a6b';
const OTHER = '3f2b8c1e-5a4d-4e6f-9a0b-1c2d3e4f5a6c';

describe('MoneySchema', () => {
  it.each([0, 1, 1999])('accepts amount %i', (amount_minor) => {
    expect(MoneySchema.safeParse({ amount_minor, currency: 'PLN' }).success).toBe(true);
  });
  it.each([-1, 1.5, '100', null])('rejects amount %j', (amount_minor) => {
    expect(MoneySchema.safeParse({ amount_minor, currency: 'PLN' }).success).toBe(false);
  });
  it.each(['pln', 'PL', 'PLNX', '', 'P1N'])('rejects currency %j', (currency) => {
    expect(MoneySchema.safeParse({ amount_minor: 1, currency }).success).toBe(false);
  });
});

describe('ProductPricesSchema', () => {
  const price = { display_price: '9,99 zł', amount_minor: 999, currency: 'PLN' };
  it('accepts prices keyed by product id', () => {
    expect(ProductPricesSchema.safeParse({ 'snap4id.unlock': price }).success).toBe(true);
    expect(ProductPricesSchema.safeParse({}).success).toBe(true);
  });
  it('rejects an empty display price or a bad amount', () => {
    expect(ProductPricesSchema.safeParse({ a: { ...price, display_price: '' } }).success).toBe(false);
    expect(ProductPricesSchema.safeParse({ a: { ...price, amount_minor: -1 } }).success).toBe(false);
    expect(ProductPricesSchema.safeParse({ a: { display_price: 'x' } }).success).toBe(false);
  });
});

describe('PaymentRefSchema', () => {
  it('accepts a lower-case v4 uuid', () => {
    expect(PaymentRefSchema.safeParse(REF).success).toBe(true);
  });
  it.each([REF.toUpperCase(), REF.replace('-4e6f-', '-1e6f-'), REF.replace('-9a0b-', '-fa0b-'), `eu-${REF}`, ''])(
    'rejects %j',
    (v) => {
      expect(PaymentRefSchema.safeParse(v).success).toBe(false);
    },
  );
});

describe('store binding', () => {
  it('storeBindingFor sets both fields to the ref', () => {
    expect(storeBindingFor(REF)).toEqual({ appAccountToken: REF, obfuscatedProfileId: REF });
    expect(StoreBindingSchema.safeParse(storeBindingFor(REF)).success).toBe(true);
  });
  it('rejects mismatched or invalid fields', () => {
    expect(StoreBindingSchema.safeParse({ appAccountToken: REF, obfuscatedProfileId: OTHER }).success).toBe(false);
    expect(StoreBindingSchema.safeParse({ appAccountToken: 'x', obfuscatedProfileId: 'x' }).success).toBe(false);
    expect(StoreBindingSchema.safeParse({ appAccountToken: REF }).success).toBe(false);
  });
  it('storeBindingFor throws on an invalid ref', () => {
    expect(() => storeBindingFor('nope')).toThrow();
  });
});
