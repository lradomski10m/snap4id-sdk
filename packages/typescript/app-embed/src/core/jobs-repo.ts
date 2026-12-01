import { JsonDoc } from './json-doc';
import { JobStatus, type JobPlace, type JobRecord } from './models';
import type { Clock, JsonStore } from './ports';
import { lifecycleTrace, TraceAction } from './trace';

export const JOBS_DOC = 'jobs';

/** Job records. A record leaves only by delete or "clear all data". */
export class JobsRepo {
  private readonly doc: JsonDoc<JobRecord[]>;

  constructor(
    store: JsonStore,
    private readonly clock: Clock,
  ) {
    this.doc = new JsonDoc<JobRecord[]>(store, JOBS_DOC, () => []);
    this.doc.subscribe(traceStatusChanges);
  }

  list(): Promise<JobRecord[]> {
    return this.doc.get();
  }

  async get(jobId: string): Promise<JobRecord | undefined> {
    return (await this.doc.get()).find((job) => job.jobId === jobId);
  }

  /** Records the job as in progress unless it exists already (duplicate reports are no-ops). */
  async ensure(jobId: string, place: JobPlace): Promise<JobRecord> {
    const jobs = await this.doc.update((current) => {
      if (current.some((job) => job.jobId === jobId)) return current;
      const at = this.clock.now().toISOString();
      const { origin, partnerId } = place;
      return [...current, { jobId, origin, partnerId, status: JobStatus.inProgress, createdAt: at, updatedAt: at }];
    });
    return jobs.find((job) => job.jobId === jobId) as JobRecord;
  }

  /** Changes one record; a no-op when it does not exist. */
  async update(jobId: string, change: (job: JobRecord) => Partial<JobRecord>): Promise<JobRecord | undefined> {
    const jobs = await this.doc.update((current) =>
      current.map((job) =>
        job.jobId === jobId ? { ...job, ...change(job), updatedAt: this.clock.now().toISOString() } : job,
      ),
    );
    return jobs.find((job) => job.jobId === jobId);
  }

  async remove(jobId: string): Promise<void> {
    await this.doc.update((current) => current.filter((job) => job.jobId !== jobId));
  }

  async clear(): Promise<void> {
    await this.doc.reset();
  }

  subscribe(listener: (jobs: JobRecord[]) => void): () => void {
    return this.doc.subscribe(listener);
  }
}

/** Lifecycle trace: one `job` step per persisted status change, in write order. */
function traceStatusChanges(next: JobRecord[], previous: JobRecord[]): void {
  if (!lifecycleTrace.enabled) return;
  const before = new Map(previous.map((job) => [job.jobId, job.status]));
  const after = new Map(next.map((job) => [job.jobId, job.status]));
  for (const jobId of new Set([...before.keys(), ...after.keys()])) {
    const from = before.get(jobId) ?? null;
    const to = after.get(jobId) ?? null;
    if (from !== to) lifecycleTrace.emit({ action: TraceAction.job, jobId, before: from, after: to });
  }
}
