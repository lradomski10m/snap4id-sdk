/**
 * `verifyReceipt`: offline receipt verification. Dispatches by receipt kind to the platform
 * verifier, then checks the verified environment against the partner configuration and the deployment. No
 * network; the unlock is `verifyAndUnlock`'s.
 *
 * Every platform verifier runs its checks in the spec's order and stops at the first failure; the environment
 * allowance is always the last check, so it lives here, once.
 */
import type { Money, Receipt } from '@snap4id-sdk/embed-protocol';
import { verifyPlayReceipt } from './android/verify';
import type { ReceiptRefusalCode } from './codes';
import type { PartnerConfig, ReceiptEnvironment } from './config/schema';
import { verifyFakeReceipt } from './fake/verify';
import { verifyAppStoreReceipt } from './ios/verify';
import { isEnvironmentAllowed } from './policy/environment';
import type { DeploymentPolicy } from './policy/runtime-config';
import type { VerificationRequest } from './request';

/** What a receipt proved. Never holds the receipt itself. */
export interface VerifiedPurchase {
  readonly platform: 'ios' | 'android' | 'test';
  readonly productId: string;
  /** The unlock `transaction_id`: within core's limits (Play: `unlockTransactionId`). */
  readonly transactionId: string;
  /** iOS only, when the payload has one. */
  readonly originalTransactionId?: string;
  /** After the environment mapping. */
  readonly environment: ReceiptEnvironment;
  /** iOS only, when the signed price converts exactly. */
  readonly storePrice?: Money;
  /** The payment ref the purchase is bound to, lower-cased (equals the request's `payment_ref`). */
  readonly bindingToken: string;
}

export type VerifyResult = { ok: true; purchase: VerifiedPurchase } | { ok: false; code: ReceiptRefusalCode };

/** A platform verifier's answer: every code but `environment_not_allowed`, which only `verifyReceipt` gives. */
export type PlatformVerifyResult =
  | { ok: true; purchase: VerifiedPurchase }
  | { ok: false; code: Exclude<ReceiptRefusalCode, 'environment_not_allowed'> };

export interface VerifyReceiptOptions {
  readonly config: PartnerConfig;
  readonly policy: DeploymentPolicy;
  readonly now: () => Date;
  /** App Store chain anchors (DER). Default: `[APPLE_ROOT_CA_G3]`. */
  readonly trustAnchors?: readonly Uint8Array[];
}

export type VerifyReceiptInput = Pick<VerificationRequest, 'receipt' | 'payment_ref'>;

async function verifyByKind(
  receipt: Receipt,
  paymentRef: string,
  options: VerifyReceiptOptions,
): Promise<PlatformVerifyResult> {
  switch (receipt.kind) {
    case 'fake':
      return verifyFakeReceipt(receipt, paymentRef, options.config, options.policy);
    case 'play':
      return verifyPlayReceipt(receipt, paymentRef, options.config);
    case 'app-store':
      return verifyAppStoreReceipt(receipt, paymentRef, options);
    default:
      // A kind outside embed protocol 1.0: a caller that skipped the request schema.
      return { ok: false, code: 'invalid_receipt' };
  }
}

/**
 * Verifies a receipt for a payment ref against a partner's configuration and the deployment policy. Answers the
 * verified purchase, or the code of the first failing check. Never throws for anything in the receipt.
 */
export async function verifyReceipt(input: VerifyReceiptInput, options: VerifyReceiptOptions): Promise<VerifyResult> {
  let result: PlatformVerifyResult;
  try {
    result = await verifyByKind(input.receipt, input.payment_ref, options);
  } catch {
    // A platform verifier answers codes, it does not throw; anything thrown on receipt data refuses the receipt.
    return { ok: false, code: 'invalid_receipt' };
  }
  if (!result.ok) return result;
  if (!isEnvironmentAllowed(result.purchase.environment, options.config, options.policy, options.now())) {
    return { ok: false, code: 'environment_not_allowed' };
  }
  return result;
}
