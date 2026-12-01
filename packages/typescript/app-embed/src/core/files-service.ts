/** No stored copy of an artifact (never downloaded by the helper, or gone from disk). */
export class StoredFileMissing extends Error {
  constructor(jobId: string, code: string) {
    super(`no stored file ${code} for job ${jobId}`);
    this.name = 'StoredFileMissing';
  }
}
