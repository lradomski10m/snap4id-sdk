import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  AppPlatformSchema,
  createHostToWeb,
  createWebToHost,
  HostToWeb,
  parseHostToWeb,
  ParseFailureKind,
  parseWebToHost,
  Platform,
  PlatformSchema,
  Surface,
  WebToHost,
  type AppPlatform,
  type HostToWebMessage,
  type HostToWebType,
  type PurchaseRequest,
  type StorePurchaseRequest,
  type WebPurchaseRequest,
  type WebToHostPayload,
  type WebToHostType,
} from '../src';
import {
  envelopeJson as env,
  invalidWebHostToPage,
  invalidWebPageToHost,
  REF,
  sampleArtifact,
  sampleFakeReceipt,
  validHostToWeb,
  validWebHostToPage,
  validWebPageToHost,
  validWebToHost,
  ZONED,
} from './helpers';

const cases = (table: Record<string, unknown[]>) =>
  Object.entries(table).flatMap(([type, payloads]) => payloads.map((payload, i) => [type, i, payload] as const));

describe('web surface, page to host', () => {
  it.each(cases(validWebPageToHost))('accepts %s %i unchanged', (type, _i, payload) => {
    const result = parseWebToHost(env(type, payload), Surface.web);
    expect(result).toMatchObject({ ok: true, message: { type, payload } });
  });
  it.each(cases(invalidWebPageToHost))('rejects %s %i', (type, _i, payload) => {
    expect(parseWebToHost(env(type, payload), Surface.web)).toMatchObject({
      ok: false,
      kind: ParseFailureKind.invalidPayload,
      type,
    });
  });
  it('does not know the app-only types', () => {
    for (const type of [WebToHost.artifactSave, WebToHost.artifactShare]) {
      const result = parseWebToHost(env(type, validWebToHost[type]), Surface.web);
      expect(result).toMatchObject({ ok: false, kind: ParseFailureKind.unknownType });
    }
  });
  it('drops the app fields of a hello', () => {
    const result = parseWebToHost(
      env(WebToHost.hello, {
        protocolVersion: '1.0',
        page: { partnerId: 'p' },
        payment: 'partner',
        trustMode: 'backend',
        productIds: { ios: 'x' },
      }),
      Surface.web,
    );
    expect(result.ok && result.message.payload).toEqual({
      protocolVersion: '1.0',
      page: { partnerId: 'p' },
      payment: 'partner',
    });
  });
});

describe('web surface, host to page', () => {
  it.each(cases(validWebHostToPage))('accepts %s %i unchanged', (type, _i, payload) => {
    const result = parseHostToWeb(env(type, payload), Surface.web);
    expect(result).toMatchObject({ ok: true, message: { type, payload } });
  });
  it.each(cases(invalidWebHostToPage))('rejects %s %i', (type, _i, payload) => {
    expect(parseHostToWeb(env(type, payload), Surface.web)).toMatchObject({
      ok: false,
      kind: ParseFailureKind.invalidPayload,
    });
  });
  it('does not know price.result', () => {
    const result = parseHostToWeb(env(HostToWeb.priceResult, validHostToWeb[HostToWeb.priceResult]), Surface.web);
    expect(result).toMatchObject({ ok: false, kind: ParseFailureKind.unknownType });
  });
  it('never hands the page a receipt or a price', () => {
    for (const payload of validWebHostToPage[HostToWeb.purchaseResult]) {
      const result = parseHostToWeb(
        env(HostToWeb.purchaseResult, {
          ...(payload as object),
          receipt: sampleFakeReceipt,
          price: { amount_minor: 1, currency: 'PLN' },
        }),
        Surface.web,
      );
      expect(result.ok && result.message.payload).toEqual(payload);
    }
  });
});

describe('the surfaces stay apart', () => {
  it('means the app surface when none is given', () => {
    for (const type of Object.values(WebToHost)) {
      expect(parseWebToHost(env(type, validWebToHost[type]))).toEqual(
        parseWebToHost(env(type, validWebToHost[type]), Surface.app),
      );
    }
    expect(parseWebToHost(env(WebToHost.hello, validWebToHost[WebToHost.hello])).ok).toBe(true);
  });
  it('rejects an app purchase request that lost its store binding, on the app surface', () => {
    const payload = { jobId: ZONED, paymentRef: REF };
    expect(parseWebToHost(env(WebToHost.purchaseRequest, payload)).ok).toBe(false);
    expect(parseWebToHost(env(WebToHost.purchaseRequest, payload), Surface.web).ok).toBe(true);
    expect(() => createWebToHost(WebToHost.purchaseRequest, payload as StorePurchaseRequest)).toThrow();
  });
  it('keeps each platform on its surface', () => {
    const hello = { protocolVersion: '1.0', appVersion: '1', display: 'modal' };
    for (const platform of Object.values(Platform)) {
      const isWeb = platform === Platform.web;
      expect(parseHostToWeb(env(HostToWeb.hello, { ...hello, platform }), Surface.web).ok, platform).toBe(isWeb);
      expect(parseHostToWeb(env(HostToWeb.hello, { ...hello, platform })).ok, platform).toBe(!isWeb);
      expect(PlatformSchema.safeParse(platform).success).toBe(true);
      expect(AppPlatformSchema.safeParse(platform).success, platform).toBe(!isWeb);
    }
  });
  it('fails, never throws, on a surface that does not exist', () => {
    expect(parseWebToHost(env(WebToHost.close, {}), 'desk' as 'app').ok).toBe(false);
  });
});

describe('creating web messages', () => {
  it('builds and validates with the web set', () => {
    const request = createWebToHost(
      WebToHost.purchaseRequest,
      { jobId: ZONED, paymentRef: REF },
      { surface: Surface.web, id: 'm-1' },
    );
    expect(request).toEqual({ v: 1, id: 'm-1', type: 'purchase.request', payload: { jobId: ZONED, paymentRef: REF } });
    const result = createHostToWeb(
      HostToWeb.purchaseResult,
      { jobId: ZONED, paymentRef: REF, status: 'failed', reason: 'not_entitled' },
      { surface: Surface.web, replyTo: 'm-1' },
    );
    expect(result).toMatchObject({ replyTo: 'm-1', payload: { reason: 'not_entitled' } });
    expect(JSON.stringify(result)).not.toContain('surface');
  });
  it('throws on a payload of the other surface and on a type the surface lacks', () => {
    expect(() =>
      createHostToWeb(HostToWeb.hello, { protocolVersion: '1.0', platform: 'ios', appVersion: '1' } as never, {
        surface: Surface.web,
      }),
    ).toThrow();
    expect(() =>
      createWebToHost(WebToHost.artifactSave as never, { jobId: ZONED, code: 'photo' } as never, {
        surface: Surface.web,
      }),
    ).toThrow(/not used on this surface/);
  });
});

describe('types', () => {
  it('follow the surface', () => {
    expectTypeOf<WebToHostPayload<'purchase.request'>>().toEqualTypeOf<StorePurchaseRequest>();
    expectTypeOf<WebToHostPayload<'purchase.request', 'web'>>().toEqualTypeOf<WebPurchaseRequest>();
    expectTypeOf<PurchaseRequest>().toEqualTypeOf<StorePurchaseRequest | WebPurchaseRequest>();
    expectTypeOf<Extract<WebToHostType<'web'>, 'artifact.save' | 'artifact.share'>>().toEqualTypeOf<never>();
    expectTypeOf<Extract<HostToWebType<'web'>, 'price.result'>>().toEqualTypeOf<never>();
    expectTypeOf<AppPlatform>().toEqualTypeOf<'ios' | 'android' | 'test'>();
    const parsed = parseHostToWeb('', Surface.web);
    if (parsed.ok) expectTypeOf(parsed.message).toEqualTypeOf<HostToWebMessage<'web'>>();
    const app = parseHostToWeb('');
    if (app.ok) expectTypeOf(app.message).toEqualTypeOf<HostToWebMessage>();
  });
  it('share the artifact with the app surface', () => {
    expect(
      parseWebToHost(env(WebToHost.jobCompleted, { jobId: ZONED, orderCode: 'A', artifacts: [sampleArtifact] })).ok,
    ).toBe(true);
  });
});
