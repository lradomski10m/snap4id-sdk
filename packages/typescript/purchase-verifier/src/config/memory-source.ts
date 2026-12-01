import { isPartnerId, loadPartnerConfig, loadUnlockKey, type PartnerConfig, type UnlockKey } from './schema';
import type { PartnerConfigSource } from './source';

export interface MemoryPartnerEntry {
  /** The configuration document (validated on every read, like a file). */
  config?: unknown;
  /** The key record document. */
  key?: unknown;
}

/**
 * An in-memory source over raw documents keyed by partner id (tests, the local runner, the self-host example). Each
 * read validates the document, so an invalid entry behaves as an invalid file does.
 */
export function createMemoryConfigSource(entries: Readonly<Record<string, MemoryPartnerEntry>>): PartnerConfigSource {
  const entry = (partnerId: string): MemoryPartnerEntry | undefined =>
    isPartnerId(partnerId) && Object.hasOwn(entries, partnerId) ? entries[partnerId] : undefined;
  return {
    async getConfig(partnerId): Promise<PartnerConfig | null> {
      const raw = entry(partnerId)?.config;
      return raw === undefined ? null : loadPartnerConfig(raw, partnerId, `memory:${partnerId}.config`);
    },
    async getUnlockKey(partnerId): Promise<UnlockKey | null> {
      const raw = entry(partnerId)?.key;
      return raw === undefined ? null : loadUnlockKey(raw, `memory:${partnerId}.key`);
    },
  };
}
