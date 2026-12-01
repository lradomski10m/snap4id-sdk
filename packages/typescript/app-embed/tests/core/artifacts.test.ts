/** Save / share: the helper's copy, else a temporary copy of the link, deleted after. */
import { beforeEach, describe, expect, it } from '@jest/globals';
import {
  ArtifactService,
  ArtifactUnavailable,
  CompletionLinks,
  DownloadsRepo,
  StoredFileMissing,
} from '../../src/core';
import { artifactsFor, MemoryFileStore, MemoryJsonStore, RecordingMedia, TEST_JOB_ID } from '../../src/testing';

let files: MemoryFileStore;
let media: RecordingMedia;
let downloads: DownloadsRepo;
let links: CompletionLinks;
let service: ArtifactService;
const artifacts = artifactsFor(TEST_JOB_ID);

beforeEach(() => {
  files = new MemoryFileStore();
  media = new RecordingMedia();
  downloads = new DownloadsRepo(new MemoryJsonStore());
  links = new CompletionLinks();
  links.record({ jobId: TEST_JOB_ID, artifacts });
  service = new ArtifactService(downloads, files, media, links);
});

async function helperCopy() {
  const a = artifacts[0]!;
  const { localUri, bytes } = await files.download(a.url, TEST_JOB_ID, a.filename);
  await downloads.put({
    jobId: TEST_JOB_ID,
    code: a.code,
    title: a.title,
    mimeType: a.mimeType,
    filename: a.filename,
    localUri,
    bytes,
  });
  files.downloads.length = 0;
  return localUri;
}

describe('from the helper’s local copy', () => {
  it('saves and shares it without downloading', async () => {
    const uri = await helperCopy();
    await service.save(TEST_JOB_ID, 'photo');
    await service.share(TEST_JOB_ID, 'photo');
    expect(media.saved).toEqual([uri]);
    expect(media.shared).toEqual([uri]);
    expect(files.downloads).toEqual([]);
    expect(files.filesOf(TEST_JOB_ID)).toEqual([uri]);
  });
});

describe('from a temporary copy of the link', () => {
  it('downloads, saves and deletes the copy', async () => {
    await service.save(TEST_JOB_ID, 'photo');
    expect(files.downloads).toEqual([artifacts[0]!.url]);
    expect(media.saved).toHaveLength(1);
    expect(files.stored.size).toBe(0);
  });

  it('shares and deletes the copy; keeps the helper’s other files', async () => {
    const kept = await helperCopy();
    await service.share(TEST_JOB_ID, 'photo-sheet');
    expect(media.shared).toHaveLength(1);
    expect([...files.stored.keys()]).toEqual([kept]);
  });

  it('uses a copy when the stored one disappeared from disk', async () => {
    const uri = await helperCopy();
    await files.deleteJob(TEST_JOB_ID);
    await service.save(TEST_JOB_ID, 'photo');
    expect(media.saved).toHaveLength(1);
    expect(media.saved[0]).not.toBe(uri);
    expect(files.stored.size).toBe(0);
  });
});

describe('failures', () => {
  it('rejects and leaves nothing behind when the download fails', async () => {
    files.behaviour = () => 'offline';
    await expect(service.save(TEST_JOB_ID, 'photo')).rejects.toThrow('network request failed');
    expect(media.saved).toEqual([]);
    expect(files.stored.size).toBe(0);
  });

  it('rejects and deletes the copy when the media action fails', async () => {
    media.saveToLibrary = async () => {
      throw new Error('permission denied');
    };
    await expect(service.save(TEST_JOB_ID, 'photo')).rejects.toThrow('permission denied');
    expect(files.stored.size).toBe(0);
  });

  it('reports no link and no copy', async () => {
    await expect(service.share(TEST_JOB_ID, 'nope')).rejects.toBeInstanceOf(ArtifactUnavailable);
    const bare = new ArtifactService(downloads, files, media);
    await expect(bare.save(TEST_JOB_ID, 'photo')).rejects.toBeInstanceOf(ArtifactUnavailable);
  });

  it('reports a stored copy that is gone when no link is known', async () => {
    await helperCopy();
    await files.deleteJob(TEST_JOB_ID);
    const bare = new ArtifactService(downloads, files, media);
    await expect(bare.save(TEST_JOB_ID, 'photo')).rejects.toBeInstanceOf(StoredFileMissing);
  });
});

describe('perform', () => {
  it('ignores a request whose capability is disabled, without touching files or media', async () => {
    expect(await service.perform('save', TEST_JOB_ID, 'photo', { save: false })).toBe('ignored');
    expect(await service.perform('share', TEST_JOB_ID, 'photo', { share: false })).toBe('ignored');
    expect(files.downloads).toEqual([]);
    expect(media.saved).toEqual([]);
    expect(media.shared).toEqual([]);
  });

  it('performs an enabled request (default: both enabled)', async () => {
    expect(await service.perform('share', TEST_JOB_ID, 'photo', { save: false })).toBe('done');
    expect(await service.perform('save', TEST_JOB_ID, 'photo')).toBe('done');
    expect(media.shared).toHaveLength(1);
    expect(media.saved).toHaveLength(1);
  });
});
