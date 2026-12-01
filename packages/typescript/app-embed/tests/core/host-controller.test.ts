import { describe, expect, it } from '@jest/globals';
import {
  createWebToHost,
  HostToWeb,
  isReceiptBoundTo,
  PROTOCOL_VERSION,
  PurchaseStatus,
  TrustMode,
  WebToHost,
} from '@snap4id-sdk/embed-protocol';
import {
  CloseReason,
  HostIssueCode,
  JobStatus,
  LogNote,
  PurchaseMode,
  PurchasePortKind,
  type PurchaseProvider,
  type SessionError,
  type SessionEvents,
} from '../../src/core';
import {
  artifactsFor,
  purchaseRequestFor,
  TEST_JOB_ID,
  TEST_PRODUCT,
  TEST_REF,
  TestHost,
  TEST_PLACE,
  FAKE_PRICE,
} from '../../src/testing';

const paymentRef = TEST_REF;

describe('hello', () => {
  it('answers with protocol version, platform test for the fake store, app version, capabilities and done screen', async () => {
    const host = new TestHost();
    host.configure({ doneScreen: 'photo' });
    const page = host.page();
    const id = await page.hello({ trustMode: TrustMode.verifier });
    const [reply] = page.sender.ofType(HostToWeb.hello);
    expect(reply?.replyTo).toBe(id);
    // Consent not set by the tester ⇒ none sent (the page keeps statistics off); no products in the hello (prices come in price.result).
    expect(reply?.payload).toEqual({
      protocolVersion: PROTOCOL_VERSION,
      platform: 'test',
      appVersion: '0.1.0-test',
      capabilities: { save: true, share: true },
      doneScreen: 'photo',
    });
  });

  it('sends the device platform and no products in the hello with a real store', async () => {
    const appStore = priced(async () => ({ [TEST_PRODUCT]: PLN }));
    const host = new TestHost(undefined, { appStore });
    host.configure({ purchaseMode: PurchaseMode.appStore });
    const page = host.page();
    await page.hello({ trustMode: TrustMode.verifier, productIds: { ios: TEST_PRODUCT } });
    const hello = page.sender.ofType(HostToWeb.hello)[0]?.payload;
    expect(hello).toMatchObject({ platform: 'ios' });
    expect(hello).not.toHaveProperty('products');
  });
});

/** A built-in store whose `products(ids)` is `products`. */
function priced(products: PurchaseProvider['products']): PurchaseProvider {
  return {
    kind: PurchasePortKind.builtIn,
    purchase: async () => ({ outcome: 'cancelled' }),
    unfinished: async () => [],
    finish: async () => undefined,
    onPurchaseUpdated: () => () => undefined,
    ...(products ? { products } : {}),
  };
}

const PLN = { display_price: '12,99 zł', amount_minor: 1299, currency: 'PLN' };

describe('price.result (the page names the product, the host prices it)', () => {
  async function priceFor(provider: PurchaseProvider, productIds?: { ios?: string; android?: string }) {
    const host = new TestHost(undefined, { appStore: provider });
    host.configure({ purchaseMode: PurchaseMode.appStore });
    const page = host.page();
    const id = await page.hello({ trustMode: TrustMode.verifier, ...(productIds ? { productIds } : {}) });
    return { host, page, id, results: page.sender.ofType(HostToWeb.priceResult) };
  }

  it('answers after the hello with the store price of the id for its store, replying to the page hello', async () => {
    const asked: (readonly string[])[] = [];
    const store = priced(async (ids) => {
      asked.push(ids);
      return { [TEST_PRODUCT]: PLN };
    });
    const { page, id, results, host } = await priceFor(store, { ios: TEST_PRODUCT, android: 'android.only' });
    expect(asked).toEqual([[TEST_PRODUCT]]);
    expect(results).toHaveLength(1);
    expect(results[0]?.replyTo).toBe(id);
    expect(results[0]?.payload).toEqual({ products: { [TEST_PRODUCT]: PLN } });
    const types = page.sender.sent.map((m) => m.type);
    expect(types.indexOf(HostToWeb.hello)).toBeLessThan(types.indexOf(HostToWeb.priceResult));
    expect(host.errors).toEqual([]);
  });

  it('does not hold the hello for the store lookup', async () => {
    let release: () => void = () => undefined;
    const store = priced(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ [TEST_PRODUCT]: PLN });
        }),
    );
    const host = new TestHost(undefined, { appStore: store });
    host.configure({ purchaseMode: PurchaseMode.appStore });
    const page = host.page();
    const pending = page.hello({ productIds: { ios: TEST_PRODUCT } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(page.sender.ofType(HostToWeb.hello)).toHaveLength(1);
    expect(page.sender.ofType(HostToWeb.priceResult)).toHaveLength(0);
    release();
    await pending;
    expect(page.sender.ofType(HostToWeb.priceResult)[0]?.payload.products).toEqual({ [TEST_PRODUCT]: PLN });
  });

  it('no product named for its store: empty result and a non-fatal price_unavailable naming the platform', async () => {
    const { results, host } = await priceFor(
      priced(async () => ({ x: PLN })),
      { android: 'android.only' },
    );
    expect(results[0]?.payload).toEqual({ products: {} });
    expect(host.errors).toEqual([
      { code: 'price_unavailable', fatal: false, message: 'the page named no product for ios' },
    ]);
  });

  it('a product the store does not know, or a failing store: empty result, price_unavailable naming the id', async () => {
    const unknown = await priceFor(
      priced(async () => ({})),
      { ios: TEST_PRODUCT },
    );
    expect(unknown.results[0]?.payload).toEqual({ products: {} });
    expect(unknown.host.errors).toEqual([
      { code: 'price_unavailable', fatal: false, message: `no store price for ${TEST_PRODUCT} (ios)` },
    ]);
    const failing = await priceFor(
      priced(async () => {
        throw new Error('store offline');
      }),
      { ios: TEST_PRODUCT },
    );
    expect(failing.results[0]?.payload).toEqual({ products: {} });
    expect(failing.host.errors[0]).toMatchObject({ code: 'price_unavailable', fatal: false });
    expect(failing.host.errors[0]?.message).toContain(TEST_PRODUCT);
    expect(failing.host.errors[0]?.message).toContain('store offline');
  });

  it('a store without prices answers empty; a malformed store price is not sent', async () => {
    const none = await priceFor(priced(undefined), { ios: TEST_PRODUCT });
    expect(none.results[0]?.payload).toEqual({ products: {} });
    const bad = await priceFor(
      priced(async () => ({ [TEST_PRODUCT]: { display_price: '', amount_minor: 1, currency: 'PLN' } })),
      { ios: TEST_PRODUCT },
    );
    expect(bad.results[0]?.payload).toEqual({ products: {} });
    expect(bad.host.errors[0]?.code).toBe('price_unavailable');
  });

  it('a page that names no product (embed config unavailable) gets no price.result', async () => {
    const { results, host } = await priceFor(priced(async () => ({ [TEST_PRODUCT]: PLN })));
    expect(results).toEqual([]);
    expect(host.errors).toEqual([]);
  });

  it('the fake store prices the device platform’s id (hello.platform test)', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.hello({ productIds: { ios: TEST_PRODUCT } });
    expect(page.sender.ofType(HostToWeb.hello)[0]?.payload.platform).toBe('test');
    expect(page.sender.ofType(HostToWeb.priceResult)[0]?.payload.products).toEqual({ [TEST_PRODUCT]: FAKE_PRICE });
  });
});

describe('hello (consent)', () => {
  it('sends only the consent fields the tester set', async () => {
    const host = new TestHost();
    host.configure({ consent: { statistics: true } });
    const page = host.page();
    await page.hello();
    expect(page.sender.ofType(HostToWeb.hello)[0]?.payload.consent).toEqual({ statistics: true });
  });

  it('sends consent.changed when consent toggles change, and only then', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.hello();
    host.configure({ doneScreen: 'none' });
    host.configure({ consent: { statistics: true } });
    host.configure({ consent: { statistics: true } });
    host.configure({ consent: { statistics: false } });
    const changes = page.sender.ofType(HostToWeb.consentChanged);
    expect(changes.map((m) => m.payload.consent)).toEqual([{ statistics: true }, { statistics: false }]);
  });
});

describe('trust mode from the page', () => {
  it('is a fatal host error when the page’s trust mode differs from the host setup; no hello reply is sent', async () => {
    const host = new TestHost();
    const page = host.page();
    const errors: SessionError[] = [];
    const closes: SessionEvents['close'][] = [];
    page.session.events.on('error', (e) => errors.push(e));
    page.session.events.on('close', (c) => closes.push(c));
    await page.hello({ trustMode: TrustMode.backend, jobId: TEST_JOB_ID });
    expect(errors).toEqual([
      {
        code: HostIssueCode.trustModeMismatch,
        fatal: true,
        message: 'page trust mode backend, host set up for verifier',
      },
    ]);
    expect(closes).toEqual([{ reason: CloseReason.fatal }]);
    expect(page.sender.sent).toEqual([]);
    expect(await host.core.jobs.list()).toEqual([]);
  });

  it('answers a matching trust mode, and a hello without one (embed config unavailable) as usual', async () => {
    const host = new TestHost();
    host.configure({ trustMode: TrustMode.backend });
    const matching = host.page();
    await matching.hello({ trustMode: TrustMode.backend });
    expect(matching.sender.ofType(HostToWeb.hello)).toHaveLength(1);
    const unavailable = host.page();
    const closes: unknown[] = [];
    unavailable.session.events.on('close', (c) => closes.push(c));
    await unavailable.hello();
    expect(unavailable.sender.ofType(HostToWeb.hello)).toHaveLength(1);
    await unavailable.send(WebToHost.error, { code: 'embed_unavailable', fatal: true });
    expect(closes).toEqual([{ reason: CloseReason.fatal }]);
  });

  it('answers an incompatible protocol major with a fatal unsupported_protocol error and closes', async () => {
    const host = new TestHost();
    const page = host.page();
    const closes: unknown[] = [];
    page.session.events.on('close', (c) => closes.push(c));
    const id = await page.send(WebToHost.hello, { protocolVersion: '2.0', page: { partnerId: 'test-verifier' } });
    const [error] = page.sender.ofType(HostToWeb.error);
    expect(error?.replyTo).toBe(id);
    expect(error?.payload).toMatchObject({ code: 'unsupported_protocol', fatal: true });
    expect(page.sender.ofType(HostToWeb.hello)).toEqual([]);
    expect(closes).toEqual([{ reason: CloseReason.fatal }]);
  });
});

describe('origin filter', () => {
  it('ignores messages from another origin and logs them as rejected', async () => {
    const host = new TestHost();
    const page = host.page('https://evil.example');
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.hello();
    expect(await host.core.jobs.list()).toEqual([]);
    expect(page.sender.sent).toEqual([]);
    const log = await host.core.bridgeLog.entries();
    expect(log.map((e) => [e.type, e.ok, e.note])).toEqual([
      [WebToHost.jobCreated, false, LogNote.rejectedOrigin],
      [WebToHost.hello, false, LogNote.rejectedOrigin],
    ]);
  });

  it('compares origins case-insensitively and ignores path and query', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.sendRaw(
      JSON.stringify(createWebToHost(WebToHost.jobCreated, { jobId: TEST_JOB_ID })),
      'HTTP://127.0.0.1:8090/embed/test-verifier/job/x?auto=1',
    );
    expect(await host.core.jobs.get(TEST_JOB_ID)).toBeDefined();
  });
});

describe('validation', () => {
  it('answers an invalid request that expects a reply with an error, and logs it', async () => {
    const host = new TestHost();
    const page = host.page();
    const raw = JSON.stringify({
      v: 1,
      id: 'req-1',
      type: WebToHost.purchaseRequest,
      payload: { ...purchaseRequestFor(TEST_JOB_ID, paymentRef), jobId: 'not-a-job' },
    });
    await page.sendRaw(raw);
    const [error] = page.sender.ofType(HostToWeb.error);
    expect(error?.replyTo).toBe('req-1');
    expect(error?.payload).toMatchObject({ code: 'invalid_message', fatal: false });
    const [entry] = await host.core.bridgeLog.entries();
    expect(entry).toMatchObject({ direction: 'in', ok: false, type: WebToHost.purchaseRequest });
    expect(entry?.note).toMatch(/^invalid: /);
    expect(host.dialog.requests).toEqual([]);
  });

  it('answers an unsupported protocol version on hello with an error', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.sendRaw(JSON.stringify({ v: 2, id: 'h', type: WebToHost.hello, payload: {} }));
    expect(page.sender.ofType(HostToWeb.error)[0]?.replyTo).toBe('h');
  });

  it('logs garbage and unknown types without replying or crashing', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.sendRaw('{not json');
    await page.sendRaw(JSON.stringify({ v: 1, id: 'x', type: 'analytics.milestone', payload: {} }));
    expect(page.sender.sent).toEqual([]);
    const log = await host.core.bridgeLog.entries();
    expect(log.map((e) => [e.type, e.ok])).toEqual([
      ['?', false],
      ['analytics.milestone', false],
    ]);
  });
});

describe('bridge log', () => {
  it('records every message in both directions, numbered in order', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.hello();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    const log = await host.core.bridgeLog.entries();
    expect(log.map((e) => [e.seq, e.direction, e.type])).toEqual([
      [1, 'in', WebToHost.hello],
      [2, 'out', HostToWeb.hello],
      [3, 'in', WebToHost.jobCreated],
    ]);
  });

  it('keeps the last 500 entries', async () => {
    const host = new TestHost();
    const page = host.page();
    for (let i = 0; i < 260; i++) {
      await page.hello();
    }
    const log = await host.core.bridgeLog.entries();
    expect(log).toHaveLength(500);
    expect(log[0]?.seq).toBe(21);
    expect(log[499]?.seq).toBe(520);
  });
});

describe('happy path with a fake purchase (User Story 1)', () => {
  it('records the job before payment, binds the purchase, returns the receipt and saves every file', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.hello({ trustMode: TrustMode.verifier });
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    expect(await host.core.jobs.list()).toMatchObject([
      { jobId: TEST_JOB_ID, status: JobStatus.inProgress, ...TEST_PLACE },
    ]);

    const requestId = await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, paymentRef));
    expect(host.dialog.requests).toMatchObject([
      { jobId: TEST_JOB_ID, productId: TEST_PRODUCT, paymentRef, storeBinding: { appAccountToken: paymentRef } },
    ]);
    const [result] = page.sender.ofType(HostToWeb.purchaseResult);
    expect(result?.replyTo).toBe(requestId);
    expect(result?.payload).toMatchObject({ jobId: TEST_JOB_ID, paymentRef, status: PurchaseStatus.succeeded });
    expect(result?.payload).not.toHaveProperty('trust');
    const receipt = result?.payload.receipt;
    expect(receipt && isReceiptBoundTo(receipt, paymentRef)).toBe(true);

    // Not finished before Snap4ID confirms the unlock.
    expect(await host.fakeStore.unfinished()).toHaveLength(1);

    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'ABC123',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    const job = await host.core.jobs.get(TEST_JOB_ID);
    expect(job).toMatchObject({ status: JobStatus.delivered, orderCode: 'ABC123' });
    // The harness opts into the download helper, as the test host does.
    expect((await host.core.downloads.forJob(TEST_JOB_ID)).map((f) => f.code)).toEqual([
      'photo',
      'photo-sheet',
      'photo-sheet-pdf',
    ]);
    expect(host.device.files.filesOf(TEST_JOB_ID)).toHaveLength(3);
    expect(await host.fakeStore.unfinished()).toEqual([]);
    expect((await host.core.purchases.list())[0]?.confirmed).toBe(true);
  });

  it('records an unknown job first when a purchase is requested for it', async () => {
    const host = new TestHost();
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, paymentRef));
    expect(await host.core.jobs.get(TEST_JOB_ID)).toMatchObject({ status: JobStatus.inProgress });
  });

  it('goes through paid (unlock evidence) before delivered', async () => {
    const host = new TestHost();
    const page = host.page();
    const statuses: string[] = [];
    host.core.jobs.subscribe((jobs) => {
      const status = jobs[0]?.status;
      if (status && statuses[statuses.length - 1] !== status) statuses.push(status);
    });
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'A',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect(statuses).toEqual([JobStatus.inProgress, JobStatus.paid, JobStatus.delivered]);
  });
});
