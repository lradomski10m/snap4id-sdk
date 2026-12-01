import { describe, expect, it } from 'vitest';
import * as protocol from '../src';
import {
  capabilitiesOf,
  createHostToWeb,
  createWebToHost,
  ENVELOPE_VERSION,
  HostToWeb,
  HostToWebPayloads,
  isCompatibleProtocol,
  JobIdSchema,
  marketingAllowed,
  parseHostToWeb,
  parseWebToHost,
  protocolMajor,
  PROTOCOL_VERSION,
  statisticsAllowed,
  storeBindingFor,
  TrustMode,
  TrustModeSchema,
  WebToHost,
  WebToHostPayloads,
} from '../src';
import {
  envelopeJson as env,
  invalidHostToWeb,
  invalidWebToHost,
  OTHER_REF,
  REF,
  sampleArtifact,
  sampleFakeReceipt,
  UUID,
  validHostToWeb,
  validWebToHost,
  ZONED,
} from './helpers';

const web = (type: string, payload: unknown, extra?: object) => parseWebToHost(env(type, payload, extra));
const host = (type: string, payload: unknown, extra?: object) => parseHostToWeb(env(type, payload, extra));
const payloadOf = (result: ReturnType<typeof parseWebToHost> | ReturnType<typeof parseHostToWeb>) => {
  if (!result.ok) throw new Error(result.error);
  return result.message.payload as Record<string, unknown>;
};

describe('versions', () => {
  it('declares envelope v1 and protocol "1.0"', () => {
    expect(ENVELOPE_VERSION).toBe(1);
    expect(PROTOCOL_VERSION).toBe('1.0');
    expect(protocolMajor('1.7')).toBe(1);
    expect(protocolMajor('1')).toBeNull();
  });
  it('accepts any 1.x as compatible and rejects another major', () => {
    expect(isCompatibleProtocol('1.0')).toBe(true);
    expect(isCompatibleProtocol('1.7')).toBe(true);
    expect(isCompatibleProtocol('2.0')).toBe(false);
    expect(isCompatibleProtocol('0.9')).toBe(false);
    expect(isCompatibleProtocol('1')).toBe(false);
  });
  it('parses a hello of a later minor and of another major (the receiver decides compatibility)', () => {
    const later = web(WebToHost.hello, { protocolVersion: '1.7', page: { partnerId: 'p' } });
    expect(later.ok).toBe(true);
    expect(isCompatibleProtocol(payloadOf(later).protocolVersion as string)).toBe(true);
    const major = host(HostToWeb.hello, { protocolVersion: '2.0', platform: 'ios', appVersion: '1' });
    expect(major.ok).toBe(true);
    expect(isCompatibleProtocol(payloadOf(major).protocolVersion as string)).toBe(false);
  });
  it('rejects a numeric or malformed protocolVersion', () => {
    expect(web(WebToHost.hello, { protocolVersion: 1, page: { partnerId: 'p' } }).ok).toBe(false);
    expect(web(WebToHost.hello, { protocolVersion: '1.0.0', page: { partnerId: 'p' } }).ok).toBe(false);
  });
  it('fails an envelope v: 2 with kind unsupported_version', () => {
    const result = parseWebToHost(JSON.stringify({ v: 2, id: 'a', type: 'close', payload: {} }));
    expect(result).toMatchObject({ ok: false, kind: 'unsupported_version', id: 'a', type: 'close' });
  });
});

describe.each([
  ['page → host', parseWebToHost, WebToHostPayloads, validWebToHost, invalidWebToHost],
  ['host → page', parseHostToWeb, HostToWebPayloads, validHostToWeb, invalidHostToWeb],
] as const)('%s messages', (_name, parse, payloads, valid, invalid) => {
  it('covers every declared type in the tests', () => {
    expect(Object.keys(valid).sort()).toEqual(Object.keys(payloads).sort());
    expect(Object.keys(invalid).sort()).toEqual(Object.keys(payloads).sort());
  });
  it.each(Object.entries(valid))('accepts a valid %s', (type, payload) => {
    expect(parse(env(type, payload))).toMatchObject({ ok: true, message: { v: 1, id: 'm-1', type } });
  });
  it.each(Object.entries(invalid))('rejects an invalid %s with kind invalid_payload', (type, payload) => {
    expect(parse(env(type, payload))).toMatchObject({ ok: false, kind: 'invalid_payload', type });
  });
  it.each(Object.entries(valid))('drops unknown payload keys of %s instead of rejecting', (type, payload) => {
    if (typeof payload !== 'object' || payload === null) return;
    const result = parse(env(type, { ...payload, futureField: 1 }));
    expect(result.ok).toBe(true);
    expect(payloadOf(result)).not.toHaveProperty('futureField');
  });
});

describe('parse failures', () => {
  it('never throws and reports a kind', () => {
    const inputs: unknown[] = ['{nope', '', 'null', '[]', 42, null, undefined, { v: 1 }, Symbol('x'), () => 1];
    for (const input of inputs) {
      expect(() => parseWebToHost(input)).not.toThrow();
      expect(() => parseHostToWeb(input)).not.toThrow();
    }
    expect(parseWebToHost('{nope')).toMatchObject({ ok: false, kind: 'not_json', replyExpected: false });
    expect(parseWebToHost({ v: 1 })).toMatchObject({ ok: false, kind: 'bad_envelope', replyExpected: false });
    expect(parseWebToHost(env('__proto__', {}))).toMatchObject({ ok: false, kind: 'unknown_type' });
  });
  it('fails an unknown type with kind unknown_type, replyExpected only for hello / purchase.request', () => {
    expect(parseWebToHost(env('artifacts.refresh', {}))).toMatchObject({
      ok: false,
      kind: 'unknown_type',
      replyExpected: false,
    });
    // A type sent in the wrong direction is unknown for that receiver.
    expect(parseWebToHost(env(HostToWeb.purchaseResult, {}))).toMatchObject({
      ok: false,
      kind: 'unknown_type',
      replyExpected: false,
    });
    expect(parseHostToWeb(env(WebToHost.purchaseRequest, {}))).toMatchObject({
      ok: false,
      kind: 'unknown_type',
      replyExpected: true,
    });
    expect(parseHostToWeb(env(WebToHost.jobCreated, { jobId: ZONED }))).toMatchObject({
      ok: false,
      kind: 'unknown_type',
      replyExpected: false,
    });
  });
  it('marks invalid requests that expect a reply', () => {
    expect(web(WebToHost.purchaseRequest, {})).toMatchObject({
      ok: false,
      kind: 'invalid_payload',
      id: 'm-1',
      replyExpected: true,
    });
    expect(web(WebToHost.hello, {})).toMatchObject({ ok: false, replyExpected: true });
    expect(web(WebToHost.close, 1)).toMatchObject({ ok: false, replyExpected: false });
  });
});

describe('page hello', () => {
  it('accepts it with and without trustMode', () => {
    for (const trustMode of [TrustMode.verifier, TrustMode.backend]) {
      expect(web(WebToHost.hello, { protocolVersion: '1.0', page: { partnerId: 'p' }, trustMode }).ok).toBe(true);
    }
    const withJob = web(WebToHost.hello, { protocolVersion: '1.0', page: { partnerId: 'p', jobId: ZONED } });
    expect(payloadOf(withJob)).not.toHaveProperty('trustMode');
  });
  it('is followed by a valid embed_unavailable error when the config is unavailable', () => {
    expect(web(WebToHost.hello, { protocolVersion: '1.0', page: { partnerId: 'p' } }).ok).toBe(true);
    expect(web(WebToHost.error, { code: 'embed_unavailable', fatal: true }).ok).toBe(true);
  });
  it('rejects an unknown trust mode', () => {
    expect(web(WebToHost.hello, { protocolVersion: '1.0', page: { partnerId: 'p' }, trustMode: 'receipt' }).ok).toBe(
      false,
    );
  });
});

describe('TrustMode', () => {
  it('is verifier | backend only', () => {
    expect(TrustMode).toEqual({ verifier: 'verifier', backend: 'backend' });
    expect(TrustModeSchema.options).toEqual(['verifier', 'backend']);
    expect('receipt' in TrustMode).toBe(false);
  });
});

describe('purchase.request', () => {
  const base = { jobId: ZONED, productId: 'photo_pass', paymentRef: REF };
  it('accepts a storeBinding built by storeBindingFor', () => {
    expect(web(WebToHost.purchaseRequest, { ...base, storeBinding: storeBindingFor(REF) }).ok).toBe(true);
  });
  it('rejects a missing storeBinding', () => {
    expect(web(WebToHost.purchaseRequest, base)).toMatchObject({ ok: false, kind: 'invalid_payload' });
  });
  it('rejects a storeBinding of another ref, or with fields that differ', () => {
    expect(web(WebToHost.purchaseRequest, { ...base, storeBinding: storeBindingFor(OTHER_REF) }).ok).toBe(false);
    expect(
      web(WebToHost.purchaseRequest, {
        ...base,
        storeBinding: { appAccountToken: REF, obfuscatedProfileId: OTHER_REF },
      }).ok,
    ).toBe(false);
  });
  it('rejects a non-v4 or upper-case payment ref', () => {
    for (const ref of ['3f2a9c1e-7b4d-1e8a-9c2f-1a2b3c4d5e6f', REF.toUpperCase(), 'r']) {
      const binding = { appAccountToken: ref, obfuscatedProfileId: ref };
      expect(web(WebToHost.purchaseRequest, { ...base, paymentRef: ref, storeBinding: binding }).ok).toBe(false);
    }
  });
  it('refuses to create one with a mismatched binding', () => {
    expect(() =>
      createWebToHost(WebToHost.purchaseRequest, { ...base, storeBinding: storeBindingFor(OTHER_REF) }),
    ).toThrow();
  });
});

describe('purchase.result', () => {
  const base = { jobId: ZONED, paymentRef: REF, status: 'succeeded', receipt: sampleFakeReceipt };
  it('accepts a reply (with replyTo) and an unsolicited one (without)', () => {
    expect(host(HostToWeb.purchaseResult, base, { replyTo: 'req-1' })).toMatchObject({
      ok: true,
      message: { replyTo: 'req-1' },
    });
    const unsolicited = host(HostToWeb.purchaseResult, base);
    expect(unsolicited.ok).toBe(true);
    if (unsolicited.ok) expect(unsolicited.message).not.toHaveProperty('replyTo');
  });
  it('accepts it with and without price', () => {
    const priced = host(HostToWeb.purchaseResult, { ...base, price: { amount_minor: 1999, currency: 'PLN' } });
    expect(payloadOf(priced).price).toEqual({ amount_minor: 1999, currency: 'PLN' });
    expect(payloadOf(host(HostToWeb.purchaseResult, base))).not.toHaveProperty('price');
    expect(host(HostToWeb.purchaseResult, { ...base, price: { amount_minor: -1, currency: 'PLN' } }).ok).toBe(false);
    expect(host(HostToWeb.purchaseResult, { ...base, price: { amount_minor: 1, currency: 'pln' } }).ok).toBe(false);
  });
  it('rejects it without paymentRef', () => {
    const { paymentRef: _omit, ...noRef } = base;
    expect(host(HostToWeb.purchaseResult, noRef)).toMatchObject({ ok: false, kind: 'invalid_payload' });
  });
  it('parses an unknown field and drops it', () => {
    const result = host(HostToWeb.purchaseResult, { ...base, extra: 'x' });
    expect(result.ok).toBe(true);
    expect(payloadOf(result)).not.toHaveProperty('extra');
  });
  it('accepts every status without a receipt', () => {
    for (const status of ['succeeded', 'cancelled', 'failed', 'pending', 'busy']) {
      expect(host(HostToWeb.purchaseResult, { jobId: ZONED, paymentRef: REF, status }).ok).toBe(true);
    }
  });
});

describe('host hello', () => {
  const base = { protocolVersion: '1.0', appVersion: '0.1.0' };
  it('accepts platforms ios, android and test, and rejects others', () => {
    for (const platform of ['ios', 'android', 'test']) {
      expect(host(HostToWeb.hello, { ...base, platform }).ok).toBe(true);
    }
    expect(host(HostToWeb.hello, { ...base, platform: 'windows' }).ok).toBe(false);
  });
  it('accepts consent, capabilities and doneScreen, each optional', () => {
    const full = {
      ...base,
      platform: 'android',
      consent: { statistics: true, marketing: false },
      capabilities: { save: true, share: false },
      doneScreen: 'photo',
    };
    expect(payloadOf(host(HostToWeb.hello, full, { replyTo: 'm-0' }))).toEqual(full);
    const minimal = payloadOf(host(HostToWeb.hello, { ...base, platform: 'ios' }));
    for (const key of ['consent', 'capabilities', 'doneScreen']) expect(minimal).not.toHaveProperty(key);
  });
  it('rejects a bad doneScreen or partial capabilities', () => {
    expect(host(HostToWeb.hello, { ...base, platform: 'ios', doneScreen: 'some' }).ok).toBe(false);
    expect(host(HostToWeb.hello, { ...base, platform: 'ios', capabilities: { save: true } }).ok).toBe(false);
  });
  it('round-trips a created hello', () => {
    const hello = createHostToWeb(
      HostToWeb.hello,
      { protocolVersion: PROTOCOL_VERSION, platform: 'test', appVersion: '1', doneScreen: 'none' },
      { replyTo: 'm-1' },
    );
    expect(parseHostToWeb(JSON.stringify(hello))).toEqual({ ok: true, message: hello });
  });
});

describe('product price', () => {
  const hello = { protocolVersion: '1.0', page: { partnerId: 'p' }, trustMode: 'verifier' };
  it('page hello carries the product id per store, each optional; other keys dropped', () => {
    const productIds = { ios: 'pl.example.app.idphoto', android: 'pl.example.app.idphoto.play' };
    expect(payloadOf(web(WebToHost.hello, { ...hello, productIds }))).toEqual({ ...hello, productIds });
    expect(payloadOf(web(WebToHost.hello, { ...hello, productIds: { ios: 'a', test: 'b' } }))).toEqual({
      ...hello,
      productIds: { ios: 'a' },
    });
    expect((payloadOf(web(WebToHost.hello, hello)) as { productIds?: unknown }).productIds).toBeUndefined();
  });
  it('ignores productIds of the wrong shape instead of rejecting the hello', () => {
    for (const productIds of ['a', 7, { ios: '' }, { android: 3 }, ['a']]) {
      const result = web(WebToHost.hello, { ...hello, productIds });
      expect(result.ok).toBe(true);
      expect((payloadOf(result) as { productIds?: unknown }).productIds).toBeUndefined();
    }
  });
  it('price.result carries prices keyed by product id, possibly none', () => {
    const products = { 'pl.example.app.idphoto': { display_price: '19,99 zł', amount_minor: 1999, currency: 'PLN' } };
    expect(payloadOf(host(HostToWeb.priceResult, { products }, { replyTo: 'm-0' }))).toEqual({ products });
    expect(payloadOf(host(HostToWeb.priceResult, { products: {} }, { replyTo: 'm-0' }))).toEqual({ products: {} });
    expect(host(HostToWeb.priceResult, {}).ok).toBe(false);
    expect(
      host(HostToWeb.priceResult, { products: { p: { display_price: '', amount_minor: 1, currency: 'PLN' } } }).ok,
    ).toBe(false);
  });
  it('round-trips a created price.result reply', () => {
    const message = createHostToWeb(HostToWeb.priceResult, { products: {} }, { replyTo: 'm-1' });
    expect(parseHostToWeb(JSON.stringify(message))).toEqual({ ok: true, message });
  });
});

describe('consent and capabilities rules', () => {
  it('allows statistics only when explicitly true', () => {
    expect(statisticsAllowed()).toBe(false);
    expect(statisticsAllowed({})).toBe(false);
    expect(statisticsAllowed({ marketing: true })).toBe(false);
    expect(statisticsAllowed({ statistics: false })).toBe(false);
    expect(statisticsAllowed({ statistics: true })).toBe(true);
  });
  it('never allows marketing', () => {
    expect(marketingAllowed()).toBe(false);
    expect(marketingAllowed({ marketing: true, statistics: true })).toBe(false);
  });
  it('turns save and share off when capabilities are absent', () => {
    expect(capabilitiesOf({})).toEqual({ save: false, share: false });
    expect(capabilitiesOf({ capabilities: { save: true, share: false } })).toEqual({ save: true, share: false });
  });
  it('accepts consent.changed with partial consent', () => {
    expect(host(HostToWeb.consentChanged, { consent: {} }).ok).toBe(true);
    expect(host(HostToWeb.consentChanged, { consent: { marketing: true } }).ok).toBe(true);
  });
});

describe('job.completed', () => {
  const completed = (over: object = {}, artifacts: unknown[] = [{ ...sampleArtifact, ...over }]) =>
    web(WebToHost.jobCompleted, { jobId: ZONED, orderCode: 'ABC123', artifacts });
  it('accepts the existing links with expiresAt (Z or offset)', () => {
    expect(completed().ok).toBe(true);
    expect(completed({ expiresAt: '2026-11-13T11:00:00.123+01:00' }).ok).toBe(true);
  });
  it('rejects an empty list', () => {
    expect(completed({}, []).ok).toBe(false);
  });
  it('accepts only http and https urls', () => {
    for (const url of ['ftp://example.com/a.jpg', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/plain,hi']) {
      expect(completed({ url }).ok).toBe(false);
    }
    expect(completed({ url: 'https://example.com/a.jpg' }).ok).toBe(true);
  });
  it('rejects a filename with a path or made of dots', () => {
    for (const filename of ['../x', '../x.jpg', 'a/b.jpg', '.', '..', '...'])
      expect(completed({ filename }).ok).toBe(false);
    expect(completed({ filename: '.hidden' }).ok).toBe(true);
  });
  it('rejects a non-ISO or offset-less expiresAt', () => {
    for (const expiresAt of ['tomorrow', '2026-11-13', '2026-11-13 11:00:00', '1731495600', '']) {
      expect(completed({ expiresAt }).ok).toBe(false);
    }
  });
  it('rejects a missing orderCode', () => {
    expect(web(WebToHost.jobCompleted, { jobId: ZONED, orderCode: '', artifacts: [sampleArtifact] }).ok).toBe(false);
  });
});

describe('error payloads', () => {
  it('uses the page error union page → host', () => {
    expect(web(WebToHost.error, { code: 'duplicate_purchase', fatal: false, paymentRef: REF }).ok).toBe(true);
    expect(web(WebToHost.error, { code: 'duplicate_purchase', fatal: false }).ok).toBe(false);
    expect(web(WebToHost.error, { code: 'maintenance', fatal: true }).ok).toBe(false);
    expect(web(WebToHost.error, { code: 'x', message: 'boom', fatal: true }).ok).toBe(false);
  });
  it('uses the host error union host → page', () => {
    expect(host(HostToWeb.error, { code: 'unsupported_protocol', fatal: true }).ok).toBe(true);
    expect(
      host(HostToWeb.error, { code: 'invalid_message', fatal: false, message: 'bad' }, { replyTo: 'm-0' }).ok,
    ).toBe(true);
    expect(host(HostToWeb.error, { code: 'embed_unavailable', fatal: true }).ok).toBe(false);
  });
});

describe('identifiers', () => {
  it('JobIdSchema is a pattern (bare and zoned, lower case)', () => {
    expect(JobIdSchema.safeParse(UUID).success).toBe(true);
    expect(JobIdSchema.safeParse(ZONED).success).toBe(true);
    expect(JobIdSchema.safeParse(ZONED.toUpperCase()).success).toBe(false);
    expect(JobIdSchema.safeParse('nope').success).toBe(false);
  });
});

describe('creation', () => {
  it('round-trips a created message with replyTo', () => {
    const message = createWebToHost(WebToHost.jobCreated, { jobId: ZONED }, { replyTo: 'r-1' });
    expect(message).toMatchObject({ v: 1, type: WebToHost.jobCreated, replyTo: 'r-1' });
    expect(parseWebToHost(JSON.stringify(message))).toEqual({ ok: true, message });
  });
  it('generates a UUID v4 id', () => {
    expect(protocol.isUuidV4(createWebToHost(WebToHost.close, {}).id)).toBe(true);
  });
  it('refuses to create an invalid message', () => {
    expect(() => createWebToHost(WebToHost.jobCreated, { jobId: 'nope' })).toThrow();
    expect(() =>
      createHostToWeb(HostToWeb.purchaseResult, { jobId: ZONED, paymentRef: 'r', status: 'succeeded' }),
    ).toThrow();
  });
});

describe('exported names', () => {
  it('declare no artifacts.refresh type and no TrustMode.receipt', () => {
    expect(Object.values(WebToHost)).not.toContain('artifacts.refresh');
    expect(Object.values(HostToWeb)).not.toContain('artifacts.refresh');
    expect(Object.keys(WebToHostPayloads)).not.toContain('artifacts.refresh');
    expect(Object.keys(HostToWebPayloads)).not.toContain('artifacts.refresh');
    expect(Object.values(protocol.TrustMode)).not.toContain('receipt');
  });
  it('export the contract surface from the main entry', () => {
    for (const name of [
      'ENVELOPE_VERSION',
      'PROTOCOL_VERSION',
      'protocolMajor',
      'isCompatibleProtocol',
      'WebToHost',
      'HostToWeb',
      'WebToHostPayloads',
      'HostToWebPayloads',
      'parseWebToHost',
      'parseHostToWeb',
      'createWebToHost',
      'createHostToWeb',
      'TrustMode',
      'TrustModeSchema',
      'DoneScreen',
      'PurchaseStatus',
      'Step',
      'Platform',
      'MoneySchema',
      'ProductPricesSchema',
      'ConsentSchema',
      'ArtifactSchema',
      'StoreBindingSchema',
      'statisticsAllowed',
      'marketingAllowed',
      'capabilitiesOf',
      'storeBindingFor',
      'ErrorCode',
      'ErrorCodes',
      'errorCodeInfo',
      'ErrorCodeSchema',
      'PageErrorSchema',
      'HostErrorSchema',
      'ReceiptKind',
      'ReceiptSchema',
      'receiptBinding',
      'isReceiptBoundTo',
      'decodeAppStoreTransaction',
      'decodePlayPurchase',
      'JobIdSchema',
      'PaymentRefSchema',
      'parseJobId',
      'isJobId',
      'isUuidV4',
      'randomUuid',
      'hostShimSource',
      'deliverScript',
      'REACT_NATIVE_POST',
      'SHIM_GLOBAL',
      'PAGE_GLOBAL',
    ]) {
      expect(protocol, name).toHaveProperty(name);
    }
  });
});
