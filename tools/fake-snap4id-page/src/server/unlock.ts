/**
 * The unlock decision, shared by the signed
 * Partner API route and the in-process verifier stand-in. Pure: the caller persists the outcome's writes.
 */
import { Platform, Surface, type Money, type AppPlatform } from '@snap4id-sdk/embed-protocol';
import { validateRequest, type components, type operations } from '@snap4id-sdk/partner-api/contract';
import {
  JobStatus,
  LedgerOutcome,
  PriceSource,
  ledgerKey,
  type HostPaymentData,
  type LedgerEntry,
  type PriceSource as PriceSourceType,
  type StorePaymentData,
  type WebPaymentData,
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
  invalidPlatform: 'invalid_platform',
  paymentRefMismatch: 'payment_ref_mismatch',
  unknownProduct: 'unknown_product',
  environmentNotAllowed: 'environment_not_allowed',
  transactionAlreadyUsed: 'transaction_already_used',
  alreadyPaid: 'already_paid',
  jobNotPayable: 'job_not_payable',
} as const satisfies Record<string, ContractUnlockErrorCode>;
export type UnlockError = (typeof UnlockError)[keyof typeof UnlockError];

/** The unlock body, camel-cased. `transactionId` of a website is the partner's own grant id. */
export type UnlockRequest = {
  paymentRef: string;
  transactionId: string;
  environment: string;
  price?: Money;
  priceSource?: PriceSourceType;
} & ({ platform: AppPlatform; productId: string; originalTransactionId?: string } | { platform: typeof Platform.web });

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
  const common = {
    // The contract accepts either case; issued refs are lower case.
    paymentRef: body.payment_ref.toLowerCase(),
    transactionId: body.transaction_id,
    environment: body.environment,
    ...(body.price !== undefined && body.price_source !== undefined
      ? { price: body.price, priceSource: body.price_source }
      : {}),
  };
  if (body.platform === 'web') return { ...common, platform: body.platform };
  return {
    ...common,
    platform: body.platform,
    productId: body.product_id,
    ...(body.original_transaction_id !== undefined ? { originalTransactionId: body.original_transaction_id } : {}),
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
export function environmentAllowed(environment: string, platform: Platform, allowed: readonly string[]): boolean {
  if (!allowed.includes(environment)) return false;
  if ((environment === Environment.test) !== (platform === Platform.test)) return false;
  return environment !== Environment.xcode || platform === Platform.ios;
}

/**
 * The unlock order after step 1 (signing and body schema, the caller's): job and owner, payment ref, platform against the
 * job's surface, repeat of a paid unlock, product (apps), environment, already paid, payable, single use.
 *
 * A website's grant that pays nothing is left without a record, so it can be used again. Snap4ID also has to repair
 * claims that a slow or crashed request left behind; here a claim is only ever written together with its payment, so
 * there are none.
 */
export function decideUnlock(input: UnlockDecisionInput): UnlockOutcome {
  const { job, request } = input;
  // 2. Same answer for a missing job and another partner's job (no existence oracle).
  if (!job || job.partnerId !== input.partnerId) return refuse(404, UnlockError.notFound);
  const partner = findPartner(input.partners, job.partnerId);
  if (!partner) return refuse(404, UnlockError.notFound);
  // 3. The ref must have been issued for this job (any of its refs, not only the latest).
  if (!job.paymentRefs.includes(request.paymentRef)) return refuse(400, UnlockError.paymentRefMismatch);
  // A website's job takes `web` only, an app's job anything else.
  if ((request.platform === Platform.web) !== (job.surface === Surface.web)) {
    return refuse(400, UnlockError.invalidPlatform);
  }
  const key = ledgerKey(request.platform, request.transactionId, job.partnerId);
  const recorded = input.transaction(key);
  const body = { job_id: job.jobId, status: 'paid' as const, order_code: job.orderCode };
  const data = job.payment?.provider === 'host' ? job.payment.data : undefined;
  // 3a. A retry of an unlock that already paid this job (same transaction, same platform) gets the same 200,
  // even if the partner's products or the environment gate changed since. It writes nothing and passes step 3.
  if (
    job.status === JobStatus.paid &&
    data?.transaction_id === request.transactionId &&
    data.unlock_platform === request.platform
  ) {
    return { ok: true, body };
  }
  // 4. The partner's product for the platform; a website sells none.
  if (request.platform !== Platform.web && !isPartnerProduct(partner, request.platform, request.productId)) {
    return refuse(400, UnlockError.unknownProduct);
  }
  // 5. Environment allow-list and platform consistency.
  if (!environmentAllowed(request.environment, request.platform, input.allowedEnvironments)) {
    return refuse(400, UnlockError.environmentNotAllowed);
  }
  // 6. Already paid (by another transaction, the same one having answered above): refused.
  if (job.status === JobStatus.paid) {
    if (recorded && recorded.jobId !== job.jobId) return refuse(409, UnlockError.transactionAlreadyUsed);
    if (request.platform === Platform.web) return refuse(409, UnlockError.alreadyPaid);
    return {
      ok: false,
      status: 409,
      code: UnlockError.alreadyPaid,
      write: { key, entry: { jobId: job.jobId, outcome: LedgerOutcome.alreadyPaid } },
    };
  }
  if (job.status !== JobStatus.payment || job.payment?.provider !== 'host') {
    return refuse(409, UnlockError.jobNotPayable);
  }
  // 7. Single use across jobs.
  if (recorded && recorded.jobId !== job.jobId) return refuse(409, UnlockError.transactionAlreadyUsed);
  // 8. Pay. The unlock record goes to `payment.data`; the job's pricing is untouched.
  const record = {
    transaction_id: request.transactionId,
    environment: request.environment,
    ...(request.price && request.priceSource ? { store_price: request.price, price_source: request.priceSource } : {}),
    unlock_payment_ref: request.paymentRef,
    unlocked_by_key_id: input.keyId,
    unlocked_at: new Date(input.now).toISOString(),
  };
  const stored = job.payment.data;
  // The platform check above matched the request to the job, so both are of the same surface.
  const paidData: HostPaymentData =
    request.platform === Platform.web
      ? { ...(stored as WebPaymentData), ...record, unlock_platform: request.platform }
      : {
          ...(stored as StorePaymentData),
          ...record,
          unlock_platform: request.platform,
          unlock_product_id: request.productId,
          ...(request.originalTransactionId ? { original_transaction_id: request.originalTransactionId } : {}),
        };
  const paid: StoredJob = { ...job, status: JobStatus.paid, payment: { ...job.payment, data: paidData } };
  return { ok: true, body, write: { job: paid, key, entry: { jobId: job.jobId, outcome: LedgerOutcome.unlocked } } };
}
