/**
 * The one request path of the client: sign each attempt with `embed-protocol/node`'s
 * `signRequest` (fresh `x-request-id` and `x-timestamp`, same body bytes), send with `redirect: 'manual'` and a
 * per-attempt timeout, retry `5xx` / timeouts / network failures with equal-jitter backoff, honour the caller's
 * `signal`, and classify the answer against the contract (`schemas.ts`, `errors.ts`).
 */
import { signRequest } from '@snap4id-sdk/embed-protocol/node';
import {
  AbortedError,
  InvalidResponseError,
  NetworkError,
  ServerError,
  TimeoutError,
  errorFor,
  type PartnerApiError,
} from './errors';
import { validateResponse, type OperationId } from './schemas';

export interface RetryPolicy {
  /** Attempts in all (first + retries), ≥ 1. */
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

/** Everything the transport needs, already checked (see `client.ts`). */
export interface TransportConfig {
  /** `origin` of the base URL, e.g. `https://snap4.id`. */
  origin: string;
  /** Path prefix of the base URL with no trailing `/` (`''` when none). Prepended to every operation path. */
  basePath: string;
  partnerId: string;
  keyId: string;
  /** PKCS#8 PEM of the partner's Ed25519 key (checked at construction). */
  privateKeyPem: string;
  fetch: typeof fetch;
  clock: () => number;
  timeoutMs: number;
  retry: RetryPolicy;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  random: () => number;
  randomUUID: () => string;
}

export interface TransportRequest {
  operation: OperationId;
  method: string;
  /** Operation path appended to the base path, sent and signed exactly as given (no encoding, no normalisation). */
  path: string;
  /** The body bytes, serialised once by the caller ({@link encodeJson}); the same bytes go on every attempt. */
  body?: Uint8Array | undefined;
  /** `false` for the unsigned `GET webhook-keys`. Default `true`. */
  signed?: boolean | undefined;
  signal?: AbortSignal | undefined;
}

export interface TransportResponse {
  status: number;
  /** The parsed JSON body, valid against the contract's schema for `(operation, status)`. */
  body: unknown;
  attempts: number;
  /** `x-request-id` of the successful attempt (unsigned requests: `undefined`). */
  requestId: string | undefined;
}

export interface Transport {
  send(request: TransportRequest): Promise<TransportResponse>;
}

/** Compact JSON as UTF-8 bytes: the one serialisation of a request body. */
export function encodeJson(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

/** Delay before retry `n` (n ≥ 1): `min(maxDelayMs, baseDelayMs × 2^(n−1)) × (0.5 + 0.5 × random)` (equal jitter). */
export function backoffDelay(retry: number, policy: RetryPolicy, random: () => number): number {
  const ceiling = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** (retry - 1));
  return ceiling * (0.5 + 0.5 * random());
}

/** `setTimeout` that rejects with the signal's reason when it aborts. */
export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(signal.reason);
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const ABORTED = Symbol('aborted');

/** Race `promise` against `signal`; resolves to {@link ABORTED} when the signal fires first (an injected `sleep` may
 * ignore the signal, so the transport never relies on it). */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T | typeof ABORTED> {
  if (signal === undefined) return promise;
  if (signal.aborted) {
    promise.catch(() => undefined); // its rejection (the abort) is reported as ABORTED instead
    return Promise.resolve(ABORTED);
  }
  return new Promise((resolve, reject) => {
    const onAbort = (): void => resolve(ABORTED);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) resolve(ABORTED);
        else reject(error);
      },
    );
  });
}

/** Outcome of one attempt that may be retried. */
type Retryable = { kind: 'server'; status: number } | { kind: 'timeout' } | { kind: 'network'; cause: unknown };

type AttemptResult =
  | { kind: 'done'; response: TransportResponse }
  | { kind: 'fail'; error: PartnerApiError }
  | { kind: 'retry'; outcome: Retryable };

export function createTransport(config: TransportConfig): Transport {
  async function attempt(
    request: TransportRequest,
    attempts: number,
    requestId: string | undefined,
    headers: Record<string, string>,
  ): Promise<AttemptResult | typeof ABORTED> {
    const callerSignal = request.signal;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error(`attempt timed out after ${config.timeoutMs} ms`));
    }, config.timeoutMs);
    const onCallerAbort = (): void => controller.abort(callerSignal?.reason);
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
    const context = { attempts, requestId };
    try {
      let status: number;
      let bodyText: string;
      try {
        const response = await config.fetch(`${config.origin}${config.basePath}${request.path}`, {
          method: request.method,
          headers,
          // A byte body is a valid fetch body; the cast only reconciles the Node and DOM `BodyInit` typings.
          ...(request.body === undefined ? {} : { body: request.body as NonNullable<RequestInit['body']> }),
          redirect: 'manual',
          signal: controller.signal,
        });
        // A manual redirect may surface as an opaque response (status 0) in some runtimes; Node gives the 3xx.
        status = response.type === 'opaqueredirect' ? 0 : response.status;
        bodyText = await response.text();
      } catch (cause) {
        if (callerSignal?.aborted === true) return ABORTED;
        if (timedOut) return { kind: 'retry', outcome: { kind: 'timeout' } };
        return { kind: 'retry', outcome: { kind: 'network', cause } };
      }
      if (status >= 500 && status <= 599) return { kind: 'retry', outcome: { kind: 'server', status } };
      if (status >= 200 && status <= 299) {
        const init = { operation: request.operation, status, ...context };
        let body: unknown;
        try {
          body = JSON.parse(bodyText);
        } catch (cause) {
          return { kind: 'fail', error: new InvalidResponseError({ ...init, cause }) };
        }
        const valid = validateResponse(request.operation, status, body);
        if (!valid.ok) {
          return { kind: 'fail', error: new InvalidResponseError({ ...init, validationErrors: valid.errors }) };
        }
        return { kind: 'done', response: { status, body, ...context } };
      }
      return { kind: 'fail', error: errorFor(request.operation, status, bodyText, context) };
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    }
  }

  function exhausted(operation: OperationId, outcome: Retryable, attempts: number, requestId: string | undefined) {
    const init = { operation, attempts, requestId };
    switch (outcome.kind) {
      case 'server':
        return new ServerError({ ...init, status: outcome.status });
      case 'timeout':
        return new TimeoutError(init);
      case 'network':
        return new NetworkError({ ...init, cause: outcome.cause });
    }
  }

  async function send(request: TransportRequest): Promise<TransportResponse> {
    const { operation, signal } = request;
    const signed = request.signed ?? true;
    const body = request.body ?? new Uint8Array(0);
    let attempts = 0;
    let requestId: string | undefined;
    const aborted = () => new AbortedError({ operation, attempts, requestId, cause: signal?.reason });

    for (;;) {
      if (signal?.aborted === true) throw aborted();
      attempts += 1;
      const headers: Record<string, string> = { accept: 'application/json' };
      if (request.body !== undefined) headers['content-type'] = 'application/json';
      if (signed) {
        requestId = config.randomUUID();
        Object.assign(
          headers,
          signRequest({
            privateKeyPem: config.privateKeyPem,
            partnerId: config.partnerId,
            keyId: config.keyId,
            method: request.method,
            path: `${config.basePath}${request.path}`,
            body,
            now: config.clock(),
            requestId,
          }),
        );
      }

      const result = await attempt(request, attempts, requestId, headers);
      if (result === ABORTED) throw aborted();
      if (result.kind === 'done') return result.response;
      if (result.kind === 'fail') throw result.error;
      if (attempts >= config.retry.maxAttempts) throw exhausted(operation, result.outcome, attempts, requestId);

      const delay = backoffDelay(attempts, config.retry, config.random);
      const slept = await untilAborted(config.sleep(delay, signal), signal);
      if (slept === ABORTED) throw aborted();
    }
  }

  return { send };
}
