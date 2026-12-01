import {
  DoneScreen,
  HostToWeb,
  ErrorCode,
  PROTOCOL_VERSION,
  Platform,
  PurchaseStatus,
  Step,
  TrustMode,
  WebToHost,
  parseHostCopy,
  statisticsAllowed,
  storeBindingFor,
  type Artifact,
  type Consent,
  type HostToWebMessage,
  type HostToWebPayload,
  type ProductPrices,
  type StoreProductIds,
} from '@snap4id-sdk/embed-protocol';
import { createPageBridge, type PageBridge } from '@snap4id-sdk/embed-protocol/page';
import { buildUi, Ids, type Ui } from './ui';

export const PRODUCT_ID = 'dev.snap4id.test.photo';
const JobStatus = { processed: 'processed', payment: 'payment', paid: 'paid' } as const;
const MAIN_ARTIFACT_CODE = 'photo-main';
const DEFAULT_POLL_MS = 500;
const DEFAULT_POLL_ATTEMPTS = 120;

export interface PageOptions {
  window: object;
  document: Document;
  fetch: typeof fetch;
  pathname: string;
  search: string;
  pollMs?: number;
  pollAttempts?: number;
}

interface JobView {
  jobId: string;
  status: string;
  orderCode: string;
  expiresAt?: string;
  artifacts: Partial<Artifact>[];
}

/** The embed config subset the page needs: the trust mode and the partner's store product per platform. */
interface EmbedConfig {
  trust_mode: TrustMode;
  products?: Partial<Record<Platform, string>>;
}

type ApiBody = Record<string, unknown>;

/** The error code of an API error body: `{ error: { code } }` (or a bare string). */
function errorCodeOf(body: ApiBody): string | undefined {
  const error = body.error;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') return (error as { code?: string }).code;
  return undefined;
}

interface LaunchRoute {
  partnerId: string;
  jobId?: string;
}

const EMBED_PATH = /^\/embed\/([\w-]+)(?:\/job\/([\w-]+))?\/?$/;

export function parseLaunchRoute(pathname: string): LaunchRoute {
  const match = EMBED_PATH.exec(pathname);
  if (!match) return { partnerId: 'unknown' };
  return { partnerId: match[1] as string, ...(match[2] ? { jobId: match[2] } : {}) };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Wire the page: bridge, controls, resume and auto modes. Returns once wired (flows continue in the background). */
export function startPage(options: PageOptions): void {
  const ui: Ui = buildUi(options.document);
  const route = parseLaunchRoute(options.pathname);
  const auto = new URLSearchParams(options.search).get('auto') === '1';
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  const pollAttempts = options.pollAttempts ?? DEFAULT_POLL_ATTEMPTS;

  let jobId: string | undefined = route.jobId;
  let doneScreen: HostToWebPayload<typeof HostToWeb.hello>['doneScreen'] = DoneScreen.all;
  let artifacts: Artifact[] = [];
  let platform: Platform = Platform.test;
  let trustMode: TrustMode | undefined;
  /** The product per store named in the hello (from the embed config). */
  let productIds: StoreProductIds = {};
  /** The host's prices (its price result). */
  let prices: ProductPrices = {};
  /** Every payment ref issued for the open job: results for older refs are still accepted. */
  const issuedRefs = new Set<string>();
  /** Refs whose result is being (or has been) processed, so a repeated result does nothing twice. */
  const handledRefs = new Set<string>();
  let resolveHello: () => void = () => undefined;
  const helloReceived = new Promise<void>((resolve) => {
    resolveHello = resolve;
  });

  const bridge: PageBridge = createPageBridge({
    window: options.window,
    onMessage: onHostMessage,
    onInvalid: (result, raw) => ui.logMessage('in', 'invalid', { error: result.error, raw }),
    onSent: (json) => {
      const sent = JSON.parse(json) as { type: string; payload: unknown };
      ui.logMessage('out', sent.type, sent.payload);
    },
  });

  async function api(path: string, init?: { method: string; body?: unknown }) {
    const response = await options.fetch(path, {
      method: init?.method ?? 'GET',
      headers: { 'content-type': 'application/json' },
      ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const body = (await response.json().catch(() => ({}))) as ApiBody;
    return { status: response.status, ok: response.ok, body };
  }

  function requireJob(): string | null {
    if (jobId) return jobId;
    ui.setStatus('Create a job first');
    return null;
  }

  function onHostMessage(message: HostToWebMessage): void {
    ui.logMessage('in', message.type, message.payload);
    if (message.type === HostToWeb.hello) {
      doneScreen = message.payload.doneScreen ?? DoneScreen.all;
      platform = message.payload.platform;
      showConsent(message.payload.consent);
      showHostOverrides(message.payload);
      showPrice();
      resolveHello();
    } else if (message.type === HostToWeb.priceResult) {
      prices = message.payload.products;
      showPrice();
    } else if (message.type === HostToWeb.purchaseResult) {
      void guarded(() => onPurchaseResult(message.payload));
    } else if (message.type === HostToWeb.back) {
      ui.setStatus('Host asked to go back');
    } else if (message.type === HostToWeb.consentChanged) {
      showConsent(message.payload.consent);
    } else {
      ui.setStatus(`Host error ${message.payload.code}: ${message.payload.message}`);
    }
  }

  /** Statistics shown on only when the host explicitly granted it; marketing is always off in embed mode. */
  /**
   * Echo of the host overrides for the test host flows: the theme keys with their values and the copy ids
   * the real page would accept, with their texts (as text). The fake page applies neither.
   */
  function showHostOverrides(hello: HostToWebPayload<typeof HostToWeb.hello>): void {
    const theme = Object.entries(hello.theme ?? {}).map(([key, value]) => `${key}=${value}`);
    const { copy, issues } = parseHostCopy(hello.copy);
    const texts = Object.entries(copy).map(
      ([id, locales]) =>
        `${id}: ${Object.entries(locales ?? {})
          .map(([l, t]) => `${l} "${t}"`)
          .join(', ')}`,
    );
    const parts = [
      `Host theme: ${theme.length > 0 ? theme.join(', ') : 'none'}`,
      `Host copy: ${texts.length > 0 ? texts.join('; ') : 'none'}`,
      ...(issues.length > 0 ? [`dropped: ${issues.map((i) => `${i.id ?? 'copy'} ${i.code}`).join(', ')}`] : []),
    ];
    ui.setHostOverrides(parts.join(' · '));
  }

  /**
   * The price of the product named for the host's platform (any named one on `test`, where the device store is not
   * known), as the real page shows it on its Order button; none ⇒ no price.
   */
  function showPrice(): void {
    const named = platform === Platform.test ? Object.values(productIds) : [productIds[platform]];
    const price = named.map((id) => (id ? prices[id] : undefined)).find((p) => p !== undefined);
    ui.setPrice(price ? `Price: ${price.display_price}` : 'Price: none');
  }

  function showConsent(consent?: Consent): void {
    ui.setConsent(`Consent: statistics ${statisticsAllowed(consent) ? 'on' : 'off'}, marketing off`);
  }

  async function guarded(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (error) {
      ui.setStatus(`Failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async function createJob(): Promise<void> {
    const response = await api('/api/jobs', { method: 'POST', body: { partnerId: route.partnerId } });
    if (!response.ok) throw new Error(`create job: ${response.status}`);
    jobId = response.body.jobId as string;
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

  async function requestPurchase(): Promise<void> {
    const id = requireJob();
    if (!id) return;
    bridge.send(WebToHost.stepChanged, { step: Step.payment, title: 'Payment' });
    const response = await api(`/api/jobs/${id}/payment-start`, { method: 'POST', body: { data: { platform } } });
    const data = (response.body.payment as { data?: { payment_ref?: string } } | undefined)?.data;
    if (!response.ok || !data?.payment_ref) {
      ui.setStatus(`Payment start failed: ${errorCodeOf(response.body) ?? response.status}`);
      return;
    }
    const paymentRef = data.payment_ref;
    issuedRefs.add(paymentRef);
    bridge.send(WebToHost.purchaseRequest, {
      jobId: id,
      productId: PRODUCT_ID,
      paymentRef,
      storeBinding: storeBindingFor(paymentRef),
    });
    ui.setStatus('Purchase requested');
  }

  /** Verifier trust: the page hands the receipt to the purchase verifier stand-in. True when the job is paid. */
  async function verifyReceipt(payload: HostToWebPayload<typeof HostToWeb.purchaseResult>): Promise<boolean> {
    if (!payload.receipt) {
      bridge.send(WebToHost.error, {
        code: ErrorCode.unlock_rejected,
        message: 'Purchase succeeded without a receipt',
        fatal: false,
      });
      return false;
    }
    const response = await api('/verifier/v1/receipts', {
      method: 'POST',
      body: {
        partner_id: route.partnerId,
        job_id: payload.jobId,
        payment_ref: payload.paymentRef,
        receipt: payload.receipt,
        ...(payload.price ? { price: payload.price } : {}),
      },
    });
    if (response.ok) return true;
    const code = errorCodeOf(response.body);
    if (response.status === 409 && code === 'already_paid') {
      bridge.send(WebToHost.error, {
        code: ErrorCode.duplicate_purchase,
        paymentRef: payload.paymentRef,
        message: 'The job was already paid with another transaction',
        fatal: false,
      });
    } else {
      bridge.send(WebToHost.error, {
        code: ErrorCode.unlock_rejected,
        message: `Verifier rejected the receipt: ${code ?? response.status}`,
        fatal: false,
      });
    }
    return false;
  }

  /** Backend trust: the partner's backend unlocks; poll until the job reads paid. */
  async function waitUntilPaid(id: string): Promise<boolean> {
    for (let attempt = 0; attempt < pollAttempts; attempt++) {
      const response = await api(`/api/jobs/${id}/payment-complete`, { method: 'POST', body: {} });
      if (response.ok) return true;
      await sleep(pollMs);
    }
    return false;
  }

  async function onPurchaseResult(payload: HostToWebPayload<typeof HostToWeb.purchaseResult>): Promise<void> {
    // Accepted with or without `replyTo` (recovery results are unsolicited), keyed on the result's own ref.
    if (jobId && payload.jobId !== jobId) {
      ui.setStatus(`Ignored purchase result for another job ${payload.jobId}`);
      return;
    }
    jobId = payload.jobId;
    ui.setJobId(jobId);
    if (payload.status !== PurchaseStatus.succeeded) {
      ui.setStatus(`Purchase ${payload.status}${payload.reason ? `: ${payload.reason}` : ''}`);
      return;
    }
    if (handledRefs.has(payload.paymentRef)) return;
    handledRefs.add(payload.paymentRef);
    ui.setStatus('Confirming payment…');
    const paid = trustMode === TrustMode.backend ? await waitUntilPaid(payload.jobId) : await verifyReceipt(payload);
    if (!paid) {
      ui.setStatus('Payment not confirmed');
      return;
    }
    ui.setStatus('Paid');
    if (auto || route.jobId) await completeJob();
    else ui.setStatus('Paid. Tap Complete');
  }

  /** The deliverables, only once every one has a link and the job's expiry; polls the job until then. */
  async function waitForLinks(id: string, first: JobView): Promise<Artifact[] | null> {
    let job = first;
    for (let attempt = 0; attempt < pollAttempts; attempt++) {
      const list = job.artifacts ?? [];
      const expiresAt = job.expiresAt;
      const complete =
        list.length > 0 && list.every((a) => a.url && a.expiresAt && (!expiresAt || a.expiresAt === expiresAt));
      if (complete) return list as Artifact[];
      await sleep(pollMs);
      const response = await api(`/api/jobs/${id}`);
      if (!response.ok) return null;
      job = response.body as unknown as JobView;
    }
    return null;
  }

  async function completeJob(): Promise<void> {
    const id = requireJob();
    if (!id) return;
    const response = await api(`/api/jobs/${id}`);
    const job = response.body as unknown as JobView;
    if (!response.ok || job.status !== JobStatus.paid) {
      ui.setStatus('Job is not paid yet');
      return;
    }
    const ready = await waitForLinks(id, job);
    if (!ready) {
      bridge.send(WebToHost.error, {
        code: ErrorCode.artifacts_unavailable,
        message: 'Download links are not available yet',
        fatal: false,
      });
      ui.setStatus('Links not available yet');
      return;
    }
    artifacts = ready;
    await helloReceived;
    bridge.send(WebToHost.jobCompleted, { jobId: id, orderCode: job.orderCode, artifacts });
    bridge.send(WebToHost.stepChanged, { step: Step.done, title: 'Done' });
    ui.setStatus(`Completed, order ${job.orderCode}`);
    if (doneScreen === DoneScreen.none) {
      bridge.send(WebToHost.close, {});
      return;
    }
    const main = artifacts.find((a) => a.code === MAIN_ARTIFACT_CODE) ?? artifacts[0];
    ui.renderDone(
      doneScreen === DoneScreen.photo
        ? { ...(main ? { image: main.url } : {}), backToApp: true }
        : { files: artifacts.map((a) => ({ filename: a.filename, url: a.url })), backToApp: true },
    );
    ui.el(Ids.backToApp).addEventListener('click', () => bridge.send(WebToHost.close, {}));
  }

  async function resume(id: string): Promise<void> {
    const response = await api(`/api/jobs/${id}`);
    if (!response.ok) {
      ui.setStatus(`Job not found: ${id}`);
      bridge.send(WebToHost.error, { code: ErrorCode.job_not_found, message: `Unknown job ${id}`, fatal: true });
      return;
    }
    ui.setJobId(id);
    const job = response.body as unknown as JobView;
    if (job.status === JobStatus.paid) {
      await completeJob();
      return;
    }
    if (job.status !== JobStatus.processed && job.status !== JobStatus.payment) await processJob();
    await requestPurchase();
  }

  async function runAuto(): Promise<void> {
    await createJob();
    await processJob();
    await requestPurchase();
  }

  const on = (id: string, action: () => unknown) =>
    ui.el(id).addEventListener('click', () => void guarded(async () => action()));
  on(Ids.create, createJob);
  on(Ids.process, processJob);
  on(Ids.purchase, requestPurchase);
  on(Ids.complete, completeJob);
  on(Ids.completeAgain, completeJob);
  const stepButtons = [
    [Ids.stepCapture, Step.capture],
    [Ids.stepProcessing, Step.processing],
    [Ids.stepPayment, Step.payment],
    [Ids.stepDone, Step.done],
  ] as const;
  for (const [id, step] of stepButtons) on(id, () => bridge.send(WebToHost.stepChanged, { step, title: step }));
  const saveOrShare = (type: typeof WebToHost.artifactSave | typeof WebToHost.artifactShare) => () => {
    const id = requireJob();
    if (id) bridge.send(type, { jobId: id, code: artifacts[0]?.code ?? MAIN_ARTIFACT_CODE });
  };
  on(Ids.save, saveOrShare(WebToHost.artifactSave));
  on(Ids.share, saveOrShare(WebToHost.artifactShare));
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

  if (!bridge.available) {
    ui.showNoHost();
    return;
  }
  async function start(): Promise<void> {
    const response = await api(`/api/v1/embed/partners/${route.partnerId}`).catch(() => null);
    const config = response?.ok ? (response.body as unknown as EmbedConfig) : null;
    trustMode = config?.trust_mode;
    const { ios, android } = config?.products ?? {};
    productIds = { ...(ios ? { ios } : {}), ...(android ? { android } : {}) };
    // Always answer with a hello; without trustMode the embed config is unavailable. With the config the page names
    // its product per store; the host answers with its store price (price.result).
    bridge.send(WebToHost.hello, {
      protocolVersion: PROTOCOL_VERSION,
      page: { partnerId: route.partnerId, ...(route.jobId ? { jobId: route.jobId } : {}) },
      ...(trustMode ? { trustMode } : {}),
      ...(trustMode && (ios || android) ? { productIds } : {}),
    });
    if (!trustMode) {
      bridge.send(WebToHost.error, {
        code: ErrorCode.embed_unavailable,
        message: `No embed config for ${route.partnerId}`,
        fatal: true,
      });
      ui.showUnavailable();
      return;
    }
    ui.setStatus('Waiting for the host…');
    await helloReceived;
    ui.setStatus('Connected to the host');
    if (route.jobId) await resume(route.jobId);
    else if (auto) await runAuto();
  }

  void guarded(start);
}
