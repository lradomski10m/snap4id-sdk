/**
 * Lifecycle trace: one NDJSON line per lifecycle step, for offline checking of the lifecycle
 * against its state machine. A no-op until a sink is set, so production code pays nothing.
 *
 * Steps are emitted where the lifecycle becomes durable, so no code path can change it untraced:
 * - `PurchasesRepo`, after each persisted change: `start` (new record), `transition`, `adopt` (a record replaced by the
 *   store's purchase), `confirm`, `duplicate`, `remove`; `before` / `after` are the record's state.
 * - `JobsRepo`, after each persisted status change: `job`; `before` / `after` are the job's status.
 * - `DeliveryService`, before each `onCompleted` call: `onCompleted`; `before` = `after` = the job's status.
 * - `HostSession` (per `session` id): `sessionJob` when the page moves to another job (`before` / `after` = job ids),
 *   `pageError` when its job-scoped page error is set or cleared (`before` / `after` = the error's job id, '' for an
 *   error before any job, null for none). `start` lines also carry `productId`, `port` and `blocksRebuy` (the port
 *   refuses a second purchase of the product while one is unfinished: Google Play).
 * A new kind of step needs the trace check (and the model) changed with it.
 */
export const TraceAction = {
  start: 'start',
  transition: 'transition',
  adopt: 'adopt',
  confirm: 'confirm',
  duplicate: 'duplicate',
  remove: 'remove',
  job: 'job',
  onCompleted: 'onCompleted',
  sessionJob: 'sessionJob',
  pageError: 'pageError',
} as const;
export type TraceAction = (typeof TraceAction)[keyof typeof TraceAction];

export interface TraceStep {
  /** Lifecycle action name (`TraceAction`). */
  action: string;
  jobId?: string;
  paymentRef?: string;
  /** Purchase record state (job status for `job` / `onCompleted`) before / after the step; null when there is none. */
  before: string | null;
  after: string | null;
  /** `sessionJob` / `pageError`: the session. */
  session?: number;
  /** `start`: the record's product, port, and whether that port blocks a rebuy until the purchase is finished. */
  productId?: string;
  port?: string;
  blocksRebuy?: boolean;
}

export type TraceSink = (line: string) => void;

export class LifecycleTrace {
  private sink: TraceSink | undefined;

  /** Sets (or with `undefined` clears) the sink; each step is passed as one JSON line without a newline. */
  setSink(sink: TraceSink | undefined): void {
    this.sink = sink;
  }

  get enabled(): boolean {
    return this.sink !== undefined;
  }

  emit(step: TraceStep): void {
    if (!this.sink) return;
    const { action, jobId, paymentRef, before, after, session, productId, port, blocksRebuy } = step;
    this.sink(
      JSON.stringify({
        action,
        ...(jobId === undefined ? {} : { jobId }),
        ...(paymentRef === undefined ? {} : { paymentRef }),
        ...(session === undefined ? {} : { session }),
        ...(productId === undefined ? {} : { productId }),
        ...(port === undefined ? {} : { port }),
        ...(blocksRebuy === undefined ? {} : { blocksRebuy }),
        before,
        after,
      }),
    );
  }
}

/** The process-wide lifecycle trace the repositories and delivery write to (tests set its sink). */
export const lifecycleTrace = new LifecycleTrace();
