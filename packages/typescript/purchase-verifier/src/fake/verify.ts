/**
 * Fake (test) receipts: what test hosts and tests buy with. They prove nothing, so a deployment that does
 * not accept test receipts refuses them by their kind alone, before any field of the receipt is read or decoded. Only
 * a test deployment that explicitly accepts test receipts (`parseRuntimeConfig` refuses that in production) reads
 * them; even then their environment is `test`, which a production deployment never allows.
 */
import { FakeReceiptSchema, type FakeReceipt } from '@snap4id-sdk/embed-protocol';
import type { PartnerConfig } from '../config/schema';
import type { DeploymentPolicy } from '../policy/runtime-config';
import { isUnlockTransactionId } from '../android/transaction-id';
import type { PlatformVerifyResult } from '../verify-receipt';

/** Whether this deployment reads fake receipts at all. Both conditions, so a hand-built policy cannot widen it. */
export function acceptsTestReceipts(policy: Pick<DeploymentPolicy, 'deployment' | 'acceptTestReceipts'>): boolean {
  return policy.deployment === 'test' && policy.acceptTestReceipts === true;
}

/**
 * Verifies a fake receipt. The kind gate comes first: without test receipts the answer is `invalid_receipt` and the
 * receipt is not decoded. Then: shape, product (one of the partner's product ids on any platform), binding (account
 * token equals the payment ref, case-insensitively), transaction id within the unlock limits.
 */
export function verifyFakeReceipt(
  receipt: FakeReceipt,
  paymentRef: string,
  config: Pick<PartnerConfig, 'apps'>,
  policy: Pick<DeploymentPolicy, 'deployment' | 'acceptTestReceipts'>,
): PlatformVerifyResult {
  if (!acceptsTestReceipts(policy)) return { ok: false, code: 'invalid_receipt' };

  const parsed = FakeReceiptSchema.safeParse(receipt);
  if (!parsed.success) return { ok: false, code: 'invalid_receipt' };
  const fake = parsed.data;

  const productIds = [...(config.apps.ios?.product_ids ?? []), ...(config.apps.android?.product_ids ?? [])];
  if (!productIds.includes(fake.productId)) return { ok: false, code: 'unknown_product' };

  const bindingToken = fake.accountToken.toLowerCase();
  if (bindingToken !== paymentRef) return { ok: false, code: 'binding_mismatch' };

  if (!isUnlockTransactionId(fake.transactionId)) return { ok: false, code: 'invalid_receipt' };

  return {
    ok: true,
    purchase: {
      platform: 'test',
      productId: fake.productId,
      transactionId: fake.transactionId,
      environment: 'test',
      bindingToken,
    },
  };
}
