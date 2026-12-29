import { z } from 'zod';
import { PaymentRefSchema, type PaymentRef } from './binding';
import { ErrorCode, ErrorCodes, ErrorDirection } from './error-codes';

/** The payloads of the bridge `error` message, derived from the table in `error-codes.ts`. */
export * from './error-codes';

type Table = typeof ErrorCodes;
const PAGE = ErrorDirection.pageToHost;
const HOST = ErrorDirection.hostToPage;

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
