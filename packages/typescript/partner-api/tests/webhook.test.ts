/**
 * `job.paid` verification. Every `verify` vector of the services' webhook
 * vectors (`contracts/partner-webhook-vectors.json`) is accepted / rejected with its reason;
 * then the body check this package adds, and the key cache.
 */
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { signWebhook } from '@snap4id-sdk/embed-protocol/node';
import { resolveClientOptions, type PartnerClientOptions } from '../src/client';
import { InvalidArgumentError } from '../src/errors';
import { jobPaidEventId, serializeJobPaidEvent, type JobPaidEventFields } from '../src/event-id';
import {
  WEBHOOK_KEYS_PATH,
  createClientWebhookVerifier,
  createWebhookVerifier,
  verifyWebhook,
  type WebhookVerifier,
} from '../src/webhook';
import type { WebhookPublicKey } from '../src/types';
import { fakeFetch, type ScriptedAnswer } from './helpers/fake-fetch';

interface VerifyCase {
  name: string;
  headers: Record<string, string>;
  body: string;
  expect: string;
  now_ms?: number;
}
interface WebhookVectors {
  keys: { key_id: string; private_key_pem: string; public_key_pem: string }[];
  webhook_keys_response: { keys: WebhookPublicKey[] };
  bodies: { input: { job_id: string } }[];
  verify: { now_ms: number; max_skew_ms: number; keys: WebhookPublicKey[]; cases: VerifyCase[] };
}

const vectors = JSON.parse(
  readFileSync(new URL('../../../../contracts/partner-webhook-vectors.json', import.meta.url), 'utf8'),
) as WebhookVectors;

const NOW = vectors.verify.now_ms;
const [KEY_A, KEY_B] = vectors.keys as [WebhookVectors['keys'][number], WebhookVectors['keys'][number]];
const publicKey = (key: { key_id: string; public_key_pem: string }): WebhookPublicKey => ({
  key_id: key.key_id,
  alg: 'ed25519',
  public_key_pem: key.public_key_pem,
});
/** The events the tests below sign themselves: one paid to the partner, one paid to Snap4ID. */
const EVENT: JobPaidEventFields = {
  job_id: vectors.bodies[0]!.input.job_id,
  order_code: '7SNSNA',
  paid_at: '2026-11-24T10:15:30.123Z',
  payment: 'partner',
  payment_ref: '3b241101-e2bb-4255-8caf-4136c566a962',
};
const SNAP4ID_EVENT: JobPaidEventFields = {
  job_id: vectors.bodies[1]!.input.job_id,
  order_code: 'F02PRG',
  paid_at: '2027-01-01T00:00:00.000Z',
  payment: 'snap4id',
  payment_ref: null,
};
const BODY = serializeJobPaidEvent(EVENT);

const genuine = vectors.verify.cases.filter((c) => c.expect === 'ok');
const refused = vectors.verify.cases.filter((c) => c.expect !== 'ok');

/** A delivery of `body` signed now with `key` (as the services sign each attempt). */
function delivery(body: string, key = KEY_A, now = NOW) {
  return {
    headers: signWebhook({ privateKeyPem: key.private_key_pem, keyId: key.key_id, body, now }),
    rawBody: body,
  };
}

const otherPem = (type: 'ec' | 'rsa'): string =>
  (type === 'ec'
    ? generateKeyPairSync('ec', { namedCurve: 'P-256' })
    : generateKeyPairSync('rsa', { modulusLength: 2048 })
  ).publicKey
    .export({ type: 'spki', format: 'pem' })
    .toString();

describe('verify vectors', () => {
  it('has vectors to replay', () => {
    expect(genuine.length).toBeGreaterThan(0);
    expect(refused.length).toBeGreaterThan(0);
  });

  const replay = async (c: VerifyCase): Promise<void> => {
    const verifier = createWebhookVerifier({
      keys: vectors.verify.keys,
      clock: () => c.now_ms ?? NOW,
      maxSkewMs: vectors.verify.max_skew_ms,
    });
    const result = await verifier.verify({ headers: c.headers, rawBody: c.body });
    if (c.expect === 'ok') {
      expect(result).toEqual({
        ok: true,
        keyId: c.headers['x-snap4id-key-id'] ?? c.headers['X-Snap4ID-Key-Id'],
        event: JSON.parse(c.body),
      });
    } else {
      expect(result).toEqual({ ok: false, reason: c.expect });
    }
  };
  it.each(genuine)('$name → $expect', replay);
  it.each(refused)('$name → $expect', replay);

  it('accepts the vectors as bytes too (Uint8Array raw body)', async () => {
    const valid = vectors.verify.cases.find((c) => c.name === 'valid')!;
    const verifier = createWebhookVerifier({ keys: vectors.verify.keys, clock: () => NOW });
    const result = await verifier.verify({ headers: valid.headers, rawBody: new TextEncoder().encode(valid.body) });
    expect(result.ok).toBe(true);
  });

  it('takes the WebhookKeys response shape as static keys', async () => {
    const verifier = createWebhookVerifier({ keys: vectors.webhook_keys_response, clock: () => NOW });
    expect((await verifier.verify(delivery(BODY, KEY_B))).ok).toBe(true);
  });
});

describe('signature, timestamp and headers', () => {
  const verifier = createWebhookVerifier({ keys: [publicKey(KEY_A)], clock: () => NOW });

  it('accepts a genuine delivery and returns the typed event', async () => {
    const result = await verifier.verify(delivery(BODY));
    expect(result).toEqual({ ok: true, keyId: KEY_A.key_id, event: JSON.parse(BODY) });
  });

  it('rejects a tampered body → bad_signature', async () => {
    const d = delivery(BODY);
    expect(await verifier.verify({ ...d, rawBody: BODY.replace('7SNSNA', '7SNSNB') })).toEqual({
      ok: false,
      reason: 'bad_signature',
    });
  });

  it('rejects stale and future timestamps → timestamp_skew', async () => {
    expect(await verifier.verify(delivery(BODY, KEY_A, NOW - 300_001))).toEqual({
      ok: false,
      reason: 'timestamp_skew',
    });
    expect(await verifier.verify(delivery(BODY, KEY_A, NOW + 300_001))).toEqual({
      ok: false,
      reason: 'timestamp_skew',
    });
    expect((await verifier.verify(delivery(BODY, KEY_A, NOW - 300_000))).ok).toBe(true);
  });

  it('honours maxSkewMs', async () => {
    const strict = createWebhookVerifier({ keys: [publicKey(KEY_A)], clock: () => NOW, maxSkewMs: 1_000 });
    expect(await strict.verify(delivery(BODY, KEY_A, NOW - 1_001))).toEqual({ ok: false, reason: 'timestamp_skew' });
  });

  it('rejects missing and malformed headers', async () => {
    const { headers } = delivery(BODY);
    for (const name of Object.keys(headers)) {
      const without = { ...headers } as Record<string, string>;
      delete without[name];
      expect(await verifier.verify({ headers: without, rawBody: BODY })).toEqual({
        ok: false,
        reason: 'missing_headers',
      });
    }
    expect(await verifier.verify({ headers: {}, rawBody: BODY })).toEqual({ ok: false, reason: 'missing_headers' });
    expect(await verifier.verify({ headers: { ...headers, 'x-timestamp': '12a' }, rawBody: BODY })).toEqual({
      ok: false,
      reason: 'malformed_headers',
    });
    expect(await verifier.verify({ headers: { ...headers, 'x-snap4id-key-id': 'A' }, rawBody: BODY })).toEqual({
      ok: false,
      reason: 'malformed_headers',
    });
  });

  it('reads an array header value by its first entry (Node IncomingHttpHeaders)', async () => {
    const { headers } = delivery(BODY);
    const arrayed = { ...headers, 'x-signature': [headers['x-signature'], 'junk'] };
    expect((await verifier.verify({ headers: arrayed, rawBody: BODY })).ok).toBe(true);
  });
});

describe('body (step 5)', () => {
  const verifier = createWebhookVerifier({ keys: [publicKey(KEY_A)], clock: () => NOW });
  const event = JSON.parse(BODY) as Record<string, unknown>;
  const signedInvalid = async (body: string) => verifier.verify(delivery(body));

  it('rejects a validly signed body with an extra field → invalid_body', async () => {
    expect(await signedInvalid(JSON.stringify({ ...event, extra: 1 }))).toEqual({ ok: false, reason: 'invalid_body' });
  });

  it('rejects a validly signed body with a wrong type → invalid_body', async () => {
    expect(await signedInvalid(JSON.stringify({ ...event, type: 'job.refunded' }))).toEqual({
      ok: false,
      reason: 'invalid_body',
    });
  });

  it('rejects a validly signed body whose event_id is not derived from job_id → invalid_body', async () => {
    const otherJob = vectors.bodies[1]!.input.job_id;
    const body = JSON.stringify({ ...event, event_id: jobPaidEventId(otherJob) });
    expect(await signedInvalid(body)).toEqual({ ok: false, reason: 'invalid_body' });
  });

  it('rejects a validly signed body that is not JSON, or not UTF-8 → invalid_body', async () => {
    expect(await signedInvalid('not json')).toEqual({ ok: false, reason: 'invalid_body' });
    const bytes = new Uint8Array([0x7b, 0xff, 0x7d]);
    const headers = signWebhook({ privateKeyPem: KEY_A.private_key_pem, keyId: KEY_A.key_id, body: bytes, now: NOW });
    expect(await verifier.verify({ headers, rawBody: bytes })).toEqual({ ok: false, reason: 'invalid_body' });
  });

  it('accepts a photo paid to Snap4ID, without a payment ref', async () => {
    const result = await verifier.verify(delivery(serializeJobPaidEvent(SNAP4ID_EVENT)));
    expect(result).toMatchObject({ ok: true, event: SNAP4ID_EVENT });
  });

  it('rejects a body whose payment and payment_ref disagree → invalid_body', async () => {
    for (const change of [{ payment: 'snap4id' }, { payment_ref: null }, { payment: 'cash' }, { payment: undefined }]) {
      expect(await signedInvalid(JSON.stringify({ ...event, ...change }))).toEqual({
        ok: false,
        reason: 'invalid_body',
      });
    }
  });
});

/** A controllable clock and a keys endpoint scripted per request. */
function cachedVerifier(
  script: readonly ScriptedAnswer[] | ((index: number) => ScriptedAnswer),
  options: { cacheTtlMs?: number; minRefreshMs?: number } = {},
) {
  let now = NOW;
  const fake = fakeFetch(script);
  const verifier = createWebhookVerifier({
    keysUrl: 'https://snap4id.example/api/v1/partner/webhook-keys',
    fetch: fake.fetch,
    clock: () => now,
    ...options,
  });
  return {
    verifier,
    requests: fake.requests,
    /** Advance the clock; deliveries are signed at the new time. */
    advance(ms: number) {
      now += ms;
    },
    deliver(key = KEY_A, body = BODY) {
      return verifier.verify(delivery(body, key, now));
    },
  };
}

const keysAnswer = (...keys: WebhookPublicKey[]): ScriptedAnswer => ({ status: 200, body: { keys } });

describe('key cache', () => {
  it('fetches once for many verifies, unsigned, with GET and accept JSON', async () => {
    const c = cachedVerifier([keysAnswer(publicKey(KEY_A))]);
    for (let i = 0; i < 5; i += 1) expect((await c.deliver()).ok).toBe(true);
    expect(c.requests).toHaveLength(1);
    const [request] = c.requests;
    expect(request!.method).toBe('GET');
    expect(request!.url).toBe('https://snap4id.example/api/v1/partner/webhook-keys');
    expect(request!.redirect).toBe('manual');
    expect(request!.headers.accept).toBe('application/json');
    expect(Object.keys(request!.headers).filter((h) => h.startsWith('x-'))).toEqual([]);
  });

  it('refetches after the TTL', async () => {
    const c = cachedVerifier([keysAnswer(publicKey(KEY_A)), keysAnswer(publicKey(KEY_A))], {
      cacheTtlMs: 10_000,
      minRefreshMs: 1_000,
    });
    await c.deliver();
    c.advance(10_000);
    await c.deliver();
    expect(c.requests).toHaveLength(1);
    c.advance(1);
    expect((await c.deliver()).ok).toBe(true);
    expect(c.requests).toHaveLength(2);
  });

  it('refetches once on an unknown key and accepts a newly published key', async () => {
    const c = cachedVerifier([keysAnswer(publicKey(KEY_A)), keysAnswer(publicKey(KEY_A), publicKey(KEY_B))]);
    expect((await c.deliver(KEY_A)).ok).toBe(true);
    c.advance(60_000);
    expect(await c.deliver(KEY_B)).toMatchObject({ ok: true, keyId: KEY_B.key_id });
    expect(c.requests).toHaveLength(2);
  });

  it('makes no fetch for a second unknown key within minRefreshMs', async () => {
    const c = cachedVerifier([keysAnswer(publicKey(KEY_A)), keysAnswer(publicKey(KEY_A))]);
    await c.deliver(KEY_A);
    c.advance(60_000);
    expect(await c.deliver(KEY_B)).toEqual({ ok: false, reason: 'unknown_key' });
    expect(c.requests).toHaveLength(2);
    for (let i = 0; i < 10; i += 1) {
      c.advance(1_000);
      expect(await c.deliver(KEY_B)).toEqual({ ok: false, reason: 'unknown_key' });
    }
    expect(c.requests).toHaveLength(2);
  });

  it('applies minRefreshMs to the first unknown key right after the initial fetch', async () => {
    const c = cachedVerifier([keysAnswer(publicKey(KEY_A))]);
    expect(await c.deliver(KEY_B)).toEqual({ ok: false, reason: 'unknown_key' });
    expect(c.requests).toHaveLength(1);
  });

  it('never fetches for a delivery with missing or malformed headers', async () => {
    const c = cachedVerifier([]);
    expect(await c.verifier.verify({ headers: {}, rawBody: BODY })).toEqual({ ok: false, reason: 'missing_headers' });
    const { headers } = delivery(BODY);
    expect(await c.verifier.verify({ headers: { ...headers, 'x-snap4id-key-id': 'BAD ID' }, rawBody: BODY })).toEqual({
      ok: false,
      reason: 'malformed_headers',
    });
    expect(c.requests).toHaveLength(0);
  });

  it('shares one in-flight fetch between concurrent verifies', async () => {
    const c = cachedVerifier([{ ...keysAnswer(publicKey(KEY_A)), delayMs: 20 }]);
    const results = await Promise.all(Array.from({ length: 5 }, () => c.deliver()));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(c.requests).toHaveLength(1);
  });

  it('keeps the old keys when a refresh fails', async () => {
    const c = cachedVerifier([keysAnswer(publicKey(KEY_A)), { status: 503 }, { reject: new TypeError('down') }], {
      cacheTtlMs: 1_000,
    });
    await c.deliver();
    c.advance(60_000);
    expect((await c.deliver()).ok).toBe(true);
    c.advance(60_000);
    expect((await c.deliver()).ok).toBe(true);
    expect(c.requests).toHaveLength(3);
  });

  it('answers keys_unavailable with an empty cache and a failed fetch, then recovers', async () => {
    const c = cachedVerifier([{ status: 500 }, { status: 200, body: 'not json' }, keysAnswer(publicKey(KEY_A))]);
    expect(await c.deliver()).toEqual({ ok: false, reason: 'keys_unavailable' });
    c.advance(60_000);
    expect(await c.deliver()).toEqual({ ok: false, reason: 'keys_unavailable' });
    c.advance(60_000);
    expect((await c.deliver()).ok).toBe(true);
    expect(c.requests).toHaveLength(3);
  });

  it('does not retry the keys fetch inside a delivery, and rate-limits it while unavailable', async () => {
    const c = cachedVerifier(() => ({ status: 500 }));
    expect(await c.deliver()).toEqual({ ok: false, reason: 'keys_unavailable' });
    expect(c.requests).toHaveLength(1);
    c.advance(1_000);
    expect(await c.deliver()).toEqual({ ok: false, reason: 'keys_unavailable' });
    expect(c.requests).toHaveLength(1);
  });

  it('times the keys fetch out after fetchTimeoutMs → keys_unavailable', async () => {
    const fake = fakeFetch([{ ...keysAnswer(publicKey(KEY_A)), delayMs: 200 }]);
    const verifier = createWebhookVerifier({
      keysUrl: 'https://snap4id.example/api/v1/partner/webhook-keys',
      fetch: fake.fetch,
      clock: () => NOW,
      fetchTimeoutMs: 10,
    });
    expect(await verifier.verify(delivery(BODY))).toEqual({ ok: false, reason: 'keys_unavailable' });
  });

  it('ignores a key with a non-Ed25519 PEM or a non-ed25519 alg', async () => {
    const c = cachedVerifier([
      keysAnswer(publicKey(KEY_A), { key_id: KEY_B.key_id, alg: 'ed25519', public_key_pem: otherPem('ec') }),
    ]);
    expect((await c.deliver(KEY_A)).ok).toBe(true);
    expect(await c.deliver(KEY_B)).toEqual({ ok: false, reason: 'unknown_key' });
  });

  it('treats a keys answer that breaks the contract (bad key id) as a failed fetch', async () => {
    const c = cachedVerifier([
      keysAnswer(publicKey(KEY_A)),
      keysAnswer(publicKey(KEY_A), { ...publicKey(KEY_B), key_id: 'Bad Id' }),
    ]);
    await c.deliver(KEY_A);
    c.advance(60_000);
    expect(await c.deliver(KEY_B)).toEqual({ ok: false, reason: 'unknown_key' });
    expect((await c.deliver(KEY_A)).ok).toBe(true);
  });

  it('treats a list with no usable key as a failed fetch', async () => {
    const c = cachedVerifier([keysAnswer({ key_id: KEY_A.key_id, alg: 'ed25519', public_key_pem: otherPem('rsa') })]);
    expect(await c.deliver()).toEqual({ ok: false, reason: 'keys_unavailable' });
  });

  it('does not follow a redirect from the keys endpoint', async () => {
    const c = cachedVerifier([{ status: 302, body: '' }]);
    expect(await c.deliver()).toEqual({ ok: false, reason: 'keys_unavailable' });
    expect(c.requests).toHaveLength(1);
  });
});

describe('static keys', () => {
  it('drops entries with a bad key id or a non-Ed25519 PEM', async () => {
    const verifier = createWebhookVerifier({
      keys: [
        publicKey(KEY_A),
        { key_id: 'Bad Id', alg: 'ed25519', public_key_pem: KEY_B.public_key_pem },
        { key_id: KEY_B.key_id, alg: 'ed25519', public_key_pem: otherPem('ec') },
      ],
      clock: () => NOW,
    });
    expect((await verifier.verify(delivery(BODY, KEY_A))).ok).toBe(true);
    expect(await verifier.verify(delivery(BODY, KEY_B))).toEqual({ ok: false, reason: 'unknown_key' });
  });

  it('refuses a key list with no usable key', () => {
    expect(() => createWebhookVerifier({ keys: [] })).toThrow(InvalidArgumentError);
    expect(() => createWebhookVerifier({ keys: [{ key_id: 'abc', alg: 'ed25519', public_key_pem: 'nope' }] })).toThrow(
      InvalidArgumentError,
    );
  });
});

describe('options', () => {
  it.each([
    ['relative keysUrl', { keysUrl: '/api/v1/partner/webhook-keys' }],
    ['ftp keysUrl', { keysUrl: 'ftp://snap4id.example/keys' }],
    ['keysUrl with credentials', { keysUrl: 'https://u:p@snap4id.example/keys' }],
    ['negative cacheTtlMs', { keysUrl: 'https://snap4id.example/k', cacheTtlMs: -1 }],
    ['zero fetchTimeoutMs', { keysUrl: 'https://snap4id.example/k', fetchTimeoutMs: 0 }],
    ['NaN maxSkewMs', { keysUrl: 'https://snap4id.example/k', maxSkewMs: Number.NaN }],
    ['non-function clock', { keysUrl: 'https://snap4id.example/k', clock: 1 }],
  ])('%s → InvalidArgumentError', (_name, options) => {
    expect(() => createWebhookVerifier(options as never)).toThrow(InvalidArgumentError);
  });
});

describe('one-shot verifyWebhook', () => {
  it('verifies against static keys', async () => {
    const result = await verifyWebhook({ ...delivery(BODY, KEY_A, Date.now()), keys: [publicKey(KEY_A)] });
    expect(result.ok).toBe(true);
  });

  it('keeps one cached verifier per keysUrl (global fetch)', async () => {
    const original = globalThis.fetch;
    const fake = fakeFetch(() => keysAnswer(publicKey(KEY_A)));
    globalThis.fetch = fake.fetch;
    try {
      const keysUrl = 'https://one-shot.example/api/v1/partner/webhook-keys';
      expect((await verifyWebhook({ ...delivery(BODY, KEY_A, Date.now()), keysUrl })).ok).toBe(true);
      expect((await verifyWebhook({ ...delivery(BODY, KEY_A, Date.now()), keysUrl })).ok).toBe(true);
      expect(fake.requests).toHaveLength(1);
      expect(fake.requests[0]!.url).toBe(keysUrl);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe('client-owned verifier (createClientWebhookVerifier)', () => {
  const partnerKey = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  function clientVerifier(baseUrl: string, script: ScriptedAnswer[], webhook?: PartnerClientOptions['webhook']) {
    const fake = fakeFetch(script);
    const verifier: WebhookVerifier = createClientWebhookVerifier(
      resolveClientOptions({
        baseUrl,
        partnerId: 'partner-1',
        keyId: 'key-1',
        privateKey: partnerKey,
        fetch: fake.fetch,
        clock: () => NOW,
        timeoutMs: 60_000,
        retry: { maxAttempts: 4 },
        ...(webhook === undefined ? {} : { webhook }),
      }),
    );
    return { verifier, requests: fake.requests };
  }

  it('fetches {baseUrl}/api/v1/partner/webhook-keys unsigned (base path kept)', async () => {
    const c = clientVerifier('https://snap4id.example/prefix/', [keysAnswer(publicKey(KEY_A))]);
    expect((await c.verifier.verify(delivery(BODY))).ok).toBe(true);
    expect(c.requests).toHaveLength(1);
    expect(c.requests[0]!.url).toBe(`https://snap4id.example/prefix${WEBHOOK_KEYS_PATH}`);
    expect(WEBHOOK_KEYS_PATH).toBe('/api/v1/partner/webhook-keys');
    const signatureHeaders = Object.keys(c.requests[0]!.headers).filter((h) => h.startsWith('x-'));
    expect(signatureHeaders).toEqual([]);
  });

  it("makes one attempt (not the client's retry policy) and answers keys_unavailable", async () => {
    const c = clientVerifier('https://snap4id.example', [{ status: 503 }, keysAnswer(publicKey(KEY_A))]);
    expect(await c.verifier.verify(delivery(BODY))).toEqual({ ok: false, reason: 'keys_unavailable' });
    expect(c.requests).toHaveLength(1);
  });

  it("uses the client's webhook settings (maxSkewMs)", async () => {
    const c = clientVerifier('https://snap4id.example', [keysAnswer(publicKey(KEY_A))], { maxSkewMs: 1_000 });
    expect(await c.verifier.verify(delivery(BODY, KEY_A, NOW - 2_000))).toEqual({
      ok: false,
      reason: 'timestamp_skew',
    });
  });
});
