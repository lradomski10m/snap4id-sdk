/**
 * The configuration port: configuration and unlock key by partner id. Implementations: memory
 * and file directory (this package), Secret Manager (the hosted service). The verifier never reads core Firestore.
 *
 * Contract for every implementation:
 * - an id that is not a valid partner id resolves to null without touching the backing store (it is never used to
 *   build a file name or a secret name);
 * - a missing document resolves to null;
 * - a document that fails its format rejects with `ConfigInvalid`; any other failure (I/O, permissions) rejects with
 *   that error. Callers answer `unknown_partner` for a null configuration and `internal_error` for the rest.
 */
import type { PartnerConfig, UnlockKey } from './schema';

export interface PartnerConfigSource {
  getConfig(partnerId: string): Promise<PartnerConfig | null>;
  getUnlockKey(partnerId: string): Promise<UnlockKey | null>;
}
