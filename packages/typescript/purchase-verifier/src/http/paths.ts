/**
 * Routing of the verifier's HTTP surface. One optional leading
 * `/verifier` segment is stripped (the hosted path under the Firebase Hosting rewrite); what remains must be exactly a
 * known route. No other normalisation: no trailing slash, no percent-decoding, no second prefix.
 */

export type Route = 'receipts' | 'health';

/** The methods each route answers, besides `OPTIONS` (CORS preflight). */
export const ROUTE_METHODS: Readonly<Record<Route, readonly string[]>> = Object.freeze({
  receipts: Object.freeze(['POST']),
  health: Object.freeze(['GET']),
});

const ROUTES: Readonly<Record<string, Route>> = Object.freeze({
  '/v1/receipts': 'receipts',
  '/v1/health': 'health',
});

/** The one prefix the hosted rewrite adds (`https://{env host}/verifier`). */
export const HOSTED_PREFIX = '/verifier';

/**
 * The route of a request path (query string and fragment ignored), or `null` for any other path
 * (`404 not_found`).
 */
export function matchRoute(rawPath: string): Route | null {
  const end = rawPath.search(/[?#]/);
  let path = end === -1 ? rawPath : rawPath.slice(0, end);
  if (path.startsWith(`${HOSTED_PREFIX}/`)) path = path.slice(HOSTED_PREFIX.length);
  return Object.hasOwn(ROUTES, path) ? ROUTES[path]! : null;
}
