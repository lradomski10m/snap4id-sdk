/** `unlock` and `getJob` on the signed transport: bodies, validation before sending, job id checks. */
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PartnerHeaders, createMemoryNonceStore, verifyRequest } from '@snap4id-sdk/embed-protocol/node';
import {
  AlreadyPaidError,
  InvalidArgumentError,
  InvalidResponseError,
  NotFoundError,
  ServerError,
  TransactionAlreadyUsedError,
  UnauthorizedError,
  createPartnerClient,
  type PartnerApiError,
  type PartnerClient,
  type UnlockInput,
} from '../src';
import {
  fakeFetch,
  fixedRandom,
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
const INPUT: UnlockInput = {
  payment_ref: '3b241101-e2bb-4255-8caf-4136c566a962',
  platform: 'ios',
  product_id: 'com.example.photo.passport',
  transaction_id: '2000000812345678',
  environment: 'production',
};
// Bodies come from the contract fixtures (tests/contract/fixtures), which the fixtures test validates.
const fixture = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`./contract/fixtures/${name}.json`, import.meta.url), 'utf8')) as T;
const UNLOCK_OK = fixture<{ job_id: string }>('unlockJob.200.paid');
const ARTIFACT = fixture<{ artifacts: object[] }>('getJob.200.paid').artifacts[0]!;

const s = (status: number, body?: object | string): ScriptedAnswer => ({ status, body });
const err = (status: number, code: string): ScriptedAnswer => ({ status, body: { error: { code, message: code } } });

function setup(script: Parameters<typeof fakeFetch>[0]): { client: PartnerClient; requests: RecordedRequest[] } {
  const fake = fakeFetch(script);
  const client = createPartnerClient({
    baseUrl: ORIGIN,
    partnerId: 'demo-partner',
    keyId: 'kp-1',
    privateKey: PRIVATE_KEY,
    fetch: fake.fetch,
    clock: steppingClock(),
    randomUUID: sequentialUUIDs(),
    random: fixedRandom(0.5),
    sleep: recordingSleep().sleep,
  });
  return { client, requests: fake.requests };
}

async function failure(promise: Promise<unknown>): Promise<PartnerApiError> {
  try {
    await promise;
  } catch (error) {
    return error as PartnerApiError;
  }
  throw new Error('expected the call to fail');
}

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

describe('unlock', () => {
  it('sends a signed POST with the compact JSON body and returns the success body', async () => {
    const { client, requests } = setup([s(200, UNLOCK_OK)]);
    expect(await client.unlock(JOB_ID, INPUT)).toEqual(UNLOCK_OK);
    const sent = requests[0]!;
    expect(sent.method).toBe('POST');
    expect(sent.url).toBe(`${ORIGIN}/api/v1/partner/jobs/${JOB_ID}/unlock`);
    expect(sent.headers['content-type']).toBe('application/json');
    expect(Buffer.from(sent.body!).toString()).toBe(JSON.stringify(INPUT));
    expect(await verifies(sent)).toBe(true);
  });

  it.each(['store', 'host'] as const)('sends price with price_source %s', async (price_source) => {
    const { client, requests } = setup([s(200, UNLOCK_OK)]);
    const input: UnlockInput = { ...INPUT, price: { amount_minor: 1999, currency: 'PLN' }, price_source };
    await client.unlock(JOB_ID, input);
    const body = JSON.parse(Buffer.from(requests[0]!.body!).toString()) as Record<string, unknown>;
    expect(body.price).toEqual({ amount_minor: 1999, currency: 'PLN' });
    expect(body.price_source).toBe(price_source);
  });

  const badInputs: Array<[string, unknown, string?]> = [
    ['price without price_source', { ...INPUT, price: { amount_minor: 1, currency: 'PLN' } }],
    ['price_source without price', { ...INPUT, price_source: 'store' }],
    ['an extra field', { ...INPUT, extra: 1 }],
    ['a lower-case currency', { ...INPUT, price: { amount_minor: 1, currency: 'pln' }, price_source: 'host' }],
    ['a job id outside the pattern', INPUT, 'not-a-job'],
  ];
  it.each(badInputs)('%s → InvalidArgumentError, nothing sent', async (_name, input, jobId) => {
    const { client, requests } = setup([]);
    const error = await failure(client.unlock(jobId ?? JOB_ID, input as UnlockInput));
    expect(error).toBeInstanceOf(InvalidArgumentError);
    expect(error.attempts).toBe(0);
    expect(requests).toHaveLength(0);
  });

  it('a job_id in the answer that differs from the request → InvalidResponseError', async () => {
    const other = 'eu-00000000-0000-4000-8000-000000000001';
    const { client } = setup([s(200, { ...UNLOCK_OK, job_id: other })]);
    expect(await failure(client.unlock(JOB_ID, INPUT))).toBeInstanceOf(InvalidResponseError);
  });

  it('a schema-invalid 200 → InvalidResponseError', async () => {
    const { client } = setup([s(200, { job_id: JOB_ID })]);
    expect(await failure(client.unlock(JOB_ID, INPUT))).toBeInstanceOf(InvalidResponseError);
  });

  it('a repeat of a success returns the same body', async () => {
    const { client, requests } = setup([s(200, UNLOCK_OK), s(200, UNLOCK_OK)]);
    const first = await client.unlock(JOB_ID, INPUT);
    expect(await client.unlock(JOB_ID, INPUT)).toEqual(first);
    expect(requests).toHaveLength(2);
  });

  it.each([
    [409, 'already_paid', AlreadyPaidError],
    [409, 'transaction_already_used', TransactionAlreadyUsedError],
  ] as const)('%s %s is one attempt, not retried', async (status, code, Class) => {
    const { client, requests } = setup([err(status, code)]);
    const error = await failure(client.unlock(JOB_ID, INPUT));
    expect(error).toBeInstanceOf(Class);
    expect(requests).toHaveLength(1);
  });
});

describe('getJob', () => {
  it('sends a signed GET with an empty body', async () => {
    const { client, requests } = setup([
      s(200, { job_id: JOB_ID, status: 'processed', paid: false, order_code: '7K3M9Q' }),
    ]);
    const job = await client.getJob(JOB_ID);
    expect(job.paid).toBe(false);
    expect(job).not.toHaveProperty('artifacts');
    const sent = requests[0]!;
    expect(sent.method).toBe('GET');
    expect(sent.url).toBe(`${ORIGIN}/api/v1/partner/jobs/${JOB_ID}`);
    expect(sent.body).toBeUndefined();
    expect(sent.headers['content-type']).toBeUndefined();
    expect(await verifies(sent)).toBe(true); // signed over the hash of ""
  });

  it('a paid job keeps its artifacts exactly as sent', async () => {
    const body = { job_id: JOB_ID, status: 'paid', paid: true, order_code: '7K3M9Q', artifacts: [ARTIFACT] };
    const { client } = setup([s(200, body)]);
    expect(await client.getJob(JOB_ID)).toEqual(body);
  });

  it('404 for a missing and for a foreign job is the same NotFoundError', async () => {
    const { client } = setup([err(404, 'not_found'), err(404, 'not_found')]);
    const a = await failure(client.getJob(JOB_ID));
    const b = await failure(client.getJob('eu-00000000-0000-4000-8000-000000000002'));
    expect(a).toBeInstanceOf(NotFoundError);
    expect(b).toBeInstanceOf(NotFoundError);
    expect(a.code).toBe(b.code);
    expect(a.status).toBe(b.status);
  });

  it('503, 503, 200 → artifacts returned', async () => {
    const body = { job_id: JOB_ID, status: 'paid', paid: true, order_code: '7K3M9Q', artifacts: [ARTIFACT] };
    const { client, requests } = setup([s(503), s(503), s(200, body)]);
    expect((await client.getJob(JOB_ID)).artifacts).toEqual([ARTIFACT]);
    expect(requests).toHaveLength(3);
  });

  it('503 until exhausted → ServerError, retryable', async () => {
    const { client, requests } = setup(() => s(503));
    const error = await failure(client.getJob(JOB_ID));
    expect(error).toBeInstanceOf(ServerError);
    expect(error.retryable).toBe(true);
    expect(requests).toHaveLength(4);
  });

  it('401 → UnauthorizedError, one attempt', async () => {
    const { client, requests } = setup([err(401, 'unauthorized')]);
    expect(await failure(client.getJob(JOB_ID))).toBeInstanceOf(UnauthorizedError);
    expect(requests).toHaveLength(1);
  });

  it('a job id outside the pattern → InvalidArgumentError, nothing sent', async () => {
    const { client, requests } = setup([]);
    expect(await failure(client.getJob('../x'))).toBeInstanceOf(InvalidArgumentError);
    expect(requests).toHaveLength(0);
  });
});
