/** App buys (User Story 3): the app's callbacks are the purchase port. */
import { describe, expect, it } from '@jest/globals';
import {
  HostToWeb,
  PurchaseStatus,
  ReceiptKind,
  WebToHost,
  type Money,
  type Receipt,
} from '@snap4id-sdk/embed-protocol';
import {
  PENDING_STALE_MS,
  PurchaseMode,
  PurchasePortKind,
  PurchaseState,
  type AppPurchaseAnswer,
  type AppPurchases,
  type ComponentError,
  type PurchaseRequestInput,
  type UnfinishedPurchase,
} from '../../src/core';
import { AppPurchasesPort } from '../../src/adapters';
import {
  artifactsFor,
  purchaseRequestFor,
  TEST_JOB_ID,
  TEST_PRODUCT,
  TEST_REF,
  TEST_REF_2,
  TestHost,
  waitFor,
  TEST_PLACE,
} from '../../src/testing';

const request = purchaseRequestFor(TEST_JOB_ID, TEST_REF);
const PRICE: Money = { amount_minor: 499, currency: 'USD' };

function receiptFor(transactionId: string, accountToken = TEST_REF): Receipt {
  return {
    kind: ReceiptKind.fake,
    testOnly: true,
    transactionId,
    productId: TEST_PRODUCT,
    accountToken,
    purchasedAt: '2026-11-13T10:00:00.000Z',
  };
}

/** The partner app's store code, scripted: what it answers, what it was asked, which purchases it still holds. */
class ScriptedApp implements AppPurchases {
  readonly requests: PurchaseRequestInput[] = [];
  readonly confirms: { receipt: Receipt; ctx: { jobId: string; paymentRef: string; transactionId: string } }[] = [];
  answers: (AppPurchaseAnswer | Error)[] = [];
  confirmFails: string | null = null;
  readonly held = new Map<string, UnfinishedPurchase>();
  private seq = 0;

  succeed(price?: Money): void {
    this.seq += 1;
    const transactionId = `app-tx-${this.seq}`;
    this.answers.push({
      status: 'succeeded',
      transactionId,
      receipt: receiptFor(transactionId),
      ...(price ? { price } : {}),
    });
  }

  async onPurchaseRequest(req: PurchaseRequestInput): Promise<AppPurchaseAnswer> {
    this.requests.push(req);
    const answer = this.answers.shift() ?? { status: 'failed' as const, reason: 'nothing scripted' };
    if (answer instanceof Error) throw answer;
    if (answer.status === 'succeeded') {
      this.held.set(answer.transactionId, {
        transactionId: answer.transactionId,
        productId: req.productId,
        boundRef: req.storeBinding.appAccountToken,
        receipt: answer.receipt,
        ...(answer.price ? { price: answer.price } : {}),
      });
    }
    return answer;
  }

  async onConfirmPurchase(receipt: Receipt, ctx: { jobId: string; paymentRef: string; transactionId: string }) {
    this.confirms.push({ receipt, ctx });
    if (this.confirmFails) throw new Error(this.confirmFails);
    this.held.delete(ctx.transactionId);
  }

  async getUnfinishedPurchases(): Promise<UnfinishedPurchase[]> {
    return [...this.held.values()];
  }
}

function appHost(app: ScriptedApp, device?: ConstructorParameters<typeof TestHost>[0]) {
  const errors: ComponentError[] = [];
  const port = new AppPurchasesPort(app, { onError: (e) => errors.push(e) });
  const host = new TestHost(device, { app: port });
  return { host, port, errors };
}

async function selectApp(host: TestHost): Promise<void> {
  host.configure({ purchaseMode: PurchaseMode.app });
}

const completed = { jobId: TEST_JOB_ID, orderCode: 'B', artifacts: artifactsFor(TEST_JOB_ID) };

describe('app buys: onPurchaseRequest', () => {
  it('passes { jobId, productId, paymentRef, storeBinding } and answers with the receipt and the store price', async () => {
    const app = new ScriptedApp();
    app.succeed(PRICE);
    const { host } = appHost(app);
    await selectApp(host);
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(app.requests).toEqual([request]);
    const [result] = page.sender.ofType(HostToWeb.purchaseResult);
    expect(result?.payload).toMatchObject({
      jobId: TEST_JOB_ID,
      paymentRef: TEST_REF,
      status: PurchaseStatus.succeeded,
      price: PRICE,
    });
    expect(result?.payload.receipt).toEqual(app.held.get('app-tx-1')?.receipt);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({
      port: PurchasePortKind.app,
      state: PurchaseState.succeeded,
      price: PRICE,
      confirmed: false,
    });
    expect(app.confirms).toEqual([]);
  });

  it.each([
    [{ status: 'cancelled' }, PurchaseStatus.cancelled, PurchaseState.cancelled],
    [{ status: 'failed', reason: 'card declined' }, PurchaseStatus.failed, PurchaseState.failed],
    [{ status: 'pending', transactionId: 'app-tx-p' }, PurchaseStatus.pending, PurchaseState.pending],
  ] as const)('maps %j to the result and record state', async (answer, status, state) => {
    const app = new ScriptedApp();
    app.answers.push(answer);
    const { host } = appHost(app);
    await selectApp(host);
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    const [result] = page.sender.ofType(HostToWeb.purchaseResult);
    expect(result?.payload.status).toBe(status);
    if (answer.status === 'failed') expect(result?.payload.reason).toBe('card declined');
    expect((await host.core.purchases.byRef(TEST_REF))?.state).toBe(state);
    expect(app.confirms).toEqual([]);
  });

  it('a throwing callback is a failed purchase and a purchase_callback_failed report', async () => {
    const app = new ScriptedApp();
    app.answers.push(new Error('store library crashed'));
    const { host, errors } = appHost(app);
    await selectApp(host);
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    expect(page.sender.ofType(HostToWeb.purchaseResult)[0]?.payload).toMatchObject({
      status: PurchaseStatus.failed,
      reason: 'store library crashed',
    });
    expect(errors).toEqual([
      {
        code: 'purchase_callback_failed',
        fatal: false,
        message: 'store library crashed',
        jobId: TEST_JOB_ID,
        paymentRef: TEST_REF,
      },
    ]);
    expect((await host.core.purchases.byRef(TEST_REF))?.state).toBe(PurchaseState.failed);
  });
});

describe('app buys: getPrice', () => {
  const app: AppPurchases = {
    onPurchaseRequest: async () => ({ status: 'cancelled' }),
    onConfirmPurchase: async () => undefined,
  };
  const PLN = { display_price: '19,99 zł', amount_minor: 1999, currency: 'PLN' };

  it('prices products through getPrice, leaving out those it has no price for', async () => {
    const asked: string[] = [];
    const port = new AppPurchasesPort({
      ...app,
      getPrice: async (id) => {
        asked.push(id);
        return id === TEST_PRODUCT ? PLN : null;
      },
    });
    expect(await port.products?.([TEST_PRODUCT, 'unknown'])).toEqual({ [TEST_PRODUCT]: PLN });
    expect(asked).toEqual([TEST_PRODUCT, 'unknown']);
  });

  it('without getPrice the port lists no prices (the page shows none)', () => {
    expect(new AppPurchasesPort(app).products).toBeUndefined();
  });

  it('answers the page’s price.result from getPrice for the device platform’s id', async () => {
    const host = new TestHost(undefined, {
      app: new AppPurchasesPort({ ...app, getPrice: async (id) => (id === 'ios.id' ? PLN : null) }),
    });
    host.configure({ purchaseMode: PurchaseMode.app });
    const page = host.page();
    await page.hello({ productIds: { ios: 'ios.id', android: 'android.id' } });
    expect(page.sender.ofType(HostToWeb.priceResult)[0]?.payload).toEqual({ products: { 'ios.id': PLN } });
  });
});

describe('app buys: onConfirmPurchase', () => {
  it('is called only after the job is unlocked, with the receipt and ids, and the record then reads confirmed', async () => {
    const app = new ScriptedApp();
    app.succeed();
    const { host } = appHost(app);
    await selectApp(host);
    const page = host.page();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.purchaseRequest, request);
    expect(app.confirms).toEqual([]);
    await page.send(WebToHost.jobCompleted, completed);
    expect(app.confirms).toHaveLength(1);
    expect(app.confirms[0]?.ctx).toEqual({ jobId: TEST_JOB_ID, paymentRef: TEST_REF, transactionId: 'app-tx-1' });
    expect(app.confirms[0]?.receipt).toEqual(receiptFor('app-tx-1'));
    expect((await host.core.purchases.byRef(TEST_REF))?.confirmed).toBe(true);
  });

  it('is called again after a kill until it resolves', async () => {
    const app = new ScriptedApp();
    app.succeed();
    app.confirmFails = 'app storage offline';
    let { host } = appHost(app);
    await selectApp(host);
    const page = host.page();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.jobCompleted, completed);
    expect(app.confirms).toHaveLength(1);
    expect((await host.core.purchases.byRef(TEST_REF))?.confirmed).toBe(false);

    // Killed: a new process starts while the callback still fails, then once it works.
    const device = host.device;
    host.core.stop();
    ({ host } = appHost(app, device));
    await host.core.start();
    expect(app.confirms).toHaveLength(2);
    expect((await host.core.purchases.byRef(TEST_REF))?.confirmed).toBe(false);

    app.confirmFails = null;
    host.core.stop();
    ({ host } = appHost(app, device));
    await host.core.start();
    expect(app.confirms).toHaveLength(3);
    expect((await host.core.purchases.byRef(TEST_REF))?.confirmed).toBe(true);
    expect(app.held.size).toBe(0);

    host.core.stop();
    ({ host } = appHost(app, device));
    await host.core.start();
    expect(app.confirms).toHaveLength(3);
  });

  it('a duplicate_purchase is confirmed (consumed) through the app and reported to onError', async () => {
    const app = new ScriptedApp();
    app.succeed();
    const { host } = appHost(app);
    await selectApp(host);
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.error, { code: 'duplicate_purchase', fatal: false, paymentRef: TEST_REF });
    expect(app.confirms).toHaveLength(1);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({ duplicate: true, confirmed: true });
    expect(host.errors).toMatchObject([{ code: 'duplicate_purchase', paymentRef: TEST_REF, jobId: TEST_JOB_ID }]);
  });
});

describe('app buys: recovery and later results', () => {
  it('recovery lists the app’s unfinished purchases (getUnfinishedPurchases) and resumes the job', async () => {
    const app = new ScriptedApp();
    app.succeed();
    let { host } = appHost(app);
    await selectApp(host);
    host.configure({ debug: { killAfterPayment: true } });
    await host.page().send(WebToHost.purchaseRequest, request);

    ({ host } = appHost(app, host.device));
    const plan = await host.core.start();
    expect(plan.resume).toEqual([TEST_JOB_ID]);
    expect(plan.orphans).toEqual([]);
    expect(app.confirms).toEqual([]);
  });

  it('adopts the app’s purchase for a started record whose process died during the store sheet', async () => {
    const app = new ScriptedApp();
    const { host } = appHost(app);
    await selectApp(host);
    await host.core.jobs.ensure(TEST_JOB_ID, TEST_PLACE);
    await host.core.purchases.put({
      paymentRef: TEST_REF,
      jobId: TEST_JOB_ID,
      port: PurchasePortKind.app,
      productId: TEST_PRODUCT,
      state: PurchaseState.started,
      confirmed: false,
      createdAt: host.device.clock.now().toISOString(),
    });
    app.held.set('app-tx-9', {
      transactionId: 'app-tx-9',
      productId: TEST_PRODUCT,
      boundRef: TEST_REF,
      receipt: receiptFor('app-tx-9'),
    });
    const plan = await host.core.start();
    expect(plan.resume).toEqual([TEST_JOB_ID]);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({
      state: PurchaseState.succeeded,
      transactionId: 'app-tx-9',
    });
  });

  it('lists the app’s pending purchases only when it gives getPendingPurchases; a dead attempt pending there stays pending', async () => {
    expect(new AppPurchasesPort(new ScriptedApp()).pendingPurchases).toBeUndefined();
    const app = new ScriptedApp();
    const pending = { transactionId: 'app-tx-p', productId: TEST_PRODUCT, boundRef: TEST_REF };
    const withPending = Object.assign(app, { getPendingPurchases: async () => [pending] });
    const { host, port } = appHost(withPending);
    expect(await port.pendingPurchases?.()).toEqual([pending]);
    await selectApp(host);
    await host.core.jobs.ensure(TEST_JOB_ID, TEST_PLACE);
    await host.core.purchases.put({
      paymentRef: TEST_REF,
      jobId: TEST_JOB_ID,
      port: PurchasePortKind.app,
      productId: TEST_PRODUCT,
      state: PurchaseState.started,
      confirmed: false,
      createdAt: host.device.clock.now().toISOString(),
    });
    await host.core.start();
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({
      state: PurchaseState.pending,
      transactionId: 'app-tx-p',
    });
  });

  it('without getPendingPurchases, a dead attempt is kept pending until the 24 h bound, then closed', async () => {
    const app = new ScriptedApp();
    const { host } = appHost(app);
    await selectApp(host);
    await host.core.jobs.ensure(TEST_JOB_ID, TEST_PLACE);
    const started = {
      paymentRef: TEST_REF,
      jobId: TEST_JOB_ID,
      port: PurchasePortKind.app,
      productId: TEST_PRODUCT,
      state: PurchaseState.started,
      confirmed: false,
      createdAt: host.device.clock.now().toISOString(),
    };
    await host.core.purchases.put(started);
    await host.core.start();
    expect((await host.core.purchases.byRef(TEST_REF))?.state).toBe(PurchaseState.pending);
    // A record from a dead process older than the bound is closed as interrupted.
    await host.core.purchases.put({ ...started, paymentRef: TEST_REF_2 });
    host.device.clock.advance(PENDING_STALE_MS + 1);
    await host.core.recover();
    expect((await host.core.purchases.byRef(TEST_REF_2))?.state).toBe(PurchaseState.failed);
  });

  it('client.purchaseUpdated turns an approved pending purchase into an unsolicited result for the open page', async () => {
    const app = new ScriptedApp();
    app.answers.push({ status: 'pending', transactionId: 'app-tx-p' });
    const { host } = appHost(app);
    await selectApp(host);
    await host.core.start();
    const page = host.page();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.purchaseRequest, request);
    expect(page.sender.ofType(HostToWeb.purchaseResult)[0]?.payload.status).toBe(PurchaseStatus.pending);

    host.core.purchaseUpdated({
      transactionId: 'app-tx-p',
      productId: TEST_PRODUCT,
      boundRef: TEST_REF,
      receipt: receiptFor('app-tx-p'),
      price: PRICE,
    });
    await waitFor(() => page.sender.ofType(HostToWeb.purchaseResult).length === 2);
    const resolved = page.sender.ofType(HostToWeb.purchaseResult)[1];
    expect(resolved?.replyTo).toBeUndefined();
    expect(resolved?.payload).toMatchObject({ paymentRef: TEST_REF, status: PurchaseStatus.succeeded, price: PRICE });
  });

  it('purchaseUpdated without app-buys purchases is a configuration error', async () => {
    const host = new TestHost();
    expect(() =>
      host.core.purchaseUpdated({ transactionId: 't', productId: 'p', boundRef: '', receipt: receiptFor('t') }),
    ).toThrow(/app-buys/);
  });
});
