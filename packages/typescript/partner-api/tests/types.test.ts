import type { Money as EmbedMoney } from '@snap4id-sdk/embed-protocol';
import { describe, expectTypeOf, it } from 'vitest';
import type { components } from '../src/contract';
import type {
  Environment,
  GeneratedJobPaidEvent,
  GeneratedPartnerJob,
  JobPaidEvent,
  Money,
  PartnerJob,
  PartnerJobArtifact,
  Platform,
  PriceSource,
  StoreUnlockInput,
  UnlockInput,
  UnlockRequest,
  WebhookKeys,
  WebhookPublicKey,
  WebUnlockInput,
} from '../src/types';

// Type-level assertions: checked by `npm run --workspace packages/partner-api typecheck` (part of `make verify`).

const base = {
  payment_ref: '3b241101-e2bb-4255-8caf-4136c566a962',
  platform: 'ios',
  product_id: 'com.example.photo.passport',
  transaction_id: '2000000812345678',
  environment: 'production',
} as const;
const UNPAID = { job_id: 'eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42', status: 'processed', order_code: '7K3M9Q' };

describe('public types', () => {
  it('alias the generated schemas', () => {
    expectTypeOf<UnlockRequest>().toEqualTypeOf<components['schemas']['UnlockRequest']>();
    expectTypeOf<WebhookKeys>().toEqualTypeOf<components['schemas']['WebhookKeys']>();
    expectTypeOf<GeneratedJobPaidEvent>().toEqualTypeOf<components['schemas']['JobPaidEvent']>();
    expectTypeOf<WebhookPublicKey['alg']>().toEqualTypeOf<'ed25519'>();
    expectTypeOf<Platform>().toEqualTypeOf<'ios' | 'android' | 'test' | 'web'>();
    expectTypeOf<Environment>().toEqualTypeOf<'production' | 'sandbox' | 'xcode' | 'test'>();
    expectTypeOf<PriceSource>().toEqualTypeOf<'store' | 'host'>();
    expectTypeOf<PartnerJobArtifact['url']>().toEqualTypeOf<string>();
  });

  it('Money has the same shape as embed-protocol Money', () => {
    expectTypeOf<Money>().toEqualTypeOf<EmbedMoney>();
  });

  it('UnlockInput stays assignable to the generated UnlockRequest', () => {
    expectTypeOf<UnlockInput>().toExtend<UnlockRequest>();
  });

  it('UnlockInput takes price and price_source together or not at all', () => {
    const withPrice: UnlockInput = { ...base, price: { amount_minor: 1999, currency: 'PLN' }, price_source: 'store' };
    const without: UnlockInput = { ...base };
    expectTypeOf(withPrice).toExtend<UnlockInput>();
    expectTypeOf(without).toExtend<UnlockInput>();

    expectTypeOf<typeof base & { price: Money }>().not.toExtend<UnlockInput>();
    expectTypeOf<typeof base & { price_source: 'host' }>().not.toExtend<UnlockInput>();
    // @ts-expect-error price without price_source
    const priceOnly: UnlockInput = { ...base, price: { amount_minor: 1999, currency: 'PLN' } };
    // @ts-expect-error price_source without price
    const sourceOnly: UnlockInput = { ...base, price_source: 'host' };
    void priceOnly;
    void sourceOnly;
  });

  it('UnlockInput is a union on platform: products and receipts are for apps only', () => {
    const web = {
      payment_ref: base.payment_ref,
      platform: 'web',
      transaction_id: 'grant-8841',
      environment: 'production',
    } as const;
    const minimal: UnlockInput = web;
    const priced: WebUnlockInput = { ...web, price: { amount_minor: 1999, currency: 'PLN' }, price_source: 'host' };
    expectTypeOf(minimal).toExtend<UnlockInput>();
    expectTypeOf(priced).toExtend<UnlockInput>();
    expectTypeOf<StoreUnlockInput['platform']>().toEqualTypeOf<'ios' | 'android' | 'test'>();
    expectTypeOf<WebUnlockInput['environment']>().toEqualTypeOf<'production' | 'sandbox'>();

    // @ts-expect-error a website has no store product
    const withProduct: UnlockInput = { ...web, product_id: 'com.example.photo.passport' };
    // @ts-expect-error a website has no store receipt
    const withReceipt: UnlockInput = { ...web, receipt: {} };
    // @ts-expect-error a website has no store environment
    const xcode: UnlockInput = { ...web, environment: 'xcode' };
    // @ts-expect-error the price on web is the partner's own
    const storePrice: UnlockInput = { ...web, price: { amount_minor: 1, currency: 'PLN' }, price_source: 'store' };
    // @ts-expect-error an app unlock names its product
    const noProduct: UnlockInput = { ...web, platform: 'ios' };
    void [withProduct, withReceipt, xcode, storePrice, noProduct];
  });

  it('JobPaidEvent has a payment ref exactly when the partner took the payment', () => {
    expectTypeOf<JobPaidEvent>().toExtend<GeneratedJobPaidEvent>();
    const event = {} as JobPaidEvent;
    if (event.payment === 'partner') expectTypeOf(event.payment_ref).toEqualTypeOf<string>();
    else expectTypeOf(event.payment_ref).toEqualTypeOf<null>();
  });

  it('PartnerJob stays assignable to the generated PartnerJob and forbids artifacts on an unpaid job', () => {
    expectTypeOf<PartnerJob>().toExtend<GeneratedPartnerJob>();
    const unpaid: PartnerJob = { ...UNPAID, paid: false };
    expectTypeOf(unpaid).toExtend<PartnerJob>();
    expectTypeOf<{
      job_id: string;
      status: string;
      paid: false;
      order_code: string;
      artifacts: PartnerJobArtifact[];
    }>().not.toExtend<PartnerJob>();
    // @ts-expect-error an unpaid job never carries artifacts
    const unpaidWithFiles: PartnerJob = { ...UNPAID, paid: false, artifacts: [] };
    void unpaidWithFiles;
  });

  it('PartnerJob narrows on paid', () => {
    const job = {} as PartnerJob;
    if (job.paid) expectTypeOf(job.artifacts).toEqualTypeOf<PartnerJobArtifact[] | undefined>();
    else expectTypeOf(job.artifacts).toEqualTypeOf<undefined>();
  });
});
