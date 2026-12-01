/**
 * Partner API signing v1: the canonical request and the raw signer.
 *
 */
import { createHash, createPrivateKey, randomUUID, sign } from 'node:crypto';

/** The five signed-request headers, lower case as on the wire. */
export const PartnerHeaders = {
  partnerId: 'x-partner-id',
  keyId: 'x-key-id',
  timestamp: 'x-timestamp',
  requestId: 'x-request-id',
  signature: 'x-signature',
} as const;
export type PartnerHeader = (typeof PartnerHeaders)[keyof typeof PartnerHeaders];

/** `|now − x-timestamp|` accepted up to and including 5 minutes. */
export const MAX_CLOCK_SKEW_MS = 300_000;

/** Lower-case hex SHA-256 of the raw body bytes (a string is hashed as UTF-8; `""` when there is no body). */
export function sha256Hex(body: string | Uint8Array): string {
  const hash = createHash('sha256');
  if (typeof body === 'string') hash.update(body, 'utf8');
  else hash.update(body);
  return hash.digest('hex');
}

export interface CanonicalPartnerRequestInput {
  partnerId: string;
  keyId: string;
  method: string;
  /** The request path as sent; anything from the first `?` on is dropped, percent-encoding is left untouched. */
  path: string;
  /** `x-timestamp` exactly as sent (epoch milliseconds, decimal). */
  timestamp: string;
  requestId: string;
  body: string | Uint8Array;
}

/** Path up to (not including) the first `?`. No other normalisation. */
export function canonicalPath(path: string): string {
  const query = path.indexOf('?');
  return query === -1 ? path : path.slice(0, query);
}

const LINE_BREAK = /[\r\n]/;

/**
 * The exact text signed: partner id, key id, upper-cased method, path, timestamp, request id and body hash,
 * joined by `\n`, no trailing newline. Throws when a field contains a line break (it would make the text ambiguous).
 */
export function canonicalPartnerRequest(input: CanonicalPartnerRequestInput): string {
  const fields = [
    input.partnerId,
    input.keyId,
    input.method.toUpperCase(),
    canonicalPath(input.path),
    input.timestamp,
    input.requestId,
  ];
  if (fields.some((field) => LINE_BREAK.test(field))) {
    throw new TypeError('canonical request fields must not contain line breaks');
  }
  return [...fields, sha256Hex(input.body)].join('\n');
}

export interface SignRequestInput {
  /** PKCS#8 PEM of the partner's Ed25519 private key. */
  privateKeyPem: string;
  partnerId: string;
  keyId: string;
  method: string;
  path: string;
  body: string | Uint8Array;
  /** Epoch milliseconds; defaults to `Date.now()`. */
  now?: number;
  /** Defaults to a fresh UUID v4. Use a new one per request, including each retry. */
  requestId?: string;
}

/** Sign a Partner API request; returns the five headers to send with it. */
export function signRequest(input: SignRequestInput): Record<PartnerHeader, string> {
  const now = input.now ?? Date.now();
  if (!Number.isSafeInteger(now) || now < 0) throw new RangeError('now must be a non-negative integer (epoch ms)');
  const timestamp = String(now);
  const requestId = input.requestId ?? randomUUID();
  const canonical = canonicalPartnerRequest({
    partnerId: input.partnerId,
    keyId: input.keyId,
    method: input.method,
    path: input.path,
    timestamp,
    requestId,
    body: input.body,
  });
  const key = createPrivateKey(input.privateKeyPem);
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('signing v1 requires an Ed25519 private key');
  const signature = sign(null, Buffer.from(canonical, 'utf8'), key).toString('base64');
  return {
    [PartnerHeaders.partnerId]: input.partnerId,
    [PartnerHeaders.keyId]: input.keyId,
    [PartnerHeaders.timestamp]: timestamp,
    [PartnerHeaders.requestId]: requestId,
    [PartnerHeaders.signature]: signature,
  };
}
