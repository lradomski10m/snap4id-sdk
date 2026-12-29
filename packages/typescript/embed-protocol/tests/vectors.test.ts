/**
 * Replays the canonical Snap4ID services vectors through this package's `/node` signing and webhook
 * code. The JSON files are verbatim copies in `contracts/` (`tools/sync_contracts.sh`), read with
 * the services' field names; services is canonical, so a failure here means this package changes, never the copy.
 *
 * - Partner API request signing: every positive vector rebuilds the canonical string and signature byte for byte
 *   and verifies; every negative vector is rejected by `verifyRequest` with the reason the services classify it as.
 * - `job.paid` webhook: every signature vector is reproduced byte for byte; every `verify` case gives the expected
 *   result in the services' check order.
 * Sections only the services produce (webhook `event_id` derivation, signing-keyset parsing) are not replayed;
 * the top-level section lists are pinned so a new section forces a decision here.
 */
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  JOB_PAID_EVENT,
  PartnerHeaders,
  VerifyReason,
  WEBHOOK_KEY_ID_RE,
  WEBHOOK_MAX_SKEW_MS,
  WebhookHeaders,
  WebhookVerifyReason,
  canonicalPartnerRequest,
  canonicalPath,
  canonicalWebhook,
  createMemoryNonceStore,
  sha256Hex,
  signRequest,
  signWebhook,
  verifyRequest,
  verifyWebhook,
  type KeyResolver,
  type VerifyReason as VerifyReasonType,
} from '../src/node';

const CONTRACTS_DIR = fileURLToPath(new URL('../../../../contracts/', import.meta.url));
const SIGNING_FILE = `${CONTRACTS_DIR}partner-api-signing-vectors.json`;
const WEBHOOK_FILE = `${CONTRACTS_DIR}partner-webhook-vectors.json`;

// --- Partner API signing vectors (services field names) ---

interface SigningKey {
  private_key_seed_hex: string;
  public_key_hex: string;
  private_key_pkcs8_pem: string;
  public_key_spki_pem: string;
  key_check?: { message_hex: string; signature_hex: string };
}

interface SigningRequest {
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
  request: SigningRequest;
  expected: {
    path: string;
    body_sha256: string;
    canonical: string;
    canonical_base64: string;
    signature: string;
    headers: Record<string, string>;
    valid: true;
  };
}

interface NegativeVector {
  id: string;
  request: SigningRequest;
  signature: string;
  public_key: string;
  signed_canonical?: string;
  signed_by?: string;
  expected: { valid: false };
}

interface SigningVectors {
  version: number;
  algorithm: { headers: string[]; canonical_separator: string; canonical_trailing_newline: boolean };
  keys: Record<string, SigningKey>;
  positive: PositiveVector[];
  negative: NegativeVector[];
}

// --- job.paid webhook vectors (services field names) ---

interface WebhookKey {
  key_id: string;
  seed_hex: string;
  private_key_pem: string;
  public_key_pem: string;
  public_key_hex: string;
}

interface WebhookSignatureVector {
  name: string;
  key_id: string;
  timestamp: string;
  body: string;
  body_sha256: string;
  canonical: string;
  signature: string;
}

interface WebhookVerifyCase {
  name: string;
  headers: Record<string, string>;
  body: string;
  now_ms?: number;
  expect: 'ok' | string;
}

interface WebhookVectors {
  version: number;
  scheme: {
    body_keys: string[];
    headers: { key_id: string; timestamp: string; signature: string };
    max_skew_ms: number;
    verify_order: string[];
  };
  keys: WebhookKey[];
  rfc8032_check: { key_id: string; message_hex: string; signature_hex: string };
  webhook_keys_response: { keys: { key_id: string; alg: string; public_key_pem: string }[] };
  bodies: { name: string; input: Record<string, string | null>; body: string; body_sha256: string }[];
  signatures: WebhookSignatureVector[];
  verify: {
    now_ms: number;
    max_skew_ms: number;
    keys: { key_id: string; alg: string; public_key_pem: string }[];
    cases: WebhookVerifyCase[];
  };
}

const load = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;

describe('contract copies', () => {
  it('both vector files are present (run tools/sync_contracts.sh)', () => {
    expect(existsSync(SIGNING_FILE), SIGNING_FILE).toBe(true);
    expect(existsSync(WEBHOOK_FILE), WEBHOOK_FILE).toBe(true);
  });
});

/** RFC 8032 seed → this package's view of the key: the PKCS#8 PEM loads to the same seed and public key. */
function expectEd25519Key(privatePem: string, publicPem: string, seedHex: string, publicHex: string): void {
  const privateKey = createPrivateKey(privatePem);
  expect(privateKey.asymmetricKeyType).toBe('ed25519');
  expect(privateKey.export({ format: 'jwk' }).d).toBe(Buffer.from(seedHex, 'hex').toString('base64url'));
  const publicKey = createPublicKey(privateKey);
  expect(publicKey.export({ type: 'spki', format: 'pem' }).toString()).toBe(publicPem);
  expect(publicKey.export({ format: 'jwk' }).x).toBe(Buffer.from(publicHex, 'hex').toString('base64url'));
}

describe('Partner API signing vectors', () => {
  const vectors = load<SigningVectors>(SIGNING_FILE);
  const keyPair = (name: string): SigningKey => {
    const key = vectors.keys[name];
    if (!key) throw new Error(`vector key ${name} not in the file`);
    return key;
  };
  const bodyBytes = (request: SigningRequest): Buffer => Buffer.from(request.body_base64, 'base64');
  /** Every partner and key id resolves to the vector's verification key, as an active partner key. */
  const resolverFor =
    (publicKeyPem: string): KeyResolver =>
    async (partnerId) => ({
      partner: 'active',
      key: { partnerId, publicKeyPem, status: 'active', label: 'partner' },
    });

  it('has the sections and headers this replay knows', () => {
    expect(vectors.version).toBe(2);
    expect(Object.keys(vectors).sort()).toEqual(
      ['algorithm', 'description', 'keys', 'negative', 'positive', 'replay', 'version'].sort(),
    );
    expect(vectors.algorithm.headers).toEqual(Object.values(PartnerHeaders));
    expect(vectors.algorithm.canonical_separator).toBe('\n');
    expect(vectors.algorithm.canonical_trailing_newline).toBe(false);
    expect(vectors.positive.length).toBeGreaterThan(0);
    expect(vectors.negative.length).toBeGreaterThan(0);
    const ids = [...vectors.positive, ...vectors.negative].map((vector) => vector.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(Object.entries(vectors.keys))('key %s loads as the RFC 8032 key it claims', (_name, key) => {
    expectEd25519Key(key.private_key_pkcs8_pem, key.public_key_spki_pem, key.private_key_seed_hex, key.public_key_hex);
    if (key.key_check) {
      const signature = sign(null, Buffer.from(key.key_check.message_hex, 'hex'), key.private_key_pkcs8_pem);
      expect(signature.toString('hex')).toBe(key.key_check.signature_hex);
    }
  });

  describe.each(vectors.positive.map((vector) => [vector.id, vector] as const))('positive %s', (_id, vector) => {
    const { request, expected } = vector;
    const signer = keyPair('rfc8032_test1');

    it('canonical string, path and body hash are byte-equal', () => {
      const body = bodyBytes(request);
      expect(body.equals(Buffer.from(request.body_utf8, 'utf8'))).toBe(true);
      expect(canonicalPath(request.target)).toBe(expected.path);
      expect(sha256Hex(body)).toBe(expected.body_sha256);
      // Bytes and string forms of the body give the same canonical text.
      for (const input of [body, request.body_utf8]) {
        const canonical = canonicalPartnerRequest({
          partnerId: request.partner_id,
          keyId: request.key_id,
          method: request.method,
          path: request.target,
          timestamp: request.timestamp,
          requestId: request.request_id,
          body: input,
        });
        expect(canonical).toBe(expected.canonical);
        expect(Buffer.from(canonical, 'utf8').toString('base64')).toBe(expected.canonical_base64);
      }
    });

    it('signRequest sends exactly the expected five headers (signature byte-equal)', () => {
      const headers = signRequest({
        privateKeyPem: signer.private_key_pkcs8_pem,
        partnerId: request.partner_id,
        keyId: request.key_id,
        method: request.method,
        path: request.target,
        body: bodyBytes(request),
        now: Number(request.timestamp),
        requestId: request.request_id,
      });
      expect(headers).toEqual(expected.headers);
      expect(headers[PartnerHeaders.signature]).toBe(expected.signature);
    });

    it('verifyRequest accepts it', async () => {
      const result = await verifyRequest({
        headers: expected.headers,
        method: request.method,
        path: request.target,
        body: bodyBytes(request),
        now: Number(request.timestamp),
        keys: resolverFor(signer.public_key_spki_pem),
        nonces: createMemoryNonceStore(),
      });
      expect(result).toEqual({ ok: true, partnerId: request.partner_id, keyId: request.key_id, label: 'partner' });
    });
  });

  /**
   * The vectors only say "invalid"; the reason is the services' classification: an empty header is absent,
   * every other negative passes the header checks and fails the signature step (encoding included).
   */
  const expectedReason = (vector: NegativeVector): VerifyReasonType =>
    vector.signature === '' ? VerifyReason.missingHeaders : VerifyReason.badSignature;

  describe.each(vectors.negative.map((vector) => [vector.id, vector] as const))('negative %s', (_id, vector) => {
    const { request } = vector;

    it('verifyRequest rejects it, without consuming a nonce', async () => {
      expect(vector.expected.valid).toBe(false);
      let consumed = false;
      const result = await verifyRequest({
        headers: {
          [PartnerHeaders.partnerId]: request.partner_id,
          [PartnerHeaders.keyId]: request.key_id,
          [PartnerHeaders.timestamp]: request.timestamp,
          [PartnerHeaders.requestId]: request.request_id,
          [PartnerHeaders.signature]: vector.signature,
        },
        method: request.method,
        path: request.target,
        body: bodyBytes(request),
        // Each vector is replayed at its own timestamp: skew is not what these vectors test.
        now: Number(request.timestamp),
        keys: resolverFor(keyPair(vector.public_key).public_key_spki_pem),
        nonces: {
          consume: async () => {
            consumed = true;
            return true;
          },
        },
      });
      expect(result).toEqual({ ok: false, reason: expectedReason(vector) });
      expect(consumed).toBe(false);
    });

    if (vector.signed_canonical !== undefined && vector.signed_by !== undefined) {
      const signedCanonical = vector.signed_canonical;
      const signedBy = vector.signed_by;
      it('is a genuine signature by signed_by over signed_canonical', () => {
        const valid = verify(
          null,
          Buffer.from(signedCanonical, 'utf8'),
          keyPair(signedBy).public_key_spki_pem,
          Buffer.from(vector.signature, 'base64'),
        );
        expect(valid).toBe(true);
        const canonical = canonicalPartnerRequest({
          partnerId: request.partner_id,
          keyId: request.key_id,
          method: request.method,
          path: request.target,
          timestamp: request.timestamp,
          requestId: request.request_id,
          body: bodyBytes(request),
        });
        // Either the signer built another string, or it signed the right string with another key (`wrong-key`).
        if (signedBy === vector.public_key) expect(canonical).not.toBe(signedCanonical);
        else expect(canonical).toBe(signedCanonical);
      });
    }
  });
});

describe('job.paid webhook vectors', () => {
  const vectors = load<WebhookVectors>(WEBHOOK_FILE);
  const keyById = (keyId: string): WebhookKey => {
    const key = vectors.keys.find((candidate) => candidate.key_id === keyId);
    if (!key) throw new Error(`vector key ${keyId} not in the file`);
    return key;
  };

  it('has the sections, headers, window and check order this package implements', () => {
    expect(vectors.version).toBe(2);
    expect(Object.keys(vectors).sort()).toEqual(
      [
        'bodies',
        'description',
        'event_id', // services-only: event ids are minted by the sender
        'generated_by',
        'keys',
        'keyset_cases', // services-only: parsing of the services' signing keyset secret
        'rfc8032_check',
        'scheme',
        'signatures',
        'spec',
        'verify',
        'version',
        'webhook_keys_response',
      ].sort(),
    );
    expect(vectors.scheme.headers).toEqual({
      key_id: WebhookHeaders.keyId,
      timestamp: WebhookHeaders.timestamp,
      signature: WebhookHeaders.signature,
    });
    expect(vectors.scheme.max_skew_ms).toBe(WEBHOOK_MAX_SKEW_MS);
    expect(vectors.verify.max_skew_ms).toBe(WEBHOOK_MAX_SKEW_MS);
    expect(vectors.scheme.verify_order).toEqual(Object.values(WebhookVerifyReason));
    expect(vectors.signatures.length).toBeGreaterThan(0);
    expect(vectors.verify.cases.length).toBeGreaterThan(0);
  });

  it.each(vectors.keys.map((key) => [key.key_id, key] as const))('key %s loads and has a valid key id', (_id, key) => {
    expect(key.key_id).toMatch(WEBHOOK_KEY_ID_RE);
    expectEd25519Key(key.private_key_pem, key.public_key_pem, key.seed_hex, key.public_key_hex);
  });

  it('RFC 8032 check signature', () => {
    const check = vectors.rfc8032_check;
    const signature = sign(null, Buffer.from(check.message_hex, 'hex'), keyById(check.key_id).private_key_pem);
    expect(signature.toString('hex')).toBe(check.signature_hex);
  });

  it.each(vectors.bodies.map((body) => [body.name, body] as const))('body %s: hash and event type', (_n, body) => {
    expect(sha256Hex(body.body)).toBe(body.body_sha256);
    const parsed = JSON.parse(body.body) as Record<string, string | null>;
    expect(Object.keys(parsed)).toEqual(vectors.scheme.body_keys);
    expect(parsed['type']).toBe(JOB_PAID_EVENT);
  });

  describe.each(vectors.signatures.map((vector) => [vector.name, vector] as const))('signature %s', (_n, vector) => {
    it('canonical string and body hash are byte-equal', () => {
      expect(sha256Hex(vector.body)).toBe(vector.body_sha256);
      expect(canonicalWebhook({ keyId: vector.key_id, timestamp: vector.timestamp, body: vector.body })).toBe(
        vector.canonical,
      );
      expect(
        canonicalWebhook({ keyId: vector.key_id, timestamp: vector.timestamp, body: Buffer.from(vector.body) }),
      ).toBe(vector.canonical);
    });

    it('signWebhook sends exactly the three headers (signature byte-equal)', () => {
      const headers = signWebhook({
        privateKeyPem: keyById(vector.key_id).private_key_pem,
        keyId: vector.key_id,
        body: vector.body,
        now: Number(vector.timestamp),
      });
      expect(headers).toEqual({
        [WebhookHeaders.keyId]: vector.key_id,
        [WebhookHeaders.timestamp]: vector.timestamp,
        [WebhookHeaders.signature]: vector.signature,
      });
    });

    it('verifyWebhook accepts it against the webhook-keys response', async () => {
      const result = await verifyWebhook({
        headers: {
          [WebhookHeaders.keyId]: vector.key_id,
          [WebhookHeaders.timestamp]: vector.timestamp,
          [WebhookHeaders.signature]: vector.signature,
        },
        body: vector.body,
        keys: vectors.webhook_keys_response,
        now: Number(vector.timestamp),
      });
      expect(result).toEqual({ ok: true, keyId: vector.key_id });
    });
  });

  it.each(vectors.verify.cases.map((c) => [c.name, c] as const))('verify case %s', async (_n, verifyCase) => {
    const input = {
      headers: verifyCase.headers,
      keys: vectors.verify.keys,
      now: verifyCase.now_ms ?? vectors.verify.now_ms,
      maxSkewMs: vectors.verify.max_skew_ms,
    };
    for (const body of [verifyCase.body, Buffer.from(verifyCase.body, 'utf8')]) {
      const result = await verifyWebhook({ ...input, body });
      expect(result.ok ? 'ok' : result.reason).toBe(verifyCase.expect);
    }
  });
});
