import { afterEach, describe, expect, it } from 'vitest';
import {
  JOB_ID,
  PAYMENT_REF,
  PRODUCT_ID,
  apiErrors,
  fakePartnerClient,
  fakeReceipt,
  partnerConfig,
  playKeys,
  playReceipt,
  purchaseBody,
  startBackend,
  type Backend,
} from './helpers';

let backend: Backend | undefined;
afterEach(async () => {
  await backend?.stop();
  backend = undefined;
});

describe('POST /purchases', () => {
  it('unlocks with a fake receipt (platform test, environment test) and answers 200', async () => {
    backend = await startBackend();
    const answer = await backend.post('/purchases', purchaseBody());
    expect(answer).toEqual({ status: 200, body: { unlocked: true, transactionId: 'f1e2d3c4', orderCode: 'ABC123' } });
    expect(backend.client.unlockCalls).toHaveLength(1);
    expect(backend.client.unlockCalls[0]).toMatchObject({
      jobId: JOB_ID,
      input: {
        payment_ref: PAYMENT_REF,
        platform: 'test',
        product_id: PRODUCT_ID,
        environment: 'test',
        transaction_id: 'f1e2d3c4',
      },
    });
    expect(backend.client.unlockCalls[0]!.input).not.toHaveProperty('price');
    expect(backend.state.data.purchases['f1e2d3c4']).toMatchObject({ state: 'unlocked', orderCode: 'ABC123' });
    expect(backend.state.data.jobs[JOB_ID]).toMatchObject({ state: 'paid_pending_files' });
  });

  it('verifies a Play receipt offline and reports the host price as the host price', async () => {
    const keys = playKeys();
    backend = await startBackend({
      partnerConfig: partnerConfig(keys, ['test', 'production']),
      deployment: 'production',
    });
    const price = { amount_minor: 1999, currency: 'PLN' };
    const answer = await backend.post('/purchases', purchaseBody({ receipt: playReceipt(keys), price }));
    expect(answer.status).toBe(200);
    expect(backend.client.unlockCalls[0]!.input).toMatchObject({
      platform: 'android',
      environment: 'production',
      price,
      price_source: 'host',
      transaction_id: 'GPA.1234-5678-9012-34567',
    });
  });

  it.each([
    [
      'a receipt for another payment ref',
      { receipt: fakeReceipt('11111111-2222-4333-8444-555555555555') },
      'binding_mismatch',
    ],
    ['an unknown product', { receipt: fakeReceipt(PAYMENT_REF, 'other.product') }, 'unknown_product'],
  ])('refuses %s without calling Snap4ID', async (_name, overrides, code) => {
    backend = await startBackend();
    const answer = await backend.post('/purchases', purchaseBody(overrides));
    expect(answer).toEqual({ status: 400, body: { error: code } });
    expect(backend.client.unlockCalls).toHaveLength(0);
  });

  it('refuses a fake receipt when test receipts are not accepted, and a disallowed environment', async () => {
    backend = await startBackend({ deployment: 'production' });
    expect((await backend.post('/purchases', purchaseBody())).body).toEqual({ error: 'invalid_receipt' });
    await backend.stop();
    backend = await startBackend({ partnerConfig: partnerConfig(undefined, ['sandbox']) });
    expect((await backend.post('/purchases', purchaseBody())).body).toEqual({ error: 'environment_not_allowed' });
    expect(backend.client.unlockCalls).toHaveLength(0);
  });

  it.each([
    ['payment_ref_mismatch', 400],
    ['unknown_product', 400],
    ['environment_not_allowed', 400],
  ])('passes Snap4ID refusal %s on as %i', async (code, status) => {
    const client = fakePartnerClient();
    const { PaymentRefMismatchError, UnknownProductError, EnvironmentNotAllowedError } =
      await import('@snap4id-sdk/partner-api');
    const classes = {
      payment_ref_mismatch: PaymentRefMismatchError,
      unknown_product: UnknownProductError,
      environment_not_allowed: EnvironmentNotAllowedError,
    } as const;
    client.unlockAnswers = [new classes[code as keyof typeof classes]({ operation: 'unlockJob', attempts: 1 })];
    backend = await startBackend({ client });
    expect(await backend.post('/purchases', purchaseBody())).toEqual({ status, body: { error: code } });
    expect(backend.state.data.purchases).toEqual({});
  });

  it('maps not_found, transaction_already_used and job_not_payable', async () => {
    const client = fakePartnerClient();
    backend = await startBackend({ client });
    client.unlockAnswers = [apiErrors.notFound()];
    expect(await backend.post('/purchases', purchaseBody())).toEqual({ status: 404, body: { error: 'not_found' } });
    client.unlockAnswers = [apiErrors.transactionUsed()];
    expect(await backend.post('/purchases', purchaseBody())).toEqual({
      status: 409,
      body: { error: 'transaction_already_used' },
    });
    client.unlockAnswers = [apiErrors.notPayable()];
    expect(await backend.post('/purchases', purchaseBody())).toEqual({
      status: 409,
      body: { error: 'job_not_payable' },
    });
  });

  it('records a refund due once and logs it once when the job was already paid', async () => {
    const client = fakePartnerClient();
    client.unlockAnswers = [apiErrors.alreadyPaid()];
    backend = await startBackend({ client });
    for (let i = 0; i < 2; i += 1) {
      expect(await backend.post('/purchases', purchaseBody())).toEqual({
        status: 409,
        body: { error: 'already_paid' },
      });
    }
    expect(backend.state.data.purchases['f1e2d3c4']?.state).toBe('refund_due');
    expect(Object.values(backend.state.data.purchases)).toHaveLength(1);
    expect(backend.logs.filter((line) => line.includes('REFUND DUE'))).toHaveLength(1);
    expect(client.unlockCalls).toHaveLength(1);
  });

  it('keeps a retryable failure as unlock_pending and answers 502', async () => {
    const client = fakePartnerClient();
    client.unlockAnswers = [apiErrors.network()];
    backend = await startBackend({ client });
    expect(await backend.post('/purchases', purchaseBody())).toEqual({ status: 502, body: { error: 'unlock_failed' } });
    expect(backend.state.data.purchases['f1e2d3c4']?.state).toBe('unlock_pending');
  });

  it('answers 502 without keeping the purchase when Snap4ID rejects our signature (configuration)', async () => {
    const client = fakePartnerClient();
    client.unlockAnswers = [apiErrors.unauthorized()];
    backend = await startBackend({ client });
    expect(await backend.post('/purchases', purchaseBody())).toEqual({ status: 502, body: { error: 'unlock_failed' } });
    expect(backend.state.data.purchases).toEqual({});
    expect(backend.logs.some((line) => line.includes('"level":"error"'))).toBe(true);
  });

  it('answers a repeat after success from the record, without another unlock', async () => {
    backend = await startBackend();
    await backend.post('/purchases', purchaseBody());
    const before = JSON.stringify(backend.state.data);
    expect(await backend.post('/purchases', purchaseBody())).toEqual({
      status: 200,
      body: { unlocked: true, transactionId: 'f1e2d3c4', orderCode: 'ABC123' },
    });
    expect(backend.client.unlockCalls).toHaveLength(1);
    expect(JSON.stringify(backend.state.data)).toBe(before);
  });

  it('refuses a transaction already used for another job', async () => {
    backend = await startBackend();
    await backend.post('/purchases', purchaseBody());
    const other = await backend.post('/purchases', purchaseBody({ jobId: 'eu-2b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b' }));
    expect(other).toEqual({ status: 409, body: { error: 'transaction_already_used' } });
  });

  it.each([
    ['not JSON', '{nope'],
    ['no job id', { paymentRef: PAYMENT_REF, receipt: fakeReceipt() }],
    ['a bad job id', purchaseBody({ jobId: 'job-1' })],
    ['a bad payment ref', purchaseBody({ paymentRef: 'nope' })],
    ['a bad receipt', purchaseBody({ receipt: { kind: 'fake' } })],
    ['a bad price', purchaseBody({ price: { amount_minor: -1, currency: 'pln' } })],
  ])('answers 400 invalid_request for %s', async (_name, body) => {
    backend = await startBackend();
    expect(await backend.post('/purchases', body)).toEqual({ status: 400, body: { error: 'invalid_request' } });
  });

  it('answers 413, 404 and 405 as the contract says, and serves /health', async () => {
    backend = await startBackend();
    const big = await backend.post('/purchases', 'x'.repeat(300 * 1024));
    expect(big).toEqual({ status: 413, body: { error: 'too_large' } });
    expect((await fetch(`${backend.url}/nowhere`)).status).toBe(404);
    expect((await fetch(`${backend.url}/purchases`)).status).toBe(405);
    const health = await fetch(`${backend.url}/health`);
    expect(await health.json()).toEqual({ ok: true, partnerId: 'test-backend' });
  });
});
