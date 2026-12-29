/**
 * The `job.paid` dispatcher. One delivery per job, state in the job snapshot:
 * `pending` (retrying) → `delivered` (2xx) | `dropped` (410: the partner no longer wants it) | `exhausted` (10 minutes
 * of failures). A job in any final state is never POSTed again, also after a restart. The body is serialised once and
 * resent byte-identical; the signature headers are made per attempt. Backoff starts at 1 s and doubles to 30 s;
 * 5xx, other 4xx, network errors and timeouts retry. `fetch`, `sleep` and the clock are injectable.
 */
import { serializeJobPaidEvent, type JobPaidEventFields } from '@snap4id-sdk/partner-api/contract';
import { signWebhook } from '@snap4id-sdk/embed-protocol/node';
import type { StoredJob, WebhookDeliveryState } from './jobs';
import type { WebhookSigningKey } from './webhook-keys';

export const WEBHOOK_INITIAL_DELAY_MS = 1_000;
export const WEBHOOK_MAX_DELAY_MS = 30_000;
export const WEBHOOK_GIVE_UP_MS = 10 * 60_000;
export const WEBHOOK_ATTEMPT_TIMEOUT_MS = 5_000;

export interface DispatcherOptions {
  key: Pick<WebhookSigningKey, 'keyId' | 'privateKeyPem'>;
  /** Reads the current job, so a retry sees a reset store. */
  readJob: (jobId: string) => StoredJob | undefined;
  /** Persists the job with its new delivery state. */
  writeJob: (job: StoredJob) => void;
  fetch?: typeof fetch;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
  attemptTimeoutMs?: number;
  log?: (message: string) => void;
}

const defaultSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

export interface WebhookDispatcher {
  /** Start delivering `job.paid` for a paid job to `url` (no-op: no url, not paid, or already in a final state). */
  dispatch(job: StoredJob, url: string | undefined): void;
  /** Resolves when no delivery is running. */
  idle(): Promise<void>;
  /** Abort every running delivery (state stays `pending`); new deliveries may start afterwards. */
  reset(): void;
}

/** Who took the payment and when: the partner's unlock, or the user's own payment (`snap4id`, no payment ref). */
function eventFields(job: StoredJob, fallbackTime: string): JobPaidEventFields {
  const base = { job_id: job.jobId, order_code: job.orderCode };
  if (job.payment?.provider === 'stripe') {
    return { ...base, paid_at: job.payment.data.verified_at ?? fallbackTime, payment: 'snap4id', payment_ref: null };
  }
  const data = job.payment?.data;
  return {
    ...base,
    paid_at: data?.unlocked_at ?? fallbackTime,
    payment: 'partner',
    payment_ref: data?.unlock_payment_ref ?? '',
  };
}

const isFinal = (state: WebhookDeliveryState | undefined): boolean =>
  state?.status === 'delivered' || state?.status === 'dropped' || state?.status === 'exhausted';

export function createWebhookDispatcher(options: DispatcherOptions): WebhookDispatcher {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const attemptTimeoutMs = options.attemptTimeoutMs ?? WEBHOOK_ATTEMPT_TIMEOUT_MS;
  const log = options.log ?? (() => undefined);
  let controller = new AbortController();
  const running = new Set<Promise<void>>();

  function record(jobId: string, state: WebhookDeliveryState, signal: AbortSignal): void {
    const job = options.readJob(jobId);
    if (!job || signal.aborted) return;
    options.writeJob({ ...job, webhook: state });
  }

  async function attempt(url: string, body: string): Promise<'ok' | 'gone' | 'retry'> {
    try {
      const headers = signWebhook({
        privateKeyPem: options.key.privateKeyPem,
        keyId: options.key.keyId,
        body,
        now: now(),
      });
      const response = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(attemptTimeoutMs),
      });
      if (response.status >= 200 && response.status <= 299) return 'ok';
      return response.status === 410 ? 'gone' : 'retry';
    } catch {
      return 'retry';
    }
  }

  async function deliver(job: StoredJob, url: string, signal: AbortSignal): Promise<void> {
    const body = serializeJobPaidEvent(eventFields(job, new Date(now()).toISOString()));
    const startedAt = now();
    let attempts = 0;
    let delay = WEBHOOK_INITIAL_DELAY_MS;
    for (;;) {
      const outcome = await attempt(url, body);
      attempts += 1;
      if (signal.aborted) return;
      if (outcome === 'ok') return record(job.jobId, { status: 'delivered', attempts }, signal);
      if (outcome === 'gone') return record(job.jobId, { status: 'dropped', attempts }, signal);
      if (now() - startedAt + delay > WEBHOOK_GIVE_UP_MS) {
        log(`webhook ${job.jobId}: giving up after ${attempts} attempts`);
        return record(job.jobId, { status: 'exhausted', attempts }, signal);
      }
      record(job.jobId, { status: 'pending', attempts }, signal);
      try {
        await sleep(delay, signal);
      } catch {
        return;
      }
      delay = Math.min(delay * 2, WEBHOOK_MAX_DELAY_MS);
    }
  }

  return {
    dispatch(job, url) {
      if (!url || job.status !== 'paid' || isFinal(job.webhook)) return;
      const { signal } = controller;
      const run: Promise<void> = deliver(job, url, signal)
        .catch((error: unknown) =>
          log(`webhook ${job.jobId}: ${error instanceof Error ? error.message : String(error)}`),
        )
        .finally(() => running.delete(run));
      running.add(run);
    },
    async idle() {
      while (running.size > 0) await Promise.all([...running]);
    },
    reset() {
      controller.abort();
      controller = new AbortController();
    },
  };
}
