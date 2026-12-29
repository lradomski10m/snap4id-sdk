/**
 * Settings, read once at start from the environment. The defaults fit the fake Snap4ID page on this machine; a wrong or
 * missing value stops the process. No reason ever contains key material.
 */
import { createPrivateKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { localDir, testKeysDir } from '@snap4id-sdk/embed-protocol/node';

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

export interface PortalConfig {
  /** Where `v1.js` and the Snap4ID page come from. */
  snap4idOrigin: string;
  /** Where the Partner API is; in production the same as the origin. */
  apiBaseUrl: string;
  partnerId: string;
  keyId: string;
  /** PKCS #8 PEM of the school's Ed25519 key. Secret: never log it, never send it to the browser. */
  privateKey: string;
  /** `production` unlocks are billed, `sandbox` ones are not. */
  environment: 'production' | 'sandbox';
  /** This portal as the browser sees it, for example `https://portal.example.com` behind your proxy. */
  portalOrigin: string;
  /** `partner`: the school unlocks the photo. `snap4id`: the student pays in the Snap4ID window. */
  payment: 'partner' | 'snap4id';
  port: number;
  host: string;
  dataDir: string;
}

export type Env = Readonly<Record<string, string | undefined>>;

const LOCAL_HOSTS = ['127.0.0.1', 'localhost'];
const DEFAULT_SNAP4ID = 'http://localhost:8090';

function fail(variable: string, reason: string): never {
  throw new ConfigError(`${variable}: ${reason}`);
}

function oneOf<T extends string>(env: Env, name: string, values: readonly [T, ...T[]]): T {
  const value = (env[name] || values[0]) as T;
  return values.includes(value) ? value : fail(name, `must be one of ${values.join(', ')}`);
}

/** `https`, or `http` on this machine. */
function address(variable: string, value: string): URL {
  if (!URL.canParse(value)) fail(variable, 'must be an absolute URL');
  const url = new URL(value);
  const local = url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname);
  if (url.protocol !== 'https:' && !local) fail(variable, 'must be https:// (http:// only for 127.0.0.1 or localhost)');
  return url;
}

function origin(variable: string, value: string): string {
  const url = address(variable, value);
  if (url.origin !== value) fail(variable, `must be an origin such as ${url.origin}, without a path or a slash`);
  return value;
}

function read(variable: string, path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return fail(variable, 'cannot be read');
  }
}

export function loadConfig(env: Env): PortalConfig {
  const snap4idOrigin = origin('SNAP4ID_ORIGIN', env.SNAP4ID_ORIGIN || DEFAULT_SNAP4ID);
  const api = address('SNAP4ID_API_BASE_URL', env.SNAP4ID_API_BASE_URL || snap4idOrigin);
  const payment = oneOf(env, 'PORTAL_PAYMENT', ['partner', 'snap4id']);
  const port = Number(env.PORT || 8013);
  if (!Number.isInteger(port) || port < 0 || port > 65535) fail('PORT', 'must be a port number');

  // Only against a Snap4ID on this machine: the fake page's test keys, which it creates on its first start.
  const testKeys = LOCAL_HOSTS.includes(api.hostname) ? testKeysDir() : undefined;
  let keyId = env.SNAP4ID_KEY_ID;
  if (!keyId && testKeys) {
    const ids = read('SNAP4ID_KEY_ID (start the fake page first)', join(testKeys, 'key-ids.json'));
    keyId = (JSON.parse(ids) as { partner: string }).partner;
  }
  if (env.SNAP4ID_PRIVATE_KEY && env.SNAP4ID_PRIVATE_KEY_FILE) {
    fail('SNAP4ID_PRIVATE_KEY', 'set only one of SNAP4ID_PRIVATE_KEY and SNAP4ID_PRIVATE_KEY_FILE');
  }
  const keyFile = env.SNAP4ID_PRIVATE_KEY_FILE || (testKeys && join(testKeys, 'partner.ed25519.private.pem'));
  const privateKey = env.SNAP4ID_PRIVATE_KEY || (keyFile ? read('SNAP4ID_PRIVATE_KEY_FILE', keyFile) : undefined) || '';
  try {
    if (createPrivateKey(privateKey).asymmetricKeyType !== 'ed25519') throw new Error();
  } catch {
    fail('SNAP4ID_PRIVATE_KEY', 'set it, or SNAP4ID_PRIVATE_KEY_FILE, to a PKCS #8 PEM Ed25519 private key');
  }

  return {
    snap4idOrigin,
    apiBaseUrl: api.href.replace(/\/+$/, ''),
    partnerId: env.SNAP4ID_PARTNER_ID || (payment === 'partner' ? 'test-web-partner' : 'test-web-snap4id'),
    keyId: keyId || fail('SNAP4ID_KEY_ID', 'is required'),
    privateKey,
    environment: oneOf(env, 'SNAP4ID_ENVIRONMENT', ['sandbox', 'production']),
    portalOrigin: origin('PORTAL_ORIGIN', env.PORTAL_ORIGIN || `http://127.0.0.1:${port}`),
    payment,
    port,
    host: env.HOST || '127.0.0.1',
    dataDir: env.DATA_DIR || join(localDir(), 'partner-portal', String(port)),
  };
}
