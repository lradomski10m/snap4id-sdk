/**
 * OpenAPI conformance: the fake page server answers the Partner API like the contract says. Every
 * answer, error codes included, validates against the services' OpenAPI copy through the library's `./contract`
 * validators; the library's own client and webhook verifier work against it unchanged.
 */
import { describe, expect, it } from 'vitest';
import { createPartnerClient, createWebhookVerifier, type PartnerClient } from '@snap4id-sdk/partner-api';
import {
  contractErrorCodes,
  validateJobPaidEvent,
  validateRequest,
  validateResponse,
  validateWebhookKeys,
  type OperationId,
} from '@snap4id-sdk/partner-api/contract';
import { JobStatus } from '../src/server/jobs';
import { DEFAULT_PARTNERS } from '../src/server/partners';
import {
  call,
  codeOf,
  partnerJobPath,
  payableJob,
  signedGet,
  signedUnlock,
  startServer,
  unlockBody,
  type Running,
} from './helpers';

const HOOK = 'http://partner.test/hook';
const partners = {
  ...DEFAULT_PARTNERS,
  'test-verifier': { ...DEFAULT_PARTNERS['test-verifier']!, webhookUrl: HOOK },
};

interface Captured {
  headers: Record<string, string>;
  body: string;
}

async function start() {
  const captured: Captured[] = [];
  const run = await startServer({
    partners,
    webhookFetch: (async (_url: string, init: RequestInit) => {
      captured.push({ headers: init.headers as Record<string, string>, body: init.body as string });
      return { status: 200 } as Response;
    }) as unknown as typeof fetch,
    webhookSleep: async () => undefined,
  });
  const client = createPartnerClient({
    baseUrl: run.url,
    partnerId: 'test-verifier',
    keyId: run.keys.partner.keyId,
    privateKey: run.keys.partner.privateKeyPem,
  });
  return { run, client, captured };
}

/** Assert that a raw answer is valid for the operation, and for errors that the code is a documented one. */
function expectConforms(operation: OperationId, result: Awaited<ReturnType<typeof call>>) {
  const validation = validateResponse(operation, result.status, result.json);
  expect(validation.ok ? [] : validation.errors, `${operation} ${result.status} ${result.text}`).toEqual([]);
  if (result.status >= 400 && result.status < 500) {
    expect(contractErrorCodes[operation][result.status]).toContain(codeOf(result.json));
  }
}

async function rawUnlock(run: Running, jobId: string, body: unknown, extra: Parameters<typeof signedUnlock>[3] = {}) {
  const { path, raw, headers } = signedUnlock(run.keys, jobId, body, extra);
  return call(run.url, path, { method: 'POST', body: raw, headers });
}

describe('fake page conforms to the Partner API contract', () => {
  it('unlock: the success answer and every code the stand-in produces', async () => {
    const { run, client } = await start();
    const answers: [string, Awaited<ReturnType<typeof call>>][] = [];

    // 200 through the client (valid request body per the contract too).
    const ok = await payableJob(run.url);
    const okBody = unlockBody(ok.paymentRef, {
      price: { amount_minor: 1999, currency: 'PLN' },
      price_source: 'host',
      receipt: { any: 1 },
    });
    expect(validateRequest('unlockJob', okBody).ok).toBe(true);
    const unlocked = await client.unlock(ok.jobId, okBody as Parameters<PartnerClient['unlock']>[1]);
    expect(unlocked).toMatchObject({ job_id: ok.jobId, status: 'paid' });
    answers.push(['200', await rawUnlock(run, ok.jobId, okBody)]); // idempotent repeat

    const fresh = await payableJob(run.url);
    answers.push(['invalid_request', await rawUnlock(run, fresh.jobId, '{nope')]);
    answers.push([
      'payment_ref_mismatch',
      await rawUnlock(run, fresh.jobId, unlockBody('00000000-0000-4000-8000-000000000000')),
    ]);
    answers.push([
      'unknown_product',
      await rawUnlock(run, fresh.jobId, unlockBody(fresh.paymentRef, { product_id: 'x' })),
    ]);
    answers.push([
      'environment_not_allowed',
      await rawUnlock(run, fresh.jobId, unlockBody(fresh.paymentRef, { platform: 'ios', environment: 'test' })),
    ]);
    answers.push([
      'unauthorized',
      await rawUnlock(run, fresh.jobId, unlockBody(fresh.paymentRef), { partnerId: 'nobody' }),
    ]);
    answers.push([
      'not_found',
      await rawUnlock(run, 'eu-00000000-0000-4000-8000-000000000000', unlockBody(fresh.paymentRef)),
    ]);

    const other = await payableJob(run.url);
    answers.push([
      'transaction_already_used',
      await rawUnlock(run, other.jobId, unlockBody(other.paymentRef, { transaction_id: 'tx-1' })),
    ]);
    expect((await rawUnlock(run, fresh.jobId, unlockBody(fresh.paymentRef, { transaction_id: 'tx-2' }))).status).toBe(
      200,
    );
    answers.push([
      'already_paid',
      await rawUnlock(run, fresh.jobId, unlockBody(fresh.paymentRef, { transaction_id: 'tx-3' })),
    ]);
    const stuck = await payableJob(run.url);
    run.app.store.update({ ...run.app.store.get(stuck.jobId)!, status: JobStatus.processed });
    answers.push([
      'job_not_payable',
      await rawUnlock(run, stuck.jobId, unlockBody(stuck.paymentRef, { transaction_id: 'tx-9' })),
    ]);

    expect(answers.map(([label, r]) => (label === '200' ? r.status : codeOf(r.json)))).toEqual([
      200,
      'invalid_request',
      'payment_ref_mismatch',
      'unknown_product',
      'environment_not_allowed',
      'unauthorized',
      'not_found',
      'transaction_already_used',
      'already_paid',
      'job_not_payable',
    ]);
    for (const [, result] of answers) expectConforms('unlockJob', result);
  });

  it('getJob: unpaid, paid and the errors, through the client and raw signed requests', async () => {
    const { run, client } = await start();
    const { jobId, paymentRef } = await payableJob(run.url);

    const unpaid = await client.getJob(jobId);
    expect(unpaid.paid).toBe(false);
    expectConforms('getJob', await signedGet(run, partnerJobPath(jobId)));

    await rawUnlock(run, jobId, unlockBody(paymentRef));
    const paid = await client.getJob(jobId);
    expect(paid.paid).toBe(true);
    expect(paid.artifacts?.length).toBeGreaterThan(0);
    expectConforms('getJob', await signedGet(run, partnerJobPath(jobId)));

    expectConforms('getJob', await signedGet(run, partnerJobPath('eu-00000000-0000-4000-8000-000000000000')));
    expectConforms('getJob', await signedGet(run, partnerJobPath(jobId), { partnerId: 'test-backend' }));
    const unauthorized = await call(run.url, partnerJobPath(jobId));
    expect(unauthorized.status).toBe(401);
    expectConforms('getJob', unauthorized);
  });

  it('webhook-keys: valid for the contract and usable by the verifier', async () => {
    const { run } = await start();
    const result = await call(run.url, '/api/v1/partner/webhook-keys');
    expectConforms('getWebhookKeys', result);
    expect(validateWebhookKeys(result.json).ok).toBe(true);
  });

  it('job.paid: the dispatched body conforms and verifies with the library against the fake page keys', async () => {
    const { run, client, captured } = await start();
    const { jobId, paymentRef } = await payableJob(run.url);
    await client.unlock(jobId, {
      payment_ref: paymentRef,
      platform: 'test',
      product_id: 'dev.snap4id.test.photo',
      transaction_id: 'tx-1',
      environment: 'test',
    });
    await run.app.webhooks.idle();
    expect(captured).toHaveLength(1);
    const { headers, body } = captured[0]!;
    const event = JSON.parse(body) as unknown;
    const valid = validateJobPaidEvent(event);
    expect(valid.ok ? [] : valid.errors).toEqual([]);
    expect(event).toMatchObject({ job_id: jobId, payment_ref: paymentRef });

    // Keys fetched from the fake page like a partner does; and through the client's own verifier.
    const verifier = createWebhookVerifier({ keysUrl: `${run.url}/api/v1/partner/webhook-keys` });
    expect(await verifier.verify({ headers, rawBody: body })).toMatchObject({ ok: true, keyId: 'local-webhook-1' });
    expect(await client.verifyWebhook({ headers, rawBody: body })).toMatchObject({ ok: true });
  });
});
