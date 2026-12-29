/**
 * Public wire types of the Partner API: aliases of the types generated from the services' OpenAPI copy
 * (`src/generated/openapi.ts`), narrowed only where OpenAPI expresses a rule TypeScript cannot read off
 * the schema (data-model.md). Each narrowing stays assignable to its generated type (`tests/types.test.ts`); the
 * run-time check is always the document itself (`src/schemas.ts`).
 */
import type { components } from './generated/openapi';

type Schemas = components['schemas'];

/** Body of `POST /api/v1/partner/jobs/{jobId}/unlock`, exactly as generated. Prefer {@link UnlockInput}. */
export type UnlockRequest = Schemas['UnlockRequest'];
/** `200` body of the unlock. */
export type UnlockResponse = Schemas['UnlockResponse'];
/** An amount in minor units and its ISO 4217 code; same shape as `embed-protocol`'s `Money`. */
export type Money = NonNullable<UnlockRequest['price']>;
/** Where the unlock's `price` came from. */
export type PriceSource = NonNullable<UnlockRequest['price_source']>;
export type Platform = UnlockRequest['platform'];
export type Environment = UnlockRequest['environment'];

type WebUnlockRequest = Extract<UnlockRequest, { platform: 'web' }>;
type StoreUnlockRequest = Exclude<UnlockRequest, { platform: 'web' }>;
/** `price` and `price_source` go together: both or neither (the schema's `dependentRequired`). */
type WithPrice<Request extends UnlockRequest> = Omit<Request, 'price' | 'price_source'> &
  ({ price: Money; price_source: NonNullable<Request['price_source']> } | { price?: never; price_source?: never });

/** Unlock of a photo made in a mobile app, after a store purchase. */
export type StoreUnlockInput = WithPrice<StoreUnlockRequest>;
/**
 * Unlock of a photo made on your website. `transaction_id` is your own id of the grant: one grant unlocks one photo
 * (`^[A-Za-z0-9._:-]{1,128}$`, no personal data). There is no product and no receipt.
 */
export type WebUnlockInput = WithPrice<WebUnlockRequest>;
/** Unlock input: {@link UnlockRequest}, narrowed by `platform`. */
export type UnlockInput = StoreUnlockInput | WebUnlockInput;

/** `200` body of `GET /api/v1/partner/jobs/{jobId}`, exactly as generated. Prefer {@link PartnerJob}. */
export type GeneratedPartnerJob = Schemas['PartnerJob'];
/** One deliverable of a paid job: its existing signed link, valid until `expires_at`. */
export type PartnerJobArtifact = NonNullable<GeneratedPartnerJob['artifacts']>[number];
type PartnerJobBase = Omit<GeneratedPartnerJob, 'paid' | 'artifacts'>;
/** A partner job as a union on `paid`: an unpaid job never carries `artifacts` (the schema's `if` / `then`). */
export type PartnerJob =
  | (PartnerJobBase & { paid: true; artifacts?: PartnerJobArtifact[] })
  | (PartnerJobBase & { paid: false; artifacts?: never });

/** `200` body of `GET /api/v1/partner/webhook-keys`. */
export type WebhookKeys = Schemas['WebhookKeys'];
/** One Snap4ID webhook signing public key. */
export type WebhookPublicKey = WebhookKeys['keys'][number];
/** The `job.paid` webhook body, exactly as generated. Prefer {@link JobPaidEvent}. */
export type GeneratedJobPaidEvent = Schemas['JobPaidEvent'];
/** Who took the payment: you (`partner`, mobile apps included), or Snap4ID (then there is no payment ref). */
export type JobPaidPayment = { payment: 'partner'; payment_ref: string } | { payment: 'snap4id'; payment_ref: null };
/** The `job.paid` webhook body as a union on `payment` (the schema's `if` / `then` / `else`). */
export type JobPaidEvent = Omit<GeneratedJobPaidEvent, 'payment' | 'payment_ref'> & JobPaidPayment;
