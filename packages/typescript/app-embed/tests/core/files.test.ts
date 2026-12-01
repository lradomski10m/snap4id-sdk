import { describe, expect, it } from '@jest/globals';
import { HostToWeb, WebToHost } from '@snap4id-sdk/embed-protocol';
import { ArtifactUnavailable, HostIssueCode, StoredFileMissing, type SessionError } from '../../src/core';
import { artifactsFor, purchaseRequestFor, TEST_JOB_ID, TEST_REF, TestHost } from '../../src/testing';

async function savedJob() {
  const host = new TestHost();
  const page = host.page();
  await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
  await page.send(WebToHost.jobCompleted, { jobId: TEST_JOB_ID, orderCode: 'O', artifacts: artifactsFor(TEST_JOB_ID) });
  return { host, page };
}

describe('save and share use the stored files', () => {
  it('routes the page’s artifact.save / artifact.share to the stored copy, never the download link', async () => {
    const { host, page } = await savedJob();
    host.device.files.behaviour = () => 'offline';
    await page.send(WebToHost.artifactSave, { jobId: TEST_JOB_ID, code: 'photo' });
    await page.send(WebToHost.artifactShare, { jobId: TEST_JOB_ID, code: 'photo-sheet-pdf' });
    expect(host.device.media.saved).toEqual([`memory://jobs/${TEST_JOB_ID}/photo.jpg`]);
    expect(host.device.media.shared).toEqual([`memory://jobs/${TEST_JOB_ID}/sheet.pdf`]);
    expect(host.device.files.downloads).toHaveLength(3);
  });

  it('serves "My photo" actions from the stored files', async () => {
    const { host } = await savedJob();
    await host.core.files.save(TEST_JOB_ID, 'photo-sheet');
    await host.core.files.share(TEST_JOB_ID, 'photo');
    expect(host.device.media.saved).toEqual([`memory://jobs/${TEST_JOB_ID}/sheet.jpg`]);
    expect(host.device.media.shared).toEqual([`memory://jobs/${TEST_JOB_ID}/photo.jpg`]);
  });

  it('reports a file with no stored copy and no known link, fetching nothing', async () => {
    const host = new TestHost();
    const page = host.page();
    const errors: SessionError[] = [];
    page.session.events.on('error', (e) => errors.push(e));
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.artifactSave, { jobId: TEST_JOB_ID, code: 'photo' });
    expect(errors).toMatchObject([{ code: HostIssueCode.saveFailed, fatal: false }]);
    // Shown in the host's own UI only: 1.0 has no host save / share error on the bridge.
    expect(page.sender.ofType(HostToWeb.error)).toEqual([]);
    expect(host.device.media.saved).toEqual([]);
    expect(host.device.files.downloads).toEqual([]);
    const log = await host.core.bridgeLog.entries();
    expect(log[log.length - 1]?.note).toMatch(/^failed: /);
    await expect(host.core.files.share(TEST_JOB_ID, 'photo')).rejects.toBeInstanceOf(ArtifactUnavailable);
  });

  it('without the helper, saves from a temporary copy of the job’s link (deleted after); share failures are share_failed', async () => {
    const host = new TestHost(undefined, {}, {}, { onCompleted: () => undefined });
    const page = host.page();
    const errors: SessionError[] = [];
    page.session.events.on('error', (e) => errors.push(e));
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'O',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect(host.device.files.downloads).toEqual([]);
    await page.send(WebToHost.artifactSave, { jobId: TEST_JOB_ID, code: 'photo' });
    expect(host.device.files.downloads).toEqual([artifactsFor(TEST_JOB_ID)[0]?.url]);
    expect(host.device.media.saved).toHaveLength(1);
    expect([...host.device.files.stored.keys()]).toEqual([]);
    host.device.files.behaviour = () => 'offline';
    await page.send(WebToHost.artifactShare, { jobId: TEST_JOB_ID, code: 'photo' });
    expect(errors).toMatchObject([{ code: HostIssueCode.shareFailed, fatal: false }]);
    expect(host.errors).toMatchObject([{ code: HostIssueCode.shareFailed, fatal: false, jobId: TEST_JOB_ID }]);
  });

  it('falls back to the link when a stored copy disappeared; after a restart (no link known) reports it missing', async () => {
    const { host } = await savedJob();
    await host.device.files.deleteJob(TEST_JOB_ID);
    await host.core.files.save(TEST_JOB_ID, 'photo');
    expect(host.device.media.saved).toHaveLength(1);
    const restarted = host.restart();
    await expect(restarted.core.files.save(TEST_JOB_ID, 'photo')).rejects.toBeInstanceOf(StoredFileMissing);
  });
});

describe('delete and clear', () => {
  it('deletes a job, its purchases and its files', async () => {
    const { host } = await savedJob();
    await host.core.deleteJob(TEST_JOB_ID);
    expect(await host.core.jobs.list()).toEqual([]);
    expect(await host.core.purchases.list()).toEqual([]);
    expect(await host.core.downloads.list()).toEqual([]);
    expect(host.device.files.filesOf(TEST_JOB_ID)).toEqual([]);
  });

  it('clears jobs, purchases, log and files, keeps the setup, and reports open purchases first', async () => {
    const host = new TestHost();
    host.configure({ origin: 'https://staging.example' });
    await host.page().send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    expect(await host.core.openPurchaseCount()).toBe(1);
    await host.core.clearAllData();
    expect(await host.core.jobs.list()).toEqual([]);
    expect(await host.core.purchases.list()).toEqual([]);
    expect(await host.core.bridgeLog.entries()).toEqual([]);
    expect(await host.core.downloads.list()).toEqual([]);
    expect(host.core.place.origin).toBe('https://staging.example');
    // The store still holds the unfinished purchase; it is recovered on the next start.
    expect(await host.fakeStore.unfinished()).toHaveLength(1);
  });
});
