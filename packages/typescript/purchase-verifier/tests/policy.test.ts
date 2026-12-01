import { describe, expect, it } from 'vitest';
import {
  appStoreEnvironment,
  checkConfigForDeployment,
  ConfigInvalid,
  isEnvironmentAllowed,
  parseRuntimeConfig,
  playEnvironment,
  RECEIPT_ENVIRONMENTS,
  StartupRefused,
  type ReceiptEnvironment,
  type RuntimeEnv,
} from '../src/index';

/** The documented runtime configuration columns. */
const DEV: RuntimeEnv = {
  PURCHASE_VERIFIER_DEPLOYMENT: 'test',
  PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS: 'true',
  PURCHASE_VERIFIER_APP_CHECK: 'enforce',
  PURCHASE_VERIFIER_PROJECT_ID: 'snap4id-core-dev',
  PURCHASE_VERIFIER_CONFIG_SOURCE: 'secret-manager',
  PURCHASE_VERIFIER_API_BASE_URL: 'https://example-site.web.app',
  PURCHASE_VERIFIER_ALLOWED_ORIGINS: 'https://example-site.web.app,https://example-site.firebaseapp.com',
  PURCHASE_VERIFIER_PREVIEW_SITES: 'example-site',
  PORT: '8080',
};
const PROD: RuntimeEnv = {
  PURCHASE_VERIFIER_DEPLOYMENT: 'production',
  PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS: 'false',
  PURCHASE_VERIFIER_APP_CHECK: 'enforce',
  PURCHASE_VERIFIER_PROJECT_ID: 'snap4id-core-prod',
  PURCHASE_VERIFIER_CONFIG_SOURCE: 'secret-manager',
  PURCHASE_VERIFIER_API_BASE_URL: 'https://snap4.id',
  PURCHASE_VERIFIER_ALLOWED_ORIGINS: 'https://snap4.id',
  PURCHASE_VERIFIER_PREVIEW_SITES: 'example-prod',
};
const LOCAL: RuntimeEnv = {
  PURCHASE_VERIFIER_DEPLOYMENT: 'test',
  PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS: 'true',
  PURCHASE_VERIFIER_APP_CHECK: 'off',
  PURCHASE_VERIFIER_CONFIG_SOURCE: 'file',
  PURCHASE_VERIFIER_CONFIG_DIR: '/tmp/partners',
  PURCHASE_VERIFIER_API_BASE_URL: 'http://127.0.0.1:8001',
  PURCHASE_VERIFIER_ALLOWED_ORIGINS: 'http://127.0.0.1:3000,http://localhost:3000,http://127.0.0.1:8090',
  PURCHASE_VERIFIER_PREVIEW_SITES: '',
  PORT: '8011',
};

const refused = (env: RuntimeEnv): string => {
  try {
    parseRuntimeConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(StartupRefused);
    expect((error as Error).message).not.toContain('\n');
    return (error as StartupRefused).reason;
  }
  throw new Error('expected StartupRefused');
};

describe('parseRuntimeConfig', () => {
  it('accepts the DEV, prod and local examples', () => {
    expect(parseRuntimeConfig(DEV)).toEqual({
      deployment: 'test',
      acceptTestReceipts: true,
      appCheck: 'enforce',
      projectId: 'snap4id-core-dev',
      configSource: 'secret-manager',
      configDir: null,
      apiBaseUrl: 'https://example-site.web.app',
      allowedOrigins: ['https://example-site.web.app', 'https://example-site.firebaseapp.com'],
      previewSites: ['example-site'],
      port: 8080,
    });
    expect(parseRuntimeConfig(PROD)).toMatchObject({
      deployment: 'production',
      acceptTestReceipts: false,
      appCheck: 'enforce',
      port: 8080,
    });
    expect(parseRuntimeConfig(LOCAL)).toMatchObject({
      deployment: 'test',
      appCheck: 'off',
      projectId: null,
      configSource: 'file',
      configDir: '/tmp/partners',
      previewSites: [],
      port: 8011,
    });
  });

  it('refuses a missing or unknown deployment (no default)', () => {
    expect(refused({ ...DEV, PURCHASE_VERIFIER_DEPLOYMENT: undefined })).toContain('PURCHASE_VERIFIER_DEPLOYMENT');
    expect(refused({ ...DEV, PURCHASE_VERIFIER_DEPLOYMENT: '' })).toContain('PURCHASE_VERIFIER_DEPLOYMENT');
    expect(refused({ ...DEV, PURCHASE_VERIFIER_DEPLOYMENT: 'prod' })).toContain('PURCHASE_VERIFIER_DEPLOYMENT');
    expect(refused({ ...DEV, PURCHASE_VERIFIER_DEPLOYMENT: 'Production' })).toContain('PURCHASE_VERIFIER_DEPLOYMENT');
  });

  it('test receipts default to off and accept only true / false', () => {
    expect(parseRuntimeConfig({ ...DEV, PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS: undefined }).acceptTestReceipts).toBe(
      false,
    );
    expect(refused({ ...DEV, PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS: '1' })).toContain('ACCEPT_TEST_RECEIPTS');
    expect(refused({ ...DEV, PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS: 'yes' })).toContain('ACCEPT_TEST_RECEIPTS');
  });

  it('refuses production + ACCEPT_TEST_RECEIPTS=true', () => {
    expect(refused({ ...PROD, PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS: 'true' })).toContain('ACCEPT_TEST_RECEIPTS');
  });

  it('refuses production + APP_CHECK=off, and a missing / unknown App Check mode', () => {
    expect(refused({ ...PROD, PURCHASE_VERIFIER_APP_CHECK: 'off' })).toContain('APP_CHECK');
    expect(refused({ ...DEV, PURCHASE_VERIFIER_APP_CHECK: undefined })).toContain('APP_CHECK');
    expect(refused({ ...DEV, PURCHASE_VERIFIER_APP_CHECK: 'monitor' })).toContain('APP_CHECK');
  });

  it('refuses production with an http: API base URL or origin', () => {
    expect(refused({ ...PROD, PURCHASE_VERIFIER_API_BASE_URL: 'http://snap4.id' })).toContain('API_BASE_URL');
    expect(refused({ ...PROD, PURCHASE_VERIFIER_ALLOWED_ORIGINS: 'https://snap4.id,http://snap4.id' })).toContain(
      'ALLOWED_ORIGINS',
    );
  });

  it('refuses enforce or secret-manager without a project id', () => {
    expect(refused({ ...DEV, PURCHASE_VERIFIER_PROJECT_ID: undefined })).toContain('PROJECT_ID');
    expect(
      refused({ ...LOCAL, PURCHASE_VERIFIER_CONFIG_SOURCE: 'secret-manager', PURCHASE_VERIFIER_CONFIG_DIR: undefined }),
    ).toContain('PROJECT_ID');
    expect(refused({ ...LOCAL, PURCHASE_VERIFIER_APP_CHECK: 'enforce' })).toContain('PROJECT_ID');
    expect(refused({ ...DEV, PURCHASE_VERIFIER_PROJECT_ID: 'Not A Project' })).toContain('PROJECT_ID');
  });

  it('refuses a missing config source, and file without a directory', () => {
    expect(refused({ ...DEV, PURCHASE_VERIFIER_CONFIG_SOURCE: undefined })).toContain('CONFIG_SOURCE');
    expect(refused({ ...DEV, PURCHASE_VERIFIER_CONFIG_SOURCE: 'firestore' })).toContain('CONFIG_SOURCE');
    expect(refused({ ...LOCAL, PURCHASE_VERIFIER_CONFIG_DIR: undefined })).toContain('CONFIG_DIR');
  });

  it('refuses a missing or malformed API base URL', () => {
    expect(refused({ ...DEV, PURCHASE_VERIFIER_API_BASE_URL: undefined })).toContain('API_BASE_URL');
    expect(refused({ ...DEV, PURCHASE_VERIFIER_API_BASE_URL: 'example-site.web.app' })).toContain('API_BASE_URL');
    expect(refused({ ...DEV, PURCHASE_VERIFIER_API_BASE_URL: 'ftp://example-site.web.app' })).toContain('API_BASE_URL');
    expect(refused({ ...DEV, PURCHASE_VERIFIER_API_BASE_URL: 'https://u:p@example-site.web.app' })).toContain(
      'API_BASE_URL',
    );
  });

  it('allowed origins: bare origins only; never *', () => {
    for (const bad of [
      '*',
      'https://example-site.web.app/',
      'https://example-site.web.app/path',
      'example-site.web.app',
    ]) {
      expect(refused({ ...DEV, PURCHASE_VERIFIER_ALLOWED_ORIGINS: bad }), bad).toContain('ALLOWED_ORIGINS');
    }
    expect(
      parseRuntimeConfig({ ...DEV, PURCHASE_VERIFIER_ALLOWED_ORIGINS: ' https://a.test , ,https://b.test:8443 ' })
        .allowedOrigins,
    ).toEqual(['https://a.test', 'https://b.test:8443']);
  });

  it('preview sites: Hosting site names only', () => {
    for (const bad of ['example-site.web.app', 'https://example-site', 'a--b', 'Snap4id', '-a']) {
      expect(refused({ ...DEV, PURCHASE_VERIFIER_PREVIEW_SITES: bad }), bad).toContain('PREVIEW_SITES');
    }
  });

  it('port: a TCP port number, default 8080', () => {
    expect(parseRuntimeConfig({ ...DEV, PORT: undefined }).port).toBe(8080);
    for (const bad of ['0', '65536', 'eight', '80.5', '-1', '1e3']) {
      expect(refused({ ...DEV, PORT: bad }), bad).toContain('PORT');
    }
  });
});

describe('environment mapping', () => {
  it('App Store environment', () => {
    expect(appStoreEnvironment('Production')).toBe('production');
    expect(appStoreEnvironment('Sandbox')).toBe('sandbox');
    expect(appStoreEnvironment('Xcode')).toBe('xcode');
    expect(appStoreEnvironment('LocalTesting')).toBe('xcode');
    for (const unknown of ['production', 'PRODUCTION', 'Test', '', undefined, null, 1]) {
      expect(appStoreEnvironment(unknown), String(unknown)).toBeNull();
    }
  });

  it('Play purchaseType', () => {
    expect(playEnvironment(0)).toBe('sandbox');
    expect(playEnvironment(1)).toBe('production');
    expect(playEnvironment(2)).toBe('production');
    expect(playEnvironment(undefined)).toBe('production');
    for (const bad of ['0', 0.5, null, true]) expect(playEnvironment(bad), String(bad)).toBeNull();
  });
});

describe('isEnvironmentAllowed', () => {
  const NOW = new Date('2026-12-01T12:00:00Z');
  const test = { deployment: 'test' } as const;
  const production = { deployment: 'production' } as const;
  const cfg = (allowed: ReceiptEnvironment[], until?: string) =>
    until === undefined
      ? { allowed_environments: allowed }
      : { allowed_environments: allowed, sandbox_in_prod_until: until };

  it('test deployment: membership only, sandbox_in_prod_until ignored', () => {
    for (const listed of RECEIPT_ENVIRONMENTS) {
      for (const env of RECEIPT_ENVIRONMENTS) {
        expect(isEnvironmentAllowed(env, cfg([listed]), test, NOW), `${listed} ${env}`).toBe(env === listed);
      }
    }
    expect(isEnvironmentAllowed('sandbox', cfg(['production'], '2099-01-01T00:00:00Z'), test, NOW)).toBe(false);
    expect(isEnvironmentAllowed('sandbox', cfg(['sandbox'], '2000-01-01T00:00:00Z'), test, NOW)).toBe(true);
  });

  it('production deployment: production only if listed', () => {
    expect(isEnvironmentAllowed('production', cfg(['production']), production, NOW)).toBe(true);
    expect(isEnvironmentAllowed('production', cfg(['sandbox']), production, NOW)).toBe(false);
  });

  it('production deployment: sandbox only while sandbox_in_prod_until is after now, listed or not', () => {
    for (const listed of [['production'], ['production', 'sandbox']] as ReceiptEnvironment[][]) {
      const before = cfg(listed, '2026-12-01T12:00:00.001Z');
      const at = cfg(listed, '2026-12-01T12:00:00Z');
      const after = cfg(listed, '2026-12-01T11:59:59.999Z');
      const offset = cfg(listed, '2026-12-01T13:30:00+01:00'); // 12:30Z
      expect(isEnvironmentAllowed('sandbox', before, production, NOW), `before ${listed}`).toBe(true);
      expect(isEnvironmentAllowed('sandbox', at, production, NOW), `at ${listed}`).toBe(false);
      expect(isEnvironmentAllowed('sandbox', after, production, NOW), `after ${listed}`).toBe(false);
      expect(isEnvironmentAllowed('sandbox', offset, production, NOW), `offset ${listed}`).toBe(true);
      expect(isEnvironmentAllowed('sandbox', cfg(listed), production, NOW), `absent ${listed}`).toBe(false);
    }
  });

  it('production deployment: xcode and test never', () => {
    const all = cfg([...RECEIPT_ENVIRONMENTS], '2099-01-01T00:00:00Z');
    expect(isEnvironmentAllowed('xcode', all, production, NOW)).toBe(false);
    expect(isEnvironmentAllowed('test', all, production, NOW)).toBe(false);
  });
});

describe('checkConfigForDeployment', () => {
  it('a production configuration listing xcode or test is invalid', () => {
    for (const bad of [
      ['production', 'xcode'],
      ['test'],
      ['production', 'sandbox', 'xcode', 'test'],
    ] as ReceiptEnvironment[][]) {
      expect(
        () => checkConfigForDeployment({ allowed_environments: bad }, { deployment: 'production' }, 'p'),
        bad.join(),
      ).toThrow(ConfigInvalid);
    }
    expect(() =>
      checkConfigForDeployment({ allowed_environments: ['production', 'sandbox'] }, { deployment: 'production' }, 'p'),
    ).not.toThrow();
  });

  it('any configuration is valid in a test deployment', () => {
    expect(() =>
      checkConfigForDeployment({ allowed_environments: [...RECEIPT_ENVIRONMENTS] }, { deployment: 'test' }, 'p'),
    ).not.toThrow();
  });
});
