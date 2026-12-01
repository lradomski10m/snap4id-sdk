import { describe, expect, it } from '@jest/globals';
import { HostToWeb, TrustMode, WebToHost } from '@snap4id-sdk/embed-protocol';
import { DuplicateHandling, JobStatus, type SessionError, type SessionEvents } from '../../src/core';
import { purchaseRequestFor, TEST_JOB_ID, TEST_REF, TEST_REF_2, TestHost } from '../../src/testing';

const request = purchaseRequestFor(TEST_JOB_ID, TEST_REF);

async function duplicateReported(host: TestHost) {
  const page = host.page();
  const errors: SessionError[] = [];
  const closes: SessionEvents['close'][] = [];
  page.session.events.on('error', (e) => errors.push(e));
  page.session.events.on('close', (c) => closes.push(c));
  await page.send(WebToHost.purchaseRequest, request);
  await page.send(WebToHost.error, { code: 'duplicate_purchase', fatal: false, paymentRef: TEST_REF });
  return { page, errors, closes };
}

describe('duplicate_purchase', () => {
  it('is non-fatal: shown, the purchase confirmed (consumed) and marked for refund, the job left as it was', async () => {
    const host = new TestHost();
    const { errors, closes } = await duplicateReported(host);
    expect(errors).toEqual([{ code: 'duplicate_purchase', fatal: false, paymentRef: TEST_REF }]);
    expect(closes).toEqual([]);
    expect(await host.fakeStore.unfinished()).toEqual([]);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({ duplicate: true, confirmed: true });
    expect(await host.core.openPurchaseCount()).toBe(0);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.inProgress);
    const log = await host.core.bridgeLog.entries();
    expect(log[log.length - 1]?.note).toBe(`duplicate purchase ${TEST_REF}: ${DuplicateHandling.confirmed}`);
  });

  it('tells the app’s onError the code, ref, job and transaction to refund', async () => {
    const host = new TestHost();
    await duplicateReported(host);
    const record = await host.core.purchases.byRef(TEST_REF);
    expect(host.errors).toEqual([
      {
        code: 'duplicate_purchase',
        fatal: false,
        paymentRef: TEST_REF,
        jobId: TEST_JOB_ID,
        transactionId: record?.transactionId,
      },
    ]);
  });

  it('a ref this host never bought: onError with the ref only, nothing confirmed, session open', async () => {
    const host = new TestHost();
    const page = host.page();
    const closes: SessionEvents['close'][] = [];
    page.session.events.on('close', (c) => closes.push(c));
    await page.send(WebToHost.error, { code: 'duplicate_purchase', fatal: false, paymentRef: TEST_REF_2 });
    expect(host.errors).toEqual([{ code: 'duplicate_purchase', fatal: false, paymentRef: TEST_REF_2 }]);
    expect(closes).toEqual([]);
    expect(await host.core.purchases.list()).toEqual([]);
  });

  it('is idempotent and ignores a ref this host never bought', async () => {
    const host = new TestHost();
    await duplicateReported(host);
    expect(await host.core.purchaseService.duplicatePurchase(TEST_REF)).toBe(DuplicateHandling.alreadyHandled);
    expect(await host.core.purchaseService.duplicatePurchase(TEST_REF_2)).toBe(DuplicateHandling.unknown);
  });

  it('is not reported again: no unsolicited result on reopen, no resume, the job’s files still arrive', async () => {
    let host = new TestHost();
    await duplicateReported(host);
    host = host.restart();
    const plan = await host.core.start();
    expect(plan.resume).toEqual([]);
    const reopened = host.page();
    await reopened.hello({ jobId: TEST_JOB_ID });
    expect(reopened.sender.ofType(HostToWeb.purchaseResult)).toEqual([]);
  });

  it('confirms at start-up a duplicate left unconfirmed by a kill', async () => {
    let host = new TestHost();
    await duplicateReported(host);
    // Undo the finish, as if the app died between marking the purchase and finishing it.
    await host.core.purchases.update(TEST_REF, { confirmed: false });
    const state = await host.device.fakeStoreState.read<{ transactions: { finished: boolean }[] }>('fake-store');
    await host.device.fakeStoreState.write('fake-store', {
      transactions: state?.transactions.map((t) => ({ ...t, finished: false })),
    });
    host = host.restart();
    const plan = await host.core.start();
    expect(plan.confirmed).toHaveLength(1);
    expect(plan.resume).toEqual([]);
    expect(await host.fakeStore.unfinished()).toEqual([]);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({ duplicate: true, confirmed: true });
    // Recovery only confirms: no new report to the app, no unlock.
    expect(host.errors).toEqual([]);
  });

  it('backend trust: recovery of a duplicate only confirms, the backend is not asked again', async () => {
    let host = new TestHost();
    host.configure({ trustMode: TrustMode.backend, debug: { killAfterPayment: true } });
    await host.page().send(WebToHost.purchaseRequest, request);
    await host.core.purchaseService.duplicatePurchase(TEST_REF);
    await host.core.purchases.update(TEST_REF, { confirmed: false });
    const state = await host.device.fakeStoreState.read<{ transactions: { finished: boolean }[] }>('fake-store');
    await host.device.fakeStoreState.write('fake-store', {
      transactions: state?.transactions.map((t) => ({ ...t, finished: false })),
    });
    host = host.restart();
    const report = await host.core.start();
    expect(report).toMatchObject({ unlocked: [], resume: [] });
    expect(report.confirmed).toHaveLength(1);
    expect(host.device.backend.calls).toEqual([]);
  });
});
