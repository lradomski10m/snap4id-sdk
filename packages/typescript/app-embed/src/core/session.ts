import {
  createHostToWeb,
  ErrorCode,
  HostToWeb,
  isCompatibleProtocol,
  parseWebToHost,
  Platform,
  ProductPriceSchema,
  PROTOCOL_VERSION,
  WebToHost,
  type Consent,
  type HostHello,
  type ProductPrices,
  type StoreProductIds,
  type HostToWebPayload,
  type HostToWebType,
  type PurchaseResult,
  type WebToHostMessage,
  type TrustMode,
  type WebToHostPayload,
} from '@snap4id-sdk/embed-protocol';
import { LogNote, type BridgeLog } from './bridge-log';
import type { DeliveryService } from './delivery';
import { Emitter } from './emitter';
import { DeliveryOutcome } from './events';
import { ArtifactAction, ArtifactRequestOutcome, type ArtifactService, type CompletionLinks } from './artifacts';
import type { JobsRepo } from './jobs-repo';
import { JobStatus, PurchasePortKind, PurchaseState, type JobPlace } from './models';
import { BackAction, backAction } from './navigation';
import type { DevHooks, FlowProps } from './config';
import { componentError, ComponentErrorCode, type ComponentError } from './errors';
import { originOf } from './origin';
import { lifecycleTrace, TraceAction } from './trace';
import type { AppInfo, BridgeSender, PurchaseProvider } from './ports';
import type { PurchaseService } from './purchases';
import type { PurchasesRepo } from './purchases-repo';

/**
 * Per-session configuration from the client config and the flow props (`Snap4IdClient.sessionConfig`): what `hello`
 * carries and which trust mode the host asserts.
 */
export interface SessionConfig extends FlowProps {
  capabilities: { save?: boolean; share?: boolean };
  /** Own setup: `onVerifyPurchase` present => `backend`, else `verifier`. */
  trustSetup: TrustMode;
}

export type PageError = WebToHostPayload<typeof WebToHost.error>;

/**
 * The page's latest error, scoped to the job it belongs to (the job the page was on when it reported it). It is
 * cleared when it no longer describes what the user sees: the page moves to another job (a retake after a failed job,
 * a new purchase request, a completion), a new page load says `hello`, or its job becomes paid / delivered. A new
 * session (a new flow) starts without one. `duplicate_purchase` is a refund report (`onError`), not a page state.
 */
export interface SessionPageError {
  code: PageError['code'];
  fatal: boolean;
  /** The job the error belongs to; absent when the page had not named a job yet. */
  jobId?: string;
}

/** What the host header and back handling need. */
export interface SessionState {
  /** The job this page is working on, once known. */
  jobId?: string;
  step?: WebToHostPayload<typeof WebToHost.stepChanged>['step'];
  title?: string | undefined;
  canGoBack: boolean;
  /** The page's current error for `jobId`, while it still applies (see `SessionPageError`). */
  error?: SessionPageError;
}

/**
 * Problems the host reports in its own UI, never over the bridge (1.0 has no host save / share error code).
 * `trust_mode_mismatch`: the page's `hello.trustMode` (the partner's embed config) differs from the host's setup.
 */
export const HostIssueCode = {
  saveFailed: 'save_failed',
  shareFailed: 'share_failed',
  trustModeMismatch: 'trust_mode_mismatch',
} as const;
export type HostIssueCode = (typeof HostIssueCode)[keyof typeof HostIssueCode];

export interface HostIssue {
  code: HostIssueCode;
  fatal: boolean;
  message: string;
}

/** An error the session shows: from the page, or the host's own. */
export type SessionError = PageError | HostIssue;

/** Why the flow closes (`onClose`): the page closed, a fatal error, or Android back with no page history. */
export const CloseReason = { page: 'page', fatal: 'fatal', back: 'back' } as const;
export type CloseReason = (typeof CloseReason)[keyof typeof CloseReason];

export interface SessionEvents extends Record<string, unknown> {
  state: SessionState;
  /** Close the Snap4ID screen and return Home. Recorded jobs are kept. */
  close: { reason: CloseReason };
  /** An error to show: from the page, or the host's own (save / share, trust mode). `fatal` ones are followed by `close`. */
  error: SessionError;
}

/** Services a session uses; provided by Snap4IdClient. */
export interface SessionContext {
  jobs: JobsRepo;
  purchases: PurchasesRepo;
  bridgeLog: BridgeLog;
  delivery: DeliveryService;
  purchaseService: PurchaseService;
  artifactService: ArtifactService;
  /** The links of each job's last completion (temporary copies for save / share). */
  completionLinks: CompletionLinks;
  /** The port new purchases run on (its kind decides `hello.platform`; its prices answer the price result). */
  provider: PurchaseProvider | undefined;
  app: AppInfo;
  /** Development hooks (`beforeCompletion`), already filtered to development builds by the client. */
  devHooks?: DevHooks;
  /** The app's `onError`. */
  reportError(error: ComponentError): void;
}

/** `hello.platform`: `test` while a fake store makes the receipts, else the device platform. */
export function helloPlatform(
  provider: Pick<PurchaseProvider, 'kind'> | undefined,
  app: AppInfo,
): HostHello['platform'] {
  return provider?.kind === PurchasePortKind.fake || app.testStore === true ? Platform.test : app.platform;
}

/** Only a statistics value the app set is sent, never marketing; null when none (no consent). */
export function consentToSend(consent: Consent): Consent | null {
  return typeof consent.statistics === 'boolean' ? { statistics: consent.statistics } : null;
}

export interface SessionOptions {
  sender: BridgeSender;
  /** Only messages whose source URL has this origin are accepted. */
  allowedOrigin: string;
  /** Origin and partner stored on jobs this session records. */
  place: JobPlace;
  /** Per-session configuration. */
  config: SessionConfig;
  /** Which of Save / Share the device supports (default both); `hello.capabilities` = enabled and supported. */
  supported?: { save: boolean; share: boolean };
}

/**
 * One Snap4ID WebView session: validates, logs and answers the page's bridge messages.
 * The UI feeds raw strings to `receive`, calls `back()` on Android back, and listens to `events`.
 */
let sessionSeq = 0;

export class HostSession {
  readonly events = new Emitter<SessionEvents>();
  /** Process-unique id of this session (lifecycle trace). */
  readonly id = ++sessionSeq;
  private current: SessionState = { canGoBack: false };
  /** Every job this session worked on (the client reopens those left with an unconfirmed purchase on dispose). */
  private readonly touched = new Set<string>();
  private readonly stopJobs: () => void;
  private disposed = false;
  private handshaken = false;
  /** Latest consent given to this session (the flow's prop); wins over the construction-time config. */
  private consentNow: Consent | undefined;
  private readonly allowedOrigin: string;

  constructor(
    private readonly ctx: SessionContext,
    private readonly options: SessionOptions,
    private readonly onDispose: () => void = () => undefined,
  ) {
    this.allowedOrigin = originOf(options.allowedOrigin) ?? options.allowedOrigin.toLowerCase();
    // An error of a job that became paid / delivered (unlock evidence, from any path) no longer applies.
    this.stopJobs = ctx.jobs.subscribe((jobs) => {
      const errorJob = this.current.error?.jobId;
      if (!errorJob) return;
      const status = jobs.find((job) => job.jobId === errorJob)?.status;
      if (status === JobStatus.paid || status === JobStatus.delivered) this.clearError();
    });
  }

  get state(): SessionState {
    return this.current;
  }

  /** The jobs this session worked on. */
  get jobIds(): string[] {
    return [...this.touched];
  }

  /** Handles one raw message from the page; `sourceUrl` is the URL of the page that sent it. Never throws. */
  async receive(raw: string, sourceUrl: string): Promise<void> {
    const parsed = parseWebToHost(raw);
    const type = parsed.ok ? parsed.message.type : (parsed.type ?? '?');
    const payload = parsed.ok ? parsed.message.payload : raw;
    if (originOf(sourceUrl) !== this.allowedOrigin) {
      await this.ctx.bridgeLog.append({ direction: 'in', type, ok: false, note: LogNote.rejectedOrigin, payload });
      return;
    }
    if (!parsed.ok) {
      await this.ctx.bridgeLog.append({
        direction: 'in',
        type,
        ok: false,
        note: LogNote.invalid(parsed.error),
        payload,
      });
      if (parsed.replyExpected) {
        await this.send(
          HostToWeb.error,
          { code: ErrorCode.invalid_message, message: parsed.error, fatal: false },
          parsed.id,
        );
      }
      return;
    }
    const seq = await this.ctx.bridgeLog.append({ direction: 'in', type, ok: true, payload });
    try {
      const note = await this.handle(parsed.message);
      if (note) await this.ctx.bridgeLog.annotate(seq, note);
    } catch (error) {
      await this.ctx.bridgeLog.annotate(seq, `handler failed: ${error instanceof Error ? error.message : error}`);
    }
  }

  /** Android back: forwards `back` while the page can go back; otherwise the UI closes the screen. */
  async back(): Promise<BackAction> {
    const action = backAction(this.current.canGoBack);
    if (action === BackAction.forward) await this.send(HostToWeb.back, {});
    return action;
  }

  /**
   * Consent changed: before the page's `hello` the latest value only goes into the reply; afterwards it is
   * sent as a consent-changed message with the fields set. The flow calls it when its consent prop changes.
   */
  async notifyConsent(consent: Consent): Promise<void> {
    this.consentNow = consent;
    if (!this.handshaken) return;
    await this.send(HostToWeb.consentChanged, { consent: consentToSend(consent) ?? {} });
  }

  /** Sends an unsolicited purchase.result (no `replyTo`): a pending purchase resolved, or a resumed job. */
  async notifyPurchase(result: PurchaseResult): Promise<void> {
    await this.send(HostToWeb.purchaseResult, result);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopJobs();
    this.onDispose();
  }

  /** An error for the UI (`events`) and, unless reported elsewhere, the app's `onError`. */
  private raise(error: SessionError, report = true): void {
    this.events.emit('error', error);
    if (!report) return;
    const { jobId } = this.current;
    const { paymentRef } = error as { paymentRef?: string };
    this.ctx.reportError({
      code: error.code,
      fatal: error.fatal,
      ...(error.message === undefined ? {} : { message: error.message }),
      ...(paymentRef ? { paymentRef } : {}),
      ...(jobId ? { jobId } : {}),
    });
  }

  private setState(change: Partial<SessionState>): void {
    this.current = { ...this.current, ...change };
    this.events.emit('state', this.current);
  }

  private trackJob(jobId: string): void {
    this.touched.add(jobId);
    const before = this.current.jobId;
    if (before === jobId) return;
    // The page moved on (a retake after a failed job, another job): the old job's error no longer applies.
    this.clearError();
    if (lifecycleTrace.enabled) {
      lifecycleTrace.emit({ action: TraceAction.sessionJob, session: this.id, before: before ?? null, after: jobId });
    }
    this.setState({ jobId });
  }

  /** Records the page's error for the job it is on (traced). */
  private setError(error: SessionPageError): void {
    const before = this.current.error?.jobId ?? null;
    if (lifecycleTrace.enabled) {
      lifecycleTrace.emit({
        action: TraceAction.pageError,
        session: this.id,
        ...(error.jobId ? { jobId: error.jobId } : {}),
        before,
        after: error.jobId ?? '',
      });
    }
    this.setState({ error });
  }

  /** Drops the page error, if any (traced). */
  private clearError(): void {
    const error = this.current.error;
    if (!error) return;
    if (lifecycleTrace.enabled) {
      lifecycleTrace.emit({
        action: TraceAction.pageError,
        session: this.id,
        ...(error.jobId ? { jobId: error.jobId } : {}),
        before: error.jobId ?? '',
        after: null,
      });
    }
    const { error: _dropped, ...rest } = this.current;
    this.current = rest;
    this.events.emit('state', this.current);
  }

  /** Returns a note for the log entry of this message, if any. */
  private async handle(message: WebToHostMessage): Promise<string | undefined> {
    switch (message.type) {
      case WebToHost.hello:
        return this.onHello(message.id, message.payload);
      case WebToHost.jobCreated:
        this.trackJob(message.payload.jobId);
        await this.ctx.jobs.ensure(message.payload.jobId, this.options.place);
        await this.reopenIfFailed(message.payload.jobId);
        return undefined;
      case WebToHost.purchaseRequest:
        return this.onPurchaseRequest(message.id, message.payload);
      case WebToHost.jobCompleted:
        return this.onJobCompleted(message.payload);
      case WebToHost.artifactSave:
      case WebToHost.artifactShare:
        return this.onArtifact(message.type, message.payload);
      case WebToHost.canGoBack:
        this.setState({ canGoBack: message.payload.canGoBack });
        return undefined;
      case WebToHost.stepChanged:
        this.setState({ step: message.payload.step, title: message.payload.title });
        return undefined;
      case WebToHost.close:
        this.events.emit('close', { reason: CloseReason.page });
        return undefined;
      case WebToHost.error:
        return this.onError(message.payload);
    }
  }

  private async onHello(id: string, payload: WebToHostPayload<typeof WebToHost.hello>): Promise<string | undefined> {
    if (!isCompatibleProtocol(payload.protocolVersion)) {
      await this.send(
        HostToWeb.error,
        { code: ErrorCode.unsupported_protocol, fatal: true, message: `page protocol ${payload.protocolVersion}` },
        id,
      );
      this.raise({ code: ErrorCode.unsupported_protocol, fatal: true });
      this.events.emit('close', { reason: CloseReason.fatal });
      return `unsupported protocol ${payload.protocolVersion}`;
    }
    const { trustSetup } = this.options.config;
    // The partner's embed config decides the trust mode; a host set up for the other one must not go on. No
    // `trustMode` (embed config unavailable): nothing to compare, the page follows with `embed_unavailable`.
    if (payload.trustMode && payload.trustMode !== trustSetup) {
      const message = `page trust mode ${payload.trustMode}, host set up for ${trustSetup}`;
      this.raise({ code: HostIssueCode.trustModeMismatch, fatal: true, message });
      this.events.emit('close', { reason: CloseReason.fatal });
      return `${HostIssueCode.trustModeMismatch}: ${message}`;
    }
    // A new page load: whatever the previous load reported is not on screen any more.
    this.clearError();
    const { jobId } = payload.page;
    if (jobId) {
      this.trackJob(jobId);
      await this.reopenIfFailed(jobId);
    }
    this.handshaken = true;
    // The reply never waits for the store: the price follows in its own reply.
    await this.send(HostToWeb.hello, this.helloPayload(), id);
    const pricing = payload.productIds ? this.answerPrice(id, payload.productIds) : Promise.resolve();
    if (jobId) {
      // Recovery / reopen: a succeeded purchase of this job not yet confirmed is reported without being asked.
      const result = await this.ctx.purchaseService.resume(jobId);
      if (result) await this.send(HostToWeb.purchaseResult, result);
    }
    await pricing;
    return undefined;
  }

  /**
   * The page named its product per store (`hello.productIds`): reply the price result with the store price of the
   * id for this device's store; `{}` when there is none, reported to `onError` as the non-fatal `price_unavailable`
   * naming the id. Never throws.
   */
  private async answerPrice(helloId: string, productIds: StoreProductIds): Promise<void> {
    const { platform } = this.ctx.app;
    const productId = productIds[platform];
    let products: ProductPrices = {};
    let missing: string | undefined;
    if (!productId) {
      missing = `the page named no product for ${platform}`;
    } else {
      try {
        const price = await this.priceOf(productId);
        if (price) products = { [productId]: price };
        else missing = `no store price for ${productId} (${platform})`;
      } catch (error) {
        missing = `store price of ${productId} (${platform}) failed: ${error instanceof Error ? error.message : error}`;
      }
    }
    await this.send(HostToWeb.priceResult, { products }, helloId);
    if (missing) {
      try {
        this.ctx.reportError(componentError(ComponentErrorCode.price_unavailable, missing));
      } catch {
        // The app's error callback failed; nothing more to do.
      }
    }
  }

  /** The purchase port's price of the product; null = none; throws if invalid. */
  private async priceOf(productId: string): Promise<ProductPrices[string] | null> {
    const price = (await this.ctx.provider?.products?.([productId]))?.[productId];
    if (price === undefined) return null;
    const parsed = ProductPriceSchema.safeParse(price);
    if (!parsed.success) throw new Error(`invalid price: ${parsed.error.issues[0]?.message ?? 'price'}`);
    return parsed.data;
  }

  private helloPayload(): HostHello {
    const config = this.options.config;
    const consent = consentToSend(this.consentNow ?? config.consent ?? {});
    const capabilities = this.capabilities(config);
    const { doneScreen, theme, copy } = config;
    return {
      protocolVersion: PROTOCOL_VERSION,
      platform: helloPlatform(this.ctx.provider, this.ctx.app),
      appVersion: this.ctx.app.appVersion,
      ...(consent ? { consent } : {}),
      // Absent => the page hides Save / Share.
      ...(capabilities ? { capabilities } : {}),
      ...(doneScreen ? { doneScreen } : {}),
      // Host overrides of the partner theme and of whitelisted texts (merged and cleaned in sessionConfig).
      ...(theme ? { theme } : {}),
      ...(copy ? { copy } : {}),
    };
  }

  /** Each of Save / Share that is enabled and supported; none enabled => omitted. */
  private capabilities(config: SessionConfig): HostHello['capabilities'] | null {
    const enabled = config.capabilities;
    const supported = this.options.supported ?? { save: true, share: true };
    const result = {
      save: enabled.save === true && supported.save,
      share: enabled.share === true && supported.share,
    };
    return result.save || result.share ? result : null;
  }

  private async onPurchaseRequest(
    id: string,
    payload: WebToHostPayload<typeof WebToHost.purchaseRequest>,
  ): Promise<string | undefined> {
    this.trackJob(payload.jobId);
    // A purchase request: the user is past whatever went wrong on this job before.
    this.clearError();
    const { result } = await this.ctx.purchaseService.request(payload, this.options.place);
    if (!result) return 'simulated kill (debug)';
    await this.send(HostToWeb.purchaseResult, result, id);
    return undefined;
  }

  private async onJobCompleted(payload: WebToHostPayload<typeof WebToHost.jobCompleted>): Promise<string | undefined> {
    this.trackJob(payload.jobId);
    // The job is done: no earlier error of it applies (cleared before the delivery runs).
    this.clearError();
    if (this.ctx.devHooks?.beforeCompletion?.({ jobId: payload.jobId }) === 'drop') return LogNote.droppedDebug;
    // The latest links of the job, for save / share without the download helper.
    this.ctx.completionLinks.record(payload);
    const outcome = await this.ctx.delivery.deliver({ ...payload, place: this.options.place });
    return outcome === DeliveryOutcome.duplicate ? LogNote.duplicate : undefined;
  }

  private async onArtifact(
    type: typeof WebToHost.artifactSave | typeof WebToHost.artifactShare,
    { jobId, code }: WebToHostPayload<typeof WebToHost.artifactSave>,
  ): Promise<string | undefined> {
    const save = type === WebToHost.artifactSave;
    try {
      const outcome = await this.ctx.artifactService.perform(
        save ? ArtifactAction.save : ArtifactAction.share,
        jobId,
        code,
        this.options.config.capabilities,
      );
      return outcome === ArtifactRequestOutcome.ignored ? LogNote.capabilityDisabled : undefined;
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      const issue = save ? HostIssueCode.saveFailed : HostIssueCode.shareFailed;
      this.raise({ code: issue, message: text, fatal: false });
      return `failed: ${text}`;
    }
  }

  private async onError(payload: PageError): Promise<string | undefined> {
    // duplicate_purchase reaches `onError` from the purchase service, with the job and transaction it knows.
    this.raise(payload, payload.code !== ErrorCode.duplicate_purchase);
    if (payload.code !== ErrorCode.duplicate_purchase) {
      const { jobId } = this.current;
      this.setError({ code: payload.code, fatal: payload.fatal, ...(jobId ? { jobId } : {}) });
    }
    if (payload.code === ErrorCode.duplicate_purchase) {
      // Non-fatal; this host's purchase for the ref is consumed and finished, to be refunded. The app gets
      // the ref and, when this host bought it, the job and transaction to refund — reported before the
      // purchase is marked and finished, so a kill in between cannot lose the report.
      const { paymentRef } = payload;
      const handling = await this.ctx.purchaseService.reportDuplicate(paymentRef, payload.message);
      return `duplicate purchase ${paymentRef}: ${handling}`;
    }
    if (!payload.fatal) return undefined;
    const { jobId } = this.current;
    if (jobId) {
      await this.ctx.jobs.update(jobId, (job) =>
        job.status === JobStatus.delivered ? {} : { status: JobStatus.failed, lastError: payload.message },
      );
    }
    this.events.emit('close', { reason: CloseReason.fatal });
    return undefined;
  }

  /** A failed job opened again goes back to in progress, or paid when a finished purchase already unlocked it. */
  private async reopenIfFailed(jobId: string): Promise<void> {
    const job = await this.ctx.jobs.get(jobId);
    if (job?.status !== JobStatus.failed) return;
    const paid = (await this.ctx.purchases.forJob(jobId)).some(
      (p) => p.state === PurchaseState.succeeded && p.confirmed && !p.duplicate,
    );
    await this.ctx.jobs.update(jobId, () => ({ status: paid ? JobStatus.paid : JobStatus.inProgress }));
  }

  private async send<T extends HostToWebType>(type: T, payload: HostToWebPayload<T>, replyTo?: string): Promise<void> {
    if (this.disposed) return;
    let ok = true;
    let note: string | undefined;
    try {
      this.options.sender.send(createHostToWeb(type, payload, replyTo ? { replyTo } : {}));
    } catch (error) {
      ok = false;
      note = `send failed: ${error instanceof Error ? error.message : error}`;
    }
    await this.ctx.bridgeLog.append({ direction: 'out', type, ok, payload, ...(note ? { note } : {}) });
  }
}
