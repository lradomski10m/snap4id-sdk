/**
 * The page inside an iframe on a partner's website. The handshake and the origin gate are the package's, the same code
 * as the real page's: nothing but "Connecting…" shows, and no job is touched, until the parent's origin passed.
 */
import {
  DoneScreen,
  ErrorCode,
  HostToWeb,
  PROTOCOL_VERSION,
  Platform,
  PurchaseStatus,
  Step,
  WebDisplay,
  WebPayment,
  WebPurchaseFailure,
  WebToHost,
  type Artifact,
  type HostToWebMessage,
  type HostToWebPayload,
} from '@snap4id-sdk/embed-protocol';
import {
  checkParentOrigin,
  openWebTransport,
  readAncestorOrigins,
  RefusedReason,
  type PageBridge,
} from '@snap4id-sdk/embed-protocol/page';
import { VERIFIED_HEADER } from '../shared';
import {
  DEFAULT_POLL_ATTEMPTS,
  DEFAULT_POLL_MS,
  JobStatus,
  MAIN_ARTIFACT_CODE,
  consentText,
  createApi,
  errorCodeOf,
  hostOverridesText,
  parseLaunchRoute,
  sleep,
  waitForLinks,
  type JobView,
  type PageOptions,
} from './common';
import { buildUi, Ids, Labels, type Ui } from './ui';

/** How long the page watches an unpaid job (the real page listens to it for as long as it is open): 30 minutes. */
const DEFAULT_WATCH_ATTEMPTS = 3600;
/** Kept in `window.name`, which survives the iframe's reloads and needs no storage. */
export const Verification = { retried: 'fake-snap4id:retried', verified: 'fake-snap4id:verified' } as const;

export interface WebPageOptions extends PageOptions {
  watchAttempts?: number;
  connectTimeoutMs?: number;
}

/** The embed config subset the web page needs. */
interface WebConfig {
  done_screen?: DoneScreen;
  web?: { allowed_origins: string[]; payment: WebPayment };
}

type PurchaseResult = HostToWebPayload<typeof HostToWeb.purchaseResult, 'web'>;

interface WebWindow {
  name: string;
  location: { reload(): void };
  navigator?: { mediaDevices?: { getUserMedia(c: { video: boolean }): Promise<MediaStream> } };
}

export function startWebPage(options: WebPageOptions): void {
  const win = options.window as WebWindow;
  const ui: Ui = buildUi(options.document, 'web');
  const route = parseLaunchRoute(options.pathname);
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  const pollAttempts = options.pollAttempts ?? DEFAULT_POLL_ATTEMPTS;
  const watchAttempts = options.watchAttempts ?? DEFAULT_WATCH_ATTEMPTS;
  const api = createApi(options.fetch);
  const transport = openWebTransport({
    window: options.window,
    ...(options.connectTimeoutMs !== undefined ? { connectTimeoutMs: options.connectTimeoutMs } : {}),
  });

  let bridge: PageBridge<'web'>;
  let payment: WebPayment = WebPayment.partner;
  let doneScreen: DoneScreen = DoneScreen.all;
  let display: string | undefined;
  let jobId: string | undefined = route.jobId;
  let artifacts: Artifact[] = [];
  let watching = false;
  let completed = false;
  let resolveHello: () => void = () => undefined;
  const helloReceived = new Promise<void>((resolve) => {
    resolveHello = resolve;
  });

  async function guarded(action: () => unknown): Promise<void> {
    try {
      await action();
    } catch (error) {
      ui.setStatus(`Failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function requireJob(): string | null {
    if (jobId) return jobId;
    ui.setStatus('Create a job first');
    return null;
  }

  function onHostMessage(message: HostToWebMessage<'web'>): void {
    ui.logMessage('in', message.type, message.payload);
    if (message.type === HostToWeb.hello) {
      display = message.payload.display;
      ui.setConsent(consentText(message.payload.consent));
      ui.setHostOverrides(hostOverridesText(message.payload));
      resolveHello();
    } else if (message.type === HostToWeb.purchaseResult) {
      onPurchaseResult(message.payload);
    } else if (message.type === HostToWeb.consentChanged) {
      ui.setConsent(consentText(message.payload.consent));
    } else if (message.type === HostToWeb.back) {
      ui.setStatus('Host asked to go back');
    } else {
      ui.setStatus(`Host error ${message.payload.code}: ${message.payload.message ?? ''}`);
    }
  }

  /** The partner's answer changes the text only: the photo shows when the job itself is paid (`watch`). */
  function onPurchaseResult(result: PurchaseResult): void {
    if (result.jobId !== jobId || completed) return;
    if (result.status === PurchaseStatus.succeeded) ui.setStatus('Unlocked, waiting for the photo…');
    else if (result.status === PurchaseStatus.pending) ui.setStatus('Waiting for approval. You may leave');
    else if (result.status === PurchaseStatus.failed && result.reason === WebPurchaseFailure.not_entitled) {
      ui.setStatus('Not included in your package');
      ui.el<HTMLButtonElement>(Ids.purchase).disabled = true;
    } else ui.setStatus('Could not unlock. Try again');
  }

  async function createJob(): Promise<void> {
    const response = await api('/api/jobs', {
      method: 'POST',
      body: { partnerId: route.partnerId, surface: 'web' },
    });
    if (!response.ok) throw new Error(`create job: ${errorCodeOf(response.body) ?? response.status}`);
    jobId = response.body.jobId as string;
    completed = false;
    ui.setJobId(jobId);
    ui.setStatus('Job created');
    bridge.send(WebToHost.jobCreated, { jobId });
  }

  async function processJob(): Promise<void> {
    const id = requireJob();
    if (!id) return;
    bridge.send(WebToHost.stepChanged, { step: Step.processing, title: 'Processing' });
    ui.setStatus('Processing…');
    const response = await api(`/api/jobs/${id}/process`, { method: 'POST' });
    if (!response.ok) throw new Error(`process: ${response.status}`);
    ui.setStatus('Processed');
  }

  async function startPayment(id: string): Promise<{ paymentRef?: string } | null> {
    bridge.send(WebToHost.stepChanged, { step: Step.payment, title: 'Payment' });
    const response = await api(`/api/jobs/${id}/payment-start`, {
      method: 'POST',
      body: { data: { platform: Platform.web } },
    });
    if (!response.ok) {
      ui.setStatus(`Payment start failed: ${errorCodeOf(response.body) ?? response.status}`);
      return null;
    }
    const data = (response.body.payment as { data?: { payment_ref?: string } } | undefined)?.data;
    return data?.payment_ref ? { paymentRef: data.payment_ref } : {};
  }

  /** `partner` mode: ask the website to unlock. */
  async function requestPurchase(): Promise<void> {
    const id = requireJob();
    if (!id) return;
    const started = await startPayment(id);
    if (!started?.paymentRef) return;
    ui.setStatus('Purchase requested');
    bridge.send(WebToHost.purchaseRequest, { jobId: id, paymentRef: started.paymentRef });
    void guarded(() => watch(id));
  }

  /** `snap4id` mode: the payment form is Stripe's on the real page; here two buttons play its outcomes. */
  async function pay(outcome: 'paid' | 'declined'): Promise<void> {
    const id = requireJob();
    if (!id || !(await startPayment(id))) return;
    const response = await api(`/api/jobs/${id}/fake-pay`, { method: 'POST', body: { outcome } });
    if (!response.ok) return ui.setStatus(`Payment failed: ${errorCodeOf(response.body) ?? response.status}`);
    if (outcome === 'declined') return ui.setStatus('Payment declined. Try again');
    ui.setStatus('Paid');
    await watch(id);
  }

  /** The stand-in for the live job subscription: completes once the job is paid, whoever paid it and when. */
  async function watch(id: string): Promise<void> {
    if (watching) return;
    watching = true;
    try {
      for (let attempt = 0; attempt < watchAttempts && jobId === id && !completed; attempt++) {
        const response = await api(`/api/jobs/${id}`).catch(() => null);
        if (response?.ok && response.body.status === JobStatus.paid) return await completeJob();
        await sleep(pollMs);
      }
    } finally {
      watching = false;
    }
  }

  async function completeJob(): Promise<void> {
    const id = requireJob();
    if (!id) return;
    const response = await api(`/api/jobs/${id}`);
    const job = response.body as unknown as JobView;
    if (!response.ok || job.status !== JobStatus.paid) return ui.setStatus('Job is not paid yet');
    completed = true;
    const ready = await waitForLinks(api, job, pollMs, pollAttempts);
    if (!ready) {
      completed = false;
      bridge.send(WebToHost.error, {
        code: ErrorCode.artifacts_unavailable,
        message: 'Download links are not available yet',
        fatal: false,
      });
      return ui.setStatus('Links not available yet');
    }
    artifacts = ready;
    await helloReceived;
    bridge.send(WebToHost.jobCompleted, { jobId: id, orderCode: job.orderCode, artifacts });
    bridge.send(WebToHost.stepChanged, { step: Step.done, title: 'Done' });
    ui.setStatus(`Completed, order ${job.orderCode}`);
    if (doneScreen === DoneScreen.none) return void bridge.send(WebToHost.close, {});
    const main = artifacts.find((a) => a.code === MAIN_ARTIFACT_CODE) ?? artifacts[0];
    ui.renderDone(
      doneScreen === DoneScreen.photo
        ? { ...(main ? { image: main.url } : {}), backToApp: true }
        : { files: artifacts.map((a) => ({ filename: a.filename, url: a.url })), backToApp: true },
    );
    ui.el(Ids.backToApp).addEventListener('click', () => bridge.send(WebToHost.close, {}));
  }

  /** Continue a job. As on the real page, the user still has to press the order button. */
  async function resume(id: string): Promise<void> {
    const response = await api(`/api/jobs/${id}`);
    const job = response.body as unknown as JobView;
    // Another partner's job, and an app's job that nobody paid, are unknown here.
    const known =
      response.ok && job.partnerId === route.partnerId && (job.surface === 'web' || job.status === JobStatus.paid);
    if (!known) {
      jobId = undefined;
      ui.setStatus(`Job not found: ${id}`);
      bridge.send(WebToHost.error, { code: ErrorCode.job_not_found, message: `Unknown job ${id}`, fatal: true });
      return;
    }
    ui.setJobId(id);
    if (job.status === JobStatus.paid) return completeJob();
    if (job.status === JobStatus.created) await processJob();
    // The website may unlock it later (an approval).
    if (job.payment) await watch(id);
  }

  async function checkCamera(): Promise<void> {
    try {
      const media = win.navigator?.mediaDevices;
      if (!media) throw new Error('unavailable');
      const stream = await media.getUserMedia({ video: true });
      for (const track of stream.getTracks()) track.stop();
      ui.setStatus('Camera: allowed');
    } catch (error) {
      ui.setStatus(`Camera: blocked (${(error as Error).name})`);
    }
  }

  function wire(): void {
    const on = (id: string, action: () => unknown) => ui.el(id).addEventListener('click', () => void guarded(action));
    on(Ids.create, createJob);
    on(Ids.process, processJob);
    if (payment === WebPayment.partner) on(Ids.purchase, requestPurchase);
    else {
      on(Ids.payTest, () => pay('paid'));
      on(Ids.payDeclined, () => pay('declined'));
    }
    on(Ids.complete, completeJob);
    on(Ids.completeAgain, completeJob);
    on(Ids.checkCamera, checkCamera);
    const stepButtons = [
      [Ids.stepCapture, Step.capture],
      [Ids.stepProcessing, Step.processing],
      [Ids.stepPayment, Step.payment],
      [Ids.stepDone, Step.done],
    ] as const;
    for (const [id, step] of stepButtons) on(id, () => bridge.send(WebToHost.stepChanged, { step, title: step }));
    ui.el<HTMLInputElement>(Ids.canGoBack).addEventListener('change', (event) => {
      bridge.send(WebToHost.canGoBack, { canGoBack: (event.target as HTMLInputElement).checked });
    });
    on(Ids.close, () => bridge.send(WebToHost.close, {}));
    on(Ids.fatal, () =>
      bridge.send(WebToHost.error, {
        code: ErrorCode.unsupported_protocol,
        message: 'Fatal error from the page',
        fatal: true,
      }),
    );
    on(Ids.nonFatal, () =>
      bridge.send(WebToHost.error, {
        code: ErrorCode.processing_failed,
        message: 'Non-fatal error from the page',
        fatal: false,
      }),
    );
    // In a window over the site, the site never sees an Esc pressed in here.
    options.document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented && display === WebDisplay.modal) {
        bridge.send(WebToHost.close, {});
      }
    });
  }

  /** Stay closed for this load: tell the website why and show our own screen. */
  function refuse(reason: RefusedReason, onTryAgain?: () => void): void {
    transport.refuse(reason);
    ui.logMessage('out', 'refused', { reason });
    const text = {
      [RefusedReason.origin_not_allowed]: Labels.siteNotAllowed,
      [RefusedReason.embed_unavailable]: Labels.unavailableOnSite,
      [RefusedReason.verification_failed]: Labels.notVerified,
    }[reason];
    ui.showRefused(text);
    if (!onTryAgain) return;
    const button = ui.el<HTMLButtonElement>(Ids.tryAgain);
    button.hidden = false;
    button.addEventListener('click', onTryAgain);
  }

  function reload(state: string): void {
    win.name = state;
    win.location.reload();
  }

  async function start(): Promise<void> {
    const headers: Record<string, string> = win.name === Verification.verified ? { [VERIFIED_HEADER]: '1' } : {};
    const [origin, response] = await Promise.all([
      transport.connected,
      api(`/api/v1/embed/partners/${route.partnerId}`, { method: 'GET', headers }).catch(() => null),
    ]);
    if (origin === null) return ui.showNoHost();
    if (response && errorCodeOf(response.body) === 'verification_failed') {
      // As the real page: one silent reload, then the screen with "Try again", which here passes.
      if (win.name !== Verification.retried) return reload(Verification.retried);
      return refuse(RefusedReason.verification_failed, () => reload(Verification.verified));
    }
    const config = response?.ok ? (response.body as unknown as WebConfig) : null;
    if (!config?.web) return refuse(RefusedReason.embed_unavailable);
    const gate = checkParentOrigin({
      origin,
      ancestorOrigins: readAncestorOrigins(options.window),
      allowedOrigins: config.web.allowed_origins,
    });
    if (!gate.ok) return refuse(gate.reason);

    payment = config.web.payment;
    doneScreen = config.done_screen ?? DoneScreen.all;
    bridge = transport.accept({
      onMessage: onHostMessage,
      onInvalid: (failure, raw) => {
        ui.logMessage('in', 'invalid', { error: failure.error, raw });
        if (!failure.replyExpected) return;
        bridge.send(
          WebToHost.error,
          { code: ErrorCode.invalid_message, message: failure.error, fatal: false },
          failure.id ? { replyTo: failure.id } : {},
        );
      },
      onSent: (json) => {
        const sent = JSON.parse(json) as { type: string; payload: unknown };
        ui.logMessage('out', sent.type, sent.payload);
      },
    });
    ui.showPage(payment);
    wire();
    ui.setStatus('Waiting for the host…');
    bridge.send(WebToHost.hello, {
      protocolVersion: PROTOCOL_VERSION,
      page: { partnerId: route.partnerId, ...(route.jobId ? { jobId: route.jobId } : {}) },
      payment,
    });
    await helloReceived;
    ui.setStatus('Connected to the host');
    if (route.jobId) await resume(route.jobId);
  }

  void guarded(start);
}
