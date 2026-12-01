import { describe, expect, it } from '@jest/globals';
import { HostToWeb, isReceiptBoundTo, PurchaseStatus, WebToHost } from '@snap4id-sdk/embed-protocol';
import {
  JobStatus,
  PurchaseFailure,
  PurchaseMode,
  PurchasePortKind,
  PurchaseState,
  ResumeReason,
  type HostEvents,
  type PurchaseProvider,
} from '../../src/core';
import { FAKE_DECLINE_REASON } from '../../src/testing/fake-store';
import {
  artifactsFor,
  purchaseRequestFor,
  TEST_JOB_ID,
  TEST_REF,
  TEST_REF_2,
  TEST_REF_3,
  TestHost,
  waitFor,
} from '../../src/testing';

const request = purchaseRequestFor(TEST_JOB_ID, TEST_REF);
/** The page issues a fresh ref for every payment attempt (payment-start). */
const retry = purchaseRequestFor(TEST_JOB_ID, TEST_REF_2);

function statuses(page: ReturnType<TestHost['page']>) {
  return page.sender.ofType(HostToWeb.purchaseResult).map((m) => m.payload.status);
}

describe('cancelled and failed purchases (User Story 2)', () => {
  it('reports cancel, keeps the job in progress, leaves nothing open, and a retry can succeed', async () => {
    const host = new TestHost();
    host.dialog.answer('cancel', 'succeed');
    const page = host.page();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.purchaseRequest, request);
    expect(statuses(page)).toEqual([PurchaseStatus.cancelled]);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.inProgress);
    expect(await host.fakeStore.unfinished()).toEqual([]);
    // The write-ahead record stays, closed as cancelled: it never blocks a new attempt.
    expect(await host.core.purchases.list()).toMatchObject([
      { paymentRef: TEST_REF, state: PurchaseState.cancelled, confirmed: false },
    ]);

    await page.send(WebToHost.purchaseRequest, retry);
    expect(statuses(page)).toEqual([PurchaseStatus.cancelled, PurchaseStatus.succeeded]);
    expect(page.sender.ofType(HostToWeb.purchaseResult).map((m) => m.payload.paymentRef)).toEqual([
      TEST_REF,
      TEST_REF_2,
    ]);
    expect(host.dialog.requests.map((r) => r.paymentRef)).toEqual([TEST_REF, TEST_REF_2]);
  });

  it('reports failed with a reason and leaves the job unpaid', async () => {
    const host = new TestHost();
    host.dialog.answer('fail');
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    const [result] = page.sender.ofType(HostToWeb.purchaseResult);
    expect(result?.payload).toMatchObject({ status: PurchaseStatus.failed, reason: FAKE_DECLINE_REASON });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.inProgress);
    expect(await host.core.openPurchaseCount()).toBe(0);
  });

  it('fails cleanly when the selected purchase mode is not available on the device', async () => {
    const host = new TestHost();
    host.configure({ purchaseMode: PurchaseMode.appStore });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(page.sender.ofType(HostToWeb.purchaseResult)[0]?.payload).toMatchObject({
      status: PurchaseStatus.failed,
      reason: PurchaseFailure.modeUnavailable,
    });
  });
});

describe('binding to the payment ref', () => {
  it('buys with the page’s store binding and answers with the ref, the bound receipt and no trust field', async () => {
    const host = new TestHost();
    const page = host.page();
    const id = await page.send(WebToHost.purchaseRequest, request);
    expect(host.dialog.requests).toEqual([
      {
        jobId: TEST_JOB_ID,
        productId: request.productId,
        paymentRef: TEST_REF,
        storeBinding: { appAccountToken: TEST_REF, obfuscatedProfileId: TEST_REF },
      },
    ]);
    const [result] = page.sender.ofType(HostToWeb.purchaseResult);
    expect(result?.replyTo).toBe(id);
    expect(Object.keys(result?.payload ?? {}).sort()).toEqual(['jobId', 'paymentRef', 'receipt', 'status']);
    expect(result?.payload).toMatchObject({
      jobId: TEST_JOB_ID,
      paymentRef: TEST_REF,
      status: PurchaseStatus.succeeded,
    });
    expect(isReceiptBoundTo(result!.payload.receipt!, TEST_REF)).toBe(true);
    expect(await host.core.purchases.list()).toMatchObject([
      { paymentRef: TEST_REF, jobId: TEST_JOB_ID, state: PurchaseState.succeeded, confirmed: false },
    ]);
  });

  it('forwards the store price with the result when the store reports one', async () => {
    const price = { amount_minor: 1299, currency: 'PLN' };
    const store: PurchaseProvider = {
      kind: PurchasePortKind.builtIn,
      purchase: async (r) => ({
        outcome: 'succeeded',
        transactionId: 'tx-1',
        receipt: {
          kind: 'fake',
          testOnly: true,
          transactionId: 'tx-1',
          productId: r.productId,
          accountToken: r.paymentRef,
          purchasedAt: '2026-11-13T10:00:00.000Z',
        },
        price,
      }),
      unfinished: async () => [],
      finish: async () => undefined,
      onPurchaseUpdated: () => () => undefined,
    };
    const host = new TestHost(undefined, { appStore: store });
    host.configure({ purchaseMode: PurchaseMode.appStore });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(page.sender.ofType(HostToWeb.purchaseResult)[0]?.payload.price).toEqual(price);
  });
});

describe('one purchase per job', () => {
  it('answers busy to a second request while the first runs, without a second purchase', async () => {
    const host = new TestHost();
    const release = host.dialog.hold();
    const page = host.page();
    const first = page.send(WebToHost.purchaseRequest, request);
    await waitFor(() => host.dialog.requests.length === 1);
    await page.send(WebToHost.purchaseRequest, request);
    expect(statuses(page)).toEqual([PurchaseStatus.busy]);
    release();
    await first;
    expect(statuses(page)).toEqual([PurchaseStatus.busy, PurchaseStatus.succeeded]);
    expect(host.dialog.requests).toHaveLength(1);
    expect(await host.fakeStore.unfinished()).toHaveLength(1);
  });

  it('answers a request with a new ref from the existing unfinished purchase (its own ref) instead of buying again', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.purchaseRequest, retry);
    const [a, b] = page.sender.ofType(HostToWeb.purchaseResult);
    expect(b?.payload).toMatchObject({ status: PurchaseStatus.succeeded, paymentRef: TEST_REF });
    expect(b?.payload.receipt).toEqual(a?.payload.receipt);
    expect(host.dialog.requests).toHaveLength(1);
    expect(await host.fakeStore.unfinished()).toHaveLength(1);
  });

  it('answers pending to a new ref while the job’s purchase is pending, without buying again', async () => {
    const host = new TestHost();
    host.dialog.answer('pending');
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.purchaseRequest, retry);
    expect(page.sender.ofType(HostToWeb.purchaseResult).map((m) => [m.payload.status, m.payload.paymentRef])).toEqual([
      [PurchaseStatus.pending, TEST_REF],
      [PurchaseStatus.pending, TEST_REF],
    ]);
    expect(host.dialog.requests).toHaveLength(1);
  });
});

describe('pending purchases', () => {
  it('reports pending, does not buy again while pending, and unlocks when the purchase later succeeds', async () => {
    const host = new TestHost();
    await host.core.start();
    host.dialog.answer('pending');
    const page = host.page();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.purchaseRequest, retry);
    expect(statuses(page)).toEqual([PurchaseStatus.pending, PurchaseStatus.pending]);
    expect(host.dialog.requests).toHaveLength(1);
    expect(await host.fakeStore.unfinished()).toEqual([]);

    await host.fakeStore.approvePending();
    await waitFor(() => statuses(page).length === 3);
    const resolved = page.sender.ofType(HostToWeb.purchaseResult)[2];
    expect(resolved?.replyTo).toBeUndefined();
    expect(resolved?.payload).toMatchObject({ status: PurchaseStatus.succeeded, paymentRef: TEST_REF });
    expect(isReceiptBoundTo(resolved!.payload.receipt!, TEST_REF)).toBe(true);

    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'P',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.delivered);
    expect(await host.fakeStore.unfinished()).toEqual([]);
    expect(await host.core.openPurchaseCount()).toBe(0);
  });

  it('asks for the job to be resumed when it resolves with no page open; the reopened page gets the result unasked', async () => {
    const host = new TestHost();
    await host.core.start();
    host.dialog.answer('pending');
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    page.session.dispose();
    const resumes: HostEvents['resumeRequested'][] = [];
    host.core.events.on('resumeRequested', (e) => resumes.push(e));
    await host.fakeStore.approvePending();
    await waitFor(() => resumes.length === 1);
    expect(resumes).toEqual([{ jobId: TEST_JOB_ID, reason: ResumeReason.purchaseResolved }]);
    // The resumed page gets the now-succeeded purchase on hello, unsolicited; a new request buys nothing.
    const resumed = host.page();
    await resumed.hello({ jobId: TEST_JOB_ID, trustMode: 'verifier' });
    const [unsolicited] = resumed.sender.ofType(HostToWeb.purchaseResult);
    expect(unsolicited?.replyTo).toBeUndefined();
    expect(unsolicited?.payload).toMatchObject({ status: PurchaseStatus.succeeded, paymentRef: TEST_REF });
    await resumed.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF_3));
    expect(statuses(resumed)).toEqual([PurchaseStatus.succeeded, PurchaseStatus.succeeded]);
    expect(host.dialog.requests).toHaveLength(1);
  });
});

describe('debug: kill after payment', () => {
  it('stores the purchase, sends no result, emits simulatedKill and resets the switch', async () => {
    const host = new TestHost();
    host.configure({ debug: { killAfterPayment: true } });
    const kills: HostEvents['simulatedKill'][] = [];
    host.core.events.on('simulatedKill', (e) => kills.push(e));
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(page.sender.ofType(HostToWeb.purchaseResult)).toEqual([]);
    expect(kills.map((k) => k.jobId)).toEqual([TEST_JOB_ID]);
    expect(await host.fakeStore.unfinished()).toHaveLength(1);
    expect(await host.core.purchases.list()).toMatchObject([
      { paymentRef: TEST_REF, jobId: TEST_JOB_ID, confirmed: false },
    ]);
    expect(host.debug.killAfterPayment).toBe(false);
  });
});
