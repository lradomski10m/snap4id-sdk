/**
 * CORS allow-list. Exact origins plus the preview channels
 * `https://<site>--<channel>.web.app` of configured Hosting sites. Never `*`, never credentials. Matching is on the
 * whole `Origin` string: no prefix, suffix, case-folding or scheme upgrade, so `https://site.web.app.evil.test`,
 * `https://evil--x.web.app` and the `http:` twin of an `https:` origin are all refused.
 */

/** The allow-list; `RuntimeConfig` satisfies it. */
export interface CorsPolicy {
  /** Exact origins (`scheme://host[:port]`). */
  readonly allowedOrigins: readonly string[];
  /** Hosting site names whose preview channels are allowed. */
  readonly previewSites: readonly string[];
}

export const CORS_ALLOW_METHODS = 'POST, GET';
export const CORS_ALLOW_HEADERS = 'content-type, x-firebase-appcheck';
export const CORS_MAX_AGE_SECONDS = 600;

/** A preview channel origin; the site part holds no `--` (a site name cannot), so the first `--` splits. */
const PREVIEW_ORIGIN = /^https:\/\/([a-z0-9-]+?)--[a-z0-9-]+\.web\.app$/;

export interface CorsMatcher {
  isAllowed(origin: string): boolean;
}

export function createCorsMatcher(policy: CorsPolicy): CorsMatcher {
  const exact = new Set(policy.allowedOrigins);
  const sites = new Set(policy.previewSites);
  return {
    isAllowed(origin) {
      if (exact.has(origin)) return true;
      const preview = PREVIEW_ORIGIN.exec(origin);
      return preview !== null && sites.has(preview[1]!);
    },
  };
}

/** Headers of every answer to an allowed origin (`Vary: Origin` is added to every answer by the handler). */
export function corsHeaders(origin: string): Record<string, string> {
  return { 'access-control-allow-origin': origin };
}

/** Headers of a preflight answer to an allowed origin. */
export function preflightHeaders(origin: string): Record<string, string> {
  return {
    ...corsHeaders(origin),
    'access-control-allow-methods': CORS_ALLOW_METHODS,
    'access-control-allow-headers': CORS_ALLOW_HEADERS,
    'access-control-max-age': String(CORS_MAX_AGE_SECONDS),
  };
}
