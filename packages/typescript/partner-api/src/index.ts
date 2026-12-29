/**
 * `@snap4id-sdk/partner-api`: the signed Partner API client, its errors and
 * types, and the raw signing functions re-exported for partners with their own HTTP stack.
 * Webhook verification: `createWebhookVerifier`, `verifyWebhook`, `jobPaidEventId`.
 */
export { createPartnerClient } from './client';
export type { CallOptions, PartnerClient, PartnerClientOptions, WebhookOptions } from './client';
export type { RetryPolicy } from './transport';

export * from './errors';

export { createWebhookVerifier, verifyWebhook } from './webhook';
export type {
  IncomingHeaders,
  WebhookDelivery,
  WebhookRejectReason,
  WebhookVerifier,
  WebhookVerifierOptions,
  WebhookVerifyResult,
} from './webhook';
export { JOB_PAID_EVENT_NAMESPACE, jobPaidEventId } from './event-id';

export type {
  Environment,
  JobPaidEvent,
  JobPaidPayment,
  Money,
  PartnerJob,
  PartnerJobArtifact,
  Platform,
  PriceSource,
  StoreUnlockInput,
  UnlockInput,
  UnlockResponse,
  WebUnlockInput,
  WebhookKeys,
  WebhookPublicKey,
} from './types';

export { PartnerHeaders, canonicalPartnerRequest, signRequest } from '@snap4id-sdk/embed-protocol/node';
export type { SignRequestInput } from '@snap4id-sdk/embed-protocol/node';
