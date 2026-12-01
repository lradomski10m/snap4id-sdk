import { describe, expect, it } from '@jest/globals';
import {
  ErrorCode,
  HostToWeb,
  isReceiptBoundTo,
  PurchaseStatus,
  TrustMode,
  WebToHost,
} from '@snap4id-sdk/embed-protocol';
import {
  AlreadyPaidError,
  BACKEND_TIMEOUT_MS,
  isAlreadyPaid,
  JobStatus,
  PurchaseMode,
  trustPortFrom,
  type ComponentError,
  type Snap4IdConfig,
} from '../../src/core';
import { AppPurchasesPort } from '../../src/adapters';
import {
  newDevice,
  artifactsFor,
  purchaseRequestFor,
  TEST_JOB_ID,
  TEST_REF,
  TEST_REF_2,
  TestHost,
  waitFor,
} from '../../src/testing';

const request = purchaseRequestFor(TEST_JOB_ID, TEST_REF);

async function backendHost(): Promise<TestHost> {
  const host = new TestHost();
  host.configure({ trustMode: TrustMode.backend });
  return host;
}

describe('backend trust mode (User Story 7)', () => {
  it('sends the receipt bound to the ref to the backend, returns only the outcome, and finishes after the unlock', async () => {
    const host = await backendHost();
    const page = host.page();
    await page.hello({ trustMode: TrustMode.backend });
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.purchaseRequest, request);
    const [call] = host.device.backend.calls;
    expect(call).toMatchObject({ jobId: TEST_JOB_ID, paymentRef: TEST_REF });
    expect(call?.price).toBeUndefined();
    expect(call && isReceiptBoundTo(call.receipt, TEST_REF)).toBe(true);
    const [result] = page.sender.ofType(HostToWeb.purchaseResult);
    expect(result?.payload).toEqual({ jobId: TEST_JOB_ID, paymentRef: TEST_REF, status: PurchaseStatus.succeeded });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.paid);
    expect(await host.fakeStore.unfinished()).toEqual([]);

    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'B',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.delivered);
  });

  it('reports a backend failure, keeps the purchase unfinished, and a retry resubmits without buying again', async () => {
    const host = await backendHost();
    host.device.backend.failWith = 'unlock call failed (502)';
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(page.sender.ofType(HostToWeb.purchaseResult)[0]?.payload).toEqual({
      jobId: TEST_JOB_ID,
      paymentRef: TEST_REF,
      status: PurchaseStatus.failed,
      reason: 'backend: unlock call failed (502)',
    });
    expect(await host.fakeStore.unfinished()).toHaveLength(1);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.lastError).toMatch(/502/);

    host.device.backend.failWith = null;
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF_2));
    expect(page.sender.ofType(HostToWeb.purchaseResult)[1]?.payload).toMatchObject({
      status: PurchaseStatus.succeeded,
      paymentRef: TEST_REF,
    });
    expect(host.device.backend.calls.map((c) => c.paymentRef)).toEqual([TEST_REF, TEST_REF]);
    expect(host.dialog.requests).toHaveLength(1);
    expect(host.device.backend.calls).toHaveLength(2);
    expect(await host.fakeStore.unfinished()).toEqual([]);
  });

  it('recovers an unfinished purchase at start-up by sending it to the backend, then resumes the job for files', async () => {
    let host = await backendHost();
    host.configure({ debug: { killAfterPayment: true } });
    await host.page().send(WebToHost.purchaseRequest, request);
    expect(host.device.backend.calls).toEqual([]);

    host = host.restart();
    const plan = await host.core.start();
    expect(plan.unlocked).toEqual([TEST_JOB_ID]);
    expect(plan.resume).toEqual([TEST_JOB_ID]);
    expect(host.device.backend.calls).toHaveLength(1);
    expect(await host.fakeStore.unfinished()).toEqual([]);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.paid);
  });

  it('keeps the purchase unfinished when the backend is down at start-up', async () => {
    let host = await backendHost();
    host.configure({ debug: { killAfterPayment: true } });
    await host.page().send(WebToHost.purchaseRequest, request);
    host.device.backend.failWith = 'offline';
    host = host.restart();
    const plan = await host.core.start();
    expect(plan.unlocked).toEqual([]);
    expect(plan.errors).toEqual([`${TEST_JOB_ID}: backend: offline`]);
    expect(plan.resume).toEqual([TEST_JOB_ID]);
    expect(await host.fakeStore.unfinished()).toHaveLength(1);
  });

  it('unlocks a pending purchase through the backend when it resolves', async () => {
    const host = await backendHost();
    await host.core.start();
    host.dialog.answer('pending');
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    await host.fakeStore.approvePending();
    await waitFor(async () => (await host.fakeStore.unfinished()).length === 0 && host.device.backend.calls.length > 0);
    await waitFor(() => page.sender.ofType(HostToWeb.purchaseResult).length === 2);
    const resolved = page.sender.ofType(HostToWeb.purchaseResult)[1];
    expect(resolved?.replyTo).toBeUndefined();
    expect(resolved?.payload).toEqual({ jobId: TEST_JOB_ID, paymentRef: TEST_REF, status: PurchaseStatus.succeeded });
  });
});

type Verify = NonNullable<Snap4IdConfig['onVerifyPurchase']>;

/** Backend trust set up the way an app does it: `onVerifyPurchase` on the config, no settings involved. */
function verifyHost(onVerify: Verify, timeouts: ConstructorParameters<typeof TestHost>[2] = {}) {
  const errors: ComponentError[] = [];
  const host = new TestHost(newDevice(), { trust: trustPortFrom(onVerify, (e) => errors.push(e)) }, timeouts);
  return { host, errors };
}

describe('backend trust from onVerifyPurchase', () => {
  it('is the trust setup when the callback is present, and calls it with the receipt and { jobId, paymentRef }', async () => {
    const calls: Parameters<Verify>[] = [];
    const { host } = verifyHost(async (...args) => void calls.push(args));
    expect(await host.core.purchaseService.trustMode()).toBe(TrustMode.backend);
    expect(await new TestHost().core.purchaseService.trustMode()).toBe(TrustMode.verifier);
    const page = host.page();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.purchaseRequest, request);
    expect(calls).toHaveLength(1);
    const [receipt, ctx] = calls[0] ?? [];
    expect(ctx).toEqual({ jobId: TEST_JOB_ID, paymentRef: TEST_REF });
    expect(receipt && isReceiptBoundTo(receipt, TEST_REF)).toBe(true);
    expect(page.sender.ofType(HostToWeb.purchaseResult)[0]?.payload).toEqual({
      jobId: TEST_JOB_ID,
      paymentRef: TEST_REF,
      status: PurchaseStatus.succeeded,
    });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.paid);
    expect(await host.fakeStore.unfinished()).toEqual([]);
  });

  it('forwards the store price to the callback and to the page', async () => {
    const price = { amount_minor: 499, currency: 'USD' };
    const calls: Parameters<Verify>[] = [];
    const errors: ComponentError[] = [];
    const app = {
      onPurchaseRequest: async (req: { storeBinding: { appAccountToken: string }; productId: string }) => ({
        status: 'succeeded' as const,
        transactionId: 'app-tx-1',
        price,
        receipt: {
          kind: 'fake' as const,
          testOnly: true as const,
          transactionId: 'app-tx-1',
          productId: req.productId,
          accountToken: req.storeBinding.appAccountToken,
          purchasedAt: '2026-11-13T10:00:00.000Z',
        },
      }),
      onConfirmPurchase: async () => undefined,
    };
    const host = new TestHost(newDevice(), {
      app: new AppPurchasesPort(app),
      trust: trustPortFrom(
        async (...args) => void calls.push(args),
        (e) => errors.push(e),
      ),
    });
    host.configure({ purchaseMode: PurchaseMode.app });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(calls[0]?.[1]).toEqual({ jobId: TEST_JOB_ID, paymentRef: TEST_REF, price });
    expect(page.sender.ofType(HostToWeb.purchaseResult)[0]?.payload).toEqual({
      jobId: TEST_JOB_ID,
      paymentRef: TEST_REF,
      status: PurchaseStatus.succeeded,
      price,
    });
  });

  it('a rejection is failed with its reason, the purchase stays unconfirmed, and onError hears it', async () => {
    const { host, errors } = verifyHost(async () => {
      throw new Error('partner backend said 502');
    });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(page.sender.ofType(HostToWeb.purchaseResult)[0]?.payload).toEqual({
      jobId: TEST_JOB_ID,
      paymentRef: TEST_REF,
      status: PurchaseStatus.failed,
      reason: 'backend: partner backend said 502',
    });
    expect(await host.fakeStore.unfinished()).toHaveLength(1);
    expect((await host.core.purchases.byRef(TEST_REF))?.confirmed).toBe(false);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).not.toBe(JobStatus.paid);
    expect(errors).toMatchObject([{ code: 'purchase_callback_failed', fatal: false, paymentRef: TEST_REF }]);
  });

  it('bounds the callback at 15 s: no answer is failed "backend: timeout" and the purchase stays unconfirmed', async () => {
    expect(BACKEND_TIMEOUT_MS).toBe(15_000);
    const { host } = verifyHost(() => new Promise<void>(() => undefined), { backendMs: 20 });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(page.sender.ofType(HostToWeb.purchaseResult)[0]?.payload).toMatchObject({
      status: PurchaseStatus.failed,
      reason: 'backend: timeout',
    });
    expect(await host.fakeStore.unfinished()).toHaveLength(1);
  });

  it('already_paid is a duplicate: reported to onError (not as a callback failure), then confirmed', async () => {
    const { host, errors } = verifyHost(async () => {
      throw new AlreadyPaidError('409 already_paid');
    });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(page.sender.ofType(HostToWeb.purchaseResult)[0]?.payload).toMatchObject({
      status: PurchaseStatus.failed,
      reason: 'backend: 409 already_paid',
    });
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
    expect(errors).toEqual([]);
    expect(await host.fakeStore.unfinished()).toHaveLength(0);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.lastError).toBeUndefined();
  });

  it('isAlreadyPaid: code already_paid (any error class), or the bare message already_paid', () => {
    expect(isAlreadyPaid(new AlreadyPaidError())).toBe(true);
    expect(isAlreadyPaid(Object.assign(new Error('x'), { code: 'already_paid' }))).toBe(true);
    expect(isAlreadyPaid(new Error('already_paid'))).toBe(true);
    expect(isAlreadyPaid(new Error('409 already_paid'))).toBe(false);
    expect(isAlreadyPaid('already_paid')).toBe(false);
    expect(isAlreadyPaid(null)).toBe(false);
  });
});
