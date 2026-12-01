/**
 * `createPartnerClient`: option checks and the transport (data-model `PartnerClientOptions`).
 * Misconfiguration fails here, at start-up, with `InvalidArgumentError` — never on the first purchase.
 *
 * The operations join this file as they land: `unlock`, `getJob`, `verifyWebhook`
 *, each a thin call into {@link Transport} built here.
 */
import { createPrivateKey, randomUUID } from 'node:crypto';
import { InvalidArgumentError } from './errors';
import type { OperationId } from './schemas';
import type { PartnerJob, UnlockInput, UnlockResponse } from './types';
import { unlock, type CallOptions } from './unlock';
import { getJob } from './get-job';
import { createClientWebhookVerifier, type WebhookDelivery, type WebhookVerifyResult } from './webhook';
import { createTransport, defaultSleep, type RetryPolicy, type Transport, type TransportConfig } from './transport';

export interface WebhookOptions {
  cacheTtlMs: number;
  minRefreshMs: number;
  fetchTimeoutMs: number;
  maxSkewMs: number;
}

export interface PartnerClientOptions {
  /** Absolute `http:` / `https:` Snap4ID base URL; a path prefix is kept, a trailing `/` dropped. */
  baseUrl: string;
  /** Sent as `x-partner-id`. */
  partnerId: string;
  /** Sent as `x-key-id`. */
  keyId: string;
  /** The partner's Ed25519 private key, PKCS#8 PEM. */
  privateKey: string;
  fetch?: typeof fetch;
  /** Epoch milliseconds; timestamps and webhook skew. Default `Date.now`. */
  clock?: () => number;
  /** Per attempt. Default 10 000. */
  timeoutMs?: number;
  retry?: Partial<RetryPolicy>;
  webhook?: Partial<WebhookOptions>;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
  randomUUID?: () => string;
}

export type { CallOptions };

/** The client: operations join as they land (see the file comment). */
export interface PartnerClient {
  /** POST /api/v1/partner/jobs/{jobId}/unlock. Idempotent per (job, transaction_id). */
  unlock(jobId: string, input: UnlockInput, options?: CallOptions): Promise<UnlockResponse>;
  /** GET /api/v1/partner/jobs/{jobId}. */
  getJob(jobId: string, options?: CallOptions): Promise<PartnerJob>;
  /** Verifies a `job.paid` delivery against the published webhook keys (unsigned, cached key fetch). */
  verifyWebhook(input: WebhookDelivery): Promise<WebhookVerifyResult>;
}

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_RETRY: Readonly<RetryPolicy> = Object.freeze({
  maxAttempts: 4,
  baseDelayMs: 250,
  maxDelayMs: 4_000,
});
export const DEFAULT_WEBHOOK: Readonly<WebhookOptions> = Object.freeze({
  cacheTtlMs: 3_600_000,
  minRefreshMs: 60_000,
  fetchTimeoutMs: 5_000,
  maxSkewMs: 300_000,
});

/** Options after defaults and checks. */
export interface ResolvedClientOptions extends TransportConfig {
  webhook: WebhookOptions;
}

/** Construction errors carry no request; `unlockJob` stands for "the client" (the operation field is required). */
const CONSTRUCTION: OperationId = 'unlockJob';

function invalid(message: string, cause?: unknown): InvalidArgumentError {
  return new InvalidArgumentError({
    operation: CONSTRUCTION,
    attempts: 0,
    message: `partner-api createPartnerClient: ${message}`,
    cause,
  });
}

function requireIdentifier(name: string, value: unknown): string {
  if (typeof value !== 'string' || value === '') throw invalid(`${name} must be a non-empty string`);
  if (/[\r\n]/.test(value)) throw invalid(`${name} must not contain a line break (it is a canonical request line)`);
  return value;
}

function requireNumber(name: string, value: unknown, fallback: number, rule: 'positive' | 'non-negative'): number {
  if (value === undefined) return fallback;
  const ok = typeof value === 'number' && Number.isFinite(value) && (rule === 'positive' ? value > 0 : value >= 0);
  if (!ok) throw invalid(`${name} must be a finite ${rule} number`);
  return value;
}

function requireFunction<T>(name: string, value: unknown, fallback: T): T {
  if (value === undefined) return fallback;
  if (typeof value !== 'function') throw invalid(`${name} must be a function`);
  return value as T;
}

function parseBaseUrl(value: unknown): { origin: string; basePath: string } {
  if (typeof value !== 'string') throw invalid('baseUrl must be a string');
  let url: URL;
  try {
    url = new URL(value);
  } catch (cause) {
    throw invalid('baseUrl must be an absolute URL', cause);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw invalid('baseUrl must be an http: or https: URL');
  // The signed path is the sent path: anything the client would not send verbatim is refused.
  if (url.username !== '' || url.password !== '') throw invalid('baseUrl must not carry credentials');
  if (url.search !== '' || url.hash !== '') throw invalid('baseUrl must not carry a query or a fragment');
  return { origin: url.origin, basePath: url.pathname.replace(/\/+$/, '') };
}

function checkPrivateKey(value: unknown): string {
  if (typeof value !== 'string' || !value.includes('-----BEGIN PRIVATE KEY-----')) {
    throw invalid('privateKey must be an Ed25519 private key in PKCS#8 PEM');
  }
  let type: string | undefined;
  try {
    type = createPrivateKey(value).asymmetricKeyType;
  } catch (cause) {
    throw invalid('privateKey must be an Ed25519 private key in PKCS#8 PEM', cause);
  }
  if (type !== 'ed25519') throw invalid(`privateKey must be an Ed25519 key (got ${type ?? 'unknown'})`);
  return value;
}

/** Apply defaults and check every option; throws `InvalidArgumentError` on the first bad one. */
export function resolveClientOptions(options: PartnerClientOptions): ResolvedClientOptions {
  if (typeof options !== 'object' || options === null) throw invalid('options must be an object');
  const { origin, basePath } = parseBaseUrl(options.baseUrl);
  const retry = options.retry ?? {};
  const maxAttempts = retry.maxAttempts ?? DEFAULT_RETRY.maxAttempts;
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) throw invalid('retry.maxAttempts must be an integer ≥ 1');
  const webhook = options.webhook ?? {};
  const globalFetch = (globalThis as { fetch?: typeof fetch }).fetch;
  const fetchImpl = requireFunction<typeof fetch | undefined>('fetch', options.fetch, globalFetch);
  if (fetchImpl === undefined) throw invalid('no fetch: pass options.fetch (the runtime has no global fetch)');
  return {
    origin,
    basePath,
    partnerId: requireIdentifier('partnerId', options.partnerId),
    keyId: requireIdentifier('keyId', options.keyId),
    privateKeyPem: checkPrivateKey(options.privateKey),
    fetch: fetchImpl,
    clock: requireFunction('clock', options.clock, Date.now),
    timeoutMs: requireNumber('timeoutMs', options.timeoutMs, DEFAULT_TIMEOUT_MS, 'positive'),
    retry: {
      maxAttempts,
      baseDelayMs: requireNumber('retry.baseDelayMs', retry.baseDelayMs, DEFAULT_RETRY.baseDelayMs, 'non-negative'),
      maxDelayMs: requireNumber('retry.maxDelayMs', retry.maxDelayMs, DEFAULT_RETRY.maxDelayMs, 'non-negative'),
    },
    webhook: {
      cacheTtlMs: requireNumber('webhook.cacheTtlMs', webhook.cacheTtlMs, DEFAULT_WEBHOOK.cacheTtlMs, 'non-negative'),
      minRefreshMs: requireNumber(
        'webhook.minRefreshMs',
        webhook.minRefreshMs,
        DEFAULT_WEBHOOK.minRefreshMs,
        'non-negative',
      ),
      fetchTimeoutMs: requireNumber(
        'webhook.fetchTimeoutMs',
        webhook.fetchTimeoutMs,
        DEFAULT_WEBHOOK.fetchTimeoutMs,
        'positive',
      ),
      maxSkewMs: requireNumber('webhook.maxSkewMs', webhook.maxSkewMs, DEFAULT_WEBHOOK.maxSkewMs, 'non-negative'),
    },
    sleep: requireFunction('sleep', options.sleep, defaultSleep),
    random: requireFunction('random', options.random, Math.random),
    randomUUID: requireFunction('randomUUID', options.randomUUID, randomUUID),
  };
}

/**
 * Build a client for one partner and key against one Snap4ID base URL. Throws `InvalidArgumentError` for a bad
 * `baseUrl`, an empty `partnerId` / `keyId`, a private key that is not Ed25519 PKCS#8 PEM, `retry.maxAttempts < 1`,
 * negative delays or non-positive timeouts.
 */
export function createPartnerClient(options: PartnerClientOptions): PartnerClient {
  const resolved = resolveClientOptions(options);
  const transport = createTransport(resolved);
  const webhookVerifier = createClientWebhookVerifier(resolved);
  return {
    unlock: (jobId, input, options) => unlock(transport, jobId, input, options),
    getJob: (jobId, options) => getJob(transport, jobId, options),
    verifyWebhook: (input) => webhookVerifier.verify(input),
  };
}

/** The checked options' transport: what {@link createPartnerClient} sends through (also used by the vector tests). */
export function createClientTransport(options: PartnerClientOptions): Transport {
  return createTransport(resolveClientOptions(options));
}
