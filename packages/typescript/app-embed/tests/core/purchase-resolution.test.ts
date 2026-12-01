import { describe, expect, it, jest } from '@jest/globals';
import { HostToWeb, PurchaseStatus, ReceiptKind, TrustMode, WebToHost } from '@snap4id-sdk/embed-protocol';
import {
  BackgroundSource,
  JobStatus,
  PENDING_STALE_MS,
  PurchaseFailure,
  PurchaseMode,
  PurchasePortKind,
  PurchaseState,
  type HostEvents,
  type PurchaseAttempt,
  type PurchaseProvider,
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
  TEST_REF_3,
  TestHost,
  waitFor,
} from '../../src/testing';

const request = purchaseRequestFor(TEST_JOB_ID, TEST_REF);
const retry = purchaseRequestFor(TEST_JOB_ID, TEST_REF_2);
const JWS = 'aaa.bbb.ccc';

function statuses(page: ReturnType<TestHost['page']>) {
  return page.sender.ofType(HostToWeb.purchaseResult).map((m) => m.payload.status);
}

/**
 * StoreKit "Ask to Buy" as the App Store adapter reports it: the purchase answers pending under a placeholder id
 * (`deferred-<token>`), and the approved transaction later arrives under a different, real id.
 */
class DeferringStore implements PurchaseProvider {
  readonly kind = PurchasePortKind.builtIn;
  readonly requests: PurchaseRequest[] = [];
  readonly finished: string[] = [];
  private readonly listeners = new Set<(purchase: UnfinishedPurchase) => void>();
  next: (request: PurchaseRequest) => PurchaseAttempt = (r) => ({
    outcome: 'pending',
    transactionId: `deferred-${r.storeBinding.appAccountToken}`,
  });

  async purchase(request: PurchaseRequest): Promise<PurchaseAttempt> {
    this.requests.push(request);
    return this.next(request);
  }
  async unfinished(): Promise<UnfinishedPurchase[]> {
    return [];
  }
  async finish(transactionId: string): Promise<void> {
    this.finished.push(transactionId);
  }
  onPurchaseUpdated(listener: (purchase: UnfinishedPurchase) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  approve(boundRef: string, transactionId = 'tx-real'): void {
    const purchase = {
      transactionId,
      productId: TEST_PRODUCT,
      boundRef,
      receipt: { kind: ReceiptKind.appStore, jws: JWS },
    };
    for (const listener of [...this.listeners]) listener(purchase);
  }
}

async function appStoreHost() {
  const store = new DeferringStore();
  const host = new TestHost(undefined, { appStore: store });
  host.configure({ purchaseMode: PurchaseMode.appStore });
  await host.core.start();
  return { host, store };
}

describe('a pending purchase approved under a different transaction id', () => {
  it('closes the pending record when the approved purchase is adopted, so later requests answer succeeded', async () => {
    const { host, store } = await appStoreHost();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(statuses(page)).toEqual([PurchaseStatus.pending]);
    const [pending] = await host.core.purchases.forJob(TEST_JOB_ID);
    expect(pending?.transactionId).toMatch(/^deferred-/);

    // The approved transaction carries the bound ref (StoreKit may upper-case it), not the placeholder id.
    store.approve(TEST_REF.toUpperCase());
    await waitFor(() => statuses(page).length === 2);
    expect(statuses(page)[1]).toBe(PurchaseStatus.succeeded);

    const records = await host.core.purchases.forJob(TEST_JOB_ID);
    expect(records.map((r) => [r.paymentRef, r.transactionId, r.state])).toEqual([
      [TEST_REF, 'tx-real', PurchaseState.succeeded],
    ]);
    expect((await host.core.purchases.openForJob(TEST_JOB_ID))?.transactionId).toBe('tx-real');

    await page.send(WebToHost.purchaseRequest, retry);
    expect(statuses(page)[2]).toBe(PurchaseStatus.succeeded);
    expect(page.sender.ofType(HostToWeb.purchaseResult)[2]?.payload.receipt).toEqual({ kind: 'app-store', jws: JWS });
    expect(store.requests).toHaveLength(1);
  });

  it('prefers a succeeded purchase over a pending one left from earlier data', async () => {
    const { host } = await appStoreHost();
    const base = { jobId: TEST_JOB_ID, port: PurchasePortKind.builtIn, productId: TEST_PRODUCT };
    const createdAt = '2026-11-13T09:00:00.000Z';
    await host.core.purchases.put({
      ...base,
      paymentRef: TEST_REF_3,
      transactionId: 'deferred-t',
      state: 'pending',
      confirmed: false,
      createdAt,
    });
    await host.core.purchases.put({
      ...base,
      paymentRef: TEST_REF_2,
      transactionId: 'tx-real',
      state: 'succeeded',
      receipt: { kind: ReceiptKind.appStore, jws: JWS },
      confirmed: false,
      createdAt,
    });
    expect((await host.core.purchases.openForJob(TEST_JOB_ID))?.transactionId).toBe('tx-real');
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(statuses(page)).toEqual([PurchaseStatus.succeeded]);
  });
});

describe('a pending purchase that is never approved (declined / expired Ask to Buy)', () => {
  it('keeps answering pending before PENDING_STALE_MS, then closes it and lets the user buy again', async () => {
    const host = new TestHost();
    host.dialog.answer('pending', 'succeed');
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    host.device.clock.advance(PENDING_STALE_MS - 1);
    await page.send(WebToHost.purchaseRequest, retry);
    expect(statuses(page)).toEqual([PurchaseStatus.pending, PurchaseStatus.pending]);
    expect(host.dialog.requests).toHaveLength(1);

    host.device.clock.advance(1);
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF_3));
    expect(statuses(page)[2]).toBe(PurchaseStatus.succeeded);
    expect(host.dialog.requests).toHaveLength(2);
    const outcomes = (await host.core.purchases.forJob(TEST_JOB_ID)).map((r) => [r.paymentRef, r.state, r.reason]);
    expect(outcomes).toEqual([
      [TEST_REF, PurchaseState.failed, PurchaseFailure.pendingExpired],
      [TEST_REF_3, PurchaseState.succeeded, undefined],
    ]);
  });
});

describe('a job already paid and finished is never charged again', () => {
  it('verifier mode: answers succeeded with the stored receipt and its ref, no new store purchase', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'P',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.delivered);
    expect(await host.core.openPurchaseCount()).toBe(0);

    await page.send(WebToHost.purchaseRequest, retry);
    const [first, second] = page.sender.ofType(HostToWeb.purchaseResult);
    expect(second?.payload).toMatchObject({ status: PurchaseStatus.succeeded, paymentRef: TEST_REF });
    expect(second?.payload.receipt).toEqual(first?.payload.receipt);
    expect(host.dialog.requests).toHaveLength(1);
    expect(await host.core.purchases.forJob(TEST_JOB_ID)).toHaveLength(1);
  });

  it('backend mode: answers succeeded through the (idempotent) backend unlock, no new store purchase', async () => {
    const host = new TestHost();
    host.configure({ trustMode: TrustMode.backend });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect((await host.core.purchases.forJob(TEST_JOB_ID))[0]?.confirmed).toBe(true);
    await page.send(WebToHost.purchaseRequest, request);
    expect(statuses(page)).toEqual([PurchaseStatus.succeeded, PurchaseStatus.succeeded]);
    expect(host.dialog.requests).toHaveLength(1);
  });
});

describe('a failure while resolving a purchase in the background', () => {
  it('emits backgroundError instead of an unhandled rejection', async () => {
    const { host, store } = await appStoreHost();
    jest.spyOn(host.core.purchaseService, 'onPurchaseUpdated').mockRejectedValue(new Error('disk full'));
    const errors: HostEvents['backgroundError'][] = [];
    host.core.events.on('backgroundError', (e) => errors.push(e));
    store.approve(TEST_REF_3, 'tx-9');
    await waitFor(() => errors.length === 1);
    expect(errors[0]).toEqual({
      source: BackgroundSource.purchaseUpdated,
      message: 'Resolving purchase tx-9 failed: disk full',
    });
  });
});
