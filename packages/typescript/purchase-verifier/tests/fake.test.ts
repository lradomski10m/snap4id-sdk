import { generateKeyPairSync } from 'node:crypto';
import { FakeReceiptSchema, type FakeReceipt } from '@snap4id-sdk/embed-protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  acceptsTestReceipts,
  loadPartnerConfig,
  verifyFakeReceipt,
  verifyReceipt,
  type DeploymentPolicy,
  type PartnerConfig,
  type ReceiptEnvironment,
} from '../src/index';

const PAYMENT_REF = '0b5f6c1e-3a2d-4c8b-9e7f-1a2b3c4d5e6f';
const PLAY_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .publicKey.export({ format: 'der', type: 'spki' })
  .toString('base64');

function config(environments: ReceiptEnvironment[] = ['test', 'sandbox']): PartnerConfig {
  return loadPartnerConfig(
    {
      partner_id: 'demo-partner',
      apps: {
        ios: { bundle_id: 'pl.example.partner', product_ids: ['snap4id.photo.ios'] },
        android: {
          package_name: 'pl.example.partner',
          product_ids: ['snap4id.photo.android'],
          play_public_key: PLAY_KEY,
        },
      },
      allowed_environments: environments,
    },
    'demo-partner',
    'test',
  );
}

const CONFIG = config();
const TEST_ON: DeploymentPolicy = { deployment: 'test', acceptTestReceipts: true };
const TEST_OFF: DeploymentPolicy = { deployment: 'test', acceptTestReceipts: false };
const PROD: DeploymentPolicy = { deployment: 'production', acceptTestReceipts: false };
/** Not producible by `parseRuntimeConfig`; a hand-built policy must not widen the gate. */
const PROD_FORGED: DeploymentPolicy = { deployment: 'production', acceptTestReceipts: true };
const now = () => new Date('2026-11-25T12:00:00Z');

function fake(overrides: Partial<FakeReceipt> = {}): FakeReceipt {
  return {
    kind: 'fake',
    testOnly: true,
    transactionId: 'fake-txn-0001',
    productId: 'snap4id.photo.ios',
    accountToken: PAYMENT_REF,
    purchasedAt: '2026-11-25T11:59:00Z',
    ...overrides,
  };
}

/** A fake receipt that records every property read, and throws on any but `kind`. */
function watchedFake(): { receipt: FakeReceipt; reads: PropertyKey[] } {
  const reads: PropertyKey[] = [];
  const receipt = new Proxy(fake(), {
    get(target, property, receiver) {
      reads.push(property);
      if (property !== 'kind') throw new Error(`fake receipt field read: ${String(property)}`);
      return Reflect.get(target, property, receiver);
    },
  });
  return { receipt, reads };
}

const run = (receipt: FakeReceipt, policy: DeploymentPolicy, cfg = CONFIG, ref = PAYMENT_REF) =>
  verifyReceipt({ receipt, payment_ref: ref }, { config: cfg, policy, now });

afterEach(() => vi.restoreAllMocks());

describe('fake receipts: kind gate', () => {
  it.each([
    ['test deployment, test receipts off', TEST_OFF],
    ['production deployment', PROD],
    ['production deployment with a forged acceptTestReceipts', PROD_FORGED],
  ])('%s → invalid_receipt, the decoder never called', async (_name, policy) => {
    const decode = vi.spyOn(FakeReceiptSchema, 'safeParse');
    await expect(run(fake(), policy, config(['test', 'production']))).resolves.toEqual({
      ok: false,
      code: 'invalid_receipt',
    });
    expect(decode).not.toHaveBeenCalled();
  });

  it('refused by kind alone: no field but `kind` is read', async () => {
    const { receipt, reads } = watchedFake();
    await expect(run(receipt, TEST_OFF)).resolves.toEqual({ ok: false, code: 'invalid_receipt' });
    expect(reads.every((property) => property === 'kind')).toBe(true);
    expect(verifyFakeReceipt(receipt, PAYMENT_REF, CONFIG, PROD)).toEqual({ ok: false, code: 'invalid_receipt' });
  });

  it('acceptsTestReceipts needs a test deployment and the explicit flag', () => {
    expect(acceptsTestReceipts(TEST_ON)).toBe(true);
    expect(acceptsTestReceipts(TEST_OFF)).toBe(false);
    expect(acceptsTestReceipts(PROD)).toBe(false);
    expect(acceptsTestReceipts(PROD_FORGED)).toBe(false);
  });
});

describe('fake receipts: accepted in a test deployment with test receipts', () => {
  it('answers the purchase (environment test) and decodes once', async () => {
    const decode = vi.spyOn(FakeReceiptSchema, 'safeParse');
    await expect(run(fake(), TEST_ON)).resolves.toEqual({
      ok: true,
      purchase: {
        platform: 'test',
        productId: 'snap4id.photo.ios',
        transactionId: 'fake-txn-0001',
        environment: 'test',
        bindingToken: PAYMENT_REF,
      },
    });
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it("product: one of any app's product ids, else unknown_product", async () => {
    await expect(run(fake({ productId: 'snap4id.photo.android' }), TEST_ON)).resolves.toMatchObject({ ok: true });
    await expect(run(fake({ productId: 'snap4id.photo.other' }), TEST_ON)).resolves.toEqual({
      ok: false,
      code: 'unknown_product',
    });
  });

  it('token binding: equal case-insensitively, else binding_mismatch', async () => {
    await expect(run(fake({ accountToken: PAYMENT_REF.toUpperCase() }), TEST_ON)).resolves.toMatchObject({
      ok: true,
      purchase: { bindingToken: PAYMENT_REF },
    });
    await expect(run(fake({ accountToken: '11111111-2222-4333-8444-555555555555' }), TEST_ON)).resolves.toEqual({
      ok: false,
      code: 'binding_mismatch',
    });
  });

  it('environment test must be allowed by the configuration', async () => {
    await expect(run(fake(), TEST_ON, config(['sandbox']))).resolves.toEqual({
      ok: false,
      code: 'environment_not_allowed',
    });
  });

  it('a malformed fake receipt → invalid_receipt', async () => {
    for (const bad of [
      { ...fake(), testOnly: false },
      { ...fake(), transactionId: '' },
      { ...fake(), accountToken: undefined },
    ]) {
      await expect(run(bad as unknown as FakeReceipt, TEST_ON)).resolves.toEqual({
        ok: false,
        code: 'invalid_receipt',
      });
    }
  });

  it('a transaction id outside the unlock limits → invalid_receipt', async () => {
    await expect(run(fake({ transactionId: 'x'.repeat(129) }), TEST_ON)).resolves.toEqual({
      ok: false,
      code: 'invalid_receipt',
    });
    await expect(run(fake({ transactionId: 'a\nb' }), TEST_ON)).resolves.toEqual({
      ok: false,
      code: 'invalid_receipt',
    });
  });

  it('check order: product before binding before transaction id before environment', async () => {
    const all = fake({ productId: 'x.other', accountToken: 'other', transactionId: 'x'.repeat(200) });
    const cfg = config(['sandbox']);
    await expect(run(all, TEST_ON, cfg)).resolves.toMatchObject({ code: 'unknown_product' });
    await expect(run({ ...all, productId: 'snap4id.photo.ios' }, TEST_ON, cfg)).resolves.toMatchObject({
      code: 'binding_mismatch',
    });
    await expect(
      run({ ...all, productId: 'snap4id.photo.ios', accountToken: PAYMENT_REF }, TEST_ON, cfg),
    ).resolves.toMatchObject({ code: 'invalid_receipt' });
    await expect(
      run({ ...all, productId: 'snap4id.photo.ios', accountToken: PAYMENT_REF, transactionId: 't1' }, TEST_ON, cfg),
    ).resolves.toMatchObject({ code: 'environment_not_allowed' });
  });
});

describe('verifyReceipt: dispatch', () => {
  it('an unknown receipt kind → invalid_receipt', async () => {
    const odd = { kind: 'amazon', token: 'x' } as unknown as FakeReceipt;
    await expect(run(odd, TEST_ON)).resolves.toEqual({ ok: false, code: 'invalid_receipt' });
  });
});
