/**
 * `createReceiptHandler`: the verifier's HTTP surface as a pure
 * function `HandlerRequest → Promise<HandlerResponse>`, with no server framework. The hosted function, the local
 * runner and the self-host example adapt their request / response objects to it.
 *
 * Order of checks (the first failing step answers):
 *
 *   origin → path / method → authentication → body size → body schema → `verifyAndUnlock`
 *
 * so a disallowed origin or a refused authentication never reads the body. The handler never throws: anything
 * unexpected answers `500 internal_error`.
 *
 * Logging: one `request.answered` line per request (request id, route, status, code, latency, and the
 * request's identifiers once the body passed the schema), plus `verifyAndUnlock`'s own lines. Everything goes through
 * the request-scoped redacting logger (`./log`); receipts, signatures, keys and App Check tokens are never logged.
 */
import { randomUUID } from 'node:crypto';
import { errorAnswer, type VerifierAnswer, type VerifierCode } from '../codes';
import { silentLogger, type LogFields, type LogSeverity } from '../logger';
import { VerificationRequestSchema } from '../request';
import { verifyAndUnlock, type VerifyAndUnlockDeps } from '../verify';
import { createCorsMatcher, corsHeaders, preflightHeaders, type CorsPolicy } from './cors';
import { scopedLogger } from './log';
import { matchRoute, ROUTE_METHODS, type Route } from './paths';

/** Largest accepted request body. */
export const MAX_BODY_BYTES = 64 * 1024;

/** Header values as frameworks give them; names in any case. */
export type HeaderValue = string | readonly string[] | undefined;

export interface HandlerRequest {
  /** HTTP method, any case. */
  readonly method: string;
  /** Request path as received (`/verifier/v1/receipts?x=1`); the query string is ignored. */
  readonly path: string;
  readonly headers: Readonly<Record<string, HeaderValue>>;
  /**
   * The raw body bytes. The adapter must stop reading at `MAX_BODY_BYTES + 1` bytes (and may pass what it read): the
   * handler answers `413` for a longer body or a larger declared `Content-Length`.
   */
  readonly body?: Uint8Array | undefined;
}

export interface HandlerResponse {
  readonly status: number;
  /** Lower-case header names. */
  readonly headers: Readonly<Record<string, string>>;
  /** JSON text, or `''` for `204`. */
  readonly body: string;
}

/** What an authentication hook sees: never the body. Header names are lower case. */
export interface AuthenticationRequest {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
}

/**
 * The authentication hook's answer. `app_check_failed` (`401`): the caller is refused (missing / invalid token, or a
 * self-host hook's refusal). `internal_error` (`500`): authentication could not be decided (e.g. App Check key set
 * unreachable). `reason` is logged as `auth_reason`: a short constant, never a token.
 */
export type AuthenticationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: 'app_check_failed' | 'internal_error'; readonly reason?: string };

export type Authenticate = (request: AuthenticationRequest) => AuthenticationResult | Promise<AuthenticationResult>;

/** The hook for deployments without authentication (`PURCHASE_VERIFIER_APP_CHECK=off`: local and tests only). */
export const allowUnauthenticated: Authenticate = () => ({ ok: true });

export interface ReceiptHandlerDeps extends VerifyAndUnlockDeps {
  /** Allowed origins (`RuntimeConfig` satisfies it). */
  readonly cors: CorsPolicy;
  /**
   * Runs on `POST …/v1/receipts` before the body is read. Required, so a deployment states its choice:
   * App Check (hosted), a partner's own hook (self-host) or {@link allowUnauthenticated}.
   */
  readonly authenticate: Authenticate;
  /** Extra fields on every log line of a request, e.g. `{ trace_context: <X-Cloud-Trace-Context> }`. */
  readonly logContext?: (request: AuthenticationRequest) => LogFields;
  /** Request id of the log lines. Default: `randomUUID()`. */
  readonly requestId?: () => string;
}

export type ReceiptHandler = (request: HandlerRequest) => Promise<HandlerResponse>;

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
} as const;

function normaliseHeaders(headers: Readonly<Record<string, HeaderValue>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    // A repeated header joins with ", ", which no allowed origin or content type matches.
    out[name.toLowerCase()] = typeof value === 'string' ? value : value.join(', ');
  }
  return out;
}

const isJsonContentType = (value: string | undefined) =>
  value !== undefined && value.split(';')[0]!.trim().toLowerCase() === 'application/json';

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });

type Parsed = { ok: true; value: unknown } | { ok: false };

function parseJson(body: Uint8Array): Parsed {
  try {
    return { ok: true, value: JSON.parse(utf8.decode(body)) };
  } catch {
    return { ok: false };
  }
}

const severityOf = (status: number): LogSeverity =>
  status >= 500 ? 'ERROR' : status === 401 || status === 403 || status === 413 ? 'WARNING' : 'INFO';

/** Builds the handler. `deps` is read once per request; nothing is cached between requests here. */
export function createReceiptHandler(deps: ReceiptHandlerDeps): ReceiptHandler {
  const cors = createCorsMatcher(deps.cors);
  const baseLogger = deps.logger ?? silentLogger;

  return async function handle(request: HandlerRequest): Promise<HandlerResponse> {
    const started = Date.now();
    const fields: Record<string, LogFields[string]> = {};
    let logger = scopedLogger(baseLogger, {});
    let corsOut: Record<string, string> = {};
    let answeredCode: VerifierCode | undefined;

    const reply = (status: number, body: string, extra: Record<string, string> = {}): HandlerResponse => ({
      status,
      headers: { ...(body ? JSON_HEADERS : {}), ...corsOut, ...extra, vary: 'Origin' },
      body,
    });
    const answer = (result: VerifierAnswer, extra?: Record<string, string>) => {
      answeredCode = 'error' in result.body ? result.body.error.code : undefined;
      return reply(result.status, JSON.stringify(result.body), extra);
    };
    const fail = (code: VerifierCode, extra?: Record<string, string>) => answer(errorAnswer(code), extra);

    let response: HandlerResponse;
    try {
      const method = request.method.toUpperCase();
      const headers = normaliseHeaders(request.headers ?? {});
      const view: AuthenticationRequest = { method, path: request.path, headers };
      logger = scopedLogger(baseLogger, {
        request_id: deps.requestId?.() ?? randomUUID(),
        ...(deps.logContext?.(view) ?? {}),
      });
      fields.method = method;
      response = await route();

      async function route(): Promise<HandlerResponse> {
        // 1. Origin. No `Origin` (server to server, curl): processed, no CORS headers.
        const origin = headers.origin;
        if (origin !== undefined) {
          fields.origin = origin;
          if (!cors.isAllowed(origin)) {
            fields.origin_allowed = false;
            // A refused preflight gets a bare 204: the browser then blocks the request itself.
            return method === 'OPTIONS' ? reply(204, '') : fail('origin_not_allowed');
          }
          corsOut = corsHeaders(origin);
        }

        // 2. Path and method.
        const routeName: Route | null = matchRoute(request.path);
        if (routeName === null) return fail('not_found');
        fields.route = routeName;
        if (method === 'OPTIONS') return reply(204, '', origin !== undefined ? preflightHeaders(origin) : {});
        const allowed = ROUTE_METHODS[routeName];
        if (!allowed.includes(method)) return fail('method_not_allowed', { allow: [...allowed, 'OPTIONS'].join(', ') });

        if (routeName === 'health') {
          return reply(200, JSON.stringify({ status: 'ok', deployment: deps.policy.deployment }));
        }

        // 3. Authentication, before any byte of the body is looked at.
        const auth = await deps.authenticate(view);
        if (!auth.ok) {
          if (auth.reason !== undefined) fields.auth_reason = auth.reason;
          return fail(auth.code === 'internal_error' ? 'internal_error' : 'app_check_failed');
        }

        // 4. Body size: the bytes received, and what the client declared.
        const body = request.body ?? new Uint8Array(0);
        const declared = headers['content-length'];
        if (body.byteLength > MAX_BODY_BYTES || (declared !== undefined && !(Number(declared) <= MAX_BODY_BYTES))) {
          fields.body_bytes = body.byteLength;
          return fail('request_too_large');
        }

        // 5. Schema.
        if (!isJsonContentType(headers['content-type'])) {
          fields.refusal = 'content_type';
          return fail('invalid_request');
        }
        const json = parseJson(body);
        if (!json.ok) {
          fields.refusal = 'json';
          return fail('invalid_request');
        }
        const parsed = VerificationRequestSchema.safeParse(json.value);
        if (!parsed.success) {
          fields.refusal = 'schema';
          fields.schema_paths = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))].join(',');
          return fail('invalid_request');
        }
        const payload = parsed.data;
        Object.assign(fields, {
          partner_id: payload.partner_id,
          job_id: payload.job_id,
          payment_ref: payload.payment_ref,
          receipt_kind: payload.receipt.kind,
        });

        // 6. Configuration, receipt, unlock.
        return answer(await verifyAndUnlock(payload, { ...deps, logger }));
      }
    } catch (error) {
      fields.error_name = error instanceof Error ? error.name : typeof error;
      response = fail('internal_error');
    }

    const code = answeredCode;
    const event =
      fields.route === 'receipts' && fields.receipt_kind !== undefined
        ? response.status === 200
          ? 'receipt.verified'
          : 'receipt.refused'
        : 'request.answered';
    logger.log(severityOf(response.status), `purchase verifier: ${response.status}${code ? ` ${code}` : ''}`, {
      ...fields,
      event,
      status: response.status,
      ...(code ? { code } : {}),
      latency_ms: Date.now() - started,
    });
    return response;
  };
}
