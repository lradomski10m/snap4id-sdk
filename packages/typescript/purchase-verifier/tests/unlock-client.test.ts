/**
 * The real unlock client: `createUnlockClientFor` over `createPartnerClient`, end to end through
 * `verifyAndUnlock` with a fake `fetch` standing in for core. Core's side checks the request signature with
 * embed-protocol's `verifyRequest` against the registered verifier public keys, so signing v1 with the key record's
 * `key_id` and Ed25519 key is asserted, not assumed. Typed errors from the real client map by class.
 */
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import type { FakeReceipt } from '@snap4id-sdk/embed-protocol';
import { createMemoryNonceStore, verifyRequest } from '@snap4id-sdk/embed-protocol/node';
import { describe, expect, it } from 'vitest';
import {
  createMemoryConfigSource,
  createUnlockClientFor,
  loadUnlockKey,
  UNLOCK_ATTEMPT_TIMEOUT_MS,
  UNLOCK_MAX_ATTEMPTS,
  verifyAndUnlock,
  withCache,
  type PartnerConfigSource,
  type VerificationRequest,
  type VerifierAnswer,
  type VerifyAndUnlockDeps,
} from '../src/index';

const BASE_URL = 'https://core.example/base';
const PARTNER = 'demo-partner';
const JOB = 'eu-6b1f0c2e-7d4a-4e8b-9c3f-1a2b3c4d5e6f';
const REF = '0d9e8f7a-6b5c-4d3e-8f2a-1b0c9d8e7f6a';
const PRODUCT = 'pl.example.host.snap4id.fake';

function edKey(keyId: string) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    record: { key_id: keyId, private_key_pem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString() },
    publicKeyPem: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
  };
}
const KEY_A = edKey('snap4id-verifier-a');
const KEY_B = edKey('snap4id-verifier-b');

const CONFIG = {
  partner_id: PARTNER,
  apps: { ios: { bundle_id: 'pl.example.host', product_ids: [PRODUCT] } },
  allowed_environments: ['test'],
};

const receipt: FakeReceipt = {
  kind: 'fake',
  testOnly: true,
  transactionId: 'fake-txn-0001',
  productId: PRODUCT,
  accountToken: REF,
  purchasedAt: '2026-11-25T11:59:00Z',
};
const request: VerificationRequest = { partner_id: PARTNER, job_id: JOB, payment_ref: REF, receipt };

type Reply = { status: number; body?: unknown } | 'network';

interface Seen {
  url: string;
  keyId: string | undefined;
  signatureOk: boolean;
  body: unknown;
}

/** Core over `fetch`: verifies the signature against the registered keys, then answers the next scripted reply. */
function fakeCore(registered: { keyId: string; publicKeyPem: string }[]) {
  const seen: Seen[] = [];
  const replies: Reply[] = [];
  const nonces = createMemoryNonceStore();
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const bytes = init?.body instanceof Uint8Array ? init.body : new Uint8Array();
    const verdict = await verifyRequest({
      headers,
      method: init?.method ?? 'GET',
      path: url.pathname,
      body: bytes,
      nonces,
      keys: async (partnerId, keyId) => {
        if (partnerId !== PARTNER) return { partner: 'unknown' };
        const key = registered.find((k) => k.keyId === keyId);
        return {
          partner: 'active',
          key: key && { partnerId, publicKeyPem: key.publicKeyPem, status: 'active', label: 'snap4id-verifier' },
        };
      },
    });
    seen.push({
      url: url.href,
      keyId: headers['x-key-id'],
      signatureOk: verdict.ok,
      body: JSON.parse(new TextDecoder().decode(bytes)),
    });
    const reply: Reply = verdict.ok
      ? (replies.shift() ?? { status: 200, body: { job_id: JOB, status: 'paid', order_code: 'ABC123' } })
      : { status: 401, body: { error: { code: 'unauthorized' } } };
    if (reply === 'network') throw new TypeError('fetch failed');
    return new Response(JSON.stringify(reply.body ?? {}), {
      status: reply.status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { fetch: fetchImpl, seen, replies };
}

function deps(core: ReturnType<typeof fakeCore>, source?: PartnerConfigSource): VerifyAndUnlockDeps {
  return {
    configSource: source ?? createMemoryConfigSource({ [PARTNER]: { config: CONFIG, key: KEY_A.record } }),
    policy: { deployment: 'test', acceptTestReceipts: true },
    unlockClientFor: createUnlockClientFor({ baseUrl: BASE_URL, fetch: core.fetch, sleep: async () => {} }),
    now: () => new Date('2026-11-25T12:00:00Z'),
  };
}

const code = (answer: VerifierAnswer) => ('status' in answer.body ? answer.body.status : answer.body.error.code);

describe('createUnlockClientFor (createPartnerClient, signing v1)', () => {
  it('signs with the key record and posts the unlock body; core verifies the signature', async () => {
    const core = fakeCore([{ keyId: KEY_A.record.key_id, publicKeyPem: KEY_A.publicKeyPem }]);
    expect(code(await verifyAndUnlock(request, deps(core)))).toBe('paid');
    expect(core.seen).toEqual([
      {
        url: `${BASE_URL}/api/v1/partner/jobs/${JOB}/unlock`,
        keyId: KEY_A.record.key_id,
        signatureOk: true,
        body: {
          payment_ref: REF,
          platform: 'test',
          product_id: PRODUCT,
          transaction_id: 'fake-txn-0001',
          environment: 'test',
          receipt,
        },
      },
    ]);
  });

  it(`retries a 5xx at most ${UNLOCK_MAX_ATTEMPTS} attempts in all, then unlock_failed`, async () => {
    const core = fakeCore([{ keyId: KEY_A.record.key_id, publicKeyPem: KEY_A.publicKeyPem }]);
    core.replies.push(...Array.from({ length: 10 }, () => ({ status: 503, body: { error: { code: 'x' } } })));
    expect(code(await verifyAndUnlock(request, deps(core)))).toBe('unlock_failed');
    expect(core.seen).toHaveLength(UNLOCK_MAX_ATTEMPTS);
    expect(UNLOCK_ATTEMPT_TIMEOUT_MS * UNLOCK_MAX_ATTEMPTS).toBeLessThan(30_000);
  });

  it('network failures after the retries → unlock_failed', async () => {
    const core = fakeCore([{ keyId: KEY_A.record.key_id, publicKeyPem: KEY_A.publicKeyPem }]);
    core.replies.push('network', 'network', 'network');
    expect(code(await verifyAndUnlock(request, deps(core)))).toBe('unlock_failed');
    expect(core.seen).toHaveLength(3);
  });

  it.each([
    [404, 'not_found', 'binding_mismatch'],
    [400, 'payment_ref_mismatch', 'payment_ref_mismatch'],
    [400, 'unknown_product', 'unknown_product'],
    [400, 'environment_not_allowed', 'environment_not_allowed'],
    [400, 'invalid_request', 'unlock_failed'],
    [409, 'transaction_already_used', 'transaction_already_used'],
    [409, 'already_paid', 'already_paid'],
    [409, 'job_not_payable', 'job_not_payable'],
    [409, 'not_a_contract_code', 'unlock_failed'],
  ])('core %i %s → %s (typed error of the real client)', async (status, coreCode, answer) => {
    const core = fakeCore([{ keyId: KEY_A.record.key_id, publicKeyPem: KEY_A.publicKeyPem }]);
    core.replies.push({ status, body: { error: { code: coreCode } } });
    expect(code(await verifyAndUnlock(request, deps(core)))).toBe(answer);
    expect(core.seen).toHaveLength(1);
  });

  it('a 200 naming another job → unlock_failed (InvalidResponseError)', async () => {
    const core = fakeCore([{ keyId: KEY_A.record.key_id, publicKeyPem: KEY_A.publicKeyPem }]);
    core.replies.push({
      status: 200,
      body: { job_id: 'eu-0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', status: 'paid', order_code: 'ABC123' },
    });
    expect(code(await verifyAndUnlock(request, deps(core)))).toBe('unlock_failed');
  });

  it('key rotation: core knows only the new key → 401 → cache invalidated → signed with the new key → paid', async () => {
    const core = fakeCore([{ keyId: KEY_B.record.key_id, publicKeyPem: KEY_B.publicKeyPem }]);
    let current: unknown = KEY_A.record;
    const source = withCache({
      getConfig: (id) => createMemoryConfigSource({ [PARTNER]: { config: CONFIG } }).getConfig(id),
      getUnlockKey: async () => loadUnlockKey(current, 'rotating'),
    });
    await source.getUnlockKey(PARTNER); // key A cached
    current = KEY_B.record;
    expect(code(await verifyAndUnlock(request, deps(core, source)))).toBe('paid');
    expect(core.seen.map((s) => [s.keyId, s.signatureOk])).toEqual([
      [KEY_A.record.key_id, false],
      [KEY_B.record.key_id, true],
    ]);
  });

  it('one client per loaded key object', () => {
    const core = fakeCore([]);
    const clientFor = createUnlockClientFor({ baseUrl: BASE_URL, fetch: core.fetch });
    const a = loadUnlockKey(KEY_A.record, 'a');
    expect(clientFor(PARTNER, a)).toBe(clientFor(PARTNER, a));
    expect(clientFor(PARTNER, loadUnlockKey(KEY_A.record, 'a again'))).not.toBe(clientFor(PARTNER, a));
  });

  it('the private key handed to the client is the record key', () => {
    const key = loadUnlockKey(KEY_A.record, 'a');
    const pem = key.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
    expect(createPublicKey(pem).export({ format: 'pem', type: 'spki' }).toString()).toBe(KEY_A.publicKeyPem);
  });

  it('a client that cannot be built (bad base URL) → unlock_failed, nothing sent', async () => {
    const core = fakeCore([{ keyId: KEY_A.record.key_id, publicKeyPem: KEY_A.publicKeyPem }]);
    const answer = await verifyAndUnlock(request, {
      ...deps(core),
      unlockClientFor: createUnlockClientFor({ baseUrl: 'ftp://core.example', fetch: core.fetch }),
    });
    expect(code(answer)).toBe('unlock_failed');
    expect(core.seen).toHaveLength(0);
  });
});
