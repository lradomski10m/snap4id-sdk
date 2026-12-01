/**
 * Request-scoped, redacting logger for the HTTP handler. Every line the handler or
 * `verifyAndUnlock` writes for a request passes through it: it adds the request id (and the adapter's context, e.g.
 * the Cloud Trace header) and drops what must never be logged.
 *
 * The guard is a second line of defence: callers already pass only identifiers. It drops
 * - any field whose name (case, `_` and `-` ignored) is a secret-bearing name (`receipt`, `jws`, `originalJson`,
 *   `signature`, `private_key_pem`, `token`, App Check / authorization headers, …);
 * - any string value that looks like secret material: a compact JWS, a PEM block, or a value longer than
 *   {@link MAX_LOGGED_VALUE_LENGTH} characters (receipts and signatures are long; identifiers are not).
 */
import type { LogFields, Logger, LogSeverity } from '../logger';

/** Field names (normalised: lower case, no `_` / `-`) that are never logged. */
const SECRET_FIELD_NAMES: ReadonlySet<string> = new Set([
  'receipt',
  'jws',
  'originaljson',
  'signature',
  'privatekeypem',
  'privatekey',
  'token',
  'appchecktoken',
  'xfirebaseappcheck',
  'authorization',
  'body',
]);

/** Longest string value logged as is; longer values are replaced. */
export const MAX_LOGGED_VALUE_LENGTH = 256;
export const REDACTED = '[redacted]';

/** A compact JWS / JWT: a base64url JSON header (`eyJ` = `{"`) and a payload segment. */
const JWS_LIKE = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./;
const PEM_LIKE = /-----BEGIN /;

const normaliseName = (name: string) => name.toLowerCase().replace(/[_-]/g, '');

export function isSecretFieldName(name: string): boolean {
  return SECRET_FIELD_NAMES.has(normaliseName(name));
}

/** The fields with secret-bearing names dropped and secret-looking values replaced. */
export function redactFields(fields: LogFields | undefined): LogFields {
  const out: Record<string, LogFields[string]> = {};
  if (!fields) return out;
  for (const [name, value] of Object.entries(fields)) {
    if (isSecretFieldName(name)) continue;
    if (
      typeof value === 'string' &&
      (value.length > MAX_LOGGED_VALUE_LENGTH || JWS_LIKE.test(value) || PEM_LIKE.test(value))
    ) {
      out[name] = REDACTED;
    } else {
      out[name] = value;
    }
  }
  return out;
}

/** A message is a constant in this package; the guard still applies to it. */
function redactMessage(message: string): string {
  return message.length > MAX_LOGGED_VALUE_LENGTH * 2 || JWS_LIKE.test(message) || PEM_LIKE.test(message)
    ? REDACTED
    : message;
}

/** Event names of the lines `verifyAndUnlock` writes without one. */
export const PURCHASE_DECISION_EVENT = 'purchase.decision';
export const PURCHASE_DETAIL_EVENT = 'purchase.detail';

/**
 * A logger that adds `context` to every line and redacts. Lines without an `event` get one: a `verifyAndUnlock`
 * decision line (it carries `decision`) is `purchase.decision`, anything else `purchase.detail`.
 */
export function scopedLogger(base: Logger, context: LogFields): Logger {
  const safeContext = redactFields(context);
  return {
    log(severity: LogSeverity, message: string, fields?: LogFields) {
      const safe = redactFields(fields);
      const event = safe.event ?? (safe.decision !== undefined ? PURCHASE_DECISION_EVENT : PURCHASE_DETAIL_EVENT);
      base.log(severity, redactMessage(message), { ...safeContext, ...safe, event });
    },
  };
}
