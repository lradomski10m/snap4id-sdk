/**
 * Every answer the verifier gives, with its HTTP status and whether the caller may retry (the verifier's HTTP
 * API). `source` tells a code of the Partner contract from one this implementation adds. The table is the single source: the handler, `verifyAndUnlock` and the tests read it.
 */
export const VERIFIER_ANSWERS = {
  paid: { status: 200, retryable: false, source: 'contract' },
  invalid_receipt: { status: 400, retryable: false, source: 'contract' },
  binding_mismatch: { status: 400, retryable: false, source: 'contract' },
  unknown_product: { status: 400, retryable: false, source: 'contract' },
  environment_not_allowed: { status: 400, retryable: false, source: 'contract' },
  payment_ref_mismatch: { status: 400, retryable: false, source: 'additive' },
  invalid_request: { status: 400, retryable: false, source: 'additive' },
  unknown_partner: { status: 400, retryable: false, source: 'additive' },
  app_check_failed: { status: 401, retryable: false, source: 'contract' },
  origin_not_allowed: { status: 403, retryable: false, source: 'additive' },
  not_found: { status: 404, retryable: false, source: 'additive' },
  method_not_allowed: { status: 405, retryable: false, source: 'additive' },
  transaction_already_used: { status: 409, retryable: false, source: 'contract' },
  already_paid: { status: 409, retryable: false, source: 'contract' },
  job_not_payable: { status: 409, retryable: false, source: 'additive' },
  request_too_large: { status: 413, retryable: false, source: 'additive' },
  internal_error: { status: 500, retryable: true, source: 'additive' },
  unlock_failed: { status: 502, retryable: true, source: 'contract' },
} as const satisfies Record<string, { status: number; retryable: boolean; source: 'contract' | 'additive' }>;

/** Every answer, success included. */
export type VerifierAnswerName = keyof typeof VERIFIER_ANSWERS;
/** Every error code the verifier answers (`{ error: { code } }`). */
export type VerifierCode = Exclude<VerifierAnswerName, 'paid'>;

export const VERIFIER_CODES = Object.keys(VERIFIER_ANSWERS).filter((name) => name !== 'paid') as VerifierCode[];

/** The codes `verifyReceipt` can answer (offline verification only). */
export type ReceiptRefusalCode = Extract<
  VerifierCode,
  'invalid_receipt' | 'binding_mismatch' | 'unknown_product' | 'environment_not_allowed'
>;

export function isVerifierCode(value: unknown): value is VerifierCode {
  return typeof value === 'string' && value !== 'paid' && Object.hasOwn(VERIFIER_ANSWERS, value);
}

/** The wire answer of the verifier: `200 { status: 'paid' }` or `{ error: { code } }` with the table's status. */
export type VerifierAnswer =
  | { status: 200; body: { status: 'paid' }; retryable: false }
  | { status: number; body: { error: { code: VerifierCode } }; retryable: boolean };

export const PAID_ANSWER: VerifierAnswer = Object.freeze({
  status: 200,
  body: Object.freeze({ status: 'paid' as const }),
  retryable: false as const,
});

/** The wire answer for an error code. */
export function errorAnswer(code: VerifierCode): VerifierAnswer {
  const { status, retryable } = VERIFIER_ANSWERS[code];
  return { status, body: { error: { code } }, retryable };
}
