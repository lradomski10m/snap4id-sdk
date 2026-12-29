/**
 * Typed Partner API errors. Every failure of a client call is one subclass of
 * {@link PartnerApiError}. A `4xx` maps to its class only when the contract lists that code for that operation and
 * status ({@link contractErrorCodes}, read from the generated document); any other pair is a contract break and
 * becomes {@link UnexpectedResponseError} carrying the raw code.
 */
import type { ErrorObject } from 'ajv';
import { contractErrorCodes, type OperationId } from './schemas';

/** Every error code a client call can fail with: the contract's codes, then the client-side ones. */
export const ErrorCode = {
  // From the contract (the OpenAPI error enums).
  unauthorized: 'unauthorized',
  notFound: 'not_found',
  invalidRequest: 'invalid_request',
  paymentRefMismatch: 'payment_ref_mismatch',
  unknownProduct: 'unknown_product',
  environmentNotAllowed: 'environment_not_allowed',
  invalidPlatform: 'invalid_platform',
  transactionAlreadyUsed: 'transaction_already_used',
  alreadyPaid: 'already_paid',
  jobNotPayable: 'job_not_payable',
  // Client-side.
  serverError: 'server_error',
  timeout: 'timeout',
  network: 'network',
  aborted: 'aborted',
  invalidResponse: 'invalid_response',
  unexpectedResponse: 'unexpected_response',
  invalidArgument: 'invalid_argument',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** What every error carries besides its code; `attempts` and `requestId` describe the whole call. */
export interface PartnerApiErrorInit {
  /** The OpenAPI `operationId` of the call. */
  operation: OperationId;
  /** HTTP status of the last answer, if there was one. */
  status?: number | undefined;
  /** Attempts made (0 when nothing was sent). */
  attempts: number;
  /** `x-request-id` of the last attempt, if one was sent. */
  requestId?: string | undefined;
  message?: string | undefined;
  cause?: unknown;
}

/** Base class of every Partner API failure. Never constructed directly. */
export abstract class PartnerApiError extends Error {
  abstract readonly code: ErrorCode;
  /** `true` when the same call may succeed later (`server_error`, `timeout`, `network`). */
  abstract readonly retryable: boolean;
  readonly operation: OperationId;
  readonly status: number | undefined;
  readonly attempts: number;
  readonly requestId: string | undefined;

  constructor(init: PartnerApiErrorInit, defaultMessage: string) {
    super(init.message ?? defaultMessage, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = new.target.name;
    this.operation = init.operation;
    this.status = init.status;
    this.attempts = init.attempts;
    this.requestId = init.requestId;
  }
}

function describe(init: PartnerApiErrorInit, what: string): string {
  const status = init.status === undefined ? '' : ` (HTTP ${init.status})`;
  const request = init.requestId === undefined ? '' : `, request ${init.requestId}`;
  return `partner-api ${init.operation}: ${what}${status} after ${init.attempts} attempt(s)${request}`;
}

// --- Codes from the contract -----------------------------------------------------------------------------------

/** `401`: signature, key, partner or clock problem; the reason is only in Snap4ID's logs (quote `requestId`). */
export class UnauthorizedError extends PartnerApiError {
  readonly code = ErrorCode.unauthorized;
  readonly retryable = false;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'unauthorized'));
  }
}

/** `404`: no such job, or another partner's job (no existence oracle). */
export class NotFoundError extends PartnerApiError {
  readonly code = ErrorCode.notFound;
  readonly retryable = false;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'job not found'));
  }
}

/** `400`: the body was rejected by the server's schema. */
export class InvalidRequestError extends PartnerApiError {
  readonly code = ErrorCode.invalidRequest;
  readonly retryable = false;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'request rejected by the server schema'));
  }
}

/** `400`: the payment ref was not issued for this job. */
export class PaymentRefMismatchError extends PartnerApiError {
  readonly code = ErrorCode.paymentRefMismatch;
  readonly retryable = false;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'payment ref was not issued for this job'));
  }
}

/** `400`: the product is not configured for the partner / platform. */
export class UnknownProductError extends PartnerApiError {
  readonly code = ErrorCode.unknownProduct;
  readonly retryable = false;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'unknown product'));
  }
}

/** `400`: environment not allowed in this deployment, or inconsistent with the platform. */
export class EnvironmentNotAllowedError extends PartnerApiError {
  readonly code = ErrorCode.environmentNotAllowed;
  readonly retryable = false;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'environment not allowed'));
  }
}

/** `400`: `platform` does not fit the job: `web` for a photo made in an app, or the reverse. */
export class InvalidPlatformError extends PartnerApiError {
  readonly code = ErrorCode.invalidPlatform;
  readonly retryable = false;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'platform does not fit the job'));
  }
}

/**
 * `409`: the transaction is bound to another job. On `web` this can also happen for a moment just after a grant was
 * let go: wait a second and try once more before you count the grant as used.
 */
export class TransactionAlreadyUsedError extends PartnerApiError {
  readonly code = ErrorCode.transactionAlreadyUsed;
  readonly retryable = false;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'transaction already used for another job'));
  }
}

/**
 * `409`: the job was paid by a different transaction.
 * In an app, this store purchase is consumed: refund it. On `web`, Snap4ID lets your grant go again: it is free, and you
 * can use it for another photo.
 */
export class AlreadyPaidError extends PartnerApiError {
  readonly code = ErrorCode.alreadyPaid;
  readonly retryable = false;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'job already paid by another transaction'));
  }
}

/** `409`: the job is not in a payable state (not `payment` with provider `host`). */
export class JobNotPayableError extends PartnerApiError {
  readonly code = ErrorCode.jobNotPayable;
  readonly retryable = false;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'job not payable'));
  }
}

// --- Client-side codes -----------------------------------------------------------------------------------------

/** Every attempt failed and the last one answered `5xx`. */
export class ServerError extends PartnerApiError {
  readonly code = ErrorCode.serverError;
  readonly retryable = true;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'server error'));
  }
}

/** Every attempt failed and the last one exceeded `timeoutMs`. */
export class TimeoutError extends PartnerApiError {
  readonly code = ErrorCode.timeout;
  readonly retryable = true;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'timed out'));
  }
}

/** Every attempt failed and the last one's `fetch` rejected (DNS, refused, reset); `cause` is kept. */
export class NetworkError extends PartnerApiError {
  readonly code = ErrorCode.network;
  readonly retryable = true;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'network failure'));
  }
}

/** The caller's `signal` aborted the call. */
export class AbortedError extends PartnerApiError {
  readonly code = ErrorCode.aborted;
  readonly retryable = false;
  constructor(init: PartnerApiErrorInit) {
    super(init, describe(init, 'aborted'));
  }
}

/** A `2xx` whose body is not JSON, fails the response schema, or names another job. */
export class InvalidResponseError extends PartnerApiError {
  readonly code = ErrorCode.invalidResponse;
  readonly retryable = false;
  readonly validationErrors: readonly ErrorObject[] | undefined;
  constructor(init: PartnerApiErrorInit & { validationErrors?: readonly ErrorObject[] | undefined }) {
    super(init, describe(init, 'invalid response'));
    this.validationErrors = init.validationErrors;
  }
}

/** A `1xx` / `3xx` / `4xx` outside the contract (a status / code pair it does not list, or a non-JSON `4xx`). */
export class UnexpectedResponseError extends PartnerApiError {
  readonly code = ErrorCode.unexpectedResponse;
  readonly retryable = false;
  /** The `error.code` string the server sent, if any. */
  readonly rawCode: string | undefined;
  constructor(init: PartnerApiErrorInit & { rawCode?: string | undefined }) {
    super(
      init,
      describe(init, init.rawCode === undefined ? 'unexpected response' : `unexpected response code ${init.rawCode}`),
    );
    this.rawCode = init.rawCode;
  }
}

/** Bad options, a job id outside the pattern, or input failing `UnlockRequest`; nothing was sent. */
export class InvalidArgumentError extends PartnerApiError {
  readonly code = ErrorCode.invalidArgument;
  readonly retryable = false;
  readonly validationErrors: readonly ErrorObject[] | undefined;
  constructor(init: PartnerApiErrorInit & { validationErrors?: readonly ErrorObject[] | undefined }) {
    super(init, init.message ?? `partner-api ${init.operation}: invalid argument`);
    this.validationErrors = init.validationErrors;
  }
}

type ContractErrorClass = new (init: PartnerApiErrorInit) => PartnerApiError;

/** The class of each contract code (used by {@link errorFor}). */
export const contractErrorClasses = {
  unauthorized: UnauthorizedError,
  not_found: NotFoundError,
  invalid_request: InvalidRequestError,
  payment_ref_mismatch: PaymentRefMismatchError,
  unknown_product: UnknownProductError,
  environment_not_allowed: EnvironmentNotAllowedError,
  invalid_platform: InvalidPlatformError,
  transaction_already_used: TransactionAlreadyUsedError,
  already_paid: AlreadyPaidError,
  job_not_payable: JobNotPayableError,
} as const satisfies Record<string, ContractErrorClass>;

/** The class of every code, contract and client-side. */
export const errorClasses = {
  ...contractErrorClasses,
  server_error: ServerError,
  timeout: TimeoutError,
  network: NetworkError,
  aborted: AbortedError,
  invalid_response: InvalidResponseError,
  unexpected_response: UnexpectedResponseError,
  invalid_argument: InvalidArgumentError,
} as const satisfies Record<ErrorCode, abstract new (init: never) => PartnerApiError>;

/** Type guard; with `code`, also narrows to that code's class. */
export function isPartnerApiError<C extends ErrorCode>(
  error: unknown,
  code?: C,
): error is InstanceType<(typeof errorClasses)[C]> {
  return error instanceof PartnerApiError && (code === undefined || error.code === code);
}

/** Context of the answer being mapped. */
export interface ErrorContext {
  attempts: number;
  requestId?: string | undefined;
}

/** `error.code` of a JSON error body, or `undefined` (not JSON, no such string field). */
function readErrorCode(bodyText: string): string | undefined {
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return undefined;
  }
  const error = typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : undefined;
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : undefined;
}

function isContractCode(code: string): code is keyof typeof contractErrorClasses {
  return Object.hasOwn(contractErrorClasses, code);
}

/**
 * Map a non-retried, non-`2xx` answer (`1xx`, `3xx`, `4xx`) to its error. The typed class is used only when the
 * contract lists `error.code` for exactly this operation and status; everything else (an unknown or misplaced code,
 * a body without a code, a non-JSON body, any `1xx` / `3xx`) is {@link UnexpectedResponseError}.
 */
export function errorFor(
  operation: OperationId,
  status: number,
  bodyText: string,
  context: ErrorContext,
): PartnerApiError {
  const init = { operation, status, attempts: context.attempts, requestId: context.requestId };
  const code = readErrorCode(bodyText);
  const listed = contractErrorCodes[operation][status];
  if (code !== undefined && listed?.includes(code) === true && isContractCode(code)) {
    return new contractErrorClasses[code](init);
  }
  return new UnexpectedResponseError({ ...init, rawCode: code });
}
