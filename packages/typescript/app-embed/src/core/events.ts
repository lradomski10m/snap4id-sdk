import { Emitter } from './emitter';

export const ResumeReason = {
  /** A download link expired: the page must be reopened for fresh links. */
  expired: 'expired',
  /** A pending purchase succeeded while no page for its job was open (verifier trust mode). */
  purchaseResolved: 'purchase-resolved',
  /** Start-up / on-demand recovery found the job paid, or with a succeeded purchase, and not delivered. */
  recovery: 'recovery',
  /**
   * A flow's session closed while one of its jobs still had a succeeded, unconfirmed purchase (the page never sent
   * completion): reopened now, not only on the next start, so the purchase is finished in this process.
   */
  sessionClosed: 'session-closed',
  /**
   * A new purchase of a product the store will not sell again until an earlier one is finished (Google Play: a one-time
   * product is owned until consumed) waits for that earlier job: it is reopened to get its purchase finished.
   */
  rebuyBlocked: 'rebuy-blocked',
} as const;
export type ResumeReason = (typeof ResumeReason)[keyof typeof ResumeReason];

/**
 * How a job.completed was handled: the app's `onCompleted` resolved (`delivered`), the job was already delivered or
 * being delivered (`duplicate`), or the callback rejected and the job stays `paid` for another delivery (`failed`).
 */
export const DeliveryOutcome = {
  delivered: 'delivered',
  duplicate: 'duplicate',
  failed: 'failed',
} as const;
export type DeliveryOutcome = (typeof DeliveryOutcome)[keyof typeof DeliveryOutcome];

/** Where a background failure (no page request to answer) came from. */
export const BackgroundSource = {
  /** A pending store purchase resolved later and handling it failed (it stays unfinished; recovery retries it). */
  purchaseUpdated: 'purchase-updated',
  /** Reopening the jobs of a closed session (`resumeLeftovers`) failed (storage unreadable). */
  sessionClosed: 'session-closed',
} as const;
export type BackgroundSource = (typeof BackgroundSource)[keyof typeof BackgroundSource];

/** Core-wide events the UI subscribes to (`Snap4IdClient.events`). */
export interface HostEvents extends Record<string, unknown> {
  /** Open the job again (a hidden WebView is enough) at `Snap4IdClient.launch({ jobId })`. */
  resumeRequested: { jobId: string; reason: ResumeReason };
  /** Debug "kill after payment": the purchase is stored and no result was sent; the UI shows "simulated kill". */
  simulatedKill: { jobId: string; transactionId: string };
  /** A job.completed was handled (delivered, duplicate, or the app's callback failed). */
  deliveryFinished: { jobId: string; outcome: DeliveryOutcome };
  /** Work the core started on its own failed; the UI shows the message in the host error banner. */
  backgroundError: { source: BackgroundSource; message: string };
}

export type HostEmitter = Emitter<HostEvents>;
