/**
 * Test seams for the transport: a scripted `fetch` that records every request, and deterministic
 * `clock`, `sleep`, `random` and `randomUUID`.
 */

/** One scripted answer. `delayMs` waits before answering (or rejecting); an abort of the request's signal during the
 * wait rejects with the signal's reason, like a real `fetch`. */
export type ScriptedAnswer =
  | { status: number; body?: string | object | undefined; type?: Response['type']; delayMs?: number }
  | { reject: unknown; delayMs?: number };

export interface RecordedRequest {
  method: string;
  url: string;
  /** Header names lower-cased. */
  headers: Record<string, string>;
  /** Body bytes as sent (`undefined` when no body). */
  body: Uint8Array | undefined;
  redirect: RequestInit['redirect'];
  signal: AbortSignal | undefined;
}

export interface FakeFetch {
  fetch: typeof fetch;
  requests: RecordedRequest[];
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('aborted', 'AbortError');
}

function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(abortError(signal));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortError(signal as AbortSignal));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function toBytes(body: unknown): Uint8Array | undefined {
  if (body === undefined || body === null) return undefined;
  if (body instanceof Uint8Array) return new Uint8Array(body);
  if (typeof body === 'string') return new TextEncoder().encode(body);
  throw new TypeError('fake fetch: only Uint8Array or string bodies are recorded');
}

function toHeaders(init: RequestInit['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  new Headers(init).forEach((value, name) => {
    out[name] = value;
  });
  return out;
}

/** A minimal `Response`: the real constructor refuses statuses outside 200–599, which the tests need. */
function fakeResponse(status: number, bodyText: string, type: Response['type']): Response {
  return {
    status,
    ok: status >= 200 && status <= 299,
    type,
    redirected: false,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: () => Promise.resolve(bodyText),
  } as unknown as Response;
}

/**
 * A `fetch` answering request *i* with `script[i]` (or `script(i, request)`); a request past the end of an array
 * script fails the test with an error.
 */
export function fakeFetch(
  script: readonly ScriptedAnswer[] | ((index: number, request: RecordedRequest) => ScriptedAnswer),
): FakeFetch {
  const requests: RecordedRequest[] = [];
  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request: RecordedRequest = {
      method: init?.method ?? 'GET',
      url: String(input),
      headers: toHeaders(init?.headers),
      body: toBytes(init?.body),
      redirect: init?.redirect,
      signal: init?.signal ?? undefined,
    };
    const index = requests.length;
    requests.push(request);
    const answer = typeof script === 'function' ? script(index, request) : script[index];
    if (answer === undefined) throw new Error(`fake fetch: no scripted answer for request #${index + 1}`);
    if (answer.delayMs !== undefined) await wait(answer.delayMs, request.signal);
    else if (request.signal?.aborted === true) throw abortError(request.signal);
    if ('reject' in answer) throw answer.reject;
    const body =
      answer.body === undefined ? '' : typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
    return fakeResponse(answer.status, body, answer.type ?? 'basic');
  };
  return { fetch: impl as typeof fetch, requests };
}

/** A clock starting at `start` and advancing `stepMs` per read (every attempt reads it once). */
export function steppingClock(start = 1_764_000_000_000, stepMs = 1_000): () => number {
  let now = start - stepMs;
  return () => (now += stepMs);
}

/** Distinct lower-case UUID v4s: `00000000-0000-4000-8000-00000000000n`. */
export function sequentialUUIDs(): () => string {
  let n = 0;
  return () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`;
}

/** `random` returning `values` in turn (repeating the last one). */
export function fixedRandom(...values: number[]): () => number {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)] ?? 0;
}

export interface RecordingSleep {
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Every requested delay, in order. */
  delays: number[];
}

/**
 * A `sleep` that records the delay and resolves at once; `onSleep` runs first (e.g. to abort the caller's signal
 * mid-backoff). Rejects with the signal's reason when the signal is (or becomes) aborted.
 */
export function recordingSleep(onSleep?: (delay: number, index: number) => void): RecordingSleep {
  const delays: number[] = [];
  const sleep = async (ms: number, signal?: AbortSignal): Promise<void> => {
    delays.push(ms);
    onSleep?.(ms, delays.length - 1);
    if (signal?.aborted === true) throw abortError(signal);
  };
  return { sleep, delays };
}

/** A `sleep` that never resolves on its own and ignores the signal (the transport must not rely on it). */
export function hangingSleep(): (ms: number) => Promise<void> {
  return () => new Promise<void>(() => undefined);
}
