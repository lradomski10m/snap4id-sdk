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

/**
 * Unlock input: {@link UnlockRequest} with `price` and `price_source` as a joint optional pair (the schema's
 * `dependentRequired`): both or neither.
 */
export type UnlockInput = Omit<UnlockRequest, 'price' | 'price_source'> &
  ({ price: Money; price_source: PriceSource } | { price?: never; price_source?: never });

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
/** The `job.paid` webhook body. */
export type JobPaidEvent = Schemas['JobPaidEvent'];
