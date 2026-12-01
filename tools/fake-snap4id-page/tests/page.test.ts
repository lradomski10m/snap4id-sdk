// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createHostToWeb,
  DoneScreen,
  HostToWeb,
  WebToHost,
  type HostToWebPayload,
} from '@snap4id-sdk/embed-protocol';
import { PRODUCT_ID, startPage } from '../src/page/controller';
import { Ids, Labels } from '../src/page/ui';

const JOB_ID = 'eu-3f2a1c9e-1b2c-4d3e-8f4a-5b6c7d8e9f01';
const ARTIFACTS = [
  ['photo-main', 'Photo', 'image/jpeg', 'snap4id-photo.jpg'],
  ['photo-sheet', 'Photo sheet', 'image/jpeg', 'snap4id-sheet.jpg'],
  ['photo-sheet-pdf', 'Photo sheet (PDF)', 'application/pdf', 'snap4id-sheet.pdf'],
].map(([code, title, mimeType, filename]) => ({
  code,
  title,
  mimeType,
  filename,
  url: `http://127.0.0.1:8090/files/${JOB_ID}/${filename}?expires=9999999999999`,
  expiresAt: '2099-01-01T00:00:00.000Z',
}));

interface Sent {
  type: string;
  payload: Record<string, unknown>;
}

const PARTNERS: Record<string, string> = { 'test-verifier': 'verifier', 'test-backend': 'backend' };
const REF_1 = '11111111-1111-4111-8111-111111111111';
const REF_2 = '22222222-2222-4222-8222-222222222222';
const REF_3 = '33333333-3333-4333-8333-333333333333';

interface ApiOptions {
  status?: string;
  paymentAfterPolls?: number;
  /** Refs issued by successive payment-start calls. */
  refs?: string[];
  /** Verifier answer: default 200. */
  verifier?: { status: number; code?: string };
  /** Artifacts to serve once paid (default: all with links). */
  artifacts?: () => unknown[];
  jobExpiresAt?: string;
}

/** A tiny in-memory stand-in for the fake page API, recording calls. */
function fakeApi(initial: ApiOptions = {}) {
  const calls: string[] = [];
  const bodies: Record<string, unknown[]> = {};
  const record = (key: string, body: unknown) => (bodies[key] ??= []).push(body);
  const refs = [...(initial.refs ?? [REF_1, REF_2, REF_3])];
  let status = initial.status ?? 'created';
  let polls = 0;
  const expiresAt = initial.jobExpiresAt ?? ARTIFACTS[0]?.expiresAt;
  const view = () => ({
    jobId: JOB_ID,
    status,
    orderCode: 'ABC123',
    expiresAt,
    artifacts: status === 'paid' ? (initial.artifacts?.() ?? ARTIFACTS) : [],
  });
  const json = (code: number, body: unknown) => new Response(JSON.stringify(body), { status: code });
  const fetchFn = (async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${input}`);
    const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    if (input.startsWith('/api/v1/embed/partners/')) {
      const trust = PARTNERS[input.split('/').pop() as string];
      return trust
        ? json(200, { trust_mode: trust, products: { ios: 'ios.photo', android: 'android.photo', test: 'test.photo' } })
        : json(404, { error: { code: 'not_found' } });
    }
    if (input === '/api/jobs') return json(201, { jobId: JOB_ID });
    if (input.endsWith('/process')) {
      status = 'processed';
      return json(200, view());
    }
    if (input.endsWith('/payment-start')) {
      record('payment-start', body);
      const ref = refs.shift() ?? REF_3;
      return json(200, {
        payment: {
          provider: 'host',
          status: 'started',
          data: {
            product_id: PRODUCT_ID,
            payment_ref: ref,
            store_binding: { app_account_token: ref, obfuscated_profile_id: ref },
            platform: 'ios',
            ref_count: 1,
          },
        },
      });
    }
    if (input === '/verifier/v1/receipts') {
      record('verifier', body);
      const answer = initial.verifier ?? { status: 200 };
      if (answer.status === 200) {
        status = 'paid';
        return json(200, { status: 'paid' });
      }
      return json(answer.status, { error: { code: answer.code } });
    }
    if (input.endsWith('/payment-complete')) {
      record('payment-complete', body);
      if (status !== 'paid') {
        polls += 1;
        if (polls > (initial.paymentAfterPolls ?? 0)) status = 'paid';
        else return json(409, { error: { code: 'awaiting_unlock' } });
      }
      return json(200, { payment: {} });
    }
    return input.endsWith(JOB_ID) ? json(200, view()) : json(404, {});
  }) as typeof fetch;
  return { fetchFn, calls, bodies };
}

function hello(
  doneScreen: HostToWebPayload<typeof HostToWeb.hello>['doneScreen'] = DoneScreen.all,
  consent: HostToWebPayload<typeof HostToWeb.hello>['consent'] = { statistics: false, marketing: false },
) {
  return createHostToWeb(HostToWeb.hello, {
    protocolVersion: '1.0',
    platform: 'ios',
    appVersion: '1.0.0',
    consent,
    capabilities: { save: true, share: true },
    doneScreen,
  });
}

function fakeReceiptResult(paymentRef = REF_1, extra: { price?: { amount_minor: number; currency: string } } = {}) {
  return createHostToWeb(HostToWeb.purchaseResult, {
    jobId: JOB_ID,
    paymentRef,
    status: 'succeeded',
    receipt: {
      kind: 'fake',
      testOnly: true,
      transactionId: 'tx-1',
      productId: PRODUCT_ID,
      accountToken: paymentRef,
      purchasedAt: '2026-11-13T00:00:00.000Z',
    },
    ...extra,
  });
}

interface Bridge {
  receive(json: string): void;
}
const win = window as unknown as { Snap4IdHost?: unknown; Snap4IdBridge?: Bridge };

function setup(
  options: {
    path?: string;
    search?: string;
    api?: ReturnType<typeof fakeApi>;
    host?: boolean;
    pollAttempts?: number;
  } = {},
) {
  const sent: Sent[] = [];
  if (options.host !== false) {
    win.Snap4IdHost = {
      postMessage: (json: string) => sent.push(JSON.parse(json) as Sent),
      ready: () => undefined,
    };
  }
  const api = options.api ?? fakeApi();
  startPage({
    window,
    document,
    fetch: api.fetchFn,
    pathname: options.path ?? '/embed/test-verifier',
    search: options.search ?? '',
    pollMs: 1,
    ...(options.pollAttempts ? { pollAttempts: options.pollAttempts } : {}),
  });
  const deliver = (message: unknown) => win.Snap4IdBridge?.receive(JSON.stringify(message));
  const types = () => sent.map((s) => s.type);
  const waitFor = async (predicate: () => boolean) => {
    for (let i = 0; i < 200 && !predicate(); i++) await new Promise((r) => setTimeout(r, 5));
    expect(predicate()).toBe(true);
  };
  const click = (id: string) => (document.getElementById(id) as HTMLElement).click();
  return { sent, api, deliver, types, waitFor, click };
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  delete win.Snap4IdHost;
  delete win.Snap4IdBridge;
});

describe('fake page', () => {
  it('sends hello first with the partner id and trust mode, then waits for the host reply', async () => {
    const t = setup();
    await t.waitFor(() => t.sent.length === 1);
    expect(t.sent[0]).toMatchObject({
      type: WebToHost.hello,
      payload: { protocolVersion: '1.0', page: { partnerId: 'test-verifier' }, trustMode: 'verifier' },
    });
    t.deliver(hello());
    await t.waitFor(() => document.getElementById(Ids.status)?.textContent === 'Connected to the host');
    expect(document.getElementById(Ids.messages)?.textContent).toContain('IN hello');
  });

  it('names the product per store in the hello and shows the price.result price', async () => {
    const t = setup();
    await t.waitFor(() => t.sent.length === 1);
    expect(t.sent[0]?.payload).toMatchObject({ productIds: { ios: 'ios.photo', android: 'android.photo' } });
    expect(t.sent[0]?.payload).not.toHaveProperty('productIds.test');
    const price = () => document.getElementById(Ids.price)?.textContent;
    t.deliver(hello());
    await t.waitFor(() => price() === 'Price: none');
    t.deliver(
      createHostToWeb(HostToWeb.priceResult, {
        products: { 'ios.photo': { display_price: '19,99 zł', amount_minor: 1999, currency: 'PLN' } },
      }),
    );
    await t.waitFor(() => price() === 'Price: 19,99 zł');
  });

  it('shows no price for another store’s id', async () => {
    const t = setup();
    await t.waitFor(() => t.sent.length === 1);
    const price = () => document.getElementById(Ids.price)?.textContent;
    const amount = { display_price: '$4.99', amount_minor: 499, currency: 'USD' };
    t.deliver(hello());
    t.deliver(createHostToWeb(HostToWeb.priceResult, { products: { 'android.photo': amount } }));
    await t.waitFor(() => price() === 'Price: none');
    expect(document.getElementById(Ids.messages)?.textContent).toContain('IN price.result');
  });

  it('announces backend trust for the backend partner', async () => {
    const t = setup({ path: '/embed/test-backend' });
    await t.waitFor(() => t.sent.length === 1);
    expect(t.sent[0]?.payload).toMatchObject({ trustMode: 'backend' });
  });

  it('unknown partner: hello without trustMode, fatal embed_unavailable, unavailable screen', async () => {
    const t = setup({ path: '/embed/nobody' });
    await t.waitFor(() => t.sent.length === 2);
    expect(t.sent[0]?.type).toBe(WebToHost.hello);
    expect(t.sent[0]?.payload).not.toHaveProperty('trustMode');
    expect(t.sent[0]?.payload).not.toHaveProperty('productIds');
    expect(t.sent[1]).toMatchObject({ type: WebToHost.error, payload: { code: 'embed_unavailable', fatal: true } });
    expect((document.getElementById(Ids.unavailable) as HTMLElement).hidden).toBe(false);
    expect((document.getElementById(Ids.controls) as HTMLElement).hidden).toBe(true);
  });

  it('includes the job id in hello when resuming', async () => {
    const t = setup({ path: `/embed/test-verifier/job/${JOB_ID}` });
    await t.waitFor(() => t.sent.length === 1);
    expect(t.sent[0]?.payload).toMatchObject({ page: { partnerId: 'test-verifier', jobId: JOB_ID } });
  });

  it('shows the no-host message and sends nothing without a host', () => {
    const t = setup({ host: false });
    expect(t.sent).toHaveLength(0);
    expect(t.api.calls).toHaveLength(0);
    expect(document.getElementById(Ids.noHost)?.textContent).toBe(Labels.noHost);
    expect((document.getElementById(Ids.noHost) as HTMLElement).hidden).toBe(false);
    expect((document.getElementById(Ids.controls) as HTMLElement).hidden).toBe(true);
  });

  it('echoes the host theme and copy overrides as text, dropping what the page would drop', async () => {
    const t = setup();
    await t.waitFor(() => t.sent.length === 1);
    const echo = () => document.getElementById(Ids.hostOverrides)?.textContent;
    t.deliver(
      createHostToWeb(HostToWeb.hello, {
        protocolVersion: '1.0',
        platform: 'test',
        appVersion: '1.0.0',
        theme: { 'color.accent.primary': '#a855f7' },
        copy: { 'payment.order': { pl: '<b>Kup</b>' }, nope: { pl: 'x' } },
      }),
    );
    await t.waitFor(() => !!echo());
    expect(echo()).toBe(
      'Host theme: color.accent.primary=#a855f7 · Host copy: payment.order: pl "<b>Kup</b>" · dropped: nope unknown_id',
    );
    expect(document.getElementById(Ids.hostOverrides)?.children).toHaveLength(0);
  });

  it('shows statistics on only when granted, marketing always off', async () => {
    const t = setup();
    await t.waitFor(() => t.sent.length === 1);
    const consent = () => document.getElementById(Ids.consent)?.textContent;
    t.deliver(hello(DoneScreen.all, { statistics: true, marketing: true }));
    await t.waitFor(() => consent() === 'Consent: statistics on, marketing off');
    t.deliver(createHostToWeb(HostToWeb.consentChanged, { consent: {} }));
    await t.waitFor(() => consent() === 'Consent: statistics off, marketing off');
    t.deliver(hello(DoneScreen.all, undefined as never));
    await t.waitFor(() => consent() === 'Consent: statistics off, marketing off');
  });

  it('auto mode: create, process, payment-start, purchase.request with the ref and binding, then pay and complete', async () => {
    const t = setup({ search: '?auto=1' });
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
    expect(t.types()).toEqual([
      WebToHost.hello,
      WebToHost.jobCreated,
      WebToHost.stepChanged,
      WebToHost.stepChanged,
      WebToHost.purchaseRequest,
    ]);
    expect(t.api.bodies['payment-start']).toEqual([{ data: { platform: 'ios' } }]);
    expect(t.sent.at(-1)?.payload).toEqual({
      jobId: JOB_ID,
      productId: PRODUCT_ID,
      paymentRef: REF_1,
      storeBinding: { appAccountToken: REF_1, obfuscatedProfileId: REF_1 },
    });
    // Unsolicited: no replyTo on the result.
    t.deliver(fakeReceiptResult(REF_1, { price: { amount_minor: 499, currency: 'USD' } }));
    await t.waitFor(() => t.types().includes(WebToHost.jobCompleted));
    const completed = t.sent.find((s) => s.type === WebToHost.jobCompleted);
    expect(completed?.payload).toMatchObject({ jobId: JOB_ID, orderCode: 'ABC123' });
    expect(completed?.payload.artifacts).toHaveLength(3);
    expect(t.api.bodies.verifier).toEqual([
      expect.objectContaining({
        partner_id: 'test-verifier',
        job_id: JOB_ID,
        payment_ref: REF_1,
        price: { amount_minor: 499, currency: 'USD' },
        receipt: expect.objectContaining({ kind: 'fake', testOnly: true }),
      }),
    ]);
    expect(t.api.calls).toContain('POST /api/jobs');
  });

  it('omits the price from the verifier call when the host reported none', async () => {
    const t = setup({ search: '?auto=1' });
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
    t.deliver(fakeReceiptResult());
    await t.waitFor(() => t.types().includes(WebToHost.jobCompleted));
    expect(t.api.bodies.verifier?.[0]).not.toHaveProperty('price');
  });

  it('accepts a result for an older ref of the job', async () => {
    const t = setup({ search: '?auto=1' });
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
    t.click(Ids.purchase);
    await t.waitFor(() => t.types().filter((x) => x === WebToHost.purchaseRequest).length === 2);
    expect((t.sent.at(-1)?.payload as { paymentRef: string }).paymentRef).toBe(REF_2);
    // The host answers with the job's ORIGINAL ref.
    t.deliver(fakeReceiptResult(REF_1));
    await t.waitFor(() => t.types().includes(WebToHost.jobCompleted));
    expect(t.api.bodies.verifier?.[0]).toMatchObject({ payment_ref: REF_1 });
  });

  it('backend trust polls payment-complete until the job is paid, never calling the verifier', async () => {
    const t = setup({
      path: '/embed/test-backend',
      search: '?auto=1',
      api: fakeApi({ paymentAfterPolls: 2 }),
    });
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
    t.deliver(createHostToWeb(HostToWeb.purchaseResult, { jobId: JOB_ID, paymentRef: REF_1, status: 'succeeded' }));
    await t.waitFor(() => t.types().includes(WebToHost.jobCompleted));
    expect(t.api.bodies['payment-complete']).toHaveLength(3);
    expect(t.api.bodies.verifier).toBeUndefined();
  });

  it('409 already_paid becomes duplicate_purchase with the ref', async () => {
    const t = setup({ search: '?auto=1', api: fakeApi({ verifier: { status: 409, code: 'already_paid' } }) });
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
    t.deliver(fakeReceiptResult(REF_1));
    await t.waitFor(() => t.types().includes(WebToHost.error));
    expect(t.sent.at(-1)?.payload).toMatchObject({ code: 'duplicate_purchase', paymentRef: REF_1, fatal: false });
    expect(t.types()).not.toContain(WebToHost.jobCompleted);
  });

  it.each([
    [400, 'invalid_receipt'],
    [400, 'binding_mismatch'],
    [409, 'transaction_already_used'],
  ])('verifier %i %s becomes a non-fatal unlock_rejected', async (status, code) => {
    const t = setup({ search: '?auto=1', api: fakeApi({ verifier: { status, code } }) });
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
    t.deliver(fakeReceiptResult(REF_1));
    await t.waitFor(() => t.types().includes(WebToHost.error));
    expect(t.sent.at(-1)?.payload).toMatchObject({ code: 'unlock_rejected', fatal: false });
    expect(document.getElementById(Ids.status)?.textContent).toBe('Payment not confirmed');
  });

  it('does not repeat the unlock for a repeated result of the same ref', async () => {
    const t = setup({ search: '?auto=1' });
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
    t.deliver(fakeReceiptResult(REF_1));
    t.deliver(fakeReceiptResult(REF_1));
    await t.waitFor(() => t.types().includes(WebToHost.jobCompleted));
    expect(t.api.bodies.verifier).toHaveLength(1);
  });

  it('job.completed waits until every deliverable has a link and carries the job expiry', async () => {
    let polls = 0;
    const api = fakeApi({
      artifacts: () =>
        polls++ < 2
          ? ARTIFACTS.map((a, i) => (i === 2 ? { ...a, url: undefined, expiresAt: undefined } : a))
          : ARTIFACTS,
    });
    const t = setup({ search: '?auto=1', api });
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
    t.deliver(fakeReceiptResult());
    await t.waitFor(() => t.types().includes(WebToHost.jobCompleted));
    expect(polls).toBeGreaterThan(2);
    const artifacts = t.sent.find((s) => s.type === WebToHost.jobCompleted)?.payload.artifacts as {
      url: string;
      expiresAt: string;
    }[];
    expect(artifacts).toHaveLength(3);
    expect(artifacts.every((a) => a.url && a.expiresAt === ARTIFACTS[0]?.expiresAt)).toBe(true);
  });

  it('sends artifacts_unavailable instead of an incomplete job.completed when links never arrive', async () => {
    const api = fakeApi({ artifacts: () => [{ ...ARTIFACTS[0], url: undefined }] });
    const t = setup({ search: '?auto=1', api, pollAttempts: 3 });
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
    t.deliver(fakeReceiptResult());
    await t.waitFor(() => t.types().includes(WebToHost.error));
    expect(t.sent.at(-1)?.payload).toMatchObject({ code: 'artifacts_unavailable', fatal: false });
    expect(t.types()).not.toContain(WebToHost.jobCompleted);
  });

  it('manual mode: buttons drive the flow and completion can be sent again', async () => {
    const t = setup();
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    await t.waitFor(() => document.getElementById(Ids.status)?.textContent === 'Connected to the host');
    t.click(Ids.create);
    await t.waitFor(() => t.types().includes(WebToHost.jobCreated));
    t.click(Ids.process);
    await t.waitFor(() => document.getElementById(Ids.status)?.textContent === 'Processed');
    t.click(Ids.purchase);
    await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
    t.deliver(fakeReceiptResult());
    await t.waitFor(() => document.getElementById(Ids.status)?.textContent === 'Paid. Tap Complete');
    expect(t.types()).not.toContain(WebToHost.jobCompleted);
    t.click(Ids.complete);
    await t.waitFor(() => t.types().includes(WebToHost.jobCompleted));
    t.click(Ids.completeAgain);
    await t.waitFor(() => t.types().filter((x) => x === WebToHost.jobCompleted).length === 2);
  });

  it('manual controls send their messages', async () => {
    const t = setup();
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    t.click(Ids.stepPayment);
    t.click(Ids.close);
    t.click(Ids.fatal);
    t.click(Ids.nonFatal);
    const box = document.getElementById(Ids.canGoBack) as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(t.sent.slice(1).map((s) => [s.type, s.payload])).toEqual([
      [WebToHost.stepChanged, { step: 'payment', title: 'payment' }],
      [WebToHost.close, {}],
      [WebToHost.error, { code: 'unsupported_protocol', message: 'Fatal error from the page', fatal: true }],
      [WebToHost.error, { code: 'processing_failed', message: 'Non-fatal error from the page', fatal: false }],
      [WebToHost.canGoBack, { canGoBack: true }],
    ]);
    t.click(Ids.save);
    expect(document.getElementById(Ids.status)?.textContent).toBe('Create a job first');
  });

  it('reports cancelled and failed purchases without paying', async () => {
    const t = setup();
    await t.waitFor(() => t.types().includes(WebToHost.hello));
    t.deliver(hello());
    t.deliver(createHostToWeb(HostToWeb.purchaseResult, { jobId: JOB_ID, paymentRef: REF_1, status: 'cancelled' }));
    await t.waitFor(() => document.getElementById(Ids.status)?.textContent === 'Purchase cancelled');
    expect(t.api.calls.filter((c) => c.includes('/verifier/') || c.includes('payment-'))).toHaveLength(0);
  });

  describe('done screen', () => {
    async function finish(mode: HostToWebPayload<typeof HostToWeb.hello>['doneScreen']) {
      const t = setup({ search: '?auto=1' });
      await t.waitFor(() => t.types().includes(WebToHost.hello));
      t.deliver(hello(mode));
      await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
      t.deliver(fakeReceiptResult());
      await t.waitFor(() => t.types().includes(WebToHost.jobCompleted));
      return t;
    }

    it('all: lists every file and Back to app closes', async () => {
      const t = await finish(DoneScreen.all);
      const links = [...document.querySelectorAll(`#${Ids.files} a`)].map((a) => a.textContent);
      expect(links).toEqual(['snap4id-photo.jpg', 'snap4id-sheet.jpg', 'snap4id-sheet.pdf']);
      t.click(Ids.backToApp);
      expect(t.types().at(-1)).toBe(WebToHost.close);
    });

    it('photo: shows the main photo only and Back to app closes', async () => {
      const t = await finish(DoneScreen.photo);
      expect(document.querySelector(`#${Ids.done} img`)?.getAttribute('src')).toBe(ARTIFACTS[0]?.url);
      expect(document.getElementById(Ids.files)).toBeNull();
      t.click(Ids.backToApp);
      expect(t.types().at(-1)).toBe(WebToHost.close);
    });

    it('none: sends job.completed then closes by itself', async () => {
      const t = await finish(DoneScreen.none);
      await t.waitFor(() => t.types().includes(WebToHost.close));
      const types = t.types();
      expect(types.indexOf(WebToHost.close)).toBeGreaterThan(types.indexOf(WebToHost.jobCompleted));
      expect(document.getElementById(Ids.backToApp)).toBeNull();
    });
  });

  describe('resume', () => {
    it('re-sends job.completed automatically for a paid job', async () => {
      const t = setup({ path: `/embed/test-verifier/job/${JOB_ID}`, api: fakeApi({ status: 'paid' }) });
      await t.waitFor(() => t.types().includes(WebToHost.hello));
      t.deliver(hello());
      await t.waitFor(() => t.types().includes(WebToHost.jobCompleted));
      expect(t.sent.find((s) => s.type === WebToHost.jobCompleted)?.payload).toMatchObject({ jobId: JOB_ID });
      expect(t.types()).not.toContain(WebToHost.purchaseRequest);
    });

    it('re-sends purchase.request for an unpaid job, then completes on the host reply', async () => {
      const t = setup({ path: `/embed/test-verifier/job/${JOB_ID}`, api: fakeApi({ status: 'processed' }) });
      await t.waitFor(() => t.types().includes(WebToHost.hello));
      t.deliver(hello());
      await t.waitFor(() => t.types().includes(WebToHost.purchaseRequest));
      expect(t.types()).not.toContain(WebToHost.jobCompleted);
      t.deliver(fakeReceiptResult());
      await t.waitFor(() => t.types().includes(WebToHost.jobCompleted));
    });

    it('reports an unknown job without crashing', async () => {
      const t = setup({ path: '/embed/test-verifier/job/eu-00000000-0000-4000-8000-000000000000' });
      await t.waitFor(() => t.types().includes(WebToHost.hello));
      t.deliver(hello());
      await t.waitFor(() => t.types().includes(WebToHost.error));
      expect(t.sent.at(-1)?.payload).toMatchObject({ code: 'job_not_found', fatal: true });
    });
  });
});
