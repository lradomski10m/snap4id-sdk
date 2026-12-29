/**
 * Unlock a photo made on your website with one of the user's grants. Copy this file into your backend.
 *
 * A grant is one paid or approved photo: a row in your own database. One grant unlocks one photo. The hard part is not
 * losing or double-spending it when the user opens two tabs, a server crashes or an answer gets lost. The rule that
 * solves it: write down that you are about to call Snap4ID *before* you call. After that, until Snap4ID gives a clear
 * answer, the grant may already have paid for that photo, so repeat the same call (which is always safe) and never use
 * the grant for another photo.
 *
 * Your endpoint: check the session, then `checkBrowserRequest`, then that this user made the job (save the job id with the
 * user when the script reports it; answer 404 otherwise), then `unlockWithGrant`, and send its status and body.
 */
import { isPartnerApiError, type PartnerClient, type WebUnlockInput } from '@snap4id-sdk/partner-api';

export interface Photo {
  jobId: string;
  paymentRef: string;
}
/** Saved before the call to Snap4ID, so a reserved grant may already have paid for this photo. */
export interface Reservation extends Photo {
  status: 'reserved';
}
export interface Grant {
  /** Sent to Snap4ID as `transaction_id`: `^[A-Za-z0-9._:-]{1,128}$`, never reused, no personal data. */
  id: string;
  /** `used` with `jobId: null`: Snap4ID says it paid for another photo, and we have no record of which. */
  state: { status: 'free' } | Reservation | { status: 'used'; jobId: string | null };
  /** The last photo this grant was sent for without paying for it. */
  lastPhoto?: Photo;
}

export interface GrantStore {
  /**
   * Runs `change` on one user's grants in one transaction, and saves what it changed. Calls for one user must run one
   * after another. In SQL: `BEGIN; SELECT * FROM grants WHERE user_id = $1 ORDER BY id FOR UPDATE; UPDATE …; COMMIT`.
   */
  transaction<T>(userId: string, change: (grants: Grant[]) => T): Promise<T>;
}

export interface WebUnlockDeps {
  client: Pick<PartnerClient, 'unlock'>;
  grants: GrantStore;
  /** `production` is billed, `sandbox` is not. */
  environment: WebUnlockInput['environment'];
  log: (message: string, details: Record<string, unknown>) => void;
  sleep?: (ms: number) => Promise<void>;
}

/** What to send to the browser. The Snap4ID script tries again after a `5xx`. */
export type WebUnlockReply =
  | { status: 200; body: { status: 'unlocked' } }
  | { status: 403; body: { status: 'denied' } }
  | { status: 500; body: { error: 'unlock_refused' } }
  | { status: 503; body: { error: 'try_again' } };

const UNLOCKED: WebUnlockReply = { status: 200, body: { status: 'unlocked' } };
const DENIED: WebUnlockReply = { status: 403, body: { status: 'denied' } };
const REFUSED: WebUnlockReply = { status: 500, body: { error: 'unlock_refused' } };
const TRY_AGAIN: WebUnlockReply = { status: 503, body: { error: 'try_again' } };

/** For the whole request. The script in the browser waits 20 s. */
const TIME_LIMIT_MS = 12_000;
const RETRY_AFTER_MS = 1_000;

/** Was this request made by the Snap4ID script on your own page? Stops other sites from spending a user's grant. */
export function checkBrowserRequest(
  headers: Record<string, string | string[] | undefined>,
  { portalOrigin }: { portalOrigin: string },
): boolean {
  return headers['x-snap4id-embed'] === '1' && headers.origin === portalOrigin;
}

/** Trusts `jobId`: check first that the job is this user's, or their grant can pay for someone else's photo. */
export async function unlockWithGrant(
  deps: WebUnlockDeps,
  request: { userId: string; jobId: string; paymentRef: string },
): Promise<WebUnlockReply> {
  const { userId, jobId, paymentRef } = request;
  const signal = AbortSignal.timeout(TIME_LIMIT_MS);

  while (!signal.aborted) {
    const next = await deps.grants.transaction(userId, (grants) => chooseGrant(grants, jobId, paymentRef));
    if (next === 'unlocked') return UNLOCKED;
    if (next === 'denied') return DENIED;

    // Usually this photo. When the only grant is held for another photo, first find out whether that one was paid.
    const { grantId, held } = next;
    const result = await sendUnlock(deps, next, signal);
    await deps.grants.transaction(userId, (grants) => saveResult(grants, next, result));

    if (result === 'unknown') return TRY_AGAIN;
    if (result === 'setup_refused') return REFUSED;
    if (result === 'spent') {
      deps.log('grant already paid for another photo; if you have no record of that photo, contact Snap4ID', {
        grantId,
      });
    } else if (held.jobId === jobId) {
      return result === 'refused' ? REFUSED : UNLOCKED;
    }
    // The grant is now used or free: choose again.
  }
  return TRY_AGAIN;
}

/** `firstSend`: no earlier call with this reservation can be running or have got lost. */
interface Choice {
  grantId: string;
  held: Reservation;
  lastPhoto: Photo | undefined;
  firstSend: boolean;
}

/** Runs inside a transaction, so two tabs can't take the same grant for two photos. */
function chooseGrant(grants: Grant[], jobId: string, paymentRef: string): Choice | 'unlocked' | 'denied' {
  if (grants.some(({ state }) => state.status === 'used' && state.jobId === jobId)) return 'unlocked';

  const own = grants.find(({ state }) => state.status === 'reserved' && state.jobId === jobId);
  // Asked before (another tab, a crash, a lost answer): repeat exactly that call.
  if (own?.state.status === 'reserved') {
    return { grantId: own.id, held: { ...own.state }, lastPhoto: own.lastPhoto, firstSend: false };
  }
  const usable = grants.find(({ state }) => state.status === 'free');
  if (usable !== undefined) {
    const held: Reservation = { status: 'reserved', jobId, paymentRef };
    usable.state = held;
    return { grantId: usable.id, held: { ...held }, lastPhoto: usable.lastPhoto, firstSend: true };
  }
  for (const { id, state, lastPhoto } of grants) {
    if (state.status === 'reserved') return { grantId: id, held: { ...state }, lastPhoto, firstSend: false };
  }
  return 'denied';
}

type Result =
  | 'paid' //          this grant paid for the photo
  | 'paid_otherwise' // the photo was already paid, without this grant
  | 'refused' //       this grant did not pay for the photo, and nothing is still running
  | 'setup_refused' // your key or configuration was refused: says nothing about an earlier call
  | 'spent' //         this grant paid for another photo
  | 'unknown'; //      no clear answer: it may have paid

async function sendUnlock(deps: WebUnlockDeps, choice: Choice, signal: AbortSignal): Promise<Result> {
  const { grantId, held, lastPhoto, firstSend } = choice;
  const result = await callUnlock(deps, grantId, held, firstSend, signal);
  if (result !== 'spent') return result;

  // Not sure yet: Snap4ID may be letting go of this grant right now, after another photo turned out to be paid already.
  await (deps.sleep ?? wait)(RETRY_AFTER_MS);
  if (lastPhoto !== undefined) {
    // A late call for that photo may have tied the grant to it again. Repeating the call unties it.
    const last = await callUnlock(deps, grantId, lastPhoto, false, signal);
    if (last === 'unknown' || last === 'setup_refused') return last;
  }
  return callUnlock(deps, grantId, held, firstSend, signal);
}

async function callUnlock(
  deps: WebUnlockDeps,
  grantId: string,
  { jobId, paymentRef }: Photo,
  firstSend: boolean,
  signal: AbortSignal,
): Promise<Result> {
  try {
    await deps.client.unlock(
      jobId,
      { payment_ref: paymentRef, platform: 'web', transaction_id: grantId, environment: deps.environment },
      { signal },
    );
    return 'paid';
  } catch (error) {
    if (!isPartnerApiError(error)) throw error; // a bug, not an answer: the grant stays reserved
    if (error.code === 'already_paid') return 'paid_otherwise';
    if (error.code === 'transaction_already_used') return 'spent';
    deps.log('unlock failed', { code: error.code, requestId: error.requestId, jobId, grantId });
    switch (error.code) {
      case 'job_not_payable':
      case 'not_found':
      case 'payment_ref_mismatch':
      case 'invalid_platform':
      case 'invalid_request':
      case 'invalid_argument':
        return 'refused';
      case 'unauthorized':
      case 'environment_not_allowed':
        // The client also retries by itself: only a single attempt proves that nothing was unlocked.
        return firstSend && error.attempts === 1 ? 'refused' : 'setup_refused';
      default:
        return 'unknown';
    }
  }
}

function saveResult(grants: Grant[], { grantId, held }: Choice, result: Result): void {
  const grant = grants.find(({ id }) => id === grantId);
  if (grant === undefined || result === 'unknown' || result === 'setup_refused') return; // stays reserved
  if (result === 'paid') {
    grant.state = { status: 'used', jobId: held.jobId }; // a fact, whatever another tab wrote meanwhile
    return;
  }
  // Another tab may have moved the grant on while we waited: then this result is old, and is dropped.
  const { state } = grant;
  if (state.status !== 'reserved' || state.jobId !== held.jobId || state.paymentRef !== held.paymentRef) return;
  grant.state = result === 'spent' ? { status: 'used', jobId: null } : { status: 'free' };
  grant.lastPhoto = { jobId: held.jobId, paymentRef: held.paymentRef };
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
