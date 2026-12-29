/** The Partner API stand-in beyond unlock: `GET job`, `webhook-keys` and the `job.paid` dispatcher. */
import { createPublicKey } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyWebhook, WebhookHeaders } from '@snap4id-sdk/embed-protocol/node';
import { jobPaidEventId } from '@snap4id-sdk/partner-api/contract';
import { JobStatus, orderCodeFor, type StoredJob } from '../src/server/jobs';
import { DEFAULT_PARTNERS } from '../src/server/partners';
import { createWebhookDispatcher, WEBHOOK_GIVE_UP_MS, WEBHOOK_MAX_DELAY_MS } from '../src/server/webhook-dispatch';
import {
  call,
  codeOf,
  fakeReceipt,
  partnerJobPath,
  payableJob,
  signedGet,
  startServer,
  testKeys,
  unlock,
  unlockBody,
} from './helpers';

const HOOK = 'http://partner.test/hook';
const partnersWithHook = {
  ...DEFAULT_PARTNERS,
  'test-verifier': { ...DEFAULT_PARTNERS['test-verifier']!, webhookUrl: HOOK },
  'test-backend': { ...DEFAULT_PARTNERS['test-backend']!, webhookUrl: HOOK },
};

async function paidJob(run: Awaited<ReturnType<typeof startServer>>, partnerId = 'test-verifier') {
  const { jobId, paymentRef } = await payableJob(run.url, partnerId);
  const result = await unlock(run, jobId, unlockBody(paymentRef), { partnerId });
  expect(result.status).toBe(200);
  return { jobId, paymentRef };
}

describe('GET /api/v1/partner/jobs/{id}', () => {
  it('answers an unpaid job without artifacts, signed, no-store', async () => {
    const run = await startServer();
    const { jobId } = await payableJob(run.url);
    const result = await signedGet(run, partnerJobPath(jobId));
    expect(result.status).toBe(200);
    expect(result.response.headers.get('cache-control')).toBe('no-store');
    expect(result.json).toEqual({ job_id: jobId, status: 'payment', paid: false, order_code: orderCodeFor(jobId) });
  });

  it('answers a paid job with artifacts, filenames, links and expires_at', async () => {
    const run = await startServer();
    const { jobId } = await paidJob(run);
    const result = await signedGet(run, partnerJobPath(jobId));
    const stored = run.app.store.get(jobId)!;
    expect(result.status).toBe(200);
    expect(result.json).toMatchObject({ job_id: jobId, status: 'paid', paid: true, order_code: stored.orderCode });
    const artifacts = result.json.artifacts as { code: string; filename: string; url: string; expires_at: string }[];
    expect(artifacts.map((a) => a.filename)).toEqual([
      `snap4id-${stored.orderCode}-photo-main.jpg`,
      `snap4id-${stored.orderCode}-photo-sheet.jpg`,
      `snap4id-${stored.orderCode}-photo-sheet-pdf.pdf`,
    ]);
    for (const artifact of artifacts) {
      expect(artifact.expires_at).toBe(stored.expiresAt);
      expect((await call(run.url, new URL(artifact.url).pathname + new URL(artifact.url).search)).status).toBe(200);
    }
  });

  it('answers the same 404 for a missing job and another partner job', async () => {
    const run = await startServer();
    const { jobId } = await payableJob(run.url);
    const foreign = await signedGet(run, partnerJobPath(jobId), { partnerId: 'test-backend' });
    const missing = await signedGet(run, partnerJobPath('eu-00000000-0000-4000-8000-000000000000'));
    const garbage = await signedGet(run, partnerJobPath('not-a-job'));
    for (const result of [foreign, missing, garbage]) {
      expect(result.status).toBe(404);
      expect(result.json).toEqual({ error: { code: 'not_found' } });
    }
  });

  it('answers 401 for a bad signature, a missing signature and a signed other path', async () => {
    const run = await startServer();
    const { jobId } = await payableJob(run.url);
    const wrongKey = await signedGet(run, partnerJobPath(jobId), { privateKeyPem: run.keys.verifier.privateKeyPem });
    const wrongPath = await signedGet(run, partnerJobPath(jobId), { signedPath: partnerJobPath('eu-other') });
    const unsigned = await call(run.url, partnerJobPath(jobId));
    for (const result of [wrongKey, wrongPath, unsigned]) {
      expect([result.status, codeOf(result.json)]).toEqual([401, 'unauthorized']);
    }
  });
});

describe('GET /api/v1/partner/webhook-keys', () => {
  it('is unsigned, cacheable and serves the public half of local-webhook-1', async () => {
    const run = await startServer();
    const result = await call(run.url, '/api/v1/partner/webhook-keys');
    expect(result.status).toBe(200);
    expect(result.response.headers.get('cache-control')).toBe('public, max-age=3600');
    const { keys } = result.json as { keys: { key_id: string; alg: string; public_key_pem: string }[] };
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatchObject({ key_id: 'local-webhook-1', alg: 'ed25519' });
    expect(keys[0]!.public_key_pem).toBe(testKeys().webhook.publicKeyPem);
    expect(createPublicKey(keys[0]!.public_key_pem).asymmetricKeyType).toBe('ed25519');
    expect(keys[0]!.public_key_pem).not.toContain('PRIVATE');
  });
});

describe('job.paid dispatcher', () => {
  const NOW = 1_764_000_000_000;

  function paidStub(partnerId = 'test-backend'): StoredJob {
    const jobId = 'eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42';
    return {
      jobId,
      partnerId,
      status: JobStatus.paid,
      orderCode: orderCodeFor(jobId),
      expiresAt: new Date(NOW + 1e9).toISOString(),
      paymentRefs: ['3b241101-e2bb-4255-8caf-4136c566a962'],
      surface: 'app',
      artifacts: [],
      payment: {
        provider: 'host',
        status: 'started',
        data: {
          product_id: 'p',
          payment_ref: '3b241101-e2bb-4255-8caf-4136c566a962',
          store_binding: { app_account_token: 'a', obfuscated_profile_id: 'b' },
          platform: 'test',
          ref_count: 1,
          unlock_payment_ref: '3b241101-e2bb-4255-8caf-4136c566a962',
          unlocked_at: new Date(NOW).toISOString(),
        },
      },
    };
  }

  type Answer = number | 'timeout';
  function setup(answers: (index: number) => Answer) {
    const jobs = new Map<string, StoredJob>();
    let time = NOW;
    const posts: { url: string; headers: Record<string, string>; body: string }[] = [];
    const delays: number[] = [];
    const dispatcher = createWebhookDispatcher({
      key: { keyId: testKeys().webhook.active, privateKeyPem: testKeys().webhook.privateKeyPem },
      readJob: (id) => jobs.get(id),
      writeJob: (job) => void jobs.set(job.jobId, job),
      now: () => time,
      sleep: async (ms) => {
        delays.push(ms);
        time += ms;
      },
      fetch: (async (url: string, init: RequestInit) => {
        const index = posts.length;
        posts.push({ url, headers: init.headers as Record<string, string>, body: init.body as string });
        time += 100; // every attempt takes time, so signatures differ
        const answer = answers(index);
        if (answer === 'timeout') throw new DOMException('timed out', 'TimeoutError');
        return { status: answer } as Response;
      }) as unknown as typeof fetch,
    });
    const start = (job = paidStub(), url = HOOK) => {
      jobs.set(job.jobId, job);
      dispatcher.dispatch(job, url);
      return job;
    };
    return { dispatcher, jobs, posts, delays, start };
  }

  it('signs every attempt with the same body and verifies against the published key', async () => {
    const { dispatcher, jobs, posts, start } = setup((i) => (i < 2 ? 500 : 200));
    const job = start();
    await dispatcher.idle();
    expect(posts).toHaveLength(3);
    expect(new Set(posts.map((p) => p.body)).size).toBe(1);
    expect(new Set(posts.map((p) => p.headers[WebhookHeaders.timestamp])).size).toBe(3);
    const event = JSON.parse(posts[0]!.body) as Record<string, string>;
    expect(event.payment).toBe('partner');
    expect(Object.keys(event)).toEqual([
      'event_id',
      'type',
      'job_id',
      'order_code',
      'paid_at',
      'payment',
      'payment_ref',
    ]);
    expect(event.event_id).toBe(jobPaidEventId(job.jobId));
    const keys = [{ key_id: testKeys().webhook.active, public_key_pem: testKeys().webhook.publicKeyPem }];
    for (const post of posts) {
      const timestamp = Number(post.headers[WebhookHeaders.timestamp]);
      expect(await verifyWebhook({ headers: post.headers, body: post.body, keys, now: timestamp })).toMatchObject({
        ok: true,
      });
    }
    expect(jobs.get(job.jobId)!.webhook).toEqual({ status: 'delivered', attempts: 3 });
  });

  it('retries 5xx, other 4xx and timeouts with a doubling backoff', async () => {
    const { dispatcher, delays, posts, start } = setup((i) => ['timeout', 503, 404, 200][i] as Answer);
    start();
    await dispatcher.idle();
    expect(posts).toHaveLength(4);
    expect(delays).toEqual([1_000, 2_000, 4_000]);
  });

  it('drops on 410 and never POSTs that job again', async () => {
    const { dispatcher, jobs, posts, start } = setup(() => 410);
    const job = start();
    await dispatcher.idle();
    expect(posts).toHaveLength(1);
    expect(jobs.get(job.jobId)!.webhook).toEqual({ status: 'dropped', attempts: 1 });
    dispatcher.dispatch(jobs.get(job.jobId)!, HOOK);
    await dispatcher.idle();
    expect(posts).toHaveLength(1);
  });

  it('never POSTs a delivered job again', async () => {
    const { dispatcher, jobs, posts, start } = setup(() => 204);
    const job = start();
    await dispatcher.idle();
    dispatcher.dispatch(jobs.get(job.jobId)!, HOOK);
    await dispatcher.idle();
    expect(posts).toHaveLength(1);
    expect(jobs.get(job.jobId)!.webhook).toEqual({ status: 'delivered', attempts: 1 });
  });

  it('gives up after 10 minutes, with the delay capped at 30 s', async () => {
    const { dispatcher, jobs, delays, posts, start } = setup(() => 500);
    const job = start();
    await dispatcher.idle();
    expect(delays.slice(0, 6)).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, WEBHOOK_MAX_DELAY_MS]);
    expect(Math.max(...delays)).toBe(WEBHOOK_MAX_DELAY_MS);
    const slept = delays.reduce((a, b) => a + b, 0);
    expect(slept).toBeLessThanOrEqual(WEBHOOK_GIVE_UP_MS);
    expect(slept).toBeGreaterThan(WEBHOOK_GIVE_UP_MS - WEBHOOK_MAX_DELAY_MS - 1_000);
    expect(jobs.get(job.jobId)!.webhook).toEqual({ status: 'exhausted', attempts: posts.length });
    const count = posts.length;
    dispatcher.dispatch(jobs.get(job.jobId)!, HOOK);
    await dispatcher.idle();
    expect(posts).toHaveLength(count);
  });

  it('sends nothing for a partner without a webhook URL, or a job that is not paid', async () => {
    const { dispatcher, jobs, posts, start } = setup(() => 200);
    const job = start(paidStub(), '');
    dispatcher.dispatch({ ...paidStub(), status: JobStatus.payment }, HOOK);
    await dispatcher.idle();
    expect(posts).toHaveLength(0);
    expect(jobs.get(job.jobId)!.webhook).toBeUndefined();
  });

  it('is triggered by the unlock of a partner with a webhook URL, and only once for a repeat', async () => {
    const posts: { url: string; body: string }[] = [];
    const run = await startServer({
      partners: partnersWithHook,
      webhookFetch: (async (url: string, init: RequestInit) => {
        posts.push({ url, body: init.body as string });
        return { status: 200 } as Response;
      }) as unknown as typeof fetch,
      webhookSleep: async () => undefined,
    });
    const { jobId, paymentRef } = await payableJob(run.url, 'test-backend');
    const body = unlockBody(paymentRef);
    expect((await unlock(run, jobId, body, { partnerId: 'test-backend' })).status).toBe(200);
    await run.app.webhooks.idle();
    expect((await unlock(run, jobId, body, { partnerId: 'test-backend' })).status).toBe(200);
    await run.app.webhooks.idle();
    expect(posts).toHaveLength(1);
    expect(posts[0]!.url).toBe(HOOK);
    expect(JSON.parse(posts[0]!.body)).toMatchObject({ type: 'job.paid', job_id: jobId, payment_ref: paymentRef });
    expect(run.app.store.get(jobId)!.webhook).toEqual({ status: 'delivered', attempts: 1 });
  });

  it('is triggered by the verifier stand-in, and /test/reset clears webhook state', async () => {
    const posts: string[] = [];
    const run = await startServer({
      partners: partnersWithHook,
      webhookFetch: (async (_url: string, init: RequestInit) => {
        posts.push(init.body as string);
        return { status: 200 } as Response;
      }) as unknown as typeof fetch,
      webhookSleep: async () => undefined,
    });
    const { jobId, paymentRef } = await payableJob(run.url, 'test-verifier');
    const verified = await call(run.url, '/verifier/v1/receipts', {
      method: 'POST',
      body: {
        partner_id: 'test-verifier',
        job_id: jobId,
        payment_ref: paymentRef,
        receipt: fakeReceipt(paymentRef),
      },
    });
    expect(verified.status).toBe(200);
    await run.app.webhooks.idle();
    expect(posts).toHaveLength(1);
    await call(run.url, '/test/reset', { method: 'POST' });
    expect(run.app.store.get(jobId)).toBeUndefined();
  });
});
