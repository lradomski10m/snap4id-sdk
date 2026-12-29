/** The public options, events and handle. No behaviour here. */
import type { Artifact, HostCopy, HostTheme } from '@snap4id-sdk/embed-protocol/web-host';

export type { Artifact, HostCopy, HostTheme };

/** What the partner's unlock endpoint (or `unlock` function) receives. Every attempt carries the same values. */
export interface UnlockRequest {
  jobId: string;
  paymentRef: string;
}

/** The partner's answer. `denied` = not included in the user's package; `pending` = someone still has to approve. */
export type UnlockReply = { status: 'unlocked' } | { status: 'pending' } | { status: 'denied' };

/** Only an explicit `statistics: true` switches analytics on; absent = off. */
export interface StatisticsConsent {
  statistics: boolean;
}

export interface JobCreatedEvent {
  jobId: string;
}
/** For the screen only. The partner's records must rely on its backend. */
export interface CompletedEvent {
  jobId: string;
  orderCode: string;
  artifacts: Artifact[];
}
export interface CloseEvent {
  jobId?: string;
}
export interface ErrorEvent {
  code: string;
  message: string;
  fatal: boolean;
  jobId?: string;
}

export interface Options {
  partnerId: string;
  /** The partner's own endpoint. Same origin, or `https`. Not together with `unlock`. */
  unlockUrl?: string;
  /** Extra headers, for example the portal's CSRF token. Called for every attempt. */
  unlockHeaders?: () => Record<string, string>;
  /**
   * Replaces `unlockUrl`. May be called again for the same request, so it must be safe to repeat.
   *
   * With `open`, pass the same function each time: an unfinished photo is remembered per function, so a new
   * `async () => …` in every click starts a new photo. Or pass `jobId`.
   */
  unlock?: (request: UnlockRequest) => Promise<UnlockReply>;
  /** Open this job instead of starting a new one. Empty, or a job this page has seen fail or not found: ignored. */
  jobId?: string;
  consent?: StatisticsConsent;
  theme?: HostTheme;
  copy?: HostCopy;
  /** The Snap4ID origin, for tests. npm build only: the script always uses the origin it was loaded from. */
  origin?: string;
  onJobCreated?: (event: JobCreatedEvent) => void;
  onCompleted?: (event: CompletedEvent) => void;
  onClose?: (event: CloseEvent) => void;
  onError?: (event: ErrorEvent) => void;
}

export interface Handle {
  /** Removes the window, fires `onClose` once and remembers an unfinished job. */
  close(): void;
  /** Removes everything silently and forgets the job: the next opening starts fresh. */
  destroy(): void;
  setConsent(consent: StatisticsConsent): void;
}

export type Display = 'modal' | 'inline';
