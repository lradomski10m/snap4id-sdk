/**
 * `verifyAndUnlock` (data-model "State, lifecycle"): one request
 * through a straight pipeline with one exit per failing step.
 *
 *   request shape → partner configuration (+ deployment rules) → `verifyReceipt` → price → unlock key → unlock → answer
 *
 * The verifier keeps no unlock state: single use and idempotency are core's, so a repeat of
 * an unlocked `(job, transaction)` is core's `200` and therefore `paid` here. Every refused receipt answers before any
 * key is read or any unlock is sent.
 *
 * Logging: one decision entry per call with the partner, job, payment ref, platform, product, environment
 * and transaction id. The receipt, the key and the request signature never reach the logger.
 */
import {
  ErrorCode,
  isPartnerApiError,
  type CallOptions,
  type PartnerApiError,
  type StoreUnlockInput,
  type UnlockResponse,
} from '@snap4id-sdk/partner-api';
import { errorAnswer, PAID_ANSWER, type VerifierAnswer, type VerifierAnswerName, type VerifierCode } from './codes';
import { ConfigInvalid, type PartnerConfig, type UnlockKey } from './config/schema';
import type { PartnerConfigSource } from './config/source';
import { silentLogger, type LogFields, type Logger, type LogSeverity } from './logger';
import { checkConfigForDeployment } from './policy/environment';
import type { DeploymentPolicy } from './policy/runtime-config';
import { choosePrice } from './price/choose';
import { VerificationRequestSchema, type VerificationRequest } from './request';
import { verifyReceipt, type VerifiedPurchase } from './verify-receipt';

/** Total budget of the unlock step, both attempts of a `401` retry included (inside the 30 s function). */
export const UNLOCK_BUDGET_MS = 20_000;

/** What the verifier needs of a Partner API client: `PartnerClient.unlock` satisfies it. */
export interface UnlockClient {
  unlock(jobId: string, input: StoreUnlockInput, options?: CallOptions): Promise<UnlockResponse>;
}

/**
 * Builds the unlock client of a partner's verifier key. The default (`createUnlockClientFor`) is `createPartnerClient`
 * with the attempt timeout and retry limits of the unlock mapping; tests pass an in-memory fake.
 */
export type UnlockClientFor = (partnerId: string, key: UnlockKey) => UnlockClient;

export interface VerifyAndUnlockDeps {
  /** Partner configuration and unlock key. A source with `invalidateKey` (`withCache`) is told about a core `401`. */
  readonly configSource: PartnerConfigSource & { invalidateKey?(partnerId: string): void };
  readonly policy: DeploymentPolicy;
  readonly unlockClientFor: UnlockClientFor;
  /** Default: `() => new Date()`. */
  readonly now?: () => Date;
  /** App Store chain anchors (DER). Default: `[APPLE_ROOT_CA_G3]`. */
  readonly trustAnchors?: readonly Uint8Array[];
  /** Default: `silentLogger`. */
  readonly logger?: Logger;
  /** Unlock budget in milliseconds. Default {@link UNLOCK_BUDGET_MS}; only tests pass anything else. */
  readonly unlockBudgetMs?: number;
}

type Outcome = { answer: VerifierAnswerName; severity: LogSeverity; message: string; fields?: LogFields };

const outcome = (answer: VerifierAnswerName, severity: LogSeverity, message: string, fields?: LogFields): Outcome => ({
  answer,
  severity,
  message,
  ...(fields ? { fields } : {}),
});

/** Fields of a configuration failure: where and which paths, never values (`ConfigInvalid` holds none). */
function configFailureFields(error: unknown): LogFields {
  if (error instanceof ConfigInvalid) return { config_where: error.where, config_problems: error.problems.join('; ') };
  return { error_name: error instanceof Error ? error.name : typeof error };
}

/** Fields of a Partner API failure: code, status, attempts, request id. Never the body that was sent. */
function partnerErrorFields(error: PartnerApiError): LogFields {
  return {
    core_code: error.code,
    core_status: error.status,
    core_attempts: error.attempts,
    core_request_id: error.requestId,
    ...('rawCode' in error && typeof error.rawCode === 'string' ? { core_raw_code: error.rawCode } : {}),
  };
}

/** The core answer → verifier answer table of the unlock mapping (`401` is handled by the caller). */
function mapUnlockError(error: unknown): Outcome {
  if (!isPartnerApiError(error)) {
    // Not a client error: a bug in an injected client. The call may have reached core; a retry is safe (idempotent).
    return outcome('unlock_failed', 'ERROR', 'unlock client threw a non-Partner-API error', {
      error_name: error instanceof Error ? error.name : typeof error,
    });
  }
  const fields = partnerErrorFields(error);
  switch (error.code) {
    case ErrorCode.paymentRefMismatch:
      return outcome('payment_ref_mismatch', 'INFO', 'core refused the payment ref', fields);
    case ErrorCode.unknownProduct:
      return outcome('unknown_product', 'INFO', 'core refused the product', fields);
    case ErrorCode.environmentNotAllowed:
      return outcome('environment_not_allowed', 'INFO', 'core refused the environment', fields);
    case ErrorCode.notFound:
      // Job missing or another partner's: core gives no existence oracle, so neither does the verifier.
      return outcome('binding_mismatch', 'INFO', 'core does not know the job for this partner', fields);
    case ErrorCode.transactionAlreadyUsed:
      return outcome('transaction_already_used', 'INFO', 'transaction already unlocked another job', fields);
    case ErrorCode.alreadyPaid:
      return outcome('already_paid', 'WARNING', 'job already paid by another transaction (partner refunds)', fields);
    case ErrorCode.jobNotPayable:
      return outcome('job_not_payable', 'INFO', 'job not payable', fields);
    case ErrorCode.invalidRequest:
      return outcome('unlock_failed', 'ERROR', 'core rejected the unlock body: verifier/core contract drift', fields);
    case ErrorCode.unauthorized:
      return outcome('unlock_failed', 'ERROR', 'core refused the verifier key after a fresh read', fields);
    case ErrorCode.serverError:
    case ErrorCode.timeout:
    case ErrorCode.network:
      return outcome('unlock_failed', 'WARNING', 'core unreachable after the client retries', fields);
    case ErrorCode.aborted:
      return outcome('unlock_failed', 'WARNING', 'unlock budget exhausted', fields);
    case ErrorCode.invalidResponse:
    case ErrorCode.unexpectedResponse:
    case ErrorCode.invalidArgument:
      return outcome('unlock_failed', 'ERROR', 'unlock contract drift or verifier bug', fields);
    default:
      // A code added to the client after this table: retryable answer, loudly.
      return outcome('unlock_failed', 'ERROR', 'unmapped Partner API error code', fields);
  }
}

/** The unlock body the verifier builds. */
export function buildUnlockInput(
  request: Pick<VerificationRequest, 'payment_ref' | 'receipt' | 'price'>,
  purchase: VerifiedPurchase,
  onHostPriceDiffers?: Parameters<typeof choosePrice>[2],
): StoreUnlockInput {
  const price = choosePrice(purchase.storePrice, request.price, onHostPriceDiffers);
  return {
    payment_ref: request.payment_ref,
    platform: purchase.platform,
    product_id: purchase.productId,
    transaction_id: purchase.transactionId,
    ...(purchase.originalTransactionId !== undefined
      ? { original_transaction_id: purchase.originalTransactionId }
      : {}),
    environment: purchase.environment,
    ...price,
    // Verbatim, audit only; never logged.
    receipt: request.receipt,
  };
}

class BudgetExhausted extends Error {
  override readonly name = 'BudgetExhausted';
}

/**
 * Runs `work` with a signal that aborts after `ms`, and answers at `ms` even if `work` ignores the signal (an
 * injected client is not trusted to honour it).
 */
async function withBudget<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const reason = new BudgetExhausted(`unlock budget of ${ms} ms exhausted`);
      controller.abort(reason);
      reject(reason);
    }, ms);
  });
  const running = work(controller.signal);
  // Lost races still settle later (e.g. `AbortedError`); nobody awaits them.
  running.catch(() => {});
  try {
    return await Promise.race([running, expired]);
  } finally {
    clearTimeout(timer);
    expired.catch(() => {});
  }
}

/** Reads the unlock key; `null` and failures are operations errors (`internal_error`). */
async function readKey(source: VerifyAndUnlockDeps['configSource'], partnerId: string): Promise<UnlockKey | Outcome> {
  try {
    const key = await source.getUnlockKey(partnerId);
    return key ?? outcome('internal_error', 'ERROR', 'no unlock key for the partner');
  } catch (error) {
    return outcome('internal_error', 'ERROR', 'unlock key unreadable', configFailureFields(error));
  }
}

const isOutcome = (value: unknown): value is Outcome =>
  typeof value === 'object' && value !== null && 'answer' in value && 'severity' in value;

async function decide(request: VerificationRequest, deps: VerifyAndUnlockDeps, context: Record<string, unknown>) {
  const logger = deps.logger ?? silentLogger;
  const partnerId = request.partner_id;

  // 1. Partner configuration and its deployment rules.
  let config: PartnerConfig | null;
  try {
    config = await deps.configSource.getConfig(partnerId);
    if (config) checkConfigForDeployment(config, deps.policy, `config:${partnerId}`);
  } catch (error) {
    return outcome(
      'internal_error',
      'ERROR',
      'partner configuration invalid or unreadable',
      configFailureFields(error),
    );
  }
  if (!config) return outcome('unknown_partner', 'INFO', 'no configuration for the partner');

  // 2. The receipt, offline.
  const verified = await verifyReceipt(request, {
    config,
    policy: deps.policy,
    now: deps.now ?? (() => new Date()),
    ...(deps.trustAnchors ? { trustAnchors: deps.trustAnchors } : {}),
  });
  if (!verified.ok) return outcome(verified.code, 'INFO', 'receipt refused');
  const purchase = verified.purchase;
  Object.assign(context, {
    platform: purchase.platform,
    product_id: purchase.productId,
    environment: purchase.environment,
    transaction_id: purchase.transactionId,
  });

  // 3. Price and the unlock body.
  const input = buildUnlockInput(request, purchase, (store, host) =>
    logger.log('WARNING', 'host-reported price differs from the signed store price; store price forwarded', {
      partner_id: partnerId,
      job_id: request.job_id,
      store_amount_minor: store.amount_minor,
      store_currency: store.currency,
      host_amount_minor: host.amount_minor,
      host_currency: host.currency,
    }),
  );
  context.price_source = input.price_source;

  // 4. Key and unlock, with one fresh-key retry on `401` (key rotation), all inside the budget.
  const firstKey = await readKey(deps.configSource, partnerId);
  if (isOutcome(firstKey)) return firstKey;

  let response: UnlockResponse;
  try {
    response = await withBudget(deps.unlockBudgetMs ?? UNLOCK_BUDGET_MS, async (signal) => {
      try {
        return await deps.unlockClientFor(partnerId, firstKey).unlock(request.job_id, input, { signal });
      } catch (error) {
        if (!isPartnerApiError(error, ErrorCode.unauthorized)) throw error;
        logger.log('WARNING', 'core refused the cached verifier key; re-reading it', {
          partner_id: partnerId,
          job_id: request.job_id,
          ...partnerErrorFields(error),
        });
        deps.configSource.invalidateKey?.(partnerId);
        const freshKey = await readKey(deps.configSource, partnerId);
        if (isOutcome(freshKey)) throw freshKey;
        return await deps.unlockClientFor(partnerId, freshKey).unlock(request.job_id, input, { signal });
      }
    });
  } catch (error) {
    if (isOutcome(error)) return error;
    if (error instanceof BudgetExhausted) {
      return outcome('unlock_failed', 'WARNING', 'unlock budget exhausted (client did not settle)');
    }
    return mapUnlockError(error);
  }
  return outcome('paid', 'INFO', 'unlocked', { order_code: response.order_code });
}

/**
 * Verifies a store receipt for a partner's job and unlocks the job through the Partner API. Answers the verifier's
 * wire answer (`VERIFIER_ANSWERS`); never throws.
 */
export async function verifyAndUnlock(
  request: VerificationRequest,
  deps: VerifyAndUnlockDeps,
): Promise<VerifierAnswer> {
  const logger = deps.logger ?? silentLogger;
  const shape = VerificationRequestSchema.safeParse(request);
  const context: Record<string, unknown> = shape.success
    ? { partner_id: request.partner_id, job_id: request.job_id, payment_ref: request.payment_ref }
    : {};

  let result: Outcome;
  if (!shape.success) {
    // The handler validates first; a library caller that skipped it gets the same answer.
    result = outcome('invalid_request', 'INFO', 'request does not match the schema');
  } else {
    try {
      result = await decide(request, deps, context);
    } catch (error) {
      result = outcome('internal_error', 'ERROR', 'verifier failed unexpectedly', {
        error_name: error instanceof Error ? error.name : typeof error,
      });
    }
  }

  logger.log(result.severity, `purchase verifier: ${result.message}`, {
    decision: result.answer,
    ...(context as LogFields),
    ...result.fields,
  });
  return result.answer === 'paid' ? PAID_ANSWER : errorAnswer(result.answer as VerifierCode);
}
