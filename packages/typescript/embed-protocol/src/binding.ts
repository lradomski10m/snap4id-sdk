import { z } from 'zod';

/** A payment ref: a lower-case UUID v4, issued by payment-start. */
export const PaymentRefSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
export type PaymentRef = z.infer<typeof PaymentRefSchema>;

/** What the host sets on the store transaction; both fields equal the payment ref. */
export const StoreBindingSchema = z
  .object({ appAccountToken: PaymentRefSchema, obfuscatedProfileId: PaymentRefSchema })
  .refine((b) => b.appAccountToken === b.obfuscatedProfileId, {
    message: 'appAccountToken and obfuscatedProfileId must both equal the payment ref',
  });
export type StoreBinding = z.infer<typeof StoreBindingSchema>;

/** The store binding for a payment ref. Throws if the ref is not a lower-case UUID v4. */
export function storeBindingFor(paymentRef: string): StoreBinding {
  const ref = PaymentRefSchema.parse(paymentRef);
  return { appAccountToken: ref, obfuscatedProfileId: ref };
}
