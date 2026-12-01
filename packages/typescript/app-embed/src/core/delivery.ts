import type { Completion } from './config';
import { DeliveryOutcome, type HostEmitter } from './events';
import type { JobsRepo } from './jobs-repo';
import { JobStatus, type JobPlace } from './models';
import { lifecycleTrace, TraceAction } from './trace';

export type { Completion };

/** How a job.completed was handled; the same values the `deliveryFinished` event carries. */
export const DeliveryResult = DeliveryOutcome;
export type DeliveryResult = DeliveryOutcome;

/**
 * The app's delivery callback: called until it resolves, never again once the job is recorded `delivered`.
 * At least once: a kill between its resolving and that record calls it again for the job, so it must be idempotent.
 */
export type OnCompleted = (completion: Completion) => Promise<void> | void;

export interface DeliveryDeps {
  jobs: JobsRepo;
  events: HostEmitter;
  /** Confirms the job's purchase that unlocked it: job.completed is unlock evidence. */
  confirm(jobId: string): Promise<{ errors: string[] }>;
  onCompleted: OnCompleted;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Delivery of a completed job: job.completed is unlock evidence, so the job is `paid`
 * and its purchases are confirmed; then the app's `onCompleted({ jobId, orderCode, artifacts })` runs and only once it
 * resolves is the job `delivered`. A rejecting callback keeps the job `paid` (resumed on the next start, delivered
 * again); so does a kill after it resolved (at least once: `onCompleted` must be idempotent). A completion for a
 * `delivered` job, or one being delivered, only re-runs confirmation. Confirmation is the purchase that unlocked the
 * job (any other is sent through its own unlock: `PurchaseService.confirmForJob`).
 * Nothing is downloaded here: see `downloadArtifacts` for the opt-in helper.
 */
export class DeliveryService {
  private readonly inFlight = new Set<string>();

  constructor(private readonly deps: DeliveryDeps) {}

  async deliver(completion: Completion & { place: JobPlace }): Promise<DeliveryResult> {
    const { jobId } = completion;
    if (this.inFlight.has(jobId)) return DeliveryResult.duplicate;
    this.inFlight.add(jobId);
    try {
      const outcome = await this.run(completion);
      this.deps.events.emit('deliveryFinished', { jobId, outcome });
      return outcome;
    } finally {
      this.inFlight.delete(jobId);
    }
  }

  private async run({ jobId, orderCode, artifacts, place }: Completion & { place: JobPlace }): Promise<DeliveryResult> {
    const { jobs } = this.deps;
    const job = await jobs.ensure(jobId, place);
    const delivered = job.status === JobStatus.delivered;
    if (!delivered) await jobs.update(jobId, () => ({ status: JobStatus.paid, orderCode }));

    // Confirmation is per purchase and idempotent; it also covers a kill between delivery and confirmation.
    const { errors } = await this.deps.confirm(jobId);
    const confirmError = errors.length > 0 ? `confirm: ${errors.join('; ')}` : undefined;
    if (delivered) {
      // A delivered job's only open work is confirmation: its last error is that, or none.
      if (confirmError !== job.lastError) await jobs.update(jobId, () => ({ lastError: confirmError }));
      return DeliveryResult.duplicate;
    }

    try {
      if (lifecycleTrace.enabled) {
        const status = (await jobs.get(jobId))?.status ?? null;
        lifecycleTrace.emit({ action: TraceAction.onCompleted, jobId, before: status, after: status });
      }
      await this.deps.onCompleted({ jobId, orderCode, artifacts });
    } catch (error) {
      await jobs.update(jobId, () => ({ lastError: `onCompleted: ${message(error)}` }));
      return DeliveryResult.failed;
    }
    await jobs.update(jobId, () => ({ status: JobStatus.delivered, lastError: confirmError }));
    return DeliveryResult.delivered;
  }
}
