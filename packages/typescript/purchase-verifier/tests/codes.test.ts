import { describe, expect, it } from 'vitest';
import { errorAnswer, isVerifierCode, PAID_ANSWER, VERIFIER_ANSWERS, VERIFIER_CODES } from '../src/index';

describe('VERIFIER_ANSWERS', () => {
  it('pins every answer of the verifier HTTP API (18 rows)', () => {
    const table = Object.fromEntries(
      Object.entries(VERIFIER_ANSWERS).map(([code, a]) => [code, [a.status, a.retryable, a.source]]),
    );
    expect(table).toEqual({
      paid: [200, false, 'contract'],
      invalid_receipt: [400, false, 'contract'],
      binding_mismatch: [400, false, 'contract'],
      unknown_product: [400, false, 'contract'],
      environment_not_allowed: [400, false, 'contract'],
      payment_ref_mismatch: [400, false, 'additive'],
      invalid_request: [400, false, 'additive'],
      unknown_partner: [400, false, 'additive'],
      app_check_failed: [401, false, 'contract'],
      origin_not_allowed: [403, false, 'additive'],
      not_found: [404, false, 'additive'],
      method_not_allowed: [405, false, 'additive'],
      transaction_already_used: [409, false, 'contract'],
      already_paid: [409, false, 'contract'],
      job_not_payable: [409, false, 'additive'],
      request_too_large: [413, false, 'additive'],
      internal_error: [500, true, 'additive'],
      unlock_failed: [502, true, 'contract'],
    });
  });

  it('marks exactly the 5xx answers retryable', () => {
    for (const answer of Object.values(VERIFIER_ANSWERS)) expect(answer.retryable).toBe(answer.status >= 500);
  });

  it('lists the 17 error codes without the success answer', () => {
    expect(VERIFIER_CODES).toHaveLength(17);
    expect(VERIFIER_CODES).not.toContain('paid');
    expect(isVerifierCode('unlock_failed')).toBe(true);
    expect(isVerifierCode('paid')).toBe(false);
    expect(isVerifierCode('toString')).toBe(false);
    expect(isVerifierCode(42)).toBe(false);
  });

  it('builds the wire bodies', () => {
    expect(PAID_ANSWER).toEqual({ status: 200, body: { status: 'paid' }, retryable: false });
    expect(errorAnswer('already_paid')).toEqual({
      status: 409,
      body: { error: { code: 'already_paid' } },
      retryable: false,
    });
    expect(errorAnswer('unlock_failed')).toEqual({
      status: 502,
      body: { error: { code: 'unlock_failed' } },
      retryable: true,
    });
  });
});
