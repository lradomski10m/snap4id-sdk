import type { ComponentCompletion, DownloadedFile, Snap4IdClient } from '@snap4id-sdk/app-embed';
import { listPhotos, savePhotos, subscribePhotos } from '../src/photos';

const file = (jobId: string, code: string): DownloadedFile => ({
  jobId,
  code,
  title: code,
  mimeType: 'image/jpeg',
  filename: `${code}.jpg`,
  localUri: `file:///photos/${jobId}/${code}.jpg`,
  bytes: 10,
});

function fakeClient(options: { jobs: object[]; files: DownloadedFile[] }) {
  const listeners: (() => void)[] = [];
  const subscribe = jest.fn((listener: () => void) => {
    listeners.push(listener);
    return () => undefined;
  });
  const client = {
    jobs: { list: async () => options.jobs, subscribe },
    downloads: { list: async () => options.files, subscribe },
    downloadArtifacts: jest.fn(async () => undefined),
  };
  return { client: client as unknown as Snap4IdClient, raw: client, listeners };
}

const completion: ComponentCompletion = { jobId: 'job-1', orderCode: 'ABC123', artifacts: [] };

describe('photos', () => {
  it('saves a completion through the component helper (which skips what is stored)', async () => {
    const { client, raw } = fakeClient({ jobs: [], files: [] });
    await savePhotos(client, completion);
    await savePhotos(client, completion);
    expect(raw.downloadArtifacts).toHaveBeenCalledTimes(2);
    expect(raw.downloadArtifacts).toHaveBeenCalledWith(completion);
  });

  it('passes a failed download on, so onCompleted is called again', async () => {
    const { client, raw } = fakeClient({ jobs: [], files: [] });
    raw.downloadArtifacts.mockRejectedValueOnce(new Error('expired'));
    await expect(savePhotos(client, completion)).rejects.toThrow('expired');
  });

  it('lists stored jobs newest first, and skips jobs with no stored file or order code', async () => {
    const { client } = fakeClient({
      jobs: [
        { jobId: 'old', orderCode: 'AAA111', updatedAt: '2026-01-01T00:00:00Z' },
        { jobId: 'new', orderCode: 'BBB222', updatedAt: '2026-02-01T00:00:00Z' },
        { jobId: 'empty', orderCode: 'CCC333', updatedAt: '2026-03-01T00:00:00Z' },
        { jobId: 'unpaid', updatedAt: '2026-04-01T00:00:00Z' },
      ],
      files: [file('old', 'a'), file('new', 'b'), file('new', 'c'), file('unpaid', 'd')],
    });
    const photos = await listPhotos(client);
    expect(photos.map((photo) => photo.jobId)).toEqual(['new', 'old']);
    expect(photos[0]?.files).toHaveLength(2);
  });

  it("shows a completion's link while its file is not stored yet, and the stored copy once it is", async () => {
    const artifact = {
      code: 'b',
      title: 'b',
      mimeType: 'image/jpeg',
      filename: 'b.jpg',
      url: 'https://x/b.jpg',
      expiresAt: '',
    };
    const { client, raw } = fakeClient({
      jobs: [{ jobId: 'job-1', orderCode: 'ABC123', updatedAt: '2026-01-01T00:00:00Z' }],
      files: [],
    });
    await savePhotos(client, { ...completion, artifacts: [artifact] });
    expect((await listPhotos(client))[0]?.files.map((f) => f.uri)).toEqual(['https://x/b.jpg']);
    raw.downloads.list = async () => [file('job-1', 'b')];
    expect((await listPhotos(client))[0]?.files.map((f) => f.uri)).toEqual(['file:///photos/job-1/b.jpg']);
  });

  it('notifies subscribers now and on changes, and stops after unsubscribe', async () => {
    const { client, listeners } = fakeClient({ jobs: [], files: [] });
    const seen: number[] = [];
    const stop = subscribePhotos(client, (photos) => seen.push(photos.length));
    await new Promise((resolve) => setTimeout(resolve, 0));
    listeners[0]?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual([0, 0]);
    stop();
    listeners[0]?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toHaveLength(2);
  });
});
