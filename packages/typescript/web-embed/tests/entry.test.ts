import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEntry } from '../src/entry';
import type { Options } from '../src/types';
import { WebToHost } from '@snap4id-sdk/embed-protocol/web-host';
import { fakeViews, job, settle, SNAP4ID } from './helpers';

let ui: ReturnType<typeof fakeViews>;
let buttons: Array<{ label?: string; onStart: () => void; remove: ReturnType<typeof vi.fn>; restore: () => void }>;
let entry: ReturnType<typeof createEntry>;
let partner = 0;
let options: Options;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  ui = fakeViews();
  buttons = [];
  options = { partnerId: `school-${++partner}`, unlockUrl: '/unlock', origin: SNAP4ID };
  entry = createEntry({
    createModalView: () => ui.createView,
    createInlineView: () => ui.createView,
    renderStartButton({ onStart, label }) {
      const button = { onStart, ...(label !== undefined && { label }), remove: vi.fn(), restore() {} };
      buttons.push(button);
      return button;
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function openWithJob(over: Partial<Options>, n: number) {
  const handle = entry.openModal({ ...options, ...over });
  await settle();
  ui.frame().load();
  ui.frame().created(job(n));
  handle.close();
}
async function opensAt(over: Partial<Options>): Promise<string | undefined> {
  const handle = entry.openModal({ ...options, ...over });
  await settle();
  handle.close();
  return ui.last().loads[0]?.replace(`${SNAP4ID}/embed/${over.partnerId ?? options.partnerId}`, '');
}

describe('options', () => {
  const bad: Array<[string, Partial<Options>]> = [
    ['no partner', { partnerId: '' }],
    ['partner with a path', { partnerId: '../x' }],
    ['no origin', { origin: undefined as never }],
    ['origin with a path', { origin: 'https://snap4.id/' }],
    ['origin of another kind', { origin: 'null' }],
    ['both unlocks', { unlock: async () => ({ status: 'unlocked' }) }],
    ['plain http elsewhere', { unlockUrl: 'http://other.example/unlock' }],
    ['another scheme', { unlockUrl: 'javascript:alert(1)' }],
    ['an empty address', { unlockUrl: '' }],
    ['not a function', { unlockUrl: undefined as never, unlock: 'x' as never }],
    ['not a job id', { jobId: '../../evil' }],
  ];
  it.each(bad)('%s: throws before anything is shown, and leaves an open window alone', async (_name, over) => {
    const onClose = vi.fn();
    const open = entry.openModal({ ...options, onClose });
    expect(() => entry.openModal({ ...options, ...over })).toThrow(/^Snap4ID: /);
    expect(() => entry.mountInline(document.createElement('div'), { ...options, ...over })).toThrow(/^Snap4ID: /);
    expect(ui.views).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    open.destroy();
  });

  it('calls only the configured address, resolved against the page when it opened', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"status":"unlocked"}'));
    vi.stubGlobal('fetch', fetchMock);
    for (const [unlockUrl, called] of [
      ['/unlock', `${location.origin}/unlock`],
      ['https://api.other.example/u?x=1', 'https://api.other.example/u?x=1'],
    ] as const) {
      const handle = entry.openModal({ ...options, unlockUrl });
      await settle();
      ui.frame().load();
      ui.frame().request(job(1), '9b1d2c3e-4f5a-4b6c-8d7e-0f1a2b3c4d5e');
      await settle();
      expect(fetchMock.mock.lastCall?.[0]).toBe(called);
      handle.destroy();
    }
    vi.unstubAllGlobals();
  });
});

describe('an explicit job id', () => {
  it('that is empty counts as absent', async () => {
    await openWithJob({}, 1);
    expect(await opensAt({ jobId: '' })).toBe(`/job/${job(1)}`);
    const handle = entry.mountInline(document.createElement('div'), { ...options, jobId: '' });
    await settle();
    expect(ui.last().loads).toEqual([`${SNAP4ID}/embed/${options.partnerId}`]);
    handle.destroy();
  });

  it.each(['job_not_found', 'processing_failed'] as const)('that ended with %s is not opened again', async (code) => {
    const [dead, alive] = code === 'job_not_found' ? [5, 6] : [7, 8];
    const handle = entry.openModal({ ...options, jobId: job(dead) });
    await settle();
    ui.frame().load(job(dead));
    ui.frame().say(WebToHost.error, { code, fatal: code === 'job_not_found' } as never);
    ui.frame().load(); // "Start over"
    ui.frame().created(job(9));
    handle.close();
    expect(await opensAt({ jobId: job(dead) })).toBe(`/job/${job(9)}`);
    expect(await opensAt({ jobId: job(alive) })).toBe(`/job/${job(alive)}`);
    // Nor anywhere else on the page.
    expect(await opensAt({ jobId: job(dead), partnerId: `${options.partnerId}-b` })).toBe('');
  });
});

describe('open', () => {
  it('has one window at a time; the second closes the first and continues its job', async () => {
    const onClose = vi.fn();
    entry.openModal({ ...options, onClose });
    await settle();
    ui.frame().load();
    ui.frame().created(job(1));
    const second = entry.openModal(options);
    await settle();
    expect(onClose.mock.calls).toEqual([[{ jobId: job(1) }]]);
    expect(ui.views.map(({ removed }) => removed)).toEqual([1, 0]);
    expect(ui.last().loads[0]).toMatch(new RegExp(`/job/${job(1)}$`));
    second.destroy();
  });

  it('an onClose that opens again never leaves two windows', async () => {
    const onClose = vi.fn(() => void entry.openModal(options));
    const first = entry.openModal({ ...options, onClose });
    const second = entry.openModal(options);
    await settle();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ui.views.map(({ removed }) => removed)).toEqual([1, 0]);
    first.close();
    second.destroy();

    entry.openModal({ ...options, onClose }).close(); // On its own it may.
    await settle();
    expect(ui.last().loads).toHaveLength(1);
    expect(ui.last().removed).toBe(0);
    entry.openModal(options).destroy();
  });

  it('keeps jobs apart by partner, unlock address and unlock function', async () => {
    const mine: Options['unlock'] = async () => ({ status: 'pending' });
    const other: Options['unlock'] = async () => ({ status: 'pending' });
    const byFunction = { unlockUrl: undefined as never };
    await openWithJob({}, 1);
    await openWithJob({ unlockUrl: '/unlock?child=2' }, 2);
    await openWithJob({ ...byFunction, unlock: mine }, 3);
    expect(await opensAt({})).toBe(`/job/${job(1)}`);
    expect(await opensAt({ unlockUrl: `${location.origin}/unlock` })).toBe(`/job/${job(1)}`);
    expect(await opensAt({ unlockUrl: '/unlock?child=2' })).toBe(`/job/${job(2)}`);
    expect(await opensAt({ ...byFunction, unlock: mine })).toBe(`/job/${job(3)}`);
    expect(await opensAt({ ...byFunction, unlock: other })).toBe('');
    expect(await opensAt({ partnerId: 'another' })).toBe('');
    expect(await opensAt({ ...byFunction, unlock: mine, partnerId: 'another' })).toBe('');
  });

  it('keeps jobs apart by element, whatever the options', async () => {
    const [a, b] = [document.createElement('div'), document.createElement('div')];
    const first = entry.openModal(options, { element: a });
    await settle();
    ui.frame().load();
    ui.frame().created(job(1));
    first.close();
    entry.openModal(options, { element: b }).close();
    entry.openModal(options, { element: a });
    await settle();
    expect(ui.last().loads[0]).toMatch(new RegExp(`/job/${job(1)}$`));
    entry.openModal(options).destroy();
  });
});

describe('mount', () => {
  it('shows a start button after close, which continues with the latest consent', async () => {
    const element = document.createElement('div');
    const handle = entry.mountInline(element, { ...options, consent: { statistics: true } }, { label: 'Photo' });
    await settle();
    ui.frame().load();
    expect(ui.frame().hellos[0]?.payload).toMatchObject({ display: 'inline', consent: { statistics: true } });
    ui.frame().created(job(1));
    expect(buttons).toHaveLength(0);
    handle.close();
    expect(buttons).toMatchObject([{ label: 'Photo' }]);
    handle.setConsent({ statistics: false });
    buttons[0]?.onStart();
    await settle();
    expect(buttons[0]?.remove).toHaveBeenCalledTimes(1);
    expect(ui.last().loads[0]).toMatch(new RegExp(`/job/${job(1)}$`));
    ui.frame().load(job(1));
    expect(ui.frame().hellos[0]?.payload).toMatchObject({ consent: { statistics: false } });
    handle.destroy();
    expect(ui.last().removed).toBe(1);
    expect(buttons).toHaveLength(1);
  });

  it('destroy ends all of it, also with the button showing or from onClose', async () => {
    const element = document.createElement('div');
    const withButton = entry.mountInline(element, options);
    await settle();
    ui.frame().load();
    ui.frame().created(job(1));
    withButton.close();
    withButton.destroy();
    withButton.destroy();
    expect(buttons[0]?.remove).toHaveBeenCalledTimes(1);

    const fromClose = entry.mountInline(element, { ...options, onClose: () => fromClose.destroy() });
    await settle();
    expect(ui.last().loads[0]).not.toContain('/job/');
    fromClose.close();
    expect(buttons).toHaveLength(1);
  });

  it('mount, destroy, mount in one tick loads one iframe (React StrictMode)', async () => {
    const element = document.createElement('div');
    entry.mountInline(element, options).destroy();
    const handle = entry.mountInline(element, options);
    await settle();
    expect(ui.views.flatMap(({ loads }) => loads)).toHaveLength(1);
    handle.destroy();
  });
});
