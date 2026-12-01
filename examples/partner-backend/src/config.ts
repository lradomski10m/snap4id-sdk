/**
 * Configuration: read once at start from the environment. A missing or invalid value stops
 * the process; the reason never contains a secret (no key material, no file contents).
 */
import { readFileSync } from 'node:fs';
import {
  ConfigInvalid,
  checkConfigForDeployment,
  loadPartnerConfig,
  parseEd25519PrivateKey,
  parseJsonQuietly,
  type DeploymentPolicy,
  type PartnerConfig,
} from '@snap4id-sdk/purchase-verifier';

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  constructor(
    readonly variable: string,
    readonly reason: string,
  ) {
    super(`${variable}: ${reason}`);
  }
}

export interface BackendConfig {
  port: number;
  host: string;
  /** Snap4ID base URL. */
  apiBaseUrl: string;
  partnerId: string;
  keyId: string;
  /** PKCS #8 PEM of your Ed25519 private key. Secret: never log it. */
  privateKeyPem: string;
  partnerConfig: PartnerConfig;
  policy: DeploymentPolicy;
  dataDir: string;
  recoveryIntervalMs: number;
}

export type Env = Readonly<Record<string, string | undefined>>;
export type ReadTextFile = (path: string) => string;

function fail(variable: string, reason: string): never {
  throw new ConfigError(variable, reason);
}

const text = (env: Env, name: string): string | undefined => env[name] || undefined;
const required = (env: Env, name: string): string => text(env, name) ?? fail(name, 'is required');

function integer(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = text(env, name);
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max)
    fail(name, `must be an integer from ${min} to ${max}`);
  return Number(raw);
}

function read(variable: string, path: string, readFile: ReadTextFile): string {
  try {
    return readFile(path);
  } catch {
    return fail(variable, 'cannot be read');
  }
}

/** Runs a loader from the library and reports its problems as a refusal naming `variable`. */
function checked<T>(variable: string, load: () => T): T {
  try {
    return load();
  } catch (error) {
    if (error instanceof ConfigInvalid) fail(variable, error.problems.join('; '));
    throw error;
  }
}

function privateKey(env: Env, readFile: ReadTextFile): string {
  const inline = text(env, 'SNAP4ID_PRIVATE_KEY');
  const file = text(env, 'SNAP4ID_PRIVATE_KEY_FILE');
  if ((inline === undefined) === (file === undefined)) {
    fail('SNAP4ID_PRIVATE_KEY', 'set exactly one of SNAP4ID_PRIVATE_KEY and SNAP4ID_PRIVATE_KEY_FILE');
  }
  const name = file === undefined ? 'SNAP4ID_PRIVATE_KEY' : 'SNAP4ID_PRIVATE_KEY_FILE';
  const pem = file === undefined ? inline : read(name, file, readFile);
  if (pem === undefined || parseEd25519PrivateKey(pem) === null) {
    fail(name, 'is not an unencrypted PKCS #8 PEM Ed25519 private key');
  }
  return pem;
}

export function loadConfig(env: Env, readFile: ReadTextFile = (path) => readFileSync(path, 'utf8')): BackendConfig {
  const rawUrl = required(env, 'SNAP4ID_API_BASE_URL');
  if (!URL.canParse(rawUrl)) fail('SNAP4ID_API_BASE_URL', 'must be an absolute URL');
  const apiBase = new URL(rawUrl);
  const local = apiBase.hostname === '127.0.0.1' || apiBase.hostname === 'localhost';
  if (apiBase.protocol !== 'https:' && !(apiBase.protocol === 'http:' && local)) {
    fail('SNAP4ID_API_BASE_URL', 'must be https:// (http:// only for 127.0.0.1 or localhost)');
  }
  const partnerId = required(env, 'SNAP4ID_PARTNER_ID');
  if (!/^[a-z0-9][a-z0-9-]{1,31}$/.test(partnerId)) fail('SNAP4ID_PARTNER_ID', 'is not a valid partner id');
  const keyId = required(env, 'SNAP4ID_KEY_ID');
  const privateKeyPem = privateKey(env, readFile);

  const path = required(env, 'PARTNER_CONFIG_FILE');
  const raw = read('PARTNER_CONFIG_FILE', path, readFile);
  const partnerConfig = checked('PARTNER_CONFIG_FILE', () =>
    loadPartnerConfig(parseJsonQuietly(raw, path), partnerId, path),
  );

  const acceptTest = text(env, 'ACCEPT_TEST_RECEIPTS') ?? '0';
  if (acceptTest !== '0' && acceptTest !== '1') fail('ACCEPT_TEST_RECEIPTS', 'must be 0 or 1');
  if (acceptTest === '1' && apiBase.hostname === 'snap4.id') {
    fail('ACCEPT_TEST_RECEIPTS', 'cannot be 1 against production Snap4ID');
  }
  const policy: DeploymentPolicy = {
    deployment: acceptTest === '1' ? 'test' : 'production',
    acceptTestReceipts: acceptTest === '1',
  };
  checked('PARTNER_CONFIG_FILE', () => checkConfigForDeployment(partnerConfig, policy, 'PARTNER_CONFIG_FILE'));

  return {
    port: integer(env, 'PORT', 8012, 1, 65535),
    host: text(env, 'HOST') ?? '127.0.0.1',
    apiBaseUrl: apiBase.toString().replace(/\/+$/, ''),
    partnerId,
    keyId,
    privateKeyPem,
    partnerConfig,
    policy,
    dataDir: text(env, 'DATA_DIR') ?? '.local/partner-backend',
    recoveryIntervalMs: integer(env, 'RECOVERY_INTERVAL_MS', 600_000, 10_000, 2_147_483_647),
  };
}
