import { z } from 'zod';
import { PaymentRefSchema, StoreBindingSchema } from './binding';
import { HostErrorSchema, PageErrorSchema } from './errors';
import { HelloCopyField, HelloThemeField } from './host-overrides';
import { JOB_ID_PATTERN, randomUuid } from './job-id';
import { MoneySchema, ProductPricesSchema } from './money';
import { ReceiptSchema } from './receipts';

/**
 * The host bridge, protocol 1.0: messages between the
 * Snap4ID page (in the host's WebView) and the host app. This module is the only place the message types are declared
 * (constitution V; checked by tools/check_repo.py).
 *
 * Forward compatibility: payload objects drop unknown keys (Zod's default strip), never reject them, so a 1.0 receiver
 * accepts a 1.x sender's additive fields. An unknown message type is a parse failure of kind `unknown_type`.
 */

/** The envelope version (`v`). Only changes with a protocol major. */
export const ENVELOPE_VERSION = 1 as const;

/** The protocol version carried in `hello.protocolVersion`, `"major.minor"`. */
export const PROTOCOL_VERSION = '1.0' as const;

const PROTOCOL_VERSION_PATTERN = /^(\d+)\.(\d+)$/;

/** A `"major.minor"` protocol version. Any syntactically valid version parses; compatibility is checked separately. */
export const ProtocolVersionSchema = z
  .string()
  .regex(PROTOCOL_VERSION_PATTERN, 'protocol version must be "major.minor"');

/** The major of a `"major.minor"` version, or null when the string is not one. */
export function protocolMajor(version: string): number | null {
  const match = PROTOCOL_VERSION_PATTERN.exec(version);
  return match ? Number(match[1]) : null;
}

/** True when `version` has this package's major (any `1.x`). A receiver answers anything else with `unsupported_protocol`. */
export function isCompatibleProtocol(version: string): boolean {
  return protocolMajor(version) === protocolMajor(PROTOCOL_VERSION);
}

/** Messages the page sends to the host. */
export const WebToHost = {
  hello: 'hello',
  jobCreated: 'job.created',
  purchaseRequest: 'purchase.request',
  jobCompleted: 'job.completed',
  artifactSave: 'artifact.save',
  artifactShare: 'artifact.share',
  canGoBack: 'canGoBack',
  stepChanged: 'stepChanged',
  close: 'close',
  error: 'error',
} as const;

/** Messages the host sends to the page. */
export const HostToWeb = {
  hello: 'hello',
  purchaseResult: 'purchase.result',
  priceResult: 'price.result',
  back: 'back',
  consentChanged: 'consent.changed',
  error: 'error',
} as const;

/** A Snap4ID job id (`^(?:[a-z]{2}-)?<uuid>$`), as a pattern so it survives the JSON Schema export. */
export const JobIdSchema = z.string().regex(JOB_ID_PATTERN, 'not a Snap4ID job id');

/** How the purchase is turned into an unlock: Snap4ID's purchase verifier, or the partner's own backend. */
export const TrustMode = { verifier: 'verifier', backend: 'backend' } as const;
export const TrustModeSchema = z.enum([TrustMode.verifier, TrustMode.backend]);
export type TrustMode = z.infer<typeof TrustModeSchema>;

/** The host platform. `test` is sent only by fake-store / test hosts; release builds never send it. */
export const Platform = { ios: 'ios', android: 'android', test: 'test' } as const;
export const PlatformSchema = z.enum([Platform.ios, Platform.android, Platform.test]);
export type Platform = z.infer<typeof PlatformSchema>;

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

export const PurchaseStatus = {
  succeeded: 'succeeded',
  cancelled: 'cancelled',
  failed: 'failed',
  pending: 'pending',
  busy: 'busy',
} as const;
export const PurchaseStatusSchema = z.enum([
  PurchaseStatus.succeeded,
  PurchaseStatus.cancelled,
  PurchaseStatus.failed,
  PurchaseStatus.pending,
  PurchaseStatus.busy,
]);
export type PurchaseStatus = z.infer<typeof PurchaseStatusSchema>;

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

/** One request per payment ref; `storeBinding` fields both equal `paymentRef`. */
export const PurchaseRequestSchema = z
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
export type PurchaseRequest = z.infer<typeof PurchaseRequestSchema>;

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
  platform: PlatformSchema,
  appVersion: z.string().min(1),
  consent: ConsentSchema.optional(),
  capabilities: CapabilitiesSchema.optional(),
  doneScreen: DoneScreenSchema.optional(),
  theme: HelloThemeField,
  copy: HelloCopyField,
});
export type HostHello = z.infer<typeof HostHelloSchema>;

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
 * The host's store price for the product the page named in `hello.productIds`: a reply to the
 * page's `hello` (`replyTo` = its id), sent after the host `hello`, so the price lookup never delays the handshake.
 * `products` is keyed by the product id the host priced (the one for its store); empty when the host has no price
 * (no id for its store, not found, store error): the page then shows no price. Display only.
 */
export const PriceResultSchema = z.object({ products: ProductPricesSchema });
export type PriceResult = z.infer<typeof PriceResultSchema>;

/** Payload schemas, page → host. */
export const WebToHostPayloads = {
  [WebToHost.hello]: PageHelloSchema,
  [WebToHost.jobCreated]: z.object({ jobId: JobIdSchema }),
  [WebToHost.purchaseRequest]: PurchaseRequestSchema,
  [WebToHost.jobCompleted]: JobCompletedSchema,
  [WebToHost.artifactSave]: z.object({ jobId: JobIdSchema, code: z.string().min(1) }),
  [WebToHost.artifactShare]: z.object({ jobId: JobIdSchema, code: z.string().min(1) }),
  [WebToHost.canGoBack]: z.object({ canGoBack: z.boolean() }),
  [WebToHost.stepChanged]: z.object({ step: StepSchema, title: z.string().optional() }),
  [WebToHost.close]: z.object({}),
  [WebToHost.error]: PageErrorSchema,
} as const;

/** Payload schemas, host → page. */
export const HostToWebPayloads = {
  [HostToWeb.hello]: HostHelloSchema,
  [HostToWeb.purchaseResult]: PurchaseResultSchema,
  [HostToWeb.priceResult]: PriceResultSchema,
  [HostToWeb.back]: z.object({}),
  [HostToWeb.consentChanged]: z.object({ consent: ConsentSchema }),
  [HostToWeb.error]: HostErrorSchema,
} as const;

export type WebToHostType = (typeof WebToHost)[keyof typeof WebToHost];
export type HostToWebType = (typeof HostToWeb)[keyof typeof HostToWeb];
export type WebToHostPayload<T extends WebToHostType> = z.infer<(typeof WebToHostPayloads)[T]>;
export type HostToWebPayload<T extends HostToWebType> = z.infer<(typeof HostToWebPayloads)[T]>;

interface EnvelopeBase {
  v: typeof ENVELOPE_VERSION;
  id: string;
  /**
   * Present on replies (`hello` and `price.result` from the host to the page's `hello`, `purchase.result` to a
   * request); absent on unsolicited messages.
   */
  replyTo?: string;
}
export type WebToHostMessage = {
  [T in WebToHostType]: EnvelopeBase & { type: T; payload: WebToHostPayload<T> };
}[WebToHostType];
export type HostToWebMessage = {
  [T in HostToWebType]: EnvelopeBase & { type: T; payload: HostToWebPayload<T> };
}[HostToWebType];

const EnvelopeSchema = z.object({
  v: z.number(),
  id: z.string().min(1),
  type: z.string().min(1),
  payload: z.unknown(),
  replyTo: z.string().min(1).optional(),
});

/** Why a raw message failed to parse. */
export const ParseFailureKind = {
  notJson: 'not_json',
  badEnvelope: 'bad_envelope',
  unsupportedVersion: 'unsupported_version',
  unknownType: 'unknown_type',
  invalidPayload: 'invalid_payload',
} as const;
export type ParseFailureKind = (typeof ParseFailureKind)[keyof typeof ParseFailureKind];

export interface ParseFailure {
  ok: false;
  kind: ParseFailureKind;
  error: string;
  id?: string;
  type?: string;
  /** The sender waits for a reply (`hello`, `purchase.request`): answer with an `error` carrying `replyTo`. */
  replyExpected: boolean;
}
export type ParseResult<M> = { ok: true; message: M } | ParseFailure;

/** Message types whose sender waits for a reply; an invalid one is answered with an `error`. */
const EXPECTS_REPLY = new Set<string>([WebToHost.hello, WebToHost.purchaseRequest]);

function parseWith<M>(raw: unknown, payloads: Record<string, z.ZodType>): ParseResult<M> {
  try {
    let data: unknown = raw;
    if (typeof raw === 'string') {
      try {
        data = JSON.parse(raw);
      } catch {
        return { ok: false, kind: ParseFailureKind.notJson, error: 'not JSON', replyExpected: false };
      }
    }
    const envelope = EnvelopeSchema.safeParse(data);
    if (!envelope.success) {
      return {
        ok: false,
        kind: ParseFailureKind.badEnvelope,
        error: `bad envelope: ${envelope.error.issues[0]?.message ?? 'envelope'}`,
        replyExpected: false,
      };
    }
    const { v, id, type, payload, replyTo } = envelope.data;
    const replyExpected = EXPECTS_REPLY.has(type);
    if (v !== ENVELOPE_VERSION) {
      return {
        ok: false,
        kind: ParseFailureKind.unsupportedVersion,
        error: `unsupported envelope version ${v}`,
        id,
        type,
        replyExpected,
      };
    }
    const schema = Object.hasOwn(payloads, type) ? payloads[type] : undefined;
    if (!schema) {
      return {
        ok: false,
        kind: ParseFailureKind.unknownType,
        error: `unknown message type ${type}`,
        id,
        type,
        replyExpected,
      };
    }
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      return {
        ok: false,
        kind: ParseFailureKind.invalidPayload,
        error: `invalid ${type}: ${parsed.error.issues[0]?.message ?? 'payload'}`,
        id,
        type,
        replyExpected,
      };
    }
    const message = { v: ENVELOPE_VERSION, id, type, payload: parsed.data, ...(replyTo ? { replyTo } : {}) };
    return { ok: true, message: message as M };
  } catch (error) {
    // Defensive: nothing above should throw, but a parser of untrusted input must never do so.
    return {
      ok: false,
      kind: ParseFailureKind.badEnvelope,
      error: `unparseable: ${error instanceof Error ? error.message : String(error)}`,
      replyExpected: false,
    };
  }
}

/** Parse and validate a message the host received from the page. Never throws. */
export function parseWebToHost(raw: unknown): ParseResult<WebToHostMessage> {
  return parseWith<WebToHostMessage>(raw, WebToHostPayloads);
}

/** Parse and validate a message the page received from the host. Never throws. */
export function parseHostToWeb(raw: unknown): ParseResult<HostToWebMessage> {
  return parseWith<HostToWebMessage>(raw, HostToWebPayloads);
}

export interface CreateOptions {
  id?: string;
  replyTo?: string;
}

function envelope<T extends string, P>(type: T, payload: P, options: CreateOptions) {
  return {
    v: ENVELOPE_VERSION,
    id: options.id ?? randomUuid(),
    type,
    payload,
    ...(options.replyTo ? { replyTo: options.replyTo } : {}),
  };
}

/** Build a validated page → host message. Throws if the payload does not match the contract. */
export function createWebToHost<T extends WebToHostType>(
  type: T,
  payload: WebToHostPayload<T>,
  options: CreateOptions = {},
): Extract<WebToHostMessage, { type: T }> {
  const parsed = (WebToHostPayloads[type] as z.ZodType).parse(payload);
  return envelope(type, parsed, options) as unknown as Extract<WebToHostMessage, { type: T }>;
}

/** Build a validated host → page message. Throws if the payload does not match the contract. */
export function createHostToWeb<T extends HostToWebType>(
  type: T,
  payload: HostToWebPayload<T>,
  options: CreateOptions = {},
): Extract<HostToWebMessage, { type: T }> {
  const parsed = (HostToWebPayloads[type] as z.ZodType).parse(payload);
  return envelope(type, parsed, options) as unknown as Extract<HostToWebMessage, { type: T }>;
}
