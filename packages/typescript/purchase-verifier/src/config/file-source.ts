import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  isPartnerId,
  loadPartnerConfig,
  loadUnlockKey,
  parseJsonQuietly,
  type PartnerConfig,
  type UnlockKey,
} from './schema';
import type { PartnerConfigSource } from './source';

async function readIfPresent(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * Reads `<dir>/<partner_id>.config.json` and `<dir>/<partner_id>.key.json` (self-host, local runner). Missing file ⇒
 * null; invalid file ⇒ `ConfigInvalid` naming the path. File names are built only from a validated partner id, so no
 * request value can reach outside `dir`.
 */
export function createFileConfigSource(dir: string): PartnerConfigSource {
  return {
    async getConfig(partnerId): Promise<PartnerConfig | null> {
      if (!isPartnerId(partnerId)) return null;
      const path = join(dir, `${partnerId}.config.json`);
      const text = await readIfPresent(path);
      return text === null ? null : loadPartnerConfig(parseJsonQuietly(text, path), partnerId, path);
    },
    async getUnlockKey(partnerId): Promise<UnlockKey | null> {
      if (!isPartnerId(partnerId)) return null;
      const path = join(dir, `${partnerId}.key.json`);
      const text = await readIfPresent(path);
      return text === null ? null : loadUnlockKey(parseJsonQuietly(text, path), path);
    },
  };
}
