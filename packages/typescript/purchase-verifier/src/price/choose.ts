/**
 * The price forwarded to `unlock`: the signed App Store price when it converts
 * exactly (`price_source: store`), else the host-reported price (`host`), else none. `price_source` is present exactly
 * when `price` is.
 */
import type { Money } from '@snap4id-sdk/embed-protocol';
import { minorUnitsOf } from './iso4217';

/**
 * App Store `price` (milliunits of `currency`) → `Money` in ISO 4217 minor units. Null when the price is missing, not
 * a non-negative safe integer, the currency is unknown, or the conversion is not exact: the signed value is never
 * rounded.
 */
export function appStorePriceToMoney(milliunits: unknown, currency: unknown): Money | null {
  if (typeof milliunits !== 'number' || !Number.isSafeInteger(milliunits) || milliunits < 0) return null;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return null;
  const exponent = minorUnitsOf(currency);
  if (exponent === null) return null;
  const scaled = BigInt(milliunits) * 10n ** BigInt(exponent);
  if (scaled % 1000n !== 0n) return null;
  const amount = scaled / 1000n;
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return { amount_minor: Number(amount), currency };
}

export type PriceSource = 'store' | 'host';

export type PriceChoice = { price: Money; price_source: PriceSource } | { price?: never; price_source?: never };

/**
 * Store wins over host. `onHostDiffers` is called when both are present and differ (the caller logs it; the store
 * value is still the one forwarded).
 */
export function choosePrice(
  storePrice: Money | null | undefined,
  hostPrice: Money | null | undefined,
  onHostDiffers?: (store: Money, host: Money) => void,
): PriceChoice {
  if (storePrice) {
    if (
      hostPrice &&
      (hostPrice.amount_minor !== storePrice.amount_minor || hostPrice.currency !== storePrice.currency)
    ) {
      onHostDiffers?.(storePrice, hostPrice);
    }
    return { price: { ...storePrice }, price_source: 'store' };
  }
  if (hostPrice) return { price: { ...hostPrice }, price_source: 'host' };
  return {};
}
