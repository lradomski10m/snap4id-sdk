/**
 * The unlock decision, shared by the signed
 * Partner API route and the in-process verifier stand-in. Pure: the caller persists the outcome's writes.
 */
import { Platform, type Money, type Platform as PlatformType } from '@snap4id-sdk/embed-protocol';
import { validateRequest, type components, type operations } from '@snap4id-sdk/partner-api/contract';
import {
  JobStatus,
  LedgerOutcome,
  PriceSource,
  ledgerKey,
  type LedgerEntry,
  type PriceSource as PriceSourceType,
  type StoredJob,
} from './jobs';
import { findPartner, isPartnerProduct, type PartnerTable } from './partners';

type ContractUnlockRequest = components['schemas']['UnlockRequest'];
type ContractUnlockErrorCode = {
  [S in 400 | 401 | 404 | 409]: operations['unlockJob']['responses'][S]['content']['application/json']['error']['code'];
}[400 | 401 | 404 | 409];

export const Environment = { production: 'production', sandbox: 'sandbox', xcode: 'xcode', test: 'test' } as const;
export const DEFAULT_ALLOWED_ENVIRONMENTS: readonly string[] = Object.values(Environment);

/** Error codes of the unlock route and of the verifier stand-in: the contract's, by name. */
export const UnlockError = {
  unauthorized: 'unauthorized',
  invalidRequest: 'invalid_request',
  notFound: 'not_found',
  paymentRefMismatch: 'payment_ref_mismatch',
  unknownProduct: 'unknown_product',
  environmentNotAllowed: 'environment_not_allowed',
  transactionAlreadyUsed: 'transaction_already_used',
  alreadyPaid: 'already_paid',
  jobNotPayable: 'job_not_payable',
} as const satisfies Record<string, ContractUnlockErrorCode>;
export type UnlockError = (typeof UnlockError)[keyof typeof UnlockError];

/** The C§2.4 unlock body, camel-cased. */
export interface UnlockRequest {
  paymentRef: string;
  platform: PlatformType;
  productId: string;
  transactionId: string;
  originalTransactionId?: string;
  environment: string;
  price?: Money;
  priceSource?: PriceSourceType;
}

/**
 * Parse a Partner API unlock body with the contract's own request schema (`partner-api/contract`, no local shape checks), then
 * camel-case it. `receipt?` is accepted and unused. Null when the body is not valid JSON or fails the schema.
 */
export function parseUnlockBody(raw: string): UnlockRequest | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!validateRequest('unlockJob', data).ok) return null;
  const body = data as ContractUnlockRequest;
  return {
    // The contract accepts either case; issued refs are lower case.
    paymentRef: body.payment_ref.toLowerCase(),
    platform: body.platform,
    productId: body.product_id,
    transactionId: body.transaction_id,
    environment: body.environment,
    ...(body.original_transaction_id !== undefined ? { originalTransactionId: body.original_transaction_id } : {}),
    ...(body.price !== undefined && body.price_source !== undefined
      ? { price: body.price, priceSource: body.price_source }
      : {}),
  };
}

export interface UnlockDecisionInput {
  /** The authenticated caller's partner id (`x-partner-id`, or the verifier request's `partner_id`). */
  partnerId: string;
  /** The key that authorised the unlock (recorded as `unlocked_by_key_id`). */
  keyId: string;
  job: StoredJob | undefined;
  request: UnlockRequest;
  partners: PartnerTable;
  allowedEnvironments: readonly string[];
  transaction: (key: string) => LedgerEntry | undefined;
  now: number;
}

export type UnlockOutcome =
  | {
      ok: true;
      body: { job_id: string; status: 'paid'; order_code: string };
      /** Writes for the caller: the paid job and its ledger entry, absent on an idempotent repeat. */
      write?: { job: StoredJob; key: string; entry: LedgerEntry };
    }
  | {
      ok: false;
      status: 400 | 404 | 409;
      code: UnlockError;
      /** Ledger write for a refused transaction (`already_paid`). */
      write?: { key: string; entry: LedgerEntry };
    };

const refuse = (status: 400 | 404 | 409, code: UnlockError): UnlockOutcome => ({ ok: false, status, code });

/** True when the environment is allowed and consistent with the platform (`test` ↔ `test`, `xcode` only on iOS). */
export function environmentAllowed(environment: string, platform: PlatformType, allowed: readonly string[]): boolean {
  if (!allowed.includes(environment)) return false;
  if ((environment === Environment.test) !== (platform === Platform.test)) return false;
  return environment !== Environment.xcode || platform === Platform.ios;
}

/** Steps 2–8 of the unlock order (the idempotent repeat sits right after the ref check); step 1 (signing, body schema) is the caller's. */
export function decideUnlock(input: UnlockDecisionInput): UnlockOutcome {
  const { job, request } = input;
  // 2. Same answer for a missing job and another partner's job (no existence oracle).
  if (!job || job.partnerId !== input.partnerId) return refuse(404, UnlockError.notFound);
  const partner = findPartner(input.partners, job.partnerId);
  if (!partner) return refuse(404, UnlockError.notFound);
  // 3. The ref must have been issued for this job (any of its refs, not only the latest).
  if (!job.paymentRefs.includes(request.paymentRef)) return refuse(400, UnlockError.paymentRefMismatch);
  const key = ledgerKey(request.platform, request.transactionId);
  const recorded = input.transaction(key);
  const body = { job_id: job.jobId, status: 'paid' as const, order_code: job.orderCode };
  const data = job.payment?.data;
  // 3a. A retry of an unlock that already paid this job (same transaction, same platform) gets the same 200,
  // even if the partner's products or the environment gate changed since. It writes nothing and passes step 3.
  if (
    job.status === JobStatus.paid &&
    data?.transaction_id === request.transactionId &&
    data.unlock_platform === request.platform
  ) {
    return { ok: true, body };
  }
  // 4. The partner's product for the platform.
  if (!isPartnerProduct(partner, request.platform, request.productId)) return refuse(400, UnlockError.unknownProduct);
  // 5. Environment allow-list and platform consistency.
  if (!environmentAllowed(request.environment, request.platform, input.allowedEnvironments)) {
    return refuse(400, UnlockError.environmentNotAllowed);
  }
  // 6. Already paid (by another transaction, the same one having answered above): refused.
  if (job.status === JobStatus.paid) {
    if (recorded && recorded.jobId !== job.jobId) return refuse(409, UnlockError.transactionAlreadyUsed);
    return {
      ok: false,
      status: 409,
      code: UnlockError.alreadyPaid,
      write: { key, entry: { jobId: job.jobId, outcome: LedgerOutcome.alreadyPaid } },
    };
  }
  if (job.status !== JobStatus.payment || !job.payment) return refuse(409, UnlockError.jobNotPayable);
  // 7. Single use across jobs.
  if (recorded && recorded.jobId !== job.jobId) return refuse(409, UnlockError.transactionAlreadyUsed);
  // 8. Pay. The unlock record goes to `payment.data`; the job's pricing is untouched.
  const paid: StoredJob = {
    ...job,
    status: JobStatus.paid,
    payment: {
      ...job.payment,
      data: {
        ...job.payment.data,
        unlock_platform: request.platform,
        unlock_product_id: request.productId,
        transaction_id: request.transactionId,
        ...(request.originalTransactionId ? { original_transaction_id: request.originalTransactionId } : {}),
        environment: request.environment,
        ...(request.price && request.priceSource
          ? { store_price: request.price, price_source: request.priceSource }
          : {}),
        unlock_payment_ref: request.paymentRef,
        unlocked_by_key_id: input.keyId,
        unlocked_at: new Date(input.now).toISOString(),
      },
    },
  };
  return { ok: true, body, write: { job: paid, key, entry: { jobId: job.jobId, outcome: LedgerOutcome.unlocked } } };
}
