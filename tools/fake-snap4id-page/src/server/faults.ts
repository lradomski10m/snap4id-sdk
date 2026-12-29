/**
 * Faults for the next signed unlock calls, one per call in order (`POST /test/faults`), so a partner backend can be
 * tested against an outage, a slow or lost answer and the refusals that are hard to provoke.
 */
import { UnlockError } from './unlock';

export interface Fault {
  /** Answer with this status, without unlocking. Default: the status that belongs to `code`, else 503. */
  status?: number;
  /** Error code of that answer; default `service_unavailable`. */
  code?: string;
  /** Wait this long first. Alone, the call is then handled normally. */
  delayMs?: number;
  /** Handle the call, then close the connection without answering. */
  drop?: boolean;
}

const MAX_DELAY_MS = 60_000;
const DEFAULT_STATUS = 503;
const DEFAULT_CODE = 'service_unavailable';

const STATUS_OF_CODE: Readonly<Record<string, number>> = {
  [UnlockError.unauthorized]: 401,
  [UnlockError.invalidRequest]: 400,
  [UnlockError.invalidPlatform]: 400,
  [UnlockError.paymentRefMismatch]: 400,
  [UnlockError.unknownProduct]: 400,
  [UnlockError.environmentNotAllowed]: 400,
  [UnlockError.notFound]: 404,
  [UnlockError.transactionAlreadyUsed]: 409,
  [UnlockError.alreadyPaid]: 409,
  [UnlockError.jobNotPayable]: 409,
};

/** The refusal a fault answers with; undefined when the call is to be handled. */
export function faultAnswer({ status, code }: Fault): { status: number; code: string } | undefined {
  if (status === undefined && code === undefined) return undefined;
  return { status: status ?? STATUS_OF_CODE[code as string] ?? DEFAULT_STATUS, code: code ?? DEFAULT_CODE };
}

const isFault = (value: unknown): value is Fault => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { status, code, delayMs, drop, ...rest } = value as Record<string, unknown>;
  return (
    Object.keys(rest).length === 0 &&
    (status === undefined || (Number.isInteger(status) && (status as number) >= 400 && (status as number) <= 599)) &&
    (code === undefined || typeof code === 'string') &&
    (delayMs === undefined || (typeof delayMs === 'number' && delayMs >= 0 && delayMs <= MAX_DELAY_MS)) &&
    (drop === undefined || typeof drop === 'boolean') &&
    [status, code, delayMs, drop].some((field) => field !== undefined)
  );
};

/** `{ faults: [...] }`; null when it is not that. */
export function parseFaults(body: Record<string, unknown> | null): Fault[] | null {
  const faults = body?.faults;
  return Array.isArray(faults) && faults.every(isFault) ? faults : null;
}
