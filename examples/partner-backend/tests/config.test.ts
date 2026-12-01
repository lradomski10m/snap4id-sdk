import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, type Env } from '../src/config';

const pem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const partner = JSON.stringify({
  partner_id: 'test-backend',
  apps: { ios: { bundle_id: 'dev.example.app', product_ids: ['dev.example.photo'] } },
  allowed_environments: ['test'],
});
const files: Record<string, string> = { '/keys/p.pem': pem, '/cfg/partner.json': partner };
const readFile = (path: string): string => {
  const text = files[path];
  if (text === undefined) throw new Error('ENOENT');
  return text;
};

const base: Env = {
  SNAP4ID_API_BASE_URL: 'http://127.0.0.1:8090',
  SNAP4ID_PARTNER_ID: 'test-backend',
  SNAP4ID_KEY_ID: 'local-partner-1',
  SNAP4ID_PRIVATE_KEY_FILE: '/keys/p.pem',
  PARTNER_CONFIG_FILE: '/cfg/partner.json',
  ACCEPT_TEST_RECEIPTS: '1',
};

function failure(env: Env): ConfigError {
  try {
    loadConfig(env, readFile);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error as ConfigError;
  }
  throw new Error('expected a ConfigError');
}

describe('loadConfig', () => {
  it('applies the defaults', () => {
    const config = loadConfig(base, readFile);
    expect(config).toMatchObject({
      port: 8012,
      host: '127.0.0.1',
      dataDir: '.local/partner-backend',
      recoveryIntervalMs: 600_000,
      policy: { deployment: 'test', acceptTestReceipts: true },
      partnerId: 'test-backend',
      keyId: 'local-partner-1',
    });
  });

  it('reads the key from SNAP4ID_PRIVATE_KEY too', () => {
    const { SNAP4ID_PRIVATE_KEY_FILE: _file, ...rest } = base;
    expect(loadConfig({ ...rest, SNAP4ID_PRIVATE_KEY: pem }, readFile).privateKeyPem).toBe(pem);
  });

  it.each([
    ['SNAP4ID_API_BASE_URL', undefined],
    ['SNAP4ID_API_BASE_URL', 'ftp://x'],
    ['SNAP4ID_API_BASE_URL', 'http://example.com'],
    ['SNAP4ID_API_BASE_URL', 'nope'],
    ['SNAP4ID_PARTNER_ID', undefined],
    ['SNAP4ID_PARTNER_ID', 'Bad Id'],
    ['SNAP4ID_KEY_ID', undefined],
    ['PARTNER_CONFIG_FILE', undefined],
    ['PARTNER_CONFIG_FILE', '/missing.json'],
    ['ACCEPT_TEST_RECEIPTS', 'yes'],
    ['PORT', '0'],
    ['PORT', 'abc'],
    ['PORT', '70000'],
    ['RECOVERY_INTERVAL_MS', '5000'],
  ])('names %s when it is %s', (variable, value) => {
    const env = { ...base, [variable]: value };
    expect(failure(env).variable).toBe(variable);
  });

  it('refuses both or neither key variable', () => {
    expect(failure({ ...base, SNAP4ID_PRIVATE_KEY: pem }).variable).toBe('SNAP4ID_PRIVATE_KEY');
    const { SNAP4ID_PRIVATE_KEY_FILE: _file, ...rest } = base;
    expect(failure(rest).variable).toBe('SNAP4ID_PRIVATE_KEY');
  });

  it('refuses a key that is not an Ed25519 PKCS #8 PEM, without echoing it', () => {
    const secret = '-----BEGIN PRIVATE KEY-----\nTOP-SECRET-BYTES\n-----END PRIVATE KEY-----\n';
    const error = failure({ ...base, SNAP4ID_PRIVATE_KEY_FILE: undefined, SNAP4ID_PRIVATE_KEY: secret });
    expect(error.variable).toBe('SNAP4ID_PRIVATE_KEY');
    expect(error.message).not.toContain('TOP-SECRET');
    expect(error.message).not.toContain('BEGIN PRIVATE KEY');
  });

  it('refuses a partner id different from the one in the partner configuration', () => {
    const error = failure({ ...base, SNAP4ID_PARTNER_ID: 'someone-else' });
    expect(error.variable).toBe('PARTNER_CONFIG_FILE');
  });

  it('refuses test receipts against production Snap4ID', () => {
    const error = failure({ ...base, SNAP4ID_API_BASE_URL: 'https://snap4.id', ACCEPT_TEST_RECEIPTS: '1' });
    expect(error.variable).toBe('ACCEPT_TEST_RECEIPTS');
  });

  it('refuses a production deployment whose configuration lists the test environment', () => {
    const error = failure({ ...base, SNAP4ID_API_BASE_URL: 'https://snap4.id', ACCEPT_TEST_RECEIPTS: '0' });
    expect(error.variable).toBe('PARTNER_CONFIG_FILE');
  });
});
