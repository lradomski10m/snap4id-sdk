/**
 * Node-only part of the contract (`@snap4id-sdk/embed-protocol/node`): Partner API signing v1 (both sides),
 * the `job.paid` webhook signature,
 * the nonce store, and test keys. Uses `node:crypto`; never imported by `.` or `/page`.
 */
export {
  PartnerHeaders,
  MAX_CLOCK_SKEW_MS,
  canonicalPartnerRequest,
  canonicalPath,
  sha256Hex,
  signRequest,
  type PartnerHeader,
  type CanonicalPartnerRequestInput,
  type SignRequestInput,
} from './signing';
export {
  VerifyReason,
  readHeader,
  verifyRequest,
  type IncomingHeaders,
  type KeyLabel,
  type KeyLookup,
  type KeyResolver,
  type PartnerKey,
  type VerifyRequestInput,
  type VerifyRequestResult,
} from './verify';
export { NONCE_WINDOW_MS, createMemoryNonceStore, type MemoryNonceStoreOptions, type NonceStore } from './nonce';
export * from './test-keys';
export {
  JOB_PAID_EVENT,
  WEBHOOK_KEY_ID_RE,
  WEBHOOK_MAX_SKEW_MS,
  WebhookHeaders,
  WebhookVerifyReason,
  canonicalWebhook,
  signWebhook,
  verifyWebhook,
  type CanonicalWebhookInput,
  type SignWebhookInput,
  type VerifyWebhookInput,
  type VerifyWebhookResult,
  type WebhookHeader,
  type WebhookKeyResolver,
  type WebhookKeySource,
  type WebhookKeysResponse,
  type WebhookPublicKey,
} from './webhook';
