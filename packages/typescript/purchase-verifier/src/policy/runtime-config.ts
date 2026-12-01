/**
 * Runtime configuration from environment variables . Read once at startup; any refused combination throws `StartupRefused` with a one-line reason, so a
 * hosted deploy fails its readiness check instead of serving, and the local server never listens.
 *
 * Nothing here has a "production unless told otherwise" or "test unless told otherwise" default: the deployment is
 * required, and test receipts are off unless explicitly `true`.
 */

export type Deployment = 'production' | 'test';

/** What the receipt checks need to know about the deployment. */
export interface DeploymentPolicy {
  readonly deployment: Deployment;
  readonly acceptTestReceipts: boolean;
}

export type AppCheckMode = 'enforce' | 'off';
export type ConfigSourceKind = 'secret-manager' | 'file';

export interface RuntimeConfig extends DeploymentPolicy {
  readonly appCheck: AppCheckMode;
  /** Core project id; set whenever App Check is enforced or Secret Manager is the source. */
  readonly projectId: string | null;
  readonly configSource: ConfigSourceKind;
  /** Set exactly when `configSource` is `file`. */
  readonly configDir: string | null;
  /** Partner API base URL (`https:` in production). */
  readonly apiBaseUrl: string;
  /** Exact allowed origins (`https:` in production). */
  readonly allowedOrigins: readonly string[];
  /** Hosting site names whose preview channels `https://<site>--<channel>.web.app` are allowed. */
  readonly previewSites: readonly string[];
  readonly port: number;
}

export const DEFAULT_PORT = 8080;

export class StartupRefused extends Error {
  override readonly name = 'StartupRefused';
  constructor(readonly reason: string) {
    super(`purchase verifier refused to start: ${reason}`);
  }
}

export type RuntimeEnv = Readonly<Record<string, string | undefined>>;

const V = {
  deployment: 'PURCHASE_VERIFIER_DEPLOYMENT',
  acceptTestReceipts: 'PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS',
  appCheck: 'PURCHASE_VERIFIER_APP_CHECK',
  projectId: 'PURCHASE_VERIFIER_PROJECT_ID',
  configSource: 'PURCHASE_VERIFIER_CONFIG_SOURCE',
  configDir: 'PURCHASE_VERIFIER_CONFIG_DIR',
  apiBaseUrl: 'PURCHASE_VERIFIER_API_BASE_URL',
  allowedOrigins: 'PURCHASE_VERIFIER_ALLOWED_ORIGINS',
  previewSites: 'PURCHASE_VERIFIER_PREVIEW_SITES',
  port: 'PORT',
} as const;

/** A GCP project id (6–30 characters). */
const PROJECT_ID_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
/** A Firebase Hosting site name (a DNS label; `--` is the channel separator, so it may not contain it). */
const SITE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function value(env: RuntimeEnv, name: string): string | undefined {
  const raw = env[name]?.trim();
  return raw ? raw : undefined;
}

function oneOf<T extends string>(env: RuntimeEnv, name: string, allowed: readonly T[], fallback?: T): T {
  const raw = value(env, name);
  if (raw === undefined) {
    if (fallback !== undefined) return fallback;
    throw new StartupRefused(`${name} is required (${allowed.join(' | ')})`);
  }
  if (!(allowed as readonly string[]).includes(raw)) {
    throw new StartupRefused(`${name} must be one of ${allowed.join(' | ')}`);
  }
  return raw as T;
}

function list(env: RuntimeEnv, name: string): string[] {
  return (value(env, name) ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function httpUrl(raw: string, name: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new StartupRefused(`${name} is not a URL`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new StartupRefused(`${name} must be an http(s) URL`);
  }
  if (url.username || url.password) throw new StartupRefused(`${name} must not carry credentials`);
  return url;
}

/** Parses and validates the runtime configuration. Throws `StartupRefused` on the first refused rule. */
export function parseRuntimeConfig(env: RuntimeEnv): RuntimeConfig {
  const deployment = oneOf<Deployment>(env, V.deployment, ['production', 'test']);
  const acceptTestReceipts = oneOf(env, V.acceptTestReceipts, ['true', 'false'], 'false') === 'true';
  const appCheck = oneOf<AppCheckMode>(env, V.appCheck, ['enforce', 'off']);
  const configSource = oneOf<ConfigSourceKind>(env, V.configSource, ['secret-manager', 'file']);
  const production = deployment === 'production';

  if (production && acceptTestReceipts) {
    throw new StartupRefused(`${V.acceptTestReceipts}=true is not allowed in a production deployment`);
  }
  if (production && appCheck === 'off') {
    throw new StartupRefused(`${V.appCheck}=off is not allowed in a production deployment`);
  }

  const projectId = value(env, V.projectId) ?? null;
  if (projectId === null && (appCheck === 'enforce' || configSource === 'secret-manager')) {
    throw new StartupRefused(`${V.projectId} is required when App Check is enforced or the source is secret-manager`);
  }
  if (projectId !== null && !PROJECT_ID_PATTERN.test(projectId)) {
    throw new StartupRefused(`${V.projectId} is not a project id`);
  }

  const configDir = configSource === 'file' ? (value(env, V.configDir) ?? null) : null;
  if (configSource === 'file' && configDir === null) {
    throw new StartupRefused(`${V.configDir} is required when ${V.configSource}=file`);
  }

  const apiBaseRaw = value(env, V.apiBaseUrl);
  if (apiBaseRaw === undefined) throw new StartupRefused(`${V.apiBaseUrl} is required`);
  const apiBase = httpUrl(apiBaseRaw, V.apiBaseUrl);
  if (production && apiBase.protocol !== 'https:') {
    throw new StartupRefused(`${V.apiBaseUrl} must be https in a production deployment`);
  }

  const allowedOrigins = list(env, V.allowedOrigins).map((origin) => {
    const url = httpUrl(origin, V.allowedOrigins);
    if (url.origin !== origin) {
      throw new StartupRefused(`${V.allowedOrigins} entries must be bare origins (scheme://host[:port]): ${origin}`);
    }
    if (production && url.protocol !== 'https:') {
      throw new StartupRefused(`${V.allowedOrigins} must be https in a production deployment: ${origin}`);
    }
    return origin;
  });

  const previewSites = list(env, V.previewSites).map((site) => {
    if (!SITE_PATTERN.test(site) || site.includes('--')) {
      throw new StartupRefused(`${V.previewSites} entries must be Hosting site names: ${site}`);
    }
    return site;
  });

  const portRaw = value(env, V.port);
  const port = portRaw === undefined ? DEFAULT_PORT : Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || (portRaw !== undefined && !/^\d+$/.test(portRaw))) {
    throw new StartupRefused(`${V.port} must be a TCP port number`);
  }

  return Object.freeze({
    deployment,
    acceptTestReceipts,
    appCheck,
    projectId,
    configSource,
    configDir,
    apiBaseUrl: apiBaseRaw,
    allowedOrigins: Object.freeze(allowedOrigins),
    previewSites: Object.freeze(previewSites),
    port,
  });
}
