/**
 * Jobs the component wants reopened at their resume URL: recovery's `resume` list, a pending purchase
 * approved with no page open (verifier mode), an expired download link. `<Snap4IdResume>` (or the app) opens them,
 * one at a time, and settles each when its hidden session is done. In memory only: recovery rebuilds it on every start.
 *
 * Lifecycle of one entry (state machine): absent → queued (`add`, idempotent) → absent (`settle`: delivered,
 * page closed, or timed out). A settled job that still needs work is queued again by the next recovery or request.
 */
export class ResumeQueue {
  private jobIds: string[] = [];
  private readonly listeners = new Set<(jobIds: string[]) => void>();

  /** Queued jobs, oldest first, without duplicates. */
  get current(): string[] {
    return [...this.jobIds];
  }

  add(...jobIds: string[]): void {
    const added = jobIds.filter((jobId, i) => !this.jobIds.includes(jobId) && jobIds.indexOf(jobId) === i);
    if (added.length === 0) return;
    this.jobIds = [...this.jobIds, ...added];
    this.notify();
  }

  /** The job's resume is over (whatever its outcome); no-op when it is not queued. */
  settle(jobId: string): void {
    if (!this.jobIds.includes(jobId)) return;
    this.jobIds = this.jobIds.filter((id) => id !== jobId);
    this.notify();
  }

  /** Calls `listener` with the current queue now and after every change. Returns an unsubscribe function. */
  subscribe(listener: (jobIds: string[]) => void): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const snapshot = this.current;
    for (const listener of [...this.listeners]) listener(snapshot);
  }
}
