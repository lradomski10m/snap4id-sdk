/**
 * Owner report (Android, Play internal testing, partner app v4 against DEV), reproduced on the fake store in Play mode
 * (`blocksRebuyUntilFinished`: a product stays owned until its purchase is finished):
 *
 * A. After a processing error (check failed) and a new, successful photo + purchase, the app kept showing the old
 *    error, also for later successful jobs.
 * B. After that, every later purchase failed with "item already owned".
 *
 * Cause on the page side (fixed in the Snap4ID page): after a retake in the same load the page never sent
 * the job creation / completion messages for the new job, so the host never got unlock evidence and never finished its store
 * purchase. The host side must not depend on that: a closed flow reopens its jobs whose purchase is unfinished
 * (`resumeLeftovers`), a new purchase of a product still owned is answered `busy` instead of asking the store (rebuy
 * guard), and the page's error belongs to its job (`SessionState.error`).
 */
import { describe, expect, it } from '@jest/globals';
import { ErrorCode, HostToWeb, PurchaseStatus, WebToHost } from '@snap4id-sdk/embed-protocol';
import { JobStatus } from '../../src/core';
import {
  artifactsFor,
  FAKE_ALREADY_OWNED_REASON,
  newDevice,
  purchaseRequestFor,
  TEST_JOB_ID,
  TEST_JOB_ID_2,
  TEST_REF,
  TEST_REF_2,
  TEST_REF_3,
  TestHost,
  waitFor,
  type TestPage,
} from '../../src/testing';

const JOB_FAILED = 'eu-11111111-2222-4333-8444-555555555555';

const playHost = () => new TestHost(newDevice(), {}, {}, { blocksRebuyUntilFinished: true });

const results = (page: TestPage) => page.sender.ofType(HostToWeb.purchaseResult).map((m) => m.payload);
const lastResult = (page: TestPage) => results(page).at(-1);

/** A page that loses track of a retake: a failed job, a retake whose job is never reported, paid, no job.completed. */
async function retakeWithoutCompletion(host: TestHost): Promise<TestPage> {
  const page = host.page();
  await page.hello();
  await page.send(WebToHost.jobCreated, { jobId: JOB_FAILED });
  await page.send(WebToHost.error, { code: ErrorCode.processing_failed, fatal: false, message: 'checks failed' });
  // The retake: no job.created for it; the payment flow asks for its purchase.
  await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
  expect(lastResult(page)?.status).toBe(PurchaseStatus.succeeded);
  return page;
}

async function storeTransactions(host: TestHost) {
  return (await host.device.fakeStoreState.read<{ transactions: { finished: boolean; state: string }[] }>('fake-store'))
    ?.transactions;
}

describe('regression B: a purchase without job.completed is finished in this process (Play rebuy)', () => {
  it('the fake store in Play mode refuses a second purchase while the first is unfinished', async () => {
    const host = playHost();
    await host.fakeStore.purchase(purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    expect(await host.fakeStore.purchase(purchaseRequestFor(TEST_JOB_ID_2, TEST_REF_2))).toEqual({
      outcome: 'failed',
      reason: FAKE_ALREADY_OWNED_REASON,
    });
  });

  it('closing the flow reopens the job whose purchase is unfinished (resumeLeftovers)', async () => {
    const host = playHost();
    const page = await retakeWithoutCompletion(host);
    page.session.dispose();
    await waitFor(() => host.core.resumeQueue.current.includes(TEST_JOB_ID));
    // The failed job has nothing to finish: not reopened.
    expect(host.core.resumeQueue.current).not.toContain(JOB_FAILED);
  });

  it('a new purchase while the product is still owned answers busy and never asks the store', async () => {
    const host = playHost();
    await retakeWithoutCompletion(host);
    const next = host.page();
    await next.hello();
    await next.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID_2 });
    const asked = host.dialog.requests.length;
    await next.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID_2, TEST_REF_2));
    expect(lastResult(next)?.status).toBe(PurchaseStatus.busy);
    expect(host.dialog.requests.length).toBe(asked);
    // The owning job is reopened to get its purchase finished.
    expect(host.core.resumeQueue.current).toContain(TEST_JOB_ID);
  });

  it('end to end: the reopened job delivers, its purchase is finished, the retry buys', async () => {
    const host = playHost();
    const page = await retakeWithoutCompletion(host);
    page.session.dispose();
    await waitFor(() => host.core.resumeQueue.current.includes(TEST_JOB_ID));

    // <Snap4IdResume>'s hidden page for the job: hello → unsolicited result → job.completed.
    const resume = host.page();
    await resume.hello({ jobId: TEST_JOB_ID });
    expect(lastResult(resume)?.status).toBe(PurchaseStatus.succeeded);
    await resume.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'ABC123',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.delivered);
    expect((await storeTransactions(host))?.every((t) => t.finished)).toBe(true);

    const next = host.page();
    await next.hello();
    await next.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID_2, TEST_REF_2));
    expect(lastResult(next)?.status).toBe(PurchaseStatus.succeeded);
  });

  it('an owning job whose unlock was seen is finished on the spot (no busy)', async () => {
    const host = playHost();
    const page = await retakeWithoutCompletion(host);
    // Unlock evidence arrives later on the same page, but the delivery callback is not reached (kill-free variant:
    // the job is marked paid by a completion that the app's onCompleted rejects).
    await host.core.jobs.update(TEST_JOB_ID, () => ({ status: JobStatus.paid }));
    const next = host.page();
    await next.hello();
    await next.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID_2, TEST_REF_3));
    expect(lastResult(next)?.status).toBe(PurchaseStatus.succeeded);
    expect(page.session.state.jobId).toBe(TEST_JOB_ID);
  });
});

describe('regression A: the page error belongs to its job', () => {
  it("a retake (another job) clears the failed job's error; a new flow starts without one", async () => {
    const host = playHost();
    const page = host.page();
    await page.hello();
    await page.send(WebToHost.jobCreated, { jobId: JOB_FAILED });
    await page.send(WebToHost.error, { code: ErrorCode.processing_failed, fatal: false });
    expect(page.session.state.error).toEqual({ code: ErrorCode.processing_failed, fatal: false, jobId: JOB_FAILED });
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    expect(page.session.state.error).toBeUndefined();
    expect(host.page().session.state.error).toBeUndefined();
  });

  it('a purchase request, a completion, a new page load or the job becoming paid clear it', async () => {
    const host = playHost();
    const page = host.page();
    await page.hello();
    const raise = () => page.send(WebToHost.error, { code: ErrorCode.unlock_rejected, fatal: false });

    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await raise();
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    expect(page.session.state.error).toBeUndefined();

    await raise();
    await page.hello({ jobId: TEST_JOB_ID });
    expect(page.session.state.error).toBeUndefined();

    await raise();
    await host.core.jobs.update(TEST_JOB_ID, () => ({ status: JobStatus.paid }));
    expect(page.session.state.error).toBeUndefined();

    await raise();
    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'ABC123',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect(page.session.state.error).toBeUndefined();
  });

  it('a duplicate_purchase is a refund report, not a page error', async () => {
    const host = playHost();
    const page = host.page();
    await page.hello();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.error, { code: ErrorCode.duplicate_purchase, fatal: false, paymentRef: TEST_REF });
    expect(page.session.state.error).toBeUndefined();
    expect(host.errors.map((e) => e.code)).toContain(ErrorCode.duplicate_purchase);
  });
});
