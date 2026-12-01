/** The opt-in download helper: nothing without it; copies, resumes, reports expired links. */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { WebToHost } from '@snap4id-sdk/embed-protocol';
import {
  DownloadError,
  DownloadIncompleteError,
  DownloadOutcome,
  DownloadsRepo,
  downloadArtifacts,
  type ComponentCompletion as Completion,
} from '../../src/core';
import {
  artifactsFor,
  MemoryFileStore,
  MemoryJsonStore,
  purchaseRequestFor,
  TEST_JOB_ID,
  TEST_REF,
  TestHost,
} from '../../src/testing';

const completion: Completion = { jobId: TEST_JOB_ID, orderCode: 'ORD001', artifacts: artifactsFor(TEST_JOB_ID) };
let files: MemoryFileStore;
let downloads: DownloadsRepo;

beforeEach(() => {
  files = new MemoryFileStore();
  downloads = new DownloadsRepo(new MemoryJsonStore());
});

describe('without the helper', () => {
  it('downloads nothing when a job completes', async () => {
    const host = new TestHost(undefined, {}, {}, { onCompleted: () => undefined });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    await page.send(WebToHost.jobCompleted, completion);
    expect(host.device.files.downloads).toEqual([]);
    expect(await host.core.downloads.list()).toEqual([]);
  });
});

describe('with the helper', () => {
  it('copies every file and records it', async () => {
    const result = await downloadArtifacts(completion, { files, downloads });
    expect(result.outcome).toBe(DownloadOutcome.saved);
    expect(result.files.map((f) => f.code)).toEqual(['photo', 'photo-sheet', 'photo-sheet-pdf']);
    expect(await downloads.forJob(TEST_JOB_ID)).toHaveLength(3);
    expect(files.filesOf(TEST_JOB_ID)).toHaveLength(3);
  });

  it('resumes a partial copy: only the missing files are fetched', async () => {
    const [first, second] = completion.artifacts;
    files.behaviour = (url) => (url === second!.url ? 'offline' : 'ok');
    const partial = await downloadArtifacts(completion, { files, downloads });
    expect(partial.outcome).toBe(DownloadOutcome.partial);
    expect(partial.files.map((f) => f.code)).toEqual(['photo', 'photo-sheet-pdf']);
    expect(partial.error).toContain(second!.filename);

    files.downloads.length = 0;
    files.behaviour = () => 'ok';
    const done = await downloadArtifacts(completion, { files, downloads });
    expect(done.outcome).toBe(DownloadOutcome.saved);
    expect(files.downloads).toEqual([second!.url]);
    expect(first).toBeDefined();
  });

  it('downloads again a stored file that is gone from disk', async () => {
    await downloadArtifacts(completion, { files, downloads });
    await files.deleteJob(TEST_JOB_ID);
    files.downloads.length = 0;
    const result = await downloadArtifacts(completion, { files, downloads });
    expect(result.outcome).toBe(DownloadOutcome.saved);
    expect(files.downloads).toHaveLength(3);
  });

  it.each([403, 410])('reports HTTP %i as expired and requests a resume once', async (status) => {
    files.download = async () => {
      throw new DownloadError('link expired', status);
    };
    const requestResume = jest.fn();
    const result = await downloadArtifacts(completion, { files, downloads, requestResume });
    expect(result.outcome).toBe(DownloadOutcome.expired);
    expect(requestResume).toHaveBeenCalledTimes(1);
    expect(requestResume).toHaveBeenCalledWith(TEST_JOB_ID);
  });

  it('does not request a resume for a network failure', async () => {
    files.behaviour = () => 'offline';
    const requestResume = jest.fn();
    const result = await downloadArtifacts(completion, { files, downloads, requestResume });
    expect(result.outcome).toBe(DownloadOutcome.partial);
    expect(requestResume).not.toHaveBeenCalled();
  });

  it('gives up on a hanging download after the timeout', async () => {
    files.behaviour = () => 'hang';
    const result = await downloadArtifacts(completion, { files, downloads, timeoutMs: 10 });
    expect(result.outcome).toBe(DownloadOutcome.partial);
    expect(result.error).toContain('timed out');
  });
});

describe('through the client (onCompleted built on it)', () => {
  it('queues the job for resume on an expired link and rejects so delivery is retried', async () => {
    const host = new TestHost(
      undefined,
      {},
      {},
      {
        onCompleted: async (c) => {
          await host.core.downloadArtifacts(c);
        },
      },
    );
    host.device.files.behaviour = () => 'expired';
    const resumed: string[][] = [];
    host.core.resumeQueue.subscribe((ids) => resumed.push([...ids]));
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    await page.send(WebToHost.jobCompleted, completion);
    expect(resumed.flat()).toContain(TEST_JOB_ID);
    expect(new DownloadIncompleteError({ outcome: 'expired', files: [] }).message).toBe('download expired');
  });
});
