import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  isPlaySignatureValid,
  loadPartnerConfig,
  unlockTransactionId,
  verifyPlayReceipt,
  verifyReceipt,
  type DeploymentPolicy,
  type PartnerConfig,
  type ReceiptEnvironment,
} from '../../src/index';
import {
  buildOriginalJson,
  generatePlayKeyPair,
  PAYMENT_REF,
  PLAY_PACKAGE,
  PLAY_PRODUCT,
  playReceipt,
  signPlay,
  type PlayPurchaseFields,
} from '../fixtures/gen-play';

const keys = generatePlayKeyPair();
const otherKeys = generatePlayKeyPair();

function config(environments: ReceiptEnvironment[] = ['production', 'sandbox', 'test']): PartnerConfig {
  return loadPartnerConfig(
    {
      partner_id: 'demo-partner',
      apps: {
        android: {
          package_name: PLAY_PACKAGE,
          product_ids: [PLAY_PRODUCT, 'snap4id.photo.premium'],
          play_public_key: keys.publicKeyBase64,
        },
      },
      allowed_environments: environments,
    },
    'demo-partner',
    'test',
  );
}

const CONFIG = config();
const verify = (receipt: Parameters<typeof verifyPlayReceipt>[0], ref = PAYMENT_REF, cfg = CONFIG) =>
  verifyPlayReceipt(receipt, ref, cfg);
const codeOf = (overrides: PlayPurchaseFields) => {
  const result = verify(playReceipt(keys.privateKey, overrides));
  return result.ok ? 'ok' : result.code;
};

describe('verifyPlayReceipt: valid purchase', () => {
  it('answers the verified purchase', () => {
    expect(verify(playReceipt(keys.privateKey))).toEqual({
      ok: true,
      purchase: {
        platform: 'android',
        productId: PLAY_PRODUCT,
        transactionId: 'GPA.3345-1234-5678-90123',
        environment: 'production',
        bindingToken: PAYMENT_REF,
      },
    });
  });

  it('accepts a single-entry productIds list, an upper-case profile id and unknown extra fields', () => {
    const result = verify(
      playReceipt(keys.privateKey, {
        productId: undefined,
        productIds: ['snap4id.photo.premium'],
        obfuscatedProfileId: PAYMENT_REF.toUpperCase(),
        developerPayload: '',
      }),
    );
    expect(result).toMatchObject({ ok: true, purchase: { productId: 'snap4id.photo.premium' } });
  });

  it('verifies non-ASCII purchase data over its UTF-8 bytes', () => {
    expect(codeOf({ orderId: 'GPA.1', note: 'zażółć 写真 📷' })).toBe('ok');
  });
});

describe('verifyPlayReceipt: signature (invalid_receipt)', () => {
  const good = playReceipt(keys.privateKey);

  it('refuses a signature by another key', () => {
    expect(verify(playReceipt(otherKeys.privateKey))).toEqual({ ok: false, code: 'invalid_receipt' });
  });

  it('refuses one changed byte of originalJson', () => {
    const tampered = good.originalJson.replace('"purchaseState":0', '"purchaseState":0 ');
    expect(tampered).not.toBe(good.originalJson);
    expect(verify({ ...good, originalJson: tampered })).toEqual({ ok: false, code: 'invalid_receipt' });
    // A same-length change too: the order id's last digit.
    const flipped = good.originalJson.replace('90123"', '90124"');
    expect(flipped.length).toBe(good.originalJson.length);
    expect(verify({ ...good, originalJson: flipped })).toEqual({ ok: false, code: 'invalid_receipt' });
  });

  it('refuses re-serialised JSON (same data, other bytes)', () => {
    const pretty = JSON.stringify(JSON.parse(good.originalJson), null, 2);
    expect(JSON.parse(pretty)).toEqual(JSON.parse(good.originalJson));
    expect(verify({ ...good, originalJson: pretty })).toEqual({ ok: false, code: 'invalid_receipt' });
  });

  it('checks the signature before reading the data: a tampered binding is invalid_receipt, not binding_mismatch', () => {
    const json = good.originalJson.replace(PAYMENT_REF, '11111111-2222-4333-8444-555555555555');
    expect(verify({ ...good, originalJson: json })).toEqual({ ok: false, code: 'invalid_receipt' });
  });

  it.each([
    ['empty', ''],
    ['not base64', '!!!!'],
    ['unpadded', good.signature.replace(/=+$/, '')],
    ['with whitespace', good.signature.slice(0, 10) + '\n' + good.signature.slice(10)],
    ['truncated', good.signature.slice(0, 40)],
    ['base64 of something else', Buffer.from('hello').toString('base64')],
  ])('refuses a bad base64 signature (%s)', (_name, signature) => {
    expect(verify({ ...good, signature })).toEqual({ ok: false, code: 'invalid_receipt' });
  });

  it('refuses a SHA-256 signature (only SHA1withRSA is Play)', () => {
    const signature = sign('RSA-SHA256', Buffer.from(good.originalJson), keys.privateKey).toString('base64');
    expect(verify({ ...good, signature })).toEqual({ ok: false, code: 'invalid_receipt' });
  });

  it('refuses every receipt for a partner without an Android app', () => {
    const iosOnly = loadPartnerConfig(
      {
        partner_id: 'demo-partner',
        apps: { ios: { bundle_id: 'pl.example.partner', product_ids: [PLAY_PRODUCT] } },
        allowed_environments: ['production'],
      },
      'demo-partner',
      'test',
    );
    expect(verify(good, PAYMENT_REF, iosOnly)).toEqual({ ok: false, code: 'invalid_receipt' });
  });

  it('isPlaySignatureValid refuses a non-RSA key without throwing', () => {
    const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    expect(isPlaySignatureValid(good.originalJson, good.signature, ec.publicKey)).toBe(false);
    expect(isPlaySignatureValid(good.originalJson, good.signature, keys.publicKey)).toBe(true);
  });

  it('refuses signed data that is not a Play purchase', () => {
    for (const originalJson of ['not json', '[]', '{"orderId":"GPA.1"}', buildOriginalJson({ productIds: [] })]) {
      const receipt = { kind: 'play' as const, originalJson, signature: signPlay(originalJson, keys.privateKey) };
      expect(verify(receipt)).toEqual({ ok: false, code: 'invalid_receipt' });
    }
  });
});

describe('verifyPlayReceipt: checks in order', () => {
  it('package name → invalid_receipt (other or absent)', () => {
    expect(codeOf({ packageName: 'pl.example.other' })).toBe('invalid_receipt');
    expect(codeOf({ packageName: undefined })).toBe('invalid_receipt');
  });

  it.each([[1], [2], [undefined]])('purchaseState %s → invalid_receipt', (purchaseState) => {
    expect(codeOf({ purchaseState })).toBe('invalid_receipt');
  });

  it('product → unknown_product', () => {
    expect(codeOf({ productId: 'snap4id.photo.other' })).toBe('unknown_product');
  });

  it('a multi-product purchase → invalid_receipt (one product per payment ref)', () => {
    expect(codeOf({ productId: undefined, productIds: [PLAY_PRODUCT, 'snap4id.photo.premium'] })).toBe(
      'invalid_receipt',
    );
  });

  it('profile id mismatch / absent / empty → binding_mismatch', () => {
    expect(codeOf({ obfuscatedProfileId: '11111111-2222-4333-8444-555555555555' })).toBe('binding_mismatch');
    expect(codeOf({ obfuscatedProfileId: undefined })).toBe('binding_mismatch');
    expect(codeOf({ obfuscatedProfileId: '' })).toBe('binding_mismatch');
  });

  it('order: package before state before product before binding before transaction id before environment', () => {
    const all = {
      packageName: 'pl.example.other',
      purchaseState: 1,
      productId: 'x.other',
      obfuscatedProfileId: undefined,
      orderId: 'bad\nid',
      purchaseType: 7.5,
    };
    expect(codeOf(all)).toBe('invalid_receipt');
    expect(codeOf({ ...all, packageName: PLAY_PACKAGE })).toBe('invalid_receipt');
    expect(codeOf({ ...all, packageName: PLAY_PACKAGE, purchaseState: 0 })).toBe('unknown_product');
    expect(codeOf({ ...all, packageName: PLAY_PACKAGE, purchaseState: 0, productId: PLAY_PRODUCT })).toBe(
      'binding_mismatch',
    );
    const bound = { ...all, packageName: PLAY_PACKAGE, purchaseState: 0, productId: PLAY_PRODUCT };
    expect(codeOf({ ...bound, obfuscatedProfileId: PAYMENT_REF })).toBe('invalid_receipt'); // transaction id
    expect(codeOf({ ...bound, obfuscatedProfileId: PAYMENT_REF, orderId: 'GPA.1' })).toBe('invalid_receipt'); // env
  });
});

describe('verifyPlayReceipt: environment', () => {
  const envOf = (overrides: PlayPurchaseFields) => {
    const result = verify(playReceipt(keys.privateKey, overrides));
    return result.ok ? result.purchase.environment : result.code;
  };

  it('purchaseType 0 (licence tester) → sandbox', () => expect(envOf({ purchaseType: 0 })).toBe('sandbox'));
  it('purchaseType 1 (promo) → production', () => expect(envOf({ purchaseType: 1 })).toBe('production'));
  it('purchaseType absent → production', () => expect(envOf({ purchaseType: undefined })).toBe('production'));
  it('purchaseType not an integer → invalid_receipt', () => {
    expect(envOf({ purchaseType: 0.5 })).toBe('invalid_receipt');
    expect(envOf({ purchaseType: '0' as unknown as number })).toBe('invalid_receipt');
  });
});

describe('transaction id (unlockTransactionId)', () => {
  const txOf = (overrides: PlayPurchaseFields) => {
    const result = verify(playReceipt(keys.privateKey, overrides));
    return result.ok ? result.purchase.transactionId : result.code;
  };

  it('uses orderId when present', () => expect(txOf({})).toBe('GPA.3345-1234-5678-90123'));

  it('no orderId (or an empty one) → the purchase token', () => {
    expect(txOf({ orderId: undefined, purchaseToken: 'short-token' })).toBe('short-token');
    expect(txOf({ orderId: '', purchaseToken: 'short-token' })).toBe('short-token');
  });

  it('a 128-character token is kept as is', () => {
    const token = 't'.repeat(128);
    expect(txOf({ orderId: undefined, purchaseToken: token })).toBe(token);
  });

  it('a 200-character token → pt-sha256: + 64 lower-case hex', () => {
    const token = 'abcdefghij'.repeat(20);
    const id = txOf({ orderId: undefined, purchaseToken: token });
    expect(id).toBe('pt-sha256:' + createHash('sha256').update(token).digest('hex'));
    expect(id).toMatch(/^pt-sha256:[0-9a-f]{64}$/);
    expect((id as string).length).toBe(74);
  });

  it('a token with non-printable characters is digested too; an invalid order id refuses the receipt', () => {
    expect(unlockTransactionId({ purchaseToken: 'a\nb' })).toMatch(/^pt-sha256:[0-9a-f]{64}$/);
    expect(txOf({ orderId: 'GPA.' + '1'.repeat(200) })).toBe('invalid_receipt');
    expect(txOf({ orderId: 'GPA.1\u0000' })).toBe('invalid_receipt');
  });

  it('is deterministic and matches the partner-backend reading of a decoded purchase', () => {
    const token = 'x'.repeat(300);
    expect(unlockTransactionId({ purchaseToken: token })).toBe(unlockTransactionId({ purchaseToken: token }));
    expect(unlockTransactionId({ orderId: undefined, purchaseToken: token })).not.toBe(
      unlockTransactionId({ purchaseToken: token + 'y' }),
    );
    expect(unlockTransactionId({ purchaseToken: '' })).toBeNull();
  });
});

describe('verifyReceipt with a Play receipt: environment allowance', () => {
  const TEST: DeploymentPolicy = { deployment: 'test', acceptTestReceipts: true };
  const PROD: DeploymentPolicy = { deployment: 'production', acceptTestReceipts: false };
  const now = () => new Date('2026-11-25T12:00:00Z');
  const request = (overrides: PlayPurchaseFields = {}) => ({
    payment_ref: PAYMENT_REF,
    receipt: playReceipt(keys.privateKey, overrides),
  });

  it('answers the purchase when the environment is allowed', async () => {
    await expect(verifyReceipt(request(), { config: CONFIG, policy: PROD, now })).resolves.toMatchObject({
      ok: true,
      purchase: { platform: 'android', environment: 'production' },
    });
  });

  it('licence-tester purchase: allowed in a test deployment listing sandbox, refused otherwise', async () => {
    const sandbox = request({ purchaseType: 0 });
    await expect(verifyReceipt(sandbox, { config: CONFIG, policy: TEST, now })).resolves.toMatchObject({ ok: true });
    await expect(verifyReceipt(sandbox, { config: config(['production']), policy: TEST, now })).resolves.toEqual({
      ok: false,
      code: 'environment_not_allowed',
    });
    await expect(verifyReceipt(sandbox, { config: CONFIG, policy: PROD, now })).resolves.toEqual({
      ok: false,
      code: 'environment_not_allowed',
    });
    const window = { ...config(['production']), sandbox_in_prod_until: '2026-12-01T00:00:00Z' };
    await expect(verifyReceipt(sandbox, { config: window, policy: PROD, now })).resolves.toMatchObject({ ok: true });
  });

  it('environment is the last check: a refused receipt is not environment_not_allowed', async () => {
    await expect(
      verifyReceipt(request({ purchaseType: 0, productId: 'x.other' }), { config: CONFIG, policy: PROD, now }),
    ).resolves.toEqual({ ok: false, code: 'unknown_product' });
  });

  it('wrong key through verifyReceipt → invalid_receipt', async () => {
    await expect(
      verifyReceipt(
        { payment_ref: PAYMENT_REF, receipt: playReceipt(otherKeys.privateKey) },
        { config: CONFIG, policy: PROD, now },
      ),
    ).resolves.toEqual({ ok: false, code: 'invalid_receipt' });
  });
});
