import { TrustMode, type HostCopy, type HostTheme } from '@snap4id-sdk/embed-protocol';
import { ArtifactService, CompletionLinks } from './artifacts';
import { BridgeLog } from './bridge-log';
import { DeliveryService, type OnCompleted } from './delivery';
import { DownloadsRepo } from './downloads-repo';
import { Emitter } from './emitter';
import { ConfigurationError, type ComponentError } from './errors';
import { BackgroundSource, DeliveryOutcome, ResumeReason, type HostEvents } from './events';
import { HostSession, type SessionConfig } from './session';
import { JobsRepo } from './jobs-repo';
import { launchFor, type Launch, type LaunchOptions } from './launch';
import {
  cleanCopy,
  mergeHostCopy,
  mergeHostTheme,
  type BridgeMessageEntry,
  type Completion,
  type DevHooks,
  type FlowProps,
} from './config';
import type {
  AppInfo,
  BridgeSender,
  Clock,
  FileStore,
  JsonStore,
  MediaPort,
  PushedPurchasePort,
  TrustPort,
  UnfinishedPurchase,
} from './ports';
import { providerFor, PurchaseService, type Providers, type PurchaseResult } from './purchases';
import { PurchasePortKind, type JobPlace, type PurchaseMode } from './models';
import { PurchasesRepo, isOpen } from './purchases-repo';
import { needsResume, recover as runRecovery, type RecoveryReport } from './recovery';
import { ResumeQueue } from './resume-queue';
import { DEFAULT_TIMEOUTS, type Timeouts } from './timeouts';
import { DownloadIncompleteError, DownloadOutcome, downloadArtifacts } from '../download/download-artifacts';

/**
 * Everything a client runs on, resolved from the app's `Snap4IdConfig` (`createSnap4IdClient` in the package root) or
 * built directly by tests on in-memory ports. Platform-free.
 */
export interface Snap4IdClientDeps {
  /** The partner new jobs are created for (`/embed/{partnerId}`). */
  partnerId: string;
  /** The Snap4ID origin new jobs are created on; a resumed job keeps the one it was created on. */
  origin: string;
  /** A development build: the origin policy also accepts local origins. */
  dev?: boolean;
  /** Extra HTTPS origins the origin policy accepts in every build (`Snap4IdConfig.trustedOrigins`, validated). */
  trustedOrigins?: readonly string[];
  /** Release builds also accept `http://127.0.0.1` / `http://10.0.2.2` (`Snap4IdConfig.allowLocalOrigins`, test-only). */
  allowLocalOrigins?: boolean;
  /** Holds the core's documents (jobs, purchases, downloads; bridge-log only with `persistBridgeLog`). May be shared with the FakeStore. */
  store: JsonStore;
  files: FileStore;
  media: MediaPort;
  /**
   * Purchase ports by mode; new purchases run on `providers[purchaseMode]`. Recovery lists every one given (a record
   * keeps the port it ran on, so its confirmation goes back there).
   */
  providers: Providers;
  purchaseMode: PurchaseMode;
  /** The app's `onVerifyPurchase` as a port (`trustPortFrom`): present => backend trust, absent => verifier trust. */
  trust?: TrustPort;
  clock: Clock;
  app: AppInfo;
  /**
   * Delivery: called for each completed job until it resolves, and not again once the delivery is recorded.
   * At least once: a kill after it resolved and before `delivered` was written calls it again on the next start, so it
   * must be idempotent (keyed by `jobId`). Nothing is downloaded unless it calls `client.downloadArtifacts(completion)`
   *.
   */
  onCompleted: OnCompleted;
  /** Overrides of the network bounds (tests use short ones); DEFAULT_TIMEOUTS otherwise. */
  timeouts?: Partial<Timeouts>;
  /**
   * The app's typed error callback. Receives, besides what sessions emit: `duplicate_purchase` with
   * the payment ref and, when known, job id and transaction id (for the refund); `orphan_purchase` from recovery.
   */
  onError?: (error: ComponentError) => void;
  /** The app's bridge observer (logs, redacted); never changes behaviour. */
  onBridgeMessage?: (entry: BridgeMessageEntry) => void;
  /**
   * Keep the (redacted) bridge log in `store` across restarts; default off: the log lives in memory for the process
   * and nothing about the bridge is written to the app's storage. A debugging aid (the test host's log screen).
   */
  persistBridgeLog?: boolean;
  /** Development hooks; the caller passes them only in development builds. */
  devHooks?: DevHooks;
  /** Client-level host overrides (`Snap4IdConfig.theme`, `copy`); a flow's props win. */
  theme?: HostTheme;
  copy?: HostCopy;
}

/** What `openSession` needs: the WebView's sender, the launch it loads, and the flow's per-session props. */
export interface OpenSessionOptions {
  sender: BridgeSender;
  launch: Pick<Launch, 'allowedOrigin' | 'origin' | 'partnerId'>;
  props?: FlowProps;
  /** Which of Save / Share the device supports (default both). */
  supported?: { save: boolean; share: boolean };
  /**
   * On dispose, reopen (`resumeQueue`) every job of the session that still needs its page — a succeeded purchase not
   * finished because no completion came while the page was open (closed early, or a page that lost track of the
   * job) — so the store purchase is finished in this process, not only after the next start. Default true;
   * `<Snap4IdResume>`'s hidden sessions pass false (their job is settled by the queue and the next recovery).
   */
  resumeLeftovers?: boolean;
}

/**
 * The component's React-Native-free core: repositories, purchase and delivery services, WebView sessions and
 * start-up recovery. One instance per app process (per app user namespace).
 */
export class Snap4IdClient {
  readonly events = new Emitter<HostEvents>();
  readonly jobs: JobsRepo;
  readonly purchases: PurchasesRepo;
  /** Local copies written by the opt-in download helper. */
  readonly downloads: DownloadsRepo;
  readonly bridgeLog: BridgeLog;
  /** Save / share of a job's files (helper copy, else a temporary copy of the job's last link). */
  readonly files: ArtifactService;
  /** The links of each job's last completion, in memory. */
  readonly completionLinks = new CompletionLinks();
  readonly purchaseService: PurchaseService;
  readonly delivery: DeliveryService;
  /**
   * Jobs to reopen at their resume URL (recovery, a purchase approved with no page open, expired links); a job leaves
   * when its delivery finished or `<Snap4IdResume>` settled it.
   */
  readonly resumeQueue = new ResumeQueue();
  private readonly sessions = new Set<HostSession>();
  private readonly stops: (() => void)[] = [];
  private readonly timeouts: Timeouts;

  constructor(private readonly deps: Snap4IdClientDeps) {
    this.jobs = new JobsRepo(deps.store, deps.clock);
    this.purchases = new PurchasesRepo(deps.store);
    this.downloads = new DownloadsRepo(deps.store);
    this.bridgeLog = new BridgeLog(deps.persistBridgeLog ? deps.store : undefined, deps.clock, deps.onBridgeMessage);
    this.files = new ArtifactService(this.downloads, deps.files, deps.media, this.completionLinks);
    const timeouts: Timeouts = { ...DEFAULT_TIMEOUTS, ...deps.timeouts };
    this.timeouts = timeouts;
    this.purchaseService = new PurchaseService({
      jobs: this.jobs,
      purchases: this.purchases,
      providers: deps.providers,
      purchaseMode: deps.purchaseMode,
      ...(deps.trust ? { trust: deps.trust } : {}),
      ...(deps.devHooks ? { devHooks: deps.devHooks } : {}),
      clock: deps.clock,
      events: this.events,
      timeouts,
      notifyPage: (result) => this.notifyPage(result),
      reportError: (error) => this.reportError(error),
    });
    this.delivery = new DeliveryService({
      jobs: this.jobs,
      events: this.events,
      confirm: (jobId) => this.purchaseService.confirmForJob(jobId),
      onCompleted: (completion) => deps.onCompleted(completion),
    });
    this.events.on('resumeRequested', ({ jobId }) => this.resumeQueue.add(jobId));
    this.events.on('deliveryFinished', ({ jobId, outcome }) => {
      if (outcome !== DeliveryOutcome.failed) this.resumeQueue.settle(jobId);
    });
  }

  /** Reports a problem to the app's `onError`; a throwing callback never breaks the core. */
  reportError(error: ComponentError): void {
    try {
      this.deps.onError?.(error);
    } catch {
      // The app's callback failed; nothing to do with it here.
    }
  }

  /**
   * Call once at app start: listens for pending purchases resolving, then runs recovery.
   * Returns what recovery did; its `resume` jobs are also queued on `resumeQueue` (open each at `launch({ jobId })`, a
   * hidden WebView is enough: `<Snap4IdResume>`).
   */
  async start(): Promise<RecoveryReport> {
    for (const provider of Object.values(this.deps.providers)) {
      if (!provider) continue;
      this.stops.push(
        provider.onPurchaseUpdated((purchase) => {
          void this.purchaseService.onPurchaseUpdated(provider.kind, purchase, this.place).catch((error: unknown) =>
            this.events.emit('backgroundError', {
              source: BackgroundSource.purchaseUpdated,
              message: `Resolving purchase ${purchase.transactionId} failed: ${
                error instanceof Error ? error.message : String(error)
              }`,
            }),
          );
        }),
      );
    }
    return this.recover();
  }

  /**
   * App buys: the app reports a purchase that resolved later (an approved "Ask to Buy", a late store event).
   * Goes through the same unlock path as a store-reported one; call `start()` first (it listens).
   */
  purchaseUpdated(purchase: UnfinishedPurchase): void {
    const port = providerFor(this.deps.providers, PurchasePortKind.app) as PushedPurchasePort | undefined;
    if (typeof port?.purchaseUpdated !== 'function') {
      throw new ConfigurationError('purchaseUpdated needs app-buys purchases (an AppPurchasesPort provider)');
    }
    port.purchaseUpdated(purchase);
  }

  stop(): void {
    for (const stop of this.stops.splice(0)) stop();
  }

  /** Recovery; also callable on demand (e.g. network back). Queues the report's `resume` jobs. */
  async recover(): Promise<RecoveryReport> {
    const report = await runRecovery({
      place: this.place,
      jobs: this.jobs,
      purchases: this.purchases,
      providers: this.deps.providers,
      purchaseService: this.purchaseService,
      reportError: (error) => this.reportError(error),
    });
    this.resumeQueue.add(...report.resume);
    return report;
  }

  /** The client's origin and partner: where new jobs are created. */
  get place(): JobPlace {
    return { origin: this.deps.origin, partnerId: this.deps.partnerId };
  }

  /** Trust setup: `onVerifyPurchase` present => backend, else verifier. */
  get trustSetup(): TrustMode {
    return this.deps.trust ? TrustMode.backend : TrustMode.verifier;
  }

  /**
   * URL and allowed origin for a new job, or to resume a known one on the origin and partner it was created on.
   * `allowed` is the origin policy's verdict for this build: a rejected launch must not be loaded.
   */
  async launch(options: LaunchOptions = {}): Promise<Launch> {
    const job = options.jobId ? await this.jobs.get(options.jobId) : undefined;
    const place = job ? { origin: job.origin, partnerId: job.partnerId } : this.place;
    return launchFor(place, {
      ...options,
      dev: this.deps.dev === true,
      trustedOrigins: this.deps.trustedOrigins ?? [],
      allowLocalOrigins: this.deps.allowLocalOrigins === true,
    });
  }

  /** The session configuration from the client config and the flow's props. */
  sessionConfig(props: FlowProps = {}): SessionConfig {
    const theme = mergeHostTheme(this.deps.theme, props.theme);
    const copy = cleanCopy(mergeHostCopy(this.deps.copy, props.copy));
    const { theme: _sessionTheme, copy: _sessionCopy, ...rest } = props;
    return {
      ...rest,
      ...(theme ? { theme } : {}),
      ...(copy ? { copy } : {}),
      // Both when the prop is absent; given, only what it enables. `hello.capabilities` = enabled and supported.
      capabilities: props.capabilities
        ? { save: props.capabilities.save === true, share: props.capabilities.share === true }
        : { save: true, share: true },
      trustSetup: this.trustSetup,
    };
  }

  /** A session for one WebView; dispose it when the WebView unmounts. */
  openSession(options: OpenSessionOptions): HostSession {
    const { launch } = options;
    const session = new HostSession(
      {
        jobs: this.jobs,
        purchases: this.purchases,
        bridgeLog: this.bridgeLog,
        delivery: this.delivery,
        purchaseService: this.purchaseService,
        artifactService: this.files,
        completionLinks: this.completionLinks,
        provider: this.deps.providers[this.deps.purchaseMode],
        app: this.deps.app,
        ...(this.deps.devHooks ? { devHooks: this.deps.devHooks } : {}),
        reportError: (error) => this.reportError(error),
      },
      {
        sender: options.sender,
        allowedOrigin: launch.allowedOrigin,
        place: { origin: launch.origin, partnerId: launch.partnerId },
        config: this.sessionConfig(options.props),
        ...(options.supported ? { supported: options.supported } : {}),
      },
      () => {
        this.sessions.delete(session);
        if (options.resumeLeftovers !== false) void this.resumeLeftovers(session.jobIds);
      },
    );
    this.sessions.add(session);
    return session;
  }

  /** Queues for resume each of `jobIds` that needs its page (`needsResume`); never throws. */
  private async resumeLeftovers(jobIds: readonly string[]): Promise<void> {
    try {
      const purchases = await this.purchases.list();
      for (const jobId of jobIds) {
        const job = await this.jobs.get(jobId);
        if (job && needsResume(job, purchases)) {
          this.events.emit('resumeRequested', { jobId, reason: ResumeReason.sessionClosed });
        }
      }
    } catch (error) {
      this.events.emit('backgroundError', {
        source: BackgroundSource.sessionClosed,
        message: `Reopening the jobs of a closed session failed: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  /**
   * The opt-in download helper for an `onCompleted`: copies the completion's files into the app's storage,
   * resuming a partial copy. Rejects with `DownloadIncompleteError` until every file is stored, so the job stays
   * `paid` and is delivered again; an expired link also asks for the job to be reopened (`resumeRequested`).
   */
  async downloadArtifacts(completion: Completion): Promise<void> {
    const result = await downloadArtifacts(completion, {
      files: this.deps.files,
      downloads: this.downloads,
      timeoutMs: this.timeouts.downloadMs,
      requestResume: (jobId) => this.events.emit('resumeRequested', { jobId, reason: ResumeReason.expired }),
    });
    if (result.outcome !== DownloadOutcome.saved) {
      throw new DownloadIncompleteError({ ...result, outcome: result.outcome });
    }
  }

  /** Deletes a job's record, purchase records and downloaded files. */
  async deleteJob(jobId: string): Promise<void> {
    this.completionLinks.forget(jobId);
    await this.deps.files.deleteJob(jobId);
    await this.downloads.removeForJob(jobId);
    await this.purchases.removeForJob(jobId);
    await this.jobs.remove(jobId);
  }

  /** Open purchases ("clear all data" warns about these; the store still hands succeeded ones back on next start). */
  async openPurchaseCount(): Promise<number> {
    return (await this.purchases.list()).filter(isOpen).length;
  }

  /** Clears jobs, purchases, downloads, the bridge log and stored files. The stores' own state is kept. */
  async clearAllData(): Promise<void> {
    for (const job of await this.jobs.list()) this.completionLinks.forget(job.jobId);
    await this.deps.files.deleteAll();
    await this.downloads.clear();
    await this.jobs.clear();
    await this.purchases.clear();
    await this.bridgeLog.clear();
  }

  private notifyPage(result: PurchaseResult): boolean {
    const targets = [...this.sessions].filter((session) => session.state.jobId === result.jobId);
    for (const session of targets) void session.notifyPurchase(result);
    return targets.length > 0;
  }
}

/**
 * Headless recovery on prepared deps: creates a client, runs `start()` (store listeners +
 * recovery) and stops it again. The package root's `recover(config)` builds the deps from a `Snap4IdConfig`.
 */
export async function recoverWith(deps: Snap4IdClientDeps): Promise<RecoveryReport> {
  const client = new Snap4IdClient(deps);
  try {
    return await client.start();
  } finally {
    client.stop();
  }
}
