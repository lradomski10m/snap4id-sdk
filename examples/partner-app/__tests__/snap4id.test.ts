import { AlreadyPaidError, type ComponentError } from '@snap4id-sdk/app-embed';
import { buildConfig } from '../src/snap4id';
import { messageFor } from '../src/errors';
import type { Settings } from '../src/settings';
import type { TestStore } from '../src/dev-test-store';

const base: Settings = {
  origin: 'https://snap4.id',
  trustedOrigins: [],
  allowLocalOrigins: false,
  partnerId: 'my-partner',
  purchases: 'built-in',
  trust: 'verifier',
  backendUrl: undefined,
  testStore: false,
};
const hooks = { onCompleted: jest.fn(async () => undefined), onError: jest.fn() };

describe('buildConfig', () => {
  it('passes a build-time trusted origin to the component, and none for production', () => {
    expect(buildConfig(base, hooks).config).not.toHaveProperty('trustedOrigins');
    const staging = { ...base, origin: 'https://staging.example', trustedOrigins: ['https://staging.example'] };
    expect(buildConfig(staging, hooks).config.trustedOrigins).toEqual(['https://staging.example']);
  });

  it('passes allowLocalOrigins to the component only when set', () => {
    expect(buildConfig(base, hooks).config).not.toHaveProperty('allowLocalOrigins');
    expect(buildConfig({ ...base, allowLocalOrigins: true }, hooks).config.allowLocalOrigins).toBe(true);
  });

  it('built-in + verifier: no callbacks beyond onCompleted / onError', () => {
    const { config, platform, appStore } = buildConfig(base, hooks);
    expect(config).toMatchObject({
      partnerId: 'my-partner',
      origin: 'https://snap4.id',
      purchases: 'built-in',
      onCompleted: hooks.onCompleted,
      onError: hooks.onError,
    });
    expect(config.onVerifyPurchase).toBeUndefined();
    expect(config).not.toHaveProperty('consent');
    expect(platform).toBeUndefined();
    expect(appStore).toBeUndefined();
  });

  it('passes the Sunset theme (tokens only) to every flow', () => {
    const { theme } = buildConfig(base, hooks).config;
    expect(theme).toMatchObject({ base: 'dark', 'color.accent.primary': '#f97316' });
    expect(theme).toMatchObject({ 'color.cta.primary': '#f97316', 'color.cta.onPrimary': '#1c0a00' });
    expect(Object.values(theme ?? {}).every((v) => typeof v === 'string')).toBe(true);
  });

  it('app purchases: an AppPurchases object', () => {
    const { config, appStore } = buildConfig({ ...base, purchases: 'app' }, hooks);
    expect(config.purchases).toBe(appStore?.purchases);
    expect(config.purchases).toEqual(
      expect.objectContaining({ onPurchaseRequest: expect.any(Function), onConfirmPurchase: expect.any(Function) }),
    );
  });

  it('backend trust: onVerifyPurchase is present', () => {
    const { config } = buildConfig({ ...base, trust: 'backend', backendUrl: 'http://b' }, hooks);
    expect(config.onVerifyPurchase).toEqual(expect.any(Function));
    expect(config.purchases).toBe('built-in');
  });

  it('test store + built-in: the fake store is the built-in store', () => {
    const testStore = { builtInStore: {} } as unknown as TestStore;
    const { platform } = buildConfig({ ...base, testStore: true }, hooks, testStore);
    expect(platform?.builtInStore).toBe(testStore.builtInStore);
  });

  it('test store + app: the fake store behind the app callbacks, and testStore: true in the platform info', () => {
    const appStore = {
      purchases: { onPurchaseRequest: jest.fn(), onConfirmPurchase: jest.fn() },
      subscribe: jest.fn(),
    };
    const testStore = { builtInStore: {}, appStore: () => appStore } as unknown as TestStore;
    const built = buildConfig({ ...base, purchases: 'app', testStore: true }, hooks, testStore);
    expect(built.config.purchases).toBe(appStore.purchases);
    expect(built.platform?.app?.testStore).toBe(true);
    expect(built.platform?.builtInStore).toBeUndefined();
  });

  it('all four combinations build', () => {
    for (const purchases of ['built-in', 'app'] as const) {
      for (const trust of ['verifier', 'backend'] as const) {
        const { config } = buildConfig({ ...base, purchases, trust, backendUrl: 'http://b' }, hooks);
        expect(config.onVerifyPurchase !== undefined).toBe(trust === 'backend');
        expect(config.purchases === 'built-in').toBe(purchases === 'built-in');
      }
    }
  });
});

describe('error messages', () => {
  it('tells the user about a duplicate purchase', () => {
    const error: ComponentError = { code: 'duplicate_purchase', fatal: false, paymentRef: 'r' };
    expect(messageFor(error)).toMatch(/charged twice/);
    expect(new AlreadyPaidError().code).toBe('already_paid');
  });

  it('uses the error message otherwise', () => {
    expect(messageFor({ code: 'save_failed', fatal: false, message: 'Disk full' })).toBe('Disk full');
  });
});
