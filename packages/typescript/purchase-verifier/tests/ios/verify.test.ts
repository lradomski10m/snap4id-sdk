/**
 * App Store verification: chain and signature, payload checks and their order, Xcode path,
 * environment mapping. Runs against the test PKI of `fixtures/gen-ios.ts` passed as `trustAnchors`.
 */
import { generateKeyPairSync } from 'node:crypto';
import type { AppStoreReceipt } from '@snap4id-sdk/embed-protocol';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadPartnerConfig, type PartnerConfig, type ReceiptEnvironment } from '../../src/config/schema';
import { checkAppleChain } from '../../src/ios/chain';
import { certificateExtensionOids, decodeOid } from '../../src/ios/der';
import { parseCompactJws } from '../../src/ios/jws';
import { verifyAppStoreReceipt, type AppStoreVerifyOptions } from '../../src/ios/verify';
import type { DeploymentPolicy } from '../../src/policy/runtime-config';
import { verifyReceipt } from '../../src/verify-receipt';
import {
  BUNDLE_ID,
  createIosFixtures,
  INTERMEDIATE_MARKER_OID,
  LEAF_MARKER_OID,
  PAYMENT_REF,
  PRODUCT_ID,
  SIGNED_DATE,
  type IosFixtures,
  type IosVariant,
  type TransactionOverrides,
} from '../fixtures/gen-ios';

const PLAY_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .publicKey.export({ format: 'der', type: 'spki' })
  .toString('base64');
const TEST: DeploymentPolicy = { deployment: 'test', acceptTestReceipts: true };
const TEST_NO_TEST_RECEIPTS: DeploymentPolicy = { deployment: 'test', acceptTestReceipts: false };
const PRODUCTION: DeploymentPolicy = { deployment: 'production', acceptTestReceipts: false };

function config(allowed: ReceiptEnvironment[] = ['production', 'sandbox', 'xcode', 'test'], ios = true): PartnerConfig {
  return loadPartnerConfig(
    {
      partner_id: 'demo-partner',
      apps: ios
        ? { ios: { bundle_id: BUNDLE_ID, product_ids: [PRODUCT_ID, 'pl.example.host.snap4id.other'] } }
        : {
            android: {
              package_name: 'pl.example.host',
              product_ids: [PRODUCT_ID],
              // Any RSA SPKI: never used here.
              play_public_key: PLAY_KEY,
            },
          },
      allowed_environments: allowed,
    },
    'demo-partner',
    'test config',
  );
}

const receipt = (jws: string): AppStoreReceipt => ({ kind: 'app-store', jws });

let fx: IosFixtures;
let options: (policy?: DeploymentPolicy, cfg?: PartnerConfig) => AppStoreVerifyOptions;
const verify = (jws: string, policy: DeploymentPolicy = TEST, cfg: PartnerConfig = config(), ref = PAYMENT_REF) =>
  verifyAppStoreReceipt(receipt(jws), ref, options(policy, cfg));

beforeAll(async () => {
  fx = await createIosFixtures();
  options = (policy = TEST, cfg = config()) => ({ config: cfg, policy, trustAnchors: fx.anchors });
});

describe('the fixture PKI is what it claims to be', () => {
  it('carries Apple marker OIDs where Apple does', () => {
    expect(certificateExtensionOids(fx.chain.leaf.der)).toContain(LEAF_MARKER_OID);
    expect(certificateExtensionOids(fx.chain.intermediate.der)).toContain(INTERMEDIATE_MARKER_OID);
    expect(certificateExtensionOids(fx.chain.root.der)).not.toContain(LEAF_MARKER_OID);
  });
});

describe('a valid App Store transaction', () => {
  it('verifies into a purchase', async () => {
    const result = verify(await fx.sign());
    expect(result).toEqual({
      ok: true,
      purchase: {
        platform: 'ios',
        productId: PRODUCT_ID,
        transactionId: '2000000812345678',
        originalTransactionId: '2000000812345678',
        environment: 'sandbox',
        storePrice: { amount_minor: 1999, currency: 'PLN' },
        bindingToken: PAYMENT_REF,
      },
    });
  });

  it('omits originalTransactionId and storePrice when the payload has none (or the price is not exact)', async () => {
    const result = verify(await fx.sign({ originalTransactionId: undefined, price: 19995 }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.purchase).not.toHaveProperty('originalTransactionId');
    expect(result.purchase).not.toHaveProperty('storePrice');
  });

  it('defaults to the pinned Apple root, which no test certificate chains to', async () => {
    const jws = await fx.sign();
    expect(verifyAppStoreReceipt(receipt(jws), PAYMENT_REF, { config: config(), policy: PRODUCTION })).toEqual({
      ok: false,
      code: 'invalid_receipt',
    });
  });
});

describe('every chain or JWS variant is invalid_receipt', () => {
  let variants: Record<IosVariant, string>;
  beforeAll(async () => {
    variants = await fx.variants();
  });

  const cases: IosVariant[] = [
    'wrongRoot',
    'missingLeafOid',
    'missingIntermediateOid',
    'expiredLeafAtSignedDate',
    'notYetValidLeafAtSignedDate',
    'leafIsCa',
    'twoCertificates',
    'fourCertificates',
    'algEs384',
    'algNone',
    'tamperedPayload',
    'xcodeSelfSigned',
    'signedByIntermediate',
    'swappedOrder',
  ];
  for (const variant of cases) {
    it(`${variant}`, () => {
      for (const policy of [TEST, TEST_NO_TEST_RECEIPTS, PRODUCTION]) {
        expect(verify(variants[variant], policy)).toEqual({ ok: false, code: 'invalid_receipt' });
      }
    });
  }

  it('a signature over another payload is refused (signatures are not transferable)', async () => {
    const valid = await fx.sign();
    const other = await fx.sign({ transactionId: '2000000899999999' });
    const [header, payload] = valid.split('.');
    expect(verify(`${header}.${payload}.${other.split('.')[2]}`)).toEqual({ ok: false, code: 'invalid_receipt' });
    expect(verify(valid).ok).toBe(true);
  });

  it('validity is judged at signedDate, not now: an old purchase in a valid window still verifies', async () => {
    const result = verify(await fx.sign({ signedDate: Date.parse('2024-06-01T00:00:00Z') }));
    expect(result.ok).toBe(true);
    expect(verify(await fx.sign({ signedDate: Date.parse('2031-01-01T00:00:00Z') }))).toEqual({
      ok: false,
      code: 'invalid_receipt',
    });
  });

  it('refuses malformed JWS text and headers', async () => {
    const valid = await fx.sign();
    const [header, payload, signature] = valid.split('.') as [string, string, string];
    const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const malformed = [
      '',
      'a.b',
      `${valid}.extra`,
      `${header}.${payload}.`,
      `${header}..${signature}`,
      `${header}=.${payload}.${signature}`,
      `${b64url(['ES256'])}.${payload}.${signature}`,
      `${b64url({ alg: 'ES256', x5c: 'not-an-array' })}.${payload}.${signature}`,
      `${b64url({ alg: 'ES256', x5c: [1, 2, 3] })}.${payload}.${signature}`,
      `${b64url({ alg: 'ES256', x5c: ['not base64!', 'x', 'y'] })}.${payload}.${signature}`,
      `${b64url({ ...JSON.parse(Buffer.from(header, 'base64url').toString()), crit: ['b64'] })}.${payload}.${signature}`,
      `${header}.${payload}.${Buffer.from(signature, 'base64url').subarray(0, 63).toString('base64url')}`,
    ];
    for (const jws of malformed) {
      expect(verify(jws), jws.slice(0, 40)).toEqual({ ok: false, code: 'invalid_receipt' });
    }
  });

  it('refuses a signed payload that is not a transaction', async () => {
    for (const overrides of [
      { transactionId: undefined },
      { transactionId: 2000000812345678 },
      { productId: undefined },
      { bundleId: undefined },
      { signedDate: undefined },
      { signedDate: '2026-11-20' },
      { environment: undefined },
    ] satisfies TransactionOverrides[]) {
      expect(verify(await fx.sign(overrides)), JSON.stringify(overrides)).toEqual({
        ok: false,
        code: 'invalid_receipt',
      });
    }
  });
});

describe('payload checks', () => {
  it('bundle id of another app → invalid_receipt', async () => {
    expect(verify(await fx.sign({ bundleId: 'pl.example.other' }))).toEqual({ ok: false, code: 'invalid_receipt' });
  });

  it('revoked → invalid_receipt', async () => {
    expect(verify(await fx.sign({ revocationDate: SIGNED_DATE + 10 }))).toEqual({
      ok: false,
      code: 'invalid_receipt',
    });
  });

  it('a product outside the partner iOS product ids → unknown_product', async () => {
    expect(verify(await fx.sign({ productId: 'pl.example.host.unlisted' }))).toEqual({
      ok: false,
      code: 'unknown_product',
    });
  });

  it('appAccountToken mismatching or absent → binding_mismatch', async () => {
    expect(verify(await fx.sign({ appAccountToken: '00000000-0000-4000-8000-000000000000' }))).toEqual({
      ok: false,
      code: 'binding_mismatch',
    });
    expect(verify(await fx.sign({ appAccountToken: undefined }))).toEqual({ ok: false, code: 'binding_mismatch' });
  });

  it('an upper-case appAccountToken matches (StoreKit returns it upper-case on some paths)', async () => {
    const result = verify(await fx.sign({ appAccountToken: PAYMENT_REF.toUpperCase() }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.purchase.bindingToken).toBe(PAYMENT_REF);
  });

  it('transaction ids outside the unlock limits → invalid_receipt', async () => {
    for (const overrides of [
      { transactionId: 'x'.repeat(129) },
      { transactionId: 'tab\tinside' },
      { transactionId: 'zażółć' },
      { originalTransactionId: 'y'.repeat(129) },
    ] satisfies TransactionOverrides[]) {
      expect(verify(await fx.sign(overrides)), JSON.stringify(overrides).slice(0, 40)).toEqual({
        ok: false,
        code: 'invalid_receipt',
      });
    }
    expect(verify(await fx.sign({ transactionId: 'x'.repeat(128) })).ok).toBe(true);
  });

  it('a partner without an iOS app refuses every App Store receipt', async () => {
    expect(verify(await fx.sign(), TEST, config(undefined, false))).toEqual({ ok: false, code: 'invalid_receipt' });
  });

  it('checks run in order: bundle, revocation, product, binding, transaction id, environment', async () => {
    const wrong = {
      bundleId: 'pl.example.other',
      revocationDate: SIGNED_DATE + 10,
      productId: 'pl.example.host.unlisted',
      appAccountToken: '00000000-0000-4000-8000-000000000000',
      transactionId: 'x'.repeat(129),
      environment: 'Production',
    } satisfies TransactionOverrides;
    const order: [keyof typeof wrong, string][] = [
      ['bundleId', 'invalid_receipt'],
      ['revocationDate', 'invalid_receipt'],
      ['productId', 'unknown_product'],
      ['appAccountToken', 'binding_mismatch'],
      ['transactionId', 'invalid_receipt'],
      ['environment', 'environment_not_allowed'],
    ];
    const sandboxOnly = config(['sandbox']);
    // Fix the failures one at a time, front to back: each time the next one in the order answers.
    const fixed: TransactionOverrides = { ...wrong };
    for (const [field, code] of order) {
      const jws = await fx.sign(fixed);
      const result = await verifyReceipt(
        { receipt: receipt(jws), payment_ref: PAYMENT_REF },
        { config: sandboxOnly, policy: TEST, now: () => new Date(SIGNED_DATE), trustAnchors: fx.anchors },
      );
      expect(result, `failing on ${field}`).toEqual({ ok: false, code });
      delete fixed[field];
    }
    const jws = await fx.sign(fixed);
    const result = await verifyReceipt(
      { receipt: receipt(jws), payment_ref: PAYMENT_REF },
      { config: sandboxOnly, policy: TEST, now: () => new Date(SIGNED_DATE), trustAnchors: fx.anchors },
    );
    expect(result.ok).toBe(true);
  });
});

describe('environments', () => {
  const mapping: [string, ReceiptEnvironment][] = [
    ['Production', 'production'],
    ['Sandbox', 'sandbox'],
    ['Xcode', 'xcode'],
    ['LocalTesting', 'xcode'],
  ];
  for (const [store, mapped] of mapping) {
    it(`App Store ${store} → ${mapped}`, async () => {
      const result = verify(await fx.sign({ environment: store }));
      expect(result.ok && result.purchase.environment).toBe(mapped);
    });
  }

  it('unknown or differently cased environments → invalid_receipt', async () => {
    for (const environment of ['production', 'PRODUCTION', 'Staging', '']) {
      expect(verify(await fx.sign({ environment })), environment).toEqual({ ok: false, code: 'invalid_receipt' });
    }
  });

  it('the allowance is verifyReceipt’s last step: Production not listed → environment_not_allowed', async () => {
    const result = await verifyReceipt(
      { receipt: receipt(await fx.sign({ environment: 'Production' })), payment_ref: PAYMENT_REF },
      { config: config(['sandbox']), policy: TEST, now: () => new Date(SIGNED_DATE), trustAnchors: fx.anchors },
    );
    expect(result).toEqual({ ok: false, code: 'environment_not_allowed' });
  });
});

describe('Xcode-signed transactions', () => {
  it('accepted, as xcode, only when the deployment accepts test receipts', async () => {
    for (const environment of ['Xcode', 'LocalTesting']) {
      const jws = await fx.signXcode({ environment });
      expect(verify(jws, TEST)).toMatchObject({ ok: true, purchase: { environment: 'xcode', platform: 'ios' } });
      expect(verify(jws, TEST_NO_TEST_RECEIPTS)).toEqual({ ok: false, code: 'invalid_receipt' });
      expect(verify(jws, PRODUCTION)).toEqual({ ok: false, code: 'invalid_receipt' });
    }
  });

  it('a production policy never takes the Xcode path, even if it claimed to accept test receipts', async () => {
    const jws = await fx.signXcode();
    expect(verify(jws, { deployment: 'production', acceptTestReceipts: true })).toEqual({
      ok: false,
      code: 'invalid_receipt',
    });
  });

  it('a non-Apple JWS claiming Production or Sandbox is always refused', async () => {
    for (const environment of ['Production', 'Sandbox', 'Unknown']) {
      const jws = await fx.signXcode({ environment });
      for (const policy of [TEST, TEST_NO_TEST_RECEIPTS, PRODUCTION]) {
        expect(verify(jws, policy), `${environment} ${policy.deployment}`).toEqual({
          ok: false,
          code: 'invalid_receipt',
        });
      }
    }
  });

  it('the Xcode signature is still verified, and payload checks still apply', async () => {
    const jws = await fx.signXcode();
    const [header, , signature] = jws.split('.');
    const forged = Buffer.from(JSON.stringify({ environment: 'Xcode', productId: PRODUCT_ID })).toString('base64url');
    expect(verify(`${header}.${forged}.${signature}`)).toEqual({ ok: false, code: 'invalid_receipt' });
    expect(verify(await fx.signXcode({ productId: 'pl.example.host.unlisted' }))).toEqual({
      ok: false,
      code: 'unknown_product',
    });
    expect(verify(await fx.signXcode({ appAccountToken: undefined }))).toEqual({
      ok: false,
      code: 'binding_mismatch',
    });
  });

  it('an Xcode JWS signed by a key other than its x5c leaf is refused', async () => {
    const own = await fx.signXcode();
    const other = await fx.sign({ environment: 'Xcode' });
    const [header] = own.split('.');
    const [, payload, signature] = other.split('.');
    expect(verify(`${header}.${payload}.${signature}`)).toEqual({ ok: false, code: 'invalid_receipt' });
  });

  it('an Xcode transaction must be allowed by the partner configuration', async () => {
    const result = await verifyReceipt(
      { receipt: receipt(await fx.signXcode()), payment_ref: PAYMENT_REF },
      { config: config(['sandbox']), policy: TEST, now: () => new Date(SIGNED_DATE), trustAnchors: fx.anchors },
    );
    expect(result).toEqual({ ok: false, code: 'environment_not_allowed' });
  });
});

describe('helpers', () => {
  it('checkAppleChain needs exactly three certificates and a pinned root', async () => {
    const jws = parseCompactJws(await fx.sign());
    expect(jws).not.toBeNull();
    expect(checkAppleChain(jws!.x5c, fx.anchors)).not.toBeNull();
    expect(checkAppleChain(jws!.x5c, [])).toBeNull();
    expect(checkAppleChain(jws!.x5c.slice(0, 2), fx.anchors)).toBeNull();
  });

  it('decodeOid reads multi-byte arcs and refuses non-minimal or truncated encodings', () => {
    // 1.2.840.113635.100.6.11.1
    expect(decodeOid(Uint8Array.from([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x63, 0x64, 0x06, 0x0b, 0x01]))).toBe(
      LEAF_MARKER_OID,
    );
    expect(decodeOid(Uint8Array.from([0x2a, 0x80, 0x01]))).toBeNull();
    expect(decodeOid(Uint8Array.from([0x2a, 0x86]))).toBeNull();
    expect(decodeOid(new Uint8Array())).toBeNull();
  });

  it('certificateExtensionOids refuses truncated or padded DER', () => {
    const der = fx.chain.leaf.der;
    expect(certificateExtensionOids(der.subarray(0, der.length - 1))).toBeNull();
    expect(certificateExtensionOids(Uint8Array.from([...der, 0]))).toBeNull();
    expect(certificateExtensionOids(Uint8Array.from([0x30, 0x80, 0x00, 0x00]))).toBeNull();
  });
});
