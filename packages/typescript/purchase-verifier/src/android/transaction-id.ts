/**
 * The transaction id a Play purchase unlocks with.
 *
 * Core's unlock schema caps `transaction_id` at 1..128 printable ASCII characters, and single use is keyed on it
 * (`partner_transactions/{platform}:{transaction_id}`). Play purchase tokens can be longer, so a token that does not
 * fit is replaced by a deterministic digest: the same purchase always unlocks with the same id, wherever it is
 * verified (hosted verifier, self-host, partner backend).
 */
import { createHash } from 'node:crypto';

/** Core's `transaction_id` / `original_transaction_id` rule: 1..128 printable ASCII characters (space included). */
export const UNLOCK_TRANSACTION_ID_PATTERN = /^[\x20-\x7e]{1,128}$/;

/** Prefix of a derived Play transaction id; the rest is the lower-case hex SHA-256 of the purchase token. */
export const PURCHASE_TOKEN_DIGEST_PREFIX = 'pt-sha256:';

export function isUnlockTransactionId(value: unknown): value is string {
  return typeof value === 'string' && UNLOCK_TRANSACTION_ID_PATTERN.test(value);
}

/** The ids of a Play purchase the transaction id is chosen from (a decoded `originalJson` satisfies it). */
export interface PlayTransactionBinding {
  readonly orderId?: string | undefined;
  readonly purchaseToken: string;
}

/**
 * `orderId` when the purchase has one, else the purchase token; a token that is not a valid unlock id becomes
 * `pt-sha256:` + hex SHA-256 of its UTF-8 bytes (74 characters). An order id is never rewritten: one that is not a
 * valid unlock id is not a Play order id, and the answer is null (the caller refuses the receipt). An empty token is
 * null too.
 */
export function unlockTransactionId(binding: PlayTransactionBinding): string | null {
  const { orderId, purchaseToken } = binding;
  if (orderId !== undefined && orderId !== '') return isUnlockTransactionId(orderId) ? orderId : null;
  if (typeof purchaseToken !== 'string' || purchaseToken === '') return null;
  if (isUnlockTransactionId(purchaseToken)) return purchaseToken;
  return PURCHASE_TOKEN_DIGEST_PREFIX + createHash('sha256').update(purchaseToken, 'utf8').digest('hex');
}
