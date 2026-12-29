/**
 * The contract's names and versions, without Zod: the web script uses them too, and it ships no third-party code.
 * The payload schemas are in `messages.ts`.
 */

/** The envelope version (`v`). Only changes with a protocol major. */
export const ENVELOPE_VERSION = 1 as const;

/** The protocol version carried in `hello.protocolVersion`, `"major.minor"`. */
export const PROTOCOL_VERSION = '1.0' as const;

export const PROTOCOL_VERSION_PATTERN = /^(\d+)\.(\d+)$/;

/** The major of a `"major.minor"` version, or null when the string is not one. */
export function protocolMajor(version: string): number | null {
  const match = PROTOCOL_VERSION_PATTERN.exec(version);
  return match ? Number(match[1]) : null;
}

/** True when `version` has this package's major (any `1.x`). A receiver answers anything else with `unsupported_protocol`. */
export function isCompatibleProtocol(version: string): boolean {
  return protocolMajor(version) === protocolMajor(PROTOCOL_VERSION);
}

/**
 * Where the page runs, which decides the payload set: `app` in a host app's WebView, `web` in an iframe on a partner's
 * website. The transport knows it; it is never read from a message, because a message that lost a required field of one
 * set could otherwise pass as the other.
 */
export const Surface = { app: 'app', web: 'web' } as const;
export type Surface = (typeof Surface)[keyof typeof Surface];

/** Messages the page sends to the host. */
export const WebToHost = {
  hello: 'hello',
  jobCreated: 'job.created',
  purchaseRequest: 'purchase.request',
  jobCompleted: 'job.completed',
  artifactSave: 'artifact.save',
  artifactShare: 'artifact.share',
  canGoBack: 'canGoBack',
  stepChanged: 'stepChanged',
  close: 'close',
  error: 'error',
} as const;

/** Messages the host sends to the page. */
export const HostToWeb = {
  hello: 'hello',
  purchaseResult: 'purchase.result',
  priceResult: 'price.result',
  back: 'back',
  consentChanged: 'consent.changed',
  error: 'error',
} as const;

/**
 * The host platform. `test` is sent only by fake-store / test hosts; release builds never send it. `web` is the script
 * on a partner's website, and only on the web surface.
 */
export const Platform = { ios: 'ios', android: 'android', test: 'test', web: 'web' } as const;
export type Platform = (typeof Platform)[keyof typeof Platform];
/** A platform with a store: what a host app is. */
export type AppPlatform = Exclude<Platform, typeof Platform.web>;

/** Web: who is paid. `partner` = the partner's backend unlocks the photo; `snap4id` = the user pays Snap4ID in the page. */
export const WebPayment = { partner: 'partner', snap4id: 'snap4id' } as const;
export type WebPayment = (typeof WebPayment)[keyof typeof WebPayment];

/** Web: a window over the partner's page, or part of it. */
export const WebDisplay = { modal: 'modal', inline: 'inline' } as const;
export type WebDisplay = (typeof WebDisplay)[keyof typeof WebDisplay];

export const PurchaseStatus = {
  succeeded: 'succeeded',
  cancelled: 'cancelled',
  failed: 'failed',
  pending: 'pending',
  busy: 'busy',
} as const;
export type PurchaseStatus = (typeof PurchaseStatus)[keyof typeof PurchaseStatus];

/**
 * Web: why the partner's backend did not unlock. `not_entitled` = it refused, asking again won't help;
 * `unlock_unavailable` = no usable answer, the user may try again.
 */
export const WebPurchaseFailure = { not_entitled: 'not_entitled', unlock_unavailable: 'unlock_unavailable' } as const;
export type WebPurchaseFailure = (typeof WebPurchaseFailure)[keyof typeof WebPurchaseFailure];
