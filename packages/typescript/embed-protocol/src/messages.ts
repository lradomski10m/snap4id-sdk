import { z } from 'zod';
import { PaymentRefSchema, StoreBindingSchema } from './binding';
import {
  HostToWeb,
  Platform,
  PROTOCOL_VERSION_PATTERN,
  PurchaseStatus,
  Surface,
  WebDisplay,
  WebPayment,
  WebPurchaseFailure,
  WebToHost,
} from './constants';
import {
  buildEnvelope,
  parseEnvelope,
  type Check,
  type CreateOptions,
  type EnvelopeBase,
  type ParseResult,
} from './envelope';
import { HostErrorSchema, PageErrorSchema } from './errors';
import { HelloCopyField, HelloThemeField } from './host-overrides';
import { JOB_ID_PATTERN } from './job-id';
import { MoneySchema, ProductPricesSchema } from './money';
import { ReceiptSchema } from './receipts';

export * from './constants';
export { ParseFailureKind, type CreateOptions, type ParseFailure, type ParseResult } from './envelope';

/**
 * The host bridge, protocol 1.0: messages between the Snap4ID page and its host, which is a host app (the page is in
 * its WebView) or the script on a partner's website (the page is in its iframe). Each surface has its own payload set,
 * and the transport picks it (`Surface`). This module is the only place the payloads are declared, `constants.ts` the
 * only place for the names (constitution V; checked by tools/check_repo.py).
 *
 * Forward compatibility: payload objects drop unknown keys (Zod's default strip), never reject them, so a 1.0 receiver
 * accepts a 1.x sender's additive fields. An unknown message type is a parse failure of kind `unknown_type`.
 */

/** A `"major.minor"` protocol version. Any syntactically valid version parses; compatibility is checked separately. */
export const ProtocolVersionSchema = z
  .string()
  .regex(PROTOCOL_VERSION_PATTERN, 'protocol version must be "major.minor"');

/** A Snap4ID job id (`^(?:[a-z]{2}-)?<uuid>$`), as a pattern so it survives the JSON Schema export. */
export const JobIdSchema = z.string().regex(JOB_ID_PATTERN, 'not a Snap4ID job id');

/** How the purchase is turned into an unlock: Snap4ID's purchase verifier, or the partner's own backend. */
export const TrustMode = { verifier: 'verifier', backend: 'backend' } as const;
export const TrustModeSchema = z.enum([TrustMode.verifier, TrustMode.backend]);
export type TrustMode = z.infer<typeof TrustModeSchema>;

/** Any host platform. */
export const PlatformSchema = z.enum([Platform.ios, Platform.android, Platform.test, Platform.web]);
/** The platform of a host app. */
export const AppPlatformSchema = z.enum([Platform.ios, Platform.android, Platform.test]);

/**
 * The user's consent as the host knows it. Each field optional; an absent field means "not granted" (absent
 * `statistics` ⇒ analytics off for every partner in v1).
 */
export const ConsentSchema = z.object({ statistics: z.boolean().optional(), marketing: z.boolean().optional() });
export type Consent = z.infer<typeof ConsentSchema>;

/** Statistics (analytics) allowed only when the host explicitly granted it. */
export function statisticsAllowed(consent?: Consent): boolean {
  return consent?.statistics === true;
}

/** Marketing is never used in embed mode v1, whatever the host says. */
export function marketingAllowed(_consent?: Consent): false {
  return false;
}

/** What the host can do with an artifact. */
export const CapabilitiesSchema = z.object({ save: z.boolean(), share: z.boolean() });
export type Capabilities = z.infer<typeof CapabilitiesSchema>;

/** The host's effective capabilities: absent ⇒ save and share off. */
export function capabilitiesOf(hello: { capabilities?: Capabilities }): Capabilities {
  return { save: hello.capabilities?.save === true, share: hello.capabilities?.share === true };
}

/** Which done screen the page shows; the host's `hello.doneScreen` overrides the partner default for the session. */
export const DoneScreen = { all: 'all', photo: 'photo', none: 'none' } as const;
export const DoneScreenSchema = z.enum([DoneScreen.all, DoneScreen.photo, DoneScreen.none]);
export type DoneScreen = z.infer<typeof DoneScreenSchema>;

export const PurchaseStatusSchema = z.enum([
  PurchaseStatus.succeeded,
  PurchaseStatus.cancelled,
  PurchaseStatus.failed,
  PurchaseStatus.pending,
  PurchaseStatus.busy,
]);

export const Step = { capture: 'capture', processing: 'processing', payment: 'payment', done: 'done' } as const;
export const StepSchema = z.enum([Step.capture, Step.processing, Step.payment, Step.done]);
export type Step = z.infer<typeof StepSchema>;

/** A deliverable of a paid job; `url` and `expiresAt` are the job's existing links (no refresh message). */
export const ArtifactSchema = z.object({
  code: z.string().min(1),
  title: z.string(),
  mimeType: z.string().min(1),
  filename: z.string().regex(/^(?!\.+$)[\w.-]+$/, 'filename must be a plain file name'),
  url: z.url({ protocol: /^https?$/, error: 'artifact url must be http or https' }),
  /** ISO 8601 with an offset (`Z` or `±hh:mm`): the job's `expires_at`. */
  expiresAt: z.iso.datetime({ offset: true }),
});
export type Artifact = z.infer<typeof ArtifactSchema>;

/**
 * The partner's store product id per store: the in-app purchase item the partner created in App
 * Store Connect / Google Play Console and gave Snap4ID at onboarding. The page names it from the partner's embed config;
 * the host app configures no product.
 */
export const StoreProductIdsSchema = z.object({
  ios: z.string().min(1).optional(),
  android: z.string().min(1).optional(),
});
export type StoreProductIds = z.infer<typeof StoreProductIdsSchema>;

/** The `hello.productIds` wire field; a value of the wrong shape is ignored (absent), never a rejected hello. */
export const HelloProductIdsField = StoreProductIdsSchema.optional()
  .catch(undefined)
  .describe(
    'The product the page sells, one store product id per store (from the partner embed config). The host answers with `price.result` (its store price for its own store), after its `hello`. A value of the wrong shape is ignored.',
  );

/**
 * Page `hello`: always sent; `trustMode` absent when the embed config is unavailable (then `embed_unavailable`).
 * `productIds`: sent with the config (like `trustMode`); asks the host for its store price, which it
 * answers with `price.result` after its `hello`.
 */
export const PageHelloSchema = z.object({
  protocolVersion: ProtocolVersionSchema,
  page: z.object({ partnerId: z.string().min(1), jobId: JobIdSchema.optional() }),
  trustMode: TrustModeSchema.optional(),
  productIds: HelloProductIdsField,
});
export type PageHello = z.infer<typeof PageHelloSchema>;

/** Host app: one request per payment ref; `storeBinding` fields both equal `paymentRef`. */
export const StorePurchaseRequestSchema = z
  .object({
    jobId: JobIdSchema,
    productId: z.string().min(1),
    paymentRef: PaymentRefSchema,
    storeBinding: StoreBindingSchema,
  })
  .refine((r) => r.storeBinding.appAccountToken === r.paymentRef, {
    message: 'storeBinding must equal the payment ref',
    path: ['storeBinding'],
  });
export type StorePurchaseRequest = z.infer<typeof StorePurchaseRequestSchema>;

/** Web: the partner's backend decides, so there is no product and no store binding. */
export const WebPurchaseRequestSchema = z.object({ jobId: JobIdSchema, paymentRef: PaymentRefSchema });
export type WebPurchaseRequest = z.infer<typeof WebPurchaseRequestSchema>;

/** A purchase request of either surface. */
export type PurchaseRequest = StorePurchaseRequest | WebPurchaseRequest;

export const WebPaymentSchema = z.enum([WebPayment.partner, WebPayment.snap4id]);

/** Page `hello` on the web surface: sent only once the origin gate passed, so the partner config is always known. */
export const WebPageHelloSchema = z.object({
  protocolVersion: ProtocolVersionSchema,
  page: z.object({ partnerId: z.string().min(1), jobId: JobIdSchema.optional() }),
  payment: WebPaymentSchema,
});
export type WebPageHello = z.infer<typeof WebPageHelloSchema>;

/** Sent only once every deliverable has a link; may be re-sent on reopen. */
export const JobCompletedSchema = z.object({
  jobId: JobIdSchema,
  orderCode: z.string().min(1),
  artifacts: z.array(ArtifactSchema).min(1),
});
export type JobCompleted = z.infer<typeof JobCompletedSchema>;

/**
 * Host `hello` (the reply to the page's `hello`). Prices are not part of it: they follow in `price.result`.
 * `theme` / `copy`: the host's session overrides of the partner theme and of whitelisted texts (`host-overrides.ts`);
 * a `theme` / `copy` of the wrong shape is ignored, never a rejected hello.
 */
export const HostHelloSchema = z.object({
  protocolVersion: ProtocolVersionSchema,
  platform: AppPlatformSchema,
  appVersion: z.string().min(1),
  consent: ConsentSchema.optional(),
  capabilities: CapabilitiesSchema.optional(),
  doneScreen: DoneScreenSchema.optional(),
  theme: HelloThemeField,
  copy: HelloCopyField,
});
export type HostHello = z.infer<typeof HostHelloSchema>;

/**
 * Host `hello` on the web surface, from the script on the partner's page. `appVersion` is the script's version.
 * `display`: the page sends `close` on an Esc that nothing in it used only for `modal`.
 */
export const WebHostHelloSchema = z.object({
  protocolVersion: ProtocolVersionSchema,
  platform: z.literal(Platform.web),
  appVersion: z.string().min(1),
  display: z.enum([WebDisplay.modal, WebDisplay.inline]),
  consent: ConsentSchema.optional(),
  theme: HelloThemeField,
  copy: HelloCopyField,
});
export type WebHostHello = z.infer<typeof WebHostHelloSchema>;

/**
 * The outcome of a purchase. No trust field (the page knows its trust mode); may be unsolicited (no `replyTo`) for the
 * open job, e.g. on recovery. `price` is the host-reported store price.
 */
export const PurchaseResultSchema = z.object({
  jobId: JobIdSchema,
  paymentRef: PaymentRefSchema,
  status: PurchaseStatusSchema,
  receipt: ReceiptSchema.optional(),
  reason: z.string().optional(),
  price: MoneySchema.optional(),
});
export type PurchaseResult = z.infer<typeof PurchaseResultSchema>;

/**
 * What the partner's backend answered, on the web surface. It changes the text on screen only: the page shows the photo
 * once the job itself is paid. Never a receipt or a price.
 */
export const WebPurchaseResultSchema = z.discriminatedUnion('status', [
  z.object({
    jobId: JobIdSchema,
    paymentRef: PaymentRefSchema,
    status: z.enum([PurchaseStatus.succeeded, PurchaseStatus.pending]),
  }),
  z.object({
    jobId: JobIdSchema,
    paymentRef: PaymentRefSchema,
    status: z.literal(PurchaseStatus.failed),
    reason: z.enum([WebPurchaseFailure.not_entitled, WebPurchaseFailure.unlock_unavailable]),
  }),
]);
export type WebPurchaseResult = z.infer<typeof WebPurchaseResultSchema>;

/**
 * The host's store price for the product the page named in `hello.productIds`: a reply to the
 * page's `hello` (`replyTo` = its id), sent after the host `hello`, so the price lookup never delays the handshake.
 * `products` is keyed by the product id the host priced (the one for its store); empty when the host has no price
 * (no id for its store, not found, store error): the page then shows no price. Display only.
 */
export const PriceResultSchema = z.object({ products: ProductPricesSchema });
export type PriceResult = z.infer<typeof PriceResultSchema>;

/** Payload schemas of the app surface, page → host. */
export const WebToHostPayloads = {
  [WebToHost.hello]: PageHelloSchema,
  [WebToHost.jobCreated]: z.object({ jobId: JobIdSchema }),
  [WebToHost.purchaseRequest]: StorePurchaseRequestSchema,
  [WebToHost.jobCompleted]: JobCompletedSchema,
  [WebToHost.artifactSave]: z.object({ jobId: JobIdSchema, code: z.string().min(1) }),
  [WebToHost.artifactShare]: z.object({ jobId: JobIdSchema, code: z.string().min(1) }),
  [WebToHost.canGoBack]: z.object({ canGoBack: z.boolean() }),
  [WebToHost.stepChanged]: z.object({ step: StepSchema, title: z.string().optional() }),
  [WebToHost.close]: z.object({}),
  [WebToHost.error]: PageErrorSchema,
} as const;

/** Payload schemas of the app surface, host → page. */
export const HostToWebPayloads = {
  [HostToWeb.hello]: HostHelloSchema,
  [HostToWeb.purchaseResult]: PurchaseResultSchema,
  [HostToWeb.priceResult]: PriceResultSchema,
  [HostToWeb.back]: z.object({}),
  [HostToWeb.consentChanged]: z.object({ consent: ConsentSchema }),
  [HostToWeb.error]: HostErrorSchema,
} as const;

/**
 * Payload schemas of the web surface, page → host. A type that is not here is `unknown_type` on the web: the page saves
 * and shares files itself, in the browser.
 */
export const WebSurfacePageToHostPayloads = {
  [WebToHost.hello]: WebPageHelloSchema,
  [WebToHost.jobCreated]: WebToHostPayloads[WebToHost.jobCreated],
  [WebToHost.purchaseRequest]: WebPurchaseRequestSchema,
  [WebToHost.jobCompleted]: WebToHostPayloads[WebToHost.jobCompleted],
  [WebToHost.canGoBack]: WebToHostPayloads[WebToHost.canGoBack],
  [WebToHost.stepChanged]: WebToHostPayloads[WebToHost.stepChanged],
  [WebToHost.close]: WebToHostPayloads[WebToHost.close],
  [WebToHost.error]: WebToHostPayloads[WebToHost.error],
} as const;

/** Payload schemas of the web surface, host → page. No `price.result`: a website has no store. */
export const WebSurfaceHostToPagePayloads = {
  [HostToWeb.hello]: WebHostHelloSchema,
  [HostToWeb.purchaseResult]: WebPurchaseResultSchema,
  [HostToWeb.back]: HostToWebPayloads[HostToWeb.back],
  [HostToWeb.consentChanged]: HostToWebPayloads[HostToWeb.consentChanged],
  [HostToWeb.error]: HostToWebPayloads[HostToWeb.error],
} as const;

const PAGE_TO_HOST = { [Surface.app]: WebToHostPayloads, [Surface.web]: WebSurfacePageToHostPayloads } as const;
const HOST_TO_PAGE = { [Surface.app]: HostToWebPayloads, [Surface.web]: WebSurfaceHostToPagePayloads } as const;
type PageToHostSet<S extends Surface> = (typeof PAGE_TO_HOST)[S];
type HostToPageSet<S extends Surface> = (typeof HOST_TO_PAGE)[S];
type PayloadIn<Set, T extends keyof Set> = Set[T] extends z.ZodType ? z.infer<Set[T]> : never;

// Everything below is generic on the surface and means the app surface when it is left out.
export type WebToHostType<S extends Surface = 'app'> = keyof PageToHostSet<S>;
export type HostToWebType<S extends Surface = 'app'> = keyof HostToPageSet<S>;
export type WebToHostPayload<T extends WebToHostType<S>, S extends Surface = 'app'> = PayloadIn<PageToHostSet<S>, T>;
export type HostToWebPayload<T extends HostToWebType<S>, S extends Surface = 'app'> = PayloadIn<HostToPageSet<S>, T>;

export type WebToHostMessage<S extends Surface = 'app'> = {
  [T in WebToHostType<S>]: EnvelopeBase & { type: T; payload: WebToHostPayload<T, S> };
}[WebToHostType<S>];
export type HostToWebMessage<S extends Surface = 'app'> = {
  [T in HostToWebType<S>]: EnvelopeBase & { type: T; payload: HostToWebPayload<T, S> };
}[HostToWebType<S>];

/** The envelope's wire shape; `payload` is validated per `type`. */
export const EnvelopeSchema = z.object({
  v: z.number(),
  id: z.string().min(1),
  type: z.string().min(1),
  payload: z.unknown(),
  replyTo: z.string().min(1).optional(),
});

const checkWith =
  (schema: z.ZodType, fallback: string): Check =>
  (value) => {
    const parsed = schema.safeParse(value);
    return parsed.success
      ? { ok: true, data: parsed.data }
      : { ok: false, error: parsed.error.issues[0]?.message ?? fallback };
  };
const envelopeCheck = checkWith(EnvelopeSchema, 'envelope');

function parseWith<M>(raw: unknown, payloads: Record<string, z.ZodType>): ParseResult<M> {
  return parseEnvelope<M>(raw, envelopeCheck, (type) =>
    Object.hasOwn(payloads, type) ? checkWith(payloads[type] as z.ZodType, 'payload') : null,
  );
}

/** Parse and validate a message the host received from the page. Never throws. */
export function parseWebToHost<S extends Surface = 'app'>(
  raw: unknown,
  surface: S = Surface.app as S,
): ParseResult<WebToHostMessage<S>> {
  return parseWith(raw, PAGE_TO_HOST[surface]);
}

/** Parse and validate a message the page received from the host. Never throws. */
export function parseHostToWeb<S extends Surface = 'app'>(
  raw: unknown,
  surface: S = Surface.app as S,
): ParseResult<HostToWebMessage<S>> {
  return parseWith(raw, HOST_TO_PAGE[surface]);
}

function create(payloads: Record<string, z.ZodType>, type: string, payload: unknown, options: CreateOptions<Surface>) {
  if (!Object.hasOwn(payloads, type)) throw new Error(`message type ${type} is not used on this surface`);
  return buildEnvelope(type, (payloads[type] as z.ZodType).parse(payload), options);
}

/** Build a validated page → host message. Throws if the payload does not match the contract. */
export function createWebToHost<T extends WebToHostType<S>, S extends Surface = 'app'>(
  type: T,
  payload: WebToHostPayload<T, S>,
  options: CreateOptions<S> = {},
): Extract<WebToHostMessage<S>, { type: T }> {
  const message = create(PAGE_TO_HOST[options.surface ?? Surface.app], type as string, payload, options);
  return message as unknown as Extract<WebToHostMessage<S>, { type: T }>;
}

/** Build a validated host → page message. Throws if the payload does not match the contract. */
export function createHostToWeb<T extends HostToWebType<S>, S extends Surface = 'app'>(
  type: T,
  payload: HostToWebPayload<T, S>,
  options: CreateOptions<S> = {},
): Extract<HostToWebMessage<S>, { type: T }> {
  const message = create(HOST_TO_PAGE[options.surface ?? Surface.app], type as string, payload, options);
  return message as unknown as Extract<HostToWebMessage<S>, { type: T }>;
}
