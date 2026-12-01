/**
 * The body of `POST …/v1/receipts`. Built from the embed protocol's declarations
 * only: this package declares no receipt, money or identifier shape of its own. Unknown top-level fields are
 * ignored (stripped), so the page can add fields without breaking older verifiers.
 */
import { JOB_ID_PATTERN, MoneySchema, PaymentRefSchema, ReceiptSchema } from '@snap4id-sdk/embed-protocol';
import { z } from 'zod';
import { PARTNER_ID_PATTERN } from './config/schema';

export const VerificationRequestSchema = z
  .object({
    partner_id: z.string().regex(PARTNER_ID_PATTERN),
    job_id: z.string().regex(JOB_ID_PATTERN),
    payment_ref: PaymentRefSchema,
    receipt: ReceiptSchema,
    price: MoneySchema.optional().meta({ description: 'Host-reported price; the signed store price wins.' }),
  })
  .meta({ description: 'Purchase verifier request body.' });

export type VerificationRequest = z.infer<typeof VerificationRequestSchema>;
