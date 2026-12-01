import { PurchaseStatus, TrustMode } from '@snap4id-sdk/embed-protocol';
import { componentError, ComponentErrorCode, type ComponentError } from './errors';
import type { JobsRepo } from './jobs-repo';
import { JobStatus, PurchaseState, type JobPlace, type JobRecord, type PurchaseRecord } from './models';
import type { UnfinishedPurchase } from './ports';
import { listStore, type Providers, type PurchaseService, type StoreListing } from './purchases';
import type { PurchasesRepo } from './purchases-repo';

/** An unfinished store purchase this host has no record of. */
export type OrphanPurchase = Pick<UnfinishedPurchase, 'transactionId' | 'productId' | 'boundRef'>;

/**
 * What recovery found and did. The app (or `<Snap4IdResume>`, through
 * `client.resumeQueue`) reopens each `resume` job at its resume URL; a hidden WebView is enough.
 */
export interface RecoveryReport {
  /** Jobs to reopen at their resume URL, in order, without duplicates. */
  resume: string[];
  /** Store purchases (transaction ids) confirmed during recovery: the job's unlock was observed, or a duplicate. */
  confirmed: string[];
  /** Backend trust mode: jobs the backend unlocked during recovery. */
  unlocked: string[];
  /**
   * Unfinished store purchases this host has no record of: left unfinished, reported to `onError`
   * (`orphan_purchase`). On 1.0 the store only carries the payment ref, which does not name the job.
   */
  orphans: OrphanPurchase[];
  errors: string[];
}

export interface RecoveryDeps {
  /** Where jobs first seen during recovery are recorded: the client's origin and partner. */
  place: JobPlace;
  jobs: JobsRepo;
  purchases: PurchasesRepo;
  providers: Providers;
  purchaseService: PurchaseService;
  /** The app's `onError` (non-fatal reports: `orphan_purchase`). */
  reportError(error: ComponentError): void;
}

/**
 * A recorded job that needs its page again: paid, or with a succeeded purchase, but no acknowledged delivery
 * yet; or delivered with a succeeded purchase still unconfirmed — one that did not unlock it, whose own unlock (on the
 * page's `hello`) gets it reported as a duplicate.
 */
export function needsResume(job: JobRecord, purchases: PurchaseRecord[]): boolean {
  if (job.status === JobStatus.paid) return true;
  const own = purchases.filter((p) => p.jobId === job.jobId && p.state === PurchaseState.succeeded && !p.duplicate);
  if (job.status === JobStatus.delivered) return own.some((p) => !p.confirmed);
  return own.length > 0;
}

/**
 * Whether the job may be reopened in the Snap4ID screen at its resume URL: every job not delivered yet, including one
 * the page created and then never followed up (edge case: kept "in progress" and resumable). (A delivered job with a
 * leftover purchase is still resumed through the resume queue: `needsResume`.)
 */
export function canReopen(job: Pick<JobRecord, 'status'>): boolean {
  return job.status !== JobStatus.delivered;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Unlock evidence was observed for the job (job.completed, or the backend's unlock): its purchase may be confirmed. */
function unlockObserved(job: JobRecord | undefined): boolean {
  return job?.status === JobStatus.paid || job?.status === JobStatus.delivered;
}

/**
 * Recovery, on start and on demand. Steps, in order (each idempotent, so a kill anywhere is recovered by the
 * next run):
 *
 * 1. Each port's unfinished store purchases → their recorded attempt (by transaction id, then bound ref), adopted as
 *    `succeeded` — this covers `started` records (killed during the store sheet) and unknown transaction ids (an
 *    approved "Ask to Buy"). Then: a duplicate is only confirmed; a job whose unlock was observed (`paid` /
 *    `delivered`) gets the purchase that unlocked it confirmed, and any other one sent through its own unlock (F3:
 *    `confirmForJob`); else backend trust unlocks it now (confirmed on success) and verifier trust leaves it to the
 *    resumed page (an unsolicited purchase result on its hello). Nothing else is ever confirmed. No record →
 *    orphan: left unfinished and reported (`orphan_purchase`).
 * 2. `started` records the store did not hand back → `pending` when the store holds a pending purchase for them (or
 *    cannot list pending ones: F2), else `failed` (`interrupted`); kept `started` when their port could not be listed
 *    and they are younger than the stale bound; left alone when they are this process's attempt in flight (an
 *    on-demand recovery during an open store sheet: F1).
 * 3. Every job that is `paid`, or has a succeeded non-duplicate purchase, and is not `delivered` → `resume`.
 */
export async function recover(deps: RecoveryDeps): Promise<RecoveryReport> {
  const report: RecoveryReport = { resume: [], confirmed: [], unlocked: [], orphans: [], errors: [] };
  const { place } = deps;
  const trustMode = await deps.purchaseService.trustMode();
  /** Unfinished (and pending) purchases per port that could be listed; a port missing here could not be. */
  const listed = new Map<string, StoreListing>();

  for (const [mode, provider] of Object.entries(deps.providers)) {
    if (!provider) continue;
    let listing: StoreListing;
    try {
      listing = await listStore(provider);
    } catch (error) {
      report.errors.push(`${mode}: ${message(error)}`);
      continue;
    }
    listed.set(provider.kind, listing);
    for (const purchase of listing.unfinished) {
      try {
        await recoverPurchase(deps, report, provider.kind, purchase, place, trustMode);
      } catch (error) {
        report.errors.push(`${purchase.transactionId}: ${message(error)}`);
      }
    }
  }

  for (const started of (await deps.purchases.list()).filter((p) => p.state === PurchaseState.started)) {
    try {
      // An adopted one is resumed below (step 3); its unlock follows on the resumed page / `hello`.
      await deps.purchaseService.settleStarted(started, place, listed.get(started.port));
    } catch (error) {
      report.errors.push(`${started.paymentRef}: ${message(error)}`);
    }
  }

  const purchases = await deps.purchases.list();
  for (const job of await deps.jobs.list()) {
    if (needsResume(job, purchases) && !report.resume.includes(job.jobId)) report.resume.push(job.jobId);
  }
  for (const orphan of report.orphans) {
    deps.reportError(
      componentError(
        ComponentErrorCode.orphan_purchase,
        `Unfinished store purchase ${orphan.transactionId} (${orphan.productId}) has no record; left unfinished`,
        { transactionId: orphan.transactionId, ...(orphan.boundRef ? { paymentRef: orphan.boundRef } : {}) },
      ),
    );
  }
  return report;
}

async function recoverPurchase(
  deps: RecoveryDeps,
  report: RecoveryReport,
  port: PurchaseRecord['port'],
  purchase: UnfinishedPurchase,
  place: JobPlace,
  trustMode: TrustMode,
): Promise<void> {
  const known = await deps.purchaseService.resolve(purchase);
  if (!known) {
    report.orphans.push({
      transactionId: purchase.transactionId,
      productId: purchase.productId,
      boundRef: purchase.boundRef,
    });
    return;
  }
  const record = await deps.purchaseService.adopt(port, purchase, known, place);
  const { jobId } = record;
  if (record.duplicate) {
    // Reported once already (when Snap4ID said so); recovery only confirms it.
    await deps.purchaseService.duplicatePurchase(record.paymentRef);
    report.confirmed.push(purchase.transactionId);
    return;
  }
  if (unlockObserved(await deps.jobs.get(jobId))) {
    const { confirmed, errors } = await deps.purchaseService.confirmForJob(jobId);
    report.confirmed.push(...confirmed);
    report.errors.push(...errors.map((error) => `${jobId}: ${error}`));
    return;
  }
  if (trustMode === TrustMode.backend) {
    const result = await deps.purchaseService.unlock(record);
    if (result.status === PurchaseStatus.succeeded) report.unlocked.push(jobId);
    else report.errors.push(`${jobId}: ${result.reason ?? result.status}`);
  }
}
