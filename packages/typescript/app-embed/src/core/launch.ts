import type { JobPlace } from './models';
import { checkOrigin, launchUrl, originOf } from './origin';

export interface LaunchOptions {
  /** Resume a known job; omitted for a new one. */
  jobId?: string;
  /** Adds `?auto=1` so the fake page progresses by itself (automated runs of the test host). */
  auto?: boolean;
}

/** Launch URL: new `{origin}/embed/{partner}`, resume `{origin}/embed/{partner}/job/{jobId}`. */
export function buildLaunchUrl(origin: string, partnerId: string, options: LaunchOptions = {}): string {
  const url = launchUrl(origin, partnerId, options.jobId);
  return options.auto ? `${url}?auto=1` : url;
}

/** What a WebView needs to open a Snap4ID session. */
export interface Launch extends JobPlace {
  url: string;
  /** Only this origin may be navigated to or send messages. */
  allowedOrigin: string;
  /** Whether the origin policy allows it for this build; a rejected launch is never loaded (`origin_rejected`). */
  allowed: boolean;
}

/** The launch of a session on `place` (a new job on the client's place, a resumed one on its own). */
export function launchFor(
  place: JobPlace,
  options: LaunchOptions & { dev?: boolean; trustedOrigins?: readonly string[]; allowLocalOrigins?: boolean } = {},
): Launch {
  const base = place.origin.replace(/\/+$/, '');
  const allowedOrigin = originOf(base) ?? base.toLowerCase();
  const url = buildLaunchUrl(allowedOrigin, place.partnerId, options);
  return {
    url,
    allowedOrigin,
    origin: allowedOrigin,
    partnerId: place.partnerId,
    // Exact origins only: a base URL with a path is not an origin.
    allowed:
      allowedOrigin === base.toLowerCase() &&
      checkOrigin(url, {
        dev: options.dev === true,
        trusted: options.trustedOrigins ?? [],
        allowLocal: options.allowLocalOrigins === true,
      }),
  };
}
