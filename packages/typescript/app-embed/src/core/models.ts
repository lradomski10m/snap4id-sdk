/**
 * Persisted records. Plain data, persisted as JSON.
 */
import type { Money, Receipt } from '@snap4id-sdk/embed-protocol';

/**
 * Job status: unlock evidence (job.completed, or the backend's verification) → `paid`;
 * the app's `onCompleted` resolved → `delivered` (terminal for delivery; a later completion only re-runs confirmation).
 */
export const JobStatus = {
  inProgress: 'in_progress',
  paid: 'paid',
  delivered: 'delivered',
  failed: 'failed',
} as const;
export type JobStatus = (typeof JobStatus)[keyof typeof JobStatus];

/** Where a job lives: the Snap4ID origin it was created on and the partner it belongs to (resume uses these). */
export interface JobPlace {
  origin: string;
  partnerId: string;
}

export interface JobRecord extends JobPlace {
  jobId: string;
  status: JobStatus;
  orderCode?: string;
  /**
   * The payment ref whose purchase unlocked the job, as far as this host knows: the one the trust port
   * verified (backend trust), or the only purchase handed over for the unlock when the unlock evidence came. Only that
   * purchase is confirmed by the unlock evidence; any other succeeded purchase of the job goes through its own unlock
   * (→ `already_paid` → duplicate → refund report). The page's completion names no transaction, hence this record.
   */
  unlockRef?: string;
  createdAt: string;
  updatedAt: string;
  lastError?: string | undefined;
}

/** Key of a purchase port in the client's providers (`Providers`): the fake store, the device store, the app's callbacks. */
export const PurchaseMode = { fake: 'fake', appStore: 'app-store', app: 'app' } as const;
export type PurchaseMode = (typeof PurchaseMode)[keyof typeof PurchaseMode];

/** What a purchase port answered for one attempt (`PurchaseAttempt.outcome`). */
export const PurchaseOutcome = {
  succeeded: 'succeeded',
  pending: 'pending',
  cancelled: 'cancelled',
  failed: 'failed',
} as const;
export type PurchaseOutcome = (typeof PurchaseOutcome)[keyof typeof PurchaseOutcome];

/** Which purchase port ran an attempt: the device store, the app's callbacks, fake. */
export const PurchasePortKind = { builtIn: 'built-in', app: 'app', fake: 'fake' } as const;
export type PurchasePortKind = (typeof PurchasePortKind)[keyof typeof PurchasePortKind];

/**
 * State of a recorded attempt. The purchase lifecycle, kept explicit:
 *
 * - (none) → `started`: write-ahead, before the port is asked.
 * - `started` → `pending` | `succeeded` | `cancelled` | `failed`: the port's answer.
 * - `started` → `succeeded` (recovery adopts a store purchase bound to the ref) | `failed` (`interrupted`: the
 *   process that wrote it is gone and the store holds no purchase bound to it).
 * - `pending` → `succeeded` (approved, possibly under a new transaction id) | `failed` (`pendingExpired`, 24 h).
 * - `failed` | `cancelled` → `succeeded`: the store later hands back a purchase bound to the ref (an interrupted or
 *   expired attempt was charged after all). The store is the truth about money taken.
 * - `succeeded` → `succeeded`: re-adopted from the store (a `finish` that did not stick; `confirmed` goes back false).
 *
 * `confirmed` (false → true) only on a `succeeded` record, only after its job's unlock was observed, and only after
 * the port's `finish` succeeded. `duplicate` (→ true) only on a `succeeded` record Snap4ID reported.
 * At most one open record per job (`isOpen`).
 */
export const PurchaseState = { started: 'started', ...PurchaseOutcome } as const;
export type PurchaseState = (typeof PurchaseState)[keyof typeof PurchaseState];

/** Allowed `state` changes of one record (see `PurchaseState`); anything else is a bug and throws. */
export const PURCHASE_TRANSITIONS: Readonly<Record<PurchaseState, readonly PurchaseState[]>> = {
  started: ['pending', 'succeeded', 'cancelled', 'failed'],
  pending: ['succeeded', 'failed'],
  succeeded: ['succeeded'],
  cancelled: ['succeeded'],
  failed: ['succeeded'],
};

export function canTransition(from: PurchaseState, to: PurchaseState): boolean {
  return PURCHASE_TRANSITIONS[from].includes(to);
}

/**
 * One payment attempt, keyed by `paymentRef`, the ref the page issued for the attempt and the value bound into the
 * store transaction (protocol 1.0). Written before the store is asked and kept in every state. The job id is kept for
 * display, recovery and "one purchase per job".
 */
export interface PurchaseRecord {
  paymentRef: string;
  jobId: string;
  /** Store transaction id, from `pending` / `succeeded`; may change when an "Ask to Buy" is approved. */
  transactionId?: string;
  /** The purchase port that ran the attempt; confirmation goes back to the same port. */
  port: PurchasePortKind;
  productId: string;
  state: PurchaseState;
  receipt?: Receipt;
  /** Store price the host reports to the page, when the store gave one. */
  price?: Money;
  /**
   * The store purchase was confirmed (finished as consumable) after Snap4ID unlocked its job. Only
   * `succeeded` purchases are ever confirmed.
   */
  confirmed: boolean;
  /**
   * Snap4ID reported `duplicate_purchase` for this ref: the job was paid with another transaction. The purchase is
   * confirmed (consumed) and the partner refunds it.
   */
  duplicate?: boolean;
  /**
   * The receipt was handed over for the job's unlock (to the page in verifier trust, to the trust port in backend trust)
   * while the job was not yet unlocked; written before the hand-over. The purchase that unlocked the job is always one
   * of these (`JobRecord.unlockRef`).
   */
  handedOver?: boolean;
  createdAt: string;
  reason?: string;
}

export interface BridgeLogEntry {
  seq: number;
  at: string;
  direction: 'in' | 'out';
  type: string;
  ok: boolean;
  note?: string;
  payload: unknown;
}
