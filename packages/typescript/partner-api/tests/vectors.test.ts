/**
 * The client's requests reproduce the services' canonical signing vectors byte for byte
 * (`contracts/partner-api-signing-vectors.json`, a verbatim copy). Every positive vector is driven
 * through the client's own option checks and transport (`createClientTransport`) with the vector's partner, key,
 * timestamp and request id injected, against a base URL with a path prefix (and a trailing `/`) whose path plus the
 * operation path is the vector's target; the five headers, the URL and the body bytes sent must equal the vector's.
 * Every negative vector is driven the same way: the client never sends that vector's rejected header set, and what it
 * does send is accepted by the receiver side (`verifyRequest`).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PartnerHeaders,
  canonicalPartnerRequest,
  createMemoryNonceStore,
  verifyRequest,
} from '@snap4id-sdk/embed-protocol/node';
import { createClientTransport } from '../src/client';
import { fakeFetch, type RecordedRequest } from './helpers/fake-fetch';

interface VectorRequest {
  partner_id: string;
  key_id: string;
  timestamp: string;
  request_id: string;
  method: string;
  target: string;
  body_utf8: string;
  body_base64: string;
}
interface PositiveVector {
  id: string;
  request: VectorRequest;
  expected: {
    path: string;
    body_sha256: string;
    canonical: string;
    signature: string;
    headers: Record<string, string>;
    valid: true;
  };
}
interface NegativeVector {
  id: string;
  request: VectorRequest;
  signature: string;
  public_key: string;
  expected: { valid: false };
}
interface Vectors {
  version: number;
  keys: Record<string, { private_key_pkcs8_pem: string; public_key_spki_pem: string }>;
  positive: PositiveVector[];
  negative: NegativeVector[];
}

const vectors = JSON.parse(
  readFileSync(
    new URL('../../../../contracts/partner-api-signing-vectors.json', import.meta.url),
    'utf8',
  ),
) as Vectors;
const signer = vectors.keys['rfc8032_test1']!;

const ORIGIN = 'https://snap4id.test';
/** Base URL path prefix (with a trailing `/`, which the client drops) that every vector target starts with. */
const PREFIX = '/api/v1/partner';

/** Drive the client's transport once with a vector's request; returns what went on the wire. */
async function drive(request: VectorRequest): Promise<RecordedRequest> {
  expect(request.target.startsWith(`${PREFIX}/`)).toBe(true);
  const fake = fakeFetch([{ status: 200, body: { job_id: 'x', status: 'paid', paid: true } }]);
  const transport = createClientTransport({
    baseUrl: `${ORIGIN}${PREFIX}/`,
    partnerId: request.partner_id,
    keyId: request.key_id,
    privateKey: signer.private_key_pkcs8_pem,
    fetch: fake.fetch,
    clock: () => Number(request.timestamp),
    randomUUID: () => request.request_id,
    retry: { maxAttempts: 1 },
  });
  const bytes = Buffer.from(request.body_base64, 'base64');
  // The answer is irrelevant here (the schema of whichever operation fits may reject it): only the request counts.
  await transport
    .send({
      operation: 'getJob',
      method: request.method,
      path: request.target.slice(PREFIX.length),
      body: bytes.length === 0 ? undefined : new Uint8Array(bytes),
    })
    .catch(() => undefined);
  expect(fake.requests).toHaveLength(1);
  return fake.requests[0]!;
}

function signedHeaders(sent: RecordedRequest): Record<string, string | undefined> {
  return Object.fromEntries(Object.values(PartnerHeaders).map((name) => [name, sent.headers[name]]));
}

describe('services signing vectors (verbatim copy)', () => {
  it('is version 1 with positive and negative vectors', () => {
    expect(vectors.version).toBe(1);
    expect(vectors.positive.length).toBeGreaterThan(0);
    expect(vectors.negative.length).toBeGreaterThan(0);
  });
});

describe('positive vectors: the client sends exactly the vector', () => {
  it.each(vectors.positive.map((v) => [v.id, v] as const))('%s', async (_id, vector) => {
    const sent = await drive(vector.request);
    const bytes = Buffer.from(vector.request.body_base64, 'base64');
    expect(bytes.toString('utf8')).toBe(vector.request.body_utf8);

    expect(signedHeaders(sent)).toEqual(vector.expected.headers);
    expect(sent.url).toBe(`${ORIGIN}${vector.request.target}`);
    expect(sent.method).toBe(vector.request.method);
    expect(sent.redirect).toBe('manual');
    if (bytes.length === 0) expect(sent.body).toBeUndefined();
    else expect(Buffer.from(sent.body!).equals(bytes)).toBe(true);
    // What the receiver rebuilds from the wire is the vector's canonical text.
    expect(
      canonicalPartnerRequest({
        partnerId: sent.headers[PartnerHeaders.partnerId]!,
        keyId: sent.headers[PartnerHeaders.keyId]!,
        method: sent.method,
        path: sent.url.slice(ORIGIN.length),
        timestamp: sent.headers[PartnerHeaders.timestamp]!,
        requestId: sent.headers[PartnerHeaders.requestId]!,
        body: sent.body ?? '',
      }),
    ).toBe(vector.expected.canonical);
  });
});

describe('negative vectors: the client never sends the rejected request, and what it sends verifies', () => {
  it.each(vectors.negative.map((v) => [v.id, v] as const))('%s', async (_id, vector) => {
    const sent = await drive(vector.request);
    const rejected = {
      [PartnerHeaders.partnerId]: vector.request.partner_id,
      [PartnerHeaders.keyId]: vector.request.key_id,
      [PartnerHeaders.timestamp]: vector.request.timestamp,
      [PartnerHeaders.requestId]: vector.request.request_id,
      [PartnerHeaders.signature]: vector.signature,
    };
    expect(signedHeaders(sent)).not.toEqual(rejected);
    // The client's signature is always the canonical spelling: 88 chars of padded standard base64.
    expect(sent.headers[PartnerHeaders.signature]).toMatch(/^[A-Za-z0-9+/]{86}==$/);

    const publicKeyPem = vectors.keys[vector.public_key]!.public_key_spki_pem;
    const result = await verifyRequest({
      headers: sent.headers,
      method: sent.method,
      path: sent.url.slice(ORIGIN.length),
      body: sent.body ?? '',
      now: Number(sent.headers[PartnerHeaders.timestamp]),
      keys: (partnerId) =>
        Promise.resolve({
          partner: 'active',
          key: { partnerId, publicKeyPem, status: 'active', label: 'partner' },
        }),
      nonces: createMemoryNonceStore(),
    });
    expect(result).toMatchObject({ ok: true });
  });
});
