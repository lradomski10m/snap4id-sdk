import { createHash, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_CLOCK_SKEW_MS,
  NONCE_WINDOW_MS,
  PartnerHeaders,
  VerifyReason,
  canonicalPartnerRequest,
  createMemoryNonceStore,
  signRequest,
  verifyRequest,
  type KeyLookup,
  type NonceStore,
  type PartnerKey,
  type VerifyRequestInput,
} from '../src/node';

const pair = () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };
};

const PARTNER = 'test-verifier';
const KEY_ID = 'test-host-key-1';
const REQUEST_ID = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f';
const PATH = '/api/v1/partner/jobs/eu-3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f/unlock';
const BODY = JSON.stringify({ platform: 'test', transaction_id: 't-1', payment_ref: REQUEST_ID });
const NOW = 1_800_000_000_000;
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const keys = pair();
const activeKey: PartnerKey = {
  partnerId: PARTNER,
  publicKeyPem: keys.publicKeyPem,
  status: 'active',
  label: 'partner',
};
const registry = (lookup: KeyLookup = { partner: 'active', key: activeKey }) => vi.fn(async () => lookup);

const signed = (over: Partial<Parameters<typeof signRequest>[0]> = {}) =>
  signRequest({
    privateKeyPem: keys.privateKeyPem,
    partnerId: PARTNER,
    keyId: KEY_ID,
    method: 'POST',
    path: PATH,
    body: BODY,
    now: NOW,
    requestId: REQUEST_ID,
    ...over,
  });

const check = (over: Partial<VerifyRequestInput> = {}) =>
  verifyRequest({
    headers: signed(),
    method: 'POST',
    path: PATH,
    body: BODY,
    now: NOW,
    keys: registry(),
    nonces: createMemoryNonceStore(),
    ...over,
  });

const reason = async (over: Partial<VerifyRequestInput>) => {
  const result = await check(over);
  return result.ok ? 'ok' : result.reason;
};

describe('canonicalPartnerRequest', () => {
  const base = {
    partnerId: PARTNER,
    keyId: KEY_ID,
    method: 'post',
    path: PATH,
    timestamp: String(NOW),
    requestId: REQUEST_ID,
    body: BODY,
  };

  it('joins the seven lines with \\n, no trailing newline, method upper-cased', () => {
    const digest = createHash('sha256').update(BODY, 'utf8').digest('hex');
    expect(canonicalPartnerRequest(base)).toBe(
      [PARTNER, KEY_ID, 'POST', PATH, String(NOW), REQUEST_ID, digest].join('\n'),
    );
    expect(canonicalPartnerRequest(base).endsWith('\n')).toBe(false);
  });

  it('cuts the path at the first ? and leaves percent-encoding alone', () => {
    const line = (path: string) => canonicalPartnerRequest({ ...base, path }).split('\n')[3];
    expect(line('/api/v1/partner/jobs/a%2Fb?x=1?y=2')).toBe('/api/v1/partner/jobs/a%2Fb');
    expect(line('/api/v1/partner/jobs/a%2fb')).toBe('/api/v1/partner/jobs/a%2fb');
    expect(line('/api/v1/partner/jobs/x/')).toBe('/api/v1/partner/jobs/x/');
  });

  it('hashes the empty body as sha256("") and bytes the same as the UTF-8 string', () => {
    expect(canonicalPartnerRequest({ ...base, body: '' }).split('\n')[6]).toBe(EMPTY_SHA256);
    expect(canonicalPartnerRequest({ ...base, body: new Uint8Array() }).split('\n')[6]).toBe(EMPTY_SHA256);
    const text = '{"name":"Zażółć"}';
    expect(canonicalPartnerRequest({ ...base, body: Buffer.from(text, 'utf8') })).toBe(
      canonicalPartnerRequest({ ...base, body: text }),
    );
  });

  it('refuses a field with a line break', () => {
    expect(() => canonicalPartnerRequest({ ...base, partnerId: 'a\nb' })).toThrow(TypeError);
  });
});

describe('signRequest', () => {
  it('returns the five headers with a fresh UUID v4 request id by default', () => {
    const one = signRequest({
      privateKeyPem: keys.privateKeyPem,
      partnerId: PARTNER,
      keyId: KEY_ID,
      method: 'GET',
      path: PATH,
      body: '',
    });
    const two = signRequest({
      privateKeyPem: keys.privateKeyPem,
      partnerId: PARTNER,
      keyId: KEY_ID,
      method: 'GET',
      path: PATH,
      body: '',
    });
    expect(Object.keys(one).sort()).toEqual(Object.values(PartnerHeaders).sort());
    expect(one[PartnerHeaders.requestId]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(one[PartnerHeaders.requestId]).not.toBe(two[PartnerHeaders.requestId]);
    expect(one[PartnerHeaders.timestamp]).toMatch(/^\d+$/);
  });

  it('is deterministic for fixed inputs (Ed25519)', () => {
    expect(signed()).toEqual(signed());
    expect(signed()[PartnerHeaders.timestamp]).toBe(String(NOW));
  });

  it('refuses a non-Ed25519 key', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
    expect(() => signed({ privateKeyPem: rsa.toString() })).toThrow(TypeError);
  });
});

describe('verifyRequest', () => {
  it('accepts a signed request and reports the key label', async () => {
    expect(await check()).toEqual({ ok: true, partnerId: PARTNER, keyId: KEY_ID, label: 'partner' });
    const verifierKey: PartnerKey = { ...activeKey, label: 'snap4id-verifier' };
    expect(await check({ keys: registry({ partner: 'active', key: verifierKey }) })).toMatchObject({
      ok: true,
      label: 'snap4id-verifier',
    });
  });

  it('accepts a GET without body and a path with a query string', async () => {
    const headers = signed({ method: 'GET', path: `${PATH}?a=1`, body: '' });
    expect((await check({ headers, method: 'get', path: `${PATH}?b=2`, body: '' })).ok).toBe(true);
  });

  it('reads headers case-insensitively and takes the first of a repeated header', async () => {
    const h = signed();
    const mixed = {
      'X-Partner-Id': h['x-partner-id'],
      'X-KEY-ID': [h['x-key-id'], 'other-key'],
      'x-Timestamp': h['x-timestamp'],
      'X-Request-Id': h['x-request-id'],
      'X-Signature': [h['x-signature'], 'AAAA'],
    };
    expect((await check({ headers: mixed })).ok).toBe(true);
  });

  it('missing_headers: any of the five absent or empty', async () => {
    for (const name of Object.values(PartnerHeaders)) {
      const headers: Record<string, string | undefined> = { ...signed() };
      delete headers[name];
      expect(await reason({ headers })).toBe(VerifyReason.missingHeaders);
      expect(await reason({ headers: { ...signed(), [name]: '' } })).toBe(VerifyReason.missingHeaders);
    }
    expect(await reason({ headers: {} })).toBe(VerifyReason.missingHeaders);
  });

  it('malformed_headers: timestamp not an integer, request id not a UUID v4', async () => {
    const h = signed();
    for (const timestamp of ['1.8e12', '-1', '1800000000000.0', ' 1800000000000', 'abc', '12345678901234567']) {
      expect(await reason({ headers: { ...h, 'x-timestamp': timestamp } })).toBe(VerifyReason.malformedHeaders);
    }
    for (const requestId of [
      'not-a-uuid',
      '3f2a9c1e-7b4d-1e8a-9c2f-1a2b3c4d5e6f',
      '3f2a9c1e-7b4d-4e8a-7c2f-1a2b3c4d5e6f',
    ]) {
      expect(await reason({ headers: { ...h, 'x-request-id': requestId } })).toBe(VerifyReason.malformedHeaders);
    }
  });

  it('bad_signature, not malformed_headers: a signature not in canonical padded base64', async () => {
    const h = signed();
    const sig = h['x-signature'];
    const keysSpy = registry();
    for (const signature of [
      'not base64!',
      'abc',
      `${sig}=`,
      sig.replace(/=+$/, ''),
      // base64url alphabet, forced: a random signature may contain no '+' or '/' at all.
      `-${sig.replace(/\+/g, '-').replace(/\//g, '_').slice(1)}`,
      ` ${sig}`,
      sig.slice(0, -4),
      Buffer.from(sig, 'base64').toString('hex'),
    ]) {
      expect(await reason({ headers: { ...h, 'x-signature': signature }, keys: keysSpy })).toBe(
        VerifyReason.badSignature,
      );
    }
    // The encoding is checked after the key lookup, like the services' signature step.
    expect(keysSpy).toHaveBeenCalled();
  });

  it('bad_signature: non-zero padding bits (decodes to the same 64 bytes, but is a second spelling)', async () => {
    const h = signed();
    const sig = h['x-signature'];
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const last = sig[85] as string;
    const flipped = alphabet[alphabet.indexOf(last) ^ 1] as string;
    const nonCanonical = `${sig.slice(0, 85)}${flipped}==`;
    expect(Buffer.from(nonCanonical, 'base64').equals(Buffer.from(sig, 'base64'))).toBe(true);
    expect(await reason({ headers: { ...h, 'x-signature': nonCanonical } })).toBe(VerifyReason.badSignature);
  });

  it('bad_signature: a partner id or key id with a line break (no canonical string)', async () => {
    const h = signed();
    expect(await reason({ headers: { ...h, 'x-key-id': `${KEY_ID}\nx` } })).toBe(VerifyReason.badSignature);
    const foreignPartner = `${PARTNER}\r`;
    expect(
      await reason({
        headers: { ...h, 'x-partner-id': foreignPartner },
        keys: registry({ partner: 'active', key: { ...activeKey, partnerId: foreignPartner } }),
      }),
    ).toBe(VerifyReason.badSignature);
  });

  it('malformed beats unknown partner (headers are checked before any lookup)', async () => {
    const keysSpy = registry({ partner: 'unknown' });
    expect(await reason({ headers: { ...signed(), 'x-timestamp': 'x' }, keys: keysSpy })).toBe(
      VerifyReason.malformedHeaders,
    );
    expect(keysSpy).not.toHaveBeenCalled();
  });

  it('unknown_partner, partner_inactive', async () => {
    expect(await reason({ keys: registry({ partner: 'unknown' }) })).toBe(VerifyReason.unknownPartner);
    expect(await reason({ keys: registry({ partner: 'inactive' }) })).toBe(VerifyReason.partnerInactive);
  });

  it('unknown_key: no key, or a key registered for another partner', async () => {
    expect(await reason({ keys: registry({ partner: 'active' }) })).toBe(VerifyReason.unknownKey);
    const foreign: PartnerKey = { ...activeKey, partnerId: 'other-partner' };
    expect(await reason({ keys: registry({ partner: 'active', key: foreign }) })).toBe(VerifyReason.unknownKey);
  });

  it('key_revoked', async () => {
    expect(await reason({ keys: registry({ partner: 'active', key: { ...activeKey, status: 'revoked' } }) })).toBe(
      VerifyReason.keyRevoked,
    );
  });

  it('a revoked key is reported before skew, and an unknown key before skew', async () => {
    const late = NOW + MAX_CLOCK_SKEW_MS + 1;
    expect(
      await reason({ now: late, keys: registry({ partner: 'active', key: { ...activeKey, status: 'revoked' } }) }),
    ).toBe(VerifyReason.keyRevoked);
    expect(await reason({ now: late, keys: registry({ partner: 'active' }) })).toBe(VerifyReason.unknownKey);
  });

  it('timestamp_skew: ±300 000 ms accepted, ±300 001 ms rejected', async () => {
    expect(await reason({ now: NOW + MAX_CLOCK_SKEW_MS })).toBe('ok');
    expect(await reason({ now: NOW - MAX_CLOCK_SKEW_MS })).toBe('ok');
    expect(await reason({ now: NOW + MAX_CLOCK_SKEW_MS + 1 })).toBe(VerifyReason.timestampSkew);
    expect(await reason({ now: NOW - MAX_CLOCK_SKEW_MS - 1 })).toBe(VerifyReason.timestampSkew);
  });

  it('skew is checked before the signature', async () => {
    const headers = { ...signed(), 'x-signature': signed({ body: 'other' })['x-signature'] };
    expect(await reason({ headers, now: NOW + MAX_CLOCK_SKEW_MS + 1 })).toBe(VerifyReason.timestampSkew);
  });

  it('bad_signature: tampered body, path, method, request id, key id, timestamp (within the window)', async () => {
    const h = signed();
    expect(await reason({ body: BODY.replace('t-1', 't-2') })).toBe(VerifyReason.badSignature);
    expect(await reason({ body: '' })).toBe(VerifyReason.badSignature);
    expect(await reason({ path: PATH.replace('/unlock', '') })).toBe(VerifyReason.badSignature);
    expect(await reason({ path: PATH.replace('jobs/', 'jobs%2F') })).toBe(VerifyReason.badSignature);
    expect(await reason({ method: 'PUT' })).toBe(VerifyReason.badSignature);
    expect(await reason({ headers: { ...h, 'x-request-id': '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e60' } })).toBe(
      VerifyReason.badSignature,
    );
    expect(await reason({ headers: { ...h, 'x-key-id': 'test-host-key-2' } })).toBe(VerifyReason.badSignature);
    expect(await reason({ headers: { ...h, 'x-timestamp': String(NOW + 1) } })).toBe(VerifyReason.badSignature);
  });

  it('bad_signature: another key, an unparsable key, a non-Ed25519 key, a wrong-length signature', async () => {
    const other: PartnerKey = { ...activeKey, publicKeyPem: pair().publicKeyPem };
    expect(await reason({ keys: registry({ partner: 'active', key: other }) })).toBe(VerifyReason.badSignature);
    const garbage: PartnerKey = { ...activeKey, publicKeyPem: 'not a key' };
    expect(await reason({ keys: registry({ partner: 'active', key: garbage }) })).toBe(VerifyReason.badSignature);
    const rsaPem = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .publicKey.export({ type: 'spki', format: 'pem' })
      .toString();
    const rsa: PartnerKey = { ...activeKey, publicKeyPem: rsaPem };
    expect(await reason({ keys: registry({ partner: 'active', key: rsa }) })).toBe(VerifyReason.badSignature);
    expect(await reason({ headers: { ...signed(), 'x-signature': 'AAAA' } })).toBe(VerifyReason.badSignature);
  });

  it('a request that fails before or at the signature never touches the nonce store', async () => {
    const consume = vi.fn(async () => true);
    const nonces: NonceStore = { consume };
    await check({ nonces, body: 'tampered' });
    await check({ nonces, headers: {} });
    await check({ nonces, now: NOW + MAX_CLOCK_SKEW_MS + 1 });
    await check({ nonces, keys: registry({ partner: 'unknown' }) });
    expect(consume).not.toHaveBeenCalled();
    await check({ nonces });
    expect(consume).toHaveBeenCalledWith(PARTNER, REQUEST_ID, NOW);
  });

  it('nonce_replay: second use within 10 min; accepted again once the window has passed', async () => {
    const nonces = createMemoryNonceStore();
    expect(await reason({ nonces })).toBe('ok');
    expect(await reason({ nonces, now: NOW + 1 })).toBe(VerifyReason.nonceReplay);
    // A replay with a fresh signature over the same request id is still a replay.
    const resigned = signed({ now: NOW + 60_000 });
    expect(await reason({ nonces, headers: resigned, now: NOW + 60_000 })).toBe(VerifyReason.nonceReplay);
    // After the window the id is fresh again (the request must be re-signed to pass the skew check).
    const later = NOW + NONCE_WINDOW_MS;
    expect(await reason({ nonces, headers: signed({ now: later }), now: later })).toBe('ok');
  });

  it('nonces are per partner', async () => {
    const nonces = createMemoryNonceStore();
    expect(await nonces.consume('a', REQUEST_ID, NOW)).toBe(true);
    expect(await nonces.consume('b', REQUEST_ID, NOW)).toBe(true);
    expect(await nonces.consume('a', REQUEST_ID, NOW)).toBe(false);
  });

  it('propagates a key lookup error (the receiver answers 503, not 401)', async () => {
    const keysFail = vi.fn(async (): Promise<KeyLookup> => {
      throw new Error('firestore down');
    });
    await expect(check({ keys: keysFail })).rejects.toThrow('firestore down');
  });
});

describe('createMemoryNonceStore', () => {
  it('honours a custom window and evicts expired entries', async () => {
    const store = createMemoryNonceStore({ windowMs: 1_000 });
    expect(await store.consume('p', 'r1', 0)).toBe(true);
    expect(await store.consume('p', 'r1', 999)).toBe(false);
    expect(await store.consume('p', 'r1', 1_000)).toBe(true);
    expect(await store.consume('p', 'r1', 1_500)).toBe(false);
  });

  it('does not confuse ids that only differ by where the separator falls', async () => {
    const store = createMemoryNonceStore();
    expect(await store.consume('a:b', 'c', NOW)).toBe(true);
    expect(await store.consume('a', 'b:c', NOW)).toBe(true);
  });

  it('rejects a non-positive window', () => {
    expect(() => createMemoryNonceStore({ windowMs: 0 })).toThrow(RangeError);
  });
});
