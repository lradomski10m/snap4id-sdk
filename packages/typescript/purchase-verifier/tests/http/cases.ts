/**
 * The HTTP handler cases, shared with the logging test, which runs every one of them with a
 * capturing logger. Each case builds its handler (deps) and its request from the same fixtures: a partner with a fake,
 * an App Store and a Play app, a verifier key with a real Ed25519 PEM, an App Check token, and an in-memory unlock
 * fake that keeps core's single-use rules.
 */
import { generateKeyPairSync } from 'node:crypto';
import type { Receipt } from '@snap4id-sdk/embed-protocol';
import {
  AlreadyPaidError,
  ServerError,
  TransactionAlreadyUsedError,
  type PartnerApiError,
  type StoreUnlockInput,
  type UnlockResponse,
} from '@snap4id-sdk/partner-api';
import {
  createMemoryConfigSource,
  createReceiptHandler,
  MAX_BODY_BYTES,
  type Authenticate,
  type DeploymentPolicy,
  type HandlerRequest,
  type HandlerResponse,
  type Logger,
  type LogFields,
  type LogSeverity,
  type ReceiptHandlerDeps,
  type UnlockClientFor,
  type VerifierAnswerName,
} from '../../src/index';
import { BUNDLE_ID, createIosFixtures, PAYMENT_REF as IOS_REF, PRODUCT_ID as IOS_PRODUCT } from '../fixtures/gen-ios';
import {
  generatePlayKeyPair,
  PAYMENT_REF as PLAY_REF,
  PLAY_PACKAGE,
  PLAY_PRODUCT,
  playReceipt,
} from '../fixtures/gen-play';

export { IOS_REF, PLAY_REF };
export const PARTNER = 'demo-partner';
export const JOB = 'eu-6b1f0c2e-7d4a-4e8b-9c3f-1a2b3c4d5e6f';
export const OTHER_JOB = 'eu-0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
export const FAKE_REF = '0d9e8f7a-6b5c-4d3e-8f2a-1b0c9d8e7f6a';
export const FAKE_PRODUCT = 'pl.example.host.snap4id.fake';
/** A token shaped like a real App Check token (a JWT), so a leak would be visible. */
export const APP_CHECK_TOKEN =
  'eyJraWQiOiJ0ZXN0LWFwcC1jaGVjayIsImFsZyI6IlJTMjU2In0.eyJzdWIiOiIxOjEyMzQ1Njc4OndlYjphYmMiLCJhdWQiOlsicHJvamVjdHMvdGVzdCJdfQ.c2lnbmF0dXJlLW9mLXRoZS1hcHAtY2hlY2stdG9rZW4';

export const ALLOWED_ORIGIN = 'https://example-site.web.app';
export const SECOND_ORIGIN = 'https://example-site.firebaseapp.com';
export const LOCAL_ORIGIN = 'http://127.0.0.1:3000';
export const PREVIEW_SITE = 'example-site';
export const PREVIEW_ORIGIN = 'https://example-site--pr-12-abc.web.app';
export const CORS = {
  allowedOrigins: [ALLOWED_ORIGIN, SECOND_ORIGIN, LOCAL_ORIGIN],
  previewSites: [PREVIEW_SITE],
};
export const TEST_POLICY: DeploymentPolicy = { deployment: 'test', acceptTestReceipts: true };

const VERIFIER_PEM = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
export const KEY = { key_id: 'snap4id-verifier-a', private_key_pem: VERIFIER_PEM };
const play = generatePlayKeyPair();

// --- Fixtures --------------------------------------------------------------------------------------------------

export interface Secrets {
  /** Strings that must never appear in any log line. */
  readonly all: readonly string[];
}

export interface Fixtures {
  readonly anchors: readonly Uint8Array[];
  readonly receipts: { fake: Receipt; appStore: Receipt; play: Receipt; badPlay: Receipt; otherFake: Receipt };
  readonly secrets: Secrets;
}

let fixtures: Promise<Fixtures> | undefined;

/** Built once per test file (iOS key generation is the slow part). */
export function getFixtures(): Promise<Fixtures> {
  fixtures ??= (async () => {
    const ios = await createIosFixtures();
    const jws = await ios.sign();
    const fake: Receipt = {
      kind: 'fake',
      testOnly: true,
      transactionId: 'fake-txn-0001',
      productId: FAKE_PRODUCT,
      accountToken: FAKE_REF,
      purchasedAt: '2026-11-25T11:59:00Z',
    };
    const otherFake: Receipt = { ...fake, transactionId: 'fake-txn-0002' };
    const playOk = playReceipt(play.privateKey);
    const badPlay = { ...playOk, signature: Buffer.alloc(256, 7).toString('base64') };
    const [jwsHeader, jwsPayload, jwsSignature] = jws.split('.');
    const pemBody = VERIFIER_PEM.split('\n').filter((line) => line && !line.startsWith('-----'));
    return {
      anchors: ios.anchors,
      receipts: { fake, otherFake, appStore: { kind: 'app-store', jws }, play: playOk, badPlay },
      secrets: {
        all: [
          jws,
          jwsHeader!,
          jwsPayload!,
          jwsSignature!,
          playOk.originalJson,
          playOk.signature,
          badPlay.signature,
          VERIFIER_PEM,
          ...pemBody,
          APP_CHECK_TOKEN,
          ...APP_CHECK_TOKEN.split('.'),
          play.publicKeyBase64,
        ],
      },
    };
  })();
  return fixtures;
}

// --- Logger, core fake, handler ----------------------------------------------------------------------------------

export interface LogEntry {
  severity: LogSeverity;
  message: string;
  fields: LogFields;
}

export function captureLogger(): Logger & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  return { entries, log: (severity, message, fields = {}) => entries.push({ severity, message, fields }) };
}

export type CoreStep = PartnerApiError | 'core';

export interface FakeCore {
  readonly unlockClientFor: UnlockClientFor;
  readonly calls: { jobId: string; input: StoreUnlockInput }[];
  readonly script: CoreStep[];
}

export function fakeCore(script: CoreStep[] = []): FakeCore {
  const paidBy = new Map<string, string>();
  const usedOn = new Map<string, string>();
  const calls: FakeCore['calls'] = [];
  return {
    calls,
    script,
    unlockClientFor: () => ({
      async unlock(jobId, input): Promise<UnlockResponse> {
        calls.push({ jobId, input });
        const step = script.shift() ?? 'core';
        if (step !== 'core') throw step;
        const used = usedOn.get(input.transaction_id);
        const init = { operation: 'unlockJob', status: 409, attempts: 1 } as const;
        if (used !== undefined && used !== jobId) throw new TransactionAlreadyUsedError(init);
        const paid = paidBy.get(jobId);
        if (paid !== undefined && paid !== input.transaction_id) throw new AlreadyPaidError(init);
        paidBy.set(jobId, input.transaction_id);
        usedOn.set(input.transaction_id, jobId);
        return { job_id: jobId, status: 'paid', order_code: 'ABC123' };
      },
    }),
  };
}

/** App Check stand-in: the exact token passes; `unreachable` answers as a key-set fetch failure would. */
export function appCheck(mode: 'enforce' | 'unreachable' | 'throws' = 'enforce'): Authenticate & { calls: number } {
  const hook = Object.assign(
    (request: { headers: Readonly<Record<string, string>> }) => {
      hook.calls++;
      if (mode === 'throws') throw new Error('hook bug');
      if (mode === 'unreachable') return { ok: false as const, code: 'internal_error' as const, reason: 'keys' };
      return request.headers['x-firebase-appcheck'] === APP_CHECK_TOKEN
        ? { ok: true as const }
        : { ok: false as const, code: 'app_check_failed' as const, reason: 'invalid_token' };
    },
    { calls: 0 },
  );
  return hook;
}

export interface Harness {
  handle(request: HandlerRequest): Promise<HandlerResponse>;
  readonly core: FakeCore;
  readonly logger: ReturnType<typeof captureLogger>;
  readonly auth: ReturnType<typeof appCheck>;
}

export interface HarnessOptions {
  auth?: Parameters<typeof appCheck>[0];
  script?: CoreStep[];
  entries?: Parameters<typeof createMemoryConfigSource>[0];
  logContext?: ReceiptHandlerDeps['logContext'];
}

export async function harness(options: HarnessOptions = {}): Promise<Harness> {
  const fx = await getFixtures();
  const core = fakeCore(options.script);
  const logger = captureLogger();
  const auth = appCheck(options.auth);
  const configSource = createMemoryConfigSource(
    options.entries ?? {
      [PARTNER]: {
        config: {
          partner_id: PARTNER,
          apps: {
            ios: { bundle_id: BUNDLE_ID, product_ids: [IOS_PRODUCT, FAKE_PRODUCT] },
            android: {
              package_name: PLAY_PACKAGE,
              product_ids: [PLAY_PRODUCT],
              play_public_key: play.publicKeyBase64,
            },
          },
          allowed_environments: ['production', 'sandbox', 'xcode', 'test'],
        },
        key: KEY,
      },
    },
  );
  let id = 0;
  const handle = createReceiptHandler({
    configSource,
    policy: TEST_POLICY,
    unlockClientFor: core.unlockClientFor,
    now: () => new Date('2026-11-25T12:00:00Z'),
    trustAnchors: fx.anchors,
    logger,
    cors: CORS,
    authenticate: auth,
    requestId: () => `req-${++id}`,
    ...(options.logContext ? { logContext: options.logContext } : {}),
  });
  return { handle, core, logger, auth };
}

// --- Requests ----------------------------------------------------------------------------------------------------

export interface RequestOptions {
  method?: string;
  path?: string;
  origin?: string;
  token?: string | null;
  contentType?: string | null;
  headers?: Record<string, string | string[]>;
  body?: Uint8Array | string | object;
}

export function receiptBody(receipt: Receipt, paymentRef: string, extra: Record<string, unknown> = {}) {
  return { partner_id: PARTNER, job_id: JOB, payment_ref: paymentRef, receipt, ...extra };
}

export function req(options: RequestOptions = {}): HandlerRequest {
  const headers: Record<string, string | string[]> = { ...options.headers };
  if (options.origin !== undefined) headers.Origin = options.origin;
  if (options.token !== null) headers['X-Firebase-AppCheck'] = options.token ?? APP_CHECK_TOKEN;
  if (options.contentType !== null) headers['Content-Type'] = options.contentType ?? 'application/json';
  const raw = options.body;
  const body =
    raw === undefined
      ? undefined
      : raw instanceof Uint8Array
        ? raw
        : Buffer.from(typeof raw === 'string' ? raw : JSON.stringify(raw), 'utf8');
  return { method: options.method ?? 'POST', path: options.path ?? '/v1/receipts', headers, body };
}

// --- The case table ----------------------------------------------------------------------------------------------

export interface Expected {
  status: number;
  code?: VerifierAnswerName;
  /** Exact JSON body, when given. */
  body?: unknown;
  /** Whether the request reaches `verifyAndUnlock` (schema passed). */
  decided?: boolean;
}

export interface HandlerCase {
  name: string;
  options?: HarnessOptions;
  /** Requests sent in order on the same handler; `expect` holds for the last one. */
  requests: (fx: Fixtures) => HandlerRequest[];
  expect: Expected;
}

const paid: Expected = { status: 200, code: 'paid', body: { status: 'paid' }, decided: true };
const error = (status: number, code: VerifierAnswerName, decided = false): Expected => ({
  status,
  code,
  body: { error: { code } },
  decided,
});

export const HANDLER_CASES: readonly HandlerCase[] = [
  // Paths.
  {
    name: 'fake receipt on /v1/receipts → paid',
    requests: (fx) => [req({ body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: paid,
  },
  {
    name: 'fake receipt on /verifier/v1/receipts → paid',
    requests: (fx) => [req({ path: '/verifier/v1/receipts', body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: paid,
  },
  {
    name: 'query string ignored',
    requests: (fx) => [req({ path: '/verifier/v1/receipts?x=1', body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: paid,
  },
  {
    name: 'App Store receipt → paid',
    requests: (fx) => [req({ body: receiptBody(fx.receipts.appStore, IOS_REF) })],
    expect: paid,
  },
  {
    name: 'Play receipt → paid',
    requests: (fx) => [req({ path: '/verifier/v1/receipts', body: receiptBody(fx.receipts.play, PLAY_REF) })],
    expect: paid,
  },
  {
    name: 'same receipt again → paid (idempotent)',
    requests: (fx) => [
      req({ body: receiptBody(fx.receipts.fake, FAKE_REF) }),
      req({ body: receiptBody(fx.receipts.fake, FAKE_REF) }),
    ],
    expect: paid,
  },
  {
    name: 'same transaction for another job → 409 transaction_already_used',
    requests: (fx) => [
      req({ body: receiptBody(fx.receipts.fake, FAKE_REF) }),
      req({ body: receiptBody(fx.receipts.fake, FAKE_REF, { job_id: OTHER_JOB }) }),
    ],
    expect: error(409, 'transaction_already_used', true),
  },
  {
    name: 'second transaction for a paid job → 409 already_paid',
    requests: (fx) => [
      req({ body: receiptBody(fx.receipts.fake, FAKE_REF) }),
      req({ body: receiptBody(fx.receipts.otherFake, FAKE_REF) }),
    ],
    expect: error(409, 'already_paid', true),
  },
  {
    name: 'Play receipt with a bad signature → 400 invalid_receipt',
    requests: (fx) => [req({ body: receiptBody(fx.receipts.badPlay, PLAY_REF) })],
    expect: error(400, 'invalid_receipt', true),
  },
  {
    name: 'App Store receipt bound to another ref → 400 binding_mismatch',
    requests: (fx) => [req({ body: receiptBody(fx.receipts.appStore, FAKE_REF) })],
    expect: error(400, 'binding_mismatch', true),
  },
  {
    name: 'unknown partner → 400 unknown_partner',
    requests: (fx) => [req({ body: receiptBody(fx.receipts.fake, FAKE_REF, { partner_id: 'nobody-here' }) })],
    expect: error(400, 'unknown_partner', true),
  },
  {
    name: 'core 5xx after retries → 502 unlock_failed',
    options: { script: [new ServerError({ operation: 'unlockJob', status: 503, attempts: 3 })] },
    requests: (fx) => [req({ body: receiptBody(fx.receipts.appStore, IOS_REF) })],
    expect: error(502, 'unlock_failed', true),
  },
  {
    name: 'unreadable configuration → 500 internal_error',
    options: { entries: { [PARTNER]: { config: { partner_id: PARTNER }, key: KEY } } },
    requests: (fx) => [req({ body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: error(500, 'internal_error', true),
  },
  {
    name: '/verifier/verifier/v1/receipts → 404 not_found',
    requests: (fx) => [req({ path: '/verifier/verifier/v1/receipts', body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: error(404, 'not_found'),
  },
  ...['/', '/v1', '/v1/receipts/', '/v2/receipts', '/verifier', '/verifierv1/receipts', '/x/v1/receipts'].map(
    (path): HandlerCase => ({
      name: `${path} → 404 not_found`,
      requests: (fx) => [req({ path, body: receiptBody(fx.receipts.fake, FAKE_REF) })],
      expect: error(404, 'not_found'),
    }),
  ),
  {
    name: 'GET on receipts → 405 method_not_allowed',
    requests: () => [req({ method: 'GET' })],
    expect: error(405, 'method_not_allowed'),
  },
  {
    name: 'PUT on /verifier/v1/receipts → 405 method_not_allowed',
    requests: (fx) => [
      req({ method: 'PUT', path: '/verifier/v1/receipts', body: receiptBody(fx.receipts.fake, FAKE_REF) }),
    ],
    expect: error(405, 'method_not_allowed'),
  },
  {
    name: 'POST on health → 405 method_not_allowed',
    requests: () => [req({ path: '/v1/health', body: {} })],
    expect: error(405, 'method_not_allowed'),
  },
  {
    name: 'health → 200 with the deployment, no authentication',
    requests: () => [req({ method: 'GET', path: '/v1/health', token: null, contentType: null })],
    expect: { status: 200, body: { status: 'ok', deployment: 'test' } },
  },
  {
    name: 'health under /verifier → 200',
    requests: () => [req({ method: 'get', path: '/verifier/v1/health', token: null, contentType: null })],
    expect: { status: 200, body: { status: 'ok', deployment: 'test' } },
  },
  // Authentication: before the body.
  {
    name: 'missing App Check token → 401 app_check_failed',
    requests: (fx) => [req({ token: null, body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: error(401, 'app_check_failed'),
  },
  {
    name: 'wrong App Check token → 401 app_check_failed',
    requests: (fx) => [req({ token: `${APP_CHECK_TOKEN}x`, body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: error(401, 'app_check_failed'),
  },
  {
    name: 'refused authentication with a non-JSON body → 401, not 400',
    requests: () => [req({ token: null, body: 'not json' })],
    expect: error(401, 'app_check_failed'),
  },
  {
    name: 'refused authentication with an oversized body → 401, not 413',
    requests: () => [req({ token: null, body: new Uint8Array(MAX_BODY_BYTES + 1) })],
    expect: error(401, 'app_check_failed'),
  },
  {
    name: 'App Check keys unreachable → 500 internal_error',
    options: { auth: 'unreachable' },
    requests: (fx) => [req({ body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: error(500, 'internal_error'),
  },
  {
    name: 'authentication hook throws → 500 internal_error',
    options: { auth: 'throws' },
    requests: (fx) => [req({ body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: error(500, 'internal_error'),
  },
  // Size.
  {
    name: 'body of 64 KiB + 1 → 413 request_too_large',
    requests: () => [req({ body: new Uint8Array(MAX_BODY_BYTES + 1) })],
    expect: error(413, 'request_too_large'),
  },
  {
    name: 'declared Content-Length over 64 KiB → 413 request_too_large',
    requests: (fx) => [
      req({ body: receiptBody(fx.receipts.fake, FAKE_REF), headers: { 'Content-Length': String(MAX_BODY_BYTES + 1) } }),
    ],
    expect: error(413, 'request_too_large'),
  },
  {
    name: 'body of exactly 64 KiB passes the size check (padded JSON) → paid',
    requests: (fx) => {
      const json = JSON.stringify(receiptBody(fx.receipts.fake, FAKE_REF));
      return [req({ body: json + ' '.repeat(MAX_BODY_BYTES - Buffer.byteLength(json)) })];
    },
    expect: paid,
  },
  // Schema.
  {
    name: 'non-JSON body → 400 invalid_request',
    requests: () => [req({ body: '{"partner_id":' })],
    expect: error(400, 'invalid_request'),
  },
  {
    name: 'invalid UTF-8 → 400 invalid_request',
    requests: () => [req({ body: new Uint8Array([0x7b, 0xff, 0x7d]) })],
    expect: error(400, 'invalid_request'),
  },
  {
    name: 'empty body → 400 invalid_request',
    requests: () => [req({})],
    expect: error(400, 'invalid_request'),
  },
  {
    name: 'JSON that is not an object → 400 invalid_request',
    requests: () => [req({ body: '[1,2]' })],
    expect: error(400, 'invalid_request'),
  },
  {
    name: 'not application/json → 400 invalid_request',
    requests: (fx) => [req({ contentType: 'text/plain', body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: error(400, 'invalid_request'),
  },
  {
    name: 'application/json with a charset → processed',
    requests: (fx) => [
      req({ contentType: 'application/json; charset=utf-8', body: receiptBody(fx.receipts.fake, FAKE_REF) }),
    ],
    expect: paid,
  },
  {
    name: 'bad partner id → 400 invalid_request',
    requests: (fx) => [req({ body: receiptBody(fx.receipts.fake, FAKE_REF, { partner_id: '../etc' }) })],
    expect: error(400, 'invalid_request'),
  },
  {
    name: 'bad job id → 400 invalid_request',
    requests: (fx) => [req({ body: receiptBody(fx.receipts.fake, FAKE_REF, { job_id: 'job-1' }) })],
    expect: error(400, 'invalid_request'),
  },
  {
    name: 'upper-case payment ref → 400 invalid_request',
    requests: (fx) => [req({ body: receiptBody(fx.receipts.fake, FAKE_REF.toUpperCase()) })],
    expect: error(400, 'invalid_request'),
  },
  {
    name: 'unknown receipt kind → 400 invalid_request',
    requests: () => [req({ body: receiptBody({ kind: 'paypal' } as unknown as Receipt, FAKE_REF) })],
    expect: error(400, 'invalid_request'),
  },
  {
    name: 'App Store receipt that is not a compact JWS → 400 invalid_request',
    requests: () => [req({ body: receiptBody({ kind: 'app-store', jws: 'not a jws' }, IOS_REF) })],
    expect: error(400, 'invalid_request'),
  },
  {
    name: 'unknown top-level fields ignored → paid',
    requests: (fx) => [req({ body: receiptBody(fx.receipts.fake, FAKE_REF, { extra: { nested: true } }) })],
    expect: paid,
  },
  // CORS: the answers; the headers are asserted in cors.test.ts.
  {
    name: 'POST from an allowed origin → processed',
    requests: (fx) => [req({ origin: ALLOWED_ORIGIN, body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: paid,
  },
  {
    name: 'POST from a preview channel → processed',
    requests: (fx) => [req({ origin: PREVIEW_ORIGIN, body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: paid,
  },
  {
    name: 'POST from a disallowed origin → 403 origin_not_allowed',
    requests: (fx) => [req({ origin: 'https://evil.test', body: receiptBody(fx.receipts.fake, FAKE_REF) })],
    expect: error(403, 'origin_not_allowed'),
  },
  {
    name: 'disallowed origin on an unknown path → 403 (origin first)',
    requests: () => [req({ origin: 'https://evil.test', path: '/nowhere' })],
    expect: error(403, 'origin_not_allowed'),
  },
  {
    name: 'preflight from an allowed origin → 204',
    requests: () => [
      req({
        method: 'OPTIONS',
        origin: ALLOWED_ORIGIN,
        token: null,
        contentType: null,
        headers: { 'Access-Control-Request-Method': 'POST' },
      }),
    ],
    expect: { status: 204 },
  },
  {
    name: 'preflight from a disallowed origin → bare 204',
    requests: () => [req({ method: 'OPTIONS', origin: 'https://evil.test', token: null, contentType: null })],
    expect: { status: 204 },
  },
  {
    name: 'preflight on an unknown path → 404',
    requests: () => [req({ method: 'OPTIONS', path: '/v1/other', origin: ALLOWED_ORIGIN, token: null })],
    expect: error(404, 'not_found'),
  },
];
