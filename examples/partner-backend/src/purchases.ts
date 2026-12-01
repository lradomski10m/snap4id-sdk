/**
 * `POST /purchases` (backend trust mode): the app's `onVerifyPurchase` lands here.
 *
 * 1. Check the receipt yourself, offline (`verifyReceipt`: store signature, product, binding to the payment ref,
 *    environment). Nothing is sent to Snap4ID for a receipt that does not verify.
 * 2. Pick the price to report (the signed store price wins over the one the app reported).
 * 3. Unlock the job with your signed Partner API call.
 *
 * If your user authentication belongs anywhere, it is before step 1 (is this your user, and may they buy for this job).
 */
import { JOB_ID_PATTERN, MoneySchema, PaymentRefSchema, ReceiptSchema } from '@snap4id-sdk/embed-protocol';
import { isPartnerApiError } from '@snap4id-sdk/partner-api';
import { choosePrice, verifyReceipt } from '@snap4id-sdk/purchase-verifier';
import type { Deps, Reply } from './context';
import type { StoredUnlock } from './state';

const UNLOCK_TIMEOUT_MS = 12_000;

/** Why an unlock did not unlock: `status` / `code` are the route's answer; `retry` keeps the purchase for recovery. */
export type UnlockOutcome =
  | { kind: 'unlocked'; orderCode: string }
  | { kind: 'already_paid' | 'retry' | 'refused'; status: number; code: string; requestId?: string | undefined };

const REFUSED_STATUS: Record<string, number> = {
  transaction_already_used: 409,
  job_not_payable: 409,
  payment_ref_mismatch: 400,
  unknown_product: 400,
  environment_not_allowed: 400,
  invalid_request: 400,
  not_found: 404,
};
const RETRYABLE = ['server_error', 'timeout', 'network', 'aborted'];

/** Sends the unlock and maps every Partner API failure the same way for the route and for recovery. */
export async function sendUnlock(deps: Deps, jobId: string, unlock: StoredUnlock): Promise<UnlockOutcome> {
  try {
    const answer = await deps.client.unlock(jobId, unlock, { signal: AbortSignal.timeout(UNLOCK_TIMEOUT_MS) });
    return { kind: 'unlocked', orderCode: answer.order_code };
  } catch (error) {
    if (!isPartnerApiError(error)) throw error;
    const { code, requestId } = error;
    if (code === 'already_paid') return { kind: 'already_paid', status: 409, code, requestId };
    const status = REFUSED_STATUS[code];
    if (status !== undefined) return { kind: 'refused', status, code, requestId };
    if (RETRYABLE.includes(code)) return { kind: 'retry', status: 502, code: 'unlock_failed', requestId };
    // unauthorized, an answer outside the contract, bad arguments: a configuration problem, not worth keeping.
    deps.log('error', 'unlock failed (check the key, the key id and the partner id)', { jobId, code, requestId });
    return { kind: 'refused', status: 502, code: 'unlock_failed', requestId };
  }
}

/** Moves a purchase to `unlocked` and records its job for the file copy (also used by recovery). */
export function markUnlocked(deps: Deps, transactionId: string, orderCode: string): Promise<void> {
  return deps.state.update((data) => {
    const purchase = data.purchases[transactionId];
    if (!purchase) return;
    const updatedAt = deps.now().toISOString();
    data.purchases[transactionId] = { ...purchase, state: 'unlocked', orderCode, updatedAt };
    data.jobs[purchase.jobId] ??= {
      jobId: purchase.jobId,
      orderCode,
      state: 'paid_pending_files',
      files: [],
      updatedAt,
    };
  });
}

/** The charge Snap4ID refused to attach to a paid job: record it once so your refund process can act. */
export async function markRefundDue(deps: Deps, transactionId: string, requestId?: string): Promise<void> {
  const purchase = deps.state.data.purchases[transactionId];
  if (!purchase || purchase.state === 'refund_due') return;
  await deps.state.update((data) => {
    data.purchases[transactionId] = { ...purchase, state: 'refund_due', updatedAt: deps.now().toISOString() };
  });
  // The one place your refund process plugs in. App Store refunds are not server-initiated: you (or your app's
  // support flow) refer the customer to Apple; Google Play refunds can be issued through the Play Developer API.
  const why = 'REFUND DUE: the job was already paid by another transaction';
  deps.log('warn', why, { jobId: purchase.jobId, transactionId, requestId });
}

function parseRequest(rawBody: string) {
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return null;
  }
  const { jobId, paymentRef, receipt, price } = body ?? {};
  const ref = PaymentRefSchema.safeParse(paymentRef);
  const parsedReceipt = ReceiptSchema.safeParse(receipt);
  const money = price === undefined ? undefined : MoneySchema.safeParse(price);
  if (typeof jobId !== 'string' || !JOB_ID_PATTERN.test(jobId) || !ref.success || !parsedReceipt.success) return null;
  if (money?.success === false) return null;
  return { jobId, paymentRef: ref.data, receipt: parsedReceipt.data, price: money?.data };
}

export async function handlePurchase(deps: Deps, rawBody: string): Promise<Reply> {
  const request = parseRequest(rawBody);
  if (request === null) return { status: 400, body: { error: 'invalid_request' } };
  const { jobId, paymentRef, receipt } = request;

  const verified = await verifyReceipt(
    { receipt, payment_ref: paymentRef },
    { config: deps.partnerConfig, policy: deps.policy, now: deps.now },
  );
  if (!verified.ok) return { status: 400, body: { error: verified.code }, jobId };
  const { purchase } = verified;
  const transactionId = purchase.transactionId;
  const ids = { jobId, transactionId };
  const unlocked = (orderCode: string): Reply => ({
    status: 200,
    body: { unlocked: true, transactionId, orderCode },
    ...ids,
  });

  const known = deps.state.data.purchases[transactionId];
  if (known) {
    if (known.jobId !== jobId) return { status: 409, body: { error: 'transaction_already_used' }, ...ids };
    if (known.state === 'unlocked' && known.orderCode !== undefined) return unlocked(known.orderCode);
    if (known.state === 'refund_due') return { status: 409, body: { error: 'already_paid' }, ...ids };
  }

  const unlock: StoredUnlock = {
    payment_ref: paymentRef,
    platform: purchase.platform,
    product_id: purchase.productId,
    transaction_id: transactionId,
    ...(purchase.originalTransactionId === undefined
      ? {}
      : { original_transaction_id: purchase.originalTransactionId }),
    environment: purchase.environment,
    ...choosePrice(purchase.storePrice, request.price),
  };
  const outcome = await sendUnlock(deps, jobId, unlock);
  if (outcome.kind !== 'refused' && !known) {
    await deps.state.update((data) => {
      const updatedAt = deps.now().toISOString();
      data.purchases[transactionId] = { ...ids, paymentRef, unlock, state: 'unlock_pending', updatedAt };
    });
  }
  if (outcome.kind === 'unlocked') {
    await markUnlocked(deps, transactionId, outcome.orderCode);
    return unlocked(outcome.orderCode);
  }
  if (outcome.kind === 'already_paid') await markRefundDue(deps, transactionId, outcome.requestId);
  return { status: outcome.status, body: { error: outcome.code }, requestId: outcome.requestId, ...ids };
}
