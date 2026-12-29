/**
 * `verifyAndUnlock`: the unlock body per receipt kind, every row of the unlock mapping, the `401`
 * key-refresh retry, the 20 s budget, configuration failures, and no unlock (no key read) for a refused receipt. Runs
 * against an in-memory unlock fake that keeps core's single-use rules.
 */
import { generateKeyPairSync } from 'node:crypto';
import type { FakeReceipt, Money, Receipt } from '@snap4id-sdk/embed-protocol';
import {
  AbortedError,
  AlreadyPaidError,
  EnvironmentNotAllowedError,
  InvalidArgumentError,
  InvalidRequestError,
  InvalidResponseError,
  JobNotPayableError,
  NetworkError,
  NotFoundError,
  PaymentRefMismatchError,
  ServerError,
  TimeoutError,
  TransactionAlreadyUsedError,
  UnauthorizedError,
  UnexpectedResponseError,
  UnknownProductError,
  type PartnerApiError,
  type PartnerApiErrorInit,
  type StoreUnlockInput,
  type UnlockResponse,
} from '@snap4id-sdk/partner-api';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createMemoryConfigSource,
  loadUnlockKey,
  UNLOCK_BUDGET_MS,
  VERIFIER_CODES,
  verifyAndUnlock,
  withCache,
  type DeploymentPolicy,
  type LogSeverity,
  type Logger,
  type PartnerConfigSource,
  type ReceiptEnvironment,
  type UnlockClient,
  type UnlockClientFor,
  type UnlockKey,
  type VerificationRequest,
  type VerifierAnswer,
  type VerifierAnswerName,
  type VerifyAndUnlockDeps,
} from '../src/index';
import {
  BUNDLE_ID,
  createIosFixtures,
  PAYMENT_REF as IOS_REF,
  PRODUCT_ID as IOS_PRODUCT,
  type IosFixtures,
} from './fixtures/gen-ios';
import {
  generatePlayKeyPair,
  PAYMENT_REF as PLAY_REF,
  PLAY_PACKAGE,
  PLAY_PRODUCT,
  playReceipt,
} from './fixtures/gen-play';

const PARTNER = 'demo-partner';
const JOB = 'eu-6b1f0c2e-7d4a-4e8b-9c3f-1a2b3c4d5e6f';
const OTHER_JOB = 'eu-0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const FAKE_REF = '0d9e8f7a-6b5c-4d3e-8f2a-1b0c9d8e7f6a';
const FAKE_PRODUCT = 'pl.example.host.snap4id.fake';
const TEST: DeploymentPolicy = { deployment: 'test', acceptTestReceipts: true };
const PRODUCTION: DeploymentPolicy = { deployment: 'production', acceptTestReceipts: false };
const now = () => new Date('2026-11-25T12:00:00Z');

const play = generatePlayKeyPair();
const pem = () => generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
const KEY_A = { key_id: 'snap4id-verifier-a', private_key_pem: pem() };
const KEY_B = { key_id: 'snap4id-verifier-b', private_key_pem: pem() };

function configDoc(environments: ReceiptEnvironment[] = ['production', 'sandbox', 'xcode', 'test']) {
  return {
    partner_id: PARTNER,
    apps: {
      ios: { bundle_id: BUNDLE_ID, product_ids: [IOS_PRODUCT, FAKE_PRODUCT] },
      android: { package_name: PLAY_PACKAGE, product_ids: [PLAY_PRODUCT], play_public_key: play.publicKeyBase64 },
    },
    allowed_environments: environments,
  };
}

// --- The in-memory unlock fake (core's unlock rules, idempotent repeat first) ------------------------------------------

interface UnlockCall {
  partnerId: string;
  keyId: string;
  jobId: string;
  input: StoreUnlockInput;
  signal: AbortSignal | undefined;
}

/** A scripted answer: an error to throw, `'hang'` (never settles, ignores the signal) or `'core'` (the rules). */
type Script = PartnerApiError | Error | 'hang' | 'hang-abortable' | 'core';

interface FakeCore {
  unlockClientFor: UnlockClientFor;
  calls: UnlockCall[];
  /** Answers in order; when empty, `'core'`. */
  script: Script[];
  /** Key ids core accepts (default: every key). */
  acceptedKeyIds?: Set<string>;
}

const init = (status?: number): PartnerApiErrorInit => ({ operation: 'unlockJob', status, attempts: 1 });

function fakeCore(): FakeCore {
  const paidBy = new Map<string, string>(); // job → transaction
  const usedOn = new Map<string, string>(); // transaction → job
  const core: FakeCore = {
    calls: [],
    script: [],
    unlockClientFor(partnerId: string, key: UnlockKey): UnlockClient {
      return {
        async unlock(jobId, input, options): Promise<UnlockResponse> {
          core.calls.push({ partnerId, keyId: key.key_id, jobId, input, signal: options?.signal });
          const step = core.script.shift() ?? 'core';
          if (step === 'hang') return new Promise<never>(() => {});
          if (step === 'hang-abortable') {
            return new Promise<never>((_, reject) => {
              options?.signal?.addEventListener('abort', () => reject(new AbortedError({ ...init(), attempts: 1 })));
            });
          }
          if (step !== 'core') throw step;
          if (core.acceptedKeyIds && !core.acceptedKeyIds.has(key.key_id)) throw new UnauthorizedError(init(401));
          const transaction = input.transaction_id;
          const usedJob = usedOn.get(transaction);
          if (usedJob !== undefined && usedJob !== jobId) throw new TransactionAlreadyUsedError(init(409));
          const paid = paidBy.get(jobId);
          if (paid !== undefined && paid !== transaction) throw new AlreadyPaidError(init(409));
          paidBy.set(jobId, transaction);
          usedOn.set(transaction, jobId);
          return { job_id: jobId, status: 'paid', order_code: 'ABC123' };
        },
      };
    },
  };
  return core;
}

// --- Harness ---------------------------------------------------------------------------------------------------

interface LogEntry {
  severity: LogSeverity;
  message: string;
  fields: Record<string, unknown>;
}

function captureLogger(): Logger & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  return { entries, log: (severity, message, fields = {}) => entries.push({ severity, message, fields }) };
}

/** A source over a mutable key, counting reads. */
function countingSource(base: PartnerConfigSource) {
  const reads = { config: 0, key: 0 };
  const source: PartnerConfigSource = {
    getConfig: (id) => {
      reads.config++;
      return base.getConfig(id);
    },
    getUnlockKey: (id) => {
      reads.key++;
      return base.getUnlockKey(id);
    },
  };
  return { source, reads };
}

const produced = new Set<VerifierAnswerName>();
const codeOf = (answer: VerifierAnswer): VerifierAnswerName => {
  const name = 'status' in answer.body ? 'paid' : answer.body.error.code;
  produced.add(name);
  return name;
};

interface Setup {
  core: FakeCore;
  logger: ReturnType<typeof captureLogger>;
  reads: { config: number; key: number };
  deps: VerifyAndUnlockDeps;
}

function setup(options: { entries?: Parameters<typeof createMemoryConfigSource>[0]; policy?: DeploymentPolicy } = {}) {
  const core = fakeCore();
  const logger = captureLogger();
  const { source, reads } = countingSource(
    createMemoryConfigSource(options.entries ?? { [PARTNER]: { config: configDoc(), key: KEY_A } }),
  );
  const deps: VerifyAndUnlockDeps = {
    configSource: source,
    policy: options.policy ?? TEST,
    unlockClientFor: core.unlockClientFor,
    now,
    trustAnchors: fx.anchors,
    logger,
  };
  return { core, logger, reads, deps } satisfies Setup;
}

function fakeReceipt(overrides: Partial<FakeReceipt> = {}): FakeReceipt {
  return {
    kind: 'fake',
    testOnly: true,
    transactionId: 'fake-txn-0001',
    productId: FAKE_PRODUCT,
    accountToken: FAKE_REF,
    purchasedAt: '2026-11-25T11:59:00Z',
    ...overrides,
  };
}

function request(receipt: Receipt, paymentRef: string, extra: Partial<VerificationRequest> = {}): VerificationRequest {
  return { partner_id: PARTNER, job_id: JOB, payment_ref: paymentRef, receipt, ...extra };
}

const fakeRequest = (extra: Partial<VerificationRequest> = {}, receipt = fakeReceipt()) =>
  request(receipt, FAKE_REF, extra);

let fx: IosFixtures;
beforeAll(async () => {
  fx = await createIosFixtures();
});
afterEach(() => {
  vi.useRealTimers();
});

// --- The unlock body -------------------------------------------------------------------------------------------

describe('the unlock body', () => {
  it('fake receipt: platform test, environment test, receipt verbatim, no price', async () => {
    const { core, deps } = setup();
    const receipt = fakeReceipt();
    expect(codeOf(await verifyAndUnlock(fakeRequest({}, receipt), deps))).toBe('paid');
    expect(core.calls).toHaveLength(1);
    const call = core.calls[0]!;
    expect(call).toMatchObject({ partnerId: PARTNER, keyId: KEY_A.key_id, jobId: JOB });
    expect(call.input).toEqual({
      payment_ref: FAKE_REF,
      platform: 'test',
      product_id: FAKE_PRODUCT,
      transaction_id: 'fake-txn-0001',
      environment: 'test',
      receipt,
    });
    expect(call.input.receipt).toBe(receipt);
    expect(call.input).not.toHaveProperty('price');
    expect(call.input).not.toHaveProperty('price_source');
    expect(call.input).not.toHaveProperty('original_transaction_id');
  });

  it('fake receipt with a host price: forwarded with price_source host', async () => {
    const { core, deps } = setup();
    const price: Money = { amount_minor: 1999, currency: 'PLN' };
    expect(codeOf(await verifyAndUnlock(fakeRequest({ price }), deps))).toBe('paid');
    expect(core.calls[0]!.input).toMatchObject({ price, price_source: 'host' });
  });

  it('App Store: ios, payload ids incl. original_transaction_id, environment, signed price wins (logged)', async () => {
    const { core, deps, logger } = setup();
    const jws = await fx.sign({ transactionId: '2000000900000001', originalTransactionId: '2000000800000001' });
    const receipt: Receipt = { kind: 'app-store', jws };
    const host: Money = { amount_minor: 2500, currency: 'PLN' };
    expect(codeOf(await verifyAndUnlock(request(receipt, IOS_REF, { price: host }), deps))).toBe('paid');
    expect(core.calls[0]!.input).toEqual({
      payment_ref: IOS_REF,
      platform: 'ios',
      product_id: IOS_PRODUCT,
      transaction_id: '2000000900000001',
      original_transaction_id: '2000000800000001',
      environment: 'sandbox',
      price: { amount_minor: 1999, currency: 'PLN' },
      price_source: 'store',
      receipt,
    });
    const differs = logger.entries.find((e) => e.severity === 'WARNING' && /differs/.test(e.message));
    expect(differs?.fields).toMatchObject({ store_amount_minor: 1999, host_amount_minor: 2500 });
  });

  it('App Store: Production → production; no originalTransactionId → field absent; no exact price → host', async () => {
    const { core, deps } = setup();
    const jws = await fx.sign({ environment: 'Production', originalTransactionId: undefined, price: 19_995 });
    const host: Money = { amount_minor: 2000, currency: 'PLN' };
    expect(codeOf(await verifyAndUnlock(request({ kind: 'app-store', jws }, IOS_REF, { price: host }), deps))).toBe(
      'paid',
    );
    const input = core.calls[0]!.input;
    expect(input).toMatchObject({ environment: 'production', price: host, price_source: 'host' });
    expect(input).not.toHaveProperty('original_transaction_id');
  });

  it('App Store Xcode-signed (test receipts on): environment xcode', async () => {
    const { core, deps } = setup();
    const jws = await fx.signXcode();
    expect(codeOf(await verifyAndUnlock(request({ kind: 'app-store', jws }, IOS_REF), deps))).toBe('paid');
    expect(core.calls[0]!.input).toMatchObject({ platform: 'ios', environment: 'xcode', price_source: 'store' });
  });

  it('Play: android, orderId as transaction, purchaseType → environment, no store price', async () => {
    const { core, deps } = setup();
    const receipt = playReceipt(play.privateKey, { purchaseType: 0 });
    expect(codeOf(await verifyAndUnlock(request(receipt, PLAY_REF), deps))).toBe('paid');
    expect(core.calls[0]!.input).toEqual({
      payment_ref: PLAY_REF,
      platform: 'android',
      product_id: PLAY_PRODUCT,
      transaction_id: 'GPA.3345-1234-5678-90123',
      environment: 'sandbox',
      receipt,
    });
  });

  it('Play without orderId and a long token: pt-sha256 transaction id', async () => {
    const { core, deps } = setup();
    const receipt = playReceipt(play.privateKey, { orderId: undefined, purchaseToken: 't'.repeat(200) });
    expect(codeOf(await verifyAndUnlock(request(receipt, PLAY_REF), deps))).toBe('paid');
    expect(core.calls[0]!.input.transaction_id).toMatch(/^pt-sha256:[0-9a-f]{64}$/);
    expect(core.calls[0]!.input.environment).toBe('production');
  });
});

// --- Core answers ----------------------------------------------------------------------------------------------

describe('core answers', () => {
  it('200 → paid; the same (job, transaction) again → paid, one unlock per call', async () => {
    const { core, deps } = setup();
    expect(await verifyAndUnlock(fakeRequest(), deps)).toEqual({
      status: 200,
      body: { status: 'paid' },
      retryable: false,
    });
    expect(codeOf(await verifyAndUnlock(fakeRequest(), deps))).toBe('paid');
    expect(core.calls).toHaveLength(2);
    expect(core.calls[1]!.input).toEqual(core.calls[0]!.input);
  });

  it('core single use: the transaction on another job → transaction_already_used; another transaction → already_paid', async () => {
    const { deps, logger } = setup();
    expect(codeOf(await verifyAndUnlock(fakeRequest(), deps))).toBe('paid');
    expect(await verifyAndUnlock(fakeRequest({ job_id: OTHER_JOB }), deps)).toEqual({
      status: 409,
      body: { error: { code: 'transaction_already_used' } },
      retryable: false,
    });
    const second = fakeRequest({}, fakeReceipt({ transactionId: 'fake-txn-0002' }));
    expect(await verifyAndUnlock(second, deps)).toEqual({
      status: 409,
      body: { error: { code: 'already_paid' } },
      retryable: false,
    });
    expect(logger.entries.at(-1)).toMatchObject({ severity: 'WARNING', fields: { decision: 'already_paid' } });
  });

  const rows: [string, () => PartnerApiError | Error, VerifierAnswerName, number][] = [
    ['400 payment_ref_mismatch', () => new PaymentRefMismatchError(init(400)), 'payment_ref_mismatch', 400],
    ['400 unknown_product', () => new UnknownProductError(init(400)), 'unknown_product', 400],
    ['400 environment_not_allowed', () => new EnvironmentNotAllowedError(init(400)), 'environment_not_allowed', 400],
    ['400 invalid_request', () => new InvalidRequestError(init(400)), 'unlock_failed', 502],
    ['404 not_found', () => new NotFoundError(init(404)), 'binding_mismatch', 400],
    ['409 transaction_already_used', () => new TransactionAlreadyUsedError(init(409)), 'transaction_already_used', 409],
    ['409 already_paid', () => new AlreadyPaidError(init(409)), 'already_paid', 409],
    ['409 job_not_payable', () => new JobNotPayableError(init(409)), 'job_not_payable', 409],
    ['ServerError', () => new ServerError(init(503)), 'unlock_failed', 502],
    ['TimeoutError', () => new TimeoutError(init()), 'unlock_failed', 502],
    ['NetworkError', () => new NetworkError(init()), 'unlock_failed', 502],
    ['AbortedError', () => new AbortedError(init()), 'unlock_failed', 502],
    ['InvalidResponseError', () => new InvalidResponseError(init(200)), 'unlock_failed', 502],
    [
      'UnexpectedResponseError',
      () => new UnexpectedResponseError({ ...init(418), rawCode: 'teapot' }),
      'unlock_failed',
      502,
    ],
    ['InvalidArgumentError', () => new InvalidArgumentError({ ...init(), attempts: 0 }), 'unlock_failed', 502],
    ['a non-Partner-API throw', () => new TypeError('bug'), 'unlock_failed', 502],
  ];

  it.each(rows)('%s → %s', async (_row, error, code, status) => {
    const { core, deps, logger } = setup();
    core.script.push(error());
    const answer = await verifyAndUnlock(fakeRequest(), deps);
    expect(codeOf(answer)).toBe(code);
    expect(answer.status).toBe(status);
    expect(answer.retryable).toBe(code === 'unlock_failed');
    expect(core.calls).toHaveLength(1);
    expect(logger.entries.at(-1)?.fields).toMatchObject({ decision: code, partner_id: PARTNER, job_id: JOB });
  });

  it('contract drift (invalid_request, client-side contract codes) is logged at error level', async () => {
    for (const error of [new InvalidRequestError(init(400)), new UnexpectedResponseError(init(418))]) {
      const { core, deps, logger } = setup();
      core.script.push(error);
      await verifyAndUnlock(fakeRequest(), deps);
      expect(logger.entries.at(-1)).toMatchObject({ severity: 'ERROR', fields: { core_code: error.code } });
    }
  });
});

describe('401: the cached key is invalidated, re-read and used once more', () => {
  function rotating() {
    let key: unknown = KEY_A;
    let reads = 0;
    const base: PartnerConfigSource = {
      getConfig: (id) => createMemoryConfigSource({ [PARTNER]: { config: configDoc() } }).getConfig(id),
      async getUnlockKey() {
        reads++;
        return loadUnlockKey(key, 'rotating');
      },
    };
    const cached = withCache(base, { ttlMs: 60_000 });
    const invalidate = vi.spyOn(cached, 'invalidateKey');
    return { cached, invalidate, rotate: (next: unknown) => (key = next), reads: () => reads };
  }

  it('rotated key: 401 → fresh key → paid', async () => {
    const { cached, invalidate, rotate, reads } = rotating();
    const core = fakeCore();
    core.acceptedKeyIds = new Set([KEY_A.key_id]);
    const deps: VerifyAndUnlockDeps = {
      configSource: cached,
      policy: TEST,
      unlockClientFor: core.unlockClientFor,
      now,
    };
    expect(codeOf(await verifyAndUnlock(fakeRequest(), deps))).toBe('paid');
    // Core moves to key B while the verifier still caches key A.
    rotate(KEY_B);
    core.acceptedKeyIds = new Set([KEY_B.key_id]);
    expect(
      codeOf(
        await verifyAndUnlock(fakeRequest({ job_id: OTHER_JOB }, fakeReceipt({ transactionId: 'fake-txn-9' })), deps),
      ),
    ).toBe('paid');
    expect(invalidate).toHaveBeenCalledWith(PARTNER);
    expect(core.calls.map((c) => c.keyId)).toEqual([KEY_A.key_id, KEY_A.key_id, KEY_B.key_id]);
    expect(reads()).toBe(2);
    // Both attempts share the one budget signal.
    expect(core.calls[1]!.signal).toBe(core.calls[2]!.signal);
  });

  it('a second 401 → unlock_failed (no third attempt)', async () => {
    const { deps, core, logger } = setup();
    core.script.push(new UnauthorizedError(init(401)), new UnauthorizedError(init(401)));
    expect(await verifyAndUnlock(fakeRequest(), deps)).toEqual({
      status: 502,
      body: { error: { code: 'unlock_failed' } },
      retryable: true,
    });
    expect(core.calls).toHaveLength(2);
    expect(logger.entries.at(-1)).toMatchObject({ severity: 'ERROR', fields: { core_code: 'unauthorized' } });
  });

  it('401 then the key is gone → internal_error', async () => {
    let present = true;
    const core = fakeCore();
    core.script.push(new UnauthorizedError(init(401)));
    const deps: VerifyAndUnlockDeps = {
      configSource: {
        getConfig: (id) => createMemoryConfigSource({ [PARTNER]: { config: configDoc() } }).getConfig(id),
        async getUnlockKey() {
          if (!present) return null;
          present = false;
          return loadUnlockKey(KEY_A, 'once');
        },
      },
      policy: TEST,
      unlockClientFor: core.unlockClientFor,
      now,
    };
    expect(codeOf(await verifyAndUnlock(fakeRequest(), deps))).toBe('internal_error');
    expect(core.calls).toHaveLength(1);
  });
});

describe('the unlock budget', () => {
  it(`a core slower than the budget: the signal aborts at ${UNLOCK_BUDGET_MS} ms → unlock_failed`, async () => {
    vi.useFakeTimers();
    const { core, deps } = setup();
    core.script.push('hang-abortable');
    const pending = verifyAndUnlock(fakeRequest(), deps);
    await vi.advanceTimersByTimeAsync(UNLOCK_BUDGET_MS - 1);
    expect(core.calls[0]!.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(core.calls[0]!.signal?.aborted).toBe(true);
    expect(codeOf(await pending)).toBe('unlock_failed');
  });

  it('a client that ignores the signal is still answered at the budget', async () => {
    vi.useFakeTimers();
    const { core, deps } = setup();
    core.script.push('hang');
    let settled: VerifierAnswer | undefined;
    void verifyAndUnlock(fakeRequest(), deps).then((answer) => (settled = answer));
    await vi.advanceTimersByTimeAsync(UNLOCK_BUDGET_MS - 1);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled && codeOf(settled)).toBe('unlock_failed');
  });

  it('the budget is injectable (real timers)', async () => {
    const { core, deps } = setup();
    core.script.push('hang');
    const started = Date.now();
    expect(codeOf(await verifyAndUnlock(fakeRequest(), { ...deps, unlockBudgetMs: 30 }))).toBe('unlock_failed');
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

// --- Before the unlock -----------------------------------------------------------------------------------------

describe('partner configuration and key', () => {
  it('unknown partner → unknown_partner, nothing else read', async () => {
    const { core, deps, reads } = setup({ entries: {} });
    const answer = await verifyAndUnlock(fakeRequest(), deps);
    expect(codeOf(answer)).toBe('unknown_partner');
    expect(answer).toEqual({ status: 400, body: { error: { code: 'unknown_partner' } }, retryable: false });
    expect(reads.key).toBe(0);
    expect(core.calls).toHaveLength(0);
  });

  it('invalid configuration → internal_error (logged with paths, not values)', async () => {
    const { core, deps, logger } = setup({
      entries: { [PARTNER]: { config: { ...configDoc(), allowed_environments: [] }, key: KEY_A } },
    });
    expect(await verifyAndUnlock(fakeRequest(), deps)).toEqual({
      status: 500,
      body: { error: { code: 'internal_error' } },
      retryable: true,
    });
    expect(core.calls).toHaveLength(0);
    expect(logger.entries.at(-1)).toMatchObject({ severity: 'ERROR' });
    expect(String(logger.entries.at(-1)?.fields.config_problems)).toMatch(/allowed_environments/);
  });

  it('production deployment, configuration listing xcode / test (checkConfigForDeployment) → internal_error', async () => {
    const { core, deps } = setup({ policy: PRODUCTION });
    expect(codeOf(await verifyAndUnlock(fakeRequest(), deps))).toBe('internal_error');
    expect(core.calls).toHaveLength(0);
  });

  it('unreadable configuration (I/O) → internal_error', async () => {
    const { deps } = setup();
    const answer = await verifyAndUnlock(fakeRequest(), {
      ...deps,
      configSource: { getConfig: () => Promise.reject(new Error('EACCES')), getUnlockKey: async () => null },
    });
    expect(codeOf(answer)).toBe('internal_error');
  });

  it('missing key → internal_error, no unlock', async () => {
    const { core, deps } = setup({ entries: { [PARTNER]: { config: configDoc() } } });
    expect(codeOf(await verifyAndUnlock(fakeRequest(), deps))).toBe('internal_error');
    expect(core.calls).toHaveLength(0);
  });

  it('invalid key record → internal_error, no unlock, no key material logged', async () => {
    const { core, deps, logger } = setup({
      entries: { [PARTNER]: { config: configDoc(), key: { ...KEY_A, private_key_pem: 'not a key' } } },
    });
    expect(codeOf(await verifyAndUnlock(fakeRequest(), deps))).toBe('internal_error');
    expect(core.calls).toHaveLength(0);
    expect(JSON.stringify(logger.entries)).not.toContain('not a key');
  });

  it('a request outside the schema → invalid_request, no configuration read', async () => {
    const { core, deps, reads } = setup();
    const bad = { ...fakeRequest(), job_id: 'not a job' };
    expect(codeOf(await verifyAndUnlock(bad, deps))).toBe('invalid_request');
    expect(reads.config).toBe(0);
    expect(core.calls).toHaveLength(0);
  });
});

describe('a refused receipt never reads the key nor unlocks', () => {
  const cases: [
    string,
    () => Promise<{ req: VerificationRequest; policy?: DeploymentPolicy; envs?: ReceiptEnvironment[] }>,
    VerifierAnswerName,
  ][] = [
    [
      'fake receipt, test receipts off',
      async () => ({ req: fakeRequest(), policy: { deployment: 'test', acceptTestReceipts: false } }),
      'invalid_receipt',
    ],
    [
      'fake receipt, unknown product',
      async () => ({ req: fakeRequest({}, fakeReceipt({ productId: 'other.product' })) }),
      'unknown_product',
    ],
    ['fake receipt, another payment ref', async () => ({ req: request(fakeReceipt(), IOS_REF) }), 'binding_mismatch'],
    [
      'fake receipt, environment test not allowed',
      async () => ({ req: fakeRequest(), envs: ['production', 'sandbox'] }),
      'environment_not_allowed',
    ],
    [
      'App Store, tampered payload',
      async () => ({ req: request({ kind: 'app-store', jws: (await fx.variants()).tamperedPayload }, IOS_REF) }),
      'invalid_receipt',
    ],
    [
      'App Store, another bundle',
      async () => ({ req: request({ kind: 'app-store', jws: await fx.sign({ bundleId: 'pl.other.app' }) }, IOS_REF) }),
      'invalid_receipt',
    ],
    [
      'Play, bad signature',
      async () => ({
        req: request(
          { ...playReceipt(play.privateKey), signature: playReceipt(generatePlayKeyPair().privateKey).signature },
          PLAY_REF,
        ),
      }),
      'invalid_receipt',
    ],
    [
      'Play, sandbox not allowed',
      async () => ({ req: request(playReceipt(play.privateKey, { purchaseType: 0 }), PLAY_REF), envs: ['production'] }),
      'environment_not_allowed',
    ],
  ];

  it.each(cases)('%s → %s', async (_name, build, code) => {
    const { req, policy, envs } = await build();
    const { core, deps, reads } = setup({
      entries: { [PARTNER]: { config: configDoc(envs), key: KEY_A } },
      ...(policy ? { policy } : {}),
    });
    const answer = await verifyAndUnlock(req, deps);
    expect(codeOf(answer)).toBe(code);
    expect(answer.status).toBe(400);
    expect(reads.key).toBe(0);
    expect(core.calls).toHaveLength(0);
  });
});

// --- Logging and coverage --------------------------------------------------------------------

describe('logging', () => {
  it('one decision entry with the identifiers; no receipt, signature or key material anywhere', async () => {
    const { deps, logger } = setup();
    const receipt = playReceipt(play.privateKey);
    await verifyAndUnlock(request(receipt, PLAY_REF, { price: { amount_minor: 999, currency: 'PLN' } }), deps);
    const jws = await fx.sign();
    await verifyAndUnlock(request({ kind: 'app-store', jws }, IOS_REF, { job_id: OTHER_JOB }), deps);
    const decisions = logger.entries.filter((e) => 'decision' in e.fields);
    expect(decisions).toHaveLength(2);
    expect(decisions[0]!.fields).toEqual({
      decision: 'paid',
      partner_id: PARTNER,
      job_id: JOB,
      payment_ref: PLAY_REF,
      platform: 'android',
      product_id: PLAY_PRODUCT,
      environment: 'production',
      transaction_id: 'GPA.3345-1234-5678-90123',
      price_source: 'host',
      order_code: 'ABC123',
    });
    const all = JSON.stringify(logger.entries);
    for (const secret of [receipt.originalJson, receipt.signature, jws, jws.split('.')[2]!, KEY_A.private_key_pem]) {
      expect(all).not.toContain(secret);
    }
    expect(all).not.toContain('PRIVATE KEY');
    expect(all).not.toContain('purchaseToken');
  });
});

// Last in the file (vitest runs a file's tests in order).
it('every answer verifyAndUnlock owns is produced above', () => {
  // Every answer `verifyAndUnlock` owns was produced above. The rest belong to the HTTP
  // handler: authentication, origin, path, method and size.
  const handlerOnly = new Set([
    'app_check_failed',
    'origin_not_allowed',
    'not_found',
    'method_not_allowed',
    'request_too_large',
  ]);
  const expected = ['paid', ...VERIFIER_CODES.filter((code) => !handlerOnly.has(code))];
  expect([...produced].sort()).toEqual([...expected].sort());
});
