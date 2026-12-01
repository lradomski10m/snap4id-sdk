/**
 * Identifiers on the wire, declared as patterns (not refinements) so they survive the JSON Schema export.
 *
 * Snap4ID job ids: a bare UUID (legacy, pre-residency) or `{zone}-{uuid}` where the zone is exactly two lowercase
 * letters (data residency in Snap4ID's services). A host never computes a zone and never derives anything from a job
 * id; it only carries it. Purchases are bound to a payment ref (a UUID v4 issued per payment attempt), not to the
 * job id.
 */
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** A Snap4ID job id, lower case: `^(?:[a-z]{2}-)?<uuid>$`. Group 1 is the zone, group 2 the UUID. */
export const JOB_ID_PATTERN = new RegExp(`^(?:([a-z]{2})-)?(${UUID})$`);

/** A lower-case UUID v4 (version nibble 4, RFC 4122 variant). The canonical form of a payment ref. */
export const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface ParsedJobId {
  /** Residency zone token, or null for a legacy bare-UUID job. */
  zone: string | null;
  uuid: string;
}

export function parseJobId(jobId: string): ParsedJobId | null {
  const match = JOB_ID_PATTERN.exec(jobId);
  if (!match) return null;
  return { zone: match[1] ?? null, uuid: match[2] as string };
}

export function isJobId(value: unknown): value is string {
  return typeof value === 'string' && JOB_ID_PATTERN.test(value);
}

/** True for a lower-case UUID v4; upper case, other versions and other variants are rejected. */
export function isUuidV4(value: unknown): value is string {
  return typeof value === 'string' && UUID_V4_PATTERN.test(value);
}

/** A random lower-case UUID v4; uses `crypto.randomUUID` where the runtime has it (React Native's Hermes may not). */
export function randomUuid(): string {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID().toLowerCase();
  const hex = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) out += '-';
    else if (i === 14) out += '4';
    else if (i === 19) out += hex[(Math.random() * 4) | 8];
    else out += hex[(Math.random() * 16) | 0];
  }
  return out;
}
