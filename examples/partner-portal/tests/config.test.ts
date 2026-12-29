import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureTestKeys } from '@snap4id-sdk/embed-protocol/node';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config';

const dir = mkdtempSync(join(tmpdir(), 'portal-keys-'));
beforeAll(() => {
  ensureTestKeys(dir);
  vi.stubEnv('SNAP4ID_EMBED_TEST_KEYS_DIR', dir);
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('loadConfig', () => {
  it('fits the fake page without any setting', () => {
    expect(loadConfig({})).toMatchObject({
      snap4idOrigin: 'http://localhost:8090',
      apiBaseUrl: 'http://localhost:8090',
      partnerId: 'test-web-partner',
      portalOrigin: 'http://127.0.0.1:8013',
      payment: 'partner',
      environment: 'sandbox',
    });
    expect(loadConfig({ PORTAL_PAYMENT: 'snap4id' }).partnerId).toBe('test-web-snap4id');
  });

  it.each([
    [{ SNAP4ID_ORIGIN: 'http://snap4id.example' }, 'SNAP4ID_ORIGIN'],
    [{ SNAP4ID_ORIGIN: 'https://snap4id.example/' }, 'SNAP4ID_ORIGIN'],
    [{ PORTAL_ORIGIN: 'portal' }, 'PORTAL_ORIGIN'],
    [{ PORTAL_PAYMENT: 'free' }, 'PORTAL_PAYMENT'],
    [{ PORT: 'x' }, 'PORT'],
    [{ SNAP4ID_ENVIRONMENT: 'test' }, 'SNAP4ID_ENVIRONMENT'],
    [{ SNAP4ID_PRIVATE_KEY: 'nonsense' }, 'SNAP4ID_PRIVATE_KEY'],
    // The test keys are only for a Snap4ID on this machine.
    [{ SNAP4ID_ORIGIN: 'https://snap4id.example' }, 'SNAP4ID_PRIVATE_KEY'],
  ])('refuses %o', (env, variable) => {
    expect(() => loadConfig(env)).toThrow(variable);
  });
});
