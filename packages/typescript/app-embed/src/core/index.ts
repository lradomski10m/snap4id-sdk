/**
 * The embed core (React-Native-free); `@snap4id-sdk/app-embed` re-exports it. Apps create the client from a
 * `Snap4IdConfig` with the package root's `createSnap4IdClient(config)`; tests build `new Snap4IdClient(deps)` on
 * in-memory ports (`./testing`).
 *
 *   const report = await client.start();        // recovery; report.resume is queued on client.resumeQueue,
 *                                               // which <Snap4IdResume> opens in hidden WebViews
 *   const launch = await client.launch({ jobId? });          // { url, allowedOrigin, origin, partnerId, allowed }
 *   const session = client.openSession({ sender, launch, props });   // props: consent, doneScreen, capabilities…
 *   onMessage: session.receive(event.nativeEvent.data, event.nativeEvent.url)
 *   session.events.on('state' | 'close' | 'error', …); Android back: session.back(); unmount: session.dispose()
 *
 * `<Snap4IdFlow>` (src/flow) does all of the above for one WebView.
 */
export { recoverWith, Snap4IdClient, type OpenSessionOptions, type Snap4IdClientDeps } from './client';
export { ResumeQueue } from './resume-queue';
export {
  HostSession,
  CloseReason,
  HostIssueCode,
  consentToSend,
  helloPlatform,
  type HostIssue,
  type SessionError,
  type SessionState,
  type SessionConfig,
  type SessionEvents,
  type PageError,
} from './session';
export { BackAction, backAction } from './navigation';
export { buildLaunchUrl, launchFor, type Launch, type LaunchOptions } from './launch';
export { JOBS_DOC } from './jobs-repo';
export { BackgroundSource, DeliveryOutcome, ResumeReason, type HostEvents } from './events';
export { canReopen, needsResume, type OrphanPurchase, type RecoveryReport } from './recovery';
export { LogNote, BRIDGE_LOG_CAP, BRIDGE_LOG_DOC, type BridgeObserver } from './bridge-log';
export { StoredFileMissing } from './files-service';
export {
  ArtifactAction,
  ArtifactRequestOutcome,
  ArtifactService,
  ArtifactUnavailable,
  CompletionLinks,
} from './artifacts';
export {
  belongsTo,
  bindingMatches,
  DuplicateHandling,
  providerFor,
  PurchaseFailure,
  StartedSettlement,
  trustPortFrom,
  type Confirmation,
  type PurchaseResult,
  type Providers,
} from './purchases';
export { DeliveryResult, type OnCompleted } from './delivery';
export { isOpen, PURCHASES_DOC, PurchaseTransitionError } from './purchases-repo';
export { DOWNLOADS_DOC, DownloadsRepo, type DownloadedFile } from './downloads-repo';
export {
  DOWNLOAD_TIMEOUT_REASON,
  DownloadIncompleteError,
  DownloadOutcome,
  downloadArtifacts,
  type DownloadDeps,
  type DownloadResult,
} from '../download/download-artifacts';
export { JsonDoc } from './json-doc';
export * from './models';
export * from './ports';
export {
  BACKEND_TIMEOUT_MS,
  DEFAULT_TIMEOUTS,
  DOWNLOAD_TIMEOUT_MS,
  PENDING_STALE_MS,
  TIMEOUT_MESSAGE,
  withTimeout,
  type Timeouts,
} from './timeouts';
export { SNAP4ID_ORIGINS, DEFAULT_ORIGIN, checkOrigin, launchUrl, originOf, parseTrustedOrigins } from './origin';
export {
  ALREADY_PAID,
  AlreadyPaidError,
  COMPONENT_ERROR_CODES,
  ComponentErrorCode,
  ConfigurationError,
  componentError,
  isAlreadyPaid,
  isComponentErrorCode,
  isFatalComponentError,
  type ComponentError,
} from './errors';
export {
  DEFAULT_NAMESPACE,
  DevHookDecision,
  purchaseModeOf,
  resolveConfig,
  type AppPurchases,
  type AppPurchaseAnswer,
  type BridgeMessageEntry,
  type Completion as ComponentCompletion,
  type DevHooks,
  type FlowProps,
  type PurchaseModeName,
  type PurchaseRequestInput,
  type Snap4IdConfig,
} from './config';
export { LifecycleTrace, lifecycleTrace, TraceAction, type TraceSink, type TraceStep } from './trace';
