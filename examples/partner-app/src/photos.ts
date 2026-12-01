import { useEffect, useState } from 'react';
import type { ComponentCompletion, Snap4IdClient } from '@snap4id-sdk/app-embed';

/**
 * "My photos". The component's opt-in helper (`client.downloadArtifacts`) copies each completed job's files into the
 * app's storage and remembers them (`client.downloads`); this module saves a completion through it and lists what was
 * saved. Links in a completion expire with the job, which is why the app copies the files rather than keeping links.
 */
export interface PhotoFile {
  code: string;
  title: string;
  mimeType: string;
  /** The stored copy (`file://`), or the completion's link while that copy is still being downloaded. */
  uri: string;
}

export interface StoredPhoto {
  jobId: string;
  orderCode: string;
  files: PhotoFile[];
  /** ISO time of the job's last change; newest first in the list. */
  savedAt: string;
}

/**
 * `onCompleted`: called at least once per completed job until it resolves, so it must be idempotent. The helper skips
 * files it already stored (a second call for a stored job downloads nothing) and rejects until every file is stored
 * (an expired link also asks the component to reopen the job for fresh ones), which makes the component call again.
 */
export const savePhotos = (client: Snap4IdClient, completion: ComponentCompletion): Promise<void> => {
  completions.set(completion.jobId, completion);
  return client.downloadArtifacts(completion);
};

/** Completions seen in this run: their links show a file whose download is still pending. */
const completions = new Map<string, ComponentCompletion>();

export async function listPhotos(client: Snap4IdClient): Promise<StoredPhoto[]> {
  const [jobs, stored] = await Promise.all([client.jobs.list(), client.downloads.list()]);
  const photos = jobs.flatMap((job) => {
    const pending = completions.get(job.jobId)?.artifacts ?? [];
    const own = new Map<string, PhotoFile>(pending.map((a) => [a.code, { ...a, uri: a.url }]));
    for (const file of stored.filter((f) => f.jobId === job.jobId)) own.set(file.code, { ...file, uri: file.localUri });
    return own.size > 0 && job.orderCode
      ? [{ jobId: job.jobId, orderCode: job.orderCode, files: [...own.values()], savedAt: job.updatedAt }]
      : [];
  });
  return photos.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export const findPhoto = async (client: Snap4IdClient, jobId: string): Promise<StoredPhoto | undefined> =>
  (await listPhotos(client)).find((photo) => photo.jobId === jobId);

/** Calls `listener` now and whenever a job or a stored file changes. Returns the unsubscribe function. */
export function subscribePhotos(client: Snap4IdClient, listener: (photos: StoredPhoto[]) => void): () => void {
  let active = true;
  const refresh = (): void => {
    listPhotos(client).then(
      (photos) => active && listener(photos),
      () => undefined,
    );
  };
  const stops = [client.downloads.subscribe(refresh), client.jobs.subscribe(refresh)];
  refresh();
  return () => {
    active = false;
    for (const stop of stops) stop();
  };
}

/** `undefined` until the first read. */
export function usePhotos(client: Snap4IdClient): StoredPhoto[] | undefined {
  const [photos, setPhotos] = useState<StoredPhoto[] | undefined>();
  useEffect(() => subscribePhotos(client, setPhotos), [client]);
  return photos;
}
