/** Origin policy and launch URLs. Platform-free. */

/** Origins every build may load: production Snap4ID. */
export const SNAP4ID_ORIGINS = ['https://snap4.id'] as const;
export const DEFAULT_ORIGIN = SNAP4ID_ORIGINS[0];

/**
 * Validates `Snap4IdConfig.trustedOrigins`: each entry an exact `https://host[:port]` origin (no path, query or
 * credentials), returned lowercase. Returns the reason for the first bad entry instead when there is one.
 */
export function parseTrustedOrigins(origins: readonly unknown[]): { origins: string[] } | { error: string } {
  const out: string[] = [];
  for (const entry of origins) {
    if (typeof entry !== 'string' || !TRUSTED_ORIGIN.test(entry)) {
      return {
        error: `trustedOrigins entries must be exact https://host[:port] origins, got ${JSON.stringify(entry)}`,
      };
    }
    out.push(entry.toLowerCase());
  }
  return { origins: out };
}

const TRUSTED_ORIGIN =
  /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::\d{1,5})?$/i;

/** Origin (`scheme://host[:port]`, lowercase) of a URL, or null when it has none. */
export function originOf(url: string): string | null {
  const match = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]+)/i.exec(url);
  return match?.[1] ? match[1].toLowerCase() : null;
}

/**
 * Whether `url` may be loaded: its origin is in the allow-list (`SNAP4ID_ORIGINS` plus the app's build-time
 * `trusted` origins, exact HTTPS origins already validated by `parseTrustedOrigins`). With `dev` (a development
 * build) `http://127.0.0.1[:port]` (a simulator reaching the dev machine) and `http://10.0.2.2[:port]` (the Android emulator's alias for it) are also
 * allowed, for a local Snap4ID, and so are `http` origins on private LAN ranges (192.168.0.0/16, 10.0.0.0/8,
 * 172.16.0.0/12) for a real phone reaching the dev machine over Wi-Fi. With `allowLocal` (`Snap4IdConfig.allowLocalOrigins`)
 * any build accepts `http://127.0.0.1[:port]` and `http://10.0.2.2[:port]` only; public `http` stays refused.
 */
export function checkOrigin(
  url: string,
  options: { dev?: boolean; trusted?: readonly string[]; allowLocal?: boolean } = {},
): boolean {
  const origin = originOf(url);
  if (!origin) return false;
  if ((SNAP4ID_ORIGINS as readonly string[]).includes(origin)) return true;
  if (origin.startsWith('https://') && options.trusted?.includes(origin)) return true;
  if (options.allowLocal === true && LOOPBACK_HTTP_ORIGIN.test(origin)) return true;
  return options.dev === true && DEV_HTTP_ORIGIN.test(origin);
}

/** Loopback only (`allowLocalOrigins`, a release build testing against a local stack): no LAN ranges, no hostnames. */
const LOOPBACK_HTTP_ORIGIN = /^http:\/\/(?:127\.0\.0\.1|10\.0\.2\.2)(?::\d+)?$/;

const OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
/** Dev-only plain-HTTP hosts: loopback, the Android emulator alias, private IPv4 ranges (never hostnames). */
const DEV_HTTP_ORIGIN = new RegExp(
  `^http://(?:127\\.0\\.0\\.1|10\\.0\\.2\\.2|192\\.168\\.${OCTET}\\.${OCTET}|10\\.${OCTET}\\.${OCTET}\\.${OCTET}|172\\.(?:1[6-9]|2\\d|3[01])\\.${OCTET}\\.${OCTET})(?::\\d+)?$`,
);

/** `{origin}/embed/{partner}`, or `{origin}/embed/{partner}/job/{jobId}` to resume (both segments URL-encoded). */
export function launchUrl(origin: string, partnerId: string, jobId?: string): string {
  const base = `${origin.replace(/\/+$/, '')}/embed/${encodeURIComponent(partnerId)}`;
  return jobId ? `${base}/job/${encodeURIComponent(jobId)}` : base;
}
