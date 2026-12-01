/**
 * Receiving the `job.paid` webhook: the signature check of
 * `embed-protocol/node` (`verifyWebhook`, steps 1–4) on top of a key cache fed by the unsigned
 * `GET /api/v1/partner/webhook-keys`, then the body check this package adds (step 5: a valid `JobPaidEvent` whose
 * `event_id` is the UUID v5 of its `job_id`). A bad delivery is a result, never an exception.
 *
 * Key cache: fetched through the package transport (unsigned, one attempt,
 * `fetchTimeoutMs`, answer validated against `WebhookKeys`); entries with a bad key id or a non-Ed25519 PEM dropped;
 * stale after `cacheTtlMs` (refetched on the next verify, a failed refresh keeps the old keys); an unknown key id
 * refetches once; at most one fetch attempt per `minRefreshMs` (forged key ids cannot amplify traffic to
 * Snap4ID); concurrent verifies share one in-flight fetch; no keys at all → `keys_unavailable`.
 */
import { createPublicKey } from 'node:crypto';
import {
  WEBHOOK_KEY_ID_RE,
  WEBHOOK_MAX_SKEW_MS,
  verifyWebhook as verifyWebhookSignature,
  type IncomingHeaders,
  type WebhookVerifyReason,
} from '@snap4id-sdk/embed-protocol/node';
import { InvalidArgumentError } from './errors';
import { jobPaidEventId } from './event-id';
import { contractOperations, validateJobPaidEvent } from './schemas';
import { createTransport, defaultSleep, type Transport, type TransportConfig } from './transport';
import type { JobPaidEvent, WebhookKeys, WebhookPublicKey } from './types';

export type { IncomingHeaders };

/** Why a delivery was rejected: the signature reasons of `embed-protocol/node`, plus this package's two. */
export type WebhookRejectReason = WebhookVerifyReason | 'invalid_body' | 'keys_unavailable';

export type WebhookVerifyResult =
  { ok: true; event: JobPaidEvent; keyId: string } | { ok: false; reason: WebhookRejectReason };

export interface WebhookDelivery {
  /** The request headers as received (any case; an array value counts by its first entry). */
  headers: IncomingHeaders;
  /** The raw body bytes exactly as received, never a re-serialised parse (a string is taken as UTF-8). */
  rawBody: string | Uint8Array;
}

export interface WebhookVerifier {
  verify(input: WebhookDelivery): Promise<WebhookVerifyResult>;
}

interface CommonOptions {
  /** Epoch milliseconds. Default `Date.now`. */
  clock?: () => number;
  /** Accepted `|now − x-timestamp|`, inclusive. Default 300 000. */
  maxSkewMs?: number;
}

/** Fixed keys: no fetch, no cache. */
export interface StaticKeysVerifierOptions extends CommonOptions {
  keys: WebhookKeys | readonly WebhookPublicKey[];
}

/** Keys fetched from `keysUrl` (normally `{baseUrl}/api/v1/partner/webhook-keys`) and cached. */
export interface KeysUrlVerifierOptions extends CommonOptions {
  keysUrl: string;
  fetch?: typeof fetch;
  /** Default 3 600 000 (the endpoint's `max-age`). */
  cacheTtlMs?: number;
  /** Minimum time between two fetch attempts. Default 60 000. */
  minRefreshMs?: number;
  /** Timeout of the one fetch attempt. Default 5 000. */
  fetchTimeoutMs?: number;
}

export type WebhookVerifierOptions = StaticKeysVerifierOptions | KeysUrlVerifierOptions;

export const DEFAULT_WEBHOOK_CACHE_TTL_MS = 3_600_000;
export const DEFAULT_WEBHOOK_MIN_REFRESH_MS = 60_000;
export const DEFAULT_WEBHOOK_FETCH_TIMEOUT_MS = 5_000;

/** The contract path of the keys endpoint (`getWebhookKeys`). */
export const WEBHOOK_KEYS_PATH = contractOperations.getWebhookKeys.path;

function invalid(message: string, cause?: unknown): InvalidArgumentError {
  return new InvalidArgumentError({
    operation: 'getWebhookKeys',
    attempts: 0,
    message: `partner-api createWebhookVerifier: ${message}`,
    cause,
  });
}

function checkNumber(name: string, value: unknown, fallback: number, rule: 'positive' | 'non-negative'): number {
  if (value === undefined) return fallback;
  const ok = typeof value === 'number' && Number.isFinite(value) && (rule === 'positive' ? value > 0 : value >= 0);
  if (!ok) throw invalid(`${name} must be a finite ${rule} number`);
  return value;
}

function checkFunction<T>(name: string, value: unknown, fallback: T): T {
  if (value === undefined) return fallback;
  if (typeof value !== 'function') throw invalid(`${name} must be a function`);
  return value as T;
}

function isEd25519PublicKey(pem: unknown): pem is string {
  if (typeof pem !== 'string') return false;
  try {
    return createPublicKey(pem).asymmetricKeyType === 'ed25519';
  } catch {
    return false;
  }
}

/** Key id → PEM of the usable entries: a key id matching the services' pattern, `alg` ed25519 (or absent), an
 * Ed25519 SPKI PEM. Anything else is dropped (never trusted, never an error). */
export function usableWebhookKeys(keys: unknown): Map<string, string> {
  const usable = new Map<string, string>();
  if (!Array.isArray(keys)) return usable;
  for (const entry of keys as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { key_id: keyId, alg, public_key_pem: pem } = entry as Record<string, unknown>;
    if (typeof keyId !== 'string' || !WEBHOOK_KEY_ID_RE.test(keyId)) continue;
    if (alg !== undefined && alg !== 'ed25519') continue;
    if (!isEd25519PublicKey(pem) || usable.has(keyId)) continue;
    usable.set(keyId, pem);
  }
  return usable;
}

/** Step 5: the verified raw body as a `JobPaidEvent` with a derived `event_id`, or `undefined`. */
function parseEvent(rawBody: string | Uint8Array): JobPaidEvent | undefined {
  let text: string;
  try {
    text = typeof rawBody === 'string' ? rawBody : new TextDecoder('utf-8', { fatal: true }).decode(rawBody);
  } catch {
    return undefined;
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!validateJobPaidEvent(body).ok) return undefined;
  const event = body as JobPaidEvent;
  return event.event_id === jobPaidEventId(event.job_id) ? event : undefined;
}

/** Thrown by the cached resolver when there are no keys at all; reported as `keys_unavailable`. */
class KeysUnavailable extends Error {}

type KeyLookup = (keyId: string) => Promise<string | undefined>;

async function verifyWith(
  lookup: KeyLookup,
  input: WebhookDelivery,
  clock: () => number,
  maxSkewMs: number,
): Promise<WebhookVerifyResult> {
  let signature: Awaited<ReturnType<typeof verifyWebhookSignature>>;
  try {
    signature = await verifyWebhookSignature({
      headers: input.headers,
      body: input.rawBody,
      keys: lookup,
      now: clock(),
      maxSkewMs,
    });
  } catch (error) {
    if (error instanceof KeysUnavailable) return { ok: false, reason: 'keys_unavailable' };
    throw error;
  }
  if (!signature.ok) return signature;
  const event = parseEvent(input.rawBody);
  return event === undefined ? { ok: false, reason: 'invalid_body' } : { ok: true, event, keyId: signature.keyId };
}

export interface KeyCacheOptions {
  clock: () => number;
  cacheTtlMs: number;
  minRefreshMs: number;
}

/**
 * The key cache over any fetch of the `webhook-keys` body (it throws on failure). Returns the resolver `/node`
 * calls with a well-formed key id (so a delivery with missing or malformed headers never causes a fetch).
 */
export function createKeyCache(fetchKeys: () => Promise<unknown>, options: KeyCacheOptions): KeyLookup {
  let keys: Map<string, string> | undefined;
  let fetchedAt = 0;
  let lastAttemptAt: number | undefined;
  let inFlight: Promise<void> | undefined;

  function refresh(): Promise<void> {
    if (inFlight !== undefined) return inFlight;
    lastAttemptAt = options.clock();
    inFlight = fetchKeys()
      .then(
        (body) => {
          const fetched = usableWebhookKeys((body as { keys?: unknown } | null)?.keys);
          // A list with no usable key is a failed refresh: the old keys stay.
          if (fetched.size > 0) {
            keys = fetched;
            fetchedAt = options.clock();
          }
        },
        () => undefined, // a failed refresh keeps the old keys
      )
      .finally(() => {
        inFlight = undefined;
      });
    return inFlight;
  }

  /** Wait for a fetch in flight, or start one if the last attempt is at least `minRefreshMs` old. */
  async function refreshIfAllowed(): Promise<boolean> {
    if (inFlight !== undefined) {
      await inFlight;
      return true;
    }
    if (lastAttemptAt !== undefined && options.clock() - lastAttemptAt < options.minRefreshMs) return false;
    await refresh();
    return true;
  }

  return async (keyId) => {
    let refreshed = false;
    if (keys === undefined || options.clock() - fetchedAt > options.cacheTtlMs) {
      refreshed = await refreshIfAllowed();
    }
    if (keys === undefined) throw new KeysUnavailable();
    const known = keys.get(keyId);
    if (known !== undefined || refreshed) return known;
    // Unknown key id: maybe a newly rotated key; look once more after one (rate-limited) refetch.
    if (!(await refreshIfAllowed())) return undefined;
    return keys.get(keyId);
  };
}

/** The settings of a verifier owned by a client (`PartnerClientOptions.webhook`). */
export interface ClientWebhookOptions {
  cacheTtlMs: number;
  minRefreshMs: number;
  fetchTimeoutMs: number;
  maxSkewMs: number;
}

/**
 * The fetch of the keys body through the package transport: unsigned `GET {origin}{basePath}{path}`, one attempt
 * (the delivery itself is retried by Snap4ID), `fetchTimeoutMs`, `redirect: 'manual'`, answer validated against
 * `WebhookKeys` by the transport (any failure throws).
 */
function transportKeyFetch(transport: Transport, path: string): () => Promise<unknown> {
  return async () => (await transport.send({ operation: 'getWebhookKeys', method: 'GET', path, signed: false })).body;
}

function oneAttemptTransport(config: TransportConfig, fetchTimeoutMs: number): Transport {
  return createTransport({
    ...config,
    timeoutMs: fetchTimeoutMs,
    retry: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0 },
  });
}

/**
 * The verifier a `PartnerClient` owns (`client.verifyWebhook`): keys from `{baseUrl}/api/v1/partner/webhook-keys`
 * through the client's checked transport config (its origin, base path, `fetch` and clock), cache settings from
 * `config.webhook`.
 */
export function createClientWebhookVerifier(
  config: TransportConfig & { webhook: ClientWebhookOptions },
): WebhookVerifier {
  const { webhook } = config;
  const lookup = createKeyCache(
    transportKeyFetch(oneAttemptTransport(config, webhook.fetchTimeoutMs), WEBHOOK_KEYS_PATH),
    { clock: config.clock, cacheTtlMs: webhook.cacheTtlMs, minRefreshMs: webhook.minRefreshMs },
  );
  return { verify: (input) => verifyWith(lookup, input, config.clock, webhook.maxSkewMs) };
}

function parseKeysUrl(value: unknown): URL {
  if (typeof value !== 'string') throw invalid('keysUrl must be a string');
  let url: URL;
  try {
    url = new URL(value);
  } catch (cause) {
    throw invalid('keysUrl must be an absolute URL', cause);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw invalid('keysUrl must be an http: or https: URL');
  if (url.username !== '' || url.password !== '') throw invalid('keysUrl must not carry credentials');
  if (url.hash !== '') throw invalid('keysUrl must not carry a fragment');
  return url;
}

/**
 * A `job.paid` verifier. With `keys`: those keys only (entries with a bad id or a non-Ed25519 PEM are dropped; none
 * left throws `InvalidArgumentError`). With `keysUrl`: keys fetched from that URL and cached (see the file comment).
 * Bad options throw `InvalidArgumentError`; `verify` never throws for a bad delivery.
 */
export function createWebhookVerifier(options: WebhookVerifierOptions): WebhookVerifier {
  if (typeof options !== 'object' || options === null) throw invalid('options must be an object');
  const clock = checkFunction('clock', options.clock, Date.now);
  const maxSkewMs = checkNumber('maxSkewMs', options.maxSkewMs, WEBHOOK_MAX_SKEW_MS, 'non-negative');

  if ('keys' in options) {
    const list = Array.isArray(options.keys) ? options.keys : (options.keys as WebhookKeys | undefined)?.keys;
    const keys = usableWebhookKeys(list);
    if (keys.size === 0) throw invalid('keys holds no usable Ed25519 key');
    const lookup: KeyLookup = (keyId) => Promise.resolve(keys.get(keyId));
    return { verify: (input) => verifyWith(lookup, input, clock, maxSkewMs) };
  }

  const url = parseKeysUrl(options.keysUrl);
  const globalFetch = (globalThis as { fetch?: typeof fetch }).fetch;
  const fetchImpl = checkFunction<typeof fetch | undefined>('fetch', options.fetch, globalFetch);
  if (fetchImpl === undefined) throw invalid('no fetch: pass options.fetch (the runtime has no global fetch)');
  const fetchTimeoutMs = checkNumber(
    'fetchTimeoutMs',
    options.fetchTimeoutMs,
    DEFAULT_WEBHOOK_FETCH_TIMEOUT_MS,
    'positive',
  );
  const transport = oneAttemptTransport(
    {
      origin: url.origin,
      basePath: '',
      // Unsigned requests never read the signing identity.
      partnerId: '',
      keyId: '',
      privateKeyPem: '',
      fetch: fetchImpl,
      clock,
      timeoutMs: fetchTimeoutMs,
      retry: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0 },
      sleep: defaultSleep,
      random: Math.random,
      randomUUID: () => '',
    },
    fetchTimeoutMs,
  );
  const lookup = createKeyCache(transportKeyFetch(transport, `${url.pathname}${url.search}`), {
    clock,
    cacheTtlMs: checkNumber('cacheTtlMs', options.cacheTtlMs, DEFAULT_WEBHOOK_CACHE_TTL_MS, 'non-negative'),
    minRefreshMs: checkNumber('minRefreshMs', options.minRefreshMs, DEFAULT_WEBHOOK_MIN_REFRESH_MS, 'non-negative'),
  });
  return { verify: (input) => verifyWith(lookup, input, clock, maxSkewMs) };
}

/** Module-level verifiers of the one-shot `keysUrl` form, one per URL, so its key cache outlives a request. */
const verifiersByUrl = new Map<string, WebhookVerifier>();

/**
 * One-shot form. With `keys`: verify against those keys. With `keysUrl`: a module-level cached verifier per URL
 * (global `fetch`, default cache settings). A long-lived `createWebhookVerifier` or `client.verifyWebhook` is the
 * better fit for a server; this is for scripts and simple handlers.
 */
export function verifyWebhook(
  input: WebhookDelivery & ({ keys: WebhookKeys | readonly WebhookPublicKey[] } | { keysUrl: string }),
): Promise<WebhookVerifyResult> {
  const delivery: WebhookDelivery = { headers: input.headers, rawBody: input.rawBody };
  if ('keys' in input) return createWebhookVerifier({ keys: input.keys }).verify(delivery);
  let verifier = verifiersByUrl.get(input.keysUrl);
  if (verifier === undefined) {
    verifier = createWebhookVerifier({ keysUrl: input.keysUrl });
    verifiersByUrl.set(input.keysUrl, verifier);
  }
  return verifier.verify(delivery);
}
