/**
 * Stand-in for the purchase verifier's `POST /v1/receipts`: decodes the receipt (no signature check: fake
 * receipts carry `testOnly`, local StoreKit JWS are Xcode-signed), checks binding, product and environment, then
 * unlocks in process through the same decision as the signed Partner API route.
 */
import {
  MoneySchema,
  Platform,
  ReceiptKind,
  ReceiptSchema,
  decodeAppStoreTransaction,
  decodePlayPurchase,
  isReceiptBoundTo,
  receiptBinding,
  type Money,
  type Platform as PlatformType,
  type Receipt,
} from '@snap4id-sdk/embed-protocol';
import { PriceSource } from './jobs';
import { PartnerStatus, findPartner, isPartnerProduct, type PartnerTable } from './partners';
import { Environment, environmentAllowed, type UnlockRequest } from './unlock';

/** Codes the stand-in adds to the unlock decision's own. */
export const ReceiptError = {
  invalidRequest: 'invalid_request',
  invalidReceipt: 'invalid_receipt',
  bindingMismatch: 'binding_mismatch',
  unknownProduct: 'unknown_product',
  environmentNotAllowed: 'environment_not_allowed',
  notFound: 'not_found',
} as const;
export type ReceiptError = (typeof ReceiptError)[keyof typeof ReceiptError];

/** A verifier request: `{ partner_id, job_id, payment_ref, receipt, price? }`. */
export interface VerifierRequest {
  partnerId: string;
  jobId: string;
  paymentRef: string;
  receipt: unknown;
  price?: Money;
}

export type ReceiptCheck =
  { ok: true; jobId: string; unlock: UnlockRequest } | { ok: false; status: 400 | 404; code: ReceiptError };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** Parse the request body; null when it is not the receipt request shape (a missing receipt included). */
export function parseVerifierRequest(raw: string): VerifierRequest | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  const { partner_id: partnerId, job_id: jobId, payment_ref: paymentRef, receipt, price } = data;
  if (!nonEmpty(partnerId) || !nonEmpty(jobId) || !nonEmpty(paymentRef) || receipt === undefined) return null;
  const request: VerifierRequest = { partnerId, jobId, paymentRef, receipt };
  if (price === undefined) return request;
  const money = MoneySchema.safeParse(price);
  return money.success ? { ...request, price: money.data } : null;
}

const PLATFORM_OF_KIND: Record<Receipt['kind'], PlatformType> = {
  [ReceiptKind.fake]: Platform.test,
  [ReceiptKind.appStore]: Platform.ios,
  [ReceiptKind.play]: Platform.android,
};

/** Play `purchaseType` of a license-tester purchase. */
const PLAY_TEST_PURCHASE = 0;

/**
 * The receipt's environment: `test` for fake receipts, the JWS `environment` lower-cased for the App Store (`xcode`,
 * `sandbox`, `production`; absent ⇒ `unknown`, which no allow-list holds), `sandbox` for Play license-tester
 * purchases (`purchaseType` 0) and `production` for other Play purchases.
 */
function environmentOf(receipt: Receipt): string {
  switch (receipt.kind) {
    case ReceiptKind.fake:
      return Environment.test;
    case ReceiptKind.appStore: {
      const env = decodeAppStoreTransaction(receipt.jws).environment;
      return typeof env === 'string' && env ? env.toLowerCase() : 'unknown';
    }
    case ReceiptKind.play: {
      decodePlayPurchase(receipt.originalJson); // throws on undecodable data
      // `purchaseType` is not part of the package's Play schema (it is dropped by its transform): read it raw.
      const raw = JSON.parse(receipt.originalJson) as { purchaseType?: unknown };
      return raw.purchaseType === PLAY_TEST_PURCHASE ? Environment.sandbox : Environment.production;
    }
  }
}

/** Minor-unit digits of an ISO 4217 currency; undefined for a code the runtime does not know. */
function minorDigits(currency: string): number | undefined {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
  } catch {
    return undefined;
  }
}

/** The price inside a StoreKit 2 JWS (`price` in milli-units, `currency`), as Money; undefined when absent. */
function storePriceOf(receipt: Receipt): Money | undefined {
  if (receipt.kind !== ReceiptKind.appStore) return undefined;
  const { price, currency } = decodeAppStoreTransaction(receipt.jws);
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) return undefined;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return undefined;
  const digits = minorDigits(currency);
  if (digits === undefined) return undefined;
  return { amount_minor: Math.round((price * 10 ** digits) / 1000), currency };
}

/** StoreKit's `originalTransactionId` (a string or a number in the JWS); undefined for other receipts. */
function originalTransactionIdOf(receipt: Receipt): string | undefined {
  if (receipt.kind !== ReceiptKind.appStore) return undefined;
  const value = decodeAppStoreTransaction(receipt.jws).originalTransactionId;
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

/**
 * The verifier's own checks, in the verifier's order: partner (a verifier-mode partner of the table, else `404 not_found`),
 * receipt schema and decoding (`invalid_receipt`), binding to the request's payment ref (`binding_mismatch`), product
 * (`unknown_product`), environment (`environment_not_allowed`). On success, the unlock request to decide on, with
 * the price: the JWS price (`store`) when present, else the host-reported one (`host`), else none.
 */
export function checkReceipt(
  request: VerifierRequest,
  partners: PartnerTable,
  allowedEnvironments: readonly string[],
): ReceiptCheck {
  const partner = findPartner(partners, request.partnerId);
  if (!partner || partner.status !== PartnerStatus.active || partner.trustMode !== 'verifier') {
    return { ok: false, status: 404, code: ReceiptError.notFound };
  }
  const parsed = ReceiptSchema.safeParse(request.receipt);
  if (!parsed.success) return { ok: false, status: 400, code: ReceiptError.invalidReceipt };
  const receipt = parsed.data;
  let binding: ReturnType<typeof receiptBinding>;
  let originalTransactionId: string | undefined;
  let environment: string;
  let storePrice: Money | undefined;
  try {
    binding = receiptBinding(receipt);
    originalTransactionId = originalTransactionIdOf(receipt);
    environment = environmentOf(receipt);
    storePrice = storePriceOf(receipt);
  } catch {
    return { ok: false, status: 400, code: ReceiptError.invalidReceipt };
  }
  if (!isReceiptBoundTo(receipt, request.paymentRef)) {
    return { ok: false, status: 400, code: ReceiptError.bindingMismatch };
  }
  const platform = PLATFORM_OF_KIND[receipt.kind];
  if (!isPartnerProduct(partner, platform, binding.productId)) {
    return { ok: false, status: 400, code: ReceiptError.unknownProduct };
  }
  if (!environmentAllowed(environment, platform, allowedEnvironments)) {
    return { ok: false, status: 400, code: ReceiptError.environmentNotAllowed };
  }
  const price = storePrice
    ? { price: storePrice, priceSource: PriceSource.store }
    : request.price
      ? { price: request.price, priceSource: PriceSource.host }
      : {};
  return {
    ok: true,
    jobId: request.jobId,
    unlock: {
      paymentRef: request.paymentRef,
      platform,
      productId: binding.productId,
      transactionId: binding.transactionId,
      ...(originalTransactionId ? { originalTransactionId } : {}),
      environment,
      ...price,
    },
  };
}
