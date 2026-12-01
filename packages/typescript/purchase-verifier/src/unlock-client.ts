/**
 * The real unlock client: `createPartnerClient` from `packages/partner-api`, signing v1 with the verifier key
 * record (`x-key-id` = `key_id`, Ed25519 private key), with the attempt timeout and retry limits of
 * the verifier's unlock mapping so the client's worst case stays inside the verifier's 20 s budget (the client defaults
 * alone can exceed the 30 s function timeout).
 */
import { createPartnerClient, type PartnerClientOptions } from '@snap4id-sdk/partner-api';
import type { UnlockKey } from './config/schema';
import type { UnlockClient, UnlockClientFor } from './verify';

/** Per attempt. */
export const UNLOCK_ATTEMPT_TIMEOUT_MS = 8_000;
/** Attempts in all, first included. */
export const UNLOCK_MAX_ATTEMPTS = 3;

export interface UnlockClientForOptions {
  /** Partner API base URL (`RuntimeConfig.apiBaseUrl`). */
  readonly baseUrl: string;
  /** Test seams, passed through to the client. */
  readonly fetch?: PartnerClientOptions['fetch'];
  readonly clock?: PartnerClientOptions['clock'];
  readonly sleep?: PartnerClientOptions['sleep'];
  readonly random?: PartnerClientOptions['random'];
  readonly randomUUID?: PartnerClientOptions['randomUUID'];
}

/**
 * `unlockClientFor` over the Partner API. One client per loaded key object: the config cache hands out the same
 * `UnlockKey` until it expires or is invalidated, so a rotated key gets a fresh client and a stale one is collected.
 * Construction errors (`InvalidArgumentError`, e.g. a bad base URL) are thrown when `verifyAndUnlock` asks for the
 * client in its unlock step, which maps them to `unlock_failed` (`parseRuntimeConfig` already refuses a bad URL).
 */
export function createUnlockClientFor(options: UnlockClientForOptions): UnlockClientFor {
  const clients = new WeakMap<UnlockKey, UnlockClient>();
  const seams = {
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.clock ? { clock: options.clock } : {}),
    ...(options.sleep ? { sleep: options.sleep } : {}),
    ...(options.random ? { random: options.random } : {}),
    ...(options.randomUUID ? { randomUUID: options.randomUUID } : {}),
  };
  return (partnerId, key) => {
    const cached = clients.get(key);
    if (cached) return cached;
    const client = createPartnerClient({
      baseUrl: options.baseUrl,
      partnerId,
      keyId: key.key_id,
      privateKey: key.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
      timeoutMs: UNLOCK_ATTEMPT_TIMEOUT_MS,
      retry: { maxAttempts: UNLOCK_MAX_ATTEMPTS },
      ...seams,
    });
    clients.set(key, client);
    return client;
  };
}
