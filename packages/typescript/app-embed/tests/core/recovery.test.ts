import { describe, expect, it } from '@jest/globals';
import {
  HostToWeb,
  isReceiptBoundTo,
  PurchaseStatus,
  ReceiptKind,
  TrustMode,
  WebToHost,
  type Receipt,
} from '@snap4id-sdk/embed-protocol';
import {
  buildLaunchUrl,
  canReopen,
  DeliveryOutcome,
  JobStatus,
  launchFor,
  LogNote,
  PurchaseMode,
  PurchasePortKind,
  PurchaseFailure,
  PurchaseState,
  recoverWith,
  ResumeReason,
  type HostEvents,
  type PurchaseProvider,
  type PurchaseRecord,
  type UnfinishedPurchase,
} from '../../src/core';
import {
  artifactsFor,
  purchaseRequestFor,
  TEST_JOB_ID,
  TEST_JOB_ID_2,
  newDevice,
  TEST_PRODUCT,
  TEST_REF,
  TEST_REF_2,
  TEST_REF_3,
  TestHost,
  type TestPage,
} from '../../src/testing';

const request = purchaseRequestFor(TEST_JOB_ID, TEST_REF);
const completion = (jobId = TEST_JOB_ID) => ({ jobId, orderCode: 'ORD001', artifacts: artifactsFor(jobId) });

async function finishCount(host: TestHost): Promise<number> {
  const state = await host.device.fakeStoreState.read<{ transactions: { finished: boolean }[] }>('fake-store');
  return state?.transactions.filter((t) => t.finished).length ?? 0;
}

async function resumePage(host: TestHost, jobId = TEST_JOB_ID): Promise<TestPage> {
  const page = host.page();
  const { trustMode } = host.setup;
  await page.hello({ jobId, trustMode });
  return page;
}

describe('kill between purchase and unlock, then restart (User Story 3.1)', () => {
  it('resumes the job, sends the stored receipt unsolicited, stores the files once and only then finishes', async () => {
    let host = new TestHost();
    host.configure({ debug: { killAfterPayment: true } });
    const page = host.page();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.purchaseRequest, request);
    const [stored] = await host.fakeStore.unfinished();

    host = host.restart();
    const plan = await host.core.start();
    expect(plan.resume).toEqual([TEST_JOB_ID]);
    expect(plan.confirmed).toEqual([]);
    expect(await finishCount(host)).toBe(0);
    expect((await host.core.launch({ jobId: TEST_JOB_ID })).url).toBe(
      `http://127.0.0.1:8090/embed/test-verifier/job/${TEST_JOB_ID}`,
    );

    // The page does not ask again: the result arrives after the hello reply, without replyTo.
    const resumed = await resumePage(host);
    expect(resumed.sender.sent.map((m) => m.type)).toEqual([HostToWeb.hello, HostToWeb.purchaseResult]);
    const [result] = resumed.sender.ofType(HostToWeb.purchaseResult);
    expect(result?.replyTo).toBeUndefined();
    expect(result?.payload).toMatchObject({
      jobId: TEST_JOB_ID,
      paymentRef: TEST_REF,
      status: PurchaseStatus.succeeded,
    });
    expect(result?.payload.receipt).toEqual(stored?.receipt);
    expect(isReceiptBoundTo(result!.payload.receipt!, TEST_REF)).toBe(true);
    // Should the page start another payment anyway (fresh ref), no second purchase is made.
    await resumed.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF_2));
    expect(resumed.sender.ofType(HostToWeb.purchaseResult)[1]?.payload.paymentRef).toBe(TEST_REF);
    expect(host.dialog.requests).toEqual([]);
    expect(await finishCount(host)).toBe(0);

    await resumed.send(WebToHost.jobCompleted, completion());
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.delivered);
    expect(await finishCount(host)).toBe(1);
    expect(host.device.files.downloads).toHaveLength(3);

    host = host.restart();
    expect((await host.core.start()).resume).toEqual([]);
    expect(await finishCount(host)).toBe(1);
    // A reopen after the files are saved reports nothing: the purchase is finished.
    expect((await resumePage(host)).sender.ofType(HostToWeb.purchaseResult)).toEqual([]);
  });

  it('backend mode: recovery unlocks through the backend; the resumed page then only gets its files', async () => {
    let host = new TestHost();
    host.configure({ trustMode: TrustMode.backend, debug: { killAfterPayment: true } });
    await host.page().send(WebToHost.purchaseRequest, request);
    host = host.restart();
    const plan = await host.core.start();
    expect(plan.unlocked).toEqual([TEST_JOB_ID]);
    expect(host.device.backend.calls).toMatchObject([{ jobId: TEST_JOB_ID, paymentRef: TEST_REF }]);
    const resumed = await resumePage(host);
    expect(resumed.sender.ofType(HostToWeb.purchaseResult)).toEqual([]);
    await resumed.send(WebToHost.jobCompleted, completion());
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.delivered);
  });

  it('backend mode: a backend down at start-up is retried when the job’s page opens, and the result sent unasked', async () => {
    let host = new TestHost();
    host.configure({ trustMode: TrustMode.backend, debug: { killAfterPayment: true } });
    await host.page().send(WebToHost.purchaseRequest, request);
    host.device.backend.failWith = 'offline';
    host = host.restart();
    expect((await host.core.start()).unlocked).toEqual([]);
    host.device.backend.failWith = null;
    const resumed = await resumePage(host);
    const [result] = resumed.sender.ofType(HostToWeb.purchaseResult);
    expect(result?.replyTo).toBeUndefined();
    expect(result?.payload).toEqual({ jobId: TEST_JOB_ID, paymentRef: TEST_REF, status: PurchaseStatus.succeeded });
    expect(await finishCount(host)).toBe(1);
  });
});

describe('dropped completion (User Story 3.2)', () => {
  it('drops one completion, logs it, resets the switch, and the job is resumed on the next start', async () => {
    let host = new TestHost();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    host.configure({ debug: { dropNextCompletion: true } });
    await page.send(WebToHost.jobCompleted, completion());
    const log = await host.core.bridgeLog.entries();
    expect(log[log.length - 1]).toMatchObject({ type: WebToHost.jobCompleted, note: LogNote.droppedDebug });
    expect(host.debug.dropNextCompletion).toBe(false);
    expect(host.device.files.downloads).toEqual([]);
    expect(await host.fakeStore.unfinished()).toHaveLength(1);

    host = host.restart();
    expect((await host.core.start()).resume).toEqual([TEST_JOB_ID]);
    const resumed = await resumePage(host);
    await resumed.send(WebToHost.jobCompleted, completion());
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.delivered);
    expect(await finishCount(host)).toBe(1);
  });
});

describe('duplicate completion (User Story 3.3)', () => {
  it('stores one set of files and logs the duplicate', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.jobCompleted, completion());
    await page.send(WebToHost.jobCompleted, completion());
    expect(host.device.files.downloads).toHaveLength(3);
    const log = (await host.core.bridgeLog.entries()).filter((e) => e.type === WebToHost.jobCompleted);
    expect(log.map((e) => e.note)).toEqual([undefined, LogNote.duplicate]);
    expect(await finishCount(host)).toBe(1);
  });

  it('treats a completion arriving while the first is still downloading as a duplicate', async () => {
    const host = new TestHost();
    const page = host.page();
    const second = host.page();
    await Promise.all([
      page.send(WebToHost.jobCompleted, completion()),
      second.send(WebToHost.jobCompleted, completion()),
    ]);
    expect(host.device.files.downloads).toHaveLength(3);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.delivered);
  });

  it('confirms a purchase left unconfirmed by a kill between delivery and confirmation', async () => {
    let host = new TestHost();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.jobCompleted, completion());
    // Undo the finish, as if the app died right after the delivery was acknowledged.
    const state = await host.device.fakeStoreState.read<{ transactions: { finished: boolean }[] }>('fake-store');
    await host.device.fakeStoreState.write('fake-store', {
      transactions: state?.transactions.map((t) => ({ ...t, finished: false })),
    });
    host = host.restart();
    const plan = await host.core.start();
    expect(plan.resume).toEqual([]);
    expect(plan.confirmed).toHaveLength(1);
    expect(await host.fakeStore.unfinished()).toEqual([]);
  });
});

describe('partial, offline and expired downloads (opt-in helper in onCompleted)', () => {
  it('keeps a partially downloaded job paid, resumes it, and fetches only the missing file', async () => {
    let host = new TestHost();
    host.device.files.behaviour = (url) => (url.includes('sheet.pdf') ? 'offline' : 'ok');
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.jobCompleted, completion());
    const job = await host.core.jobs.get(TEST_JOB_ID);
    expect(job?.status).toBe(JobStatus.paid);
    expect(await host.core.downloads.forJob(TEST_JOB_ID)).toHaveLength(2);
    expect(job?.lastError).toMatch(/sheet\.pdf/);
    // job.completed is unlock evidence: confirmed even though the app's delivery failed.
    expect(await finishCount(host)).toBe(1);

    host.device.files.behaviour = () => 'ok';
    host = host.restart();
    expect((await host.core.start()).resume).toEqual([TEST_JOB_ID]);
    const resumed = await resumePage(host);
    await resumed.send(WebToHost.jobCompleted, completion());
    const saved = await host.core.jobs.get(TEST_JOB_ID);
    expect(saved?.status).toBe(JobStatus.delivered);
    expect(saved?.lastError).toBeUndefined();
    expect(host.device.files.downloads.filter((u) => u.includes('sheet.pdf'))).toHaveLength(2);
    expect(host.device.files.downloads).toHaveLength(4);
    expect(await finishCount(host)).toBe(1);
  });

  it('downloads after being offline, with nothing lost meanwhile (User Story 3.4)', async () => {
    let host = new TestHost();
    host.device.files.behaviour = () => 'offline';
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.jobCompleted, completion());
    expect(await host.core.downloads.forJob(TEST_JOB_ID)).toEqual([]);
    host.device.files.behaviour = () => 'ok';
    host = host.restart();
    expect((await host.core.start()).resume).toEqual([TEST_JOB_ID]);
    await (await resumePage(host)).send(WebToHost.jobCompleted, completion());
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.delivered);
  });

  it('asks for the job to be reopened when a link has expired', async () => {
    const host = new TestHost();
    host.device.files.behaviour = (url) => (url.includes('photo.jpg') ? 'expired' : 'ok');
    const events: HostEvents['resumeRequested'][] = [];
    const deliveries: HostEvents['deliveryFinished'][] = [];
    host.core.events.on('resumeRequested', (e) => events.push(e));
    host.core.events.on('deliveryFinished', (e) => deliveries.push(e));
    await host.page().send(WebToHost.jobCompleted, completion());
    expect(events).toEqual([{ jobId: TEST_JOB_ID, reason: ResumeReason.expired }]);
    // onCompleted rejected: `failed`; the job stays paid and queued for resume.
    expect(deliveries).toEqual([{ jobId: TEST_JOB_ID, outcome: DeliveryOutcome.failed }]);
    expect(host.core.resumeQueue.current).toEqual([TEST_JOB_ID]);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.paid);
  });

  it('keeps the job resumable and the error visible when storage is full', async () => {
    const host = new TestHost();
    host.device.files.behaviour = () => 'full';
    await host.page().send(WebToHost.jobCompleted, completion());
    const job = await host.core.jobs.get(TEST_JOB_ID);
    expect(job?.status).toBe(JobStatus.paid);
    expect(job?.lastError).toMatch(/no space left/);
    expect((await host.core.recover()).resume).toEqual([TEST_JOB_ID]);
  });
});

describe('what recovery resumes', () => {
  it('resumes paid jobs and in-progress jobs with a succeeded purchase, nothing else', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID_2 });
    host.dialog.answer('cancel');
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID_2, TEST_REF_3));
    expect((await host.core.recover()).resume).toEqual([]);
    await page.send(WebToHost.purchaseRequest, request);
    expect((await host.core.recover()).resume).toEqual([TEST_JOB_ID]);
  });

  it('reports an unfinished purchase whose record was lost as an orphan (a payment ref does not name the job)', async () => {
    let host = new TestHost();
    await host.page().send(WebToHost.purchaseRequest, request);
    await host.core.clearAllData();
    host = host.restart();
    const plan = await host.core.start();
    const [unfinished] = await host.fakeStore.unfinished();
    expect(plan.orphans).toEqual([
      { transactionId: unfinished?.transactionId, productId: TEST_PRODUCT, boundRef: TEST_REF },
    ]);
    expect(plan.resume).toEqual([]);
    expect(await host.core.jobs.list()).toEqual([]);
  });

  it('maps a store purchase back to its attempt by transaction id or by the bound ref (any case), else an orphan', async () => {
    const appStoreReceipt: Receipt = { kind: ReceiptKind.appStore, jws: 'aGVhZA.cGF5bG9hZA.c2ln' };
    const purchase = (boundRef: string, transactionId: string): UnfinishedPurchase => ({
      transactionId,
      productId: TEST_PRODUCT,
      boundRef,
      receipt: appStoreReceipt,
    });
    const appStore: PurchaseProvider = {
      kind: PurchasePortKind.builtIn,
      purchase: async () => ({ outcome: 'pending', transactionId: `deferred-${TEST_REF}` }),
      unfinished: async () => [
        // StoreKit may hand the token back in upper case, under the real (not the placeholder) transaction id.
        purchase(TEST_REF.toUpperCase(), '2000000001'),
        purchase(TEST_REF_3, '2000000002'),
      ],
      finish: async () => undefined,
      onPurchaseUpdated: () => () => undefined,
    };
    let host = new TestHost(undefined, { appStore });
    host.configure({ purchaseMode: PurchaseMode.appStore });
    await host.page().send(WebToHost.purchaseRequest, request);
    host = host.restart();
    const plan = await host.core.start();
    expect(plan.resume).toEqual([TEST_JOB_ID]);
    expect(plan.orphans).toEqual([{ transactionId: '2000000002', productId: TEST_PRODUCT, boundRef: TEST_REF_3 }]);
    expect(await host.core.purchases.list()).toMatchObject([
      {
        paymentRef: TEST_REF,
        transactionId: '2000000001',
        jobId: TEST_JOB_ID,
        port: PurchasePortKind.builtIn,
        state: PurchaseState.succeeded,
        confirmed: false,
      },
    ]);
  });

  it('reports a store that cannot list its purchases instead of failing', async () => {
    const broken: PurchaseProvider = {
      kind: PurchasePortKind.builtIn,
      purchase: async () => ({ outcome: 'cancelled' }),
      unfinished: async () => {
        throw new Error('native module missing');
      },
      finish: async () => undefined,
      onPurchaseUpdated: () => () => undefined,
    };
    const plan = await new TestHost(undefined, { appStore: broken }).core.start();
    expect(plan.errors).toEqual(['app-store: native module missing']);
  });
});

describe('a job the page created and then abandoned (edge case)', () => {
  it('keeps one "in progress" record across restarts, and the tester can reopen it at its resume URL', async () => {
    let host = new TestHost();
    const page = host.page();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    page.session.dispose();

    host = host.restart();
    const plan = await host.core.start();
    // Nothing was paid, so start-up recovery leaves it alone; it stays listed and reopenable by hand.
    expect(plan.resume).toEqual([]);
    const jobs = await host.core.jobs.list();
    expect(jobs.map((job) => [job.jobId, job.status])).toEqual([[TEST_JOB_ID, JobStatus.inProgress]]);
    expect(canReopen(jobs[0]!)).toBe(true);
    expect((await host.core.launch({ jobId: TEST_JOB_ID })).url).toBe(
      `http://127.0.0.1:8090/embed/test-verifier/job/${TEST_JOB_ID}`,
    );

    const resumed = await resumePage(host);
    expect(resumed.sender.ofType(HostToWeb.purchaseResult)).toEqual([]);
    await resumed.send(WebToHost.purchaseRequest, request);
    await resumed.send(WebToHost.jobCompleted, completion());
    const saved = await host.core.jobs.get(TEST_JOB_ID);
    expect(saved?.status).toBe(JobStatus.delivered);
    expect(canReopen(saved!)).toBe(false);
    expect(await host.core.jobs.list()).toHaveLength(1);
  });

  it('offers reopening for every status but delivered', () => {
    expect(Object.values(JobStatus).filter((status) => canReopen({ status }))).toEqual(
      Object.values(JobStatus).filter((status) => status !== JobStatus.delivered),
    );
  });
});

describe('launch URLs', () => {
  it('builds new and resume URLs, with the optional auto flag', () => {
    expect(buildLaunchUrl('http://127.0.0.1:8090/', 'test-verifier')).toBe('http://127.0.0.1:8090/embed/test-verifier');
    expect(buildLaunchUrl('http://127.0.0.1:8090', 'test-verifier', { jobId: TEST_JOB_ID, auto: true })).toBe(
      `http://127.0.0.1:8090/embed/test-verifier/job/${TEST_JOB_ID}?auto=1`,
    );
  });

  it('derives the URL and allowed origin from the place, and applies the origin policy', () => {
    expect(launchFor({ origin: 'https://snap4.id', partnerId: 'test-verifier' })).toEqual({
      url: 'https://snap4.id/embed/test-verifier',
      allowedOrigin: 'https://snap4.id',
      origin: 'https://snap4.id',
      partnerId: 'test-verifier',
      allowed: true,
    });
    // A pre-production origin: only when the app trusts it (build-time `trustedOrigins`), then in every build.
    const staging = { origin: 'https://staging.example', partnerId: 'test-verifier' };
    expect(launchFor(staging).allowed).toBe(false);
    expect(launchFor(staging, { trustedOrigins: ['https://staging.example'] })).toMatchObject({
      url: 'https://staging.example/embed/test-verifier',
      allowedOrigin: 'https://staging.example',
      allowed: true,
    });
    const local = { origin: 'http://127.0.0.1:8080', partnerId: 'test-verifier' };
    expect(launchFor(local).allowed).toBe(false);
    expect(launchFor(local, { allowLocalOrigins: true }).allowed).toBe(true);
    expect(launchFor({ origin: 'http://example.com', partnerId: 'p' }, { allowLocalOrigins: true }).allowed).toBe(
      false,
    );
    expect(launchFor(local, { dev: true })).toMatchObject({
      url: 'http://127.0.0.1:8080/embed/test-verifier',
      allowed: true,
    });
    expect(launchFor({ origin: 'https://Example.test:8443/', partnerId: 'p' }, { dev: true })).toMatchObject({
      url: 'https://example.test:8443/embed/p',
      allowedOrigin: 'https://example.test:8443',
      allowed: false,
    });
    // A base URL with a path is not an origin: refused.
    expect(launchFor({ origin: 'https://snap4.id/base', partnerId: 'p' }).allowed).toBe(false);
  });

  it('resumes a job on the origin and partner it was created on, even after the config changed', async () => {
    const host = new TestHost();
    await host.page().send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    host.configure({ origin: 'https://snap4.id', partnerId: 'other' });
    expect((await host.core.launch({ jobId: TEST_JOB_ID })).url).toBe(
      `http://127.0.0.1:8090/embed/test-verifier/job/${TEST_JOB_ID}`,
    );
    expect((await host.core.launch()).url).toBe('https://snap4.id/embed/other');
  });
});

/** Rewrites the attempt to how it was stored before the store answered (write-ahead `started`). */
async function backToStarted(host: TestHost, paymentRef = TEST_REF): Promise<PurchaseRecord> {
  const record = (await host.core.purchases.byRef(paymentRef)) as PurchaseRecord;
  await host.core.purchases.put({
    paymentRef: record.paymentRef,
    jobId: record.jobId,
    port: record.port,
    productId: record.productId,
    state: PurchaseState.started,
    confirmed: false,
    createdAt: record.createdAt,
  });
  return record;
}

describe('every kill point recovers (User Story 2)', () => {
  it('kill during the store sheet (started + charged): adopted by bound ref, resumed, result sent unasked', async () => {
    let host = new TestHost();
    host.configure({ debug: { killAfterPayment: true } });
    await host.page().send(WebToHost.purchaseRequest, request);
    const charged = await backToStarted(host);
    host = host.restart();
    const report = await host.core.start();
    expect(report).toEqual({ resume: [TEST_JOB_ID], confirmed: [], unlocked: [], orphans: [], errors: [] });
    expect(host.core.resumeQueue.current).toEqual([TEST_JOB_ID]);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({
      state: PurchaseState.succeeded,
      transactionId: charged.transactionId,
      confirmed: false,
    });
    const resumed = await resumePage(host);
    expect(resumed.sender.ofType(HostToWeb.purchaseResult)[0]?.payload).toMatchObject({
      paymentRef: TEST_REF,
      status: PurchaseStatus.succeeded,
    });
    expect(await finishCount(host)).toBe(0);
    await resumed.send(WebToHost.jobCompleted, completion());
    expect(await finishCount(host)).toBe(1);
    expect(host.core.resumeQueue.current).toEqual([]);
  });

  it('kill during the store sheet, backend trust: unlocked and confirmed on start', async () => {
    let host = new TestHost();
    host.configure({ trustMode: TrustMode.backend, debug: { killAfterPayment: true } });
    await host.page().send(WebToHost.purchaseRequest, request);
    await backToStarted(host);
    host = host.restart();
    const report = await host.core.start();
    expect(report.unlocked).toEqual([TEST_JOB_ID]);
    expect(report.resume).toEqual([TEST_JOB_ID]);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.paid);
    expect(await finishCount(host)).toBe(1);
  });

  it('kill during the store sheet with nothing charged: closed as interrupted, nothing resumed', async () => {
    let host = new TestHost();
    // The sheet never answers: the process is gone with it.
    host.dialog.hold();
    void host.page().send(WebToHost.purchaseRequest, request);
    await waitForRecord(host);
    host = host.restart();
    const report = await host.core.start();
    expect(report.resume).toEqual([]);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({
      state: PurchaseState.failed,
      reason: PurchaseFailure.interrupted,
    });
  });

  it('kill after unlock evidence before confirmation: confirmed on start, and resumed for delivery', async () => {
    let host = new TestHost();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    // job.completed seen (paid) but the app died before the store finish.
    await host.core.jobs.update(TEST_JOB_ID, () => ({ status: JobStatus.paid }));
    host = host.restart();
    const report = await host.core.start();
    expect(report.confirmed).toHaveLength(1);
    expect(report.resume).toEqual([TEST_JOB_ID]);
    expect(await finishCount(host)).toBe(1);
  });

  it('kill after unlock before the app acknowledged: resumed, onCompleted called again on the re-sent completion', async () => {
    let fail = true;
    let host = new TestHost(
      undefined,
      {},
      {},
      {
        onCompleted: () => {
          if (fail) throw new Error('killed');
        },
      },
    );
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.jobCompleted, completion());
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.paid);
    fail = false;
    host = host.restart();
    expect((await host.core.start()).resume).toEqual([TEST_JOB_ID]);
    await (await resumePage(host)).send(WebToHost.jobCompleted, completion());
    expect(host.completions.map((c) => c.jobId)).toEqual([TEST_JOB_ID]);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.delivered);
    expect(host.core.resumeQueue.current).toEqual([]);
  });

  it('an orphan is left unfinished and reported to onError as orphan_purchase', async () => {
    let host = new TestHost();
    await host.page().send(WebToHost.purchaseRequest, request);
    await host.core.clearAllData();
    host = host.restart();
    const report = await host.core.start();
    const [unfinished] = await host.fakeStore.unfinished();
    expect(report.orphans).toEqual([
      { transactionId: unfinished?.transactionId, productId: TEST_PRODUCT, boundRef: TEST_REF },
    ]);
    expect(host.errors).toEqual([
      expect.objectContaining({
        code: 'orphan_purchase',
        fatal: false,
        transactionId: unfinished?.transactionId,
        paymentRef: TEST_REF,
      }),
    ]);
    expect(await host.fakeStore.unfinished()).toHaveLength(1);
  });

  it('headless recoverWith(deps): create, start, stop on the same device', async () => {
    let host = new TestHost();
    host.configure({ trustMode: TrustMode.backend, debug: { killAfterPayment: true } });
    await host.page().send(WebToHost.purchaseRequest, request);
    host = host.restart();
    const report = await recoverWith(host.deps());
    expect(report.unlocked).toEqual([TEST_JOB_ID]);
    expect(await finishCount(host)).toBe(1);
  });
});

async function waitForRecord(host: TestHost): Promise<void> {
  for (let i = 0; i < 100 && !(await host.core.purchases.byRef(TEST_REF)); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}
