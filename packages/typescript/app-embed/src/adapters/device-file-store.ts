import { Directory, File } from 'expo-file-system';
import { DOWNLOAD_TIMEOUT_MS, DOWNLOAD_TIMEOUT_REASON, DownloadError, withTimeout, type FileStore } from '../core';
import { namespaceDirectory } from './namespace';

const JOBS_DIRECTORY = 'jobs';
const PARTIAL_SUFFIX = '.part';
// expo-file-system rejects a non-2xx answer with a message such as "response has status 403".
const STATUS_IN_MESSAGE = /status(?: code)?\D{0,3}(\d{3})/i;

function statusOf(error: unknown): number | undefined {
  const message = error instanceof Error ? error.message : String(error);
  const match = STATUS_IN_MESSAGE.exec(message);
  return match?.[1] ? Number(match[1]) : undefined;
}

/** Thrown for a job id or file name that would not name exactly one entry inside the job's folder. */
export class UnsafePathError extends Error {
  constructor(what: string, value: string) {
    super(`Refusing unsafe ${what}: ${JSON.stringify(value)}`);
    this.name = 'UnsafePathError';
  }
}

const RELATIVE_SEGMENTS: readonly string[] = ['', '.', '..'];

/** One path segment: percent-encoded (no separators survive), never empty, "." or "..". */
function segment(what: string, value: string): string {
  const encoded = encodeURIComponent(value);
  if (RELATIVE_SEGMENTS.includes(encoded)) throw new UnsafePathError(what, value);
  return encoded;
}

function withoutTrailingSlash(uri: string): string {
  return uri.replace(/\/+$/, '');
}

/** Defence in depth (the contract already restricts file names): `file` must sit directly in `directory`. */
function assertDirectChild(directory: Directory, file: File, filename: string): void {
  const parent = withoutTrailingSlash(directory.uri);
  const name = file.uri.startsWith(`${parent}/`) ? file.uri.slice(parent.length + 1) : '';
  if (name === '' || name.includes('/')) throw new UnsafePathError('file name', filename);
}

/** Finished files live in `snap4id/<namespace>/jobs/{jobId}/` of the documents directory. */
export class DeviceFileStore implements FileStore {
  private readonly root: Directory;

  constructor(
    namespace?: string,
    private readonly timeoutMs: number = DOWNLOAD_TIMEOUT_MS,
    root?: Directory,
  ) {
    this.root = root ?? new Directory(namespaceDirectory(namespace), JOBS_DIRECTORY);
  }

  async download(url: string, jobId: string, filename: string): Promise<{ localUri: string; bytes: number }> {
    const jobDirectory = new Directory(this.root, segment('job id', jobId));
    const name = segment('file name', filename);
    const partial = new File(jobDirectory, `${name}${PARTIAL_SUFFIX}`);
    const target = new File(jobDirectory, name);
    assertDirectChild(jobDirectory, partial, filename);
    assertDirectChild(jobDirectory, target, filename);
    jobDirectory.create({ intermediates: true, idempotent: true });
    if (partial.exists) partial.delete();
    try {
      // A timed-out download may still finish in the background; its .part file is deleted by the next attempt.
      await withTimeout(
        File.downloadFileAsync(url, partial),
        this.timeoutMs,
        () => new DownloadError(DOWNLOAD_TIMEOUT_REASON),
      );
    } catch (error) {
      if (partial.exists) partial.delete();
      if (error instanceof DownloadError) throw error;
      const status = statusOf(error);
      const detail = error instanceof Error ? error.message : String(error);
      throw new DownloadError(
        status === undefined ? `Download failed: ${detail}` : `Download failed with HTTP ${status}`,
        status,
      );
    }
    await partial.move(target, { overwrite: true });
    return { localUri: target.uri, bytes: target.size };
  }

  async exists(localUri: string): Promise<boolean> {
    return new File(localUri).exists;
  }

  async deleteJob(jobId: string): Promise<void> {
    const jobDirectory = new Directory(this.root, segment('job id', jobId));
    if (jobDirectory.exists) jobDirectory.delete();
  }

  async deleteAll(): Promise<void> {
    if (this.root.exists) this.root.delete();
  }
}
