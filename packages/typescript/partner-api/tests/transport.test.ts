/**
 * Transport and construction: retry table, per-attempt signing, timeouts,
 * aborts, backoff bounds, base path handling and option checks. All seams are injected (tests/helpers/fake-fetch.ts).
 */
import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PartnerHeaders, createMemoryNonceStore, verifyRequest } from '@snap4id-sdk/embed-protocol/node';
import {
  DEFAULT_RETRY,
  DEFAULT_TIMEOUT_MS,
  createClientTransport,
  createPartnerClient,
  resolveClientOptions,
  type PartnerClientOptions,
} from '../src/client';
import {
  AbortedError,
  InvalidArgumentError,
  InvalidResponseError,
  NetworkError,
  ServerError,
  TimeoutError,
  UnexpectedResponseError,
  contractErrorClasses,
  type PartnerApiError,
} from '../src/errors';
import { contractErrorCodes, type OperationId } from '../src/schemas';
import { backoffDelay, encodeJson, type TransportRequest } from '../src/transport';
import {
  fakeFetch,
  fixedRandom,
  hangingSleep,
  recordingSleep,
  sequentialUUIDs,
  steppingClock,
  type RecordedRequest,
  type ScriptedAnswer,
} from './helpers/fake-fetch';

const { privateKey: PRIVATE_KEY, publicKey: PUBLIC_KEY } = generateKeyPairSync('ed25519', {
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const ORIGIN = 'https://snap4id.test';
const JOB_ID = 'eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42';
const UNLOCK_BODY = {
  payment_ref: '3b241101-e2bb-4255-8caf-4136c566a962',
  platform: 'ios',
  product_id: 'com.example.photo.passport',
  transaction_id: '2000000812345678',
  environment: 'production',
};
const UNLOCK_OK = { job_id: JOB_ID, status: 'paid', paid: true, order_code: '7K3M9Q' };
const JOB_OK = { job_id: JOB_ID, status: 'processed', paid: false, order_code: '7K3M9Q' };

function unlockRequest(extra: Partial<TransportRequest> = {}): TransportRequest {
  return {
    operation: 'unlockJob',
    method: 'POST',
    path: `/api/v1/partner/jobs/${JOB_ID}/unlock`,
    body: encodeJson(UNLOCK_BODY),
    ...extra,
  };
}

function getJobRequest(extra: Partial<TransportRequest> = {}): TransportRequest {
  return { operation: 'getJob', method: 'GET', path: `/api/v1/partner/jobs/${JOB_ID}`, ...extra };
}

function setup(script: Parameters<typeof fakeFetch>[0], options: Partial<PartnerClientOptions> = {}) {
  const fake = fakeFetch(script);
  const sleeper = recordingSleep();
  const transport = createClientTransport({
    baseUrl: ORIGIN,
    partnerId: 'demo-partner',
    keyId: 'kp-1',
    privateKey: PRIVATE_KEY,
    fetch: fake.fetch,
    clock: steppingClock(),
    randomUUID: sequentialUUIDs(),
    random: fixedRandom(0.5),
    sleep: sleeper.sleep,
    ...options,
  });
  return { transport, requests: fake.requests, delays: sleeper.delays };
}

async function failure(promise: Promise<unknown>): Promise<PartnerApiError> {
  try {
    await promise;
  } catch (error) {
    return error as PartnerApiError;
  }
  throw new Error('expected the call to fail');
}

/** Verify a recorded request with the receiver side, as Snap4ID would. */
async function verifies(sent: RecordedRequest): Promise<boolean> {
  const result = await verifyRequest({
    headers: sent.headers,
    method: sent.method,
    path: sent.url.slice(ORIGIN.length),
    body: sent.body ?? '',
    now: Number(sent.headers[PartnerHeaders.timestamp]),
    keys: (partnerId) =>
      Promise.resolve({
        partner: 'active',
        key: { partnerId, publicKeyPem: PUBLIC_KEY, status: 'active', label: 'partner' },
      }),
    nonces: createMemoryNonceStore(),
  });
  return result.ok;
}

const s = (status: number, body?: object | string): ScriptedAnswer => ({ status, body });

describe('retry on 5xx', () => {
  it('500, 500, 200 → 3 attempts, fresh request id and timestamp each, identical body bytes', async () => {
    const { transport, requests, delays } = setup([s(500), s(500), s(200, UNLOCK_OK)]);
    const response = await transport.send(unlockRequest());
    expect(response).toEqual({
      status: 200,
      body: UNLOCK_OK,
      attempts: 3,
      requestId: requests[2]!.headers[PartnerHeaders.requestId],
    });
    expect(requests).toHaveLength(3);
    expect(new Set(requests.map((r) => r.headers[PartnerHeaders.requestId])).size).toBe(3);
    expect(new Set(requests.map((r) => r.headers[PartnerHeaders.timestamp])).size).toBe(3);
    expect(new Set(requests.map((r) => r.headers[PartnerHeaders.signature])).size).toBe(3);
    const expected = Buffer.from(JSON.stringify(UNLOCK_BODY));
    for (const sent of requests) {
      expect(Buffer.from(sent.body!).equals(expected)).toBe(true);
      expect(await verifies(sent)).toBe(true);
    }
    expect(delays).toHaveLength(2);
  });

  it('5xx until exhausted → ServerError, retryable, status of the last answer', async () => {
    const { transport, requests } = setup([s(502), s(503), s(500), s(504)]);
    const error = await failure(transport.send(getJobRequest()));
    expect(error).toBeInstanceOf(ServerError);
    expect(error).toMatchObject({ code: 'server_error', retryable: true, status: 504, attempts: 4 });
    expect(error.requestId).toBe(requests[3]!.headers[PartnerHeaders.requestId]);
    expect(requests).toHaveLength(DEFAULT_RETRY.maxAttempts);
  });

  it('maxAttempts 1 → no retry', async () => {
    const { transport, requests } = setup([s(500)], { retry: { maxAttempts: 1 } });
    expect(await failure(transport.send(getJobRequest()))).toBeInstanceOf(ServerError);
    expect(requests).toHaveLength(1);
  });
});

describe('4xx: never retried', () => {
  const cases: [OperationId, number, string][] = [];
  for (const operation of ['unlockJob', 'getJob'] as const) {
    for (const [status, codes] of Object.entries(contractErrorCodes[operation])) {
      for (const code of codes ?? []) cases.push([operation, Number(status), code]);
    }
  }

  it.each(cases)('%s %i %s → one attempt and its class', async (operation, status, code) => {
    const { transport, requests } = setup([s(status, { error: { code } })]);
    const request = operation === 'unlockJob' ? unlockRequest() : getJobRequest();
    const error = await failure(transport.send(request));
    expect(error).toBeInstanceOf(contractErrorClasses[code as keyof typeof contractErrorClasses]);
    expect(error).toMatchObject({ code, status, operation, attempts: 1, retryable: false });
    expect(error.requestId).toBe(requests[0]!.headers[PartnerHeaders.requestId]);
    expect(requests).toHaveLength(1);
  });

  it('an undocumented 4xx code → UnexpectedResponseError with rawCode, one attempt', async () => {
    const { transport, requests } = setup([s(429, { error: { code: 'rate_limited' } })]);
    const error = await failure(transport.send(unlockRequest()));
    expect(error).toBeInstanceOf(UnexpectedResponseError);
    expect(error).toMatchObject({ status: 429, rawCode: 'rate_limited', attempts: 1 });
    expect(requests).toHaveLength(1);
  });

  it('a non-JSON 4xx → UnexpectedResponseError, one attempt', async () => {
    const { transport, requests } = setup([s(400, '<html>bad</html>')]);
    expect(await failure(transport.send(unlockRequest()))).toBeInstanceOf(UnexpectedResponseError);
    expect(requests).toHaveLength(1);
  });
});

describe('redirects and other statuses', () => {
  it('3xx is not followed → UnexpectedResponseError, one attempt, sent with redirect: manual', async () => {
    const { transport, requests } = setup([s(302, '')]);
    const error = await failure(transport.send(getJobRequest()));
    expect(error).toBeInstanceOf(UnexpectedResponseError);
    expect(error).toMatchObject({ status: 302, attempts: 1 });
    expect(requests).toHaveLength(1);
    expect(requests[0]!.redirect).toBe('manual');
  });

  it('an opaque redirect (status 0) → UnexpectedResponseError', async () => {
    const { transport } = setup([{ status: 0, type: 'opaqueredirect' }]);
    expect(await failure(transport.send(getJobRequest()))).toBeInstanceOf(UnexpectedResponseError);
  });

  it('1xx → UnexpectedResponseError', async () => {
    const { transport } = setup([s(103, '')]);
    expect(await failure(transport.send(getJobRequest()))).toMatchObject({ code: 'unexpected_response', status: 103 });
  });

  it('2xx with a non-JSON or schema-invalid body → InvalidResponseError, not retried', async () => {
    const notJson = setup([s(200, 'ok')]);
    expect(await failure(notJson.transport.send(getJobRequest()))).toBeInstanceOf(InvalidResponseError);
    expect(notJson.requests).toHaveLength(1);

    const invalid = setup([s(200, { ...JOB_OK, paid: 'yes' })]);
    const error = await failure(invalid.transport.send(getJobRequest()));
    expect(error).toBeInstanceOf(InvalidResponseError);
    expect((error as InvalidResponseError).validationErrors?.length).toBeGreaterThan(0);
    expect(invalid.requests).toHaveLength(1);
  });

  it('a 2xx status the contract does not list → InvalidResponseError', async () => {
    const { transport } = setup([s(204, '{}')]);
    expect(await failure(transport.send(getJobRequest()))).toBeInstanceOf(InvalidResponseError);
  });
});

describe('timeouts and network failures', () => {
  it('timeout then success → 2 attempts, the first attempt aborted', async () => {
    const { transport, requests } = setup([{ status: 200, body: JOB_OK, delayMs: 5_000 }, s(200, JOB_OK)], {
      timeoutMs: 20,
    });
    const response = await transport.send(getJobRequest());
    expect(response.attempts).toBe(2);
    expect(requests[0]!.signal?.aborted).toBe(true);
    expect(requests[0]!.headers[PartnerHeaders.requestId]).not.toBe(requests[1]!.headers[PartnerHeaders.requestId]);
  });

  it('timeouts until exhausted → TimeoutError, retryable', async () => {
    const { transport, requests } = setup(() => ({ status: 200, body: JOB_OK, delayMs: 5_000 }), {
      timeoutMs: 10,
      retry: { maxAttempts: 3 },
    });
    const error = await failure(transport.send(getJobRequest()));
    expect(error).toBeInstanceOf(TimeoutError);
    expect(error).toMatchObject({ code: 'timeout', retryable: true, attempts: 3, status: undefined });
    expect(requests).toHaveLength(3);
  });

  it('fetch rejects until exhausted → NetworkError, retryable, cause kept', async () => {
    const cause = new TypeError('fetch failed: ECONNREFUSED');
    const { transport, requests } = setup(() => ({ reject: cause }));
    const error = await failure(transport.send(unlockRequest()));
    expect(error).toBeInstanceOf(NetworkError);
    expect(error).toMatchObject({ code: 'network', retryable: true, attempts: 4 });
    expect(error.cause).toBe(cause);
    expect(requests).toHaveLength(4);
  });

  it('network failure then success → the success', async () => {
    const { transport } = setup([{ reject: new TypeError('reset') }, s(200, UNLOCK_OK)]);
    expect((await transport.send(unlockRequest())).attempts).toBe(2);
  });

  it('the last attempt decides the class', async () => {
    const timeoutThen500 = setup([{ status: 200, body: JOB_OK, delayMs: 5_000 }, s(500)], {
      timeoutMs: 10,
      retry: { maxAttempts: 2 },
    });
    expect(await failure(timeoutThen500.transport.send(getJobRequest()))).toBeInstanceOf(ServerError);

    const serverThenNetwork = setup([s(500), { reject: new TypeError('reset') }], { retry: { maxAttempts: 2 } });
    expect(await failure(serverThenNetwork.transport.send(getJobRequest()))).toBeInstanceOf(NetworkError);
  });
});

describe('caller abort', () => {
  it('abort mid-backoff → AbortedError, no further attempt', async () => {
    const controller = new AbortController();
    const fake = fakeFetch(() => s(500));
    const sleeper = recordingSleep(() => controller.abort(new Error('caller gave up')));
    const transport = createClientTransport({
      baseUrl: ORIGIN,
      partnerId: 'demo-partner',
      keyId: 'kp-1',
      privateKey: PRIVATE_KEY,
      fetch: fake.fetch,
      sleep: sleeper.sleep,
    });
    const error = await failure(transport.send(getJobRequest({ signal: controller.signal })));
    expect(error).toBeInstanceOf(AbortedError);
    expect(error).toMatchObject({ code: 'aborted', retryable: false, attempts: 1 });
    expect(error.requestId).toBe(fake.requests[0]!.headers[PartnerHeaders.requestId]);
    expect(fake.requests).toHaveLength(1);
  });

  it('abort mid-backoff with a sleep that ignores the signal → AbortedError, no further attempt', async () => {
    const controller = new AbortController();
    const { transport, requests } = setup(() => s(500), { sleep: hangingSleep() });
    setTimeout(() => controller.abort(), 10);
    expect(await failure(transport.send(getJobRequest({ signal: controller.signal })))).toBeInstanceOf(AbortedError);
    expect(requests).toHaveLength(1);
  });

  it('abort during an attempt → AbortedError (not a timeout, not retried)', async () => {
    const controller = new AbortController();
    const { transport, requests } = setup(() => ({ status: 200, body: JOB_OK, delayMs: 5_000 }));
    setTimeout(() => controller.abort(), 10);
    const error = await failure(transport.send(getJobRequest({ signal: controller.signal })));
    expect(error).toBeInstanceOf(AbortedError);
    expect(error.attempts).toBe(1);
    expect(requests).toHaveLength(1);
  });

  it('an already-aborted signal → AbortedError with zero attempts and nothing sent', async () => {
    const { transport, requests } = setup([s(200, JOB_OK)]);
    const error = await failure(transport.send(getJobRequest({ signal: AbortSignal.abort() })));
    expect(error).toBeInstanceOf(AbortedError);
    expect(error).toMatchObject({ attempts: 0, requestId: undefined });
    expect(requests).toHaveLength(0);
  });
});

describe('backoff', () => {
  it('delays stay within the equal-jitter bounds of each retry', async () => {
    const retry = { maxAttempts: 6, baseDelayMs: 250, maxDelayMs: 1_000 };
    const ceilings = [250, 500, 1_000, 1_000, 1_000];
    const low = setup(() => s(500), { retry, random: fixedRandom(0) });
    await failure(low.transport.send(getJobRequest()));
    expect(low.delays).toEqual(ceilings.map((c) => c / 2));

    const high = setup(() => s(500), { retry, random: fixedRandom(0.999_999) });
    await failure(high.transport.send(getJobRequest()));
    high.delays.forEach((delay, i) => {
      expect(delay).toBeGreaterThanOrEqual(ceilings[i]! / 2);
      expect(delay).toBeLessThanOrEqual(ceilings[i]!);
    });
  });

  it('backoffDelay is min(max, base × 2^(n−1)) × (0.5 + 0.5 × random)', () => {
    const policy = { maxAttempts: 4, baseDelayMs: 250, maxDelayMs: 4_000 };
    expect(backoffDelay(1, policy, () => 0)).toBe(125);
    expect(backoffDelay(1, policy, () => 1)).toBe(250);
    expect(backoffDelay(3, policy, () => 0.5)).toBe(750);
    expect(backoffDelay(10, policy, () => 1)).toBe(4_000);
  });
});

describe('request shape', () => {
  it('POST: accept + content-type, the five signed headers, compact JSON body', async () => {
    const { transport, requests } = setup([s(200, UNLOCK_OK)]);
    await transport.send(unlockRequest());
    const sent = requests[0]!;
    expect(sent.method).toBe('POST');
    expect(sent.url).toBe(`${ORIGIN}/api/v1/partner/jobs/${JOB_ID}/unlock`);
    expect(sent.headers).toMatchObject({
      accept: 'application/json',
      'content-type': 'application/json',
      [PartnerHeaders.partnerId]: 'demo-partner',
      [PartnerHeaders.keyId]: 'kp-1',
      [PartnerHeaders.timestamp]: '1764000000000',
      [PartnerHeaders.requestId]: '00000000-0000-4000-8000-000000000001',
    });
    expect(new TextDecoder().decode(sent.body)).toBe(JSON.stringify(UNLOCK_BODY));
  });

  it('GET: no body, no content-type, signed over the empty body', async () => {
    const { transport, requests } = setup([s(200, JOB_OK)]);
    await transport.send(getJobRequest());
    const sent = requests[0]!;
    expect(sent.body).toBeUndefined();
    expect(sent.headers['content-type']).toBeUndefined();
    expect(await verifies(sent)).toBe(true);
  });

  it('unsigned requests carry none of the signing headers', async () => {
    const keys = { keys: [{ key_id: 'snap4id-2026-11', alg: 'ed25519', public_key_pem: 'x' }] };
    const { transport, requests } = setup([s(200, keys)]);
    const response = await transport.send({
      operation: 'getWebhookKeys',
      method: 'GET',
      path: '/api/v1/partner/webhook-keys',
      signed: false,
    });
    expect(response.requestId).toBeUndefined();
    for (const name of Object.values(PartnerHeaders)) expect(requests[0]!.headers[name]).toBeUndefined();
  });

  it.each([
    ['https://h.test/snap4id/', '/snap4id'],
    ['https://h.test/snap4id', '/snap4id'],
    ['https://h.test/a/b//', '/a/b'],
    ['https://h.test/', ''],
    ['https://h.test', ''],
    ['http://127.0.0.1:8090', ''],
  ])('base URL %s: path prefix kept, trailing / dropped, the sent path is the signed path', async (baseUrl, prefix) => {
    const fake = fakeFetch([s(200, JOB_OK)]);
    const transport = createClientTransport({
      baseUrl,
      partnerId: 'demo-partner',
      keyId: 'kp-1',
      privateKey: PRIVATE_KEY,
      fetch: fake.fetch,
    });
    await transport.send(getJobRequest());
    const sent = fake.requests[0]!;
    const origin = new URL(baseUrl).origin;
    const path = `${prefix}/api/v1/partner/jobs/${JOB_ID}`;
    expect(sent.url).toBe(`${origin}${path}`);
    const result = await verifyRequest({
      headers: sent.headers,
      method: 'GET',
      path,
      body: '',
      now: Number(sent.headers[PartnerHeaders.timestamp]),
      keys: (partnerId) =>
        Promise.resolve({
          partner: 'active',
          key: { partnerId, publicKeyPem: PUBLIC_KEY, status: 'active', label: 'partner' },
        }),
      nonces: createMemoryNonceStore(),
    });
    expect(result.ok).toBe(true);
  });
});

describe('construction', () => {
  const valid: PartnerClientOptions = {
    baseUrl: ORIGIN,
    partnerId: 'demo-partner',
    keyId: 'kp-1',
    privateKey: PRIVATE_KEY,
    fetch: fakeFetch([]).fetch,
  };
  const rsa = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const ec = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  it('accepts valid options and applies the defaults', () => {
    expect(() => createPartnerClient(valid)).not.toThrow();
    const resolved = resolveClientOptions(valid);
    expect(resolved.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
    expect(resolved.retry).toEqual(DEFAULT_RETRY);
    expect(resolved.retry).toEqual({ maxAttempts: 4, baseDelayMs: 250, maxDelayMs: 4_000 });
    expect(resolved.webhook).toEqual({
      cacheTtlMs: 3_600_000,
      minRefreshMs: 60_000,
      fetchTimeoutMs: 5_000,
      maxSkewMs: 300_000,
    });
    expect(resolved.timeoutMs).toBe(10_000);
  });

  const bad: [string, Partial<PartnerClientOptions> | Record<string, unknown>][] = [
    ['relative baseUrl', { baseUrl: '/api' }],
    ['non-URL baseUrl', { baseUrl: 'not a url' }],
    ['ftp baseUrl', { baseUrl: 'ftp://snap4id.test' }],
    ['baseUrl with a query', { baseUrl: 'https://snap4id.test/?x=1' }],
    ['baseUrl with a fragment', { baseUrl: 'https://snap4id.test/#x' }],
    ['baseUrl with credentials', { baseUrl: 'https://u:p@snap4id.test' }],
    ['empty partnerId', { partnerId: '' }],
    ['partnerId with a line break', { partnerId: 'demo\npartner' }],
    ['empty keyId', { keyId: '' }],
    ['non-string keyId', { keyId: 7 }],
    ['garbage privateKey', { privateKey: 'not a key' }],
    ['public key as privateKey', { privateKey: PUBLIC_KEY }],
    ['RSA PKCS#8 key', { privateKey: rsa.privateKey }],
    ['EC P-256 PKCS#8 key', { privateKey: ec.privateKey }],
    ['retry.maxAttempts 0', { retry: { maxAttempts: 0 } }],
    ['retry.maxAttempts 1.5', { retry: { maxAttempts: 1.5 } }],
    ['negative retry.baseDelayMs', { retry: { baseDelayMs: -1 } }],
    ['negative retry.maxDelayMs', { retry: { maxDelayMs: -1 } }],
    ['negative timeoutMs', { timeoutMs: -1 }],
    ['zero timeoutMs', { timeoutMs: 0 }],
    ['NaN timeoutMs', { timeoutMs: Number.NaN }],
    ['negative webhook.maxSkewMs', { webhook: { maxSkewMs: -5 } }],
    ['fetch not a function', { fetch: 'fetch' }],
  ];

  it.each(bad)('%s → InvalidArgumentError, attempts 0', (_name, override) => {
    let thrown: unknown;
    try {
      createPartnerClient({ ...valid, ...override } as PartnerClientOptions);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(InvalidArgumentError);
    expect(thrown).toMatchObject({ code: 'invalid_argument', attempts: 0, retryable: false });
  });
});
