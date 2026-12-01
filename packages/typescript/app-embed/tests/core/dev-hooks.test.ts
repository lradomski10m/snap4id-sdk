/** Development hooks: one-shot "kill after payment" and "drop next completion". */
import { describe, expect, it } from '@jest/globals';
import { HostToWeb, WebToHost } from '@snap4id-sdk/embed-protocol';
import { LogNote } from '../../src/core';
import { artifactsFor, OneShotDevHooks, purchaseRequestFor, TEST_JOB_ID, TEST_REF, TestHost } from '../../src/testing';

describe('development hooks', () => {
  it('afterPurchaseRecorded halt: the record is stored, nothing is sent; the switch is consumed', async () => {
    const host = new TestHost();
    host.debug.killAfterPayment = true;
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    expect(page.sender.ofType(HostToWeb.purchaseResult)).toEqual([]);
    expect(await host.core.purchases.byRef(TEST_REF)).toMatchObject({ state: 'succeeded', confirmed: false });
    expect(host.debug.killAfterPayment).toBe(false);
  });

  it('beforeCompletion drop: one completion is dropped, the next one delivers', async () => {
    const host = new TestHost(undefined, {}, {}, { onCompleted: () => undefined });
    host.debug.dropNextCompletion = true;
    const page = host.page();
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    const completion = { jobId: TEST_JOB_ID, orderCode: 'O', artifacts: artifactsFor(TEST_JOB_ID) };
    await page.send(WebToHost.jobCompleted, completion);
    expect(host.completions).toEqual([]);
    const log = await host.core.bridgeLog.entries();
    expect(log[log.length - 1]?.note).toBe(LogNote.droppedDebug);
    await page.send(WebToHost.jobCompleted, completion);
    expect(host.completions).toEqual([completion]);
  });

  it('OneShotDevHooks continue unless set, and report changes', () => {
    let changes = 0;
    const hooks = new OneShotDevHooks(() => (changes += 1));
    expect(hooks.afterPurchaseRecorded()).toBe('continue');
    expect(hooks.beforeCompletion()).toBe('continue');
    hooks.dropNextCompletion = true;
    expect(hooks.beforeCompletion()).toBe('drop');
    expect(hooks.beforeCompletion()).toBe('continue');
    expect(changes).toBe(1);
  });
});
