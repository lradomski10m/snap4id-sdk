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
