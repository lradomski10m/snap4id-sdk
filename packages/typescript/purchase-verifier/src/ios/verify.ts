/**
 * App Store receipt verification.
 *
 * 1. Parse the compact JWS; `alg` must be `ES256`.
 * 2. Apple path: `x5c` is a chain to a pinned anchor (`checkAppleChain`); the signature verifies with its leaf key.
 *    Xcode path (only when the deployment accepts test receipts): the Apple chain failed, and the signature
 *    verifies with the `x5c` leaf key alone. Anything else: `invalid_receipt`.
 * 3. Only now is the payload decoded. Its shape, its `environment` (unknown → `invalid_receipt`; the Xcode path
 *    additionally requires `Xcode` / `LocalTesting`, so a non-Apple JWS claiming `Production` or `Sandbox` is always
 *    refused) and, on the Apple path, the chain's validity at the signed `signedDate`.
 * 4. In order: bundle id (`invalid_receipt`), revocation (`invalid_receipt`), product (`unknown_product`),
 *    `appAccountToken` = payment ref (`binding_mismatch`), transaction ids within unlock's limits (`invalid_receipt`).
 *    The environment allowance, the last step, is `verifyReceipt`'s (after every platform verifier).
 */
import type { AppStoreReceipt } from '@snap4id-sdk/embed-protocol';
import { z } from 'zod';
import type { PartnerConfig, ReceiptEnvironment } from '../config/schema';
import { isUnlockTransactionId } from '../android/transaction-id';
import { appStoreEnvironment } from '../policy/environment';
import type { DeploymentPolicy } from '../policy/runtime-config';
import { appStorePriceToMoney } from '../price/choose';
import type { PlatformVerifyResult, VerifiedPurchase } from '../verify-receipt';
import { defaultTrustAnchors } from './apple-root';
import { checkAppleChain, isChainValidAt, parseX5c } from './chain';
import { decodeJsonPayload, JWS_ALGORITHM, parseCompactJws, verifyEs256 } from './jws';

const epochMillis = z.number().int().nonnegative();

/**
 * The fields of a StoreKit 2 signed transaction this verifier reads (App Store Server API `JWSTransactionDecodedPayload`).
 * Other fields are ignored. Read only from a payload whose signature verified.
 */
export const AppStoreSignedTransactionSchema = z.looseObject({
  transactionId: z.string().min(1),
  originalTransactionId: z.string().min(1).optional(),
  bundleId: z.string().min(1),
  productId: z.string().min(1),
  appAccountToken: z.string().min(1).optional(),
  environment: z.string(),
  signedDate: epochMillis,
  revocationDate: epochMillis.optional(),
  /** Milliunits of `currency`. */
  price: z.number().optional(),
  currency: z.string().optional(),
});
export type AppStoreSignedTransaction = z.infer<typeof AppStoreSignedTransactionSchema>;

/** Parses a decoded payload; null when a read field is missing or of the wrong type. */
export function parseSignedTransaction(payload: unknown): AppStoreSignedTransaction | null {
  const parsed = AppStoreSignedTransactionSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}

/** What `verifyAppStoreReceipt` needs (a subset of `VerifyReceiptOptions`). */
export interface AppStoreVerifyOptions {
  readonly config: Pick<PartnerConfig, 'apps'>;
  readonly policy: DeploymentPolicy;
  /** Chain anchors (DER). Default: `[APPLE_ROOT_CA_G3]`. Only tests pass anything else. */
  readonly trustAnchors?: readonly Uint8Array[];
}

type Refusal = Extract<PlatformVerifyResult, { ok: false }>;
const refuse = (code: Refusal['code']): Refusal => ({ ok: false, code });
const INVALID = refuse('invalid_receipt');

/** Xcode StoreKit testing environments. */
const XCODE_ENVIRONMENTS: ReadonlySet<string> = new Set(['Xcode', 'LocalTesting']);

/**
 * Authenticates the JWS and returns its payload with the environment it may claim. Null when neither the Apple path
 * nor (if allowed) the Xcode path authenticates it.
 */
function authenticate(
  jws: string,
  options: AppStoreVerifyOptions,
): { transaction: AppStoreSignedTransaction; environment: Exclude<ReceiptEnvironment, 'test'> } | null {
  const parsed = parseCompactJws(jws);
  if (!parsed || parsed.header.alg !== JWS_ALGORITHM) return null;

  const chain = checkAppleChain(parsed.x5c, options.trustAnchors ?? defaultTrustAnchors());
  if (chain) {
    if (!verifyEs256(parsed, chain.leaf.publicKey)) return null;
    const transaction = parseSignedTransaction(decodeJsonPayload(parsed));
    if (!transaction) return null;
    if (!isChainValidAt(chain, new Date(transaction.signedDate))) return null;
    const environment = appStoreEnvironment(transaction.environment);
    return environment ? { transaction, environment } : null;
  }

  // The Xcode path exists only in a deployment that accepts test receipts (never in production).
  if (!options.policy.acceptTestReceipts || options.policy.deployment !== 'test') return null;
  const leaf = parseX5c(parsed.x5c.slice(0, 1))?.[0];
  if (!leaf || !verifyEs256(parsed, leaf.publicKey)) return null;
  const transaction = parseSignedTransaction(decodeJsonPayload(parsed));
  if (!transaction || !XCODE_ENVIRONMENTS.has(transaction.environment)) return null;
  return { transaction, environment: 'xcode' };
}

/**
 * Verifies an App Store receipt for a payment ref against the partner's iOS app. Answers the verified purchase, or
 * the code of the first failing check. A partner without an iOS app refuses every App Store receipt
 * (`invalid_receipt`). Never throws for anything in the receipt.
 */
export function verifyAppStoreReceipt(
  receipt: AppStoreReceipt,
  paymentRef: string,
  options: AppStoreVerifyOptions,
): PlatformVerifyResult {
  const app = options.config.apps.ios;
  if (!app) return INVALID;

  const authenticated = authenticate(receipt.jws, options);
  if (!authenticated) return INVALID;
  const { transaction, environment } = authenticated;

  if (transaction.bundleId !== app.bundle_id) return INVALID;
  if (transaction.revocationDate !== undefined) return INVALID;
  if (!app.product_ids.includes(transaction.productId)) return refuse('unknown_product');
  const bindingToken = transaction.appAccountToken?.toLowerCase();
  if (bindingToken === undefined || bindingToken !== paymentRef.toLowerCase()) return refuse('binding_mismatch');
  // Core's unlock limits on `transaction_id` / `original_transaction_id` (Partner API OpenAPI).
  if (!isUnlockTransactionId(transaction.transactionId)) return INVALID;
  if (transaction.originalTransactionId !== undefined && !isUnlockTransactionId(transaction.originalTransactionId)) {
    return INVALID;
  }

  const storePrice = appStorePriceToMoney(transaction.price, transaction.currency);
  const purchase: VerifiedPurchase = {
    platform: 'ios',
    productId: transaction.productId,
    transactionId: transaction.transactionId,
    ...(transaction.originalTransactionId !== undefined
      ? { originalTransactionId: transaction.originalTransactionId }
      : {}),
    environment,
    ...(storePrice ? { storePrice } : {}),
    bindingToken,
  };
  return { ok: true, purchase };
}
