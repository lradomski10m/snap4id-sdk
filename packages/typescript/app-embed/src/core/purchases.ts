import {
  ErrorCode,
  PurchaseStatus,
  storeBindingFor,
  TrustMode,
  type StorePurchaseRequest as PagePurchaseRequest,
  type PurchaseResult,
  type StoreBinding,
} from '@snap4id-sdk/embed-protocol';
import type { DevHooks, Snap4IdConfig } from './config';
import { componentError, ComponentErrorCode, isAlreadyPaid, type ComponentError } from './errors';
import { ResumeReason, type HostEmitter } from './events';
import type { JobsRepo } from './jobs-repo';
import {
  canTransition,
  JobStatus,
  PurchaseOutcome,
  PurchaseState,
  type JobPlace,
  type JobRecord,
  type PurchaseMode,
  type PurchasePortKind,
  type PurchaseRecord,
} from './models';
import type { Clock, PendingPurchase, PurchaseAttempt, PurchaseProvider, TrustPort, UnfinishedPurchase } from './ports';
import { PurchaseTransitionError, type PurchasesRepo } from './purchases-repo';
import { TIMEOUT_MESSAGE, withTimeout, type Timeouts } from './timeouts';

export type { PurchaseResult };
export type Providers = Partial<Record<PurchaseMode, PurchaseProvider>>;

/** The provider that implements a purchase port (records name the port, the client config names the mode). */
export function providerFor(providers: Providers, port: PurchasePortKind): PurchaseProvider | undefined {
  return Object.values(providers).find((provider) => provider?.kind === port);
}

/** Whether a store purchase is the one recorded for an attempt: same transaction, or bound to its ref (any case). */
export function belongsTo(purchase: UnfinishedPurchase | PendingPurchase, record: PurchaseRecord): boolean {
  if (record.transactionId && purchase.transactionId === record.transactionId) return true;
  return purchase.boundRef !== '' && purchase.boundRef.toLowerCase() === record.paymentRef;
}

export interface PurchaseDeps {
  jobs: JobsRepo;
  purchases: PurchasesRepo;
  providers: Providers;
  /** The provider new purchases run on (the client's purchase mode); records keep the port they ran on. */
  purchaseMode: PurchaseMode;
  /** The app's backend trust (`onVerifyPurchase`); its presence IS the trust setup: absent => verifier trust. */
  trust?: TrustPort;
  /** Development hooks (`afterPurchaseRecorded`), already filtered to development builds by the client. */
  devHooks?: DevHooks;
  clock: Clock;
  events: HostEmitter;
  timeouts: Timeouts;
  /** Sends an unsolicited purchase.result to an open page showing this job; false when none is open. */
  notifyPage(result: PurchaseResult): boolean;
  /** The app's `onError` (`duplicate_purchase` reports). */
  reportError?(error: ComponentError): void;
}

/**
 * What a purchase port listed, to settle `started` records against: its unfinished (succeeded) purchases and its
 * pending ones — `null` when the port cannot list pending purchases (`PurchaseProvider.pendingPurchases` absent).
 */
export interface StoreListing {
  unfinished: readonly UnfinishedPurchase[];
  pending: readonly PendingPurchase[] | null;
}

/** Lists a port's unfinished and (when it can) pending purchases; throws when either listing fails. */
export async function listStore(provider: PurchaseProvider): Promise<StoreListing> {
  const unfinished = await provider.unfinished();
  const pending = provider.pendingPurchases ? await provider.pendingPurchases() : null;
  return { unfinished, pending };
}

/**
 * What became of a `started` record whose process is gone (`settleStarted`): adopted (the store holds a purchase bound
 * to it), kept `pending` (the store holds a pending purchase bound to it, or the port cannot list pending purchases and
 * the record is younger than the stale bound), closed as `failed` (`interrupted`: no such purchase),
 * or still unknown (the port could not list its purchases and the record is younger than the stale bound) — then it
 * keeps blocking the job. `live`: the record is this process's own attempt, its store sheet still open; it is
 * left alone (an on-demand `recover()` must not close it).
 */
export const StartedSettlement = {
  adopted: 'adopted',
  pending: 'pending',
  interrupted: 'interrupted',
  unresolved: 'unresolved',
  live: 'live',
} as const;
export type StartedSettlement = (typeof StartedSettlement)[keyof typeof StartedSettlement];

/** `null` result: the debug "kill after payment" fired and nothing may be sent. */
export interface PurchaseReply {
  result: PurchaseResult | null;
}

export const PurchaseFailure = {
  modeUnavailable: 'purchase mode unavailable',
  backendPrefix: 'backend: ',
  noReceipt: 'no receipt',
  /** The page's `storeBinding` is not the binding of its `paymentRef`. */
  bindingMismatch: 'binding_mismatch',
  /** Reason stored on a pending purchase closed as stale (see PENDING_STALE_MS). */
  pendingExpired: 'pending purchase expired without approval',
  /** Reason stored on a `started` record whose process died before the store answered and the store has no purchase. */
  interrupted: 'interrupted before the store answered',
  /**
   * Reason stored on a `started` record kept `pending` because its port cannot list pending purchases: the store may
   * hold an "Ask to Buy" for it. Closed as stale after the 24 h bound like any pending purchase.
   */
  answerUnknown: 'interrupted; the store may hold it pending (cannot list pending purchases)',
} as const;

/** What `duplicatePurchase` did with the ref Snap4ID reported. */
export const DuplicateHandling = {
  /** The purchase was confirmed (consumed) and marked for refund. */
  confirmed: 'confirmed',
  /** Already confirmed and marked earlier. */
  alreadyHandled: 'already-handled',
  /** No succeeded purchase of this host has that ref. */
  unknown: 'unknown',
} as const;
export type DuplicateHandling = (typeof DuplicateHandling)[keyof typeof DuplicateHandling];

/**
 * What `confirmForJob` did: transaction ids confirmed now, failures (left unconfirmed, retried later), and the payment
 * refs of other succeeded purchases of the job sent through their own unlock.
 */
export interface Confirmation {
  confirmed: string[];
  errors: string[];
  unlocking: string[];
}

/** Unlock evidence was observed for the job: job.completed, or the backend's verification. */
function unlockObserved(job: Pick<JobRecord, 'status'> | undefined): boolean {
  return job?.status === JobStatus.paid || job?.status === JobStatus.delivered;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The `TrustPort` of the app's `onVerifyPurchase`. A throwing callback is reported to `onError` as
 * `purchase_callback_failed` and rethrown: the service answers `failed` with its reason and leaves the purchase
 * unconfirmed. The 15 s bound is the service's, so it holds for any trust port.
 */
export function trustPortFrom(
  onVerifyPurchase: NonNullable<Snap4IdConfig['onVerifyPurchase']>,
  onError?: (error: ComponentError) => void,
): TrustPort {
  return {
    async verify(receipt, context) {
      try {
        await onVerifyPurchase(receipt, context);
      } catch (error) {
        // `already_paid` is Snap4ID's verdict, reported as `duplicate_purchase` by the service, not a callback failure.
        if (!isAlreadyPaid(error)) {
          onError?.(componentError(ComponentErrorCode.purchase_callback_failed, message(error), context));
        }
        throw error;
      }
    },
  };
}

/** The binding the page sent must be the one its ref binds (both stores; refs compare case-insensitively). */
export function bindingMatches(paymentRef: string, binding: StoreBinding): boolean {
  let expected: StoreBinding;
  try {
    expected = storeBindingFor(paymentRef.toLowerCase());
  } catch {
    return false;
  }
  return (
    binding.appAccountToken?.toLowerCase() === expected.appAccountToken &&
    binding.obfuscatedProfileId?.toLowerCase() === expected.obfuscatedProfileId
  );
}

/**
 * Component-buys purchases on protocol 1.0: each attempt is bound to the page's `paymentRef` and
 * written ahead as `started` before the store is asked; no second store purchase while one is unconfirmed (or
 * pending) for the job; answered per trust mode without a trust field, with the store price;
 * results may be sent unsolicited (resume, late completion); a purchase is confirmed (finished as consumable) only
 * after Snap4ID unlocked its job — job.completed, or the backend's verification — and
 * `confirmed` is stored only after `finish` succeeded.
 */
export class PurchaseService {
  /** Jobs with purchase work in flight (a request, a resume, a resolving pending purchase). */
  private readonly running = new Set<string>();
  /** Refs of this process's attempts from their write-ahead record until the store's answer is recorded. */
  private readonly attempts = new Set<string>();
  /** Refs being sent through their own unlock by `confirmForJob` (no re-entry for the same ref). */
  private readonly ownUnlocks = new Set<string>();

  constructor(private readonly deps: PurchaseDeps) {}

  /** Handles a page's purchase.request. Never throws. */
  async request(request: PagePurchaseRequest, place: JobPlace): Promise<PurchaseReply> {
    const { jobId, paymentRef } = request;
    if (this.running.has(jobId)) return { result: this.result(jobId, paymentRef, PurchaseStatus.busy) };
    this.running.add(jobId);
    try {
      return await this.run(request, place);
    } catch (error) {
      return { result: this.result(jobId, paymentRef, PurchaseStatus.failed, { reason: message(error) }) };
    } finally {
      this.running.delete(jobId);
    }
  }

  /**
   * The page reopened a job (resume, recovery): if the job has a succeeded, unconfirmed purchase, get it unlocked again
   * and return the result to send unsolicited. Null when there is nothing to report or other purchase work for the job
   * is running (that work answers the page itself).
   */
  async resume(jobId: string): Promise<PurchaseResult | null> {
    if (this.running.has(jobId)) return null;
    this.running.add(jobId);
    try {
      const unconfirmed = (await this.deps.purchases.forJob(jobId)).find(
        (p) => p.state === PurchaseState.succeeded && !p.confirmed && !p.duplicate,
      );
      return unconfirmed ? await this.unlock(unconfirmed) : null;
    } finally {
      this.running.delete(jobId);
    }
  }

  private async run(request: PagePurchaseRequest, place: JobPlace): Promise<PurchaseReply> {
    const { jobId, paymentRef, storeBinding } = request;
    const { jobs, purchases, providers } = this.deps;
    if (!bindingMatches(paymentRef, storeBinding)) {
      return {
        result: this.result(jobId, paymentRef, PurchaseStatus.failed, { reason: PurchaseFailure.bindingMismatch }),
      };
    }
    await jobs.ensure(jobId, place);
    // A `started` record here was written by a process that is gone (this one holds `running` for the
    // job while its own attempt is started). Settle it against the store before anything else: it may have charged.
    for (const started of (await purchases.forJob(jobId)).filter((p) => p.state === PurchaseState.started)) {
      if ((await this.settleStarted(started, place)) === StartedSettlement.unresolved) {
        return { result: this.result(jobId, paymentRef, PurchaseStatus.busy) };
      }
    }
    const records = await purchases.forJob(jobId);
    // A job with a succeeded purchase (unconfirmed first, else confirmed) is never charged again; the answer
    // carries that purchase's own ref, which Snap4ID still accepts for the job.
    const paid =
      records.find((p) => p.state === PurchaseState.succeeded && !p.confirmed && !p.duplicate) ??
      records.find((p) => p.state === PurchaseState.succeeded && !p.duplicate);
    if (paid) return { result: await this.unlock(paid) };
    const pending = records.find((p) => p.state === PurchaseState.pending);
    if (pending && !this.isStale(pending)) {
      return { result: this.result(jobId, pending.paymentRef, PurchaseStatus.pending) };
    }
    if (pending) {
      // Declined or expired "Ask to Buy": the store never reports it, so close it and let the user buy again.
      await purchases.transition(pending.paymentRef, PurchaseState.failed, { reason: PurchaseFailure.pendingExpired });
    }

    const provider = providers[this.deps.purchaseMode];
    if (!provider) {
      return {
        result: this.result(jobId, paymentRef, PurchaseStatus.failed, { reason: PurchaseFailure.modeUnavailable }),
      };
    }

    // Rebuy guard (Google Play): the store refuses the product while an earlier purchase of it is unfinished, so that
    // one is settled first — finished when its job's unlock was seen, else its job reopened — and the page is told
    // `busy` (it offers Retry with the same ref) instead of a store "already owned" failure.
    if (provider.blocksRebuyUntilFinished && (await this.settleBlocking(jobId, request.productId, provider)) > 0) {
      return { result: this.result(jobId, paymentRef, PurchaseStatus.busy) };
    }

    // The attempt is durable before the store is asked, so a kill during the store sheet leaves a record that
    // recovery can match the store's purchase to (by the bound ref).
    const ref = paymentRef.toLowerCase();
    this.attempts.add(ref);
    try {
      return await this.attempt(request, provider, ref);
    } finally {
      this.attempts.delete(ref);
    }
  }

  /**
   * Succeeded purchases of `productId` on `provider` not confirmed yet, of jobs other than `jobId`: the store will not
   * sell the product again until they are finished (`blocksRebuyUntilFinished`). Each is settled as recovery would: a
   * duplicate is finished; a job whose unlock was seen gets `confirmForJob`; backend trust unlocks it now; verifier
   * trust reopens its job (`resumeRequested`, the hidden page sends the completion). Returns how many still block.
   */
  private async settleBlocking(jobId: string, productId: string, provider: PurchaseProvider): Promise<number> {
    const blocking = async () =>
      (await this.deps.purchases.list()).filter(
        (p) =>
          p.jobId !== jobId &&
          p.productId === productId &&
          p.port === provider.kind &&
          p.state === PurchaseState.succeeded &&
          !p.confirmed,
      );
    for (const record of await blocking()) {
      const other = record.jobId;
      if (this.running.has(other)) continue; // its own purchase work settles it
      this.running.add(other);
      try {
        if (record.duplicate) {
          await this.confirm(record);
        } else if (unlockObserved(await this.deps.jobs.get(other))) {
          await this.confirmForJob(other);
        } else if (this.deps.trust) {
          await this.unlock(record);
        } else {
          this.deps.events.emit('resumeRequested', { jobId: other, reason: ResumeReason.rebuyBlocked });
        }
      } catch {
        // Left unfinished: still blocking; the next request, the resumed page or recovery retries it.
      } finally {
        this.running.delete(other);
      }
    }
    return (await blocking()).length;
  }

  /** The write-ahead record, the store, and the store's answer recorded. */
  private async attempt(request: PagePurchaseRequest, provider: PurchaseProvider, ref: string): Promise<PurchaseReply> {
    const { jobId, productId, paymentRef, storeBinding } = request;
    const { purchases, clock, devHooks } = this.deps;
    await purchases.put(
      {
        paymentRef: ref,
        jobId,
        port: provider.kind,
        productId,
        state: PurchaseState.started,
        confirmed: false,
        createdAt: clock.now().toISOString(),
      },
      { blocksRebuy: provider.blocksRebuyUntilFinished === true },
    );

    let attempt: PurchaseAttempt;
    try {
      attempt = await provider.purchase({ jobId, productId, paymentRef, storeBinding });
    } catch (error) {
      const reason = message(error);
      await purchases.transition(ref, PurchaseState.failed, { reason });
      return { result: this.result(jobId, paymentRef, PurchaseStatus.failed, { reason }) };
    }

    switch (attempt.outcome) {
      case PurchaseOutcome.cancelled:
        await purchases.transition(ref, PurchaseState.cancelled);
        return { result: this.result(jobId, paymentRef, PurchaseStatus.cancelled) };
      case PurchaseOutcome.failed:
        await purchases.transition(ref, PurchaseState.failed, { reason: attempt.reason });
        return { result: this.result(jobId, paymentRef, PurchaseStatus.failed, { reason: attempt.reason }) };
      case PurchaseOutcome.pending:
        await purchases.transition(ref, PurchaseState.pending, { transactionId: attempt.transactionId });
        return { result: this.result(jobId, paymentRef, PurchaseStatus.pending) };
      case PurchaseOutcome.succeeded: {
        await purchases.transition(ref, PurchaseState.succeeded, {
          transactionId: attempt.transactionId,
          receipt: attempt.receipt,
          ...(attempt.price ? { price: attempt.price } : {}),
        });
        const record = (await purchases.byRef(ref)) as PurchaseRecord;
        // Development hook "kill after payment": the purchase is stored, nothing is sent (as if the process died).
        const transactionId = attempt.transactionId;
        if (devHooks?.afterPurchaseRecorded?.({ jobId, paymentRef: ref, transactionId }) === 'halt') {
          this.deps.events.emit('simulatedKill', { jobId, transactionId: attempt.transactionId });
          return { result: null };
        }
        return { result: await this.unlock(record, paymentRef) };
      }
    }
  }

  /**
   * Gets a succeeded purchase's job unlocked. Verifier mode: the receipt (and store price) goes to the page, which has
   * the verifier unlock the job; confirmation waits for job.completed. Backend mode: the backend unlocks it, which is
   * unlock evidence, so the job is `paid` with this purchase as its unlock (`unlockRef`) and confirmed then; a backend
   * `already_paid` makes it a duplicate (reported, then confirmed: F3). Before the receipt is handed over for a job not
   * unlocked yet, the record is marked `handedOver` (durably), so the unlock evidence can name its purchase.
   */
  async unlock(record: PurchaseRecord, answerRef: string = record.paymentRef): Promise<PurchaseResult> {
    const { jobId, receipt, price } = record;
    const trustMode = await this.trustMode();
    if (!receipt) return this.result(jobId, answerRef, PurchaseStatus.failed, { reason: PurchaseFailure.noReceipt });
    const extra = price ? { price } : {};
    if (!record.handedOver && !unlockObserved(await this.deps.jobs.get(jobId))) {
      await this.deps.purchases.update(record.paymentRef, { handedOver: true });
    }
    if (trustMode === TrustMode.verifier) {
      return this.result(jobId, answerRef, PurchaseStatus.succeeded, { receipt, ...extra });
    }
    try {
      await withTimeout(
        (await this.trustPort()).verify(receipt, { jobId, paymentRef: record.paymentRef, ...extra }),
        this.deps.timeouts.backendMs,
        () => new Error(TIMEOUT_MESSAGE),
      );
    } catch (error) {
      const reason = `${PurchaseFailure.backendPrefix}${message(error)}`;
      if (isAlreadyPaid(error)) {
        // Snap4ID: the job was paid with another transaction. Report it for the refund, then consume it.
        await this.reportDuplicate(record.paymentRef, reason);
      } else {
        await this.deps.jobs.update(jobId, () => ({ lastError: reason }));
      }
      return this.result(jobId, answerRef, PurchaseStatus.failed, { reason });
    }
    await this.markPaid(jobId, record.paymentRef);
    await this.confirmForJob(jobId);
    return this.result(jobId, answerRef, PurchaseStatus.succeeded, extra);
  }

  /** The trust mode this host is set up for: the app's `onVerifyPurchase` present => backend, else verifier. */
  async trustMode(): Promise<TrustMode> {
    return this.deps.trust ? TrustMode.backend : TrustMode.verifier;
  }

  /** Backend trust: the app's `onVerifyPurchase` (only asked for in backend trust, where it is present). */
  private async trustPort(): Promise<TrustPort> {
    if (!this.deps.trust) throw new Error('backend trust without onVerifyPurchase');
    return this.deps.trust;
  }

  /**
   * Unlock evidence for a job: `in_progress` / `failed` → `paid`; `paid` / `delivered` stay. `unlockRef`: the ref whose
   * purchase the backend verified (it unlocked the job); kept when one is recorded already.
   */
  async markPaid(jobId: string, unlockRef?: string): Promise<void> {
    await this.deps.jobs.update(jobId, (job) => ({
      ...(job.status === JobStatus.inProgress || job.status === JobStatus.failed
        ? { status: JobStatus.paid, lastError: undefined }
        : {}),
      ...(unlockRef && !job.unlockRef ? { unlockRef } : {}),
    }));
  }

  /**
   * The purchase that unlocked the job, as far as this host knows: the recorded `unlockRef`, else the only
   * succeeded, non-duplicate purchase handed over for the unlock (else the only succeeded, non-duplicate one, for records
   * written before `handedOver`), which is then recorded. Undefined while that is ambiguous (a second charge before the
   * unlock evidence): the duplicate reports of the others narrow it down.
   */
  private async unlockRefFor(jobId: string, records: readonly PurchaseRecord[]): Promise<string | undefined> {
    const job = await this.deps.jobs.get(jobId);
    if (job?.unlockRef) return job.unlockRef;
    const live = records.filter((p) => p.state === PurchaseState.succeeded && !p.duplicate);
    const handed = live.filter((p) => p.handedOver);
    const candidates = handed.length > 0 ? handed : live;
    if (candidates.length !== 1) return undefined;
    const unlockRef = (candidates[0] as PurchaseRecord).paymentRef;
    await this.deps.jobs.update(jobId, (current) => (current.unlockRef ? {} : { unlockRef }));
    return unlockRef;
  }

  /**
   * The job's unlock was observed (job.completed, the backend's unlock, recovery of a paid job): confirms the purchase
   * that unlocked it (`unlockRef`) and any duplicate, and sends every other succeeded, unconfirmed purchase of the job
   * through its own unlock — Snap4ID answers `already_paid` and it becomes a reported duplicate (a
   * purchase whose receipt never unlocked the job is never consumed silently). Idempotent; a failing `finish` leaves
   * the purchase unconfirmed (retried on the next completion or start) and is reported in `errors`.
   */
  async confirmForJob(jobId: string): Promise<Confirmation> {
    const outcome: Confirmation = { confirmed: [], errors: [], unlocking: [] };
    const records = await this.deps.purchases.forJob(jobId);
    const unlockRef = await this.unlockRefFor(jobId, records);
    for (const purchase of records) {
      if (purchase.state !== PurchaseState.succeeded || purchase.confirmed) continue;
      if (!purchase.duplicate && purchase.paymentRef !== unlockRef) {
        outcome.unlocking.push(purchase.paymentRef);
        continue;
      }
      try {
        if (await this.confirm(purchase)) outcome.confirmed.push(purchase.transactionId ?? purchase.paymentRef);
      } catch (error) {
        outcome.errors.push(`${purchase.transactionId ?? purchase.paymentRef}: ${message(error)}`);
      }
    }
    for (const ref of outcome.unlocking) {
      try {
        await this.unlockOwn(ref);
      } catch (error) {
        outcome.errors.push(`${ref}: ${message(error)}`);
      }
    }
    return outcome;
  }

  /**
   * Sends a succeeded purchase of an unlocked job that did not unlock it through its own unlock: verifier trust,
   * to an open page for the job (or the job is queued for resume, whose page gets it on `hello`); backend trust, to the
   * trust port. Either way Snap4ID answers `already_paid` → `duplicate_purchase` (reported, then confirmed).
   */
  private async unlockOwn(paymentRef: string): Promise<void> {
    if (this.ownUnlocks.has(paymentRef)) return;
    this.ownUnlocks.add(paymentRef);
    try {
      const record = await this.deps.purchases.byRef(paymentRef);
      if (!record || record.state !== PurchaseState.succeeded || record.confirmed || record.duplicate) return;
      await this.deliverResult(record.jobId, await this.unlock(record));
    } finally {
      this.ownUnlocks.delete(paymentRef);
    }
  }

  /**
   * An unsolicited result goes to an open page for the job; with none open, the job is queued for resume in verifier
   * mode (its page gets the result on `hello`), and in backend mode only when it unlocked (to get it delivered).
   */
  private async deliverResult(jobId: string, result: PurchaseResult): Promise<void> {
    if (this.deps.notifyPage(result)) return;
    const trustMode = await this.trustMode();
    if (trustMode === TrustMode.verifier || result.status === PurchaseStatus.succeeded) {
      this.deps.events.emit('resumeRequested', { jobId, reason: ResumeReason.purchaseResolved });
    }
  }

  /**
   * Snap4ID reported `duplicate_purchase` for a ref: the job was paid with another transaction, this one
   * stays consumed and the partner refunds it. Confirm it so the store stops handing it back (no unlock will ever
   * confirm it), and mark it for the refund. Report it first (`reportDuplicate`): a kill in between must not lose the
   * report.
   */
  async duplicatePurchase(paymentRef: string): Promise<DuplicateHandling> {
    const record = await this.deps.purchases.byRef(paymentRef);
    if (!record || record.state !== PurchaseState.succeeded) return DuplicateHandling.unknown;
    if (record.duplicate && record.confirmed) return DuplicateHandling.alreadyHandled;
    await this.deps.purchases.update(record.paymentRef, { duplicate: true });
    if (!record.confirmed) await this.confirm({ ...record, duplicate: true });
    return DuplicateHandling.confirmed;
  }

  /**
   * A `duplicate_purchase` (the page's verifier `409 already_paid`, or the backend's `already_paid`): reported to the
   * app's `onError` with the ref and, when this host bought it, the job and transaction to refund — before the
   * purchase is marked and confirmed (F4: a kill in between repeats the report on the next unlock, never loses it).
   */
  async reportDuplicate(paymentRef: string, reason?: string): Promise<DuplicateHandling> {
    const record = await this.deps.purchases.byRef(paymentRef);
    try {
      this.deps.reportError?.({
        code: ErrorCode.duplicate_purchase,
        fatal: false,
        ...(reason ? { message: reason } : {}),
        paymentRef,
        ...(record ? { jobId: record.jobId } : {}),
        ...(record?.transactionId ? { transactionId: record.transactionId } : {}),
      });
    } catch {
      // The app's callback failed; the purchase is still marked and confirmed.
    }
    return this.duplicatePurchase(paymentRef);
  }

  /**
   * Finds the record of a store purchase (protocol 1.0): by transaction id, then by the bound payment ref. Null
   * when this host never recorded the attempt (e.g. its data was cleared): the ref alone does not name the job.
   */
  async resolve(purchase: Pick<UnfinishedPurchase, 'transactionId' | 'boundRef'>): Promise<PurchaseRecord | null> {
    const known = await this.deps.purchases.byTransaction(purchase.transactionId);
    if (known) return known;
    if (!purchase.boundRef) return null;
    return (await this.deps.purchases.byRef(purchase.boundRef)) ?? null;
  }

  /**
   * Records a succeeded, unconfirmed store purchase for a known attempt (from the store at start-up, a resolved pending
   * one, or a `started` record whose process died), replacing the attempt's record in whatever state (an approved "Ask
   * to Buy" may carry a new transaction id; an interrupted or expired attempt may have been charged after all). It is
   * unconfirmed whatever the record said; one marked duplicate stays marked. The port is the one that reported it.
   */
  async adopt(
    port: PurchasePortKind,
    purchase: UnfinishedPurchase,
    known: PurchaseRecord,
    place: JobPlace,
  ): Promise<PurchaseRecord> {
    if (!canTransition(known.state, PurchaseState.succeeded)) {
      throw new PurchaseTransitionError(known.paymentRef, known.state, PurchaseState.succeeded);
    }
    await this.deps.jobs.ensure(known.jobId, place);
    const price = purchase.price ?? known.price;
    const record: PurchaseRecord = {
      paymentRef: known.paymentRef,
      jobId: known.jobId,
      transactionId: purchase.transactionId,
      port,
      productId: purchase.productId,
      state: PurchaseState.succeeded,
      receipt: purchase.receipt,
      ...(price ? { price } : {}),
      // The store handing it back unfinished is the truth: a `finish` that did not stick is redone.
      confirmed: false,
      ...(known.duplicate ? { duplicate: true } : {}),
      ...(known.handedOver ? { handedOver: true } : {}),
      createdAt: known.createdAt,
    };
    await this.deps.purchases.put(record);
    return record;
  }

  /**
   * Settles a `started` record left by a process that is gone: the store purchase bound to its ref
   * (from `listing`, or listed from its port now) is adopted; a pending one bound to it keeps it `pending` (F2: killed
   * after the store answered `pending`, an "Ask to Buy" that may still be approved), as does a port that cannot list
   * pending purchases while the record is younger than the stale bound; none → closed as `failed` (`interrupted`). When
   * the port cannot list its purchases, the record stays `started` (it may have charged) until it is stale. The record
   * of this process's own attempt (its store sheet open) is left alone (`live`).
   */
  async settleStarted(record: PurchaseRecord, place: JobPlace, listing?: StoreListing): Promise<StartedSettlement> {
    if (this.attempts.has(record.paymentRef)) return StartedSettlement.live;
    let listed = listing;
    if (!listed) {
      try {
        const provider = providerFor(this.deps.providers, record.port);
        if (!provider) throw new Error(`purchase port ${record.port} unavailable`);
        listed = await listStore(provider);
      } catch {
        if (!this.isStale(record)) return StartedSettlement.unresolved;
        listed = { unfinished: [], pending: [] };
      }
    }
    const charged = listed.unfinished.find((purchase) => belongsTo(purchase, record));
    if (charged) {
      await this.adopt(record.port, charged, record, place);
      return StartedSettlement.adopted;
    }
    const pending = listed.pending?.find((purchase) => belongsTo(purchase, record));
    if (pending || (listed.pending === null && !this.isStale(record))) {
      const kept = await this.deps.purchases.transitionFrom(
        record.paymentRef,
        PurchaseState.started,
        PurchaseState.pending,
        pending ? { transactionId: pending.transactionId } : { reason: PurchaseFailure.answerUnknown },
      );
      return kept ? StartedSettlement.pending : StartedSettlement.live;
    }
    const closed = await this.deps.purchases.transitionFrom(
      record.paymentRef,
      PurchaseState.started,
      PurchaseState.failed,
      { reason: PurchaseFailure.interrupted },
    );
    return closed ? StartedSettlement.interrupted : StartedSettlement.live;
  }

  /**
   * A purchase the store (or the app) reports later — an approved "Ask to Buy": same unlock path as a direct
   * success, the result sent unsolicited to an open page for the job. No page open: the job is queued for resume
   * (`resumeRequested`) in verifier mode, whose page gets the result on `hello`; backend mode unlocks it now and queues
   * the job only to get its completion delivered. A duplicate is only confirmed.
   */
  async onPurchaseUpdated(port: PurchasePortKind, purchase: UnfinishedPurchase, place: JobPlace): Promise<void> {
    const known = await this.resolve(purchase);
    if (!known) return;
    const { jobId } = known;
    // Keeps a page's resume from unlocking the same purchase in parallel; a running request keeps its own claim.
    const claimed = !this.running.has(jobId);
    if (claimed) this.running.add(jobId);
    let result: PurchaseResult;
    try {
      const record = await this.adopt(port, purchase, known, place);
      if (record.duplicate) {
        await this.confirm(record);
        return;
      }
      result = await this.unlock(record);
    } finally {
      if (claimed) this.running.delete(jobId);
    }
    await this.deliverResult(jobId, result);
  }

  /** Finishes the store purchase on the port that ran it, then stores `confirmed` (never before `finish` succeeded). */
  private async confirm(purchase: PurchaseRecord): Promise<boolean> {
    const provider = providerFor(this.deps.providers, purchase.port);
    if (!provider || !purchase.transactionId) return false;
    await provider.finish(purchase.transactionId, {
      jobId: purchase.jobId,
      paymentRef: purchase.paymentRef,
      ...(purchase.receipt ? { receipt: purchase.receipt } : {}),
    });
    await this.deps.purchases.update(purchase.paymentRef, { confirmed: true });
    return true;
  }

  private isStale(purchase: PurchaseRecord): boolean {
    const age = this.deps.clock.now().getTime() - new Date(purchase.createdAt).getTime();
    return age >= this.deps.timeouts.pendingStaleMs;
  }

  private result(
    jobId: string,
    paymentRef: string,
    status: PurchaseStatus,
    extra: Pick<PurchaseResult, 'receipt' | 'reason' | 'price'> = {},
  ): PurchaseResult {
    return { jobId, paymentRef, status, ...extra };
  }
}
