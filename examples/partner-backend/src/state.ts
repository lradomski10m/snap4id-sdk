/**
 * The backend's state: one JSON file, written atomically after every change (write a temp file, then rename) and
 * serialised through a promise queue. Replace this with your database.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { UnlockInput } from '@snap4id-sdk/partner-api';

/** The unlock body to resend in recovery: everything but the receipt. */
export type StoredUnlock = UnlockInput;

export interface PurchaseRecord {
  transactionId: string;
  jobId: string;
  paymentRef: string;
  unlock: StoredUnlock;
  state: 'unlock_pending' | 'unlocked' | 'refund_due';
  orderCode?: string;
  updatedAt: string;
}

export interface JobRecord {
  jobId: string;
  orderCode?: string;
  state: 'paid_pending_files' | 'files_copied' | 'expired';
  files: string[];
  expiresAt?: string;
  updatedAt: string;
}

export interface StateData {
  version: 1;
  purchases: Record<string, PurchaseRecord>;
  jobs: Record<string, JobRecord>;
  events: Record<string, { jobId: string; receivedAt: string }>;
}

export interface State {
  /** The current data. Treat as read-only; change it only inside `update`. */
  readonly data: StateData;
  /** Runs `change` on the data, then persists. Updates run one at a time. */
  update<T>(change: (data: StateData) => T): Promise<T>;
}

export async function openState(dir: string): Promise<State> {
  await mkdir(dir, { recursive: true });
  const path = join(dir, 'state.json');
  const data = await readFile(path, 'utf8').then(
    (text) => JSON.parse(text) as StateData,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return { version: 1, purchases: {}, jobs: {}, events: {} } satisfies StateData;
    },
  );
  if (data.version !== 1) throw new Error(`unsupported state file version in ${path}`);
  let queue: Promise<unknown> = Promise.resolve();
  return {
    data,
    update<T>(change: (data: StateData) => T): Promise<T> {
      const run = async (): Promise<T> => {
        const result = change(data);
        const temp = `${path}.${process.pid}.tmp`;
        await writeFile(temp, JSON.stringify(data, null, 2));
        await rename(temp, path);
        return result;
      };
      const next = queue.then(run, run);
      queue = next.catch(() => undefined);
      return next;
    },
  };
}
