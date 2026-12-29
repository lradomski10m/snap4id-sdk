import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Platform, Surface, type Money, type AppPlatform, type WebPayment } from '@snap4id-sdk/embed-protocol';

/** Job states of the fake: `created → processed → payment → paid` (`payment` is entered by payment-start). */
export const JobStatus = {
  created: 'created',
  processed: 'processed',
  payment: 'payment',
  paid: 'paid',
} as const;
export type JobStatus = (typeof JobStatus)[keyof typeof JobStatus];

export const PriceSource = { store: 'store', host: 'host' } as const;
export type PriceSource = (typeof PriceSource)[keyof typeof PriceSource];

export const ClientEvent = { started: 'iap_started', cancelled: 'iap_cancelled', pending: 'iap_pending' } as const;
export type ClientEvent = (typeof ClientEvent)[keyof typeof ClientEvent];

const ZONE = 'eu';
const ORDER_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ORDER_CODE_LENGTH = 6;
const JOBS_FILE = 'jobs.json';
const STATE_DIR = 'fake-snap4id';
/** Snapshot format; a file of another version (an older fake) is ignored rather than misread. */
const SNAPSHOT_VERSION = 3;

/** What is stored per artifact; the URL is made at read time from the job's expiry. */
export interface ArtifactDef {
  code: string;
  title: string;
  mimeType: string;
  filename: string;
}

/** What the signed unlock adds to `payment.data`, on every surface. */
interface UnlockRecord {
  transaction_id?: string;
  environment?: string;
  store_price?: Money;
  price_source?: PriceSource;
  unlock_payment_ref?: string;
  unlocked_by_key_id?: string;
  unlocked_at?: string;
}

interface StartData {
  payment_ref: string;
  ref_count: number;
  last_client_event?: ClientEvent;
}

/** A job of a host app: a store purchase, so it has a product and a store binding. */
export interface StorePaymentData extends StartData, UnlockRecord {
  platform: AppPlatform;
  product_id: string;
  store_binding: { app_account_token: string; obfuscated_profile_id: string };
  unlock_platform?: AppPlatform;
  unlock_product_id?: string;
  original_transaction_id?: string;
}

/** A job of a website in `partner` mode: the partner's grant unlocks it, so there is no product. */
export interface WebPaymentData extends StartData, UnlockRecord {
  platform: typeof Platform.web;
  unlock_platform?: typeof Platform.web;
}

/**
 * The `host` payment as the product stores it in `payment.data` (services `HostPaymentDataSchema`): the
 * start part written by payment-start, the unlock part by the signed unlock.
 */
export type HostPaymentData = StorePaymentData | WebPaymentData;

export interface HostPayment {
  provider: 'host';
  status: 'started';
  data: HostPaymentData;
}

/** A website in `snap4id` mode: the user pays in the page. The fake takes no payment (`fake-pay` stands in). */
export interface StripePayment {
  provider: 'stripe';
  status: 'started' | 'failed' | 'succeeded';
  data: { last_client_event?: ClientEvent; verified_at?: string };
}

export type Payment = HostPayment | StripePayment;

/** Where a job was made. A website job keeps the payment mode it was created with. */
export type JobOrigin = { surface: typeof Surface.app } | { surface: typeof Surface.web; webPayment: WebPayment };

/** Delivery state of a job's `job.paid` webhook (delivered, dropped and exhausted are never resent). */
export interface WebhookDeliveryState {
  status: 'pending' | 'delivered' | 'dropped' | 'exhausted';
  attempts: number;
}

export interface StoredJob {
  jobId: string;
  partnerId: string;
  status: JobStatus;
  orderCode: string;
  /** ISO 8601; the expiry of the job and of every download link (links are issued once, never re-signed). */
  expiresAt: string;
  /** Every payment ref issued for the job, oldest first; all stay valid for unlock. */
  paymentRefs: string[];
  surface: Surface;
  webPayment?: WebPayment;
  payment?: Payment;
  artifacts: ArtifactDef[];
  webhook?: WebhookDeliveryState;
}

export const LedgerOutcome = { unlocked: 'unlocked', alreadyPaid: 'already_paid' } as const;
export type LedgerOutcome = (typeof LedgerOutcome)[keyof typeof LedgerOutcome];

/** One store transaction or website grant, single use across jobs. Keyed by `ledgerKey`. */
export interface LedgerEntry {
  jobId: string;
  outcome: LedgerOutcome;
}

export const ARTIFACT_DEFS: readonly ArtifactDef[] = [
  { code: 'photo-main', title: 'Photo', mimeType: 'image/jpeg', filename: 'snap4id-photo.jpg' },
  { code: 'photo-sheet', title: 'Photo sheet', mimeType: 'image/jpeg', filename: 'snap4id-sheet.jpg' },
  { code: 'photo-sheet-pdf', title: 'Photo sheet (PDF)', mimeType: 'application/pdf', filename: 'snap4id-sheet.pdf' },
];

/** Same derivation as Snap4ID's order codes: base32-Crockford of the job id's SHA-256. */
export function orderCodeFor(jobId: string): string {
  const digest = createHash('sha256').update(jobId).digest();
  let code = '';
  for (let i = 0; i < ORDER_CODE_LENGTH; i++) code += ORDER_CODE_ALPHABET[(digest[i] as number) % 32];
  return code;
}

/** Store ids are unique everywhere; a website's grant ids only per partner, so their key carries the partner. */
export const ledgerKey = (platform: string, transactionId: string, partnerId: string): string =>
  platform === Platform.web
    ? `${platform}:${partnerId}:${transactionId.replaceAll(':', '%3A')}`
    : `${platform}:${transactionId}`;

interface Snapshot {
  version: number;
  jobs: StoredJob[];
  ledger: [string, LedgerEntry][];
}

/** In-memory jobs and transaction ledger, snapshotted to `<localDir>/fake-snap4id/jobs.json` on every change. */
export class JobStore {
  private readonly jobs = new Map<string, StoredJob>();
  private readonly ledger = new Map<string, LedgerEntry>();
  private readonly file: string;

  constructor(localDir: string) {
    this.file = join(localDir, STATE_DIR, JOBS_FILE);
    if (!existsSync(this.file)) return;
    const data = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Snapshot>;
    if (data.version !== SNAPSHOT_VERSION) return;
    for (const job of data.jobs ?? []) this.jobs.set(job.jobId, job);
    for (const [key, entry] of data.ledger ?? []) this.ledger.set(key, entry);
  }

  create(partnerId: string, now: number, ttlMs: number, origin: JobOrigin = { surface: Surface.app }): StoredJob {
    const jobId = `${ZONE}-${randomUUID()}`;
    const job: StoredJob = {
      jobId,
      partnerId,
      ...origin,
      status: JobStatus.created,
      orderCode: orderCodeFor(jobId),
      expiresAt: new Date(now + ttlMs).toISOString(),
      paymentRefs: [],
      artifacts: ARTIFACT_DEFS.map((a) => ({ ...a })),
    };
    this.jobs.set(jobId, job);
    this.save();
    return job;
  }

  get(jobId: string): StoredJob | undefined {
    return this.jobs.get(jobId);
  }

  update(job: StoredJob): void {
    this.jobs.set(job.jobId, job);
    this.save();
  }

  transaction(key: string): LedgerEntry | undefined {
    return this.ledger.get(key);
  }

  /** Write a job and a ledger entry together (one snapshot). */
  record(key: string, entry: LedgerEntry, job?: StoredJob): void {
    this.ledger.set(key, entry);
    if (job) this.jobs.set(job.jobId, job);
    this.save();
  }

  clear(): void {
    this.jobs.clear();
    this.ledger.clear();
    this.save();
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const snapshot: Snapshot = { version: SNAPSHOT_VERSION, jobs: [...this.jobs.values()], ledger: [...this.ledger] };
    writeFileSync(this.file, JSON.stringify(snapshot, null, 2));
  }
}
