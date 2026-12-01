/**
 * Component buys (built-in store port), write-ahead record, binding check, result mapping with the
 * store price, confirmation only on unlock evidence.
 */
import { describe, expect, it } from '@jest/globals';
import {
  createWebToHost,
  ErrorCode,
  HostToWeb,
  PurchaseStatus,
  ReceiptKind,
  storeBindingFor,
  WebToHost,
  type Money,
  type Receipt,
} from '@snap4id-sdk/embed-protocol';
import {
  JobStatus,
  PurchaseFailure,
  PurchaseMode,
  PurchasePortKind,
  PurchaseState,
  type PurchaseAttempt,
  type PurchaseProvider,
  type PurchaseRecord,
  type PurchaseRequest,
  type UnfinishedPurchase,
} from '../../src/core';
import {
  artifactsFor,
  purchaseRequestFor,
  TEST_JOB_ID,
  TEST_PRODUCT,
  TEST_REF,
  TEST_REF_2,
  TestHost,
  TEST_PLACE,
} from '../../src/testing';

const RECEIPT: Receipt = { kind: ReceiptKind.appStore, jws: 'aGVhZA.cGF5bG9hZA.c2ln' };
const PRICE: Money = { amount_minor: 1299, currency: 'PLN' };
const request = purchaseRequestFor(TEST_JOB_ID, TEST_REF);
const completion = { jobId: TEST_JOB_ID, orderCode: 'ORD001', artifacts: artifactsFor(TEST_JOB_ID) };

/** A built-in store whose answer is scripted; it records what the core had stored when it was asked. */
class ScriptedStore implements PurchaseProvider {
  readonly kind = PurchasePortKind.builtIn;
  readonly requests: PurchaseRequest[] = [];
  /** The record of the attempt as stored when `purchase` was called (write-ahead check). */
  readonly storedAtCall: (PurchaseRecord | undefined)[] = [];
  readonly finishes: string[] = [];
  finishFails = false;
  answer: PurchaseAttempt | Error = { outcome: 'succeeded', transactionId: 'tx-1', receipt: RECEIPT, price: PRICE };
  host?: TestHost;

  async purchase(req: PurchaseRequest): Promise<PurchaseAttempt> {
    this.requests.push(req);
    this.storedAtCall.push(await this.host?.core.purchases.byRef(req.paymentRef));
    if (this.answer instanceof Error) throw this.answer;
    return this.answer;
  }
  async unfinished(): Promise<UnfinishedPurchase[]> {
    return [];
  }
  async finish(transactionId: string): Promise<void> {
    if (this.finishFails) throw new Error('store unavailable');
    this.finishes.push(transactionId);
  }
  onPurchaseUpdated(): () => void {
    return () => undefined;
  }
}

async function builtIn(answer?: ScriptedStore['answer']) {
  const store = new ScriptedStore();
  if (answer) store.answer = answer;
  const host = new TestHost(undefined, { appStore: store }, {}, { onCompleted: () => undefined });
  store.host = host;
  host.configure({ purchaseMode: PurchaseMode.appStore });
  const page = host.page();
  return { store, host, page };
}

const results = (page: ReturnType<TestHost['page']>) => page.sender.ofType(HostToWeb.purchaseResult);

describe('write-ahead record', () => {
  it('stores the attempt as started before the store is asked', async () => {
    const { store, page } = await builtIn();
    await page.send(WebToHost.purchaseRequest, request);
    expect(store.storedAtCall).toEqual([
      {
        paymentRef: TEST_REF,
        jobId: TEST_JOB_ID,
        port: PurchasePortKind.builtIn,
        productId: TEST_PRODUCT,
        state: PurchaseState.started,
        confirmed: false,
        createdAt: expect.any(String),
      },
    ]);
  });

  it('closes the record as failed with the reason when the store throws', async () => {
    const { host, page } = await builtIn(new Error('store crashed'));
    await page.send(WebToHost.purchaseRequest, request);
    expect(results(page)[0]?.payload).toEqual({
      jobId: TEST_JOB_ID,
      paymentRef: TEST_REF,
      status: PurchaseStatus.failed,
      reason: 'store crashed',
    });
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({
      state: PurchaseState.failed,
      reason: 'store crashed',
    });
    expect(await host.core.openPurchaseCount()).toBe(0);
  });
});

describe('results', () => {
  it('answers the request succeeded with the receipt and the store price (verifier)', async () => {
    const { host, page } = await builtIn();
    const id = await page.send(WebToHost.purchaseRequest, request);
    const [result] = results(page);
    expect(result?.replyTo).toBe(id);
    expect(result?.payload).toEqual({
      jobId: TEST_JOB_ID,
      paymentRef: TEST_REF,
      status: PurchaseStatus.succeeded,
      receipt: RECEIPT,
      price: PRICE,
    });
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({
      state: PurchaseState.succeeded,
      transactionId: 'tx-1',
      receipt: RECEIPT,
      price: PRICE,
      confirmed: false,
    });
  });

  it.each([
    [{ outcome: 'cancelled' } as const, PurchaseStatus.cancelled, PurchaseState.cancelled, {}],
    [
      { outcome: 'failed', reason: 'card declined' } as const,
      PurchaseStatus.failed,
      PurchaseState.failed,
      { reason: 'card declined' },
    ],
    [{ outcome: 'pending', transactionId: 'deferred-1' } as const, PurchaseStatus.pending, PurchaseState.pending, {}],
  ])('maps %o to %s and records it', async (answer, status, state, extra) => {
    const { host, page } = await builtIn(answer);
    await page.send(WebToHost.purchaseRequest, request);
    expect(results(page)[0]?.payload).toEqual({ jobId: TEST_JOB_ID, paymentRef: TEST_REF, status, ...extra });
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({ state, confirmed: false, ...extra });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.inProgress);
  });
});

describe('binding', () => {
  it('fails with binding_mismatch when the store binding is not the one of the payment ref; nothing is bought', async () => {
    const { store, host } = await builtIn();
    const { result } = await host.core.purchaseService.request(
      { ...request, storeBinding: storeBindingFor(TEST_REF_2) },
      TEST_PLACE,
    );
    expect(result).toEqual({
      jobId: TEST_JOB_ID,
      paymentRef: TEST_REF,
      status: PurchaseStatus.failed,
      reason: PurchaseFailure.bindingMismatch,
    });
    expect(store.requests).toEqual([]);
    expect(await host.core.purchases.list()).toEqual([]);
  });

  it('also checks the Play binding', async () => {
    const { store, host } = await builtIn();
    const storeBinding = { ...storeBindingFor(TEST_REF), obfuscatedProfileId: TEST_REF_2 };
    const { result } = await host.core.purchaseService.request({ ...request, storeBinding }, TEST_PLACE);
    expect(result?.reason).toBe(PurchaseFailure.bindingMismatch);
    expect(store.requests).toEqual([]);
  });

  it('never reaches the store from the bridge either: the protocol rejects the message as invalid', async () => {
    const { store, page } = await builtIn();
    const valid = createWebToHost(WebToHost.purchaseRequest, request);
    await page.sendRaw(
      JSON.stringify({ ...valid, payload: { ...request, storeBinding: storeBindingFor(TEST_REF_2) } }),
    );
    expect(store.requests).toEqual([]);
    expect(results(page)).toEqual([]);
    expect(page.sender.ofType(HostToWeb.error)[0]?.payload).toMatchObject({ code: ErrorCode.invalid_message });
  });

  it('buys with the binding the page sent', async () => {
    const { store, page } = await builtIn();
    await page.send(WebToHost.purchaseRequest, request);
    expect(store.requests).toEqual([
      { jobId: TEST_JOB_ID, productId: TEST_PRODUCT, paymentRef: TEST_REF, storeBinding: storeBindingFor(TEST_REF) },
    ]);
  });
});

describe('confirmation only after the unlock', () => {
  it('does not confirm on the result; confirms once on job.completed and stores confirmed after finish', async () => {
    const { store, host, page } = await builtIn();
    await page.send(WebToHost.purchaseRequest, request);
    expect(store.finishes).toEqual([]);
    expect((await host.core.purchases.byRef(TEST_REF))?.confirmed).toBe(false);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.inProgress);

    await page.send(WebToHost.jobCompleted, completion);
    expect(store.finishes).toEqual(['tx-1']);
    expect((await host.core.purchases.byRef(TEST_REF))?.confirmed).toBe(true);

    await page.send(WebToHost.jobCompleted, completion);
    expect(store.finishes).toEqual(['tx-1']);
  });

  it('keeps the purchase unconfirmed when finish fails, and confirms it on the next completion', async () => {
    const { store, host, page } = await builtIn();
    await page.send(WebToHost.purchaseRequest, request);
    store.finishFails = true;
    await page.send(WebToHost.jobCompleted, completion);
    expect((await host.core.purchases.byRef(TEST_REF))?.confirmed).toBe(false);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.lastError).toMatch(/store unavailable/);

    store.finishFails = false;
    await page.send(WebToHost.jobCompleted, completion);
    expect(store.finishes).toEqual(['tx-1']);
    expect((await host.core.purchases.byRef(TEST_REF))?.confirmed).toBe(true);
  });

  it('never confirms a cancelled, failed or pending attempt', async () => {
    const { store, page } = await builtIn({ outcome: 'pending', transactionId: 'deferred-1' });
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.jobCompleted, completion);
    expect(store.finishes).toEqual([]);
  });
});
