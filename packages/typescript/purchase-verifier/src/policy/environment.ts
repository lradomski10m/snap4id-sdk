/**
 * Receipt environments: the environment mapping from what the store says and the allowance per deployment
 * (including the expiry of sandbox receipts in production).
 */
import { ConfigInvalid, type PartnerConfigRecord, type ReceiptEnvironment } from '../config/schema';
import type { DeploymentPolicy } from './runtime-config';

/**
 * App Store signed transaction `environment` → receipt environment. Unknown values (and a missing one) → null, which
 * the caller answers with `invalid_receipt`.
 */
export function appStoreEnvironment(environment: unknown): Exclude<ReceiptEnvironment, 'test'> | null {
  switch (environment) {
    case 'Production':
      return 'production';
    case 'Sandbox':
      return 'sandbox';
    case 'Xcode':
    case 'LocalTesting':
      return 'xcode';
    default:
      return null;
  }
}

/**
 * Play purchase data `purchaseType` → receipt environment: 0 (test purchase, licence tester) → `sandbox`; any other
 * value or absent → `production`. A present value that is not an integer is not a Play payload → null
 * (`invalid_receipt`).
 */
export function playEnvironment(purchaseType: unknown): Extract<ReceiptEnvironment, 'production' | 'sandbox'> | null {
  if (purchaseType === undefined) return 'production';
  if (typeof purchaseType !== 'number' || !Number.isInteger(purchaseType)) return null;
  return purchaseType === 0 ? 'sandbox' : 'production';
}

/** Environments a production deployment never accepts, and that a production configuration must not list. */
const NEVER_IN_PRODUCTION: readonly ReceiptEnvironment[] = ['xcode', 'test'];

/**
 * Deployment rules on a configuration. A production
 * configuration listing `xcode` or `test` is invalid; the caller answers that partner's requests with
 * `internal_error`. Throws `ConfigInvalid`.
 */
export function checkConfigForDeployment(
  config: Pick<PartnerConfigRecord, 'allowed_environments'>,
  policy: Pick<DeploymentPolicy, 'deployment'>,
  where: string,
): void {
  if (policy.deployment !== 'production') return;
  const listed = config.allowed_environments.filter((env) => NEVER_IN_PRODUCTION.includes(env));
  if (listed.length > 0) {
    throw new ConfigInvalid(where, [
      `allowed_environments: ${listed.join(', ')} not allowed in a production deployment`,
    ]);
  }
}

/**
 * Whether a verified receipt's environment may unlock.
 *
 * - Test deployment: the environment is listed in `allowed_environments` (`sandbox_in_prod_until` is ignored).
 * - Production deployment: `production` if listed; `sandbox` only while `sandbox_in_prod_until` is strictly after
 *   `now`, listed or not (an expired or absent date refuses it even when listed); `xcode` and `test` never.
 */
export function isEnvironmentAllowed(
  environment: ReceiptEnvironment,
  config: Pick<PartnerConfigRecord, 'allowed_environments' | 'sandbox_in_prod_until'>,
  policy: Pick<DeploymentPolicy, 'deployment'>,
  now: Date,
): boolean {
  if (policy.deployment === 'test') return config.allowed_environments.includes(environment);
  switch (environment) {
    case 'production':
      return config.allowed_environments.includes('production');
    case 'sandbox': {
      if (config.sandbox_in_prod_until === undefined) return false;
      const until = Date.parse(config.sandbox_in_prod_until);
      return Number.isFinite(until) && until > now.getTime();
    }
    case 'xcode':
    case 'test':
      return false;
  }
}
