/**
 * The `job.paid` partner webhook signature: canonical string, signer and the
 * receiver-side check.
 *
 * Canonical string (UTF-8, joined with `\n`, no trailing newline):
 *
 *     <key_id>
 *     <timestamp>        x-timestamp verbatim: epoch milliseconds, decimal
 *     <lower-case hex SHA-256 of the raw body bytes>
 *
 * Receiver rules:
 * - Verify the RAW body bytes exactly as received, before any JSON parsing. A re-serialised body (other key order,
 *   whitespace, a trailing newline) does not verify. The body is byte-identical across retries; only the timestamp
 *   and signature change.
 * - Check order (first failure wins): headers present → well-formed (key id, decimal timestamp) → key known →
 *   `|now − timestamp| ≤ 300 000 ms` (inclusive) → Ed25519 signature (canonical base64 of 64 bytes).
 * - Keys come from `GET /api/v1/partner/webhook-keys` (`{ keys: [{ key_id, alg, public_key_pem }] }`). On
 *   `unknown_key`, refetch the key set once (rotation) and verify again; fetching and caching belong to
 *   `@snap4id-sdk/partner-api`.
 * - Deliveries are at-least-once: after a successful verify, dedupe on the body's `event_id` (stable per job, a
 *   UUID v5 of the job id) and acknowledge a duplicate with 2xx without acting on it again. The signature window is
 *   not a replay guard for a captured delivery within those 5 minutes; `event_id` dedupe is.
 */
import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { MAX_CLOCK_SKEW_MS, sha256Hex } from './signing';
import { readHeader, type IncomingHeaders } from './verify';

/** The three webhook signature headers, lower case as on the wire. */
export const WebhookHeaders = {
  keyId: 'x-snap4id-key-id',
  timestamp: 'x-timestamp',
  signature: 'x-signature',
} as const;
export type WebhookHeader = (typeof WebhookHeaders)[keyof typeof WebhookHeaders];

/** Default accepted `|now − x-timestamp|`, inclusive (5 minutes, same as request signing). */
export const WEBHOOK_MAX_SKEW_MS = MAX_CLOCK_SKEW_MS;

/** Event type of the only webhook in v1. */
export const JOB_PAID_EVENT = 'job.paid';

/** Key id format of the services' signing keyset (`KEY_ID_RE`). */
export const WEBHOOK_KEY_ID_RE = /^[a-z0-9][a-z0-9_-]{2,63}$/;
const TIMESTAMP_RE = /^\d{1,16}$/;
/** Standard base64 with padding of a 64-byte Ed25519 signature. */
const SIGNATURE_RE = /^[A-Za-z0-9+/]{86}==$/;
const SIGNATURE_BYTES = 64;
const LINE_BREAK = /[\r\n]/;

export const WebhookVerifyReason = {
  missingHeaders: 'missing_headers',
  malformedHeaders: 'malformed_headers',
  unknownKey: 'unknown_key',
  timestampSkew: 'timestamp_skew',
  badSignature: 'bad_signature',
} as const;
export type WebhookVerifyReason = (typeof WebhookVerifyReason)[keyof typeof WebhookVerifyReason];

/** One entry of the `webhook-keys` response. */
export interface WebhookPublicKey {
  key_id: string;
  alg?: string;
  /** SPKI PEM of the Ed25519 public key. */
  public_key_pem: string;
}

/** `GET /api/v1/partner/webhook-keys` response body. */
export interface WebhookKeysResponse {
  keys: readonly WebhookPublicKey[];
}

/** Resolves a key id to its SPKI public key PEM; `undefined` when unknown. A thrown error propagates. */
export type WebhookKeyResolver = (keyId: string) => string | undefined | Promise<string | undefined>;

/** A resolver, or the key list / response of `webhook-keys` as received. */
export type WebhookKeySource = WebhookKeyResolver | readonly WebhookPublicKey[] | WebhookKeysResponse;

export interface CanonicalWebhookInput {
  keyId: string;
  /** `x-timestamp` exactly as sent. */
  timestamp: string;
  /** The raw body bytes (a string is taken as UTF-8). */
  body: string | Uint8Array;
}

/** `key_id\ntimestamp\nsha256hex(body)`. Throws when the key id or timestamp contains a line break. */
export function canonicalWebhook(input: CanonicalWebhookInput): string {
  if (LINE_BREAK.test(input.keyId) || LINE_BREAK.test(input.timestamp)) {
    throw new TypeError('canonical webhook fields must not contain line breaks');
  }
  return [input.keyId, input.timestamp, sha256Hex(input.body)].join('\n');
}

export interface SignWebhookInput {
  /** PKCS#8 PEM of the Ed25519 webhook signing key. */
  privateKeyPem: string;
  keyId: string;
  /** The exact body bytes that will be sent. */
  body: string | Uint8Array;
  /** Epoch milliseconds; defaults to `Date.now()`. Re-sign each delivery attempt. */
  now?: number;
}

/** Sign a webhook delivery; returns the three headers to send with the (unchanged) body. */
export function signWebhook(input: SignWebhookInput): Record<WebhookHeader, string> {
  const now = input.now ?? Date.now();
  if (!Number.isSafeInteger(now) || now < 0) throw new RangeError('now must be a non-negative integer (epoch ms)');
  if (!WEBHOOK_KEY_ID_RE.test(input.keyId)) throw new TypeError(`malformed webhook key id: ${input.keyId}`);
  const timestamp = String(now);
  const key = createPrivateKey(input.privateKeyPem);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('webhook signing requires an Ed25519 private key');
  const canonical = canonicalWebhook({ keyId: input.keyId, timestamp, body: input.body });
  return {
    [WebhookHeaders.keyId]: input.keyId,
    [WebhookHeaders.timestamp]: timestamp,
    [WebhookHeaders.signature]: sign(null, Buffer.from(canonical, 'utf8'), key).toString('base64'),
  };
}

export interface VerifyWebhookInput {
  headers: IncomingHeaders;
  /** The raw body bytes exactly as received (never a re-serialised parse). */
  body: string | Uint8Array;
  keys: WebhookKeySource;
  /** Epoch milliseconds; defaults to `Date.now()`. */
  now?: number;
  /** Defaults to {@link WEBHOOK_MAX_SKEW_MS}. */
  maxSkewMs?: number;
}

export type VerifyWebhookResult = { ok: true; keyId: string } | { ok: false; reason: WebhookVerifyReason };

const fail = (reason: WebhookVerifyReason): VerifyWebhookResult => ({ ok: false, reason });

function isKeyList(source: readonly WebhookPublicKey[] | WebhookKeysResponse): source is readonly WebhookPublicKey[] {
  return Array.isArray(source);
}

function toResolver(source: WebhookKeySource): WebhookKeyResolver {
  if (typeof source === 'function') return source;
  // An array has a `keys()` method, so tell the two shapes apart by `Array.isArray`, not `'keys' in`.
  const list: readonly WebhookPublicKey[] = isKeyList(source) ? source : source.keys;
  return (keyId) => list.find((key) => key.key_id === keyId)?.public_key_pem;
}

function ed25519PublicKey(pem: string): KeyObject | undefined {
  try {
    const key = createPublicKey(pem);
    return key.asymmetricKeyType === 'ed25519' ? key : undefined;
  } catch {
    return undefined;
  }
}

/** Decode a signature only in its canonical form (exact standard base64 of 64 bytes). */
function decodeSignature(signature: string): Buffer | undefined {
  if (!SIGNATURE_RE.test(signature)) return undefined;
  const bytes = Buffer.from(signature, 'base64');
  return bytes.length === SIGNATURE_BYTES && bytes.toString('base64') === signature ? bytes : undefined;
}

/** Verify a `job.paid` delivery. Answer any failure with a non-2xx and log the reason; never act on the body. */
export async function verifyWebhook(input: VerifyWebhookInput): Promise<VerifyWebhookResult> {
  const maxSkewMs = input.maxSkewMs ?? WEBHOOK_MAX_SKEW_MS;
  if (!Number.isFinite(maxSkewMs) || maxSkewMs < 0) throw new RangeError('maxSkewMs must be a non-negative number');

  // 1. Headers present and well-formed.
  const keyId = readHeader(input.headers, WebhookHeaders.keyId);
  const timestamp = readHeader(input.headers, WebhookHeaders.timestamp);
  const signature = readHeader(input.headers, WebhookHeaders.signature);
  if (keyId === undefined || timestamp === undefined || signature === undefined) {
    return fail(WebhookVerifyReason.missingHeaders);
  }
  if (!WEBHOOK_KEY_ID_RE.test(keyId) || !TIMESTAMP_RE.test(timestamp)) {
    return fail(WebhookVerifyReason.malformedHeaders);
  }

  // 2. Key known.
  const publicKeyPem = await toResolver(input.keys)(keyId);
  if (publicKeyPem === undefined) return fail(WebhookVerifyReason.unknownKey);

  // 3. Clock skew, inclusive bound.
  const now = input.now ?? Date.now();
  if (Math.abs(now - Number(timestamp)) > maxSkewMs) return fail(WebhookVerifyReason.timestampSkew);

  // 4. Signature over the canonical string (a non-canonical signature or an unusable key fails here too).
  const sig = decodeSignature(signature);
  const publicKey = ed25519PublicKey(publicKeyPem);
  if (!sig || !publicKey) return fail(WebhookVerifyReason.badSignature);
  let valid = false;
  try {
    const canonical = canonicalWebhook({ keyId, timestamp, body: input.body });
    valid = verify(null, Buffer.from(canonical, 'utf8'), publicKey, sig);
  } catch {
    valid = false;
  }
  return valid ? { ok: true, keyId } : fail(WebhookVerifyReason.badSignature);
}
