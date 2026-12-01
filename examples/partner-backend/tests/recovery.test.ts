import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRecovery } from '../src/recovery';
import type { StoredUnlock } from '../src/state';
import {
  JOB_ID,
  PAYMENT_REF,
  PRODUCT_ID,
  apiErrors,
  fakePartnerClient,
  fileServer,
  paidJob,
  startBackend,
  type Backend,
} from './helpers';

let backend: Backend | undefined;
let server: Awaited<ReturnType<typeof fileServer>> | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await backend?.stop();
  await server?.close();
  backend = undefined;
  server = undefined;
});

const unlock: StoredUnlock = {
  payment_ref: PAYMENT_REF,
  platform: 'test',
  product_id: PRODUCT_ID,
  transaction_id: 'tx-1',
  environment: 'test',
};

async function withPending(client = fakePartnerClient()) {
  backend = await startBackend({ client });
  await backend.state.update((data) => {
    data.purchases['tx-1'] = {
      transactionId: 'tx-1',
      jobId: JOB_ID,
      paymentRef: PAYMENT_REF,
      unlock,
      state: 'unlock_pending',
      updatedAt: 'x',
    };
  });
  return backend;
}

describe('recovery', () => {
  it('unlocks a pending purchase, then copies the files', async () => {
    server = await fileServer({ 'a.jpg': 'AAA' });
    const client = fakePartnerClient();
    client.jobAnswers = [paidJob({ 'a.jpg': 'AAA' }, server.url)];
    const b = await withPending(client);
    const result = await createRecovery(b.deps).runOnce();
    expect(result).toMatchObject({ unlocked: 1, filesCopied: 1 });
    expect(b.state.data.purchases['tx-1']).toMatchObject({ state: 'unlocked', orderCode: 'ABC123' });
    expect(existsSync(join(b.dir, 'files', JOB_ID, 'a.jpg'))).toBe(true);
    expect(client.unlockCalls[0]!.input).toEqual(unlock);
  });

  it('records a refund due when the pending purchase meets a job paid by another transaction', async () => {
    const client = fakePartnerClient();
    client.unlockAnswers = [apiErrors.alreadyPaid()];
    const b = await withPending(client);
    await createRecovery(b.deps).runOnce();
    expect(b.state.data.purchases['tx-1']?.state).toBe('refund_due');
    expect(b.logs.filter((l) => l.includes('REFUND DUE'))).toHaveLength(1);
  });

  it('leaves a purchase pending while Snap4ID is unreachable', async () => {
    const client = fakePartnerClient();
    client.unlockAnswers = [apiErrors.network()];
    const b = await withPending(client);
    expect(await createRecovery(b.deps).runOnce()).toMatchObject({ stillPending: 1 });
    expect(b.state.data.purchases['tx-1']?.state).toBe('unlock_pending');
  });

  it('leaves an unpaid job, marks 404 and past-expiry jobs expired, and never asks for them again', async () => {
    const client = fakePartnerClient();
    const b = await startBackend({ client });
    await b.state.update((data) => {
      const job = (jobId: string, extra = {}) => ({
        jobId,
        state: 'paid_pending_files' as const,
        files: [],
        updatedAt: 'x',
        ...extra,
      });
      data.jobs['eu-00000000-0000-4000-8000-000000000001'] = job('eu-00000000-0000-4000-8000-000000000001');
      data.jobs['eu-00000000-0000-4000-8000-000000000002'] = job('eu-00000000-0000-4000-8000-000000000002');
      data.jobs['eu-00000000-0000-4000-8000-000000000003'] = job('eu-00000000-0000-4000-8000-000000000003', {
        expiresAt: '2000-01-01T00:00:00Z',
      });
    });
    client.jobAnswers = [
      (call) =>
        call === 0
          ? { job_id: JOB_ID, status: 'created', paid: false, order_code: 'ABC123' }
          : apiErrors.notFound('getJob'),
    ];
    const recovery = createRecovery(b.deps);
    await recovery.runOnce();
    const jobs = b.state.data.jobs;
    expect(jobs['eu-00000000-0000-4000-8000-000000000001']?.state).toBe('paid_pending_files');
    expect(jobs['eu-00000000-0000-4000-8000-000000000002']?.state).toBe('expired');
    expect(jobs['eu-00000000-0000-4000-8000-000000000003']?.state).toBe('expired');
    const callsAfterFirst = client.getJobCalls.length;
    await recovery.runOnce();
    expect(client.getJobCalls.slice(callsAfterFirst)).toEqual(['eu-00000000-0000-4000-8000-000000000001']);
  });

  it('does not overlap runs', async () => {
    const client = fakePartnerClient();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    client.unlockAnswers = [
      () => {
        throw apiErrors.network();
      },
    ];
    const slow = client.unlock.bind(client);
    client.unlock = async (...args) => {
      await gate;
      return slow(...args);
    };
    const b = await withPending(client);
    const recovery = createRecovery(b.deps);
    const first = recovery.runOnce();
    expect(await recovery.runOnce()).toBeNull();
    release();
    expect(await first).not.toBeNull();
  });

  it('runs at start and on the interval', async () => {
    vi.useFakeTimers();
    const client = fakePartnerClient();
    client.unlockAnswers = [apiErrors.network()];
    const b = await withPending(client);
    const recovery = createRecovery(b.deps);
    recovery.start(10_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(client.unlockCalls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(client.unlockCalls).toHaveLength(2);
    recovery.stop();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(client.unlockCalls).toHaveLength(2);
  });
});
