import { describe, expect, it, vi } from 'vitest';
import { appStorePriceToMoney, choosePrice, ISO_4217_MINOR_UNITS } from '../src/index';

describe('appStorePriceToMoney', () => {
  it('converts milliunits with the ISO 4217 exponent', () => {
    expect(appStorePriceToMoney(19990, 'PLN')).toEqual({ amount_minor: 1999, currency: 'PLN' });
    expect(appStorePriceToMoney(120000, 'JPY')).toEqual({ amount_minor: 120, currency: 'JPY' });
    expect(appStorePriceToMoney(1250, 'KWD')).toEqual({ amount_minor: 1250, currency: 'KWD' });
    expect(appStorePriceToMoney(0, 'USD')).toEqual({ amount_minor: 0, currency: 'USD' });
  });

  it('never rounds: a non-integral conversion is no store price', () => {
    expect(appStorePriceToMoney(19995, 'PLN')).toBeNull();
    expect(appStorePriceToMoney(120500, 'JPY')).toBeNull();
  });

  it('unknown currency, missing or malformed price → no store price', () => {
    expect(appStorePriceToMoney(19990, 'XYZ')).toBeNull();
    expect(appStorePriceToMoney(19990, 'pln')).toBeNull();
    expect(appStorePriceToMoney(19990, undefined)).toBeNull();
    expect(appStorePriceToMoney(undefined, 'PLN')).toBeNull();
    expect(appStorePriceToMoney('19990', 'PLN')).toBeNull();
    expect(appStorePriceToMoney(-1000, 'PLN')).toBeNull();
    expect(appStorePriceToMoney(19990.5, 'PLN')).toBeNull();
    expect(appStorePriceToMoney(Number.MAX_SAFE_INTEGER + 1, 'PLN')).toBeNull();
    expect(appStorePriceToMoney(19990, 'constructor')).toBeNull();
    expect(appStorePriceToMoney(19990, 'toString')).toBeNull();
  });

  it('uses ISO (not CLDR) minor units', () => {
    expect(ISO_4217_MINOR_UNITS).toMatchObject({ HUF: 2, TWD: 2, IDR: 2, CLP: 0, KRW: 0, VND: 0, BHD: 3 });
  });
});

describe('choosePrice', () => {
  const store = { amount_minor: 1999, currency: 'PLN' };
  const host = { amount_minor: 2499, currency: 'PLN' };

  it('store wins over host; a difference is reported', () => {
    const onDiff = vi.fn();
    expect(choosePrice(store, host, onDiff)).toEqual({ price: store, price_source: 'store' });
    expect(onDiff).toHaveBeenCalledWith(store, host);
    const same = vi.fn();
    choosePrice(store, { ...store }, same);
    expect(same).not.toHaveBeenCalled();
    const otherCurrency = vi.fn();
    choosePrice(store, { amount_minor: 1999, currency: 'EUR' }, otherCurrency);
    expect(otherCurrency).toHaveBeenCalledOnce();
  });

  it('host only → host', () => {
    expect(choosePrice(null, host)).toEqual({ price: host, price_source: 'host' });
    expect(choosePrice(undefined, host)).toEqual({ price: host, price_source: 'host' });
  });

  it('none → neither field', () => {
    const choice = choosePrice(undefined, undefined);
    expect(choice).toEqual({});
    expect('price' in choice).toBe(false);
    expect('price_source' in choice).toBe(false);
  });

  it('price_source is present iff price is', () => {
    for (const [s, h] of [
      [store, host],
      [store, undefined],
      [null, host],
      [null, undefined],
    ] as const) {
      const choice = choosePrice(s, h);
      expect('price' in choice).toBe('price_source' in choice);
    }
  });

  it('returns copies', () => {
    const choice = choosePrice(store, undefined);
    expect(choice.price).not.toBe(store);
  });
});
