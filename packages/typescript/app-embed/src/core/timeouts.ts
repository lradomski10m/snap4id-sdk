/**
 * Bounds on every port call that waits on the network (constitution IV: nothing waits forever). The adapters apply the
 * same bounds where they can cancel the work; the core applies them again so a port that never answers cannot leave a
 * job "busy" or a delivery in flight, whatever adapter is plugged in.
 */

/** Backend trust mode: POST /purchases. */
export const BACKEND_TIMEOUT_MS = 15_000;
/** One file download. Generous: a print sheet PDF over a slow mobile link. */
export const DOWNLOAD_TIMEOUT_MS = 60_000;
/**
 * A pending store purchase older than this no longer blocks a new purchase request. StoreKit reports nothing when an
 * "Ask to Buy" request is declined or expires (Apple expires them after 24 hours), so without this a declined pending
 * purchase would answer "pending" forever.
 */
export const PENDING_STALE_MS = 24 * 60 * 60 * 1000;

/** Reason text of a timed-out backend call (the purchase result reads `backend: timeout`). */
export const TIMEOUT_MESSAGE = 'timeout';

export interface Timeouts {
  backendMs: number;
  downloadMs: number;
  pendingStaleMs: number;
}

export const DEFAULT_TIMEOUTS: Timeouts = {
  backendMs: BACKEND_TIMEOUT_MS,
  downloadMs: DOWNLOAD_TIMEOUT_MS,
  pendingStaleMs: PENDING_STALE_MS,
};

/** Settles like `work`, or rejects with `onTimeout()` once `ms` passed. The timer never outlives the call. */
export function withTimeout<T>(work: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(onTimeout()), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}
