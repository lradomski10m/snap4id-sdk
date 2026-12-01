import { JsonDoc } from './json-doc';
import { canTransition, PurchaseState, type PurchaseRecord } from './models';
import type { JsonStore } from './ports';
import { lifecycleTrace, TraceAction, type TraceStep } from './trace';

export const PURCHASES_DOC = 'purchases';

/**
 * A purchase that still needs work (at most one per job): written ahead and not answered yet, pending, or
 * succeeded and not confirmed. Cancelled / failed are final.
 */
export function isOpen(purchase: PurchaseRecord): boolean {
  return (
    purchase.state === PurchaseState.started ||
    purchase.state === PurchaseState.pending ||
    (purchase.state === PurchaseState.succeeded && !purchase.confirmed)
  );
}

/** An illegal `state` change (see `PURCHASE_TRANSITIONS`): a bug, never a store or page outcome. */
export class PurchaseTransitionError extends Error {
  constructor(paymentRef: string, from: PurchaseState, to: PurchaseState) {
    super(`purchase ${paymentRef}: ${from} → ${to} is not allowed`);
    this.name = 'PurchaseTransitionError';
  }
}

/** Purchase records, keyed by payment ref. */
export class PurchasesRepo {
  private readonly doc: JsonDoc<PurchaseRecord[]>;
  /** Lifecycle steps of the change being written; emitted once it is persisted. */
  private traceSteps: TraceStep[] = [];

  constructor(store: JsonStore) {
    this.doc = new JsonDoc<PurchaseRecord[]>(store, PURCHASES_DOC, () => []);
    // Listeners run right after the write, in write order (updates are serialized).
    this.doc.subscribe(() => {
      const steps = this.traceSteps;
      this.traceSteps = [];
      for (const step of steps) lifecycleTrace.emit(step);
    });
  }

  /** Records the lifecycle steps of the change `change` is about to persist (only while tracing). */
  private traced(steps: () => TraceStep[]): void {
    this.traceSteps = lifecycleTrace.enabled ? steps() : [];
  }

  list(): Promise<PurchaseRecord[]> {
    return this.doc.get();
  }

  async forJob(jobId: string): Promise<PurchaseRecord[]> {
    return (await this.doc.get()).filter((purchase) => purchase.jobId === jobId);
  }

  /** Case-insensitive: some StoreKit paths hand the bound token back in upper case. */
  async byRef(paymentRef: string): Promise<PurchaseRecord | undefined> {
    const ref = paymentRef.toLowerCase();
    return (await this.doc.get()).find((purchase) => purchase.paymentRef === ref);
  }

  async byTransaction(transactionId: string): Promise<PurchaseRecord | undefined> {
    if (!transactionId) return undefined;
    return (await this.doc.get()).find((purchase) => purchase.transactionId === transactionId);
  }

  /** The job's open purchase, if any (at most one per job); a succeeded one wins over a pending one. */
  async openForJob(jobId: string): Promise<PurchaseRecord | undefined> {
    const open = (await this.forJob(jobId)).filter(isOpen);
    return open.find((purchase) => purchase.state === PurchaseState.succeeded) ?? open[0];
  }

  /**
   * Inserts or replaces by payment ref. An approved "Ask to Buy" keeps its ref but may arrive under a new transaction
   * id, so this also closes the pending record it replaces.
   */
  async put(record: PurchaseRecord, options: { blocksRebuy?: boolean } = {}): Promise<void> {
    await this.doc.update((records) => {
      const previous = records.find((purchase) => purchase.paymentRef === record.paymentRef);
      this.traced(() => [
        previous
          ? step(TraceAction.adopt, record.paymentRef, record.jobId, previous, record)
          : {
              ...step(TraceAction.start, record.paymentRef, record.jobId, previous, record),
              productId: record.productId,
              port: record.port,
              blocksRebuy: options.blocksRebuy === true,
            },
      ]);
      return [...records.filter((purchase) => purchase.paymentRef !== record.paymentRef), record];
    });
  }

  /**
   * Moves a record to `to` (with other field changes), checked against `PURCHASE_TRANSITIONS`; throws
   * `PurchaseTransitionError` for an illegal change and leaves the record as it was. A no-op for an unknown ref.
   */
  async transition(
    paymentRef: string,
    to: PurchaseState,
    change: Partial<Omit<PurchaseRecord, 'paymentRef' | 'state'>> = {},
  ): Promise<void> {
    const ref = paymentRef.toLowerCase();
    await this.doc.update((records) => {
      const steps: TraceStep[] = [];
      const next = records.map((purchase) => {
        if (purchase.paymentRef !== ref) return purchase;
        if (!canTransition(purchase.state, to)) throw new PurchaseTransitionError(ref, purchase.state, to);
        const changed = { ...purchase, ...change, state: to };
        steps.push(step(TraceAction.transition, ref, purchase.jobId, purchase, changed));
        return changed;
      });
      this.traced(() => steps);
      return next;
    });
  }

  /**
   * `transition`, only while the record is still in state `from` (checked in the same write): false, and nothing
   * changed, when it moved on meanwhile or is absent. For settling a record another worker may be answering.
   */
  async transitionFrom(
    paymentRef: string,
    from: PurchaseState,
    to: PurchaseState,
    change: Partial<Omit<PurchaseRecord, 'paymentRef' | 'state'>> = {},
  ): Promise<boolean> {
    const ref = paymentRef.toLowerCase();
    let moved = false;
    await this.doc.update((records) => {
      const steps: TraceStep[] = [];
      const next = records.map((purchase) => {
        if (purchase.paymentRef !== ref || purchase.state !== from) return purchase;
        if (!canTransition(purchase.state, to)) throw new PurchaseTransitionError(ref, purchase.state, to);
        const changed = { ...purchase, ...change, state: to };
        steps.push(step(TraceAction.transition, ref, purchase.jobId, purchase, changed));
        moved = true;
        return changed;
      });
      this.traced(() => steps);
      return moved ? next : records;
    });
    return moved;
  }

  /** Changes fields other than `state` (use `transition` for that). */
  async update(paymentRef: string, change: Partial<Omit<PurchaseRecord, 'paymentRef' | 'state'>>): Promise<void> {
    await this.doc.update((records) => {
      const steps: TraceStep[] = [];
      const next = records.map((purchase) => {
        if (purchase.paymentRef !== paymentRef) return purchase;
        const changed = { ...purchase, ...change };
        steps.push(...flagSteps(purchase, changed));
        return changed;
      });
      this.traced(() => steps);
      return next;
    });
  }

  async removeForJob(jobId: string): Promise<void> {
    await this.doc.update((records) => {
      this.traced(() => removed(records.filter((purchase) => purchase.jobId === jobId)));
      return records.filter((purchase) => purchase.jobId !== jobId);
    });
  }

  async clear(): Promise<void> {
    await this.doc.update((records) => {
      this.traced(() => removed(records));
      return [];
    });
  }

  subscribe(listener: (purchases: PurchaseRecord[]) => void): () => void {
    return this.doc.subscribe(listener);
  }
}

function step(
  action: string,
  paymentRef: string,
  jobId: string,
  before: PurchaseRecord | undefined,
  after: PurchaseRecord | undefined,
): TraceStep {
  return { action, jobId, paymentRef, before: before?.state ?? null, after: after?.state ?? null };
}

/**
 * Steps of a field change (`update`): `confirmed` set → `confirm`, `duplicate` set → `duplicate`. Any other lifecycle
 * field change (e.g. `confirmed` cleared) is traced as `update`, which the trace check rejects.
 */
function flagSteps(before: PurchaseRecord, after: PurchaseRecord): TraceStep[] {
  const steps: TraceStep[] = [];
  const at = (action: string): TraceStep => ({
    action,
    jobId: before.jobId,
    paymentRef: before.paymentRef,
    before: before.state,
    after: after.state,
  });
  if (after.duplicate === true && before.duplicate !== true) steps.push(at(TraceAction.duplicate));
  if (after.confirmed && !before.confirmed) steps.push(at(TraceAction.confirm));
  if ((before.duplicate === true && after.duplicate !== true) || (before.confirmed && !after.confirmed)) {
    steps.push(at('update'));
  }
  return steps;
}

function removed(records: PurchaseRecord[]): TraceStep[] {
  return records.map((record) => step(TraceAction.remove, record.paymentRef, record.jobId, record, undefined));
}
