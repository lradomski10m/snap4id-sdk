/**
 * A small model of what `examples/web-unlock.ts` talks to: Snap4ID's web unlock (claim the grant, pay the photo, let the
 * grant go when the photo turned out to be paid already) and a database that runs one user's transactions one by one.
 * Every place where something else could happen in between is an `await step()`, so a test can decide the order.
 */
import type { Grant, GrantStore } from '../../examples/web-unlock';
import {
  AlreadyPaidError,
  JobNotPayableError,
  NetworkError,
  NotFoundError,
  TimeoutError,
  TransactionAlreadyUsedError,
} from '../../src/index';
import type { PartnerApiErrorInit, PartnerClient, UnlockInput, UnlockResponse } from '../../src/index';

export type Step = (label: string) => Promise<unknown>;

/** What goes wrong with one unlock call. */
export type UnlockFault =
  | 'none'
  | 'lost_before' // never reaches Snap4ID
  | 'lost_after' // done, but the answer is lost
  | 'late' // the client gives up; Snap4ID goes on
  | 'server_crash' // Snap4ID stops between claiming the grant and paying the photo
  | 'partner_crash'; // your server stops while the call is running

/** The partner's server stopped here. */
export class Crash extends Error {}

interface Job {
  paidBy: string | null;
  expired: boolean;
}
export const PAID_OTHERWISE = 'someone else';

const UNLOCK: PartnerApiErrorInit = { operation: 'unlockJob', attempts: 1 };

export class Snap4IdModel {
  readonly jobs = new Map<string, Job>();
  /** Grant id → the photo it is bound to (`web:{partner}:{grant}` at Snap4ID). */
  readonly claims = new Map<string, string>();
  readonly running = new Set<Promise<unknown>>();
  /** One per unlock call; `none` when used up. */
  faults: UnlockFault[] = [];
  unlockCalls: string[] = [];

  constructor(private readonly step: Step) {}

  addJob(jobId: string): void {
    this.jobs.set(jobId, { paidBy: null, expired: false });
  }
  payOtherwise(jobId: string): void {
    const job = this.jobs.get(jobId)!;
    if (job.paidBy === null && !job.expired) job.paidBy = PAID_OTHERWISE;
  }
  expire(jobId: string): void {
    const job = this.jobs.get(jobId)!;
    if (job.paidBy === null) job.expired = true;
  }
  photosPaidBy(grantId: string): string[] {
    return [...this.jobs].filter(([, job]) => job.paidBy === grantId).map(([jobId]) => jobId);
  }
  /** Snap4ID bound the grant to a photo that expired before it was paid: only Snap4ID can untie it. */
  tiedToExpired(grantId: string): boolean {
    const jobId = this.claims.get(grantId);
    return jobId !== undefined && this.jobs.get(jobId)!.expired;
  }

  readonly client: Pick<PartnerClient, 'unlock'> = {
    unlock: async (jobId, input) => {
      this.unlockCalls.push(`${input.transaction_id} -> ${jobId}`);
      const fault = this.faults.shift() ?? 'none';
      await this.step(`send ${input.transaction_id} -> ${jobId}`);
      if (fault === 'lost_before') throw new NetworkError(UNLOCK);

      const server = this.unlock(jobId, input, fault === 'server_crash');
      this.running.add(server);
      const done = (): void => void this.running.delete(server);
      server.then(done, done);
      if (fault === 'late') {
        await this.step('client gives up');
        throw new TimeoutError(UNLOCK);
      }
      if (fault === 'partner_crash') {
        await this.step('partner crash');
        throw new Crash();
      }
      if (fault === 'lost_after') {
        await server.catch(() => undefined);
        throw new NetworkError(UNLOCK);
      }
      return server;
    },
  };

  /** WE-9 of the services: the read, the claim, the payment and the release are separate writes. */
  private async unlock(jobId: string, input: UnlockInput, crash: boolean): Promise<UnlockResponse> {
    const grantId = input.transaction_id;
    const job = this.jobs.get(jobId);
    if (job === undefined) throw new NotFoundError(UNLOCK);
    const answer: UnlockResponse = { job_id: jobId, status: 'paid', order_code: '7SNSNA' };

    if (job.paidBy === grantId) return answer;
    const boundElsewhere = (): boolean => (this.claims.get(grantId) ?? jobId) !== jobId;
    if (job.paidBy !== null) {
      if (boundElsewhere()) throw new TransactionAlreadyUsedError(UNLOCK);
      return this.letGo(jobId, grantId);
    }
    if (job.expired) throw new JobNotPayableError(UNLOCK);

    await this.step(`claim ${grantId} for ${jobId}`);
    if (boundElsewhere()) throw new TransactionAlreadyUsedError(UNLOCK);
    this.claims.set(grantId, jobId);
    if (crash) throw new NetworkError(UNLOCK);

    await this.step(`pay ${jobId} with ${grantId}`);
    if (job.expired) throw new JobNotPayableError(UNLOCK);
    job.paidBy ??= grantId;
    if (job.paidBy === grantId) return answer;
    return this.letGo(jobId, grantId);
  }

  private async letGo(jobId: string, grantId: string): Promise<never> {
    await this.step(`let go of ${grantId}`);
    if (this.claims.get(grantId) === jobId) this.claims.delete(grantId);
    await this.step('answer already_paid');
    throw new AlreadyPaidError(UNLOCK);
  }
}

export type StoreFault = 'none' | 'crash_before' | 'crash_after';

/** One user's grants. `change` runs at once on the live rows, which is what a transaction guarantees. */
export class MemoryGrantStore implements GrantStore {
  faults: StoreFault[] = [];
  readonly grants: Grant[];

  constructor(
    grantIds: string[],
    private readonly step: Step,
  ) {
    this.grants = grantIds.map((id) => ({ id, state: { status: 'free' } }));
  }

  async transaction<T>(_userId: string, change: (grants: Grant[]) => T): Promise<T> {
    const fault = this.faults.shift() ?? 'none';
    await this.step('begin');
    if (fault === 'crash_before') throw new Crash();
    const result = change(this.grants);
    if (fault === 'crash_after') throw new Crash();
    await this.step('committed');
    return result;
  }

  state(grantId: string): Grant['state'] {
    return this.grants.find(({ id }) => id === grantId)!.state;
  }
}
