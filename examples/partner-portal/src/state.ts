/**
 * The portal's data: one JSON file, written atomically after every change and serialised through a promise queue.
 * Replace this with your database. The one thing to keep is that `grantStore` runs one user's transactions one after
 * another. In SQL:
 *
 *   BEGIN;
 *   SELECT * FROM grants WHERE user_id = $1 ORDER BY id FOR UPDATE;   -- a second request for this user waits here
 *   UPDATE grants SET state = $2, job_id = $3, payment_ref = $4, last_photo = $5 WHERE id = $6;
 *   COMMIT;                                                          -- before the call to Snap4ID
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { STUDENTS } from './students';
import type { Grant, GrantStore } from './web-unlock';

export interface JobRecord {
  /** Absent until the student's page reports the job: the webhook can be first. */
  userId?: string;
  orderCode?: string;
  /** File names under `{dataDir}/files/{jobId}/`; empty until all are copied. */
  files: string[];
  /** Snap4ID can't continue it (expired, failed): the page must not open it again. */
  dropped?: boolean;
}

export interface Approval {
  userId: string;
  jobId: string;
  paymentRef: string;
  /** The office added a grant for it; the unlock may still be outstanding. */
  granted: boolean;
}

export interface WebhookRecord {
  eventId: string;
  jobId: string;
  payment: 'partner' | 'snap4id';
  orderCode: string;
  receivedAt: string;
  deliveries: number;
}

export interface PortalData {
  grants: Record<string, Grant[]>;
  jobs: Record<string, JobRecord>;
  approvals: Record<string, Approval>;
  webhooks: Record<string, WebhookRecord>;
}

export interface State {
  /** Read-only outside `update`. */
  readonly data: PortalData;
  /** Runs `change`, then saves. One at a time. */
  update<T>(change: (data: PortalData) => T): Promise<T>;
}

/** Random, so an id is never used twice, not even after the data folder is deleted: Snap4ID remembers them. */
export const newGrant = (): Grant => ({ id: `grant-${randomUUID()}`, state: { status: 'free' } });

function seed(): PortalData {
  const grants = Object.fromEntries(STUDENTS.map((s) => [s.id, Array.from({ length: s.photos }, newGrant)]));
  return { grants, jobs: {}, approvals: {}, webhooks: {} };
}

export async function openState(dir: string): Promise<State> {
  await mkdir(dir, { recursive: true });
  const path = join(dir, 'state.json');
  const save = async (data: PortalData): Promise<void> => {
    await writeFile(`${path}.tmp`, JSON.stringify(data, null, 2));
    await rename(`${path}.tmp`, path);
  };
  let data: PortalData;
  try {
    data = JSON.parse(await readFile(path, 'utf8')) as PortalData;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    data = seed();
    await save(data);
  }
  let queue: Promise<unknown> = Promise.resolve();
  return {
    data,
    update<T>(change: (data: PortalData) => T): Promise<T> {
      const run = async (): Promise<T> => {
        const result = change(data);
        await save(data);
        return result;
      };
      const next = queue.then(run, run);
      queue = next.catch(() => undefined);
      return next;
    },
  };
}

export function grantStore(state: State): GrantStore {
  return { transaction: (userId, change) => state.update((data) => change((data.grants[userId] ??= []))) };
}
