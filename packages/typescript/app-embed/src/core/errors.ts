/**
 * Component errors ("ComponentError"): a page error code from the
 * protocol enum, or one of the component's own codes below. The component never sends its own codes over the bridge.
 */
import type { ErrorCode } from '@snap4id-sdk/embed-protocol';

/** The component's own codes and whether each ends the session (`fatal`) or only reports a problem. */
export const COMPONENT_ERROR_CODES = {
  trust_mode_mismatch: { fatal: true },
  origin_rejected: { fatal: true },
  configuration_invalid: { fatal: true },
  save_failed: { fatal: false },
  share_failed: { fatal: false },
  purchase_callback_failed: { fatal: false },
  orphan_purchase: { fatal: false },
  storage_corrupt: { fatal: false },
  price_unavailable: { fatal: false },
} as const;

export const ComponentErrorCode = Object.freeze(
  Object.fromEntries(Object.keys(COMPONENT_ERROR_CODES).map((code) => [code, code])) as {
    readonly [C in ComponentErrorCode]: C;
  },
);

export type ComponentErrorCode = keyof typeof COMPONENT_ERROR_CODES;

export function isComponentErrorCode(value: unknown): value is ComponentErrorCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(COMPONENT_ERROR_CODES, value);
}

/** Whether a component code ends the session. */
export function isFatalComponentError(code: ComponentErrorCode): boolean {
  return COMPONENT_ERROR_CODES[code].fatal;
}

/** What `onError` receives. */
export interface ComponentError {
  code: ErrorCode | ComponentErrorCode;
  fatal: boolean;
  message?: string;
  paymentRef?: string;
  jobId?: string;
  transactionId?: string;
}

/** Builds a component-coded error with its table fatality. */
export function componentError(
  code: ComponentErrorCode,
  message?: string,
  extra: Pick<ComponentError, 'paymentRef' | 'jobId' | 'transactionId'> = {},
): ComponentError {
  return { code, fatal: isFatalComponentError(code), ...(message === undefined ? {} : { message }), ...extra };
}

/** Thrown by `createSnap4IdClient` for an invalid configuration (`configuration_invalid`, fatal). */
export class ConfigurationError extends Error {
  readonly code = ComponentErrorCode.configuration_invalid;
  readonly fatal = true;
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
  toComponentError(): ComponentError {
    return componentError(this.code, this.message);
  }
}

/** The Partner API / backend answer for a second transaction on a paid job (`409 already_paid`). */
export const ALREADY_PAID = 'already_paid';

/**
 * Backend trust: what `onVerifyPurchase` (or a `TrustPort`) rejects with when Snap4ID answered `409 already_paid` — the
 * job was paid with another transaction and this purchase must be refunded. The component then reports it to `onError`
 * as `duplicate_purchase` and confirms it. Any error with `code: 'already_paid'` counts (e.g. the
 * Partner API client's `AlreadyPaidError`).
 */
export class AlreadyPaidError extends Error {
  readonly code = ALREADY_PAID;
  constructor(message = ALREADY_PAID) {
    super(message);
    this.name = 'AlreadyPaidError';
  }
}

/** Whether a trust port's rejection is `already_paid`: `code: 'already_paid'`, or the bare message `already_paid`. */
export function isAlreadyPaid(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return code === ALREADY_PAID || message === ALREADY_PAID;
}
