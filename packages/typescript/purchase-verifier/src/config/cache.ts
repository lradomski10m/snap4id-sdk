import type { PartnerConfig, UnlockKey } from './schema';
import type { PartnerConfigSource } from './source';

export const DEFAULT_CONFIG_TTL_MS = 60_000;

export interface CacheOptions {
  /** How long an answer (a miss included) is reused. Default 60 s (core applies a key revocation within 60 s). */
  ttlMs?: number;
  /** Clock in milliseconds; injectable for tests. Default `Date.now`. */
  now?: () => number;
}

export interface CachedPartnerConfigSource extends PartnerConfigSource {
  /** Forget the cached key of a partner, so the next read goes to the source (after a core `401`). */
  invalidateKey(partnerId: string): void;
}

interface Entry<T> {
  expiresAt: number;
  value: Promise<T>;
}

/**
 * Caches a source's answers for `ttlMs`, misses (null) included. Failures are not cached: a rejected read is dropped
 * at once, so the next request retries the source. Concurrent reads of the same entry share one source call.
 */
export function withCache(source: PartnerConfigSource, options: CacheOptions = {}): CachedPartnerConfigSource {
  const ttlMs = options.ttlMs ?? DEFAULT_CONFIG_TTL_MS;
  const now = options.now ?? Date.now;
  const configs = new Map<string, Entry<PartnerConfig | null>>();
  const keys = new Map<string, Entry<UnlockKey | null>>();

  function cached<T>(map: Map<string, Entry<T>>, partnerId: string, read: () => Promise<T>): Promise<T> {
    const hit = map.get(partnerId);
    if (hit && hit.expiresAt > now()) return hit.value;
    const entry: Entry<T> = { expiresAt: now() + ttlMs, value: read() };
    map.set(partnerId, entry);
    entry.value.catch(() => {
      if (map.get(partnerId) === entry) map.delete(partnerId);
    });
    return entry.value;
  }

  return {
    getConfig: (partnerId) => cached(configs, partnerId, () => source.getConfig(partnerId)),
    getUnlockKey: (partnerId) => cached(keys, partnerId, () => source.getUnlockKey(partnerId)),
    invalidateKey(partnerId) {
      keys.delete(partnerId);
    },
  };
}
