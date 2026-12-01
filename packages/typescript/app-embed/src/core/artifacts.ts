import type { Artifact } from '@snap4id-sdk/embed-protocol';
import type { Completion } from './config';
import type { DownloadsRepo } from './downloads-repo';
import { StoredFileMissing } from './files-service';
import type { FileStore, MediaPort } from './ports';

export const ArtifactAction = { save: 'save', share: 'share' } as const;
export type ArtifactAction = (typeof ArtifactAction)[keyof typeof ArtifactAction];

/** What `ArtifactService.perform` did with a page request. */
export const ArtifactRequestOutcome = { done: 'done', ignored: 'ignored' } as const;
export type ArtifactRequestOutcome = (typeof ArtifactRequestOutcome)[keyof typeof ArtifactRequestOutcome];

/** No local copy and no link known for the artifact (e.g. the process restarted since the completion). */
export class ArtifactUnavailable extends Error {
  constructor(jobId: string, code: string) {
    super(`no stored copy and no download link for ${code} of job ${jobId}`);
    this.name = 'ArtifactUnavailable';
  }
}

/** The links of each job's last completion, in memory only (links expire; they are never persisted here). */
export class CompletionLinks {
  private readonly byJob = new Map<string, Artifact[]>();

  /** Remembers the completion's artifacts, replacing the job's earlier ones. */
  record(completion: Pick<Completion, 'jobId' | 'artifacts'>): void {
    this.byJob.set(completion.jobId, completion.artifacts);
  }

  artifact(jobId: string, code: string): Artifact | undefined {
    return this.byJob.get(jobId)?.find((artifact) => artifact.code === code);
  }

  forget(jobId: string): void {
    this.byJob.delete(jobId);
  }
}

/**
 * Save / share: the download helper's local copy when there is one, else a temporary copy
 * of the job's link from its last completion, deleted after use. Failures throw (the session reports `save_failed`);
 * nothing goes over the bridge.
 */
export class ArtifactService {
  private tempCounter = 0;

  constructor(
    private readonly downloads: DownloadsRepo,
    private readonly files: FileStore,
    private readonly media: MediaPort,
    private readonly links: CompletionLinks = new CompletionLinks(),
  ) {}

  /** The helper's stored copy; throws StoredFileMissing when it was never stored or is gone from disk. */
  async storedFile(jobId: string, code: string) {
    const file = await this.downloads.get(jobId, code);
    if (!file || !(await this.files.exists(file.localUri))) throw new StoredFileMissing(jobId, code);
    return file;
  }

  save(jobId: string, code: string): Promise<void> {
    return this.use(jobId, code, (uri, mimeType) => this.media.saveToLibrary(uri, mimeType));
  }

  share(jobId: string, code: string): Promise<void> {
    return this.use(jobId, code, (uri, mimeType) => this.media.share(uri, mimeType));
  }

  /** A page request: ignored (not an error) when the app disabled the capability. */
  async perform(
    action: ArtifactAction,
    jobId: string,
    code: string,
    capabilities: { save?: boolean; share?: boolean } = { save: true, share: true },
  ): Promise<ArtifactRequestOutcome> {
    if (capabilities[action] === false) return ArtifactRequestOutcome.ignored;
    await (action === ArtifactAction.save ? this.save(jobId, code) : this.share(jobId, code));
    return ArtifactRequestOutcome.done;
  }

  private async use(jobId: string, code: string, act: (uri: string, mimeType: string) => Promise<void>): Promise<void> {
    const stored = await this.downloads.get(jobId, code);
    if (stored && (await this.files.exists(stored.localUri))) return act(stored.localUri, stored.mimeType);

    const artifact = this.links.artifact(jobId, code);
    if (!artifact) {
      if (stored) throw new StoredFileMissing(jobId, code);
      throw new ArtifactUnavailable(jobId, code);
    }
    // A private folder per operation: deleting it never touches the helper's copies or a concurrent operation.
    const folder = `tmp-${jobId}-${(this.tempCounter += 1)}`;
    try {
      const { localUri } = await this.files.download(artifact.url, folder, artifact.filename);
      await act(localUri, artifact.mimeType);
    } finally {
      await this.files.deleteJob(folder).catch(() => undefined);
    }
  }
}
