import { describe, expect, it } from '@jest/globals';
import { HostToWeb, PurchaseStatus, TrustMode, WebToHost } from '@snap4id-sdk/embed-protocol';
import {
  DeliveryResult,
  DOWNLOAD_TIMEOUT_REASON,
  JobStatus,
  PurchasePortKind,
  ResumeReason,
  TIMEOUT_MESSAGE,
  withTimeout,
  type HostEvents,
  type PurchaseProvider,
} from '../../src/core';
import {
  artifactsFor,
  MemoryFileStore,
  newDevice,
  purchaseRequestFor,
  TEST_JOB_ID,
  TEST_REF,
  TestHost,
  TEST_PLACE,
} from '../../src/testing';

const request = purchaseRequestFor(TEST_JOB_ID, TEST_REF);
/** Short bounds so the fakes' "never answers" ends quickly; production uses the named constants. */
const SHORT = { backendMs: 20, downloadMs: 20 };

describe('withTimeout', () => {
  it('passes a result through, and rejects with the given error once the bound passed', async () => {
    await expect(withTimeout(Promise.resolve(1), 20, () => new Error('late'))).resolves.toBe(1);
    await expect(withTimeout(new Promise(() => undefined), 5, () => new Error('late'))).rejects.toThrow('late');
  });
});

describe('a backend that never answers (constitution IV)', () => {
  it('fails the purchase with "backend: timeout", leaves the job unbusy, and a later request unlocks without a new charge', async () => {
    const host = new TestHost(newDevice(), {}, SHORT);
    host.configure({ trustMode: TrustMode.backend });
    host.device.backend.hang = true;
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    const [failed] = page.sender.ofType(HostToWeb.purchaseResult);
    expect(failed?.payload).toMatchObject({ status: PurchaseStatus.failed, reason: `backend: ${TIMEOUT_MESSAGE}` });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.lastError).toBe(`backend: ${TIMEOUT_MESSAGE}`);

    host.device.backend.hang = false;
    await page.send(WebToHost.purchaseRequest, request);
    expect(page.sender.ofType(HostToWeb.purchaseResult)[1]?.payload.status).toBe(PurchaseStatus.succeeded);
    expect(host.dialog.requests).toHaveLength(1);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.paid);
  });
});

describe('a download that never answers', () => {
  it('times out without an HTTP status: the job stays paid (resumable, not expired) and a retry delivers it', async () => {
    const host = new TestHost(newDevice(), {}, SHORT);
    host.device.files.behaviour = (url) => (url.includes('sheet.pdf') ? 'hang' : 'ok');
    const resumes: HostEvents['resumeRequested'][] = [];
    host.core.events.on('resumeRequested', (e) => resumes.push(e));
    const completion = { jobId: TEST_JOB_ID, orderCode: 'P', artifacts: artifactsFor(TEST_JOB_ID), place: TEST_PLACE };

    await expect(host.core.delivery.deliver(completion)).resolves.toBe(DeliveryResult.failed);
    const job = await host.core.jobs.get(TEST_JOB_ID);
    expect(job?.status).toBe(JobStatus.paid);
    expect(job?.lastError).toContain(`sheet.pdf: ${DOWNLOAD_TIMEOUT_REASON}`);
    expect(resumes).toEqual([]);

    host.device.files.behaviour = () => 'ok';
    await expect(host.core.delivery.deliver(completion)).resolves.toBe(DeliveryResult.delivered);
    expect(resumes.filter((r) => r.reason === ResumeReason.expired)).toEqual([]);
  });
});

describe('a port call that rejects never leaves the job busy or in flight', () => {
  it('purchase: a throwing store answers failed and the next request runs', async () => {
    let calls = 0;
    const store: PurchaseProvider = {
      kind: PurchasePortKind.builtIn,
      purchase: async () => {
        calls += 1;
        if (calls === 1) throw new Error('store crashed');
        return { outcome: 'cancelled' };
      },
      unfinished: async () => [],
      finish: async () => undefined,
      onPurchaseUpdated: () => () => undefined,
    };
    const host = new TestHost(newDevice(), { appStore: store });
    host.configure({ purchaseMode: 'app-store' });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, request);
    await page.send(WebToHost.purchaseRequest, request);
    expect(page.sender.ofType(HostToWeb.purchaseResult).map((m) => m.payload.status)).toEqual([
      PurchaseStatus.failed,
      PurchaseStatus.cancelled,
    ]);
  });

  it('delivery: an onCompleted that throws (file store failing outside a download) releases the job for the next completion', async () => {
    class BrokenOnce extends MemoryFileStore {
      broken = false;
      override async exists(localUri: string): Promise<boolean> {
        if (this.broken) {
          this.broken = false;
          throw new Error('io error');
        }
        return super.exists(localUri);
      }
    }
    const device = { ...newDevice(), files: new BrokenOnce() };
    const host = new TestHost(device);
    const completion = { jobId: TEST_JOB_ID, orderCode: 'P', artifacts: artifactsFor(TEST_JOB_ID), place: TEST_PLACE };
    device.files.behaviour = (url) => (url.includes('sheet.pdf') ? 'offline' : 'ok');
    await expect(host.core.delivery.deliver(completion)).resolves.toBe(DeliveryResult.failed);
    device.files.behaviour = () => 'ok';
    device.files.broken = true;
    await expect(host.core.delivery.deliver(completion)).resolves.toBe(DeliveryResult.failed);
    expect((await host.core.jobs.get(TEST_JOB_ID))?.lastError).toBe('onCompleted: io error');
    await expect(host.core.delivery.deliver(completion)).resolves.toBe(DeliveryResult.delivered);
  });
});
