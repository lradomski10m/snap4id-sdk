import type { Money as EmbedMoney } from '@snap4id-sdk/embed-protocol';
import { describe, expectTypeOf, it } from 'vitest';
import type { components } from '../src/generated/openapi';
import type {
  Environment,
  GeneratedPartnerJob,
  JobPaidEvent,
  Money,
  PartnerJob,
  PartnerJobArtifact,
  Platform,
  PriceSource,
  UnlockInput,
  UnlockRequest,
  WebhookKeys,
  WebhookPublicKey,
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
    expectTypeOf<JobPaidEvent>().toEqualTypeOf<components['schemas']['JobPaidEvent']>();
    expectTypeOf<WebhookPublicKey['alg']>().toEqualTypeOf<'ed25519'>();
    expectTypeOf<Platform>().toEqualTypeOf<'ios' | 'android' | 'test'>();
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
