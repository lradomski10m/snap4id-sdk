/**
 * Codes that only the script on the partner's page reports, through `onError`. Kept apart from the bridge's
 * `ErrorCodes`, because they never travel as a message.
 */
export const ScriptErrorCodes = {
  /** The page refused: this site is not in the partner's list. */
  origin_not_allowed: { fatal: true },
  /** The page refused: unknown partner, or web embedding is not set up for it. */
  embed_unavailable: { fatal: true },
  /** The page refused: the browser could not be verified, also after the page reloaded itself. The user can try again. */
  verification_failed: { fatal: true },
  /** Neither `hello` nor a refusal within `LOAD_TIMEOUT_MS`. */
  load_timeout: { fatal: true },
  /** The partner's backend is meant to unlock, but the page has neither an unlock URL nor a function. */
  unlock_not_configured: { fatal: true },
} as const satisfies Record<string, { readonly fatal: boolean }>;

export type ScriptErrorCode = keyof typeof ScriptErrorCodes;

/** The codes as constants: `ScriptErrorCode.load_timeout === 'load_timeout'`. */
export const ScriptErrorCode = /* @__PURE__ */ Object.freeze(
  /* @__PURE__ */ Object.fromEntries(Object.keys(ScriptErrorCodes).map((code) => [code, code])) as {
    readonly [C in ScriptErrorCode]: C;
  },
);
