/**
 * Partner API signing v1: the receiver side, in the services' check order (first failure wins):
 * headers → partner / key → clock skew → signature → nonce. The nonce store is touched only after the signature
 * verified. A receiver answers every failure with the same `401 { "error": { "code": "unauthorized" } }` and only
 * logs the reason.
 *
 * Classification follows Snap4ID's services (canonical): "well-formed headers" means only `x-timestamp` a
 * decimal integer and `x-request-id` a UUID v4. The signature's encoding (canonical padded base64 of 64
 * bytes) is part of the signature check, so a base64url, unpadded, non-canonical or truncated signature is
 * `bad_signature`, as is a partner id or key id that cannot form a canonical string (services `signing.ts`
 * `isWellFormedPartnerSignature` / `verifyPartnerRequest`). Pinned by the services vectors in
 * `contracts/partner-api-signing-vectors.json` (`tests/vectors.test.ts`).
 */
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import type { NonceStore } from './nonce';
import { canonicalPartnerRequest, MAX_CLOCK_SKEW_MS, PartnerHeaders } from './signing';

export const VerifyReason = {
  missingHeaders: 'missing_headers',
  malformedHeaders: 'malformed_headers',
  unknownPartner: 'unknown_partner',
  partnerInactive: 'partner_inactive',
  unknownKey: 'unknown_key',
  keyRevoked: 'key_revoked',
  timestampSkew: 'timestamp_skew',
  badSignature: 'bad_signature',
  nonceReplay: 'nonce_replay',
} as const;
export type VerifyReason = (typeof VerifyReason)[keyof typeof VerifyReason];

export type KeyLabel = 'partner' | 'snap4id-verifier';

export interface PartnerKey {
  partnerId: string;
  /** SPKI PEM of the registered Ed25519 public key. */
  publicKeyPem: string;
  status: 'active' | 'revoked';
  label: KeyLabel;
}

export type KeyLookup =
  { partner: 'unknown' } | { partner: 'inactive' } | { partner: 'active'; key?: PartnerKey | undefined };

/** Resolves the partner and its key. A thrown error propagates (the receiver answers 503, not 401). */
export type KeyResolver = (partnerId: string, keyId: string) => Promise<KeyLookup>;

export type IncomingHeaders = Record<string, string | string[] | undefined>;

export interface VerifyRequestInput {
  headers: IncomingHeaders;
  method: string;
  /** The request path as received (a query string is ignored). */
  path: string;
  /** The raw body bytes as received (`""` when there is none). */
  body: string | Uint8Array;
  /** Epoch milliseconds; defaults to `Date.now()`. */
  now?: number;
  keys: KeyResolver;
  nonces: NonceStore;
}

export type VerifyRequestResult =
  { ok: true; partnerId: string; keyId: string; label: KeyLabel } | { ok: false; reason: VerifyReason };

const TIMESTAMP_RE = /^\d{1,16}$/;
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** A 64-byte Ed25519 signature in standard, padded base64 (86 data characters + `==`). */
const SIGNATURE_RE = /^[A-Za-z0-9+/]{86}==$/;
const SIGNATURE_BYTES = 64;

/**
 * Case-insensitive header read; the first value of a repeated header (an array, as Node gives `set-cookie`-style
 * duplicates). An empty value counts as absent.
 */
export function readHeader(headers: IncomingHeaders, name: string): string | undefined {
  const wanted = name.toLowerCase();
  for (const [key, raw] of Object.entries(headers)) {
    if (key.toLowerCase() !== wanted) continue;
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (value !== undefined && value !== '') return value;
  }
  return undefined;
}

const fail = (reason: VerifyReason): VerifyRequestResult => ({ ok: false, reason });

function ed25519PublicKey(pem: string): KeyObject | undefined {
  try {
    const key = createPublicKey(pem);
    return key.asymmetricKeyType === 'ed25519' ? key : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Decode a signature only in its canonical form: exact standard padded base64 of 64 bytes. The round trip rejects
 * non-zero padding bits (a second spelling of the same bytes), as the services' `isWellFormedPartnerSignature` does.
 */
function decodeSignature(signature: string): Buffer | undefined {
  if (!SIGNATURE_RE.test(signature)) return undefined;
  const bytes = Buffer.from(signature, 'base64');
  return bytes.length === SIGNATURE_BYTES && bytes.toString('base64') === signature ? bytes : undefined;
}

export async function verifyRequest(input: VerifyRequestInput): Promise<VerifyRequestResult> {
  // 1. Headers present and well-formed.
  const partnerId = readHeader(input.headers, PartnerHeaders.partnerId);
  const keyId = readHeader(input.headers, PartnerHeaders.keyId);
  const timestamp = readHeader(input.headers, PartnerHeaders.timestamp);
  const requestId = readHeader(input.headers, PartnerHeaders.requestId);
  const signature = readHeader(input.headers, PartnerHeaders.signature);
  if (
    partnerId === undefined ||
    keyId === undefined ||
    timestamp === undefined ||
    requestId === undefined ||
    signature === undefined
  ) {
    return fail(VerifyReason.missingHeaders);
  }
  if (!TIMESTAMP_RE.test(timestamp) || !UUID_V4_RE.test(requestId)) return fail(VerifyReason.malformedHeaders);

  // 2. Partner and key.
  const lookup = await input.keys(partnerId, keyId);
  if (lookup.partner === 'unknown') return fail(VerifyReason.unknownPartner);
  if (lookup.partner === 'inactive') return fail(VerifyReason.partnerInactive);
  const key = lookup.key;
  if (!key || key.partnerId !== partnerId) return fail(VerifyReason.unknownKey);
  if (key.status !== 'active') return fail(VerifyReason.keyRevoked);

  // 3. Clock skew, inclusive bound.
  const now = input.now ?? Date.now();
  if (Math.abs(now - Number(timestamp)) > MAX_CLOCK_SKEW_MS) return fail(VerifyReason.timestampSkew);

  // 4. Signature over the canonical request (a non-canonical signature, an unparsable or non-Ed25519 key, or a
  // field with a line break fail here too).
  const sig = decodeSignature(signature);
  const publicKey = ed25519PublicKey(key.publicKeyPem);
  if (!sig || !publicKey) return fail(VerifyReason.badSignature);
  let valid = false;
  try {
    const canonical = canonicalPartnerRequest({
      partnerId,
      keyId,
      method: input.method,
      path: input.path,
      timestamp,
      requestId,
      body: input.body,
    });
    valid = verify(null, Buffer.from(canonical, 'utf8'), publicKey, sig);
  } catch {
    valid = false;
  }
  if (!valid) return fail(VerifyReason.badSignature);

  // 5. Replay, only once the request is authenticated.
  if (!(await input.nonces.consume(partnerId, requestId, now))) return fail(VerifyReason.nonceReplay);

  return { ok: true, partnerId, keyId, label: key.label };
}
