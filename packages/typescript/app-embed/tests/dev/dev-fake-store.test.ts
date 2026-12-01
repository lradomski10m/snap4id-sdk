import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { storeBindingFor } from '@snap4id-sdk/embed-protocol';
import { Alert, Platform } from 'react-native';
import { createDevFakeStore } from '../../src/dev';
import { MemoryJsonStore, TEST_JOB_ID, TEST_PRODUCT, TEST_REF } from '../../src/testing';

const request = {
  jobId: TEST_JOB_ID,
  productId: TEST_PRODUCT,
  paymentRef: TEST_REF,
  storeBinding: storeBindingFor(TEST_REF),
  accountToken: TEST_REF,
};

type Button = { text: string; onPress: () => void };

afterEach(() => {
  jest.restoreAllMocks();
});

describe('createDevFakeStore', () => {
  it('asks through a native alert and buys on "Buy"', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      (buttons as Button[]).find((b) => b.text === 'Buy')!.onPress();
    });
    const fake = createDevFakeStore({ store: new MemoryJsonStore() });
    const attempt = await fake.purchase(request);
    expect(attempt.outcome).toBe('succeeded');
    expect(alert).toHaveBeenCalledWith('Test purchase', `Product ${TEST_PRODUCT}`, expect.any(Array), {
      cancelable: false,
    });
  });

  it.each([
    ['Pending', 'pending'],
    ['Fail', 'failed'],
    ['Cancel', 'cancelled'],
  ])('maps "%s" to %s', async (text, outcome) => {
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      (buttons as Button[]).find((b) => b.text === text)!.onPress();
    });
    expect((await createDevFakeStore({ store: new MemoryJsonStore() }).purchase(request)).outcome).toBe(outcome);
  });

  it("follows the device store's rebuy rule unless told otherwise", () => {
    const os = Platform.OS;
    try {
      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
      expect(createDevFakeStore({ store: new MemoryJsonStore() }).blocksRebuyUntilFinished).toBe(true);
      Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
      expect(createDevFakeStore({ store: new MemoryJsonStore() }).blocksRebuyUntilFinished).toBe(false);
      expect(
        createDevFakeStore({ store: new MemoryJsonStore(), blocksRebuyUntilFinished: true }).blocksRebuyUntilFinished,
      ).toBe(true);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    }
  });
});
