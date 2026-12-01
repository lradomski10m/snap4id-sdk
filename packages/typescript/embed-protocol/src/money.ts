import { z } from 'zod';

/** An amount in minor units (integer, >= 0) and its ISO 4217 currency code (3 upper-case letters). */
export const MoneySchema = z.object({
  amount_minor: z.number().int().nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export type Money = z.infer<typeof MoneySchema>;

/** A product's store display price: the localized string the store shows plus the same price as Money. */
export const ProductPriceSchema = MoneySchema.extend({ display_price: z.string().min(1) });
export type ProductPrice = z.infer<typeof ProductPriceSchema>;

/** Product display prices keyed by product id. */
export const ProductPricesSchema = z.record(z.string().min(1), ProductPriceSchema);
export type ProductPrices = z.infer<typeof ProductPricesSchema>;
