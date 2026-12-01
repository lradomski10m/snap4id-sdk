/**
 * Google Play receipt verification.
 *
 * The signature is checked first, over the exact `originalJson` the host handed over (its UTF-8 bytes, never a
 * re-serialisation), with the partner's Play licensing key. Only a verified `originalJson` is decoded. Then, in order:
 * package name, purchase state, product, binding, transaction id, environment mapping. Whether the mapped
 * environment may unlock is `verifyReceipt`'s step, after this one.
 */
import { constants, verify as verifySignature, type KeyObject } from 'node:crypto';
import { decodePlayPurchase, type PlayPurchase, type PlayReceipt } from '@snap4id-sdk/embed-protocol';
import type { PartnerConfig } from '../config/schema';
import { playEnvironment } from '../policy/environment';
import type { PlatformVerifyResult } from '../verify-receipt';
import { unlockTransactionId } from './transaction-id';

/** Strict base64 (padded, no whitespace): `Buffer.from(…, 'base64')` would silently skip anything else. */
const STRICT_BASE64 = /^(?:[A-Za-z0-9+/]{4})+$|^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)$/;

const refuse = (code: Extract<PlatformVerifyResult, { ok: false }>['code']): PlatformVerifyResult => ({
  ok: false,
  code,
});

/** RSA PKCS #1 v1.5 SHA-1 over the exact bytes of `originalJson`. False, never a throw, on any malformed input. */
export function isPlaySignatureValid(originalJson: string, signature: string, publicKey: KeyObject): boolean {
  if (publicKey.asymmetricKeyType !== 'rsa') return false;
  if (typeof originalJson !== 'string' || typeof signature !== 'string' || !STRICT_BASE64.test(signature)) {
    return false;
  }
  try {
    return verifySignature(
      'RSA-SHA1',
      Buffer.from(originalJson, 'utf8'),
      { key: publicKey, padding: constants.RSA_PKCS1_PADDING },
      Buffer.from(signature, 'base64'),
    );
  } catch {
    return false;
  }
}

/**
 * Verifies a Play receipt for a payment ref against the partner's Android app. Answers the verified purchase, or the
 * code of the first failing check. A partner without an Android app refuses every Play receipt (`invalid_receipt`).
 */
export function verifyPlayReceipt(
  receipt: PlayReceipt,
  paymentRef: string,
  config: Pick<PartnerConfig, 'apps' | 'playPublicKey'>,
): PlatformVerifyResult {
  const app = config.apps.android;
  const key = config.playPublicKey;
  if (!app || !key) return refuse('invalid_receipt');

  if (!isPlaySignatureValid(receipt.originalJson, receipt.signature, key)) return refuse('invalid_receipt');

  let purchase: PlayPurchase;
  try {
    purchase = decodePlayPurchase(receipt.originalJson);
  } catch {
    return refuse('invalid_receipt');
  }

  if (purchase.packageName !== app.package_name) return refuse('invalid_receipt');
  // 0 purchased; 1 cancelled, 2 pending. Absent is not a Play Billing purchase.
  if (purchase.purchaseState !== 0) return refuse('invalid_receipt');
  if (!app.product_ids.includes(purchase.productId)) return refuse('unknown_product');

  const bindingToken =
    typeof purchase.obfuscatedProfileId === 'string' && purchase.obfuscatedProfileId !== ''
      ? purchase.obfuscatedProfileId.toLowerCase()
      : null;
  if (bindingToken === null || bindingToken !== paymentRef) return refuse('binding_mismatch');

  const transactionId = unlockTransactionId(purchase);
  if (transactionId === null) return refuse('invalid_receipt');

  // `purchaseType` is not in the embed protocol's decoded fields; the loose schema keeps it.
  const environment = playEnvironment((purchase as Readonly<Record<string, unknown>>)['purchaseType']);
  if (environment === null) return refuse('invalid_receipt');

  return {
    ok: true,
    purchase: {
      platform: 'android',
      productId: purchase.productId,
      transactionId,
      environment,
      bindingToken,
    },
  };
}
