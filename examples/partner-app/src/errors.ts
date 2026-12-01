import type { ComponentError } from '@snap4id-sdk/app-embed';

/**
 * The client's `onError` goes here; the home screen shows what still applies as a banner. A real app logs every report
 * and decides what is worth a message: most codes only need a log line.
 *
 * A message lives only as long as it describes something the user can act on:
 * - errors the page shows itself (a failed photo check, a rejected unlock, missing links, maintenance) never reach the
 *   banner: the Snap4ID page has its own message and retry / start over (`message` is for logs only);
 * - an error is dropped when a job is delivered (`jobDelivered`: that job, or a later one, succeeded) and when a new
 *   flow opens (`flowOpened`);
 * - a refund notice (`duplicate_purchase`: a second charge to refund) stays until the user dismisses it.
 */
type Listener = (message: string | null) => void;

interface Entry {
  message: string;
  code: string;
  jobId?: string;
}

const listeners = new Set<Listener>();
let entries: Entry[] = [];

/** Non-fatal page errors (embed-protocol) the page shows in its own UI: log only, no banner. */
export const PAGE_HANDLED: ReadonlySet<string> = new Set([
  'processing_failed',
  'unlock_rejected',
  'artifacts_unavailable',
  'maintenance',
  'invalid_message',
]);

/** Kept until dismissed: the user may have been charged twice. */
const STICKY: ReadonlySet<string> = new Set(['duplicate_purchase']);

// Another transaction already paid a `duplicate_purchase` job: this one was charged too and must be refunded (your
// refund process; the component reports it once per transaction, with `error.transactionId` when it knows it).
export const messageFor = (error: ComponentError): string =>
  error.code === 'duplicate_purchase'
    ? 'You may have been charged twice for this photo. Your first payment is kept; we will refund the second.'
    : (error.message ?? `Something went wrong (${error.code}).`);

function current(): string | null {
  return entries.length > 0 ? (entries[entries.length - 1] as Entry).message : null;
}

function set(next: Entry[]): void {
  entries = next;
  const message = current();
  for (const listener of listeners) listener(message);
}

const keepSticky = (): Entry[] => entries.filter((e) => STICKY.has(e.code));

export const errors = {
  report(error: ComponentError): void {
    if (PAGE_HANDLED.has(error.code)) return;
    const entry: Entry = {
      message: messageFor(error),
      code: error.code,
      ...(error.jobId ? { jobId: error.jobId } : {}),
    };
    set([...entries.filter((e) => e.message !== entry.message), entry]);
  },
  /** A job was delivered (`onCompleted`): every earlier error except a refund notice no longer applies. */
  jobDelivered(_jobId: string): void {
    set(keepSticky());
  },
  /** A new Snap4ID flow opens: earlier errors (except refund notices) belong to finished flows. */
  flowOpened(): void {
    set(keepSticky());
  },
  dismiss: (): void => set([]),
  current,
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
