/** Replay protection for Partner API requests: one use per `(partner id, request id)` within the window. */

/** A request id may not repeat within 10 minutes (services `NONCE_TTL_MS`). */
export const NONCE_WINDOW_MS = 600_000;

/**
 * Records request ids. `consume` returns `true` when the id is fresh (and records it), `false` on a replay.
 * `verifyRequest` calls it only after the signature verified, so unauthenticated traffic never writes to it.
 * Implementations backed by shared storage (Redis, Firestore) must make check-and-record atomic.
 */
export interface NonceStore {
  consume(partnerId: string, requestId: string, now: number): Promise<boolean>;
}

export interface MemoryNonceStoreOptions {
  /** How long a consumed id stays a replay, in ms. Default `NONCE_WINDOW_MS`. */
  windowMs?: number;
}

/** In-process nonce store for tests and single-instance fakes. Expired entries are evicted as time advances. */
export function createMemoryNonceStore(options: MemoryNonceStoreOptions = {}): NonceStore {
  const windowMs = options.windowMs ?? NONCE_WINDOW_MS;
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new RangeError('windowMs must be a positive number');
  /** Key → time it stops being a replay. Insertion order ≈ expiry order, so eviction stops at the first live entry. */
  const seen = new Map<string, number>();

  const evict = (now: number): void => {
    for (const [key, expiresAt] of seen) {
      if (expiresAt > now) break;
      seen.delete(key);
    }
  };

  return {
    consume(partnerId, requestId, now) {
      evict(now);
      // JSON keeps the pair unambiguous whatever characters the ids contain.
      const key = JSON.stringify([partnerId, requestId]);
      const expiresAt = seen.get(key);
      if (expiresAt !== undefined && expiresAt > now) return Promise.resolve(false);
      seen.delete(key);
      seen.set(key, now + windowMs);
      return Promise.resolve(true);
    },
  };
}
