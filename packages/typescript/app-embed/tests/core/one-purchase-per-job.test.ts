/**
 * One purchase per job: whatever ref the page sends, no second store purchase starts for a job
 * while one is in flight, `started` by a process that died, pending (< 24 h) or succeeded.
 */
import { describe, expect, it } from '@jest/globals';
import { HostToWeb, PurchaseStatus, WebToHost } from '@snap4id-sdk/embed-protocol';
import {
  PENDING_STALE_MS,
  PurchaseFailure,
  PurchasePortKind,
  PurchaseState,
  type PurchaseProvider,
  type PurchaseRecord,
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
  type TestPage,
} from '../../src/testing';

const first = purchaseRequestFor(TEST_JOB_ID, TEST_REF);
const second = purchaseRequestFor(TEST_JOB_ID, TEST_REF_2);

function results(page: TestPage) {
  return page.sender.ofType(HostToWeb.purchaseResult).map((m) => [m.payload.status, m.payload.paymentRef]);
}

/** A `started` record as a process killed during the store sheet leaves it. */
function startedRecord(createdAt: string, paymentRef = TEST_REF): PurchaseRecord {
  return {
    paymentRef,
    jobId: TEST_JOB_ID,
    port: PurchasePortKind.fake,
    productId: TEST_PRODUCT,
    state: PurchaseState.started,
    confirmed: false,
    createdAt,
  };
}

describe('a request while another is in flight', () => {
  it('answers busy with the new ref, and the store is asked once', async () => {
    const host = new TestHost();
    const release = host.dialog.hold();
    const page = host.page();
    const running = page.send(WebToHost.purchaseRequest, first);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await page.send(WebToHost.purchaseRequest, second);
    expect(results(page)).toEqual([[PurchaseStatus.busy, TEST_REF_2]]);
    release();
    await running;
    expect(results(page)[1]).toEqual([PurchaseStatus.succeeded, TEST_REF]);
    expect(host.dialog.requests).toHaveLength(1);
  });
});

describe('a pending purchase', () => {
  it('answers pending with the pending purchase’s own ref while younger than 24 h', async () => {
    const host = new TestHost();
    host.dialog.answer('pending');
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, first);
    host.device.clock.advance(PENDING_STALE_MS - 1);
    await page.send(WebToHost.purchaseRequest, second);
    expect(results(page)).toEqual([
      [PurchaseStatus.pending, TEST_REF],
      [PurchaseStatus.pending, TEST_REF],
    ]);
    expect(host.dialog.requests).toHaveLength(1);
  });

  it('is closed as failed at 24 h and a new purchase runs under the new ref', async () => {
    const host = new TestHost();
    host.dialog.answer('pending', 'succeed');
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, first);
    host.device.clock.advance(PENDING_STALE_MS);
    await page.send(WebToHost.purchaseRequest, second);
    expect(results(page)[1]).toEqual([PurchaseStatus.succeeded, TEST_REF_2]);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({
      state: PurchaseState.failed,
      reason: PurchaseFailure.pendingExpired,
    });
    expect(host.dialog.requests).toHaveLength(2);
  });
});

describe('a succeeded purchase', () => {
  it('unconfirmed: unlocked again, answered with its own ref and receipt', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, first);
    await page.send(WebToHost.purchaseRequest, second);
    const [a, b] = page.sender.ofType(HostToWeb.purchaseResult);
    expect(b?.payload).toMatchObject({ status: PurchaseStatus.succeeded, paymentRef: TEST_REF });
    expect(b?.payload.receipt).toEqual(a?.payload.receipt);
    expect(host.dialog.requests).toHaveLength(1);
  });

  it('confirmed (job delivered): still answered with its own ref, never charged again', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, first);
    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'O',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect((await host.core.purchases.byRef(TEST_REF))?.confirmed).toBe(true);
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF_3));
    expect(results(page)[1]).toEqual([PurchaseStatus.succeeded, TEST_REF]);
    expect(host.dialog.requests).toHaveLength(1);
  });
});

describe('a `started` record left by a process that died during the store sheet', () => {
  it('store charged it: adopted by its bound ref and answered succeeded under that ref, no new purchase', async () => {
    let host = new TestHost();
    host.configure({ debug: { killAfterPayment: true } });
    await host.page().send(WebToHost.purchaseRequest, first);
    const record = (await host.core.purchases.byRef(TEST_REF)) as PurchaseRecord;
    // As written before the store answered: no transaction id, no receipt.
    await host.core.purchases.put(startedRecord(record.createdAt));
    host = host.restart();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, second);
    expect(results(page)).toEqual([[PurchaseStatus.succeeded, TEST_REF]]);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({
      state: PurchaseState.succeeded,
      transactionId: record.transactionId,
      confirmed: false,
    });
    expect(host.dialog.requests).toHaveLength(0);
  });

  it('store has nothing for it: closed as interrupted and the new purchase runs', async () => {
    let host = new TestHost();
    await host.core.purchases.put(startedRecord(host.device.clock.now().toISOString()));
    host = host.restart();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, second);
    expect(results(page)).toEqual([[PurchaseStatus.succeeded, TEST_REF_2]]);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({
      state: PurchaseState.failed,
      reason: PurchaseFailure.interrupted,
    });
    expect(host.dialog.requests).toHaveLength(1);
  });

  it('its port cannot list purchases: busy while younger than 24 h, then closed and the new purchase runs', async () => {
    const unreachable: PurchaseProvider = {
      kind: PurchasePortKind.builtIn,
      purchase: async () => ({ outcome: 'cancelled' }),
      unfinished: async () => {
        throw new Error('store unreachable');
      },
      finish: async () => undefined,
      onPurchaseUpdated: () => () => undefined,
    };
    const host = new TestHost(undefined, { appStore: unreachable });
    await host.core.purchases.put({
      ...startedRecord(host.device.clock.now().toISOString()),
      port: PurchasePortKind.builtIn,
    });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, second);
    expect(results(page)).toEqual([[PurchaseStatus.busy, TEST_REF_2]]);
    expect((await host.core.purchases.byRef(TEST_REF))?.state).toBe(PurchaseState.started);

    host.device.clock.advance(PENDING_STALE_MS);
    await page.send(WebToHost.purchaseRequest, second);
    expect(results(page)[1]).toEqual([PurchaseStatus.succeeded, TEST_REF_2]);
    expect((await host.core.purchases.byRef(TEST_REF))?.state).toBe(PurchaseState.failed);
    expect(host.dialog.requests).toHaveLength(1);
  });
});

describe('the purchase lifecycle is explicit', () => {
  it('rejects a state change outside PURCHASE_TRANSITIONS and leaves the record as it was', async () => {
    const host = new TestHost();
    await host.page().send(WebToHost.purchaseRequest, first);
    await expect(host.core.purchases.transition(TEST_REF, PurchaseState.pending)).rejects.toThrow(
      /succeeded → pending is not allowed/,
    );
    expect((await host.core.purchases.byRef(TEST_REF))?.state).toBe(PurchaseState.succeeded);
  });
});
