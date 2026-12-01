/**
 * Build-time settings (EXPO_PUBLIC_* variables, inlined by Metro). Nothing here is secret. An invalid set is reported
 * as a list of problems, each naming its variable; the app then shows a configuration error instead of starting.
 */
export type PurchasesMode = 'built-in' | 'app';
export type TrustMode = 'verifier' | 'backend';

export interface Settings {
  /** Snap4ID origin; the component's origin policy decides what a release build accepts. */
  origin: string;
  /**
   * The component's `trustedOrigins`: a non-production HTTPS origin set at build time (a pre-production Snap4ID you
   * were given) is trusted, so a release build can load it too. Empty for production, and for local HTTP origins
   * (development builds accept those anyway; release builds never do).
   */
  trustedOrigins: string[];
  /**
   * The component's test-only `allowLocalOrigins`: true only when the build-time origin is `http` loopback (a release
   * build exercised against a local stack, e.g. the Play bundle over `adb reverse`); false for every other origin.
   */
  allowLocalOrigins: boolean;
  partnerId: string;
  /** Who buys: the component through the device store (`built-in`), or this app's own store code (`app`). */
  purchases: PurchasesMode;
  /** Who unlocks the job: Snap4ID's hosted verifier (`verifier`), or your backend (`backend`). */
  trust: TrustMode;
  backendUrl: string | undefined;
  /** The development-only fake store (`src/dev-test-store.ts`). Always false outside development builds. */
  testStore: boolean;
}

export type SettingsResult = { ok: true; settings: Settings } | { ok: false; problems: string[] };

export type SettingsEnv = Readonly<Record<string, string | undefined>>;

export const DEFAULT_ORIGIN = 'https://snap4.id';
const PARTNER_ID = /^[a-z0-9][a-z0-9-]{1,31}$/;

/** The environment as Metro inlines it: each variable must be named literally, so it is listed here. */
export function readEnv(): SettingsEnv {
  return {
    EXPO_PUBLIC_SNAP4ID_ORIGIN: process.env.EXPO_PUBLIC_SNAP4ID_ORIGIN,
    EXPO_PUBLIC_SNAP4ID_PARTNER_ID: process.env.EXPO_PUBLIC_SNAP4ID_PARTNER_ID,
    EXPO_PUBLIC_SNAP4ID_PURCHASES: process.env.EXPO_PUBLIC_SNAP4ID_PURCHASES,
    EXPO_PUBLIC_SNAP4ID_TRUST: process.env.EXPO_PUBLIC_SNAP4ID_TRUST,
    EXPO_PUBLIC_PARTNER_BACKEND_URL: process.env.EXPO_PUBLIC_PARTNER_BACKEND_URL,
    EXPO_PUBLIC_SNAP4ID_TEST_STORE: process.env.EXPO_PUBLIC_SNAP4ID_TEST_STORE,
  };
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function trustedOriginsFor(origin: string): string[] {
  const url = new URL(origin);
  return url.protocol === 'https:' && url.origin !== DEFAULT_ORIGIN ? [url.origin] : [];
}

function isLoopbackHttp(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === '10.0.2.2');
  } catch {
    return false;
  }
}

export function parseSettings(env: SettingsEnv, isDevelopment: boolean): SettingsResult {
  const problems: string[] = [];
  const get = (name: string): string => (env[name] ?? '').trim();

  const origin = get('EXPO_PUBLIC_SNAP4ID_ORIGIN') || DEFAULT_ORIGIN;
  if (!isHttpUrl(origin)) problems.push('EXPO_PUBLIC_SNAP4ID_ORIGIN: not a URL');

  const partnerId = get('EXPO_PUBLIC_SNAP4ID_PARTNER_ID');
  if (!partnerId) problems.push('EXPO_PUBLIC_SNAP4ID_PARTNER_ID: required (your partner id)');
  else if (!PARTNER_ID.test(partnerId)) problems.push('EXPO_PUBLIC_SNAP4ID_PARTNER_ID: not a valid partner id');

  const purchases = get('EXPO_PUBLIC_SNAP4ID_PURCHASES') || 'built-in';
  if (purchases !== 'built-in' && purchases !== 'app') {
    problems.push("EXPO_PUBLIC_SNAP4ID_PURCHASES: must be 'built-in' or 'app'");
  }

  const trust = get('EXPO_PUBLIC_SNAP4ID_TRUST') || 'verifier';
  if (trust !== 'verifier' && trust !== 'backend') {
    problems.push("EXPO_PUBLIC_SNAP4ID_TRUST: must be 'verifier' or 'backend'");
  }

  const backendUrl = get('EXPO_PUBLIC_PARTNER_BACKEND_URL') || undefined;
  if (trust === 'backend' && !backendUrl) {
    problems.push("EXPO_PUBLIC_PARTNER_BACKEND_URL: required with EXPO_PUBLIC_SNAP4ID_TRUST='backend'");
  } else if (backendUrl && !isHttpUrl(backendUrl)) {
    problems.push('EXPO_PUBLIC_PARTNER_BACKEND_URL: not an http(s) URL');
  }

  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    settings: {
      origin,
      trustedOrigins: trustedOriginsFor(origin),
      allowLocalOrigins: isLoopbackHttp(origin),
      partnerId,
      purchases: purchases as PurchasesMode,
      trust: trust as TrustMode,
      backendUrl,
      testStore: get('EXPO_PUBLIC_SNAP4ID_TEST_STORE') === '1' && isDevelopment,
    },
  };
}

export function loadSettings(): SettingsResult {
  return parseSettings(readEnv(), __DEV__);
}
