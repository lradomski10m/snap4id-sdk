/**
 * Delivery (US1): job.completed → job `paid` + confirmation; `onCompleted({ jobId,
 * orderCode, artifacts })` until it resolves → `delivered`; never again afterwards; nothing downloaded by default.
 */
import { describe, expect, it } from '@jest/globals';
import { WebToHost } from '@snap4id-sdk/embed-protocol';
import { DeliveryResult, JobStatus, type ComponentCompletion as Completion } from '../../src/core';
import { artifactsFor, purchaseRequestFor, TEST_JOB_ID, TEST_REF, TestHost, TEST_PLACE } from '../../src/testing';

const completion: Completion = { jobId: TEST_JOB_ID, orderCode: 'ORD001', artifacts: artifactsFor(TEST_JOB_ID) };

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const status = async (host: TestHost) => (await host.core.jobs.get(TEST_JOB_ID))?.status;

describe('onCompleted', () => {
  it('is called with exactly { jobId, orderCode, artifacts }, and nothing is downloaded by default', async () => {
    const host = new TestHost(undefined, {}, {}, { onCompleted: () => undefined });
    await host.page().send(WebToHost.jobCompleted, completion);
    expect(host.completions).toEqual([completion]);
    expect(Object.keys(host.completions[0]!).sort()).toEqual(['artifacts', 'jobId', 'orderCode']);
    expect(host.device.files.downloads).toEqual([]);
    expect(await host.core.downloads.list()).toEqual([]);
    expect(await host.core.jobs.get(TEST_JOB_ID)).toMatchObject({ status: JobStatus.delivered, orderCode: 'ORD001' });
  });

  it('marks the job delivered only after the callback resolves; it is paid meanwhile', async () => {
    const gate = deferred();
    const host = new TestHost(undefined, {}, {}, { onCompleted: () => gate.promise });
    const page = host.page();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    const handled = page.send(WebToHost.jobCompleted, completion);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(host.completions).toHaveLength(1);
    expect(await status(host)).toBe(JobStatus.paid);
    gate.resolve();
    await handled;
    expect(await status(host)).toBe(JobStatus.delivered);
  });

  it('is not called again for a delivered job: same session, or the job reopened in another', async () => {
    const host = new TestHost(undefined, {}, {}, { onCompleted: () => undefined });
    const page = host.page();
    await page.send(WebToHost.jobCompleted, completion);
    await page.send(WebToHost.jobCompleted, completion);
    const reopened = host.page();
    await reopened.hello({ jobId: TEST_JOB_ID });
    await reopened.send(WebToHost.jobCompleted, completion);
    expect(host.completions).toHaveLength(1);
    await expect(host.core.delivery.deliver({ ...completion, place: TEST_PLACE })).resolves.toBe(
      DeliveryResult.duplicate,
    );
  });

  it('keeps the job paid when the callback rejects, and calls it again on the next completion', async () => {
    let fail = true;
    const host = new TestHost(
      undefined,
      {},
      {},
      {
        onCompleted: () => {
          if (fail) throw new Error('app storage full');
        },
      },
    );
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    await page.send(WebToHost.jobCompleted, completion);
    expect(await host.core.jobs.get(TEST_JOB_ID)).toMatchObject({
      status: JobStatus.paid,
      lastError: 'onCompleted: app storage full',
    });
    // The completion was unlock evidence all the same: the purchase is confirmed.
    expect(await host.fakeStore.unfinished()).toEqual([]);

    fail = false;
    await page.send(WebToHost.jobCompleted, completion);
    expect(host.completions).toHaveLength(2);
    expect(await host.core.jobs.get(TEST_JOB_ID)).toMatchObject({ status: JobStatus.delivered, lastError: undefined });
  });

  it('a job whose callback rejected is resumed on the next start and delivered then', async () => {
    let host = new TestHost(
      undefined,
      {},
      {},
      {
        onCompleted: () => Promise.reject(new Error('killed before acknowledging')),
      },
    );
    await host.page().send(WebToHost.jobCompleted, completion);
    host.core.stop();
    host = new TestHost(host.device, {}, {}, { onCompleted: () => undefined });
    expect((await host.core.start()).resume).toEqual([TEST_JOB_ID]);
    const resumed = host.page();
    await resumed.hello({ jobId: TEST_JOB_ID });
    await resumed.send(WebToHost.jobCompleted, completion);
    expect(host.completions).toEqual([completion]);
    expect(await status(host)).toBe(JobStatus.delivered);
  });

  it('treats a completion arriving while the first is being delivered as a duplicate', async () => {
    const gate = deferred();
    const host = new TestHost(undefined, {}, {}, { onCompleted: () => gate.promise });
    const first = host.core.delivery.deliver({ ...completion, place: TEST_PLACE });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await expect(host.core.delivery.deliver({ ...completion, place: TEST_PLACE })).resolves.toBe(
      DeliveryResult.duplicate,
    );
    gate.resolve();
    await expect(first).resolves.toBe(DeliveryResult.delivered);
    expect(host.completions).toHaveLength(1);
  });
});
