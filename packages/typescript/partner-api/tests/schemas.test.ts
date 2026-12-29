import { describe, expect, expectTypeOf, it } from 'vitest';
import { partnerApiDocument } from '../src/contract';
import {
  contractErrorCodes,
  contractOperations,
  validateJobPaidEvent,
  validateRequest,
  validateResponse,
  validateWebhookKeys,
  type OperationId,
} from '../src/schemas';

type Examples = Record<string, { value: unknown }>;
interface Media {
  examples?: Examples;
}

const JOB_ID = 'eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42';
const UNLOCK = {
  payment_ref: '3b241101-e2bb-4255-8caf-4136c566a962',
  platform: 'ios',
  product_id: 'com.example.photo.passport',
  transaction_id: '2000000812345678',
  environment: 'production',
};
const MONEY = { amount_minor: 1999, currency: 'PLN' };
const ARTIFACT = {
  code: 'photo-main',
  title: 'Passport photo',
  mime_type: 'image/jpeg',
  filename: 'snap4id-7K3M9Q-photo-main.jpg',
  url: 'https://storage.googleapis.com/bucket/photo-main.jpg?X-Goog-Signature=abc',
  expires_at: '2026-12-24T12:00:00.000Z',
};
const PAID_JOB = { job_id: JOB_ID, status: 'paid', paid: true, order_code: '7K3M9Q', artifacts: [ARTIFACT] };
const UNPAID_JOB = { job_id: JOB_ID, status: 'processed', paid: false, order_code: '7K3M9Q' };
const EVENT = {
  event_id: '3b494732-257b-5290-bd93-33a64be78a6f',
  type: 'job.paid',
  job_id: JOB_ID,
  order_code: '7K3M9Q',
  paid_at: '2026-11-24T12:00:00.000Z',
  payment: 'partner',
  payment_ref: '3b241101-e2bb-4255-8caf-4136c566a962',
};
const KEY = { key_id: 'snap4id-2026-11', alg: 'ed25519', public_key_pem: '-----BEGIN PUBLIC KEY-----\n…' };

function failsOn(result: ReturnType<typeof validateRequest>, keyword: string): boolean {
  return !result.ok && result.errors.some((e) => e.keyword === keyword);
}

describe('contract operations', () => {
  it('lists the three path operations with their methods and paths', () => {
    expect(
      Object.fromEntries(Object.entries(contractOperations).map(([id, op]) => [id, `${op.method} ${op.path}`])),
    ).toEqual({
      unlockJob: 'POST /api/v1/partner/jobs/{jobId}/unlock',
      getJob: 'GET /api/v1/partner/jobs/{jobId}',
      getWebhookKeys: 'GET /api/v1/partner/webhook-keys',
    });
    expectTypeOf<OperationId>().toEqualTypeOf<'unlockJob' | 'getJob' | 'getWebhookKeys'>();
  });

  it('derives the error codes per operation and status from the document', () => {
    expect(contractErrorCodes).toEqual({
      unlockJob: {
        400: [
          'invalid_request',
          'payment_ref_mismatch',
          'invalid_platform',
          'unknown_product',
          'environment_not_allowed',
        ],
        401: ['unauthorized'],
        404: ['not_found'],
        409: ['transaction_already_used', 'already_paid', 'job_not_payable'],
      },
      getJob: { 401: ['unauthorized'], 404: ['not_found'] },
      getWebhookKeys: {},
    });
  });
});

describe('OpenAPI examples validate', () => {
  const paths = partnerApiDocument.paths as unknown as Record<
    string,
    Record<
      string,
      {
        operationId: OperationId;
        requestBody?: { content: Record<string, Media> };
        responses: Record<string, { content?: Record<string, Media> }>;
      }
    >
  >;
  const cases: [string, () => ReturnType<typeof validateRequest>][] = [];
  for (const item of Object.values(paths)) {
    for (const op of Object.values(item)) {
      for (const [name, ex] of Object.entries(op.requestBody?.content['application/json']?.examples ?? {})) {
        cases.push([
          `${op.operationId} request ${name}`,
          () => validateRequest(op.operationId as 'unlockJob', ex.value),
        ]);
      }
      for (const [status, response] of Object.entries(op.responses)) {
        for (const [name, ex] of Object.entries(response.content?.['application/json']?.examples ?? {})) {
          cases.push([
            `${op.operationId} ${status} ${name}`,
            () => validateResponse(op.operationId, Number(status), ex.value),
          ]);
        }
      }
    }
  }
  const webhook = partnerApiDocument.webhooks['job.paid'].post.requestBody.content['application/json'].examples;
  for (const [name, ex] of Object.entries(webhook as Examples)) {
    cases.push([`job.paid ${name}`, () => validateJobPaidEvent(ex.value)]);
  }

  it('finds the examples', () => {
    expect(cases.length).toBeGreaterThanOrEqual(13);
  });
  it.each(cases)('%s', (_name, check) => {
    expect(check()).toEqual({ ok: true });
  });
});

describe('UnlockRequest', () => {
  it('accepts the minimal body and the body with price and price_source', () => {
    expect(validateRequest('unlockJob', UNLOCK)).toEqual({ ok: true });
    expect(validateRequest('unlockJob', { ...UNLOCK, price: MONEY, price_source: 'host' })).toEqual({ ok: true });
    expect(validateRequest('unlockJob', { ...UNLOCK, original_transaction_id: '1', receipt: { any: 1 } })).toEqual({
      ok: true,
    });
  });
  it('rejects price without price_source and price_source without price', () => {
    expect(failsOn(validateRequest('unlockJob', { ...UNLOCK, price: MONEY }), 'dependentRequired')).toBe(true);
    expect(failsOn(validateRequest('unlockJob', { ...UNLOCK, price_source: 'store' }), 'dependentRequired')).toBe(true);
  });
  it('rejects extra fields, top level and in price', () => {
    expect(failsOn(validateRequest('unlockJob', { ...UNLOCK, extra: 1 }), 'additionalProperties')).toBe(true);
    const price = { ...MONEY, display: 'zł 19,99' };
    expect(
      failsOn(validateRequest('unlockJob', { ...UNLOCK, price, price_source: 'store' }), 'additionalProperties'),
    ).toBe(true);
  });
  it('rejects a bad currency, a negative amount, a non-v4 payment_ref and a missing field', () => {
    const bad = (body: object) => validateRequest('unlockJob', body).ok;
    expect(bad({ ...UNLOCK, price: { ...MONEY, currency: 'pln' }, price_source: 'store' })).toBe(false);
    expect(bad({ ...UNLOCK, price: { ...MONEY, amount_minor: -1 }, price_source: 'store' })).toBe(false);
    expect(bad({ ...UNLOCK, payment_ref: '3b241101-e2bb-1255-8caf-4136c566a962' })).toBe(false);
    const { transaction_id: _omit, ...missing } = UNLOCK;
    expect(bad(missing)).toBe(false);
  });
  it('collects every error (allErrors)', () => {
    const result = validateRequest('unlockJob', { ...UNLOCK, platform: 'web', environment: 'dev' });
    expect(result.ok ? 0 : result.errors.length).toBeGreaterThanOrEqual(2);
  });
});

describe('responses', () => {
  it('accepts a paid job with artifacts and an unpaid job without', () => {
    expect(validateResponse('getJob', 200, PAID_JOB)).toEqual({ ok: true });
    expect(validateResponse('getJob', 200, UNPAID_JOB)).toEqual({ ok: true });
  });
  it('rejects an unpaid job with artifacts', () => {
    const result = validateResponse('getJob', 200, { ...UNPAID_JOB, artifacts: [ARTIFACT] });
    expect(result.ok).toBe(false);
    expect(failsOn(result, 'not')).toBe(true);
  });
  it('checks artifact formats (uri, date-time)', () => {
    const withArtifact = (a: object) => validateResponse('getJob', 200, { ...PAID_JOB, artifacts: [a] });
    expect(failsOn(withArtifact({ ...ARTIFACT, url: 'not a uri' }), 'format')).toBe(true);
    expect(failsOn(withArtifact({ ...ARTIFACT, expires_at: '24 Dec 2026' }), 'format')).toBe(true);
  });
  it('checks the unlock response', () => {
    expect(validateResponse('unlockJob', 200, { job_id: JOB_ID, status: 'paid', order_code: '7K3M9Q' })).toEqual({
      ok: true,
    });
    expect(validateResponse('unlockJob', 200, { job_id: JOB_ID, status: 'processed', order_code: '7K3M9Q' }).ok).toBe(
      false,
    );
    expect(validateResponse('unlockJob', 200, { job_id: JOB_ID, status: 'paid', order_code: '7K3M9O' }).ok).toBe(false);
  });
  it('checks error bodies against the codes of that status', () => {
    expect(validateResponse('unlockJob', 409, { error: { code: 'already_paid' } })).toEqual({ ok: true });
    expect(validateResponse('unlockJob', 400, { error: { code: 'already_paid' } }).ok).toBe(false);
    expect(validateResponse('getJob', 404, { error: {} }).ok).toBe(false);
  });
  it('accepts any body for a 5XX and fails a status the contract does not list', () => {
    expect(validateResponse('getJob', 503, '<html>')).toEqual({ ok: true });
    expect(validateResponse('unlockJob', 500, undefined)).toEqual({ ok: true });
    const unlisted = validateResponse('getJob', 409, { error: { code: 'already_paid' } });
    expect(failsOn(unlisted, 'status')).toBe(true);
    expect(failsOn(validateResponse('getWebhookKeys', 404, {}), 'status')).toBe(true);
  });
  it('checks webhook keys', () => {
    expect(validateWebhookKeys({ keys: [KEY] })).toEqual({ ok: true });
    expect(validateResponse('getWebhookKeys', 200, { keys: [KEY] })).toEqual({ ok: true });
    expect(validateWebhookKeys({ keys: [] }).ok).toBe(false);
    expect(validateWebhookKeys({ keys: [{ ...KEY, alg: 'rsa' }] }).ok).toBe(false);
    expect(validateWebhookKeys({ keys: [{ ...KEY, key_id: 'A' }] }).ok).toBe(false);
  });
});

describe('JobPaidEvent', () => {
  it('accepts the event and rejects extra fields, a wrong type and a non-v5 event id', () => {
    expect(validateJobPaidEvent(EVENT)).toEqual({ ok: true });
    expect(failsOn(validateJobPaidEvent({ ...EVENT, extra: true }), 'additionalProperties')).toBe(true);
    expect(failsOn(validateJobPaidEvent({ ...EVENT, type: 'invoice.paid' }), 'const')).toBe(true);
    expect(validateJobPaidEvent({ ...EVENT, event_id: '3b494732-257b-4290-bd93-33a64be78a6f' }).ok).toBe(false);
    expect(validateJobPaidEvent({ ...EVENT, paid_at: '2026-11-24T12:00:00Z' }).ok).toBe(false);
  });
});
