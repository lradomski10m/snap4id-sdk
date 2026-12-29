import { createHash, createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signWebhook } from '@snap4id-sdk/embed-protocol/node';
import {
  AlreadyPaidError,
  JobNotPayableError,
  NetworkError,
  NotFoundError,
  TransactionAlreadyUsedError,
  UnauthorizedError,
  createWebhookVerifier,
  jobPaidEventId,
  type PartnerApiError,
  type PartnerJob,
  type UnlockInput,
  type UnlockResponse,
  type WebhookPublicKey,
} from '@snap4id-sdk/partner-api';
import { serializeJobPaidEvent } from '@snap4id-sdk/partner-api/contract';
import { loadPartnerConfig, type PartnerConfig } from '@snap4id-sdk/purchase-verifier';
import { createBackground, type Deps, type Logger, type Snap4idClient } from '../../src/context';
import { startServer, type RunningServer } from '../../src/server';
import { openState, type State } from '../../src/state';

export const JOB_ID = 'eu-1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b';
export const PAYMENT_REF = '7c0b6f2e-3f1a-4f53-9a7e-2d1c0b6e9a10';
export const PRODUCT_ID = 'dev.snap4id.test.photo';
export const PARTNER_ID = 'test-backend';
export const PACKAGE_NAME = 'dev.snap4id.examples.partnerapp';

const init = (operation: 'unlockJob' | 'getJob') => ({ operation, attempts: 1, requestId: 'req-1' });

/** Errors as the real client throws them, built from partner-api's own classes. */
export const apiErrors = {
  alreadyPaid: (): PartnerApiError => new AlreadyPaidError(init('unlockJob')),
  transactionUsed: (): PartnerApiError => new TransactionAlreadyUsedError(init('unlockJob')),
  notPayable: (): PartnerApiError => new JobNotPayableError(init('unlockJob')),
  notFound: (operation: 'unlockJob' | 'getJob' = 'unlockJob'): PartnerApiError => new NotFoundError(init(operation)),
  network: (): PartnerApiError => new NetworkError(init('unlockJob')),
  unauthorized: (): PartnerApiError => new UnauthorizedError(init('unlockJob')),
};

type Answer<T> = T | Error | ((call: number) => T | Error);

export interface FakeClient extends Snap4idClient {
  unlockCalls: { jobId: string; input: UnlockInput }[];
  getJobCalls: string[];
  /** Script the next answers; the last one repeats. */
  unlockAnswers: Answer<UnlockResponse>[];
  jobAnswers: Answer<PartnerJob>[];
}

export function fakePartnerClient(verifier?: Pick<Snap4idClient, 'verifyWebhook'>): FakeClient {
  const answer = <T>(list: Answer<T>[], call: number): T => {
    const entry = list[Math.min(call, list.length - 1)];
    const value = typeof entry === 'function' ? (entry as (n: number) => T | Error)(call) : entry;
    if (value instanceof Error) throw value;
    return value as T;
  };
  const client: FakeClient = {
    unlockCalls: [],
    getJobCalls: [],
    unlockAnswers: [{ job_id: JOB_ID, status: 'paid', order_code: 'ABC123' }],
    jobAnswers: [{ job_id: JOB_ID, status: 'paid', paid: false, order_code: 'ABC123' }],
    async unlock(jobId, input) {
      const call = client.unlockCalls.length;
      client.unlockCalls.push({ jobId, input });
      return answer(client.unlockAnswers, call);
    },
    async getJob(jobId) {
      const call = client.getJobCalls.length;
      client.getJobCalls.push(jobId);
      return answer(client.jobAnswers, call);
    },
    verifyWebhook: (delivery) =>
      verifier ? verifier.verifyWebhook(delivery) : Promise.resolve({ ok: false, reason: 'unknown_key' }),
  };
  return client;
}

export function fakeReceipt(paymentRef = PAYMENT_REF, productId = PRODUCT_ID, transactionId = 'f1e2d3c4') {
  return {
    kind: 'fake' as const,
    testOnly: true as const,
    transactionId,
    productId,
    accountToken: paymentRef,
    purchasedAt: '2026-11-24T10:00:00Z',
  };
}

export interface PlayKeys {
  privateKey: KeyObject;
  /** Base64 DER SPKI, as the partner configuration holds it. */
  publicKeyBase64: string;
}

export function playKeys(): PlayKeys {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    privateKey: pair.privateKey,
    publicKeyBase64: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  };
}

/** A Play receipt signed with the test key, bound to a payment ref. */
export function playReceipt(keys: PlayKeys, paymentRef = PAYMENT_REF, productId = PRODUCT_ID) {
  const originalJson = JSON.stringify({
    orderId: 'GPA.1234-5678-9012-34567',
    packageName: PACKAGE_NAME,
    productId,
    purchaseTime: 1_764_000_000_000,
    purchaseState: 0,
    purchaseToken: 'token-abc-secret-value',
    obfuscatedProfileId: paymentRef,
  });
  const signature = createSign('RSA-SHA1').update(originalJson).sign(keys.privateKey, 'base64');
  return { kind: 'play' as const, originalJson, signature };
}

export function partnerConfig(play?: PlayKeys, environments: string[] = ['test', 'production']): PartnerConfig {
  return loadPartnerConfig(
    {
      partner_id: PARTNER_ID,
      apps: {
        ios: { bundle_id: PACKAGE_NAME, product_ids: [PRODUCT_ID] },
        ...(play
          ? {
              android: { package_name: PACKAGE_NAME, product_ids: [PRODUCT_ID], play_public_key: play.publicKeyBase64 },
            }
          : {}),
      },
      allowed_environments: environments,
    },
    PARTNER_ID,
    'test config',
  );
}

export interface Backend {
  url: string;
  dir: string;
  deps: Deps;
  client: FakeClient;
  state: State;
  logs: string[];
  server: RunningServer;
  post(path: string, body: unknown, headers?: Record<string, string>): Promise<{ status: number; body: any }>;
  stop(): Promise<void>;
}

export interface BackendOptions {
  client?: FakeClient;
  partnerConfig?: PartnerConfig;
  deployment?: 'test' | 'production';
  now?: () => Date;
  fetch?: typeof fetch;
}

export async function startBackend(options: BackendOptions = {}): Promise<Backend> {
  const dir = mkdtempSync(join(tmpdir(), 'partner-backend-'));
  const logs: string[] = [];
  const log: Logger = (level, message, fields) => logs.push(JSON.stringify({ level, message, ...fields }));
  const client = options.client ?? fakePartnerClient();
  const state = await openState(dir);
  const deployment = options.deployment ?? 'test';
  const deps: Deps = {
    client,
    state,
    partnerId: PARTNER_ID,
    partnerConfig: options.partnerConfig ?? partnerConfig(),
    policy: { deployment, acceptTestReceipts: deployment === 'test' },
    dataDir: dir,
    log,
    now: options.now ?? (() => new Date()),
    fetch: options.fetch ?? fetch,
    background: createBackground(),
  };
  const server = await startServer(deps, { port: 0, host: '127.0.0.1' });
  const url = `http://127.0.0.1:${server.port}`;
  return {
    url,
    dir,
    deps,
    client,
    state,
    logs,
    server,
    async post(path, body, headers = {}) {
      const response = await fetch(url + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : undefined };
    },
    async stop() {
      await deps.background.idle();
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function purchaseBody(overrides: Record<string, unknown> = {}) {
  return { jobId: JOB_ID, paymentRef: PAYMENT_REF, receipt: fakeReceipt(), ...overrides };
}

// --- webhooks ----------------------------------------------------------------------------------------------------

export interface WebhookKey {
  keyId: string;
  privateKeyPem: string;
  publicKey: WebhookPublicKey;
}

export function webhookKey(keyId = 'webhook-test-1'): WebhookKey {
  const pair = generateKeyPairSync('ed25519');
  const publicKeyPem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  return {
    keyId,
    privateKeyPem: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKey: { key_id: keyId, alg: 'ed25519', public_key_pem: publicKeyPem } as WebhookPublicKey,
  };
}

/** A verifier over fixed keys, as the real client's `verifyWebhook` behaves. */
export function staticVerifier(key: WebhookKey, clock?: () => number) {
  const verifier = createWebhookVerifier({ keys: [key.publicKey], ...(clock ? { clock } : {}) });
  return { verifyWebhook: (delivery: Parameters<Snap4idClient['verifyWebhook']>[0]) => verifier.verify(delivery) };
}

export function eventBody(jobId = JOB_ID): string {
  return serializeJobPaidEvent({
    job_id: jobId,
    order_code: 'ABC123',
    paid_at: '2026-11-25T10:00:00.000Z',
    payment: 'partner',
    payment_ref: PAYMENT_REF,
  });
}

/** The headers of a signed `job.paid` delivery for the exact body. */
export function signedDelivery(body: string, key: WebhookKey, now = Date.now()): Record<string, string> {
  return signWebhook({ keyId: key.keyId, privateKeyPem: key.privateKeyPem, body, now });
}

export function postWebhook(backend: Backend, body: string, headers: Record<string, string>) {
  return backend.post('/webhooks/snap4id', body, headers);
}

export function paidJob(
  files: Record<string, string>,
  baseUrl: string,
  expiresAt = '2099-01-01T00:00:00Z',
): PartnerJob {
  return {
    job_id: JOB_ID,
    status: 'paid',
    paid: true,
    order_code: 'ABC123',
    artifacts: Object.keys(files).map((filename) => ({
      code: filename.split('.')[0] ?? 'x',
      title: filename,
      mime_type: 'image/jpeg',
      filename,
      url: `${baseUrl}/files/${filename}?sig=secret-query-value`,
      expires_at: expiresAt,
    })),
  };
}

/** Serves artifact bytes; `fail` names files that answer 500. */
export async function fileServer(files: Record<string, string>, fail: string[] = []) {
  const requests: string[] = [];
  const server: Server = createServer((req, res) => {
    const name = decodeURIComponent((req.url ?? '').split('?')[0]!.replace('/files/', ''));
    requests.push(name);
    if (fail.includes(name) || files[name] === undefined) {
      res.writeHead(500).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'image/jpeg' }).end(files[name]);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

export const sha = (text: string) => createHash('sha256').update(text).digest('hex');
export { jobPaidEventId };
