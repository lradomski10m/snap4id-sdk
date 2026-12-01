import { z } from 'zod';
import { PaymentRefSchema, type PaymentRef } from './binding';

/**
 * Bridge error codes. This table is the only declaration of the
 * codes: their fatality, the directions they may travel in and, below, the payload schemas are all derived from it.
 * A code outside the table, or sent in a direction it does not allow, fails parsing. A new code is a minor version
 * change (additive).
 */
export const ErrorDirection = { pageToHost: 'page-to-host', hostToPage: 'host-to-page' } as const;
export type ErrorDirection = (typeof ErrorDirection)[keyof typeof ErrorDirection];

export interface ErrorCodeInfo {
  /** The session cannot continue after this error. */
  readonly fatal: boolean;
  /** Who may send it. */
  readonly directions: readonly ErrorDirection[];
}

const PAGE = ErrorDirection.pageToHost;
const HOST = ErrorDirection.hostToPage;

export const ErrorCodes = {
  /** Embed config 404 / invalid / unsupported locale or document; sent right after a page `hello` without `trustMode`. */
  embed_unavailable: { fatal: true, directions: [PAGE] },
  /** No host `hello` reply within the page's timeout. */
  handshake_timeout: { fatal: true, directions: [PAGE] },
  /** Envelope `v` ≠ 1 or a `hello.protocolVersion` of another major. */
  unsupported_protocol: { fatal: true, directions: [PAGE, HOST] },
  /** Resume of an unknown job, or one of another partner (no existence oracle). */
  job_not_found: { fatal: true, directions: [PAGE] },
  /** The job failed; the user can start over in the page. */
  processing_failed: { fatal: false, directions: [PAGE] },
  /** Verifier final error (`400 *`, `409 transaction_already_used`). */
  unlock_rejected: { fatal: false, directions: [PAGE] },
  /** Verifier `409 already_paid`: the job was paid with another transaction; the partner refunds this one. */
  duplicate_purchase: { fatal: false, directions: [PAGE] },
  /** Links still missing 30 s after `paid`; the page keeps waiting. */
  artifacts_unavailable: { fatal: false, directions: [PAGE] },
  /** Kill switch active. */
  maintenance: { fatal: false, directions: [PAGE] },
  /** Reply (with `replyTo`) to an invalid message whose sender expected a reply. */
  invalid_message: { fatal: false, directions: [PAGE, HOST] },
} as const satisfies Record<string, ErrorCodeInfo>;

type Table = typeof ErrorCodes;
export type ErrorCode = keyof Table;

/** The codes as constants: `ErrorCode.duplicate_purchase === 'duplicate_purchase'`. */
export const ErrorCode = Object.freeze(
  Object.fromEntries(Object.keys(ErrorCodes).map((code) => [code, code])) as { readonly [C in ErrorCode]: C },
);

const ALL_CODES = Object.keys(ErrorCodes) as ErrorCode[];

/** Codes that carry a `paymentRef` (required for them, stripped from every other code). */
const CODES_WITH_PAYMENT_REF = [ErrorCode.duplicate_purchase] as const;
type CodeWithPaymentRef = (typeof CODES_WITH_PAYMENT_REF)[number];

type CodesFor<D extends ErrorDirection> = {
  [C in ErrorCode]: D extends Table[C]['directions'][number] ? C : never;
}[ErrorCode];
export type PageErrorCode = CodesFor<typeof PAGE>;
export type HostErrorCode = CodesFor<typeof HOST>;

/** The payload of an `error` message with the given code. */
export type ErrorPayloadFor<C extends ErrorCode> = {
  code: C;
  fatal: Table[C]['fatal'];
  /** For logs only; the receiver localises user-facing text and never shows this. */
  message?: string;
} & (C extends CodeWithPaymentRef ? { paymentRef: PaymentRef } : unknown);

type PayloadUnion<C extends ErrorCode> = { [K in C]: ErrorPayloadFor<K> }[C];
export type ErrorPayload = PayloadUnion<ErrorCode>;
export type PageError = PayloadUnion<PageErrorCode>;
export type HostError = PayloadUnion<HostErrorCode>;

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ErrorCodes, value);
}

/** Fatality and directions of a code. */
export function errorCodeInfo<C extends ErrorCode>(code: C): Table[C] {
  return ErrorCodes[code];
}

/** The codes a sender in this direction may use, in table order. */
export function errorCodesFor(direction: ErrorDirection): ErrorCode[] {
  return ALL_CODES.filter((code) => (ErrorCodes[code].directions as readonly ErrorDirection[]).includes(direction));
}

function codeEnum<C extends ErrorCode>(codes: readonly C[]) {
  return z.enum(codes as unknown as [C, ...C[]]);
}

function memberSchema(code: ErrorCode) {
  const shape = {
    code: z.literal(code),
    fatal: z.literal(ErrorCodes[code].fatal),
    message: z.string().optional(),
  };
  return (CODES_WITH_PAYMENT_REF as readonly ErrorCode[]).includes(code)
    ? z.object({ ...shape, paymentRef: PaymentRefSchema })
    : z.object(shape);
}

function payloadSchema<C extends ErrorCode>(codes: readonly C[]): z.ZodType<PayloadUnion<C>> {
  const members = codes.map(memberSchema);
  // The members are built from the table, so their static types are widened; the cast restores the per-code union
  // that the runtime schema enforces (literal `code`, literal `fatal`, required `paymentRef`).
  return z.discriminatedUnion('code', members as unknown as [ReturnType<typeof memberSchema>]) as unknown as z.ZodType<
    PayloadUnion<C>
  >;
}

const PAGE_CODES = errorCodesFor(PAGE) as PageErrorCode[];
const HOST_CODES = errorCodesFor(HOST) as HostErrorCode[];

/** Every code, either direction. */
export const ErrorCodeSchema = codeEnum(ALL_CODES);
/** Codes the page may send to the host. */
export const PageErrorCodeSchema = codeEnum(PAGE_CODES);
/** Codes the host may send to the page. */
export const HostErrorCodeSchema = codeEnum(HOST_CODES);

/** Payload of the page → host `error` message: a discriminated union on `code`. */
export const PageErrorSchema = payloadSchema(PAGE_CODES);
/** Payload of the host → page `error` message: a discriminated union on `code`. */
export const HostErrorSchema = payloadSchema(HOST_CODES);
