/**
 * The client from the app's `Snap4IdConfig`: purchase mode, trust setup, place, development
 * hooks and the headless `recover(config)`.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { HostToWeb, TrustMode, WebToHost } from '@snap4id-sdk/embed-protocol';
import { clientDeps, createSnap4IdClient, recover, type ClientPlatform } from '../src/client';
import { ConfigurationError, DEFAULT_ORIGIN, PurchaseMode, type AppPurchases, type Snap4IdConfig } from '../src/core';
import { ExpoIapStore } from '../src/adapters';
import {
  FakeStore,
  newDevice,
  OneShotDevHooks,
  purchaseRequestFor,
  ScriptedDialog,
  TEST_APP,
  TEST_JOB_ID,
  TEST_REF,
  TestPage,
} from '../src/testing';

function platformFor(device = newDevice(), dev = true): ClientPlatform & { fake: FakeStore; dialog: ScriptedDialog } {
  const dialog = new ScriptedDialog();
  const fake = new FakeStore(dialog, device.fakeStoreState, device.clock);
  return {
    store: device.store,
    files: device.files,
    media: device.media,
    clock: device.clock,
    app: TEST_APP,
    builtInStore: fake,
    dev,
    fake,
    dialog,
  };
}

const base: Snap4IdConfig = { partnerId: 'test-verifier', purchases: 'built-in', onCompleted: () => undefined };

const appPurchases: AppPurchases = {
  onPurchaseRequest: async () => ({ status: 'cancelled' }),
  onConfirmPurchase: async () => undefined,
};

describe('createSnap4IdClient(config)', () => {
  it('defaults to the production origin and verifier trust; the built-in store is expo-iap', () => {
    const deps = clientDeps(base, { ...platformFor(), builtInStore: undefined });
    expect(deps.origin).toBe(DEFAULT_ORIGIN);
    expect(deps.partnerId).toBe('test-verifier');
    expect(deps.purchaseMode).toBe(PurchaseMode.appStore);
    expect(deps.providers[PurchaseMode.appStore]).toBeInstanceOf(ExpoIapStore);
    expect(deps.trust).toBeUndefined();
    expect(createSnap4IdClient(base, { ...platformFor(), builtInStore: undefined }).trustSetup).toBe(
      TrustMode.verifier,
    );
  });

  it('runs the fake store in place of the built-in one (hello.platform test), and app buys on the app port', async () => {
    const platform = platformFor();
    const client = createSnap4IdClient({ ...base, origin: 'http://127.0.0.1:8090' }, platform);
    const page = new TestPage(client);
    await page.hello();
    expect(page.sender.ofType(HostToWeb.hello)[0]?.payload.platform).toBe('test');
    expect(clientDeps({ ...base, purchases: appPurchases }, platform).purchaseMode).toBe(PurchaseMode.app);
  });

  it('onVerifyPurchase present => backend trust, asserted against the page', async () => {
    const onVerifyPurchase = jest.fn(async () => undefined);
    const client = createSnap4IdClient({ ...base, origin: 'http://127.0.0.1:8090', onVerifyPurchase }, platformFor());
    expect(client.trustSetup).toBe(TrustMode.backend);
    expect(client.sessionConfig({ doneScreen: 'photo' })).toEqual({
      doneScreen: 'photo',
      capabilities: { save: true, share: true },
      trustSetup: TrustMode.backend,
    });
  });

  it('merges the config theme / copy with the flow props (the flow wins per key / per id)', async () => {
    const client = createSnap4IdClient(
      {
        ...base,
        origin: 'http://127.0.0.1:8090',
        theme: { 'color.accent.primary': '#111111', 'color.bg.primary': '#101820' },
        copy: { 'payment.order': { pl: 'Kup' }, backToApp: { pl: 'Wróć do Auto' } },
      },
      platformFor(),
    );
    expect(client.sessionConfig({})).toMatchObject({
      theme: { 'color.accent.primary': '#111111', 'color.bg.primary': '#101820' },
      copy: { 'payment.order': { pl: 'Kup' }, backToApp: { pl: 'Wróć do Auto' } },
    });
    const session = client.sessionConfig({
      theme: { 'color.accent.primary': '#a855f7' },
      copy: { 'payment.order': { 'en-us': 'Buy' } },
    });
    expect(session.theme).toEqual({ 'color.accent.primary': '#a855f7', 'color.bg.primary': '#101820' });
    expect(session.copy).toEqual({ 'payment.order': { 'en-us': 'Buy' }, backToApp: { pl: 'Wróć do Auto' } });
    const page = new TestPage(client);
    await page.hello();
    expect(page.sender.ofType(HostToWeb.hello)[0]?.payload).toMatchObject({
      theme: { 'color.accent.primary': '#111111' },
      copy: { backToApp: { pl: 'Wróć do Auto' } },
    });
  });

  it('records new jobs on the configured origin and partner', async () => {
    const client = createSnap4IdClient({ ...base, origin: 'http://127.0.0.1:8090/' }, platformFor());
    const page = new TestPage(client);
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    expect(await client.jobs.list()).toMatchObject([
      { jobId: TEST_JOB_ID, origin: 'http://127.0.0.1:8090', partnerId: 'test-verifier' },
    ]);
    expect((await client.launch({ jobId: TEST_JOB_ID })).url).toBe(
      `http://127.0.0.1:8090/embed/test-verifier/job/${TEST_JOB_ID}`,
    );
  });

  it('rejects invalid configurations with configuration_invalid', () => {
    const platform = platformFor();
    const invalid: Snap4IdConfig[] = [
      { ...base, partnerId: '' },
      { ...base, purchases: 'other' as 'built-in' },
      { ...base, purchases: { onPurchaseRequest: appPurchases.onPurchaseRequest } as AppPurchases },
      { ...base, origin: 'https://snap4.id/embed' },
      { ...base, namespace: 'a/b' },
    ];
    for (const config of invalid) {
      expect(() => createSnap4IdClient(config, platform)).toThrow(ConfigurationError);
    }
  });

  it('prices the product the page names: the client config names none', async () => {
    const client = createSnap4IdClient({ ...base, origin: 'http://127.0.0.1:8090' }, platformFor());
    const page = new TestPage(client);
    await page.hello({ productIds: { ios: 'named.by.page' } });
    expect(page.sender.ofType(HostToWeb.hello)[0]?.payload).not.toHaveProperty('products');
    expect(Object.keys(page.sender.ofType(HostToWeb.priceResult)[0]?.payload.products ?? {})).toEqual([
      'named.by.page',
    ]);
  });

  it('honours development hooks only in development builds', async () => {
    const hooks = new OneShotDevHooks();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(clientDeps({ ...base, devHooks: hooks }, platformFor(newDevice(), false)).devHooks).toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();

    const platform = platformFor();
    const client = createSnap4IdClient({ ...base, origin: 'http://127.0.0.1:8090', devHooks: hooks }, platform);
    hooks.killAfterPayment = true;
    const kills: string[] = [];
    client.events.on('simulatedKill', ({ jobId }) => kills.push(jobId));
    const page = new TestPage(client);
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    expect(kills).toEqual([TEST_JOB_ID]);
    expect(page.sender.ofType(HostToWeb.purchaseResult)).toEqual([]);
    expect(hooks.killAfterPayment).toBe(false);
  });

  it('recover(config): headless recovery on the same device', async () => {
    const device = newDevice();
    const config: Snap4IdConfig = { ...base, origin: 'http://127.0.0.1:8090', devHooks: device.debug };
    const client = createSnap4IdClient(config, platformFor(device));
    device.debug.killAfterPayment = true;
    await new TestPage(client).send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    client.stop();
    const report = await recover(config, platformFor(device));
    expect(report.resume).toEqual([TEST_JOB_ID]);
  });
});
