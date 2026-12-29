import { ENVELOPE_VERSION, HostToWeb, WebToHost, type HostToWebType, type WebToHostType } from '../src';

/** Build an unsigned compact JWS with the given payload, as StoreKit's local testing would hand out (signature ignored). */
export function fakeJws(payload: object): string {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${enc({ alg: 'ES256', x5c: [] })}.${enc(payload)}.c2ln`;
}
export const UUID = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f';
export const ZONED = `eu-${UUID}`;

/** A lower-case UUID v4 payment ref, and a second one for mismatch cases. */
export const REF = '9b1d2c3e-4f5a-4b6c-8d7e-0f1a2b3c4d5e';
export const OTHER_REF = '1a2b3c4d-5e6f-4a7b-9c8d-e0f1a2b3c4d5';

/** A raw envelope as JSON, for feeding the parsers. */
export function envelopeJson(type: string, payload: unknown, extra: object = {}): string {
  return JSON.stringify({ v: ENVELOPE_VERSION, id: 'm-1', type, payload, ...extra });
}

export const sampleArtifact = {
  code: 'photo',
  title: 'Photo',
  mimeType: 'image/jpeg',
  filename: 'photo.jpg',
  url: 'http://127.0.0.1:8090/files/x/photo.jpg?expires=1',
  expiresAt: '2026-11-13T11:00:00Z',
};

export const sampleFakeReceipt = {
  kind: 'fake' as const,
  testOnly: true as const,
  transactionId: 't-1',
  productId: 'photo_pass',
  accountToken: REF,
  purchasedAt: '2026-11-13T10:00:00Z',
};

/** One valid payload per page → host type. */
export const validWebToHost: Record<WebToHostType, unknown> = {
  [WebToHost.hello]: { protocolVersion: '1.0', page: { partnerId: 'test-verifier' }, trustMode: 'verifier' },
  [WebToHost.jobCreated]: { jobId: ZONED },
  [WebToHost.purchaseRequest]: {
    jobId: ZONED,
    productId: 'photo_pass',
    paymentRef: REF,
    storeBinding: { appAccountToken: REF, obfuscatedProfileId: REF },
  },
  [WebToHost.jobCompleted]: { jobId: ZONED, orderCode: 'ABC123', artifacts: [sampleArtifact] },
  [WebToHost.artifactSave]: { jobId: ZONED, code: 'photo' },
  [WebToHost.artifactShare]: { jobId: ZONED, code: 'photo' },
  [WebToHost.canGoBack]: { canGoBack: true },
  [WebToHost.stepChanged]: { step: 'payment', title: 'Pay' },
  [WebToHost.close]: {},
  [WebToHost.error]: { code: 'maintenance', fatal: false, message: 'kill switch' },
};

/** One invalid payload per page → host type. */
export const invalidWebToHost: Record<WebToHostType, unknown> = {
  [WebToHost.hello]: { protocolVersion: '1.0', page: {} },
  [WebToHost.jobCreated]: { jobId: 'nope' },
  [WebToHost.purchaseRequest]: { jobId: ZONED, productId: 'photo_pass', paymentRef: REF },
  [WebToHost.jobCompleted]: { jobId: ZONED, orderCode: 'A', artifacts: [] },
  [WebToHost.artifactSave]: { jobId: ZONED },
  [WebToHost.artifactShare]: { code: 'photo' },
  [WebToHost.canGoBack]: { canGoBack: 'yes' },
  [WebToHost.stepChanged]: { step: 'elsewhere' },
  [WebToHost.close]: 'now',
  [WebToHost.error]: { code: 'not_a_code', fatal: true },
};

/** One valid payload per host → page type. */
export const validHostToWeb: Record<HostToWebType, unknown> = {
  [HostToWeb.hello]: { protocolVersion: '1.0', platform: 'ios', appVersion: '0.1.0' },
  [HostToWeb.purchaseResult]: { jobId: ZONED, paymentRef: REF, status: 'succeeded', receipt: sampleFakeReceipt },
  [HostToWeb.priceResult]: {
    products: { photo_pass: { display_price: '19,99 zł', amount_minor: 1999, currency: 'PLN' } },
  },
  [HostToWeb.back]: {},
  [HostToWeb.consentChanged]: { consent: { statistics: true } },
  [HostToWeb.error]: { code: 'invalid_message', fatal: false },
};

/** One invalid payload per host → page type. */
export const invalidHostToWeb: Record<HostToWebType, unknown> = {
  [HostToWeb.hello]: { protocolVersion: '1.0', platform: 'windows', appVersion: '0.1.0' },
  [HostToWeb.purchaseResult]: { jobId: ZONED, status: 'succeeded' },
  [HostToWeb.priceResult]: { products: { photo_pass: { display_price: '19,99 zł', currency: 'PLN' } } },
  [HostToWeb.back]: 7,
  [HostToWeb.consentChanged]: { consent: { statistics: 'yes' } },
  [HostToWeb.error]: { code: 'maintenance', fatal: false },
};

/** Valid payloads per page → host type of the web surface, the smallest and the fullest form. */
export const validWebPageToHost: Record<WebToHostType<'web'>, unknown[]> = {
  [WebToHost.hello]: [
    { protocolVersion: '1.0', page: { partnerId: 'test-web' }, payment: 'partner' },
    { protocolVersion: '1.0', page: { partnerId: 'test-web', jobId: ZONED }, payment: 'snap4id' },
  ],
  [WebToHost.jobCreated]: [{ jobId: ZONED }, { jobId: UUID }],
  [WebToHost.purchaseRequest]: [{ jobId: ZONED, paymentRef: REF }],
  [WebToHost.jobCompleted]: [
    { jobId: ZONED, orderCode: 'ABC123', artifacts: [sampleArtifact] },
    {
      jobId: UUID,
      orderCode: 'ABC123',
      artifacts: [
        sampleArtifact,
        {
          ...sampleArtifact,
          code: 'sheet',
          title: '',
          url: 'https://files.example/x',
          expiresAt: '2026-11-13T11:00:00.5+01:00',
        },
      ],
    },
  ],
  [WebToHost.canGoBack]: [{ canGoBack: true }, { canGoBack: false }],
  [WebToHost.stepChanged]: [{ step: 'capture' }, { step: 'done', title: 'Ready' }],
  [WebToHost.close]: [{}],
  [WebToHost.error]: [
    { code: 'job_not_found', fatal: true },
    { code: 'maintenance', fatal: false, message: 'kill switch' },
    { code: 'duplicate_purchase', fatal: false, paymentRef: REF },
  ],
};

/** Invalid payloads per page → host type of the web surface. */
export const invalidWebPageToHost: Record<WebToHostType<'web'>, unknown[]> = {
  [WebToHost.hello]: [
    // An app hello: no `payment`.
    { protocolVersion: '1.0', page: { partnerId: 'test-web' }, trustMode: 'verifier' },
    { protocolVersion: '1.0', page: { partnerId: 'test-web' }, payment: 'free' },
    { protocolVersion: '1', page: { partnerId: 'test-web' }, payment: 'partner' },
    { protocolVersion: '1.0', page: { partnerId: '' }, payment: 'partner' },
    { protocolVersion: '1.0', page: { partnerId: 'test-web', jobId: 'nope' }, payment: 'partner' },
    { protocolVersion: '1.0', payment: 'partner' },
    [],
    null,
  ],
  [WebToHost.jobCreated]: [{}, { jobId: 'nope' }, { jobId: 7 }, { jobId: `${ZONED}\n` }],
  [WebToHost.purchaseRequest]: [
    { jobId: ZONED },
    { paymentRef: REF },
    { jobId: ZONED, paymentRef: UUID.toUpperCase() },
  ],
  [WebToHost.jobCompleted]: [
    { jobId: ZONED, orderCode: 'A', artifacts: [] },
    { jobId: ZONED, orderCode: '', artifacts: [sampleArtifact] },
    { jobId: ZONED, orderCode: 'A', artifacts: {} },
    ...[
      { url: 'javascript:alert(1)' },
      { url: 'data:text/html,x' },
      { url: '/files/x' },
      { url: 'http://' },
      { filename: '../x' },
      { filename: '..' },
      { expiresAt: '2026-11-13' },
      { expiresAt: '2026-02-30T11:00:00Z' },
      { mimeType: '' },
      { title: null },
    ].map((change) => ({ jobId: ZONED, orderCode: 'A', artifacts: [{ ...sampleArtifact, ...change }] })),
  ],
  [WebToHost.canGoBack]: [{ canGoBack: 'yes' }, {}],
  [WebToHost.stepChanged]: [{ step: 'elsewhere' }, { step: 'done', title: 1 }],
  [WebToHost.close]: ['now', null, []],
  [WebToHost.error]: [
    { code: 'not_a_code', fatal: true },
    { code: 'job_not_found', fatal: false },
    { code: 'duplicate_purchase', fatal: false },
    // Script-only codes never travel as a message.
    { code: 'load_timeout', fatal: true },
  ],
};

/** Valid payloads per host → page type of the web surface. */
export const validWebHostToPage: Record<HostToWebType<'web'>, unknown[]> = {
  [HostToWeb.hello]: [
    { protocolVersion: '1.0', platform: 'web', appVersion: '1.0.0', display: 'modal' },
    {
      protocolVersion: '1.0',
      platform: 'web',
      appVersion: '1.0.0',
      display: 'inline',
      consent: { statistics: true },
      theme: { 'color.primary': '#ff0000' },
      copy: { 'payment.order': { pl: 'Pobierz' } },
    },
  ],
  [HostToWeb.purchaseResult]: [
    { jobId: ZONED, paymentRef: REF, status: 'succeeded' },
    { jobId: ZONED, paymentRef: REF, status: 'pending' },
    { jobId: ZONED, paymentRef: REF, status: 'failed', reason: 'not_entitled' },
    { jobId: ZONED, paymentRef: REF, status: 'failed', reason: 'unlock_unavailable' },
  ],
  [HostToWeb.back]: [{}],
  [HostToWeb.consentChanged]: [{ consent: { statistics: false } }],
  [HostToWeb.error]: [{ code: 'unsupported_protocol', fatal: true }],
};

/** Invalid payloads per host → page type of the web surface. */
export const invalidWebHostToPage: Record<HostToWebType<'web'>, unknown[]> = {
  [HostToWeb.hello]: [
    { protocolVersion: '1.0', platform: 'web', appVersion: '1.0.0' },
    { protocolVersion: '1.0', platform: 'web', appVersion: '1.0.0', display: 'tab' },
    { protocolVersion: '1.0', platform: 'ios', appVersion: '1.0.0', display: 'modal' },
    { protocolVersion: '1.0', platform: 'test', appVersion: '1.0.0', display: 'modal' },
  ],
  [HostToWeb.purchaseResult]: [
    { jobId: ZONED, status: 'succeeded' },
    { jobId: ZONED, paymentRef: REF, status: 'cancelled' },
    { jobId: ZONED, paymentRef: REF, status: 'busy' },
    { jobId: ZONED, paymentRef: REF, status: 'failed' },
    { jobId: ZONED, paymentRef: REF, status: 'failed', reason: 'store offline' },
  ],
  [HostToWeb.back]: [7],
  [HostToWeb.consentChanged]: [{ consent: { statistics: 'yes' } }, {}],
  [HostToWeb.error]: [{ code: 'maintenance', fatal: false }],
};
