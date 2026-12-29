/**
 * A whole host core on in-memory ports, plus a scripted "page" that sends contract messages into a session.
 */
import {
  createWebToHost,
  PROTOCOL_VERSION,
  storeBindingFor,
  TrustMode,
  WebToHost,
  type Artifact,
  type Consent,
  type DoneScreen,
  type StorePurchaseRequest,
  type StoreProductIds,
  type WebToHostPayload,
  type WebToHostType,
} from '@snap4id-sdk/embed-protocol';
import { FakeStore } from './fake-store';
import { Snap4IdClient, type Snap4IdClientDeps } from '../core/client';
import type { ComponentError } from '../core/errors';
import type { HostSession } from '../core/session';
import type { BridgeMessageEntry, Completion, FlowProps } from '../core/config';
import type { OnCompleted } from '../core/delivery';
import { PurchaseMode } from '../core/models';
import type { AppInfo, PurchaseProvider, TrustPort } from '../core/ports';
import type { Timeouts } from '../core/timeouts';
import { OneShotDevHooks } from './dev-hooks';
import {
  FakeHostBackend,
  ManualClock,
  MemoryFileStore,
  MemoryJsonStore,
  RecordingMedia,
  RecordingSender,
  ScriptedDialog,
} from './memory';

export const TEST_JOB_ID = 'eu-3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f';
export const TEST_JOB_ID_2 = 'eu-0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d';
export const TEST_PRODUCT = 'dev.snap4id.test.photo';
export const FAKE_PAGE_ORIGIN = 'http://127.0.0.1:8090';
/** The fake page's partner per trust mode (its partner table decides the mode). */
export const TEST_PARTNER = 'test-verifier';
export const TEST_APP: AppInfo = { platform: 'ios', appVersion: '0.1.0-test' };
/** Payment refs as the page issues them (lower-case UUID v4), one per payment attempt. */
export const TEST_REF = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
export const TEST_REF_2 = 'a3bb189e-8bf9-4888-9912-ace4e6543002';
export const TEST_REF_3 = 'e8f5c3a1-2b4d-4c6e-8f0a-1b2c3d4e5f60';

/** A purchase request of the page for one payment attempt: `storeBinding` from the ref, as the page builds it. */
export function purchaseRequestFor(jobId: string, paymentRef: string, productId = TEST_PRODUCT): StorePurchaseRequest {
  return { jobId, productId, paymentRef, storeBinding: storeBindingFor(paymentRef) };
}

export function artifactsFor(jobId: string, expiresAt = '2026-11-13T11:00:00.000Z'): Artifact[] {
  return ['photo.jpg', 'sheet.jpg', 'sheet.pdf'].map((filename, i) => ({
    code: ['photo', 'photo-sheet', 'photo-sheet-pdf'][i] as string,
    title: `File ${i + 1}`,
    mimeType: filename.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg',
    filename,
    url: `${FAKE_PAGE_ORIGIN}/files/${jobId}/${filename}?expires=1`,
    expiresAt,
  }));
}

/** Persistent parts of a "device": survive a simulated app restart. */
export interface Device {
  store: MemoryJsonStore;
  fakeStoreState: MemoryJsonStore;
  files: MemoryFileStore;
  media: RecordingMedia;
  backend: FakeHostBackend;
  clock: ManualClock;
  /** The debug switches (one-shot), kept across restarts like the test host's settings. */
  debug: OneShotDevHooks;
}

export function newDevice(): Device {
  return {
    store: new MemoryJsonStore(),
    fakeStoreState: new MemoryJsonStore(),
    files: new MemoryFileStore(),
    media: new RecordingMedia(),
    backend: new FakeHostBackend(),
    clock: new ManualClock(),
    debug: new OneShotDevHooks(),
  };
}

/** A scripted page talking to one session. */
export class TestPage {
  readonly sender = new RecordingSender();
  readonly session: HostSession;

  constructor(
    core: Snap4IdClient,
    private readonly origin = FAKE_PAGE_ORIGIN,
    extra: PageOptions = {},
  ) {
    this.session = core.openSession({
      sender: this.sender,
      launch: { allowedOrigin: FAKE_PAGE_ORIGIN, origin: FAKE_PAGE_ORIGIN, partnerId: TEST_PARTNER },
      ...(extra.props ? { props: extra.props } : {}),
      ...(extra.supported ? { supported: extra.supported } : {}),
      ...(extra.resumeLeftovers === false ? { resumeLeftovers: false } : {}),
    });
  }

  async send<T extends WebToHostType>(type: T, payload: WebToHostPayload<T>): Promise<string> {
    const message = createWebToHost(type, payload);
    await this.session.receive(JSON.stringify(message), `${this.origin}/embed/test-verifier`);
    return message.id;
  }

  /**
   * The page's `hello` (1.0): `trustMode` and `productIds` (the product per store) from the partner's embed config,
   * absent when unavailable.
   */
  hello(
    options: { jobId?: string; trustMode?: TrustMode; partnerId?: string; productIds?: StoreProductIds } = {},
  ): Promise<string> {
    const { jobId, trustMode, partnerId = 'test-verifier', productIds } = options;
    return this.send(WebToHost.hello, {
      protocolVersion: PROTOCOL_VERSION,
      page: { partnerId, ...(jobId ? { jobId } : {}) },
      ...(trustMode ? { trustMode } : {}),
      ...(productIds ? { productIds } : {}),
    });
  }

  async sendRaw(raw: string, sourceUrl = `${this.origin}/embed/test-verifier`): Promise<void> {
    await this.session.receive(raw, sourceUrl);
  }
}

/** A test page's session options: the flow's props, the device's save / share support. */
export interface PageOptions {
  props?: FlowProps;
  supported?: { save: boolean; share: boolean };
  /** `false`: a `<Snap4IdResume>` hidden session (does not reopen its jobs on dispose). */
  resumeLeftovers?: boolean;
}

/**
 * What a test host is set up for (the test host's settings): purchase port, trust mode (backend = the device's
 * FakeHostBackend as `onVerifyPurchase`), the session props new pages get, and the debug switches.
 */
export interface TestSetup {
  purchaseMode: PurchaseMode;
  trustMode: TrustMode;
  origin: string;
  partnerId: string;
  doneScreen?: DoneScreen;
  consent: Consent;
}

export type TestSetupPatch = Partial<Omit<TestSetup, 'consent'>> & {
  consent?: Consent;
  debug?: { killAfterPayment?: boolean; dropNextCompletion?: boolean };
};

export const DEFAULT_TEST_SETUP: TestSetup = {
  purchaseMode: PurchaseMode.fake,
  trustMode: TrustMode.verifier,
  origin: FAKE_PAGE_ORIGIN,
  partnerId: TEST_PARTNER,
  consent: {},
};

export interface TestHostOptions {
  /**
   * The app's delivery callback. Default: the opt-in download helper (`core.downloadArtifacts`), as the test host
   * uses it, so stored files can be checked.
   */
  onCompleted?: OnCompleted;
  onBridgeMessage?: (entry: BridgeMessageEntry) => void;
  /** Keep the bridge log in the device store across restarts (the test host's setting). */
  persistBridgeLog?: boolean;
  /** The fake store behaves like Google Play: a product is owned until its purchase is finished. */
  blocksRebuyUntilFinished?: boolean;
}

/** An app process on a device: one Snap4IdClient with a fake store, plus helpers. */
export class TestHost {
  readonly dialog = new ScriptedDialog();
  readonly fakeStore: FakeStore;
  /** Rebuilt by `configure` when the purchase port, trust mode or place changes (a new client config). */
  core: Snap4IdClient;
  private readonly pages: TestPage[] = [];
  /** Every `onCompleted` call of this process, in order (whatever the callback then did). */
  readonly completions: Completion[] = [];
  /** Every `onError` report of this process, in order. */
  readonly errors: ComponentError[] = [];

  constructor(
    readonly device: Device = newDevice(),
    private readonly extraProviders: { appStore?: PurchaseProvider; app?: PurchaseProvider; trust?: TrustPort } = {},
    private readonly timeouts: Partial<Timeouts> = {},
    private readonly options: TestHostOptions = {},
    private setupNow: TestSetup = DEFAULT_TEST_SETUP,
  ) {
    this.fakeStore = new FakeStore(this.dialog, device.fakeStoreState, device.clock, sequentialIds(), {
      blocksRebuyUntilFinished: options.blocksRebuyUntilFinished === true,
    });
    this.core = new Snap4IdClient(this.deps());
  }

  get setup(): TestSetup {
    return this.setupNow;
  }

  /** The debug switches (`config.devHooks`). */
  get debug(): OneShotDevHooks {
    return this.device.debug;
  }

  /**
   * Changes the setup, as the test host's settings screen does: a new purchase port, trust mode or place makes a new
   * client (the old one is stopped); a consent change goes to every open page (a consent-changed message after its hello);
   * `debug` sets the one-shot switches.
   */
  configure(patch: TestSetupPatch): void {
    const { debug, ...rest } = patch;
    if (debug?.killAfterPayment !== undefined) this.debug.killAfterPayment = debug.killAfterPayment;
    if (debug?.dropNextCompletion !== undefined) this.debug.dropNextCompletion = debug.dropNextCompletion;
    const previous = this.setupNow;
    this.setupNow = { ...previous, ...rest, consent: { ...previous.consent, ...rest.consent } };
    const next = this.setupNow;
    if (
      next.purchaseMode !== previous.purchaseMode ||
      next.trustMode !== previous.trustMode ||
      next.origin !== previous.origin ||
      next.partnerId !== previous.partnerId
    ) {
      this.core.stop();
      this.core = new Snap4IdClient(this.deps());
    }
    if (next.consent.statistics !== previous.consent.statistics) {
      for (const page of this.pages) void page.session.notifyConsent(next.consent);
    }
  }

  /** The client configuration of this process (also for a headless `recover(deps)` on the same device). */
  deps(): Snap4IdClientDeps {
    const { device, extraProviders, timeouts, options, setupNow: setup } = this;
    const backendTrust: TrustPort = {
      verify: async (receipt, context) => void (await device.backend.submitReceipt(context.jobId, receipt, context)),
    };
    const trust = extraProviders.trust ?? (setup.trustMode === TrustMode.backend ? backendTrust : undefined);
    return {
      partnerId: setup.partnerId,
      origin: setup.origin,
      dev: true,
      store: device.store,
      files: device.files,
      media: device.media,
      providers: {
        fake: this.fakeStore,
        ...(extraProviders.appStore ? { 'app-store': extraProviders.appStore } : {}),
        ...(extraProviders.app ? { app: extraProviders.app } : {}),
      },
      purchaseMode: setup.purchaseMode,
      ...(trust ? { trust } : {}),
      devHooks: device.debug,
      clock: device.clock,
      app: TEST_APP,
      timeouts,
      onCompleted: (completion) => {
        this.completions.push(completion);
        return options.onCompleted ? options.onCompleted(completion) : this.core.downloadArtifacts(completion);
      },
      onError: (error) => this.errors.push(error),
      ...(options.onBridgeMessage ? { onBridgeMessage: options.onBridgeMessage } : {}),
      ...(options.persistBridgeLog ? { persistBridgeLog: true } : {}),
    };
  }

  /** A page on the fake origin; its session gets the setup's `doneScreen` / `consent` unless `extra.props` is given. */
  page(origin?: string, extra: PageOptions = {}): TestPage {
    const { doneScreen, consent } = this.setupNow;
    const props: FlowProps = extra.props ?? { ...(doneScreen ? { doneScreen } : {}), consent };
    const page = new TestPage(this.core, origin, { ...extra, props });
    this.pages.push(page);
    return page;
  }

  /** A new app process on the same device (the old one was killed), set up the same way. */
  restart(): TestHost {
    this.core.stop();
    return new TestHost(this.device, this.extraProviders, this.timeouts, this.options, this.setupNow);
  }
}

let idCounter = 0;
function sequentialIds(): () => string {
  return () => {
    idCounter += 1;
    return `00000000-0000-4000-8000-${String(idCounter).padStart(12, '0')}`;
  };
}

/** Waits until `check` returns true (for work started by store listeners), failing after `timeoutMs`. */
export async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 1000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('waitFor: condition not met');
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

/**
 * A client on in-memory ports with the fake store (contract "Testing entry"): verifier trust on the fake page's origin
 * and partner unless `overrides` say otherwise.
 */
export function createTestClient(overrides: Partial<Snap4IdClientDeps> = {}): Snap4IdClient {
  const host = new TestHost();
  return new Snap4IdClient({ ...host.deps(), ...overrides });
}

/** Where the harness's jobs live: the fake page's origin and partner. */
export const TEST_PLACE = { origin: FAKE_PAGE_ORIGIN, partnerId: TEST_PARTNER } as const;
