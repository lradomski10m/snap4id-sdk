/**
 * The origin gate: may the site around this page embed it? A security boundary, together with the `frame-ancestors`
 * header: until it passes, the page shows, asks and sends nothing. Pure; the page decides when to ask.
 */
export interface ParentOriginCheck {
  /** `event.origin` of the parent's `connect`. */
  origin: string;
  /** `readAncestorOrigins(window)`; null when the browser doesn't tell. */
  ancestorOrigins: readonly string[] | null;
  /** The partner config's `web.allowed_origins`, exactly as the server sent them. */
  allowedOrigins: readonly string[];
}

export type ParentOriginResult = { ok: true } | { ok: false; reason: 'origin_not_allowed' };

/**
 * Passes only when the parent and every known ancestor are in the list. Exact string comparison: no wildcard, no
 * normalising, no default port. `"null"` (a sandboxed or `file:` page) and `""` never pass, not even when listed. The
 * ancestors catch a hostile site that frames the partner's page.
 */
export function checkParentOrigin({ origin, ancestorOrigins, allowedOrigins }: ParentOriginCheck): ParentOriginResult {
  const allowed = (candidate: unknown): boolean =>
    typeof candidate === 'string' &&
    candidate !== '' &&
    candidate !== 'null' &&
    Array.isArray(allowedOrigins) &&
    allowedOrigins.includes(candidate);
  const passed = allowed(origin) && (ancestorOrigins === null || ancestorOrigins.every(allowed));
  return passed ? { ok: true } : { ok: false, reason: 'origin_not_allowed' };
}

/**
 * The origins of every frame above this one, the parent first (`location.ancestorOrigins`). Null when the browser has
 * no such list or reading it throws; then only the parent's origin can be checked.
 */
export function readAncestorOrigins(window: object): string[] | null {
  try {
    const list = (window as { location?: { ancestorOrigins?: ArrayLike<string> } }).location?.ancestorOrigins;
    return list ? Array.from(list) : null;
  } catch {
    return null;
  }
}
