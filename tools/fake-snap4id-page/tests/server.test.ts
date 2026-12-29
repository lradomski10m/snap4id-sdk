import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isJobId, isUuidV4, parseJobId } from '@snap4id-sdk/embed-protocol';
import { TEST_PRODUCT_ID } from '../src/server/partners';
import {
  appStoreReceipt,
  call,
  codeOf,
  fakeReceipt,
  newProcessedJob,
  payableJob,
  playReceipt,
  startPayment,
  startServer,
  tempDir,
  unlock,
  unlockBody,
  verify,
} from './helpers';

type ArtifactView = { code: string; url: string; mimeType: string; expiresAt: string };

describe('fake page server: page, jobs, files', () => {
  it('serves the page for new-job and resume URLs and the script', async () => {
    const { url } = await startServer();
    const embed = await call(url, '/embed/test-verifier');
    expect(embed.status).toBe(200);
    expect(embed.text).toContain('<div id="app">');
    expect((await call(url, '/embed/test-verifier/job/eu-abc')).status).toBe(200);
    expect((await call(url, '/page.js')).status).toBe(200);
    expect((await call(url, '/nope')).status).toBe(404);
  });

  it('creates zoned jobs with an expiry, processes them and 404s unknown ids', async () => {
    let clock = 1_000_000;
    const { url } = await startServer({ now: () => clock, jobTtlMs: 60_000 });
    const created = await call(url, '/api/jobs', {
      method: 'POST',
      body: { partnerId: 'test-verifier', surface: 'app' },
    });
    expect(created.status).toBe(201);
    const jobId = created.json.jobId as string;
    expect(isJobId(jobId)).toBe(true);
    expect(parseJobId(jobId)?.zone).toBe('eu');
    const job = await call(url, `/api/jobs/${jobId}`);
    expect(job.json.status).toBe('created');
    expect(job.json.expiresAt).toBe(new Date(1_060_000).toISOString());
    expect(job.json.paymentRefs).toBeUndefined();
    clock += 1;
    expect((await call(url, `/api/jobs/${jobId}/process`, { method: 'POST' })).json.status).toBe('processed');
    const missing = await call(url, '/api/jobs/eu-00000000-0000-4000-8000-000000000000');
    expect(missing.status).toBe(404);
    expect(codeOf(missing.json)).toBe('job_not_found');
    expect((await call(url, '/api/jobs/not-an-id')).status).toBe(404);
    const invalid = await call(url, '/api/jobs', { method: 'POST', body: {} });
    expect(invalid.status).toBe(400);
    expect(codeOf(invalid.json)).toBe('invalid_partner_id');
  });

  it('has no artifacts for an unpaid job and no files', async () => {
    const { url } = await startServer();
    const jobId = await newProcessedJob(url);
    expect((await call(url, `/api/jobs/${jobId}`)).json.artifacts).toEqual([]);
    expect((await call(url, `/files/${jobId}/snap4id-photo.jpg?expires=${Date.now() + 1000}`)).status).toBe(404);
  });

  it('lists artifacts of a paid job with expiresAt = the job expiry, the same links on every read', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    expect((await unlock(run, jobId, unlockBody(paymentRef))).status).toBe(200);
    const first = await call(run.url, `/api/jobs/${jobId}`);
    expect(first.json.status).toBe('paid');
    expect(first.json.orderCode).toMatch(/^[0-9A-Z]{6}$/);
    const artifacts = first.json.artifacts as ArtifactView[];
    expect(artifacts.map((a) => a.mimeType)).toEqual(['image/jpeg', 'image/jpeg', 'application/pdf']);
    for (const artifact of artifacts) {
      expect(artifact.expiresAt).toBe(first.json.expiresAt);
      expect(new URL(artifact.url).searchParams.get('expires')).toBe(String(Date.parse(artifact.expiresAt)));
      const file = await fetch(artifact.url);
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe(artifact.mimeType);
    }
    const again = await call(run.url, `/api/jobs/${jobId}`);
    expect((again.json.artifacts as ArtifactView[]).map((a) => a.url)).toEqual(artifacts.map((a) => a.url));
  });

  it('serves files only until the job expiry, then 410; tampered or missing parameters are refused', async () => {
    let clock = Date.now();
    const run = await startServer({ now: () => clock, jobTtlMs: 60 * 60 * 1000 });
    const { jobId, paymentRef } = await payableJob(run.url);
    await unlock(run, jobId, unlockBody(paymentRef), { now: clock });
    const firstUrl = ((await call(run.url, `/api/jobs/${jobId}`)).json.artifacts as ArtifactView[])[0]?.url as string;
    expect((await fetch(firstUrl)).status).toBe(200);
    const tampered = new URL(firstUrl);
    tampered.searchParams.set('expires', String(Number(tampered.searchParams.get('expires')) + 1000));
    expect((await fetch(tampered)).status).toBe(403);
    const bare = new URL(firstUrl);
    expect((await call(run.url, bare.pathname)).status).toBe(400);
    expect((await call(run.url, `/files/${jobId}/unknown.jpg?expires=${clock + 1000}`)).status).toBe(404);
    clock += 2 * 60 * 60 * 1000;
    expect((await fetch(firstUrl)).status).toBe(410);
  });

  it('answers an oversized body with 413 and no internal message', async () => {
    const { url } = await startServer();
    const result = await call(url, '/api/jobs', { method: 'POST', body: 'x'.repeat(1_100_000) });
    expect(result.status).toBe(413);
    expect(result.json).toEqual({ error: { code: 'body_too_large' } });
  });

  it('resets jobs, the ledger and the nonces', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const requestId = '6f1c2a4e-8d3b-4c5a-9e7f-0a1b2c3d4e5f';
    expect((await unlock(run, jobId, unlockBody(paymentRef), { requestId })).status).toBe(200);
    expect((await call(run.url, '/test/reset', { method: 'POST' })).status).toBe(200);
    expect((await call(run.url, `/api/jobs/${jobId}`)).status).toBe(404);
    // The ledger is empty again: the transaction may pay a new job; the request id may be used again.
    const next = await payableJob(run.url);
    expect((await unlock(run, next.jobId, unlockBody(next.paymentRef), { requestId })).status).toBe(200);
  });

  it('keeps jobs and the ledger across a restart with the same local dir', async () => {
    const dir = tempDir();
    const first = await startServer({ dir });
    const { jobId, paymentRef } = await payableJob(first.url);
    await unlock(first, jobId, unlockBody(paymentRef));
    const other = await payableJob(first.url);
    await first.app.close();
    const second = await startServer({ dir });
    const job = await call(second.url, `/api/jobs/${jobId}`);
    expect(job.json.status).toBe('paid');
    expect((job.json.payment as { data: { transaction_id: string } }).data.transaction_id).toBe('tx-1');
    // The older ref survives the restart, and the transaction stays single-use.
    const reused = await unlock(second, other.jobId, unlockBody(other.paymentRef));
    expect(codeOf(reused.json)).toBe('transaction_already_used');
  });

  it('ignores a snapshot of another format', async () => {
    const dir = tempDir();
    const { mkdirSync } = await import('node:fs');
    mkdirSync(join(dir, 'fake-snap4id'), { recursive: true });
    writeFileSync(join(dir, 'fake-snap4id', 'jobs.json'), JSON.stringify({ jobs: [{ jobId: 'eu-x' }] }));
    const { url } = await startServer({ dir });
    expect((await call(url, '/api/jobs/eu-x')).status).toBe(404);
  });

  it('answers 503 when the page script is not built', async () => {
    const publicDir = tempDir();
    writeFileSync(join(publicDir, 'index.html'), '<html></html>');
    const { url } = await startServer({ publicDir });
    expect((await call(url, '/page.js')).status).toBe(503);
    expect((await call(url, '/embed/x')).status).toBe(200);
  });

  it('no longer has the test unlock or complete-payment routes', async () => {
    const run = await startServer();
    const { jobId } = await payableJob(run.url);
    const old = await call(run.url, `/test/partner/jobs/${jobId}/unlock`, { method: 'POST', body: {} });
    expect(old.status).toBe(404);
    expect(old.json).toEqual({ error: { code: 'not_found' } });
    const complete = await call(run.url, `/api/jobs/${jobId}/complete-payment`, { method: 'POST', body: {} });
    expect(complete.status).toBe(404);
  });
});

describe('fake page server: embed config', () => {
  it('serves the public config subset for the table partners', async () => {
    const { url } = await startServer();
    const verifier = await call(url, '/api/v1/embed/partners/test-verifier');
    expect(verifier.status).toBe(200);
    expect(verifier.json).toEqual({
      partner_id: 'test-verifier',
      display_name: 'Test app (verifier mode)',
      document: 'us-pass',
      locale: 'en-us',
      done_screen: 'photo',
      trust_mode: 'verifier',
      verifier_url: `${url}/verifier`,
      theme: {},
      products: { ios: TEST_PRODUCT_ID, android: TEST_PRODUCT_ID, test: TEST_PRODUCT_ID },
    });
    const backend = await call(url, '/api/v1/embed/partners/test-backend');
    expect(backend.json.trust_mode).toBe('backend');
  });

  it('404s an unknown partner', async () => {
    const { url } = await startServer();
    for (const id of ['acme', 'constructor', '%E0%A4%A']) {
      const result = await call(url, `/api/v1/embed/partners/${id}`);
      expect(result.status).toBe(404);
      expect(result.json).toEqual({ error: { code: 'not_found' } });
    }
  });
});

describe('fake page server: host payment routes', () => {
  it('payment-start issues a fresh lower-case v4 ref each call and keeps the older ones', async () => {
    const { url } = await startServer();
    const jobId = await newProcessedJob(url);
    const start = (platform: string) =>
      call(url, `/api/jobs/${jobId}/payment-start`, { method: 'POST', body: { data: { platform } } });
    const first = await start('ios');
    expect(first.status).toBe(200);
    const payment = first.json.payment as { provider: string; status: string; data: Record<string, unknown> };
    expect(payment.provider).toBe('host');
    expect(payment.status).toBe('started');
    const ref = payment.data.payment_ref as string;
    expect(isUuidV4(ref)).toBe(true);
    expect(payment.data).toEqual({
      product_id: TEST_PRODUCT_ID,
      payment_ref: ref,
      store_binding: { app_account_token: ref, obfuscated_profile_id: ref },
      platform: 'ios',
      ref_count: 1,
    });
    const second = await start('android');
    const data = (second.json.payment as { data: Record<string, unknown> }).data;
    expect(data.payment_ref).not.toBe(ref);
    expect(data.ref_count).toBe(2);
    expect(data.platform).toBe('android');
    expect((await call(url, `/api/jobs/${jobId}`)).json.status).toBe('payment');
  });

  it('payment-start refuses an unprocessed or paid job and an invalid body', async () => {
    const run = await startServer();
    const created = await call(run.url, '/api/jobs', {
      method: 'POST',
      body: { partnerId: 'test-verifier', surface: 'app' },
    });
    const id = created.json.jobId as string;
    const start = (body: unknown) => call(run.url, `/api/jobs/${id}/payment-start`, { method: 'POST', body });
    const early = await start({ data: { platform: 'test' } });
    expect(early.status).toBe(409);
    expect(codeOf(early.json)).toBe('job_not_payable');
    await call(run.url, `/api/jobs/${id}/process`, { method: 'POST' });
    for (const body of [{}, { platform: 'test' }, '{nope']) {
      const result = await start(body);
      expect(result.status).toBe(400);
      expect(codeOf(result.json)).toBe('invalid_request');
    }
    // A website's platform on an app's job.
    expect(codeOf((await start({ data: { platform: 'web' } })).json)).toBe('invalid_platform');
    const ref = await startPayment(run.url, id);
    await unlock(run, id, unlockBody(ref));
    expect(codeOf((await start({ data: { platform: 'test' } })).json)).toBe('job_not_payable');
  });

  it('payment-update records the client event and never changes the paid state', async () => {
    const { url } = await startServer();
    const jobId = await newProcessedJob(url);
    const update = (data: unknown) =>
      call(url, `/api/jobs/${jobId}/payment-update`, { method: 'POST', body: { data } });
    expect(codeOf((await update({ event: 'iap_started', platform: 'ios' })).json)).toBe('job_not_payable');
    await startPayment(url, jobId, 'ios');
    const ok = await update({ event: 'iap_cancelled', platform: 'ios' });
    expect(ok.status).toBe(200);
    expect((ok.json.payment as { data: { last_client_event: string } }).data.last_client_event).toBe('iap_cancelled');
    expect((await update({ event: 'iap_bogus', platform: 'ios' })).status).toBe(400);
    expect((await update({ event: 'iap_pending' })).status).toBe(400);
    expect((await call(url, `/api/jobs/${jobId}`)).json.status).toBe('payment');
  });

  it('payment-complete is 409 awaiting_unlock until paid, then 200 { payment }', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url, 'test-backend');
    const complete = () => call(run.url, `/api/jobs/${jobId}/payment-complete`, { method: 'POST', body: {} });
    const waiting = await complete();
    expect(waiting.status).toBe(409);
    expect(waiting.json).toEqual({ error: { code: 'awaiting_unlock' } });
    await unlock(run, jobId, unlockBody(paymentRef), { partnerId: 'test-backend' });
    const done = await complete();
    expect(done.status).toBe(200);
    expect((done.json.payment as { data: { transaction_id: string } }).data.transaction_id).toBe('tx-1');
    const bad = await call(run.url, `/api/jobs/${jobId}/payment-complete`, { method: 'POST', body: '{nope' });
    expect(bad.status).toBe(400);
  });
});

describe('fake page server: verifier stand-in', () => {
  const request = (jobId: string, paymentRef: string, receipt: unknown, extra: Record<string, unknown> = {}) => ({
    partner_id: 'test-verifier',
    job_id: jobId,
    payment_ref: paymentRef,
    receipt,
    ...extra,
  });

  it('pays the job for a bound fake receipt, unlocked by the verifier key, with the host price', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const price = { amount_minor: 1999, currency: 'PLN' };
    const result = await verify(run.url, request(jobId, paymentRef, fakeReceipt(paymentRef), { price }));
    expect(result.status).toBe(200);
    expect(result.json).toEqual({ status: 'paid' });
    const job = await call(run.url, `/api/jobs/${jobId}`);
    expect(job.json.status).toBe('paid');
    const data = (job.json.payment as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({
      unlock_platform: 'test',
      unlock_product_id: TEST_PRODUCT_ID,
      transaction_id: 'tx-1',
      environment: 'test',
      store_price: price,
      price_source: 'host',
      unlock_payment_ref: paymentRef,
      unlocked_by_key_id: run.keys.verifier.keyId,
    });
    // Same receipt again: idempotent.
    expect((await verify(run.url, request(jobId, paymentRef, fakeReceipt(paymentRef)))).status).toBe(200);
  });

  it('prefers the JWS price (store) over the host price and reads the JWS environment', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url, 'test-verifier', 'ios');
    const receipt = appStoreReceipt(paymentRef.toUpperCase(), { environment: 'Xcode', price: 19990, currency: 'PLN' });
    const result = await verify(
      run.url,
      request(jobId, paymentRef, receipt, { price: { amount_minor: 1, currency: 'EUR' } }),
    );
    expect(result.status).toBe(200);
    const data = ((await call(run.url, `/api/jobs/${jobId}`)).json.payment as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({
      unlock_platform: 'ios',
      environment: 'xcode',
      store_price: { amount_minor: 1999, currency: 'PLN' },
      price_source: 'store',
      original_transaction_id: '2000001',
    });
  });

  it('unlocks without a price when neither the JWS nor the host has one; Play test purchases are sandbox', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url, 'test-verifier', 'android');
    const result = await verify(run.url, request(jobId, paymentRef, playReceipt(paymentRef, { purchaseType: 0 })));
    expect(result.status).toBe(200);
    const data = ((await call(run.url, `/api/jobs/${jobId}`)).json.payment as { data: Record<string, unknown> }).data;
    expect(data.environment).toBe('sandbox');
    expect(data.unlock_platform).toBe('android');
    expect(data.transaction_id).toBe('GPA.1234-5678');
    expect(data.store_price).toBeUndefined();
    expect(data.price_source).toBeUndefined();
  });

  it('answers the receipt 400 codes', async () => {
    const run = await startServer({ allowedEnvironments: ['production', 'sandbox', 'test'] });
    const { jobId, paymentRef } = await payableJob(run.url);
    const other = await payableJob(run.url);
    const expectCode = async (body: Record<string, unknown>, status: number, code: string) => {
      const result = await verify(run.url, body);
      expect([result.status, codeOf(result.json)]).toEqual([status, code]);
    };
    const { testOnly: _t, ...unmarked } = fakeReceipt(paymentRef);
    await expectCode(request(jobId, paymentRef, unmarked), 400, 'invalid_receipt');
    await expectCode(request(jobId, paymentRef, { kind: 'app-store', jws: 'a.!!!.c' }), 400, 'invalid_receipt');
    await expectCode(request(jobId, paymentRef, fakeReceipt(other.paymentRef)), 400, 'binding_mismatch');
    await expectCode(request(jobId, paymentRef, appStoreReceipt(undefined)), 400, 'binding_mismatch');
    await expectCode(
      request(jobId, paymentRef, fakeReceipt(paymentRef, 'tx-1', 'other.product')),
      400,
      'unknown_product',
    );
    await expectCode(
      request(jobId, paymentRef, appStoreReceipt(paymentRef, { environment: 'Xcode' })),
      400,
      'environment_not_allowed',
    );
    await expectCode(request(jobId, paymentRef, appStoreReceipt(paymentRef)), 400, 'environment_not_allowed');
    // A ref bound in the receipt but issued for another job: the unlock decision's own code.
    await expectCode(request(jobId, other.paymentRef, fakeReceipt(other.paymentRef)), 400, 'payment_ref_mismatch');
    await expectCode({ partner_id: 'test-verifier', job_id: jobId, payment_ref: paymentRef }, 400, 'invalid_request');
    await expectCode(
      request(jobId, paymentRef, fakeReceipt(paymentRef), { price: { amount_minor: -1, currency: 'PLN' } }),
      400,
      'invalid_request',
    );
    expect((await call(run.url, `/api/jobs/${jobId}`)).json.status).toBe('payment');
  });

  it('answers 409 already_paid and transaction_already_used', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const second = await startPayment(run.url, jobId);
    expect((await verify(run.url, request(jobId, paymentRef, fakeReceipt(paymentRef, 'tx-1')))).status).toBe(200);
    // The job's older and newer refs both bind; a second transaction on the paid job is a duplicate purchase.
    const duplicate = await verify(run.url, request(jobId, second, fakeReceipt(second, 'tx-2')));
    expect([duplicate.status, codeOf(duplicate.json)]).toEqual([409, 'already_paid']);
    const other = await payableJob(run.url);
    const reused = await verify(run.url, request(other.jobId, other.paymentRef, fakeReceipt(other.paymentRef, 'tx-2')));
    expect([reused.status, codeOf(reused.json)]).toEqual([409, 'transaction_already_used']);
  });

  it('404s a backend-mode or unknown partner and another partner job', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    for (const partner of ['test-backend', 'acme']) {
      const result = await verify(run.url, {
        ...request(jobId, paymentRef, fakeReceipt(paymentRef)),
        partner_id: partner,
      });
      expect([result.status, codeOf(result.json)]).toEqual([404, 'not_found']);
    }
    const backendJob = await payableJob(run.url, 'test-backend');
    const foreign = await verify(
      run.url,
      request(backendJob.jobId, backendJob.paymentRef, fakeReceipt(backendJob.paymentRef)),
    );
    expect([foreign.status, codeOf(foreign.json)]).toEqual([404, 'not_found']);
  });
});
