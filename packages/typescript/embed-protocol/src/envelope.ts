/**
 * Reading and building envelopes, independent of how a payload is validated: with Zod (`messages.ts`), or in the web
 * script with the generated schemas (`web/web-host.ts`). One reading order for both.
 */
import { ENVELOPE_VERSION, WebToHost, type Surface } from './constants';
import { randomUuid } from './job-id';

export interface EnvelopeBase {
  v: typeof ENVELOPE_VERSION;
  id: string;
  /**
   * Present on replies (`hello` and `price.result` from the host to the page's `hello`, `purchase.result` to a
   * request); absent on unsolicited messages.
   */
  replyTo?: string;
}

/** Why a raw message failed to parse. */
export const ParseFailureKind = {
  notJson: 'not_json',
  badEnvelope: 'bad_envelope',
  unsupportedVersion: 'unsupported_version',
  unknownType: 'unknown_type',
  invalidPayload: 'invalid_payload',
} as const;
export type ParseFailureKind = (typeof ParseFailureKind)[keyof typeof ParseFailureKind];

export interface ParseFailure {
  ok: false;
  kind: ParseFailureKind;
  error: string;
  id?: string;
  type?: string;
  /** The sender waits for a reply (`hello`, `purchase.request`): answer with an `error` carrying `replyTo`. */
  replyExpected: boolean;
}
export type ParseResult<M> = { ok: true; message: M } | ParseFailure;

/** Checks a value and returns it without unknown keys. */
export type Check = (value: unknown) => { ok: true; data: unknown } | { ok: false; error: string };

/** Message types whose sender waits for a reply; an invalid one is answered with an `error`. */
const EXPECTS_REPLY = new Set<string>([WebToHost.hello, WebToHost.purchaseRequest]);

interface RawEnvelope {
  v: number;
  id: string;
  type: string;
  payload?: unknown;
  replyTo?: string;
}

/** Parse a raw message (JSON text, or the parsed object). `payloadCheck` is null for a type outside the set. Never throws. */
export function parseEnvelope<M>(
  raw: unknown,
  envelopeCheck: Check,
  payloadCheck: (type: string) => Check | null,
): ParseResult<M> {
  try {
    let data: unknown = raw;
    if (typeof raw === 'string') {
      try {
        data = JSON.parse(raw);
      } catch {
        return { ok: false, kind: ParseFailureKind.notJson, error: 'not JSON', replyExpected: false };
      }
    }
    const checked = envelopeCheck(data);
    if (!checked.ok) {
      return {
        ok: false,
        kind: ParseFailureKind.badEnvelope,
        error: `bad envelope: ${checked.error}`,
        replyExpected: false,
      };
    }
    const { v, id, type, payload, replyTo } = checked.data as RawEnvelope;
    const failure = (kind: ParseFailureKind, error: string): ParseFailure => ({
      ok: false,
      kind,
      error,
      id,
      type,
      replyExpected: EXPECTS_REPLY.has(type),
    });
    if (v !== ENVELOPE_VERSION) {
      return failure(ParseFailureKind.unsupportedVersion, `unsupported envelope version ${v}`);
    }
    const check = payloadCheck(type);
    if (!check) return failure(ParseFailureKind.unknownType, `unknown message type ${type}`);
    const parsed = check(payload);
    if (!parsed.ok) return failure(ParseFailureKind.invalidPayload, `invalid ${type}: ${parsed.error}`);
    const message = { v: ENVELOPE_VERSION, id, type, payload: parsed.data, ...(replyTo ? { replyTo } : {}) };
    return { ok: true, message: message as M };
  } catch (error) {
    // Defensive: nothing above should throw, but a parser of untrusted input must never do so.
    return {
      ok: false,
      kind: ParseFailureKind.badEnvelope,
      error: `unparseable: ${error instanceof Error ? error.message : String(error)}`,
      replyExpected: false,
    };
  }
}

export interface CreateOptions<S extends Surface = 'app'> {
  id?: string;
  replyTo?: string;
  /** The payload set; default `app`. A page bridge always uses its own surface. */
  surface?: S;
}

export function buildEnvelope<T extends string, P>(
  type: T,
  payload: P,
  options: { id?: string | undefined; replyTo?: string | undefined },
) {
  return {
    v: ENVELOPE_VERSION,
    id: options.id ?? randomUuid(),
    type,
    payload,
    ...(options.replyTo ? { replyTo: options.replyTo } : {}),
  };
}
