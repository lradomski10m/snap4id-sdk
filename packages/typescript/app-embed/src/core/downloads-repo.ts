import { JsonDoc } from './json-doc';
import type { JsonStore } from './ports';

export const DOWNLOADS_DOC = 'downloads';

/** A file the opt-in download helper copied into the app's storage. */
export interface DownloadedFile {
  jobId: string;
  code: string;
  title: string;
  mimeType: string;
  filename: string;
  localUri: string;
  bytes: number;
}

/**
 * Local copies of completed jobs' files (document `downloads`), written only by the opt-in helper
 * (`downloadArtifacts`); save / share prefer them. Keyed by job and artifact code.
 */
export class DownloadsRepo {
  private readonly doc: JsonDoc<DownloadedFile[]>;

  constructor(store: JsonStore) {
    this.doc = new JsonDoc<DownloadedFile[]>(store, DOWNLOADS_DOC, () => []);
  }

  list(): Promise<DownloadedFile[]> {
    return this.doc.get();
  }

  async forJob(jobId: string): Promise<DownloadedFile[]> {
    return (await this.doc.get()).filter((file) => file.jobId === jobId);
  }

  async get(jobId: string, code: string): Promise<DownloadedFile | undefined> {
    return (await this.doc.get()).find((file) => file.jobId === jobId && file.code === code);
  }

  /** Inserts or replaces by job and code. */
  async put(file: DownloadedFile): Promise<void> {
    await this.doc.update((files) => [...files.filter((f) => !(f.jobId === file.jobId && f.code === file.code)), file]);
  }

  async removeForJob(jobId: string): Promise<void> {
    await this.doc.update((files) => files.filter((file) => file.jobId !== jobId));
  }

  async clear(): Promise<void> {
    await this.doc.reset();
  }

  subscribe(listener: (files: DownloadedFile[]) => void): () => void {
    return this.doc.subscribe(listener);
  }
}
