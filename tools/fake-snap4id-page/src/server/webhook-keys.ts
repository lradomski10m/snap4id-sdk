/** `GET /api/v1/partner/webhook-keys`: the public half of the test webhook keyset (unsigned, cacheable for an hour). */
import type { WebhookKeys } from '@snap4id-sdk/partner-api';

export const WEBHOOK_KEYS_MAX_AGE_SECONDS = 3600;

/** The signing key of the test keyset (`local-webhook-1`): its id, PKCS#8 private PEM and SPKI public PEM. */
export interface WebhookSigningKey {
  keyId: string;
  privateKeyPem: string;
  publicKeyPem: string;
}

export const webhookKeysBody = (key: WebhookSigningKey): WebhookKeys => ({
  keys: [{ key_id: key.keyId, alg: 'ed25519', public_key_pem: key.publicKeyPem }],
});
