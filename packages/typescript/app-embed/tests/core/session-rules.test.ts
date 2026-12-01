import { describe, expect, it, jest } from '@jest/globals';
import { ErrorCode, HostToWeb, TrustMode, WebToHost } from '@snap4id-sdk/embed-protocol';
import {
  CloseReason,
  HostIssueCode,
  type PurchaseProvider,
  type SessionConfig,
  type SessionError,
  type SessionEvents,
} from '../../src/core';
import { TEST_JOB_ID, TEST_REF, TestHost, type TestPage } from '../../src/testing';

const base: SessionConfig = { capabilities: { save: true, share: true }, trustSetup: TrustMode.verifier };

/** A page whose session config is `base` + `config` (the flow's props; the trust setup comes from the host). */
function pageWith(host: TestHost, config: Partial<SessionConfig>, supported?: { save: boolean; share: boolean }) {
  const { trustSetup, ...props } = { ...base, ...config };
  if (trustSetup === TrustMode.backend) host.configure({ trustMode: TrustMode.backend });
  const page = host.page(undefined, { props, ...(supported ? { supported } : {}) });
  const errors: SessionError[] = [];
  const closes: SessionEvents['close'][] = [];
  page.session.events.on('error', (e) => errors.push(e));
  page.session.events.on('close', (c) => closes.push(c));
  return { page, errors, closes };
}

const helloOf = (page: TestPage) => page.sender.ofType(HostToWeb.hello)[0]?.payload;

describe('hello consent', () => {
  it('without a consent prop sends no consent', async () => {
    const { page } = pageWith(new TestHost(), {});
    await page.hello();
    expect(helloOf(page)).not.toHaveProperty('consent');
  });

  it('sends the statistics value, true or false, and never marketing', async () => {
    for (const statistics of [true, false]) {
      const { page } = pageWith(new TestHost(), { consent: { statistics, marketing: true } });
      await page.hello();
      expect(helloOf(page)?.consent).toEqual({ statistics });
    }
  });

  it('a change after the handshake sends consent.changed; one before only updates the reply', async () => {
    const { page } = pageWith(new TestHost(), { consent: { statistics: false } });
    await page.session.notifyConsent({ statistics: true });
    expect(page.sender.ofType(HostToWeb.consentChanged)).toEqual([]);
    await page.hello();
    expect(helloOf(page)?.consent).toEqual({ statistics: true });
    await page.session.notifyConsent({ statistics: false });
    expect(page.sender.ofType(HostToWeb.consentChanged).map((m) => m.payload.consent)).toEqual([{ statistics: false }]);
  });
});

describe('hello contents', () => {
  it('sends doneScreen only when set', async () => {
    const unset = pageWith(new TestHost(), {}).page;
    await unset.hello();
    expect(helloOf(unset)).not.toHaveProperty('doneScreen');
    const set = pageWith(new TestHost(), { doneScreen: 'photo' }).page;
    await set.hello();
    expect(helloOf(set)?.doneScreen).toBe('photo');
  });

  it('sends theme and copy only when set; copy without the entries the page would drop', async () => {
    const unset = pageWith(new TestHost(), {}).page;
    await unset.hello();
    expect(helloOf(unset)).not.toHaveProperty('theme');
    expect(helloOf(unset)).not.toHaveProperty('copy');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const theme = { base: 'dark', 'color.accent.primary': '#a855f7' };
      const copy = {
        'payment.order': { pl: 'Kup w Auto', 'en-us': '<b>Buy</b> in Auto', de: 'x'.repeat(41) },
        backToApp: { pl: '   ' },
      };
      const set = pageWith(new TestHost(), { theme, copy }).page;
      await set.hello();
      expect(helloOf(set)?.theme).toEqual(theme);
      expect(helloOf(set)?.copy).toEqual({ 'payment.order': { pl: 'Kup w Auto', 'en-us': '<b>Buy</b> in Auto' } });
      expect(warn.mock.calls.map((c) => c[0])).toEqual([
        '[snap4id] copy payment.order (de) dropped: too_long',
        '[snap4id] copy backToApp (pl) dropped: empty',
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it('sends capabilities only for enabled and supported actions, none when none', async () => {
    const some = pageWith(new TestHost(), { capabilities: { save: true, share: true } }, { save: true, share: false });
    await some.page.hello();
    expect(helloOf(some.page)?.capabilities).toEqual({ save: true, share: false });
    const none = pageWith(new TestHost(), { capabilities: {} });
    await none.page.hello();
    expect(helloOf(none.page)).not.toHaveProperty('capabilities');
  });

  it('never puts prices in the hello; a failing store answers price.result empty', async () => {
    const host = new TestHost();
    (host.fakeStore as PurchaseProvider).products = () => Promise.reject(new Error('store down'));
    const failing = pageWith(host, {});
    await failing.page.hello({ productIds: { ios: 'dev.snap4id.test.photo' } });
    expect(helloOf(failing.page)).not.toHaveProperty('products');
    expect(failing.page.sender.ofType(HostToWeb.priceResult)[0]?.payload.products).toEqual({});
  });

  it('reports platform test only with the fake store', async () => {
    const { page } = pageWith(new TestHost(), {});
    await page.hello();
    expect(helloOf(page)?.platform).toBe('test');
  });
});

describe('trust assertion', () => {
  it('equal: replies', async () => {
    const { page, errors } = pageWith(new TestHost(), { trustSetup: TrustMode.backend });
    await page.hello({ trustMode: TrustMode.backend });
    expect(helloOf(page)).toBeDefined();
    expect(errors).toEqual([]);
  });

  it('different: fatal trust_mode_mismatch, no reply, session closed', async () => {
    const { page, errors, closes } = pageWith(new TestHost(), { trustSetup: TrustMode.verifier });
    await page.hello({ trustMode: TrustMode.backend });
    expect(errors).toMatchObject([{ code: HostIssueCode.trustModeMismatch, fatal: true }]);
    expect(closes).toEqual([{ reason: CloseReason.fatal }]);
    expect(page.sender.sent).toEqual([]);
  });

  it('absent: replies, then the page’s embed_unavailable is reported fatal and closes', async () => {
    const { page, errors, closes } = pageWith(new TestHost(), {});
    await page.hello();
    expect(helloOf(page)).toBeDefined();
    expect(errors).toEqual([]);
    await page.send(WebToHost.error, { code: ErrorCode.embed_unavailable, fatal: true, message: 'no config' });
    expect(errors).toMatchObject([{ code: ErrorCode.embed_unavailable, fatal: true }]);
    expect(closes).toEqual([{ reason: CloseReason.fatal }]);
  });
});

describe('duplicate_purchase', () => {
  it('is reported to onError but not fatal: no close', async () => {
    const { page, errors, closes } = pageWith(new TestHost(), {});
    await page.hello({ jobId: TEST_JOB_ID });
    await page.send(WebToHost.error, {
      code: ErrorCode.duplicate_purchase,
      fatal: false,
      paymentRef: TEST_REF,
      jobId: TEST_JOB_ID,
    } as never);
    expect(errors).toMatchObject([{ code: ErrorCode.duplicate_purchase, fatal: false }]);
    expect(closes).toEqual([]);
  });
});
