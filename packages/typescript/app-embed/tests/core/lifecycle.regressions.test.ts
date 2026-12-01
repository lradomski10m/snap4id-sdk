/**
 * Lifecycle defects found earlier and fixed in the code (live attempt left alone, pending purchases kept, late
 * purchases of a paid job reported, duplicate reported before finishing). Each test is the reproduction of one.
 */
import { describe, expect, it } from '@jest/globals';
import { ErrorCode, HostToWeb, PurchaseStatus, TrustMode, WebToHost } from '@snap4id-sdk/embed-protocol';
import {
  PENDING_STALE_MS,
  PurchasePortKind,
  PurchaseState,
  StartedSettlement,
  type PurchaseProvider,
} from '../../src/core';
import {
  artifactsFor,
  FAKE_STORE_DOC,
  newDevice,
  purchaseRequestFor,
  TEST_JOB_ID,
  TEST_PRODUCT,
  TEST_REF,
  TEST_REF_2,
  TestHost,
  waitFor,
  type Device,
  TEST_PLACE,
} from '../../src/testing';

async function charges(host: TestHost): Promise<number> {
  const state = await host.device.fakeStoreState.read<{ transactions: { state: string }[] }>(FAKE_STORE_DOC);
  return (state?.transactions ?? []).filter((t) => t.state === 'succeeded').length;
}

/** The process wrote `started` for TEST_REF and died while the sheet was open; the store holds the ask as pending. */
async function killedDuringPendingSheet(device: Device, host: TestHost): Promise<void> {
  await host.core.purchases.put({
    paymentRef: TEST_REF,
    jobId: TEST_JOB_ID,
    port: PurchasePortKind.fake,
    productId: TEST_PRODUCT,
    state: PurchaseState.started,
    confirmed: false,
    createdAt: device.clock.now().toISOString(),
  });
  host.dialog.answer('pending');
  await host.fakeStore.purchase(purchaseRequestFor(TEST_JOB_ID, TEST_REF));
}

/** r1 asked (pending) and closed as stale after 24 h, r2 bought and the job completed; then r1 is approved late. */
async function lateApprovalAfterPaidJob(trust: TrustMode): Promise<TestHost> {
  const device = newDevice();
  let host = new TestHost(device, {}, {}, { onCompleted: () => undefined });
  host.configure({ trustMode: trust });
  await host.core.start();
  const page = host.page();
  host.dialog.answer('pending');
  await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
  device.clock.advance(PENDING_STALE_MS + 1); // the ask is past the host's 24 h bound
  await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF_2)); // closed, bought again
  await page.send(WebToHost.jobCompleted, {
    jobId: TEST_JOB_ID,
    orderCode: 'ABC123',
    artifacts: artifactsFor(TEST_JOB_ID),
  });
  expect((await host.core.jobs.get(TEST_JOB_ID))?.unlockRef).toBe(TEST_REF_2);
  // The parent approves the first ask late, while the app is not running; the next start recovers it.
  host = host.restart();
  await host.fakeStore.approvePending();
  return host;
}

describe('purchase lifecycle regressions (fixed)', () => {
  it('recover() during an open store sheet leaves the live attempt alone; no second charge', async () => {
    const host = new TestHost();
    await host.core.start();
    const page = host.page();
    host.dialog.answer('pending');
    const release = host.dialog.hold();
    const first = page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    await waitFor(() => host.dialog.requests.length === 1);
    // On-demand recovery (e.g. network back) while the sheet is open: the `started` record is this process's attempt.
    await host.core.recover();
    expect((await host.core.purchases.byRef(TEST_REF))?.state).toBe(PurchaseState.started);
    release();
    await first;
    expect((await host.core.purchases.byRef(TEST_REF))?.state).toBe(PurchaseState.pending);
    const answer = page.sender.sent.find((m) => m.type === HostToWeb.purchaseResult);
    expect(answer?.payload).toMatchObject({ paymentRef: TEST_REF, status: PurchaseStatus.pending });
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF_2)); // the user retries
    expect(host.dialog.requests).toHaveLength(1); // answered pending, no second store purchase
    await host.fakeStore.approvePending(); // the parent approves the first ask
    expect(await charges(host)).toBe(1);
  });

  it('settleStarted reports the live attempt as `live`', async () => {
    const host = new TestHost();
    await host.core.start();
    const release = host.dialog.hold();
    const first = host.page().send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    await waitFor(() => host.dialog.requests.length === 1);
    const record = await host.core.purchases.byRef(TEST_REF);
    expect(await host.core.purchaseService.settleStarted(record!, TEST_PLACE)).toBe(StartedSettlement.live);
    release();
    await first;
  });

  it('a kill during the store sheet with an "Ask to Buy" pending keeps the record pending; no second charge', async () => {
    const device = newDevice();
    let host = new TestHost(device);
    await host.core.start();
    await killedDuringPendingSheet(device, host);
    host = host.restart();
    await host.core.start(); // recovery: the store lists the pending ask → the record is kept `pending`
    expect((await host.core.purchases.byRef(TEST_REF))?.state).toBe(PurchaseState.pending);
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF_2));
    expect(page.sender.last()?.payload).toMatchObject({ paymentRef: TEST_REF, status: PurchaseStatus.pending });
    await host.fakeStore.approvePending();
    expect(await charges(host)).toBe(1);
  });

  it('a port that cannot list pending purchases keeps the record pending until the 24 h bound', async () => {
    const device = newDevice();
    let host = new TestHost(device);
    await host.core.start();
    await killedDuringPendingSheet(device, host);
    host = host.restart();
    // The fake store without `pendingPurchases` (like StoreKit, where an "Ask to Buy" has no transaction).
    const blind: PurchaseProvider = {
      kind: host.fakeStore.kind,
      purchase: (request) => host.fakeStore.purchase(request),
      unfinished: () => host.fakeStore.unfinished(),
      finish: (transactionId) => host.fakeStore.finish(transactionId),
      onPurchaseUpdated: (listener) => host.fakeStore.onPurchaseUpdated(listener),
    };
    const record = await host.core.purchases.byRef(TEST_REF);
    const listing = { unfinished: await blind.unfinished(), pending: null };
    expect(await host.core.purchaseService.settleStarted(record!, TEST_PLACE, listing)).toBe(StartedSettlement.pending);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({ state: PurchaseState.pending });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF_2));
    expect(page.sender.last()?.payload).toMatchObject({ paymentRef: TEST_REF, status: PurchaseStatus.pending });
    expect(await charges(host)).toBe(0);
    // Past the bound, a stale one is closed and the user may buy again.
    device.clock.advance(PENDING_STALE_MS + 1);
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF_2));
    expect((await host.core.purchases.byRef(TEST_REF))?.state).toBe(PurchaseState.failed);
    expect((await host.core.purchases.byRef(TEST_REF_2))?.state).toBe(PurchaseState.succeeded);
  });

  it('verifier: a purchase approved for an already-paid job goes through its own unlock and is reported', async () => {
    const host = await lateApprovalAfterPaidJob(TrustMode.verifier);
    await host.core.start();
    // The unlock is remembered across the restart (TEST_REF_2, handed over while the job was open).
    expect((await host.core.jobs.get(TEST_JOB_ID))?.unlockRef).toBe(TEST_REF_2);
    expect((await host.core.purchases.byRef(TEST_REF_2))?.handedOver).toBe(true);
    // Recovery does not consume it: unlock evidence confirms only the purchase that unlocked the job (TEST_REF_2).
    expect(await host.fakeStore.unfinished()).toHaveLength(1);
    expect(host.core.resumeQueue.current).toContain(TEST_JOB_ID);
    // The resumed page gets it on hello, has the verifier unlock it: 409 already_paid → duplicate_purchase.
    const page = host.page();
    await page.hello({ jobId: TEST_JOB_ID });
    const result = page.sender.sent.find((m) => m.type === HostToWeb.purchaseResult);
    expect(result?.payload).toMatchObject({ paymentRef: TEST_REF, status: PurchaseStatus.succeeded });
    await page.send(WebToHost.error, { code: ErrorCode.duplicate_purchase, fatal: false, paymentRef: TEST_REF });
    expect(host.errors).toEqual([
      expect.objectContaining({ code: ErrorCode.duplicate_purchase, paymentRef: TEST_REF }),
    ]);
    expect(await host.fakeStore.unfinished()).toHaveLength(0);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({ duplicate: true, confirmed: true });
  });

  it('backend: the backend answers already_paid for the late purchase → reported, then confirmed', async () => {
    const host = await lateApprovalAfterPaidJob(TrustMode.backend);
    host.device.backend.failWith = 'already_paid';
    await host.core.start();
    const record = await host.core.purchases.byRef(TEST_REF);
    expect(record).toMatchObject({ duplicate: true, confirmed: true });
    expect(host.errors).toEqual([
      expect.objectContaining({
        code: ErrorCode.duplicate_purchase,
        paymentRef: TEST_REF,
        jobId: TEST_JOB_ID,
        transactionId: record?.transactionId,
      }),
    ]);
    expect(await host.fakeStore.unfinished()).toHaveLength(0);
    expect((await host.core.purchases.byRef(TEST_REF_2))?.confirmed).toBe(true);
  });

  it('with two candidates for the unlock, job.completed confirms neither until a duplicate report narrows it', async () => {
    const device = newDevice();
    const host = new TestHost(device, {}, {}, { onCompleted: () => undefined });
    await host.core.start();
    const page = host.page();
    host.dialog.answer('pending');
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    device.clock.advance(PENDING_STALE_MS + 1);
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF_2)); // handed over
    await host.fakeStore.approvePending(); // the first ask approved before the job completed: handed over too
    await waitFor(async () => (await host.core.purchases.byRef(TEST_REF))?.handedOver === true);
    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'A',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect(await host.fakeStore.unfinished()).toHaveLength(2); // which one unlocked the job is not known yet
    await page.send(WebToHost.error, { code: ErrorCode.duplicate_purchase, fatal: false, paymentRef: TEST_REF });
    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'A',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.unlockRef).toBe(TEST_REF_2);
    expect(await host.fakeStore.unfinished()).toHaveLength(0);
    expect(host.errors.map((e) => e.paymentRef)).toEqual([TEST_REF]);
  });

  it('duplicate_purchase reaches onError before the purchase is marked and finished', async () => {
    const host = new TestHost();
    await host.core.start();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    const reportedWhenMarked: number[] = [];
    host.core.purchases.subscribe((records) => {
      if (records.some((r) => r.paymentRef === TEST_REF && r.duplicate)) reportedWhenMarked.push(host.errors.length);
    });
    await page.send(WebToHost.error, { code: ErrorCode.duplicate_purchase, fatal: false, paymentRef: TEST_REF });
    expect(reportedWhenMarked.length).toBeGreaterThan(0);
    expect(reportedWhenMarked[0]).toBe(1);
  });
});
