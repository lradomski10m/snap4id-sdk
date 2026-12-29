/** The website side of the server: web partners, payment, the unlock rules for websites, faults, the script. */
import { describe, expect, it } from 'vitest';
import { validateJobPaidEvent, validateResponse, type OperationId } from '@snap4id-sdk/partner-api/contract';
import { VERIFIED_HEADER } from '../src/shared';
import { JobStatus } from '../src/server/jobs';
import { DEFAULT_WEB_ORIGINS, defaultPartners, parseWebOrigins } from '../src/server/partners';
import {
  call,
  codeOf,
  payableJob,
  signedGet,
  partnerJobPath,
  startServer,
  unlock,
  unlockBody,
  type Running,
} from './helpers';

const PARTNER = 'test-web-partner';
const SNAP4ID = 'test-web-snap4id';
const HOOK = 'http://partner.test/hook';

async function webJob(url: string, partnerId = PARTNER) {
  const created = await call(url, '/api/jobs', { method: 'POST', body: { partnerId, surface: 'web' } });
  const jobId = created.json.jobId as string;
  await call(url, `/api/jobs/${jobId}/process`, { method: 'POST' });
  return jobId;
}

const start = (url: string, jobId: string, platform = 'web') =>
  call(url, `/api/jobs/${jobId}/payment-start`, { method: 'POST', body: { data: { platform } } });

async function webPayable(url: string, partnerId = PARTNER) {
  const jobId = await webJob(url, partnerId);
  const started = await start(url, jobId);
  return { jobId, paymentRef: (started.json.payment as { data: { payment_ref: string } }).data.payment_ref };
}

const webBody = (paymentRef: string, overrides: Record<string, unknown> = {}) => ({
  payment_ref: paymentRef,
  platform: 'web',
  transaction_id: 'grant-1',
  environment: 'production',
  ...overrides,
});

const webUnlock = (run: Running, jobId: string, body: unknown, partnerId = PARTNER) =>
  unlock(run, jobId, body, { partnerId });

const statusAndCode = (result: Awaited<ReturnType<typeof call>>) => [result.status, codeOf(result.json)];

function expectConforms(operation: OperationId, result: Awaited<ReturnType<typeof call>>) {
  const validation = validateResponse(operation, result.status, result.json);
  expect(validation.ok ? [] : validation.errors, `${operation} ${result.status} ${result.text}`).toEqual([]);
}

async function webhooks() {
  const bodies: Record<string, unknown>[] = [];
  const table = defaultPartners();
  const partners = Object.fromEntries(Object.entries(table).map(([id, p]) => [id, { ...p, webhookUrl: HOOK }]));
  const run = await startServer({
    partners,
    webhookFetch: (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(init.body as string) as Record<string, unknown>);
      return { status: 200 } as Response;
    }) as unknown as typeof fetch,
  });
  return { run, bodies };
}

describe('web partners', () => {
  it('publishes the web block, and no app settings for a web-only partner', async () => {
    const { url } = await startServer();
    const config = await call(url, `/api/v1/embed/partners/${PARTNER}`);
    expect(config.json.web).toEqual({ allowed_origins: DEFAULT_WEB_ORIGINS, payment: 'partner' });
    expect(config.json.products).toEqual({});
    expect(config.json).not.toHaveProperty('trust_mode');
    expect(config.json).not.toHaveProperty('verifier_url');
    expect((await call(url, `/api/v1/embed/partners/${SNAP4ID}`)).json.web).toMatchObject({ payment: 'snap4id' });
    const other = await call(url, '/api/v1/embed/partners/test-web-other-site');
    expect(other.json.web).toMatchObject({ allowed_origins: ['https://other.example'] });
    expect((await call(url, '/api/v1/embed/partners/test-verifier')).json).not.toHaveProperty('web');
  });

  it('takes a list of origins and nothing else', () => {
    expect(parseWebOrigins('http://127.0.0.1:3151, https://a.example')).toEqual([
      'http://127.0.0.1:3151',
      'https://a.example',
    ]);
    for (const list of ['', 'https://a.example/', 'a.example', 'https://A.example']) {
      expect(() => parseWebOrigins(list)).toThrow(/origins/);
    }
  });

  it('fails the config of the unverified partner until the page says it was verified', async () => {
    const { url } = await startServer();
    const path = '/api/v1/embed/partners/test-web-unverified';
    expect(statusAndCode(await call(url, path))).toEqual([401, 'verification_failed']);
    expect((await call(url, path, { headers: { [VERIFIED_HEADER]: '1' } })).status).toBe(200);
  });

  it('makes a job only on a surface the partner has', async () => {
    const { url } = await startServer();
    const create = (body: unknown) => call(url, '/api/jobs', { method: 'POST', body });
    expect(statusAndCode(await create({ partnerId: PARTNER }))).toEqual([400, 'invalid_request']);
    for (const [partnerId, surface] of [
      [PARTNER, 'app'],
      ['test-verifier', 'web'],
      ['nobody', 'web'],
      ['nobody', 'app'],
    ]) {
      expect(statusAndCode(await create({ partnerId, surface }))).toEqual([400, 'embed_partner_invalid']);
    }
  });

  it('starts a web payment without product or binding, and refuses another platform', async () => {
    const { url } = await startServer();
    const jobId = await webJob(url);
    expect(statusAndCode(await start(url, jobId, 'test'))).toEqual([400, 'invalid_platform']);
    const started = await start(url, jobId);
    expect(started.json.payment).toMatchObject({ provider: 'host', data: { platform: 'web', ref_count: 1 } });
    expect(Object.keys((started.json.payment as { data: object }).data).sort()).toEqual([
      'payment_ref',
      'platform',
      'ref_count',
    ]);
    const update = await call(url, `/api/jobs/${jobId}/payment-update`, {
      method: 'POST',
      body: { data: { event: 'iap_pending', platform: 'web' } },
    });
    expect(update.status).toBe(200);
  });

  it('plays the user paying, or being declined, in snap4id mode only', async () => {
    const { run, bodies } = await webhooks();
    const jobId = await webJob(run.url, SNAP4ID);
    const fakePay = (id: string, outcome: string) =>
      call(run.url, `/api/jobs/${id}/fake-pay`, { method: 'POST', body: { outcome } });
    expect(statusAndCode(await fakePay(jobId, 'paid'))).toEqual([409, 'job_not_payable']);
    expect((await start(run.url, jobId)).json.payment).toMatchObject({ provider: 'stripe', status: 'started' });
    expect(statusAndCode(await fakePay(jobId, 'maybe'))).toEqual([400, 'invalid_request']);
    expect((await fakePay(jobId, 'declined')).json.payment).toMatchObject({ status: 'failed' });
    expect((await call(run.url, `/api/jobs/${jobId}`)).json.status).toBe(JobStatus.payment);
    await start(run.url, jobId);
    expect((await fakePay(jobId, 'paid')).status).toBe(200);
    expect((await fakePay(jobId, 'paid')).status).toBe(200);
    expect((await call(run.url, `/api/jobs/${jobId}`)).json.status).toBe(JobStatus.paid);
    await run.app.webhooks.idle();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ job_id: jobId, payment: 'snap4id', payment_ref: null });
    expect(validateJobPaidEvent(bodies[0]).ok).toBe(true);

    const partnerJob = await webPayable(run.url);
    expect(statusAndCode(await fakePay(partnerJob.jobId, 'paid'))).toEqual([409, 'job_not_payable']);
  });
});

describe('web unlock', () => {
  it('pays the job, repeats the same answer, and sends job.paid', async () => {
    const { run, bodies } = await webhooks();
    const { jobId, paymentRef } = await webPayable(run.url);
    const price = { amount_minor: 1500, currency: 'PLN' };
    const body = webBody(paymentRef, { price, price_source: 'host' });
    const first = await webUnlock(run, jobId, body);
    expectConforms('unlockJob', first);
    expect([first.status, first.json.status]).toEqual([200, 'paid']);
    expect((await webUnlock(run, jobId, body)).json).toEqual(first.json);
    const job = await signedGet(run, partnerJobPath(jobId), { partnerId: PARTNER });
    expect(job.json).toMatchObject({ paid: true, status: 'paid' });
    await run.app.webhooks.idle();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ payment: 'partner', payment_ref: paymentRef });
  });

  it('refuses app fields and a platform that does not fit where the job was made', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await webPayable(run.url);
    for (const extra of [{ product_id: 'p' }, { receipt: {} }, { transaction_id: 'a b' }, { environment: 'test' }]) {
      expect(statusAndCode(await webUnlock(run, jobId, webBody(paymentRef, extra)))).toEqual([400, 'invalid_request']);
    }
    const app = unlockBody(paymentRef);
    const onWeb = await webUnlock(run, jobId, app);
    expectConforms('unlockJob', onWeb);
    expect(statusAndCode(onWeb)).toEqual([400, 'invalid_platform']);
    const appJob = await payableJob(run.url);
    const onApp = await unlock(run, appJob.jobId, webBody(appJob.paymentRef));
    expect(statusAndCode(onApp)).toEqual([400, 'invalid_platform']);
    // The payment ref is checked before the platform: a Stripe job never had one.
    const stripeJob = await webJob(run.url, SNAP4ID);
    await start(run.url, stripeJob);
    const stripe = await webUnlock(run, stripeJob, webBody(paymentRef), SNAP4ID);
    expect(statusAndCode(stripe)).toEqual([400, 'payment_ref_mismatch']);
  });

  it('keeps grants apart per partner, and records none that paid nothing', async () => {
    const table = defaultPartners();
    const second = { ...table[PARTNER]!, partnerId: 'second' };
    const run = await startServer({ partners: { ...table, second } });
    const first = await webPayable(run.url);
    expect((await webUnlock(run, first.jobId, webBody(first.paymentRef))).status).toBe(200);
    // The same grant id at another partner is another grant.
    const theirs = await webPayable(run.url, 'second');
    expect((await webUnlock(run, theirs.jobId, webBody(theirs.paymentRef), 'second')).status).toBe(200);
    // Spent on another photo.
    const next = await webPayable(run.url);
    expect(statusAndCode(await webUnlock(run, next.jobId, webBody(next.paymentRef)))).toEqual([
      409,
      'transaction_already_used',
    ]);
    // Another grant on the paid job: refused, and still free for the next photo.
    const late = webBody(first.paymentRef, { transaction_id: 'grant:2' });
    const refused = await webUnlock(run, first.jobId, late);
    expectConforms('unlockJob', refused);
    expect(statusAndCode(refused)).toEqual([409, 'already_paid']);
    const reuse = webBody(next.paymentRef, { transaction_id: 'grant:2' });
    expect((await webUnlock(run, next.jobId, reuse)).status).toBe(200);
  });
});

describe('faults', () => {
  const faults = (url: string, list: unknown) => call(url, '/test/faults', { method: 'POST', body: { faults: list } });

  it('answers the next unlock calls as queued, one each, then normally', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await webPayable(run.url);
    expect((await faults(run.url, [{ status: 503 }, { code: 'transaction_already_used' }])).json.queued).toBe(2);
    const body = webBody(paymentRef);
    expect(statusAndCode(await webUnlock(run, jobId, body))).toEqual([503, 'service_unavailable']);
    expect(statusAndCode(await webUnlock(run, jobId, body))).toEqual([409, 'transaction_already_used']);
    await faults(run.url, [{ delayMs: 20 }]);
    expect((await webUnlock(run, jobId, body)).status).toBe(200);
  });

  it('can unlock and lose the answer', async () => {
    const run = await startServer();
    const { jobId, paymentRef } = await webPayable(run.url);
    await faults(run.url, [{ drop: true }]);
    await expect(webUnlock(run, jobId, webBody(paymentRef))).rejects.toThrow();
    expect((await call(run.url, `/api/jobs/${jobId}`)).json.status).toBe('paid');
    expect((await webUnlock(run, jobId, webBody(paymentRef))).status).toBe(200);
  });

  it('refuses a fault it does not know, and forgets the queue on reset', async () => {
    const run = await startServer();
    for (const list of [[{}], [{ status: 200 }], [{ other: 1 }], 'x']) {
      expect((await faults(run.url, list)).status).toBe(400);
    }
    await faults(run.url, [{ status: 500 }]);
    await call(run.url, '/test/reset', { method: 'POST' });
    const { jobId, paymentRef } = await webPayable(run.url);
    expect((await webUnlock(run, jobId, webBody(paymentRef))).status).toBe(200);
  });
});

describe('the website script', () => {
  it('serves v1.js as built, cached for five minutes', async () => {
    const { url } = await startServer();
    const script = await call(url, '/web-embed/v1.js');
    expect(script.status).toBe(200);
    expect(script.response.headers.get('content-type')).toContain('javascript');
    expect(script.response.headers.get('cache-control')).toBe('public, max-age=300');
    expect(script.text).toContain('data-snap4id');
  });
});
