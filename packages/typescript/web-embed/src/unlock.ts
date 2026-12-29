/**
 * Asks the partner to unlock the photo: its endpoint, or its own function. The answer only changes the text on the
 * page's screen; what unlocks the photo is the partner backend's signed call.
 */
import type { Options, UnlockReply, UnlockRequest } from './types';

/** `unavailable` = no usable answer. */
export type UnlockOutcome = UnlockReply['status'] | 'unavailable';

export const UNLOCK_TIMEOUT_MS = 20_000;
export const UNLOCK_RETRY_DELAYS_MS = [1_000, 3_000] as const;

const HTTP_STATUS: Readonly<Record<UnlockReply['status'], number>> = { unlocked: 200, pending: 202, denied: 403 };

/** The answer's status, if it is one of the three; with `http`, only when the HTTP status says the same. */
function readReply(reply: unknown, http?: number): UnlockOutcome {
  const status = (reply as Partial<UnlockReply> | null | undefined)?.status;
  const known = typeof status === 'string' && Object.hasOwn(HTTP_STATUS, status);
  if (known && (http ?? HTTP_STATUS[status]) === HTTP_STATUS[status]) return status;
  console.warn('Snap4ID: unexpected unlock answer', http ?? '', status);
  return 'unavailable';
}

export interface UnlockTarget extends Pick<Options, 'unlock' | 'unlockHeaders'> {
  /** Absolute, already checked. */
  unlockUrl: string | undefined;
}

/**
 * Calls `done` once, unless stopped first. Stopping starts no new attempt and drops the answer, but doesn't abort the
 * running request: the partner may already have unlocked.
 */
export function runUnlock(
  target: UnlockTarget,
  { jobId, paymentRef }: UnlockRequest,
  done: (outcome: UnlockOutcome) => void,
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Rejects when another attempt may help. */
  const call = async (signal: AbortSignal): Promise<UnlockOutcome> => {
    if (target.unlock) return readReply(await target.unlock({ jobId, paymentRef }));
    let headers: Headers;
    try {
      headers = new Headers(target.unlockHeaders?.());
    } catch (error) {
      console.error('Snap4ID: unlockHeaders failed', error);
      return 'unavailable';
    }
    headers.set('Content-Type', 'application/json');
    headers.set('X-Snap4ID-Embed', '1');
    const response = await fetch(target.unlockUrl as string, {
      method: 'POST',
      credentials: 'include',
      redirect: 'error',
      headers,
      body: JSON.stringify({ jobId, paymentRef }),
      signal,
    });
    const { status } = response;
    if (status === 429 || status >= 500) throw new Error(`HTTP ${status}`);
    const body = await response.text();
    let reply: unknown;
    try {
      reply = JSON.parse(body);
    } catch {
      // Not JSON: no usable answer.
    }
    return readReply(reply, status);
  };

  const attempt = async (retries: readonly number[]): Promise<void> => {
    let outcome: UnlockOutcome = 'unavailable';
    let retry = false;
    try {
      const abort = new AbortController();
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('timeout'));
          abort.abort();
        }, UNLOCK_TIMEOUT_MS);
      });
      outcome = await Promise.race([call(abort.signal), timeout]);
    } catch (error) {
      retry = true;
      if (!stopped) console.warn('Snap4ID: unlock attempt failed', error);
    }
    if (stopped) return;
    clearTimeout(timer);
    const [delay, ...later] = retries;
    if (retry && delay !== undefined) timer = setTimeout(() => void attempt(later), delay);
    else done(outcome);
  };

  // Later, so that a partner function that closes the session finds it fully set up.
  queueMicrotask(() => {
    if (!stopped) void attempt(UNLOCK_RETRY_DELAYS_MS);
  });
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
