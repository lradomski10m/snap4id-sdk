/**
 * Keeping the paid files: `getJob` lists the job's artifacts with their signed links, each is copied to
 * `{dataDir}/files/{jobId}/{filename}` (through a temp file, so a partial download never becomes the final file).
 * The links die with the job (30 days in production), so copy early; recovery retries what failed.
 */
import { createWriteStream } from 'node:fs';
import { access, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isPartnerApiError, type PartnerJobArtifact } from '@snap4id-sdk/partner-api';
import type { Deps } from './context';
import type { JobRecord } from './state';

export type CopyOutcome = 'copied' | 'pending' | 'unpaid' | 'expired';

const SAFE_FILENAME = /^[A-Za-z0-9._-]+$/;
const DOWNLOAD_TIMEOUT_MS = 30_000;

/** Never trust `filename` to be a plain file name: it becomes a path. */
export function isSafeFilename(filename: string): boolean {
  return SAFE_FILENAME.test(filename) && filename !== '.' && filename !== '..' && !filename.startsWith('.');
}

async function download(deps: Deps, artifact: PartnerJobArtifact, target: string): Promise<void> {
  const response = await deps.fetch(artifact.url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok || response.body === null) throw new Error(`download answered ${response.status}`);
  await mkdir(dirname(target), { recursive: true });
  const temp = `${target}.part`;
  await pipeline(Readable.fromWeb(response.body as never), createWriteStream(temp)).then(
    () => rename(temp, target),
    (error: unknown) => rm(temp, { force: true }).then(() => Promise.reject(error)),
  );
}

function patchJob(deps: Deps, jobId: string, patch: Partial<JobRecord>): Promise<void> {
  return deps.state.update((data) => {
    const job = data.jobs[jobId];
    if (job) data.jobs[jobId] = { ...job, ...patch, updatedAt: deps.now().toISOString() };
  });
}

/**
 * Copies a paid job's files. Resolves to what happened; never throws for a download or an API failure (those are
 * logged and leave the job `paid_pending_files` for the next recovery run).
 */
export async function copyJobFiles(deps: Deps, jobId: string): Promise<CopyOutcome> {
  const record = deps.state.data.jobs[jobId];
  const expire = async (): Promise<CopyOutcome> => {
    await patchJob(deps, jobId, { state: 'expired' });
    return 'expired';
  };
  if (record?.state === 'expired') return 'expired';
  if (record?.expiresAt !== undefined && Date.parse(record.expiresAt) <= deps.now().getTime()) return expire();

  let job;
  try {
    job = await deps.client.getJob(jobId, { signal: AbortSignal.timeout(12_000) });
  } catch (error) {
    const api = isPartnerApiError(error) ? error : undefined;
    if (api?.code === 'not_found') {
      deps.log('warn', 'job is gone, files can no longer be copied', { jobId, requestId: api.requestId });
      return expire();
    }
    deps.log('warn', 'getJob failed, will retry', { jobId, code: api?.code ?? 'unknown', requestId: api?.requestId });
    return 'pending';
  }
  if (!job.paid) return 'unpaid';

  const artifacts = job.artifacts ?? [];
  const copied: string[] = [];
  let failed = artifacts.length === 0;
  for (const artifact of artifacts) {
    const target = join(deps.dataDir, 'files', jobId, artifact.filename);
    try {
      if (!isSafeFilename(artifact.filename)) throw new Error('unsafe filename');
      if (
        !(await access(target).then(
          () => true,
          () => false,
        ))
      )
        await download(deps, artifact, target);
      copied.push(artifact.filename);
    } catch (error) {
      // The error text can carry the signed URL: log the artifact code only.
      deps.log('warn', 'artifact copy failed', { jobId, artifact: artifact.code, reason: (error as Error).name });
      failed = true;
    }
  }
  const expiresAt = artifacts[0]?.expires_at;
  await patchJob(deps, jobId, {
    files: copied,
    orderCode: job.order_code,
    ...(expiresAt === undefined ? {} : { expiresAt }),
    state: failed ? 'paid_pending_files' : 'files_copied',
  });
  return failed ? 'pending' : 'copied';
}
