/**
 * The opt-in download helper: the component never downloads by default. An app that wants local
 * copies calls this from its `onCompleted`. Platform-free: it works on the `FileStore` port only.
 */
import type { Completion } from '../core/config';
import type { DownloadedFile, DownloadsRepo } from '../core/downloads-repo';
import { DownloadError, type FileStore } from '../core/ports';
import { DOWNLOAD_TIMEOUT_MS, withTimeout } from '../core/timeouts';

/** Message of a download the helper gave up waiting for (no HTTP status: the job stays resumable). */
export const DOWNLOAD_TIMEOUT_REASON = 'Download timed out';

export const DownloadOutcome = {
  /** Every file of the completion is stored. */
  saved: 'saved',
  /** Some files failed (network); the stored ones are kept and the next call only fetches the rest. */
  partial: 'partial',
  /** A link expired (403 / 410): the job must be reopened for fresh links; resume was requested. */
  expired: 'expired',
} as const;
export type DownloadOutcome = (typeof DownloadOutcome)[keyof typeof DownloadOutcome];

export interface DownloadResult {
  outcome: DownloadOutcome;
  /** Every file of the completion stored so far (earlier calls included). */
  files: DownloadedFile[];
  /** Last failure, `<filename>: <message>`, when not `saved`. */
  error?: string;
}

export interface DownloadDeps {
  files: FileStore;
  downloads: DownloadsRepo;
  /** Upper bound for one file; default DOWNLOAD_TIMEOUT_MS. */
  timeoutMs?: number;
  /** Called once when a link expired: reopen the job (resume URL) so the page sends fresh links. */
  requestResume?(jobId: string): void;
}

/** Thrown by `Snap4IdClient.downloadArtifacts` so an `onCompleted` built on it rejects until every file is stored. */
export class DownloadIncompleteError extends Error {
  constructor(readonly result: DownloadResult & { outcome: Exclude<DownloadOutcome, 'saved'> }) {
    super(`download ${result.outcome}${result.error ? `: ${result.error}` : ''}`);
    this.name = 'DownloadIncompleteError';
  }
}

/**
 * Copies every artifact of a completion into the job's folder and records it in `downloads`. Files already stored
 * (and still on disk) are kept, so a repeated call resumes a partial copy. A 403 / 410 marks the link expired and asks
 * for the job to be resumed. Never throws for a failed file: the outcome says what happened.
 */
export async function downloadArtifacts(completion: Completion, deps: DownloadDeps): Promise<DownloadResult> {
  const { jobId, artifacts } = completion;
  const { files, downloads } = deps;
  const timeoutMs = deps.timeoutMs ?? DOWNLOAD_TIMEOUT_MS;

  const stored: DownloadedFile[] = [];
  for (const file of await downloads.forJob(jobId)) {
    if (artifacts.some((a) => a.code === file.code) && (await files.exists(file.localUri))) stored.push(file);
  }
  let expired = false;
  let error: string | undefined;
  for (const artifact of artifacts) {
    if (stored.some((file) => file.code === artifact.code)) continue;
    try {
      const { localUri, bytes } = await withTimeout(
        files.download(artifact.url, jobId, artifact.filename),
        timeoutMs,
        () => new DownloadError(DOWNLOAD_TIMEOUT_REASON),
      );
      const { code, title, mimeType, filename } = artifact;
      const file: DownloadedFile = { jobId, code, title, mimeType, filename, localUri, bytes };
      await downloads.put(file);
      stored.push(file);
    } catch (failure) {
      if (failure instanceof DownloadError && failure.expired) expired = true;
      error = `${artifact.filename}: ${failure instanceof Error ? failure.message : String(failure)}`;
    }
  }

  if (stored.length === artifacts.length) return { outcome: DownloadOutcome.saved, files: stored };
  if (expired) {
    deps.requestResume?.(jobId);
    return { outcome: DownloadOutcome.expired, files: stored, ...(error ? { error } : {}) };
  }
  return { outcome: DownloadOutcome.partial, files: stored, ...(error ? { error } : {}) };
}
