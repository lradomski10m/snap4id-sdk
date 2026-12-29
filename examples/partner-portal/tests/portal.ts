/** A portal on a free port, with a scripted Partner API client and a temporary data folder. */
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signWebhook } from '@snap4id-sdk/embed-protocol/node';
import {
  createWebhookVerifier,
  NotFoundError,
  type PartnerApiError,
  type PartnerClient,
  type PartnerJob,
  type UnlockInput,
  type WebhookPublicKey,
} from '@snap4id-sdk/partner-api';
import { serializeJobPaidEvent } from '@snap4id-sdk/partner-api/contract';
import type { PortalConfig } from '../src/config';
import { createPhotoSync } from '../src/photos';
import { startServer } from '../src/server';
import { openState } from '../src/state';

export const ORIGIN = 'https://portal.example.com';
export const SNAP4ID = 'https://snap4id.example';
export const JOB = 'eu-1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b';
export const JOB_2 = 'eu-2b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b';
export const REF = '7c0b6f2e-3f1a-4f53-9a7e-2d1c0b6e9a10';
export const PHOTO = 'snap4id-main.jpg';

const webhookPair = generateKeyPairSync('ed25519');
const webhookPem = webhookPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const webhookPublic = {
  key_id: 'webhook-test-1',
  alg: 'ed25519',
  public_key_pem: webhookPair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
} as WebhookPublicKey;

export type Portal = Awaited<ReturnType<typeof startPortal>>;

export async function startPortal(overrides: Partial<PortalConfig> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'partner-portal-'));
  const config: PortalConfig = {
    snap4idOrigin: SNAP4ID,
    apiBaseUrl: SNAP4ID,
    partnerId: 'test-web-partner',
    keyId: 'key',
    privateKey: '',
    environment: 'sandbox',
    portalOrigin: ORIGIN,
    payment: 'partner',
    port: 0,
    host: '127.0.0.1',
    dataDir,
    ...overrides,
  };
  const verifier = createWebhookVerifier({ keys: [webhookPublic] });
  /** `known` jobs belong to the school; `paid` ones have a file. `failures` answer the next unlocks. */
  const api = {
    known: new Set([JOB, JOB_2]),
    paid: new Set<string>(),
    failures: [] as PartnerApiError[],
    unlocks: [] as { jobId: string; input: UnlockInput }[],
  };
  const client: PartnerClient = {
    async unlock(jobId, input) {
      api.unlocks.push({ jobId, input });
      const failure = api.failures.shift();
      if (failure) throw failure;
      api.paid.add(jobId);
      return { job_id: jobId, status: 'paid', order_code: 'ABC123' };
    },
    async getJob(jobId) {
      if (!api.known.has(jobId)) throw new NotFoundError({ operation: 'getJob', attempts: 1 });
      const job = { job_id: jobId, order_code: 'ABC123' };
      if (!api.paid.has(jobId)) return { ...job, status: 'processed', paid: false } as PartnerJob;
      const artifact = { code: 'photo', title: 'Photo', mime_type: 'image/jpeg', filename: PHOTO };
      const artifacts = [{ ...artifact, url: `${SNAP4ID}/files/x?sig=s`, expires_at: '2099-01-01T00:00:00Z' }];
      return { ...job, status: 'paid', paid: true, artifacts } as PartnerJob;
    },
    verifyWebhook: (delivery) => verifier.verify(delivery),
  };
  const logs: string[] = [];
  const state = await openState(dataDir);
  const base = {
    config,
    client,
    state,
    fetch: (async () => new Response('JPEG-BYTES')) as typeof fetch,
    log: (message: string, details = {}) => void logs.push(JSON.stringify({ message, ...details })),
  };
  const syncPhoto = createPhotoSync(base);
  const server = await startServer({ ...base, syncPhoto });
  const url = `http://127.0.0.1:${server.port}`;

  async function request(path: string, init: RequestInit = {}) {
    const response = await fetch(url + path, { redirect: 'manual', ...init });
    const text = await response.text();
    const isJson = response.headers.get('content-type')?.startsWith('application/json');
    return { status: response.status, headers: response.headers, text, body: isJson ? JSON.parse(text) : undefined };
  }

  /** Logs in and returns requests made as that student, the way the portal's page and forms make them. */
  async function login(student: string) {
    const answer = await request('/login', {
      method: 'POST',
      headers: { origin: config.portalOrigin, 'content-type': 'application/x-www-form-urlencoded' },
      body: `student=${student}`,
    });
    const cookie = (answer.headers.get('set-cookie') ?? '').split(';')[0]!;
    const embed = { cookie, origin: config.portalOrigin, 'x-snap4id-embed': '1' };
    const post = (path: string, body: unknown, headers: Record<string, string> = embed) =>
      request(path, { method: 'POST', headers, body: JSON.stringify(body) });
    return {
      cookie,
      post,
      get: (path: string) => request(path, { headers: { cookie } }),
      job: (jobId: string, extra = {}) => post('/api/photo/jobs', { jobId, ...extra }),
      unlock: (jobId: string, paymentRef = REF) => post('/api/photo/unlock', { jobId, paymentRef }),
    };
  }

  const office = (path: string, body: string, origin = config.portalOrigin) =>
    request(path, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });

  function webhook(jobId: string, payment: 'partner' | 'snap4id', tamper = false) {
    const common = { job_id: jobId, order_code: 'ABC123', paid_at: '2026-11-25T10:00:00.000Z' };
    const body = serializeJobPaidEvent(
      payment === 'partner' ? { ...common, payment, payment_ref: REF } : { ...common, payment, payment_ref: null },
    );
    const headers = signWebhook({ keyId: 'webhook-test-1', privateKeyPem: webhookPem, body, now: Date.now() });
    return request('/webhooks/snap4id', { method: 'POST', headers, body: tamper ? `${body} ` : body });
  }

  return {
    config,
    api,
    state,
    logs,
    request,
    login,
    office,
    webhook,
    async stop() {
      await server.close();
      // A copy may still be running after the answer.
      await new Promise((resolve) => setTimeout(resolve, 50));
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
    },
  };
}
