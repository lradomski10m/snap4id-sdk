import { describe, expect, it } from '@jest/globals';
import { isReceiptBoundTo, ReceiptSchema, storeBindingFor } from '@snap4id-sdk/embed-protocol';
import { FAKE_DECLINE_REASON, FakeStore } from '../../src/testing/fake-store';
import type { UnfinishedPurchase } from '../../src/core';
import { ManualClock, MemoryJsonStore, ScriptedDialog, TEST_JOB_ID, TEST_PRODUCT, TEST_REF } from '../../src/testing';

const request = {
  jobId: TEST_JOB_ID,
  productId: TEST_PRODUCT,
  paymentRef: TEST_REF,
  storeBinding: storeBindingFor(TEST_REF),
  accountToken: TEST_REF,
};

function setup() {
  const store = new MemoryJsonStore();
  const dialog = new ScriptedDialog();
  return { store, dialog, fake: new FakeStore(dialog, store, new ManualClock()) };
}

describe('FakeStore', () => {
  it('returns a test-only fake receipt bound to the payment ref', async () => {
    const { fake } = setup();
    const attempt = await fake.purchase(request);
    if (attempt.outcome !== 'succeeded') throw new Error(`unexpected ${attempt.outcome}`);
    expect(ReceiptSchema.parse(attempt.receipt)).toMatchObject({
      kind: 'fake',
      testOnly: true,
      accountToken: TEST_REF,
    });
    expect(isReceiptBoundTo(attempt.receipt, TEST_REF)).toBe(true);
    expect(attempt.receipt).toMatchObject({ transactionId: attempt.transactionId, productId: TEST_PRODUCT });
  });

  it('keeps succeeded purchases unfinished across restarts until finished (like StoreKit)', async () => {
    const { fake, store, dialog } = setup();
    const attempt = await fake.purchase(request);
    const restarted = new FakeStore(dialog, store);
    expect((await restarted.unfinished()).map((p) => p.transactionId)).toEqual([
      attempt.outcome === 'succeeded' ? attempt.transactionId : '',
    ]);
    const [unfinished] = await restarted.unfinished();
    await restarted.finish(unfinished?.transactionId ?? '');
    await restarted.finish(unfinished?.transactionId ?? '');
    await restarted.finish('unknown');
    expect(await new FakeStore(dialog, store).unfinished()).toEqual([]);
  });

  it('records nothing for cancel and fail', async () => {
    const { fake, dialog } = setup();
    dialog.answer('cancel', 'fail');
    expect(await fake.purchase(request)).toEqual({ outcome: 'cancelled' });
    expect(await fake.purchase(request)).toEqual({ outcome: 'failed', reason: FAKE_DECLINE_REASON });
    expect(await fake.unfinished()).toEqual([]);
    expect(await fake.pending()).toEqual([]);
  });

  it('turns an approved pending purchase into an unfinished succeeded one and reports it', async () => {
    const { fake, dialog } = setup();
    dialog.answer('pending');
    const attempt = await fake.purchase(request);
    expect(attempt.outcome).toBe('pending');
    expect(await fake.unfinished()).toEqual([]);
    const updates: UnfinishedPurchase[] = [];
    const unsubscribe = fake.onPurchaseUpdated((p) => updates.push(p));
    const approved = await fake.approvePending();
    expect(approved).toHaveLength(1);
    expect(updates).toEqual(approved);
    expect(await fake.unfinished()).toEqual(approved);
    expect(await fake.pending()).toEqual([]);
    unsubscribe();
    expect(await fake.approvePending()).toEqual([]);
  });

  it('passes the request to the dialog', async () => {
    const { fake, dialog } = setup();
    await fake.purchase(request);
    expect(dialog.requests).toEqual([request]);
  });
});
