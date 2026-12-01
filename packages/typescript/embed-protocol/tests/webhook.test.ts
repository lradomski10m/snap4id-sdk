import { createHash, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  WEBHOOK_MAX_SKEW_MS,
  WebhookHeaders,
  WebhookVerifyReason,
  canonicalWebhook,
  signWebhook,
  verifyWebhook,
  type VerifyWebhookInput,
  type WebhookKeysResponse,
} from '../src/node';

const pair = () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };
};

const KEY_ID = 'whk-test-1';
const OTHER_KEY_ID = 'whk-test-2';
const NOW = 1_800_000_000_000;
const BODY = JSON.stringify({
  event_id: '3b494732-257b-5290-bd93-33a64be78a6f',
  type: 'job.paid',
  job_id: 'eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42',
  payment_ref: '3b241101-e2bb-4255-8caf-4136c566a962',
  order_code: '7SNSNA',
  paid_at: '2026-11-24T10:15:30.123Z',
});

const key1 = pair();
const key2 = pair();
const keySet: WebhookKeysResponse = {
  keys: [
    { key_id: KEY_ID, alg: 'ed25519', public_key_pem: key1.publicKeyPem },
    { key_id: OTHER_KEY_ID, alg: 'ed25519', public_key_pem: key2.publicKeyPem },
  ],
};

const signed = (over: Partial<Parameters<typeof signWebhook>[0]> = {}) =>
  signWebhook({ privateKeyPem: key1.privateKeyPem, keyId: KEY_ID, body: BODY, now: NOW, ...over });

const check = (over: Partial<VerifyWebhookInput> = {}) =>
  verifyWebhook({ headers: signed(), body: BODY, keys: keySet, now: NOW, ...over });

const reason = async (over: Partial<VerifyWebhookInput>) => {
  const result = await check(over);
  return result.ok ? 'ok' : result.reason;
};

const withHeader = (name: string, value: string | undefined) => {
  const headers: Record<string, string | undefined> = { ...signed() };
  headers[name] = value;
  return headers;
};

describe('canonicalWebhook', () => {
  it('is key id, timestamp and the hex SHA-256 of the raw body, no trailing newline', () => {
    const hash = createHash('sha256').update(BODY, 'utf8').digest('hex');
    expect(canonicalWebhook({ keyId: KEY_ID, timestamp: String(NOW), body: BODY })).toBe(`${KEY_ID}\n${NOW}\n${hash}`);
  });

  it('hashes a string as UTF-8, identical to its bytes', () => {
    const body = '{"x":"zażółć"}';
    expect(canonicalWebhook({ keyId: KEY_ID, timestamp: '1', body })).toBe(
      canonicalWebhook({ keyId: KEY_ID, timestamp: '1', body: new TextEncoder().encode(body) }),
    );
  });

  it('uses the timestamp verbatim', () => {
    expect(canonicalWebhook({ keyId: KEY_ID, timestamp: '0123', body: '' }).split('\n')[1]).toBe('0123');
  });

  it('rejects line breaks in fields', () => {
    expect(() => canonicalWebhook({ keyId: `${KEY_ID}\n`, timestamp: '1', body: '' })).toThrow(TypeError);
    expect(() => canonicalWebhook({ keyId: KEY_ID, timestamp: '1\r', body: '' })).toThrow(TypeError);
  });
});

describe('signWebhook', () => {
  it('returns the three headers with an epoch-ms timestamp and a canonical base64 signature', () => {
    const headers = signed();
    expect(Object.keys(headers).sort()).toEqual(Object.values(WebhookHeaders).sort());
    expect(headers[WebhookHeaders.keyId]).toBe(KEY_ID);
    expect(headers[WebhookHeaders.timestamp]).toBe(String(NOW));
    expect(headers[WebhookHeaders.signature]).toMatch(/^[A-Za-z0-9+/]{86}==$/);
  });

  it('is deterministic (Ed25519) and a retry differs only by timestamp and signature', () => {
    expect(signed()).toEqual(signed());
    const retry = signed({ now: NOW + 600_000 });
    expect(retry[WebhookHeaders.keyId]).toBe(KEY_ID);
    expect(retry[WebhookHeaders.signature]).not.toBe(signed()[WebhookHeaders.signature]);
  });

  it('refuses a non-Ed25519 key, a malformed key id and a bad clock', () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const ecPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    expect(() => signed({ privateKeyPem: ecPem })).toThrow(TypeError);
    expect(() => signed({ keyId: 'Key 1' })).toThrow(TypeError);
    expect(() => signed({ now: -1 })).toThrow(RangeError);
    expect(() => signed({ now: 1.5 })).toThrow(RangeError);
  });
});

describe('verifyWebhook', () => {
  it('accepts its own signature (string body, byte body, either key of a rotation set)', async () => {
    expect(await check()).toEqual({ ok: true, keyId: KEY_ID });
    expect(await check({ body: Buffer.from(BODY, 'utf8') })).toEqual({ ok: true, keyId: KEY_ID });
    const rotated = signed({ privateKeyPem: key2.privateKeyPem, keyId: OTHER_KEY_ID });
    expect(await check({ headers: rotated })).toEqual({ ok: true, keyId: OTHER_KEY_ID });
  });

  it('accepts a key list, a key-set response or a (sync or async) resolver', async () => {
    expect(await reason({ keys: keySet.keys })).toBe('ok');
    expect(await reason({ keys: (id) => (id === KEY_ID ? key1.publicKeyPem : undefined) })).toBe('ok');
    const resolver = vi.fn(async (id: string) => (id === KEY_ID ? key1.publicKeyPem : undefined));
    expect(await reason({ keys: resolver })).toBe('ok');
    expect(resolver).toHaveBeenCalledWith(KEY_ID);
  });

  it('reads headers case-insensitively and takes the first of a repeated header', async () => {
    const h = signed();
    const mixed = {
      'X-Snap4ID-Key-Id': h[WebhookHeaders.keyId],
      'X-Timestamp': [h[WebhookHeaders.timestamp], '1'],
      'X-SIGNATURE': h[WebhookHeaders.signature],
    };
    expect(await reason({ headers: mixed })).toBe('ok');
  });

  describe('missing_headers', () => {
    it.each(Object.values(WebhookHeaders))('%s absent or empty', async (name) => {
      expect(await reason({ headers: withHeader(name, undefined) })).toBe(WebhookVerifyReason.missingHeaders);
      expect(await reason({ headers: withHeader(name, '') })).toBe(WebhookVerifyReason.missingHeaders);
    });

    it('comes before every other check', async () => {
      const keys = vi.fn(() => undefined);
      expect(await reason({ headers: { [WebhookHeaders.keyId]: 'Bad Id' }, keys })).toBe('missing_headers');
      expect(keys).not.toHaveBeenCalled();
    });
  });

  describe('malformed_headers', () => {
    it.each([
      ['key id with a space', WebhookHeaders.keyId, 'whk test'],
      ['key id upper case', WebhookHeaders.keyId, 'WHK-TEST-1'],
      ['key id too short', WebhookHeaders.keyId, 'ab'],
      ['key id with a line break', WebhookHeaders.keyId, `${KEY_ID}\n`],
      ['timestamp in exponent form', WebhookHeaders.timestamp, '1.8e12'],
      ['timestamp negative', WebhookHeaders.timestamp, '-1800000000000'],
      ['timestamp with a fraction', WebhookHeaders.timestamp, `${NOW}.0`],
      ['timestamp too long', WebhookHeaders.timestamp, '12345678901234567'],
      ['timestamp ISO', WebhookHeaders.timestamp, '2026-11-24T10:15:30Z'],
    ])('%s', async (_name, header, value) => {
      const keys = vi.fn(() => key1.publicKeyPem);
      expect(await reason({ headers: withHeader(header, value), keys })).toBe(WebhookVerifyReason.malformedHeaders);
      expect(keys).not.toHaveBeenCalled();
    });
  });

  it('unknown_key: a key id not in the set', async () => {
    const headers = signed({ keyId: 'whk-test-9' });
    expect(await reason({ headers })).toBe(WebhookVerifyReason.unknownKey);
    expect(await reason({ keys: [] })).toBe(WebhookVerifyReason.unknownKey);
    expect(await reason({ keys: () => undefined })).toBe(WebhookVerifyReason.unknownKey);
  });

  it('unknown_key comes before timestamp_skew', async () => {
    expect(await reason({ keys: [], now: NOW + 10 * WEBHOOK_MAX_SKEW_MS })).toBe(WebhookVerifyReason.unknownKey);
  });

  it('propagates a resolver error (the receiver answers 5xx, the sender retries)', async () => {
    await expect(check({ keys: async () => Promise.reject(new Error('key fetch failed')) })).rejects.toThrow(
      'key fetch failed',
    );
  });

  describe('timestamp_skew (±5 min, inclusive)', () => {
    it.each([
      ['exactly 5 min old', NOW + WEBHOOK_MAX_SKEW_MS, 'ok'],
      ['exactly 5 min ahead', NOW - WEBHOOK_MAX_SKEW_MS, 'ok'],
      ['stale by 1 ms beyond the window', NOW + WEBHOOK_MAX_SKEW_MS + 1, 'timestamp_skew'],
      ['future by 1 ms beyond the window', NOW - WEBHOOK_MAX_SKEW_MS - 1, 'timestamp_skew'],
      ['an hour stale', NOW + 3_600_000, 'timestamp_skew'],
      ['an hour in the future', NOW - 3_600_000, 'timestamp_skew'],
    ])('%s', async (_name, now, expected) => {
      expect(await reason({ now })).toBe(expected);
    });

    it('rejects a timestamp in seconds', async () => {
      const seconds = String(Math.floor(NOW / 1000));
      expect(await reason({ headers: withHeader(WebhookHeaders.timestamp, seconds) })).toBe('timestamp_skew');
    });

    it('honours maxSkewMs and rejects an invalid one', async () => {
      expect(await reason({ now: NOW + 1001, maxSkewMs: 1000 })).toBe('timestamp_skew');
      expect(await reason({ now: NOW + 1000, maxSkewMs: 1000 })).toBe('ok');
      await expect(check({ maxSkewMs: -1 })).rejects.toThrow(RangeError);
      await expect(check({ maxSkewMs: Number.NaN })).rejects.toThrow(RangeError);
    });

    it('defaults now to Date.now()', async () => {
      const headers = signWebhook({ privateKeyPem: key1.privateKeyPem, keyId: KEY_ID, body: BODY });
      expect(await verifyWebhook({ headers, body: BODY, keys: keySet })).toEqual({ ok: true, keyId: KEY_ID });
    });
  });

  describe('bad_signature', () => {
    const sig = signed()[WebhookHeaders.signature];
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    // Flip a padding bit of the last data character: decodes to the same 64 bytes, but is not canonical base64.
    const nonCanonical = `${sig.slice(0, 85)}${B64[B64.indexOf(sig[85] ?? 'A') ^ 1]}==`;

    it.each([
      ['one character of the body changed', BODY.replace('job.paid', 'job.paiD')],
      ['body re-serialised with whitespace', JSON.stringify(JSON.parse(BODY), null, 1)],
      ['body with a trailing newline', `${BODY}\n`],
      ['body keys reordered', JSON.stringify({ type: 'job.paid', ...JSON.parse(BODY) })],
      ['empty body', ''],
    ])('%s', async (_name, body) => {
      expect(await reason({ body })).toBe(WebhookVerifyReason.badSignature);
    });

    it('a body byte flipped', async () => {
      const bytes = Buffer.from(BODY, 'utf8');
      bytes[10] = (bytes[10] ?? 0) ^ 1;
      expect(await reason({ body: bytes })).toBe(WebhookVerifyReason.badSignature);
    });

    it('timestamp changed within the window, or written with a leading zero', async () => {
      expect(await reason({ headers: withHeader(WebhookHeaders.timestamp, String(NOW + 1)) })).toBe('bad_signature');
      expect(await reason({ headers: withHeader(WebhookHeaders.timestamp, `0${NOW}`) })).toBe('bad_signature');
    });

    it('key id swapped to the other known key', async () => {
      expect(await reason({ headers: withHeader(WebhookHeaders.keyId, OTHER_KEY_ID) })).toBe('bad_signature');
    });

    it('signature made by another key', async () => {
      expect(await reason({ headers: signed({ privateKeyPem: key2.privateKeyPem }) })).toBe('bad_signature');
    });

    it('the non-canonical case decodes to the very same bytes', () => {
      expect(Buffer.from(nonCanonical, 'base64').equals(Buffer.from(sig, 'base64'))).toBe(true);
    });

    it.each([
      // Force a base64url-only character: a random signature may contain no '+' or '/' at all,
      // which would make a plain alphabet swap a no-op (flaky).
      ['base64url alphabet', `-${sig.replace(/\+/g, '-').replace(/\//g, '_').slice(1)}`],
      ['unpadded', sig.replace(/=+$/, '')],
      ['truncated', sig.slice(0, 40)],
      ['non-canonical padding bits', nonCanonical],
      ['whitespace inside', `${sig.slice(0, 10)} ${sig.slice(10)}`],
      ['not base64', '!'.repeat(88)],
    ])('signature %s', async (_name, value) => {
      expect(value).not.toBe(sig);
      expect(await reason({ headers: withHeader(WebhookHeaders.signature, value) })).toBe('bad_signature');
    });

    it('an unparsable or non-Ed25519 public key', async () => {
      expect(await reason({ keys: () => 'not a pem' })).toBe('bad_signature');
      const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
      const ecPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
      expect(await reason({ keys: () => ecPem })).toBe('bad_signature');
    });
  });
});
