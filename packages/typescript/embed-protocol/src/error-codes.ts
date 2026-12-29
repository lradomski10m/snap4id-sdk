/**
 * Bridge error codes, without Zod. This table is the only declaration of the codes: their fatality, the directions they
 * may travel in and the payload schemas (`errors.ts`) are all derived from it. A code outside the table, or sent in a
 * direction it does not allow, fails parsing. A new code is a minor version change (additive).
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

export type ErrorCode = keyof typeof ErrorCodes;

/** The codes as constants: `ErrorCode.duplicate_purchase === 'duplicate_purchase'`. */
export const ErrorCode = /* @__PURE__ */ Object.freeze(
  /* @__PURE__ */ Object.fromEntries(Object.keys(ErrorCodes).map((code) => [code, code])) as {
    readonly [C in ErrorCode]: C;
  },
);

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ErrorCodes, value);
}

/** Fatality and directions of a code. */
export function errorCodeInfo<C extends ErrorCode>(code: C): (typeof ErrorCodes)[C] {
  return ErrorCodes[code];
}
