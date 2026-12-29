import { isJobId } from '@snap4id-sdk/embed-protocol/web-host';
import type { Options } from './types';

const fail = (what: string): never => {
  throw new Error(`Snap4ID: ${what}`);
};

/**
 * Throws on a configuration mistake, before anything is shown. Returns the Snap4ID origin and the absolute unlock
 * address: the only two places the script ever talks to.
 */
export function checkOptions({ partnerId, origin, unlock, unlockUrl, jobId }: Options): {
  origin: string;
  unlockUrl: string | undefined;
} {
  if (typeof partnerId !== 'string' || !/^[\w-]+$/.test(partnerId)) fail('partnerId is missing or not valid');
  // Empty = none: a portal's template or state has '' when there is no job yet.
  if (jobId && !isJobId(jobId)) fail('jobId is not a Snap4ID job id');
  if (unlock != null && typeof unlock !== 'function') fail('unlock must be a function');
  if (unlock != null && unlockUrl != null) fail('set unlock or unlockUrl, not both');
  const page = parse(origin);
  if (!origin || page?.origin !== origin || !/^https?:/.test(origin)) fail('origin is missing or not an origin');
  const target = parse(unlockUrl, document.baseURI);
  if (unlockUrl != null && (!target || (target.origin !== location.origin && target.protocol !== 'https:')))
    fail('unlockUrl must be an address on this site, or https');
  return { origin: origin as string, unlockUrl: target?.href };
}

function parse(address: string | undefined, base?: string): URL | undefined {
  try {
    return address ? new URL(address, base) : undefined;
  } catch {
    return undefined;
  }
}
