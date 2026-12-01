/**
 * "Ask to Buy" / pending purchases approved later: the approval goes through the same unlock path
 * as a direct success, sent unsolicited to a page open on the job; with none open, verifier trust queues the job for
 * resume and backend trust unlocks it directly.
 */
import { describe, expect, it } from '@jest/globals';
import { HostToWeb, PurchaseStatus, ReceiptKind, TrustMode, WebToHost } from '@snap4id-sdk/embed-protocol';
import {
  JobStatus,
  PurchasePortKind,
  PurchaseState,
  ResumeReason,
  type HostEvents,
  type PurchaseAttempt,
  type PurchaseProvider,
  type UnfinishedPurchase,
} from '../../src/core';
import { purchaseRequestFor, TEST_JOB_ID, TEST_PRODUCT, TEST_REF, TestHost, waitFor } from '../../src/testing';

const request = purchaseRequestFor(TEST_JOB_ID, TEST_REF);

async function pendingPurchase(trustMode: TrustMode = TrustMode.verifier) {
  const host = new TestHost();
  host.configure({ trustMode });
  await host.core.start();
  host.dialog.answer('pending');
  const page = host.page();
  await page.send(WebToHost.purchaseRequest, request);
  expect(page.sender.ofType(HostToWeb.purchaseResult)[0]?.payload.status).toBe(PurchaseStatus.pending);
  const resumes: HostEvents['resumeRequested'][] = [];
  host.core.events.on('resumeRequested', (e) => resumes.push(e));
  return { host, page, resumes };
}

describe('Ask to Buy approved later', () => {
  it('a page open on the job gets an unsolicited purchase.result with the payment ref', async () => {
    const { host, page, resumes } = await pendingPurchase();
    await host.fakeStore.approvePending();
    await waitFor(() => page.sender.ofType(HostToWeb.purchaseResult).length === 2);
    const [, approved] = page.sender.ofType(HostToWeb.purchaseResult);
    expect(approved?.replyTo).toBeUndefined();
    expect(approved?.payload).toMatchObject({ jobId: TEST_JOB_ID, paymentRef: TEST_REF, status: 'succeeded' });
    expect(approved?.payload.receipt).toBeDefined();
    expect(resumes).toEqual([]);
    expect(host.core.resumeQueue.current).toEqual([]);
    // Not confirmed before the unlock (job.completed).
    expect(await host.fakeStore.unfinished()).toHaveLength(1);
  });

  it('verifier trust, no page open: the job is queued for resume and its page gets the result on hello', async () => {
    const { host, page, resumes } = await pendingPurchase();
    page.session.dispose();
    await host.fakeStore.approvePending();
    await waitFor(() => resumes.length === 1);
    expect(resumes).toEqual([{ jobId: TEST_JOB_ID, reason: ResumeReason.purchaseResolved }]);
    expect(host.core.resumeQueue.current).toEqual([TEST_JOB_ID]);
    const resumed = host.page();
    await resumed.hello({ jobId: TEST_JOB_ID, trustMode: TrustMode.verifier });
    expect(resumed.sender.ofType(HostToWeb.purchaseResult)[0]?.payload).toMatchObject({
      paymentRef: TEST_REF,
      status: PurchaseStatus.succeeded,
    });
  });

  it('backend trust, no page open: unlocked directly (and confirmed), queued only for delivery', async () => {
    const { host, page, resumes } = await pendingPurchase(TrustMode.backend);
    page.session.dispose();
    await host.fakeStore.approvePending();
    await waitFor(() => resumes.length === 1);
    expect(host.device.backend.calls).toMatchObject([{ jobId: TEST_JOB_ID, paymentRef: TEST_REF }]);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.paid);
    expect(await host.fakeStore.unfinished()).toEqual([]);
    expect(host.core.resumeQueue.current).toEqual([TEST_JOB_ID]);
  });

  it('approved under a new transaction id: replaces the pending record (same ref, one record)', async () => {
    const listeners = new Set<(purchase: UnfinishedPurchase) => void>();
    const store: PurchaseProvider = {
      kind: PurchasePortKind.builtIn,
      purchase: async (r): Promise<PurchaseAttempt> => ({
        outcome: 'pending',
        transactionId: `deferred-${r.paymentRef}`,
      }),
      unfinished: async () => [],
      finish: async () => undefined,
      onPurchaseUpdated: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const host = new TestHost(undefined, { appStore: store });
    host.configure({ purchaseMode: 'app-store' });
    await host.core.start();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    for (const listener of listeners) {
      listener({
        transactionId: '2000000042',
        productId: TEST_PRODUCT,
        boundRef: TEST_REF.toUpperCase(),
        receipt: { kind: ReceiptKind.appStore, jws: 'a.b.c' },
      });
    }
    await waitFor(() => page.sender.ofType(HostToWeb.purchaseResult).length === 2);
    expect(
      (await host.core.purchases.forJob(TEST_JOB_ID)).map((r) => [r.paymentRef, r.transactionId, r.state]),
    ).toEqual([[TEST_REF, '2000000042', PurchaseState.succeeded]]);
  });

  it('approved for a ref this host never recorded: ignored (left for recovery to report as an orphan)', async () => {
    const { host, page } = await pendingPurchase();
    await host.core.purchases.removeForJob(TEST_JOB_ID);
    await host.fakeStore.approvePending();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(page.sender.ofType(HostToWeb.purchaseResult)).toHaveLength(1);
    expect((await host.core.recover()).orphans).toHaveLength(1);
  });
});
