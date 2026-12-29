/**
 * The two requests of the student's page and the office's approval. The checks come in this order, and all of them
 * matter: who is logged in, did our own page send this, is the job theirs, and only then spend a grant.
 */
import { isJobId, PaymentRefSchema } from '@snap4id-sdk/embed-protocol';
import { isPartnerApiError } from '@snap4id-sdk/partner-api';
import type { Deps, Reply } from './context';
import { grantStore, newGrant } from './state';
import type { Student } from './students';
import { checkBrowserRequest, unlockWithGrant } from './web-unlock';

export type Headers = Record<string, string | string[] | undefined>;

const error = (status: number, code: string): Reply => ({ status, body: { error: code } });

function parse(rawBody: string): Record<string, unknown> {
  try {
    return (JSON.parse(rawBody) as Record<string, unknown> | null) ?? {};
  } catch {
    return {};
  }
}

/** Login, then CSRF: the same for both requests. Returns the student, or the refusal. */
function check(deps: Deps, student: Student | undefined, headers: Headers): { student: Student } | Reply {
  if (!student) return error(401, 'not_logged_in');
  if (!checkBrowserRequest(headers, { portalOrigin: deps.config.portalOrigin })) return error(403, 'forbidden');
  return { student };
}

async function unlock(deps: Deps, userId: string, jobId: string, paymentRef: string): Promise<Reply> {
  const reply = await unlockWithGrant(
    {
      client: deps.client,
      grants: grantStore(deps.state),
      environment: deps.config.environment,
      log: deps.log,
    },
    { userId, jobId, paymentRef },
  );
  // Not awaited: the browser is waiting for the unlock's answer, not for the school's copy of the files.
  if (reply.status === 200) void deps.syncPhoto(jobId);
  return reply;
}

/** `POST /api/photo/unlock {jobId, paymentRef}`, sent by the Snap4ID script. */
export async function handleUnlock(
  deps: Deps,
  user: Student | undefined,
  headers: Headers,
  rawBody: string,
): Promise<Reply> {
  const checked = check(deps, user, headers);
  if ('status' in checked) return checked;
  const { student } = checked;
  const { jobId, paymentRef } = parse(rawBody);
  const ref = PaymentRefSchema.safeParse(paymentRef);
  if (typeof jobId !== 'string' || !isJobId(jobId) || !ref.success) return error(400, 'invalid_request');
  // The example's `unlockWithGrant` trusts the job id: whose job it is, only the portal knows.
  if (deps.state.data.jobs[jobId]?.userId !== student.id) return error(404, 'unknown_job');

  const grants = deps.state.data.grants[student.id] ?? [];
  const hasGrant = grants.some(({ state }) => state.status !== 'used' || state.jobId === jobId);
  if (student.needsApproval && !hasGrant) {
    await deps.state.update((data) => {
      data.approvals[jobId] = { userId: student.id, jobId, paymentRef: ref.data, granted: false };
    });
    return { status: 202, body: { status: 'pending' } };
  }
  return unlock(deps, student.id, jobId, ref.data);
}

/** The office approves: add one grant for the request (only once) and unlock from here, with no browser involved. */
export async function approve(deps: Deps, jobId: string): Promise<void> {
  if (!isJobId(jobId)) return; // From a form: `__proto__` would find an object that is not a request.
  const approval = await deps.state.update((data) => {
    const found = data.approvals[jobId];
    if (found && !found.granted) {
      (data.grants[found.userId] ??= []).push(newGrant());
      found.granted = true;
    }
    return found && { ...found };
  });
  if (!approval) return;
  const reply = await unlock(deps, approval.userId, jobId, approval.paymentRef);
  await deps.state.update((data) => {
    if (reply.status === 200) delete data.approvals[jobId];
    // The grant went to another photo: approving again adds a new one.
    else if (reply.status === 403) {
      const open = data.approvals[jobId];
      if (open) open.granted = false;
    }
  });
}

/**
 * `POST /api/photo/jobs {jobId, gone?}`, sent by the portal's own page: this job is mine (from `onJobCreated`), its
 * photo is ready (`onCompleted`), or with `gone` it can't be continued.
 */
export async function handleJob(
  deps: Deps,
  user: Student | undefined,
  headers: Headers,
  rawBody: string,
): Promise<Reply> {
  const checked = check(deps, user, headers);
  if ('status' in checked) return checked;
  const { student } = checked;
  const { jobId, gone } = parse(rawBody);
  if (typeof jobId !== 'string' || !isJobId(jobId)) return error(400, 'invalid_request');

  const owner = deps.state.data.jobs[jobId]?.userId;
  if (owner !== undefined && owner !== student.id) return error(404, 'unknown_job');
  if (owner === undefined) {
    // The id comes from the browser: accept it only if it is a job of this school, and only for one student.
    try {
      await deps.client.getJob(jobId, { signal: AbortSignal.timeout(12_000) });
    } catch (cause) {
      if (isPartnerApiError(cause) && cause.code === 'not_found') return error(404, 'unknown_job');
      deps.log('getJob failed', { jobId, code: isPartnerApiError(cause) ? cause.code : 'unknown' });
      return error(503, 'try_again');
    }
  }
  const mine = await deps.state.update((data) => {
    const record = (data.jobs[jobId] ??= { files: [] });
    record.userId ??= student.id;
    if (record.userId !== student.id) return false;
    if (gone === true) record.dropped = true;
    return true;
  });
  if (!mine) return error(404, 'unknown_job');
  if (gone !== true) await deps.syncPhoto(jobId);
  return { status: 200, body: { ok: true } };
}
