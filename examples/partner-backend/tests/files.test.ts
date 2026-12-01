import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { copyJobFiles, isSafeFilename } from '../src/files';
import { JOB_ID, fakePartnerClient, fileServer, paidJob, startBackend, type Backend } from './helpers';

let backend: Backend | undefined;
let server: Awaited<ReturnType<typeof fileServer>> | undefined;
afterEach(async () => {
  await backend?.stop();
  await server?.close();
  backend = undefined;
  server = undefined;
});

async function setup(contents: Record<string, string>, fail: string[] = []) {
  server = await fileServer(contents, fail);
  const client = fakePartnerClient();
  client.jobAnswers = [paidJob(contents, server.url)];
  backend = await startBackend({ client });
  await backend.state.update((data) => {
    data.jobs[JOB_ID] = { jobId: JOB_ID, state: 'paid_pending_files', files: [], updatedAt: 'x' };
  });
  return backend;
}

describe('copyJobFiles', () => {
  it('writes files to {dataDir}/files/{jobId}/{filename}', async () => {
    const b = await setup({ 'a.jpg': 'AAA', 'b.png': 'BBB' });
    expect(await copyJobFiles(b.deps, JOB_ID)).toBe('copied');
    expect(readFileSync(join(b.dir, 'files', JOB_ID, 'a.jpg'), 'utf8')).toBe('AAA');
    expect(readFileSync(join(b.dir, 'files', JOB_ID, 'b.png'), 'utf8')).toBe('BBB');
  });

  it('skips files that are already present', async () => {
    const b = await setup({ 'a.jpg': 'AAA' });
    mkdirSync(join(b.dir, 'files', JOB_ID), { recursive: true });
    writeFileSync(join(b.dir, 'files', JOB_ID, 'a.jpg'), 'EXISTING');
    await copyJobFiles(b.deps, JOB_ID);
    expect(server!.requests).toEqual([]);
    expect(readFileSync(join(b.dir, 'files', JOB_ID, 'a.jpg'), 'utf8')).toBe('EXISTING');
  });

  it('refuses a filename with a slash or ..', () => {
    for (const name of ['../evil.jpg', 'a/b.jpg', '..', '.', '.hidden', 'a b.jpg', '']) {
      expect(isSafeFilename(name)).toBe(false);
    }
    expect(isSafeFilename('snap4id-ABC123-main.jpg')).toBe(true);
  });

  it('does not write outside the job folder for a hostile filename', async () => {
    server = await fileServer({ 'x.jpg': 'X' });
    const client = fakePartnerClient();
    const job = paidJob({ 'x.jpg': 'X' }, server.url);
    job.artifacts![0]!.filename = '../../escape.jpg';
    client.jobAnswers = [job];
    backend = await startBackend({ client });
    await backend.state.update((data) => {
      data.jobs[JOB_ID] = { jobId: JOB_ID, state: 'paid_pending_files', files: [], updatedAt: 'x' };
    });
    expect(await copyJobFiles(backend.deps, JOB_ID)).toBe('pending');
    expect(existsSync(join(backend.dir, 'escape.jpg'))).toBe(false);
    expect(server.requests).toEqual([]);
  });

  it('leaves no final file or temp file after a failed download', async () => {
    const b = await setup({ 'a.jpg': 'AAA', 'b.jpg': 'BBB' }, ['b.jpg']);
    expect(await copyJobFiles(b.deps, JOB_ID)).toBe('pending');
    expect(existsSync(join(b.dir, 'files', JOB_ID, 'a.jpg'))).toBe(true);
    expect(existsSync(join(b.dir, 'files', JOB_ID, 'b.jpg'))).toBe(false);
    expect(existsSync(join(b.dir, 'files', JOB_ID, 'b.jpg.part'))).toBe(false);
    expect(b.state.data.jobs[JOB_ID]).toMatchObject({ state: 'paid_pending_files', files: ['a.jpg'] });
  });
});
