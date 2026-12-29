import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import {
  Platform,
  PlatformSchema,
  Surface,
  WebPayment,
  isJobId,
  randomUuid,
  storeBindingFor,
} from '@snap4id-sdk/embed-protocol';
import {
  createMemoryNonceStore,
  verifyRequest,
  type KeyResolver,
  type NonceStore,
} from '@snap4id-sdk/embed-protocol/node';
import { faultAnswer, parseFaults, type Fault } from './faults';
import { loadSampleFiles } from './files';
import { ClientEvent, JobStatus, JobStore, type JobOrigin, type Payment, type StoredJob } from './jobs';
import { VERIFIED_HEADER } from '../shared';
import { DEFAULT_PARTNERS, embedConfigOf, findPartner, keyRegistry, type PartnerTable } from './partners';
import { checkReceipt, parseVerifierRequest } from './receipts';
import { partnerJobOf } from './partner-job';
import { DEFAULT_ALLOWED_ENVIRONMENTS, UnlockError, decideUnlock, parseUnlockBody, type UnlockOutcome } from './unlock';
import { createWebhookDispatcher, type WebhookDispatcher } from './webhook-dispatch';
import { WEBHOOK_KEYS_MAX_AGE_SECONDS, webhookKeysBody, type WebhookSigningKey } from './webhook-keys';

/** A public key with its id, as `loadTestKeys()` gives the `partner` and `verifier` pairs. */
export interface PublicKeyRef {
  keyId: string;
  publicKeyPem: string;
}

export interface ServerOptions {
  port?: number;
  host?: string;
  localDir: string;
  /**
   * The test keys registered for every table partner (`partner` → label `partner`, `verifier` → label
   * `snap4id-verifier`). The verifier stand-in records `verifier.keyId` as `unlocked_by_key_id`.
   */
  testKeys: { partner: PublicKeyRef; verifier: PublicKeyRef; webhook: WebhookSigningKey };
  /** Partner table; default the built-in test partners (`defaultPartners`). */
  partners?: PartnerTable;
  /** Key registry for signing v1; default: `testKeys` registered for every active partner of the table. */
  keys?: KeyResolver;
  /** Nonce store; default in memory (cleared by `/test/reset`). */
  nonces?: NonceStore;
  /** Allowed unlock environments; default `production, sandbox, xcode, test`. */
  allowedEnvironments?: readonly string[];
  /** Job (and download link) lifetime; default 30 days. */
  jobTtlMs?: number;
  /** Clock, injectable for expiry and skew tests. */
  now?: () => number;
  /** Folder with `index.html` and `page.js`. */
  publicDir?: string;
  /** Serve HTTPS with this certificate and key (PEM). */
  tls?: { cert: string; key: string };
  /** The built website script (`v1.js`); default: the one the build script writes. */
  webScript?: string;
  /** Test seams of the `job.paid` dispatcher (defaults: global `fetch`, real timers; `now` is shared). */
  webhookFetch?: typeof fetch;
  webhookSleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Server-side log (refusal reasons that are never sent to callers); default `console.warn`. */
  log?: (message: string) => void;
}

export interface FakePageServer {
  server: Server;
  store: JobStore;
  webhooks: WebhookDispatcher;
  listen(): Promise<{ port: number; url: string }>;
  close(): Promise<void>;
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_JOB_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 1_000_000;
const PARTNER_ID_RE = /^[\w-]+$/;
const EMBED_RE = /^\/embed\/([\w-]+)(?:\/job\/([\w-]+))?\/?$/;
const EMBED_CONFIG_RE = /^\/api\/v1\/embed\/partners\/([^/]+)$/;
const JOB_RE = /^\/api\/jobs\/([\w-]+)(?:\/(process|payment-start|payment-update|payment-complete|fake-pay))?$/;
const FILE_RE = /^\/files\/([\w-]+)\/([\w.-]+)$/;
const UNLOCK_RE = /^\/api\/v1\/partner\/jobs\/([^/]+)\/unlock$/;
const PARTNER_JOB_RE = /^\/api\/v1\/partner\/jobs\/([^/]+)$/;
const WEBHOOK_KEYS_PATH = '/api/v1/partner/webhook-keys';
const VERIFIER_PATH = '/verifier/v1/receipts';
const WEB_SCRIPT_PATH = '/web-embed/v1.js';
const WEB_SCRIPT_MAX_AGE_SECONDS = 300;
const JSON_TYPE = 'application/json; charset=utf-8';
const JS_TYPE = 'text/javascript; charset=utf-8';
/** A payment the fake can be told to play in `snap4id` mode. */
const FakePayOutcome = { paid: 'paid', declined: 'declined' } as const;

type Json = Record<string, unknown>;

const errorBody = (code: string): Json => ({ error: { code } });

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

function send(res: ServerResponse, status: number, body: string | Buffer, type: string): void {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  send(res, status, JSON.stringify(body), JSON_TYPE);
}

const sendError = (res: ServerResponse, status: number, code: string): void => sendJson(res, status, errorBody(code));

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'body_too_large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseJson(raw: string): Json | null {
  if (raw.trim() === '') return {};
  try {
    const data: unknown = JSON.parse(raw);
    return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Json) : null;
  } catch {
    return null;
  }
}

/** A path segment decoded, or as-is when its percent-encoding is broken (it then matches nothing). */
function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function createServer(options: ServerOptions): FakePageServer {
  const now = options.now ?? Date.now;
  const log = options.log ?? ((message: string) => console.warn(`[fake-snap4id] ${message}`));
  const partners = options.partners ?? DEFAULT_PARTNERS;
  const keys =
    options.keys ??
    keyRegistry(partners, [
      { ...options.testKeys.partner, label: 'partner' },
      { ...options.testKeys.verifier, label: 'snap4id-verifier' },
    ]);
  let nonces = options.nonces ?? createMemoryNonceStore();
  const allowedEnvironments = options.allowedEnvironments ?? DEFAULT_ALLOWED_ENVIRONMENTS;
  const jobTtlMs = options.jobTtlMs ?? DEFAULT_JOB_TTL_MS;
  const store = new JobStore(options.localDir);
  const files = loadSampleFiles();
  const webhooks = createWebhookDispatcher({
    key: options.testKeys.webhook,
    readJob: (jobId) => store.get(jobId),
    writeJob: (job) => store.update(job),
    ...(options.webhookFetch ? { fetch: options.webhookFetch } : {}),
    ...(options.webhookSleep ? { sleep: options.webhookSleep } : {}),
    now,
    log,
  });
  // Per-server secret: file URLs carry an HMAC over job, file and expiry, like Snap4ID's signed URLs.
  const urlSecret = randomBytes(32);
  const signFile = (jobId: string, filename: string, expires: number): string =>
    createHmac('sha256', urlSecret).update(`${jobId}\n${filename}\n${expires}`).digest('base64url');
  const validSignature = (jobId: string, filename: string, expires: number, sig: string | null): boolean => {
    if (!sig) return false;
    const expected = Buffer.from(signFile(jobId, filename, expires));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
  };
  let faults: Fault[] = [];
  const scheme = options.tls ? 'https' : 'http';
  const webScript = options.webScript ?? fileURLToPath(new URL('../../dist/v1.js', import.meta.url));
  const publicDir = options.publicDir ?? fileURLToPath(new URL('../../public/', import.meta.url));
  // The bundle is a build output: `dist/` is the preferred home (repository checks skip it), `public/` also works.
  const pageScriptCandidates = [
    ...(options.publicDir ? [] : [fileURLToPath(new URL('../../dist/page.js', import.meta.url))]),
    `${publicDir}/page.js`,
  ];

  /**
   * The job as the client sees it. `expiresAt` (top level) is the job's expiry; once paid, every artifact has a URL
   * expiring then (same value, so the page's `waitForLinks` sees complete links on the first read).
   */
  function present(job: StoredJob, origin: string): Json {
    const expires = Date.parse(job.expiresAt);
    const artifacts =
      job.status === JobStatus.paid
        ? job.artifacts.map((a) => ({
            ...a,
            url: `${origin}/files/${job.jobId}/${a.filename}?expires=${expires}&sig=${signFile(job.jobId, a.filename, expires)}`,
            expiresAt: job.expiresAt,
          }))
        : [];
    const { paymentRefs: _refs, ...visible } = job;
    return { ...visible, artifacts };
  }

  function servePage(res: ServerResponse): void {
    const file = `${publicDir}/index.html`;
    if (!existsSync(file)) return send(res, 503, 'public/index.html missing', 'text/plain');
    send(res, 200, readFileSync(file), 'text/html; charset=utf-8');
  }

  function servePageScript(res: ServerResponse): void {
    const file = pageScriptCandidates.find((candidate) => existsSync(candidate));
    if (!file) return send(res, 503, 'page.js not built: run the build script', 'text/plain');
    send(res, 200, readFileSync(file), JS_TYPE);
  }

  function serveWebScript(res: ServerResponse): void {
    if (!existsSync(webScript)) return send(res, 503, 'v1.js not built: run the build script', 'text/plain');
    res.writeHead(200, { 'content-type': JS_TYPE, 'cache-control': `public, max-age=${WEB_SCRIPT_MAX_AGE_SECONDS}` });
    res.end(readFileSync(webScript));
  }

  function serveEmbedConfig(req: IncomingMessage, res: ServerResponse, partnerId: string, origin: string): void {
    const partner = findPartner(partners, safeDecode(partnerId));
    if (!partner || partner.status !== 'active') return sendError(res, 404, 'not_found');
    // Stands in for App Check, whose failure shows on this request, the first one that needs it.
    if (partner.failsVerification && req.headers[VERIFIED_HEADER] === undefined) {
      return sendError(res, 401, 'verification_failed');
    }
    sendJson(res, 200, embedConfigOf(partner, `${origin}/verifier`));
  }

  /** `{ partnerId, surface }`: the surface must be one the partner has; the server picks who is paid. */
  async function createJob(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = parseJson(await readBody(req));
    const partnerId = body?.partnerId;
    if (typeof partnerId !== 'string' || !PARTNER_ID_RE.test(partnerId)) {
      return sendError(res, 400, 'invalid_partner_id');
    }
    const surface = body?.surface;
    if (surface !== Surface.app && surface !== Surface.web) return sendError(res, 400, 'invalid_request');
    const partner = findPartner(partners, partnerId);
    let origin: JobOrigin | undefined;
    if (surface === Surface.web) {
      if (partner?.web && partner.status === 'active') origin = { surface, webPayment: partner.web.payment };
    } else if (partner?.products) origin = { surface };
    if (!origin) return sendError(res, 400, 'embed_partner_invalid');
    sendJson(res, 201, { jobId: store.create(partnerId, now(), jobTtlMs, origin).jobId });
  }

  /** The platform of a payment call, when it fits where the job was made; else the answer is already sent. */
  function platformOf(job: StoredJob, data: unknown, res: ServerResponse) {
    const platform = PlatformSchema.safeParse(isRecord(data) ? data.platform : undefined);
    if (!platform.success) return void sendError(res, 400, 'invalid_request');
    if ((platform.data === Platform.web) !== (job.surface === Surface.web)) {
      return void sendError(res, 400, UnlockError.invalidPlatform);
    }
    return platform.data;
  }

  /**
   * `payment-start { data: { platform } }`: a fresh payment ref per call; earlier refs stay valid. A website in
   * `snap4id` mode gets a `stripe` payment instead.
   */
  async function paymentStart(job: StoredJob, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = parseJson(await readBody(req));
    const platform = platformOf(job, body?.data, res);
    if (!platform) return;
    if (job.status !== JobStatus.processed && job.status !== JobStatus.payment) {
      return sendError(res, 409, 'job_not_payable');
    }
    const partner = findPartner(partners, job.partnerId);
    const event = job.payment?.data.last_client_event;
    const last = event ? { last_client_event: event } : {};
    const paymentRef = randomUuid();
    const paymentRefs = [...job.paymentRefs, paymentRef];
    const start = { ...last, payment_ref: paymentRef, ref_count: paymentRefs.length };
    let payment: Payment;
    if (platform === Platform.web) {
      // A partner switched off since the job was made can't take a payment on it.
      if (!partner?.web || partner.status !== 'active') return sendError(res, 409, 'job_not_payable');
      if (job.webPayment === WebPayment.snap4id) {
        payment = { provider: 'stripe', status: 'started', data: last };
        store.update({ ...job, status: JobStatus.payment, payment });
        return sendJson(res, 200, { payment });
      }
      payment = { provider: 'host', status: 'started', data: { ...start, platform } };
    } else {
      const productId = partner?.products?.[platform];
      if (!productId) return sendError(res, 409, 'job_not_payable');
      const binding = storeBindingFor(paymentRef);
      payment = {
        provider: 'host',
        status: 'started',
        data: {
          ...start,
          product_id: productId,
          store_binding: {
            app_account_token: binding.appAccountToken,
            obfuscated_profile_id: binding.obfuscatedProfileId,
          },
          platform,
        },
      };
    }
    store.update({ ...job, status: JobStatus.payment, paymentRefs, payment });
    sendJson(res, 200, { payment });
  }

  /** `payment-update { data: { event, platform } }`: diagnostics only, never changes the paid state. */
  async function paymentUpdate(job: StoredJob, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = parseJson(await readBody(req));
    const data = isRecord(body?.data) ? body.data : undefined;
    const event = Object.values(ClientEvent).find((e) => e === data?.event);
    if (!event) return sendError(res, 400, 'invalid_request');
    if (!platformOf(job, data, res)) return;
    if (!job.payment) return sendError(res, 409, 'job_not_payable');
    const payment = { ...job.payment, data: { ...job.payment.data, last_client_event: event } } as Payment;
    store.update({ ...job, payment });
    sendJson(res, 200, { payment });
  }

  /** `fake-pay { outcome }`: stands in for Stripe, for `snap4id` jobs that started a payment. */
  async function fakePay(job: StoredJob, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = parseJson(await readBody(req));
    const outcome = Object.values(FakePayOutcome).find((o) => o === body?.outcome);
    if (!outcome) return sendError(res, 400, 'invalid_request');
    if (job.payment?.provider !== 'stripe') return sendError(res, 409, 'job_not_payable');
    if (job.status === JobStatus.paid) return sendJson(res, 200, { payment: job.payment });
    const paid = outcome === FakePayOutcome.paid;
    const payment: Payment = {
      ...job.payment,
      status: paid ? 'succeeded' : 'failed',
      data: { ...job.payment.data, ...(paid ? { verified_at: new Date(now()).toISOString() } : {}) },
    };
    const next: StoredJob = { ...job, status: paid ? JobStatus.paid : job.status, payment };
    store.update(next);
    webhooks.dispatch(next, findPartner(partners, next.partnerId)?.webhookUrl);
    sendJson(res, 200, { payment });
  }

  /** `payment-complete {}`: no evidence; `200 { payment }` once paid, the retryable `409 awaiting_unlock` before. */
  async function paymentComplete(job: StoredJob, req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!parseJson(await readBody(req))) return sendError(res, 400, 'invalid_request');
    if (job.status !== JobStatus.paid || !job.payment) return sendError(res, 409, 'awaiting_unlock');
    sendJson(res, 200, { payment: job.payment });
  }

  async function handleJobRoute(
    method: string,
    match: RegExpExecArray,
    req: IncomingMessage,
    res: ServerResponse,
    origin: string,
  ): Promise<void> {
    const [, jobId = '', action] = match;
    const job = isJobId(jobId) ? store.get(jobId) : undefined;
    if (!job) return sendError(res, 404, 'job_not_found');
    if (method === 'GET' && !action) return sendJson(res, 200, present(job, origin));
    if (method !== 'POST' || !action) return sendError(res, 405, 'method_not_allowed');
    switch (action) {
      case 'process': {
        const next = job.status === JobStatus.created ? { ...job, status: JobStatus.processed } : job;
        if (next !== job) store.update(next);
        return sendJson(res, 200, present(next, origin));
      }
      case 'payment-start':
        return paymentStart(job, req, res);
      case 'payment-update':
        return paymentUpdate(job, req, res);
      case 'fake-pay':
        return fakePay(job, req, res);
      default:
        return paymentComplete(job, req, res);
    }
  }

  function serveFile(
    res: ServerResponse,
    jobId: string,
    filename: string,
    expires: string | null,
    sig: string | null,
  ): void {
    const job = store.get(jobId);
    const content = files.get(filename);
    if (!job || job.status !== JobStatus.paid || !content || !job.artifacts.some((a) => a.filename === filename)) {
      return sendError(res, 404, 'not_found');
    }
    const expiresAt = Number(expires);
    if (expires === null || !Number.isFinite(expiresAt)) return sendError(res, 400, 'missing_expires');
    if (!validSignature(jobId, filename, expiresAt, sig)) return sendError(res, 403, 'bad_signature');
    if (expiresAt <= now()) return sendError(res, 410, 'expired');
    send(res, 200, content.bytes, content.mimeType);
  }

  function persist(outcome: UnlockOutcome): void {
    if (outcome.write) {
      const write = outcome.write;
      store.record(write.key, write.entry, 'job' in write ? write.job : undefined);
      if ('job' in write) webhooks.dispatch(write.job, findPartner(partners, write.job.partnerId)?.webhookUrl);
    }
  }

  /** Apply an unlock decision's writes, then answer with its body or error. */
  function finishUnlock(res: ServerResponse, outcome: UnlockOutcome, onPaid: (body: Json) => Json): void {
    persist(outcome);
    if (!outcome.ok) return sendError(res, outcome.status, outcome.code);
    sendJson(res, 200, onPaid(outcome.body));
  }

  /**
   * Signing v1 for a Partner API call: the caller's `partnerId` and `keyId`, or the answer already sent (`401` with the
   * reason in the server log only, `503` for a failing key registry or nonce store).
   */
  async function authenticate(
    req: IncomingMessage,
    res: ServerResponse,
    rawBody: string,
    label: string,
  ): Promise<{ partnerId: string; keyId: string } | undefined> {
    let verified: Awaited<ReturnType<typeof verifyRequest>>;
    try {
      verified = await verifyRequest({
        headers: req.headers,
        method: req.method ?? 'GET',
        path: req.url ?? '',
        body: rawBody,
        now: now(),
        keys,
        nonces,
      });
    } catch (error) {
      // A failing key registry or nonce store is an outage, not a refusal.
      log(`${label}: key lookup failed (${error instanceof Error ? error.message : String(error)})`);
      sendError(res, 503, 'unavailable');
      return undefined;
    }
    if (!verified.ok) {
      log(`${label}: unauthorized (${verified.reason})`);
      sendError(res, 401, UnlockError.unauthorized);
      return undefined;
    }
    return { partnerId: verified.partnerId, keyId: verified.keyId };
  }

  /** `POST /api/v1/partner/jobs/{id}/unlock`: signing v1, then the Partner API decision order. */
  async function handleUnlock(jobId: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const rawBody = await readBody(req);
    const caller = await authenticate(req, res, rawBody, `unlock ${jobId}`);
    if (!caller) return;
    const request = parseUnlockBody(rawBody);
    if (!request) return sendError(res, 400, UnlockError.invalidRequest);
    const id = safeDecode(jobId);
    const fault = faults.shift();
    if (fault?.delayMs) await new Promise((resolve) => setTimeout(resolve, fault.delayMs));
    const refusal = fault && faultAnswer(fault);
    if (refusal) {
      log(`unlock ${id}: fault ${refusal.status} ${refusal.code}`);
      if (fault.drop) return void res.destroy();
      return sendError(res, refusal.status, refusal.code);
    }
    const outcome = decideUnlock({
      partnerId: caller.partnerId,
      keyId: caller.keyId,
      job: isJobId(id) ? store.get(id) : undefined,
      request,
      partners,
      allowedEnvironments,
      transaction: (key) => store.transaction(key),
      now: now(),
    });
    if (!outcome.ok) log(`unlock ${id}: ${outcome.code}`);
    if (!fault?.drop) return finishUnlock(res, outcome, (body) => body);
    // The unlock happens and its answer is lost.
    persist(outcome);
    res.destroy();
  }

  /** `GET /api/v1/partner/jobs/{id}`: signed like unlock; a missing and a foreign job answer the same `404`. */
  async function handlePartnerJob(jobId: string, req: IncomingMessage, res: ServerResponse, origin: string) {
    const caller = await authenticate(req, res, await readBody(req), `get job ${jobId}`);
    if (!caller) return;
    const id = safeDecode(jobId);
    const job = partnerJobOf(isJobId(id) ? store.get(id) : undefined, caller.partnerId, (stored, artifact) => {
      const expires = Date.parse(stored.expiresAt);
      return `${origin}/files/${stored.jobId}/${artifact.filename}?expires=${expires}&sig=${signFile(stored.jobId, artifact.filename, expires)}`;
    });
    if (!job) return sendError(res, 404, UnlockError.notFound);
    sendJson(res, 200, job);
  }

  /** `GET /api/v1/partner/webhook-keys`: unsigned, public, cacheable. */
  function serveWebhookKeys(res: ServerResponse): void {
    res.writeHead(200, {
      'content-type': JSON_TYPE,
      'cache-control': `public, max-age=${WEBHOOK_KEYS_MAX_AGE_SECONDS}`,
    });
    res.end(JSON.stringify(webhookKeysBody(options.testKeys.webhook)));
  }

  /** `POST /verifier/v1/receipts`: the purchase verifier stand-in, unlocking in process. */
  async function handleVerifier(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const request = parseVerifierRequest(await readBody(req));
    if (!request) return sendError(res, 400, 'invalid_request');
    const check = checkReceipt(request, partners, allowedEnvironments);
    if (!check.ok) {
      log(`verifier ${request.jobId}: ${check.code}`);
      return sendError(res, check.status, check.code);
    }
    const outcome = decideUnlock({
      partnerId: request.partnerId,
      keyId: options.testKeys.verifier.keyId,
      job: isJobId(check.jobId) ? store.get(check.jobId) : undefined,
      request: check.unlock,
      partners,
      allowedEnvironments,
      transaction: (key) => store.transaction(key),
      now: now(),
    });
    if (!outcome.ok) log(`verifier ${request.jobId}: ${outcome.code}`);
    finishUnlock(res, outcome, () => ({ status: 'paid' }));
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const origin = `${scheme}://${req.headers.host ?? `${DEFAULT_HOST}:${options.port ?? 0}`}`;
    if (method === 'GET' && EMBED_RE.test(path)) return servePage(res);
    if (method === 'GET' && path === '/page.js') return servePageScript(res);
    if (method === 'GET' && path === WEB_SCRIPT_PATH) return serveWebScript(res);
    const configMatch = EMBED_CONFIG_RE.exec(path);
    if (method === 'GET' && configMatch) return serveEmbedConfig(req, res, configMatch[1] as string, origin);
    if (method === 'POST' && path === '/api/jobs') return createJob(req, res);
    const jobMatch = JOB_RE.exec(path);
    if (jobMatch) return handleJobRoute(method, jobMatch, req, res, origin);
    const fileMatch = FILE_RE.exec(path);
    if (method === 'GET' && fileMatch) {
      return serveFile(
        res,
        fileMatch[1] as string,
        fileMatch[2] as string,
        url.searchParams.get('expires'),
        url.searchParams.get('sig'),
      );
    }
    const unlockMatch = UNLOCK_RE.exec(path);
    if (method === 'POST' && unlockMatch) return handleUnlock(unlockMatch[1] as string, req, res);
    const partnerJobMatch = PARTNER_JOB_RE.exec(path);
    if (method === 'GET' && partnerJobMatch) return handlePartnerJob(partnerJobMatch[1] as string, req, res, origin);
    if (method === 'GET' && path === WEBHOOK_KEYS_PATH) return serveWebhookKeys(res);
    if (method === 'POST' && path === VERIFIER_PATH) return handleVerifier(req, res);
    if (method === 'POST' && path === '/test/faults') {
      const queued = parseFaults(parseJson(await readBody(req)));
      if (!queued) return sendError(res, 400, 'invalid_request');
      faults.push(...queued);
      return sendJson(res, 200, { ok: true, queued: faults.length });
    }
    if (method === 'POST' && path === '/test/reset') {
      webhooks.reset();
      store.clear();
      faults = [];
      if (!options.nonces) nonces = createMemoryNonceStore();
      return sendJson(res, 200, { ok: true });
    }
    sendError(res, 404, 'not_found');
  }

  const handle = (req: IncomingMessage, res: ServerResponse): void => {
    route(req, res).catch((error: unknown) => {
      if (res.headersSent) return void res.end();
      if (error instanceof HttpError) return sendError(res, error.status, error.code);
      log(`internal error: ${error instanceof Error ? error.message : String(error)}`);
      sendError(res, 500, 'internal');
    });
  };
  const server: Server = options.tls ? createHttpsServer(options.tls, handle) : createHttpServer(handle);

  return {
    server,
    store,
    webhooks,
    listen: () =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(options.port ?? 0, options.host ?? DEFAULT_HOST, () => {
          const { port } = server.address() as AddressInfo;
          resolve({ port, url: `${scheme}://${options.host ?? DEFAULT_HOST}:${port}` });
        });
      }),
    close: () =>
      new Promise((resolve, reject) => {
        webhooks.reset();
        if (!server.listening) return resolve();
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
