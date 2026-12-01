import { describe, expect, it } from '@jest/globals';
import { WebToHost } from '@snap4id-sdk/embed-protocol';
import { ResumeQueue } from '../../src/core';
import { artifactsFor, purchaseRequestFor, TEST_JOB_ID, TEST_JOB_ID_2, TEST_REF, TestHost } from '../../src/testing';

describe('ResumeQueue', () => {
  it('keeps jobs in order without duplicates and tells subscribers (now and on change)', () => {
    const queue = new ResumeQueue();
    const seen: string[][] = [];
    const stop = queue.subscribe((jobIds) => seen.push(jobIds));
    queue.add(TEST_JOB_ID, TEST_JOB_ID_2, TEST_JOB_ID);
    queue.add(TEST_JOB_ID);
    queue.settle('unknown');
    queue.settle(TEST_JOB_ID);
    stop();
    queue.settle(TEST_JOB_ID_2);
    expect(seen).toEqual([[], [TEST_JOB_ID, TEST_JOB_ID_2], [TEST_JOB_ID_2]]);
    expect(queue.current).toEqual([]);
  });
});

describe('client.resumeQueue', () => {
  it('is fed by recovery and settled by a delivered completion', async () => {
    let host = new TestHost();
    host.configure({ debug: { killAfterPayment: true } });
    await host.page().send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    host = host.restart();
    const report = await host.core.start();
    expect(host.core.resumeQueue.current).toEqual(report.resume);
    expect(report.resume).toEqual([TEST_JOB_ID]);
    const page = host.page();
    await page.hello({ jobId: TEST_JOB_ID });
    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'O',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect(host.core.resumeQueue.current).toEqual([]);
  });
});
