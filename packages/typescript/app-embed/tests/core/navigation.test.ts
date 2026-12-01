import { describe, expect, it } from '@jest/globals';
import { HostToWeb, WebToHost } from '@snap4id-sdk/embed-protocol';
import { BackAction, backAction, CloseReason, JobStatus, type SessionError, type SessionEvents } from '../../src/core';
import { purchaseRequestFor, TEST_JOB_ID, TEST_REF, TestHost } from '../../src/testing';

describe('back', () => {
  it('decides from whether the page can go back', () => {
    expect(backAction(true)).toBe(BackAction.forward);
    expect(backAction(false)).toBe(BackAction.close);
  });

  it('forwards back while the page can go back, then lets the screen close', async () => {
    const page = new TestHost().page();
    expect(await page.session.back()).toBe(BackAction.close);
    await page.send(WebToHost.canGoBack, { canGoBack: true });
    expect(await page.session.back()).toBe(BackAction.forward);
    expect(page.sender.ofType(HostToWeb.back)).toHaveLength(1);
    await page.send(WebToHost.canGoBack, { canGoBack: false });
    expect(await page.session.back()).toBe(BackAction.close);
    expect(page.sender.ofType(HostToWeb.back)).toHaveLength(1);
  });
});

describe('page requests', () => {
  it('follows stepChanged for the header title', async () => {
    const page = new TestHost().page();
    const states: SessionEvents['state'][] = [];
    page.session.events.on('state', (s) => states.push(s));
    await page.send(WebToHost.stepChanged, { step: 'payment', title: 'Pay' });
    expect(page.session.state).toMatchObject({ step: 'payment', title: 'Pay' });
    expect(states[states.length - 1]?.title).toBe('Pay');
  });

  it('closes on the page’s close', async () => {
    const page = new TestHost().page();
    const closes: SessionEvents['close'][] = [];
    page.session.events.on('close', (c) => closes.push(c));
    await page.send(WebToHost.close, {});
    expect(closes).toEqual([{ reason: CloseReason.page }]);
  });

  it('shows a fatal error and closes, keeping the recorded job (marked failed, resumable)', async () => {
    const host = new TestHost();
    const page = host.page();
    const errors: SessionError[] = [];
    const closes: SessionEvents['close'][] = [];
    page.session.events.on('error', (e) => errors.push(e));
    page.session.events.on('close', (c) => closes.push(c));
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.error, { code: 'job_not_found', message: 'Processing crashed', fatal: true });
    expect(errors).toEqual([{ code: 'job_not_found', message: 'Processing crashed', fatal: true }]);
    expect(closes).toEqual([{ reason: CloseReason.fatal }]);
    expect(await host.core.jobs.get(TEST_JOB_ID)).toMatchObject({
      status: JobStatus.failed,
      lastError: 'Processing crashed',
    });

    // Reopening the job brings it back.
    const again = host.page();
    await again.hello({ jobId: TEST_JOB_ID });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.inProgress);
  });

  it('shows a non-fatal error without closing', async () => {
    const page = new TestHost().page();
    const closes: unknown[] = [];
    page.session.events.on('close', (c) => closes.push(c));
    await page.send(WebToHost.error, { code: 'maintenance', message: 'Retry', fatal: false });
    expect(closes).toEqual([]);
  });

  it('a paid job that failed reopens as paid', async () => {
    const host = new TestHost();
    host.configure({ trustMode: 'backend' });
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    await page.send(WebToHost.error, { code: 'job_not_found', message: 'y', fatal: true });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.failed);
    await host.page().send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    expect((await host.core.jobs.get(TEST_JOB_ID))?.status).toBe(JobStatus.paid);
  });

  it('sends nothing after the session is disposed', async () => {
    const page = new TestHost().page();
    page.session.dispose();
    await page.hello();
    expect(page.sender.sent).toEqual([]);
  });
});
