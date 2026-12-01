import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { DeviceFileStore, UnsafePathError } from '../../src/adapters/device-file-store';
import { DownloadError } from '../../src/core';
type AnyFn = (...args: any[]) => any;
const mockDownload = jest.fn<AnyFn>();
const mockFiles = new Set<string>();

jest.mock('expo-file-system', () => {
  const join = (parts: (string | { uri: string })[]) => parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return true;
    }
    create() {}
    delete = jest.fn<AnyFn>();
  }
  class File {
    static downloadFileAsync = (...args: unknown[]) => mockDownload(...args);
    uri: string;
    size = 42;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    async move(target: { uri: string }) {
      mockFiles.delete(this.uri);
      mockFiles.add(target.uri);
    }
  }
  return { Directory, File, Paths: { document: { uri: 'doc' } } };
});

beforeEach(() => {
  mockDownload.mockReset();
  mockFiles.clear();
});

describe('DeviceFileStore', () => {
  it('downloads into snap4id/default/jobs/{jobId}/{filename} via a partial file', async () => {
    mockDownload.mockImplementation(async (_url: string, dest: { uri: string }) => {
      mockFiles.add(dest.uri);
    });
    const result = await new DeviceFileStore().download('https://x/y.jpg', 'eu-1', 'photo.jpg');
    expect(result).toEqual({ localUri: 'doc/snap4id/default/jobs/eu-1/photo.jpg', bytes: 42 });
    expect(mockFiles.has('doc/snap4id/default/jobs/eu-1/photo.jpg.part')).toBe(false);
    await expect(new DeviceFileStore().exists(result.localUri)).resolves.toBe(true);
  });

  it.each([
    [403, true],
    [410, true],
    [500, false],
  ])('maps HTTP %i to a DownloadError with status', async (status, expired) => {
    mockDownload.mockRejectedValue(new Error(`response has status ${status}`));
    const error = await new DeviceFileStore().download('u', 'j', 'f').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DownloadError);
    expect((error as DownloadError).status).toBe(status);
    expect((error as DownloadError).expired).toBe(expired);
  });

  it('has no status on a network failure', async () => {
    mockDownload.mockRejectedValue(new Error('The Internet connection appears to be offline.'));
    const error = (await new DeviceFileStore().download('u', 'j', 'f').catch((e: unknown) => e)) as DownloadError;
    expect(error).toBeInstanceOf(DownloadError);
    expect(error.status).toBeUndefined();
  });

  it('ends a download that never answers with a status-less DownloadError and removes the partial file', async () => {
    mockDownload.mockImplementation(async (_url: string, dest: { uri: string }) => {
      mockFiles.add(dest.uri);
      return new Promise(() => undefined);
    });
    const error = (await new DeviceFileStore(undefined, 10)
      .download('u', 'eu-1', 'photo.jpg')
      .catch((e: unknown) => e)) as DownloadError;
    expect(error).toBeInstanceOf(DownloadError);
    expect(error.status).toBeUndefined();
    expect(error.expired).toBe(false);
    expect(mockFiles.has('doc/snap4id/default/jobs/eu-1/photo.jpg.part')).toBe(false);
  });

  it.each([['..'], ['.'], ['']])('refuses the file name %j: nothing outside the job folder', async (filename) => {
    await expect(new DeviceFileStore().download('u', 'eu-1', filename)).rejects.toBeInstanceOf(UnsafePathError);
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it('encodes separators so a file name cannot leave the job folder', async () => {
    mockDownload.mockImplementation(async (_url: string, dest: { uri: string }) => {
      mockFiles.add(dest.uri);
    });
    const { localUri } = await new DeviceFileStore().download('u', 'eu-1', '../../escape.jpg');
    expect(localUri).toBe('doc/snap4id/default/jobs/eu-1/..%2F..%2Fescape.jpg');
  });

  it.each([['..'], ['.']])('refuses the job id %j for downloads and deletes', async (jobId) => {
    await expect(new DeviceFileStore().download('u', jobId, 'photo.jpg')).rejects.toBeInstanceOf(UnsafePathError);
    await expect(new DeviceFileStore().deleteJob(jobId)).rejects.toBeInstanceOf(UnsafePathError);
  });
});
