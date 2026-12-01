import { describe, expect, it } from '@jest/globals';
import {
  COMPONENT_ERROR_CODES,
  ComponentErrorCode,
  ConfigurationError,
  DEFAULT_ORIGIN,
  LifecycleTrace,
  checkOrigin,
  componentError,
  launchUrl,
  originOf,
  purchaseModeOf,
  resolveConfig,
  SNAP4ID_ORIGINS,
  type AppPurchases,
  type Snap4IdConfig,
} from '../../src/core';

const app: AppPurchases = {
  onPurchaseRequest: () => Promise.resolve({ status: 'cancelled' }),
  onConfirmPurchase: () => Promise.resolve(),
};
const base: Snap4IdConfig = { partnerId: 'p1', purchases: 'built-in', onCompleted: () => undefined };

describe('error table', () => {
  it('has fatal codes exactly as specified', () => {
    const fatal = Object.entries(COMPONENT_ERROR_CODES)
      .filter(([, v]) => v.fatal)
      .map(([k]) => k);
    expect(fatal.sort()).toEqual(['configuration_invalid', 'origin_rejected', 'trust_mode_mismatch']);
    expect(componentError(ComponentErrorCode.save_failed, 'x')).toEqual({
      code: 'save_failed',
      fatal: false,
      message: 'x',
    });
  });
});

describe('configuration', () => {
  it('accepts exactly one purchase mode', () => {
    expect(purchaseModeOf({ purchases: 'built-in' })).toBe('built-in');
    expect(purchaseModeOf({ purchases: app })).toBe('app');
    expect(() => purchaseModeOf({ purchases: {} as AppPurchases })).toThrow(ConfigurationError);
    expect(() => purchaseModeOf({ purchases: undefined as never })).toThrow(ConfigurationError);
    expect(() => purchaseModeOf({ purchases: { onPurchaseRequest: app.onPurchaseRequest } as AppPurchases })).toThrow(
      ConfigurationError,
    );
  });
  it('applies defaults and rejects a missing partner', () => {
    const resolved = resolveConfig(base);
    expect(resolved.origin).toBe('https://snap4.id');
    expect(resolved.namespace).toBe('default');
    expect(() => resolveConfig({ ...base, partnerId: ' ' })).toThrow(ConfigurationError);
    const error = new ConfigurationError('bad');
    expect(error.toComponentError()).toEqual({ code: 'configuration_invalid', fatal: true, message: 'bad' });
  });
});

describe('origin policy', () => {
  it('allows only the listed origins in a release build', () => {
    expect(DEFAULT_ORIGIN).toBe('https://snap4.id');
    for (const origin of SNAP4ID_ORIGINS) expect(checkOrigin(`${origin}/embed/p`)).toBe(true);
    expect(checkOrigin('https://snap4.id.evil.com/embed')).toBe(false);
    expect(checkOrigin('http://snap4.id/embed')).toBe(false);
    expect(checkOrigin('http://127.0.0.1:8090/embed')).toBe(false);
    expect(checkOrigin('http://127.0.0.1:8090/embed', { dev: true })).toBe(true);
    expect(checkOrigin('https://evil.com', { dev: true })).toBe(false);
  });
  it('builds encoded launch URLs', () => {
    expect(launchUrl('https://snap4.id/', 'a b')).toBe('https://snap4.id/embed/a%20b');
    expect(launchUrl('https://snap4.id', 'p', 'j/1')).toBe('https://snap4.id/embed/p/job/j%2F1');
    expect(originOf('HTTPS://Snap4.ID/x?y')).toBe('https://snap4.id');
  });
});

describe('lifecycle trace', () => {
  it('is a no-op without a sink and emits one NDJSON line with one', () => {
    const trace = new LifecycleTrace();
    trace.emit({ action: 'a', before: null, after: 'started' });
    const lines: string[] = [];
    trace.setSink((l) => lines.push(l));
    trace.emit({ action: 'request', jobId: 'j', paymentRef: 'r', before: null, after: 'started' });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] as string)).toEqual({
      action: 'request',
      jobId: 'j',
      paymentRef: 'r',
      before: null,
      after: 'started',
    });
    expect(lines[0]).not.toContain('\n');
  });
});
