/**
 * Getting the paid photo onto the school's server: `getJob` lists the files with signed links, which die with the job,
 * so copy them as soon as the job is paid. Safe to call at any time and more than once; a failure is logged and the next
 * call tries again.
 */
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Deps } from './context';

const SAFE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

async function copy(deps: Omit<Deps, 'syncPhoto'>, jobId: string): Promise<void> {
  if (deps.state.data.jobs[jobId]?.files.length) return;
  const job = await deps.client.getJob(jobId, { signal: AbortSignal.timeout(12_000) });
  if (!job.paid || !job.artifacts?.length) return;
  const dir = join(deps.config.dataDir, 'files', jobId);
  await mkdir(dir, { recursive: true });
  for (const { filename, url } of job.artifacts) {
    // The name becomes a path: never trust it to be a plain file name.
    if (!SAFE_FILENAME.test(filename)) throw new Error('unsafe file name');
    const response = await deps.fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`download answered ${response.status}`);
    await writeFile(join(dir, `${filename}.part`), Buffer.from(await response.arrayBuffer()));
    await rename(join(dir, `${filename}.part`), join(dir, filename));
  }
  await deps.state.update((data) => {
    const record = (data.jobs[jobId] ??= { files: [] });
    record.files = job.artifacts!.map((a) => a.filename);
    record.orderCode = job.order_code;
  });
}

export function createPhotoSync(deps: Omit<Deps, 'syncPhoto'>): Deps['syncPhoto'] {
  const running = new Map<string, Promise<void>>();
  return (jobId) => {
    let run = running.get(jobId);
    if (!run) {
      run = copy(deps, jobId)
        // The error text can carry a signed link: log its name only.
        .catch((error: Error) => deps.log('copying the photo failed', { jobId, reason: error.name }))
        .finally(() => running.delete(jobId));
      running.set(jobId, run);
    }
    return run;
  };
}
