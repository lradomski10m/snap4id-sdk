/**
 * The bridge log's privacy filter: what a log entry may keep of a bridge message. Every entry goes through
 * `redactForLog` before it is stored or handed to the app's `onBridgeMessage`; the wire is untouched.
 *
 * Removed: receipts (`{kind, redacted: true}`, as the Snap4ID web app logs them), store secrets wherever they appear
 * (JWS, Play `originalJson` / `signature`, purchase tokens), compact JWS / JWT and PEM blocks inside any text, and the
 * query string and fragment of every http(s) URL (signed artifact links carry their signature there). Text that looks
 * like JSON is parsed and filtered the same way; if it does not parse it is dropped rather than risk keeping a receipt.
 *
 * Kept: message types, job ids, payment refs and store bindings (the same lower-case UUID; correlation ids the app
 * already gets in `onError` for refunds, not credentials), product ids, prices, consent flags, artifact codes and
 * file names, and URL origins and paths.
 */

export const REDACTED = '[redacted]';

/** Keys whose value is a store secret, at any depth. */
const SECRET_KEYS: ReadonlySet<string> = new Set([
  'jws',
  'originalJson',
  'signature',
  'purchaseToken',
  'accountToken',
  'token',
  'accessToken',
  'idToken',
  'authorization',
]);

const PEM = /-----BEGIN [^-\n]*-----[\s\S]*?(?:-----END [^-\n]*-----|$)/g;
/** A compact JWS / JWT: its header is base64url JSON, so it starts with `eyJ`. */
const JWS = /\beyJ[\w-]*\.[\w-]+\.[\w-]*/g;
/** An http(s) URL with a query string or fragment; group 1 is everything before it. */
const URL_WITH_QUERY = /\b(https?:\/\/[^\s?#"'<>]*)[?#][^\s"'<>]*/gi;

function redactReceipt(receipt: unknown): { kind?: string; redacted: true } {
  const kind = receipt && typeof receipt === 'object' ? (receipt as { kind?: unknown }).kind : undefined;
  return typeof kind === 'string' ? { kind, redacted: true } : { redacted: true };
}

/** Free text with secrets removed: PEM blocks, compact JWS, URL query strings. */
export function redactText(text: string): string {
  return text
    .replace(PEM, `${REDACTED} PEM`)
    .replace(JWS, `${REDACTED} JWS`)
    .replace(URL_WITH_QUERY, (_match, base: string) => `${base}?${REDACTED}`);
}

function redactString(text: string): unknown {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.stringify(redactForLog(JSON.parse(text)));
    } catch {
      return `${REDACTED} (unparseable JSON, ${text.length} chars)`;
    }
  }
  return redactText(text);
}

/** A copy of `value` safe to log (see the module comment). */
export function redactForLog(value: unknown): unknown {
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.map(redactForLog);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => {
        if (key === 'receipt') return [key, redactReceipt(child)];
        if (SECRET_KEYS.has(key)) return [key, REDACTED];
        return [key, redactForLog(child)];
      }),
    );
  }
  return value;
}
