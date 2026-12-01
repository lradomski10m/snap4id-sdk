/**
 * Compact JWS (RFC 7515) as StoreKit 2 signs transactions: `base64url(header).base64url(payload).base64url(sig)`,
 * header `{ alg: 'ES256', x5c: [...] }`. Parsing reads the header only; the payload stays opaque bytes until the
 * signature over `header.payload` has been verified.
 */
import { verify as verifySignature, type KeyObject } from 'node:crypto';

export interface CompactJws {
  /** The protected header, as signed. */
  readonly header: Readonly<Record<string, unknown>>;
  /** `x5c` as given: base64 (not base64url) DER certificates, leaf first. Empty when the header has none. */
  readonly x5c: readonly string[];
  /** The ASCII bytes the signature covers: `<header segment>.<payload segment>`. */
  readonly signingInput: Buffer;
  /** The decoded payload bytes: not yet authenticated. */
  readonly payload: Buffer;
  /** The decoded signature bytes. */
  readonly signature: Buffer;
}

/** Unpadded base64url (RFC 7515 §2): no `=`, no `+` / `/`, no whitespace. */
const BASE64URL = /^[A-Za-z0-9_-]*$/;
/** Padded standard base64 as `x5c` uses (RFC 7515 §4.1.6). `Buffer.from(…, 'base64')` silently skips anything else. */
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Decodes an unpadded base64url segment; null when it is not one (a length of 1 mod 4 cannot be valid). */
function decodeSegment(segment: string): Buffer | null {
  if (!BASE64URL.test(segment) || segment.length % 4 === 1) return null;
  const bytes = Buffer.from(segment, 'base64url');
  // Reject non-canonical trailing bits: re-encoding must give the same text.
  return bytes.toString('base64url') === segment ? bytes : null;
}

/** Decodes a standard-base64 DER certificate from `x5c`; null when it is not strict base64. */
export function decodeX5cEntry(entry: unknown): Buffer | null {
  if (typeof entry !== 'string' || entry.length === 0 || !BASE64.test(entry)) return null;
  return Buffer.from(entry, 'base64');
}

/**
 * Parses a compact JWS. Null when it is not three well-formed segments with a JSON-object header, a non-empty
 * payload and a non-empty signature, when `x5c` is present but not an array of strings, or when the header declares
 * critical extensions (`crit`), which this verifier implements none of.
 */
export function parseCompactJws(jws: unknown): CompactJws | null {
  if (typeof jws !== 'string') return null;
  const segments = jws.split('.');
  if (segments.length !== 3) return null;
  const [headerSegment, payloadSegment, signatureSegment] = segments as [string, string, string];
  const headerBytes = decodeSegment(headerSegment);
  const payload = decodeSegment(payloadSegment);
  const signature = decodeSegment(signatureSegment);
  if (!headerBytes || !payload || !signature || payload.length === 0 || signature.length === 0) return null;

  let header: unknown;
  try {
    header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(headerBytes));
  } catch {
    return null;
  }
  if (typeof header !== 'object' || header === null || Array.isArray(header)) return null;
  const fields = header as Record<string, unknown>;
  if (Object.hasOwn(fields, 'crit')) return null;
  const x5c = fields.x5c;
  if (x5c !== undefined && (!Array.isArray(x5c) || !x5c.every((entry) => typeof entry === 'string'))) return null;

  return {
    header: fields,
    x5c: (x5c as string[] | undefined) ?? [],
    signingInput: Buffer.from(`${headerSegment}.${payloadSegment}`, 'ascii'),
    payload,
    signature,
  };
}

/** ES256 (ECDSA P-256 + SHA-256, raw `r || s` signature) only. */
export const JWS_ALGORITHM = 'ES256';

/**
 * Verifies an ES256 signature with a P-256 public key. False, never a throw, for any other key type or curve, a
 * signature that is not exactly 64 bytes, or a mismatch.
 */
export function verifyEs256(jws: CompactJws, key: KeyObject): boolean {
  if (jws.header.alg !== JWS_ALGORITHM) return false;
  if (key.type !== 'public' || key.asymmetricKeyType !== 'ec') return false;
  if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return false;
  if (jws.signature.length !== 64) return false;
  try {
    return verifySignature('sha256', jws.signingInput, { key, dsaEncoding: 'ieee-p1363' }, jws.signature);
  } catch {
    return false;
  }
}

/** Decodes the payload as a UTF-8 JSON object. Call only after the signature verified. Null otherwise. */
export function decodeJsonPayload(jws: CompactJws): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(jws.payload));
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
