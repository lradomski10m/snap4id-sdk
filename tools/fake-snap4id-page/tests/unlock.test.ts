import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PartnerHeaders, type KeyResolver } from '@snap4id-sdk/embed-protocol/node';
import { JobStatus } from '../src/server/jobs';
import { DEFAULT_PARTNERS, PartnerStatus } from '../src/server/partners';
import {
  call,
  codeOf,
  payableJob,
  signedUnlock,
  startPayment,
  startServer,
  unlock,
  unlockBody,
  type Running,
} from './helpers';

const UNAUTHORIZED = { error: { code: 'unauthorized' } };

async function expectRefused(result: Awaited<ReturnType<typeof call>>, status: number, code: string) {
  expect([result.status, codeOf(result.json)]).toEqual([status, code]);
}

/** Expect a 401 with the identical body and the given reason in the server log only. */
async function expectUnauthorized(run: Running, result: Awaited<ReturnType<typeof call>>, reason: string) {
  expect(result.status).toBe(401);
  expect(result.json).toEqual(UNAUTHORIZED);
  expect(result.text).not.toContain(reason);
  expect(run.logs.at(-1)).toContain(`unauthorized (${reason})`);
}

const stranger = () => generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

describe('signed unlock: success', () => {
  it('pays the job, records the unlock in payment.data and answers { job_id, status, order_code }', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const price = { amount_minor: 1999, currency: 'PLN' };
    const result = await unlock(
      run,
      jobId,
      unlockBody(paymentRef, { original_transaction_id: 'otx-1', price, price_source: 'host', receipt: { any: 1 } }),
    );
    expect(result.status).toBe(200);
    const job = await call(run.url, `/api/jobs/${jobId}`);
    expect(result.json).toEqual({ job_id: jobId, status: 'paid', order_code: job.json.orderCode });
    expect(job.json.status).toBe('paid');
    expect((job.json.payment as { data: Record<string, unknown> }).data).toMatchObject({
      unlock_platform: 'test',
      unlock_product_id: 'dev.snap4id.test.photo',
      transaction_id: 'tx-1',
      original_transaction_id: 'otx-1',
      environment: 'test',
      store_price: price,
      price_source: 'host',
      unlock_payment_ref: paymentRef,
      unlocked_by_key_id: run.keys.partner.keyId,
    });
    expect((job.json.artifacts as unknown[]).length).toBe(3);
  });

  it('accepts an older payment ref of the job', async () => {
    const run = await startServer();
    const { jobId, paymentRef: older } = await payableJob(run.url);
    await startPayment(run.url, jobId);
    expect((await unlock(run, jobId, unlockBody(older))).status).toBe(200);
  });

  it('accepts the snap4id-verifier key of the partner (label snap4id-verifier)', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const result = await unlock(run, jobId, unlockBody(paymentRef), {
      privateKeyPem: run.keys.verifier.privateKeyPem,
      keyId: run.keys.verifier.keyId,
    });
    expect(result.status).toBe(200);
  });

  it('is idempotent for the same transaction (same body)', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const first = await unlock(run, jobId, unlockBody(paymentRef));
    const again = await unlock(run, jobId, unlockBody(paymentRef));
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
  });

  it('a repeat of the paying unlock answers the same 200 after the product or environment is no longer accepted', async () => {
    const partners = { ...DEFAULT_PARTNERS };
    const allowedEnvironments = ['production', 'sandbox', 'test'];
    const run = await startServer({ partners, allowedEnvironments });
    const { jobId, paymentRef } = await payableJob(run.url);
    const first = await unlock(run, jobId, unlockBody(paymentRef));
    expect(first.status).toBe(200);
    // The partner drops the product, and the deployment stops accepting the environment.
    const original = DEFAULT_PARTNERS['test-verifier']!;
    partners['test-verifier'] = { ...original, products: { ios: 'x.ios', android: 'x.android', test: 'x.test' } };
    allowedEnvironments.splice(0, allowedEnvironments.length, 'production');
    const again = await unlock(run, jobId, unlockBody(paymentRef));
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
    // A different transaction is still judged by product first, and a wrong ref still wins over the repeat.
    await expectRefused(
      await unlock(run, jobId, unlockBody(paymentRef, { transaction_id: 'tx-2' })),
      400,
      'unknown_product',
    );
    await expectRefused(
      await unlock(run, jobId, unlockBody('2f1e6b5a-3c4d-4e5f-8a9b-0c1d2e3f4a5b')),
      400,
      'payment_ref_mismatch',
    );
  });

  it('signs the path without the query string', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const { path, raw, headers } = signedUnlock(run.keys, jobId, unlockBody(paymentRef));
    expect((await call(run.url, `${path}?trace=1`, { method: 'POST', body: raw, headers })).status).toBe(200);
  });
});

describe('signed unlock: step 1, signing v1 (401 unauthorized, reason only logged)', () => {
  it('missing_headers and malformed_headers', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const { path, raw, headers } = signedUnlock(run.keys, jobId, unlockBody(paymentRef));
    const { [PartnerHeaders.signature]: _sig, ...withoutSignature } = headers;
    await expectUnauthorized(
      run,
      await call(run.url, path, { method: 'POST', body: raw, headers: withoutSignature }),
      'missing_headers',
    );
    await expectUnauthorized(
      run,
      await call(run.url, path, {
        method: 'POST',
        body: raw,
        headers: { ...headers, [PartnerHeaders.requestId]: 'x' },
      }),
      'malformed_headers',
    );
  });

  it('unknown_partner, partner_inactive, unknown_key, key_revoked', async () => {
    const inactive = {
      ...DEFAULT_PARTNERS,
      'test-verifier': { ...DEFAULT_PARTNERS['test-verifier']!, status: PartnerStatus.inactive },
    };
    const run = await startServer({ partners: inactive });
    const jobId = 'eu-00000000-0000-4000-8000-000000000000';
    const body = unlockBody('00000000-0000-4000-8000-000000000000');
    await expectUnauthorized(run, await unlock(run, jobId, body, { partnerId: 'acme' }), 'unknown_partner');
    await expectUnauthorized(run, await unlock(run, jobId, body), 'partner_inactive');
    await expectUnauthorized(
      run,
      await unlock(run, jobId, body, { partnerId: 'test-backend', keyId: 'nope' }),
      'unknown_key',
    );
    const revoked: KeyResolver = (partnerId) =>
      Promise.resolve({
        partner: 'active',
        key: { partnerId, publicKeyPem: run.keys.partner.publicKeyPem, status: 'revoked', label: 'partner' },
      });
    const second = await startServer({ keys: revoked });
    await expectUnauthorized(second, await unlock(second, jobId, body), 'key_revoked');
  });

  it('timestamp_skew beyond 5 minutes', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const old = await unlock(run, jobId, unlockBody(paymentRef), { now: Date.now() - 301_000 });
    await expectUnauthorized(run, old, 'timestamp_skew');
  });

  it('bad_signature for another key and for badly encoded signatures', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    await expectUnauthorized(
      run,
      await unlock(run, jobId, unlockBody(paymentRef), { privateKeyPem: stranger() }),
      'bad_signature',
    );
    const { path, raw, headers } = signedUnlock(run.keys, jobId, unlockBody(paymentRef));
    const signature = headers[PartnerHeaders.signature];
    const bytes = Buffer.from(signature, 'base64');
    for (const encoded of [
      bytes.toString('base64url'),
      signature.replace(/=+$/, ''),
      `${signature.slice(0, 10)} ${signature.slice(10)}`, // inner whitespace (edges are trimmed by HTTP)
      bytes.subarray(0, 63).toString('base64'),
    ]) {
      const result = await call(run.url, path, {
        method: 'POST',
        body: raw,
        headers: { ...headers, [PartnerHeaders.signature]: encoded },
      });
      await expectUnauthorized(run, result, 'bad_signature');
    }
    // A body other than the signed one.
    const tampered = await call(run.url, path, { method: 'POST', body: `${raw} `, headers });
    await expectUnauthorized(run, tampered, 'bad_signature');
    expect((await call(run.url, `/api/jobs/${jobId}`)).json.status).toBe('payment');
  });

  it('nonce_replay for a reused request id (even with a fresh signature)', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const requestId = '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed';
    expect((await unlock(run, jobId, unlockBody(paymentRef), { requestId })).status).toBe(200);
    await expectUnauthorized(run, await unlock(run, jobId, unlockBody(paymentRef), { requestId }), 'nonce_replay');
  });

  it('a failing key registry is 503, not 401', async () => {
    const run = await startServer({ keys: () => Promise.reject(new Error('down')) });
    const result = await unlock(run, 'eu-00000000-0000-4000-8000-000000000000', {});
    expect(result.status).toBe(503);
  });
});

describe('signed unlock: steps 1b–8', () => {
  it('invalid_request for a non-JSON or schema-invalid body, and price without price_source', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const price = { amount_minor: 100, currency: 'PLN' };
    const bodies: unknown[] = [
      '{nope',
      '[]',
      unlockBody(paymentRef, { platform: 'web' }),
      unlockBody(paymentRef, { product_id: '' }),
      unlockBody(paymentRef, { transaction_id: undefined }),
      unlockBody(paymentRef, { environment: undefined }),
      unlockBody(paymentRef, { original_transaction_id: 5 }),
      unlockBody(paymentRef, { price }),
      unlockBody(paymentRef, { price, price_source: 'partner' }),
      unlockBody(paymentRef, { price: { amount_minor: 1.5, currency: 'PLN' }, price_source: 'host' }),
      unlockBody(paymentRef, { price_source: 'host' }),
    ];
    for (const body of bodies) await expectRefused(await unlock(run, jobId, body), 400, 'invalid_request');
    expect((await call(run.url, `/api/jobs/${jobId}`)).json.status).toBe('payment');
  });

  it('invalid_request for an environment outside the contract enum; an upper-case payment_ref is the same ref', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    await expectRefused(
      await unlock(run, jobId, unlockBody(paymentRef, { platform: 'ios', environment: 'staging' })),
      400,
      'invalid_request',
    );
    expect((await unlock(run, jobId, unlockBody(paymentRef, { payment_ref: paymentRef.toUpperCase() }))).status).toBe(
      200,
    );
  });

  it('not_found with identical bodies for a missing job and another partner job', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const missing = await unlock(run, 'eu-00000000-0000-4000-8000-000000000000', unlockBody(paymentRef));
    const foreign = await unlock(run, jobId, unlockBody(paymentRef), { partnerId: 'test-backend' });
    const garbage = await unlock(run, 'not-a-job', unlockBody(paymentRef));
    for (const result of [missing, foreign, garbage]) {
      expect(result.status).toBe(404);
      expect(result.json).toEqual({ error: { code: 'not_found' } });
    }
  });

  it('payment_ref_mismatch for a ref of another job or never issued', async () => {
    const run = await startServer();
    const { jobId } = await payableJob(run.url);
    const other = await payableJob(run.url);
    await expectRefused(await unlock(run, jobId, unlockBody(other.paymentRef)), 400, 'payment_ref_mismatch');
    await expectRefused(
      await unlock(run, jobId, unlockBody('2f1e6b5a-3c4d-4e5f-8a9b-0c1d2e3f4a5b')),
      400,
      'payment_ref_mismatch',
    );
  });

  it('unknown_product', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    await expectRefused(
      await unlock(run, jobId, unlockBody(paymentRef, { product_id: 'other.product' })),
      400,
      'unknown_product',
    );
    await expectRefused(
      await unlock(run, jobId, unlockBody(paymentRef, { platform: 'ios', product_id: 'other.product' })),
      400,
      'unknown_product',
    );
  });

  it('environment_not_allowed: the allow-list and platform consistency', async () => {
    const run = await startServer({ allowedEnvironments: ['production', 'sandbox', 'test'] });
    const { jobId, paymentRef } = await payableJob(run.url);
    const cases: Record<string, unknown>[] = [
      { platform: 'ios', environment: 'xcode' }, // not in the allow-list
      { platform: 'ios', environment: 'test' }, // test only with the test platform
      { platform: 'test', environment: 'production' },
    ];
    for (const overrides of cases) {
      await expectRefused(await unlock(run, jobId, unlockBody(paymentRef, overrides)), 400, 'environment_not_allowed');
    }
    const defaults = await startServer();
    const job = await payableJob(defaults.url);
    await expectRefused(
      await unlock(defaults, job.jobId, unlockBody(job.paymentRef, { platform: 'android', environment: 'xcode' })),
      400,
      'environment_not_allowed',
    );
    expect(
      (await unlock(defaults, job.jobId, unlockBody(job.paymentRef, { platform: 'ios', environment: 'xcode' }))).status,
    ).toBe(200);
  });

  it('already_paid for another transaction on the paid job, then transaction_already_used elsewhere', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    await unlock(run, jobId, unlockBody(paymentRef, { transaction_id: 'tx-1' }));
    await expectRefused(
      await unlock(run, jobId, unlockBody(paymentRef, { transaction_id: 'tx-2' })),
      409,
      'already_paid',
    );
    // Repeating the refused transaction on the same job stays already_paid.
    await expectRefused(
      await unlock(run, jobId, unlockBody(paymentRef, { transaction_id: 'tx-2' })),
      409,
      'already_paid',
    );
    const other = await payableJob(run.url);
    await expectRefused(
      await unlock(run, other.jobId, unlockBody(other.paymentRef, { transaction_id: 'tx-2' })),
      409,
      'transaction_already_used',
    );
  });

  it('transaction_already_used for a transaction that paid another job, paid or not', async () => {
    const run = await startServer();
    const first = await payableJob(run.url);
    const second = await payableJob(run.url);
    await unlock(run, first.jobId, unlockBody(first.paymentRef));
    await expectRefused(
      await unlock(run, second.jobId, unlockBody(second.paymentRef)),
      409,
      'transaction_already_used',
    );
    await unlock(run, second.jobId, unlockBody(second.paymentRef, { transaction_id: 'tx-9' }));
    // Paid with tx-9; tx-1 belongs to the first job.
    await expectRefused(
      await unlock(run, second.jobId, unlockBody(second.paymentRef)),
      409,
      'transaction_already_used',
    );
    // The same transaction id on another platform is another transaction.
    const third = await payableJob(run.url, 'test-verifier', 'ios');
    expect(
      (await unlock(run, third.jobId, unlockBody(third.paymentRef, { platform: 'ios', environment: 'sandbox' })))
        .status,
    ).toBe(200);
  });

  it('job_not_payable for a job that is neither paid nor in payment', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await payableJob(run.url);
    const job = run.app.store.get(jobId)!;
    run.app.store.update({ ...job, status: JobStatus.processed });
    await expectRefused(await unlock(run, jobId, unlockBody(paymentRef)), 409, 'job_not_payable');
  });
});
