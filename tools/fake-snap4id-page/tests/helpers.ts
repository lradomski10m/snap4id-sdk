import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach } from 'vitest';
import { ensureTestKeys, signRequest, type TestKeys } from '@snap4id-sdk/embed-protocol/node';
import { createServer, type FakePageServer, type ServerOptions } from '../src/server/app';
import { TEST_PRODUCT_ID } from '../src/server/partners';

export interface Running {
  app: FakePageServer;
  url: string;
  keys: TestKeys;
  dir: string;
  /** Server log lines (refusal reasons). */
  logs: string[];
}

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fake-snap4id-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// One generated key set per test file (RSA generation is slow); removed after the file.
let sharedKeys: TestKeys | undefined;
afterAll(() => {
  if (sharedKeys) rmSync(sharedKeys.dir, { recursive: true, force: true });
  sharedKeys = undefined;
});

export function testKeys(): TestKeys {
  sharedKeys ??= ensureTestKeys(mkdtempSync(join(tmpdir(), 'fake-snap4id-keys-')));
  return sharedKeys;
}

export async function startServer(overrides: Partial<ServerOptions> & { dir?: string } = {}): Promise<Running> {
  const { dir: givenDir, ...rest } = overrides;
  const dir = givenDir ?? tempDir();
  const keys = testKeys();
  const logs: string[] = [];
  const app = createServer({
    localDir: dir,
    testKeys: {
      partner: keys.partner,
      verifier: keys.verifier,
      webhook: {
        keyId: keys.webhook.active,
        privateKeyPem: keys.webhook.privateKeyPem,
        publicKeyPem: keys.webhook.publicKeyPem,
      },
    },
    log: (line) => logs.push(line),
    ...rest,
  });
  const { url } = await app.listen();
  cleanups.push(() => app.close());
  return { app, url, keys, dir, logs };
}

export async function call(
  url: string,
  path: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> },
) {
  const response = await fetch(`${url}${path}`, {
    method: init?.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...init?.headers },
    ...(init?.body !== undefined
      ? { body: typeof init.body === 'string' ? init.body : JSON.stringify(init.body) }
      : {}),
  });
  const text = await response.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // not JSON (a file or a page)
  }
  return { status: response.status, json, text, response };
}

/** The error code of a `{ error: { code } }` body. */
export const codeOf = (json: Record<string, unknown>): unknown => (json.error as { code?: unknown } | undefined)?.code;

export async function newProcessedJob(url: string, partnerId = 'test-verifier'): Promise<string> {
  const created = await call(url, '/api/jobs', { method: 'POST', body: { partnerId, surface: 'app' } });
  const jobId = created.json.jobId as string;
  await call(url, `/api/jobs/${jobId}/process`, { method: 'POST' });
  return jobId;
}

/** `payment-start` for the job; returns the issued payment ref. */
export async function startPayment(url: string, jobId: string, platform = 'test'): Promise<string> {
  const started = await call(url, `/api/jobs/${jobId}/payment-start`, { method: 'POST', body: { data: { platform } } });
  return (started.json.payment as { data: { payment_ref: string } }).data.payment_ref;
}

/** A processed job of the partner with one payment started; returns the job id and its ref. */
export async function payableJob(url: string, partnerId = 'test-verifier', platform = 'test') {
  const jobId = await newProcessedJob(url, partnerId);
  return { jobId, paymentRef: await startPayment(url, jobId, platform) };
}

export function fakeReceipt(paymentRef: string, transactionId = 'tx-1', productId = TEST_PRODUCT_ID) {
  return {
    kind: 'fake' as const,
    testOnly: true as const,
    transactionId,
    productId,
    accountToken: paymentRef,
    purchasedAt: new Date().toISOString(),
  };
}

const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function appStoreReceipt(
  token: string | undefined,
  extra: { transactionId?: string; environment?: string; price?: number; currency?: string; productId?: string } = {},
) {
  const payload = {
    transactionId: extra.transactionId ?? '2000001',
    originalTransactionId: extra.transactionId ?? '2000001',
    productId: extra.productId ?? TEST_PRODUCT_ID,
    ...(token ? { appAccountToken: token } : {}),
    ...(extra.environment ? { environment: extra.environment } : {}),
    ...(extra.price !== undefined ? { price: extra.price } : {}),
    ...(extra.currency ? { currency: extra.currency } : {}),
  };
  return { kind: 'app-store' as const, jws: `${b64url({ alg: 'ES256' })}.${b64url(payload)}.sig` };
}

export function playReceipt(token: string, extra: { orderId?: string; purchaseType?: number } = {}) {
  const purchase = {
    orderId: extra.orderId ?? 'GPA.1234-5678',
    purchaseToken: 'token-1',
    productId: TEST_PRODUCT_ID,
    obfuscatedProfileId: token,
    ...(extra.purchaseType !== undefined ? { purchaseType: extra.purchaseType } : {}),
  };
  return { kind: 'play' as const, originalJson: JSON.stringify(purchase), signature: 'c2ln' };
}

/** A valid Partner API unlock body for a `test` platform purchase; fields overridable (undefined removes one). */
export function unlockBody(paymentRef: string, overrides: Record<string, unknown> = {}) {
  const body: Record<string, unknown> = {
    payment_ref: paymentRef,
    platform: 'test',
    product_id: TEST_PRODUCT_ID,
    transaction_id: 'tx-1',
    environment: 'test',
    ...overrides,
  };
  for (const key of Object.keys(body)) if (body[key] === undefined) delete body[key];
  return body;
}

export const unlockPath = (jobId: string): string => `/api/v1/partner/jobs/${jobId}/unlock`;

export interface SignExtra {
  now?: number;
  privateKeyPem?: string;
  partnerId?: string;
  keyId?: string;
  requestId?: string;
  /** Path signed (default the unlock path of the job). */
  signedPath?: string;
}

/** Sign an unlock request with the test partner key (signing v1). */
export function signedUnlock(keys: TestKeys, jobId: string, body: unknown, extra: SignExtra = {}) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const path = unlockPath(jobId);
  const headers = signRequest({
    privateKeyPem: extra.privateKeyPem ?? keys.partner.privateKeyPem,
    partnerId: extra.partnerId ?? 'test-verifier',
    keyId: extra.keyId ?? keys.partner.keyId,
    method: 'POST',
    path: extra.signedPath ?? path,
    body: raw,
    ...(extra.now !== undefined ? { now: extra.now } : {}),
    ...(extra.requestId !== undefined ? { requestId: extra.requestId } : {}),
  });
  return { path, raw, headers };
}

/** Send a signed unlock; returns the response. */
export async function unlock(run: Running, jobId: string, body: unknown, extra: SignExtra = {}) {
  const { path, raw, headers } = signedUnlock(run.keys, jobId, body, extra);
  return call(run.url, path, { method: 'POST', body: raw, headers });
}

/** Post to the verifier stand-in. */
export function verify(url: string, body: Record<string, unknown>) {
  return call(url, '/verifier/v1/receipts', { method: 'POST', body });
}

/** Send a signed `GET` (empty body) to a Partner API path; returns the response. */
export async function signedGet(run: Running, path: string, extra: SignExtra = {}) {
  const headers = signRequest({
    privateKeyPem: extra.privateKeyPem ?? run.keys.partner.privateKeyPem,
    partnerId: extra.partnerId ?? 'test-verifier',
    keyId: extra.keyId ?? run.keys.partner.keyId,
    method: 'GET',
    path: extra.signedPath ?? path,
    body: '',
    ...(extra.now !== undefined ? { now: extra.now } : {}),
    ...(extra.requestId !== undefined ? { requestId: extra.requestId } : {}),
  });
  return call(run.url, path, { headers });
}

export const partnerJobPath = (jobId: string): string => `/api/v1/partner/jobs/${jobId}`;
