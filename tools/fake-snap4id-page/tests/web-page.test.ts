// @vitest-environment jsdom
/** The page on a website: the gate, both payment modes, resume, Esc, the camera button and the unverified browser. */
import { describe, expect, it, vi } from 'vitest';
import { connectFrame, readyFrame, refusedFrame, type RefusedReason } from '@snap4id-sdk/embed-protocol/page';
import {
  createHostToWeb,
  HostToWeb,
  parseWebToHost,
  Surface,
  WebDisplay,
  WebPurchaseFailure,
  WebToHost,
  type HostToWebPayload,
  type HostToWebType,
  type WebDisplay as Display,
  type WebToHostMessage,
} from '@snap4id-sdk/embed-protocol';
import { startWebPage, Verification } from '../src/page/web-controller';
import { Ids, Labels } from '../src/page/ui';
import { VERIFIED_HEADER } from '../src/shared';

const JOB_ID = 'eu-3f2a1c9e-1b2c-4d3e-8f4a-5b6c7d8e9f01';
const REF = '11111111-1111-4111-8111-111111111111';
const PORTAL = 'http://portal.example';
const EXPIRES = '2099-01-01T00:00:00.000Z';
const ARTIFACT = {
  code: 'photo-main',
  title: 'Photo',
  mimeType: 'image/jpeg',
  filename: 'snap4id-photo.jpg',
  url: 'http://snap.example/files/photo.jpg',
  expiresAt: EXPIRES,
};

interface Setup {
  partnerId?: string;
  payment?: 'partner' | 'snap4id';
  allowed?: string[];
  ancestors?: string[];
  origin?: string;
  display?: Display;
  jobPartnerId?: string;
  jobSurface?: string;
  jobStatus?: string;
  resume?: boolean;
  name?: string;
}

function setup(options: Setup = {}) {
  document.body.innerHTML = '<div id="app"></div>';
  const partnerId = options.partnerId ?? 'test-web-partner';
  const posted: { data: unknown; target: string }[] = [];
  const calls: string[] = [];
  const headers: Record<string, string>[] = [];
  let status = options.jobStatus ?? 'created';
  const json = (code: number, body: unknown) => new Response(JSON.stringify(body), { status: code });
  const fetchFn = (async (path: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${path}`);
    if (path.startsWith('/api/v1/embed/partners/')) {
      headers.push(init?.headers as Record<string, string>);
      if (partnerId === 'test-web-unverified' && !(init?.headers as Record<string, string>)[VERIFIED_HEADER]) {
        return json(401, { error: { code: 'verification_failed' } });
      }
      if (partnerId === 'nobody') return json(404, { error: { code: 'not_found' } });
      return json(200, {
        done_screen: 'all',
        web: { allowed_origins: options.allowed ?? [PORTAL], payment: options.payment ?? 'partner' },
      });
    }
    if (path === '/api/jobs') return json(201, { jobId: JOB_ID });
    if (path.endsWith('/process')) status = 'processed';
    else if (path.endsWith('/payment-start')) {
      status = 'payment';
      const data = (options.payment ?? 'partner') === 'partner' ? { payment_ref: REF } : {};
      return json(200, { payment: { data } });
    } else if (path.endsWith('/fake-pay')) {
      if ((JSON.parse(String(init?.body)) as { outcome: string }).outcome === 'paid') status = 'paid';
      return json(200, { payment: {} });
    }
    return json(200, {
      jobId: JOB_ID,
      partnerId: options.jobPartnerId ?? partnerId,
      surface: options.jobSurface ?? 'web',
      status,
      orderCode: 'ABC123',
      expiresAt: EXPIRES,
      artifacts: status === 'paid' ? [ARTIFACT] : [],
      ...(status === 'payment' ? { payment: {} } : {}),
    });
  }) as unknown as typeof fetch;

  const listeners = new Set<(event: MessageEvent) => void>();
  const parent = { postMessage: (data: unknown, target: string) => void posted.push({ data, target }) };
  const reload = vi.fn();
  const window = {
    parent,
    name: options.name ?? '',
    location: { reload, ancestorOrigins: options.ancestors ?? [options.origin ?? PORTAL] },
    addEventListener: (_type: string, listener: (event: MessageEvent) => void) => void listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: MessageEvent) => void) => void listeners.delete(listener),
  };
  const deliver = (data: unknown) => {
    for (const listener of [...listeners]) {
      listener({ data, origin: options.origin ?? PORTAL, source: parent } as unknown as MessageEvent);
    }
  };
  const sent = (): WebToHostMessage<'web'>[] =>
    posted.flatMap(({ data }) => {
      if (typeof data !== 'string') return [];
      const result = parseWebToHost(data, Surface.web);
      if (!result.ok) throw new Error(result.error);
      return [result.message];
    });
  const types = () => sent().map((m) => m.type as string);
  const host = <T extends HostToWebType<'web'>>(type: T, payload: HostToWebPayload<T, 'web'>) =>
    deliver(JSON.stringify(createHostToWeb(type, payload, { surface: Surface.web })));

  startWebPage({
    window,
    document,
    fetch: fetchFn,
    pathname: `/embed/${partnerId}${options.resume ? `/job/${JOB_ID}` : ''}`,
    search: '',
    pollMs: 1,
    watchAttempts: 1000,
  });

  const text = (id: string) => document.getElementById(id)!.textContent;
  const click = (id: string) => document.getElementById(id)!.click();
  const until = (check: () => void) => vi.waitFor(check, { interval: 2 });
  const connect = () => deliver(connectFrame());
  /** Connect and answer the page's `hello`. */
  const open = async () => {
    connect();
    await until(() => expect(types()).toContain(WebToHost.hello));
    host(HostToWeb.hello, {
      protocolVersion: '1.0',
      platform: 'web',
      appVersion: '1.0.0',
      display: options.display ?? WebDisplay.modal,
    });
    await until(() => expect(text(Ids.status)).not.toBe('Waiting for the host…'));
  };
  const setStatus = (next: string) => {
    status = next;
  };
  return { posted, calls, headers, window, reload, connect, open, sent, types, host, text, click, until, setStatus };
}

const hidden = (id: string) => document.getElementById(id)!.closest('[hidden]') !== null;

describe('the gate', () => {
  it('says ready, shows only "Connecting…" and asks for nothing before the gate', async () => {
    const page = setup();
    expect(page.posted).toEqual([{ data: readyFrame(), target: '*' }]);
    expect(page.text(Ids.status)).toBe(Labels.connecting);
    expect(hidden(Ids.create)).toBe(true);
    await page.open();
    expect(hidden(Ids.create)).toBe(false);
    expect(page.sent()[0]!.payload).toEqual({
      protocolVersion: '1.0',
      page: { partnerId: 'test-web-partner' },
      payment: 'partner',
    });
    expect(page.posted.slice(1).every((p) => p.target === PORTAL)).toBe(true);
  });

  it.each<[string, Setup, RefusedReason, string]>([
    ['a site that is not listed', { allowed: ['http://other.example'] }, 'origin_not_allowed', Labels.siteNotAllowed],
    ['a framed website', { ancestors: [PORTAL, 'http://evil.example'] }, 'origin_not_allowed', Labels.siteNotAllowed],
    ['an unknown partner', { partnerId: 'nobody' }, 'embed_unavailable', Labels.unavailableOnSite],
  ])('refuses %s', async (_name, options, reason, label) => {
    const page = setup(options);
    page.connect();
    await page.until(() => expect(page.text(Ids.refused)).toBe(label));
    expect(page.posted.at(-1)).toEqual({ data: refusedFrame(reason), target: PORTAL });
    expect(hidden(Ids.create)).toBe(true);
    expect(page.types()).toEqual([]);
    expect(page.calls.filter((c) => c.includes('/api/jobs'))).toEqual([]);
  });

  it('sends nothing to a null origin', async () => {
    const page = setup({ origin: 'null' });
    page.connect();
    await page.until(() => expect(page.text(Ids.refused)).toBe(Labels.siteNotAllowed));
    expect(page.posted).toHaveLength(1);
  });

  it('plays an unverified browser: one silent reload, then the screen, then "Try again" passes', async () => {
    const first = setup({ partnerId: 'test-web-unverified' });
    first.connect();
    await first.until(() => expect(first.reload).toHaveBeenCalled());
    expect(first.window.name).toBe(Verification.retried);
    expect(first.posted).toHaveLength(1);

    const second = setup({ partnerId: 'test-web-unverified', name: Verification.retried });
    second.connect();
    await second.until(() => expect(second.text(Ids.refused)).toBe(Labels.notVerified));
    expect(second.posted.at(-1)).toEqual({ data: refusedFrame('verification_failed'), target: PORTAL });
    second.click(Ids.tryAgain);
    expect(second.window.name).toBe(Verification.verified);
    expect(second.reload).toHaveBeenCalled();

    const third = setup({ partnerId: 'test-web-unverified', name: Verification.verified });
    await third.open();
    expect(third.headers[0]![VERIFIED_HEADER]).toBe('1');
    expect(hidden(Ids.create)).toBe(false);
  });
});

async function payable(options: Setup = {}) {
  const page = setup(options);
  await page.open();
  page.click(Ids.create);
  await page.until(() => expect(page.types()).toContain(WebToHost.jobCreated));
  page.click(Ids.process);
  await page.until(() => expect(page.text(Ids.status)).toBe('Processed'));
  return page;
}

describe('partner mode', () => {
  const answer = async () => {
    const page = await payable();
    expect(hidden(Ids.payTest)).toBe(true);
    page.click(Ids.purchase);
    await page.until(() => expect(page.types()).toContain(WebToHost.purchaseRequest));
    const request = page.sent().find((m) => m.type === WebToHost.purchaseRequest)!;
    expect(request.payload).toEqual({ jobId: JOB_ID, paymentRef: REF });
    return page;
  };

  it('completes once the job is paid, not on the answer', async () => {
    const page = await answer();
    page.host(HostToWeb.purchaseResult, { jobId: JOB_ID, paymentRef: REF, status: 'succeeded' });
    expect(page.text(Ids.status)).toBe('Unlocked, waiting for the photo…');
    expect(page.types()).not.toContain(WebToHost.jobCompleted);
    page.setStatus('paid');
    await page.until(() => expect(page.types()).toContain(WebToHost.jobCompleted));
    expect(page.text(Ids.done)).toContain(ARTIFACT.filename);
    expect(page.types().filter((t) => t === WebToHost.jobCompleted)).toHaveLength(1);
  });

  it('shows pending and completes after a later approval', async () => {
    const page = await answer();
    page.host(HostToWeb.purchaseResult, { jobId: JOB_ID, paymentRef: REF, status: 'pending' });
    expect(page.text(Ids.status)).toBe('Waiting for approval. You may leave');
    page.setStatus('paid');
    await page.until(() => expect(page.types()).toContain(WebToHost.jobCompleted));
  });

  it.each([
    [WebPurchaseFailure.not_entitled, 'Not included in your package', true],
    [WebPurchaseFailure.unlock_unavailable, 'Could not unlock. Try again', false],
  ] as const)('shows %s', async (reason, status, disabled) => {
    const page = await answer();
    page.host(HostToWeb.purchaseResult, { jobId: JOB_ID, paymentRef: REF, status: 'failed', reason });
    expect(page.text(Ids.status)).toBe(status);
    expect((document.getElementById(Ids.purchase) as HTMLButtonElement).disabled).toBe(disabled);
  });
});

describe('snap4id mode', () => {
  it('plays a declined payment, then a paid one, without asking the website', async () => {
    const page = await payable({ payment: 'snap4id' });
    expect(hidden(Ids.purchase)).toBe(true);
    page.click(Ids.payDeclined);
    await page.until(() => expect(page.text(Ids.status)).toBe('Payment declined. Try again'));
    page.click(Ids.payTest);
    await page.until(() => expect(page.types()).toContain(WebToHost.jobCompleted));
    expect(page.types()).not.toContain(WebToHost.purchaseRequest);
  });
});

describe('resume', () => {
  it('names the job in hello, processes it and waits for the user to order', async () => {
    const page = setup({ resume: true });
    await page.open();
    await page.until(() => expect(page.text(Ids.status)).toBe('Processed'));
    expect(page.sent()[0]!.payload).toMatchObject({ page: { jobId: JOB_ID } });
    expect(page.types()).not.toContain(WebToHost.purchaseRequest);
    expect(page.types()).not.toContain(WebToHost.jobCreated);
  });

  it('completes a job that was paid meanwhile', async () => {
    const page = setup({ resume: true, jobStatus: 'paid' });
    await page.open();
    await page.until(() => expect(page.types()).toContain(WebToHost.jobCompleted));
  });

  it.each([{ jobPartnerId: 'someone-else' }, { jobSurface: 'app' }])('does not know %o', async (job) => {
    const page = setup({ resume: true, ...job });
    await page.open();
    await page.until(() => expect(page.types()).toContain(WebToHost.error));
    expect(page.sent().at(-1)!.payload).toMatchObject({ code: 'job_not_found', fatal: true });
  });
});

describe('Esc', () => {
  const press = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

  it('closes a window over the site', async () => {
    const page = setup();
    await page.open();
    press();
    expect(page.types()).toContain(WebToHost.close);
  });

  it('does nothing inside the site', async () => {
    const page = setup({ display: WebDisplay.inline });
    await page.open();
    press();
    expect(page.types()).not.toContain(WebToHost.close);
  });
});
