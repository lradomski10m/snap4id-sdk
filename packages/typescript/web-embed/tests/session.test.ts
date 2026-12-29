import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HostToWeb, LOAD_TIMEOUT_MS, WebToHost } from '@snap4id-sdk/embed-protocol/web-host';
import { startSession } from '../src/controller';
import type { SessionRequest } from '../src/internal';
import type { Handle, Options, UnlockReply } from '../src/types';
import { FakeFrame, fakeViews, job, ref, settle, SNAP4ID } from './helpers';

const START = `${SNAP4ID}/embed/demo-school`;
let ui: ReturnType<typeof fakeViews>;
let key: object;
let handle: Handle;
const on = { onJobCreated: vi.fn(), onCompleted: vi.fn(), onClose: vi.fn(), onError: vi.fn() };
const onEnd = vi.fn();
const unlock = vi.fn<NonNullable<Options['unlock']>>();

async function start(options: Partial<Options> = {}, request: Partial<SessionRequest> = {}): Promise<Handle> {
  handle = startSession({
    options: { partnerId: 'demo-school', unlock, ...on, ...options },
    display: 'modal',
    origin: SNAP4ID,
    createView: ui.createView,
    resumeKey: key,
    onEnd,
    ...request,
  });
  await settle();
  return handle;
}
const codes = () => on.onError.mock.calls.map(([event]) => event.code);
/** An `unlock` that the test answers when it wants to. */
function answers() {
  const pending: Array<{ resolve: (status: UnlockReply['status']) => void; reject: () => void }> = [];
  unlock.mockImplementation(
    () =>
      new Promise((resolve, reject) =>
        pending.push({ resolve: (status) => resolve({ status }), reject: () => reject(new Error('offline')) }),
      ),
  );
  return pending;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  ui = fakeViews();
  key = {};
  [...Object.values(on), onEnd, unlock].forEach((mock) => mock.mockReset());
  unlock.mockResolvedValue({ status: 'unlocked' });
});
afterEach(() => {
  handle.destroy();
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('handshake', () => {
  it('loads the start page, connects and answers hello at once', async () => {
    await start({ consent: { statistics: true }, theme: { a: 'b' }, copy: { 'done.title': { pl: 'Gotowe' } } });
    expect(ui.last().loads).toEqual([START]);
    ui.frame().ready();
    expect(ui.frame().connects).toBe(1);
    expect(ui.frame().hellos).toEqual([]);
    const id = ui.frame().hello();
    expect(ui.frame().hellos).toMatchObject([
      {
        replyTo: id,
        payload: {
          platform: 'web',
          display: 'modal',
          consent: { statistics: true },
          theme: { a: 'b' },
          copy: { 'done.title': { pl: 'Gotowe' } },
        },
      },
    ]);
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS * 2);
    expect(codes()).toEqual([]);
  });

  it('loads nothing when destroyed or closed in the same tick', async () => {
    for (const end of ['destroy', 'close'] as const) {
      const starting = start();
      handle[end]();
      await starting;
      expect(ui.last().loads).toEqual([]);
      expect(ui.last().removed).toBe(1);
    }
  });

  it('starts over on every ready, also after a refusal: App Check reload, then "Try again" in the page', async () => {
    await start();
    ui.frame().ready();
    ui.frame().ready(); // The page reloaded itself once.
    ui.frame().refuse('verification_failed');
    expect(on.onError.mock.calls).toEqual([
      [{ code: 'verification_failed', message: 'verification_failed', fatal: true }],
    ]);
    expect(ui.last().failures).toEqual([]);
    expect(ui.frame().hello()).toBeTruthy(); // No ready before it: still refused.
    expect(ui.frame().hellos).toEqual([]);
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS * 2); // The user reads the page's screen.
    ui.frame().load();
    expect(ui.frame().connects).toBe(3);
    expect(ui.frame().hellos).toHaveLength(1);
    expect(codes()).toEqual(['verification_failed']);
  });

  it('restarts the load timer on each ready, also after a refusal', async () => {
    await start();
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS - 1);
      ui.frame().ready();
    }
    ui.frame().refuse('verification_failed');
    ui.frame().ready();
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS - 1);
    expect(codes()).toEqual(['verification_failed']);
    await vi.advanceTimersByTimeAsync(1);
    expect(codes()).toEqual(['verification_failed', 'load_timeout']);
  });

  it('offers "Try again" after a load timeout and continues the job', async () => {
    await start({ jobId: job(1) });
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS);
    expect(ui.last().failures).toEqual([{ kind: 'load_timeout', retry: true }]);
    expect(on.onError).toHaveBeenCalledWith({
      code: 'load_timeout',
      message: 'load_timeout',
      fatal: true,
      jobId: job(1),
    });
    ui.last().events.onRetryRequested();
    expect(ui.last().loads).toEqual([`${START}/job/${job(1)}`, `${START}/job/${job(1)}`]);
    ui.frame().load(job(1));
    expect(ui.frame().hellos).toHaveLength(1);
    ui.last().events.onRetryRequested(); // Not failed any more: nothing to retry.
    expect(ui.last().loads).toHaveLength(2);
  });

  it('refuses another protocol major, in the hello or in the envelope', async () => {
    for (const v of [1, 2]) {
      await start();
      const frame = ui.frame();
      frame.ready();
      const id =
        v === 1
          ? frame.hello(undefined, 'partner', '2.0')
          : frame.say(
              WebToHost.hello,
              { protocolVersion: '2.0', page: { partnerId: 'demo-school' }, payment: 'partner' },
              v,
            );
      expect(frame.received).toMatchObject([
        { type: HostToWeb.error, replyTo: id, payload: { code: 'unsupported_protocol', fatal: true } },
      ]);
      expect(ui.last().failures).toEqual([{ kind: 'unsupported_protocol', retry: false }]);
      expect(codes()).toEqual(['unsupported_protocol']);
      on.onError.mockReset();
      handle.close();
    }
  });

  it('fails in partner mode without an unlock, and not in snap4id mode', async () => {
    await start({ unlock: undefined as never });
    ui.frame().ready();
    ui.frame().hello(undefined, 'snap4id');
    expect(ui.frame().hellos).toHaveLength(1);
    ui.frame().load();
    expect(codes()).toEqual(['unlock_not_configured']);
    expect(ui.last().failures).toEqual([{ kind: 'unlock_not_configured', retry: false }]);
  });

  it('reports load_timeout with its own text in a browser that is too old', async () => {
    const has = Object.getOwnPropertyDescriptor(Document.prototype, 'adoptedStyleSheets') as PropertyDescriptor;
    delete (Document.prototype as Partial<Document>).adoptedStyleSheets;
    try {
      await start();
      expect(ui.last().failures).toEqual([{ kind: 'browser_unsupported', retry: false }]);
      expect(ui.last().loads).toEqual([]);
      expect(codes()).toEqual(['load_timeout']);
    } finally {
      Object.defineProperty(Document.prototype, 'adoptedStyleSheets', has);
    }
  });

  it('answers an invalid request and ignores other broken or foreign messages', async () => {
    await start();
    ui.frame().load();
    const before = ui.frame().posts.length;
    ui.frame().deliver(JSON.stringify({ v: 1, id: 'x', type: WebToHost.jobCreated, payload: {} }));
    ui.frame().deliver('hello?');
    ui.frame().deliver({ snap4id: 'ready', v: 1 }, 'https://evil.example');
    expect(ui.frame().posts).toHaveLength(before);
    ui.frame().deliver(JSON.stringify({ v: 1, id: 'y', type: WebToHost.purchaseRequest, payload: { jobId: 'no' } }));
    expect(ui.frame().received.at(-1)).toMatchObject({ replyTo: 'y', payload: { code: 'invalid_message' } });
    expect(unlock).not.toHaveBeenCalled();
  });
});

describe('unfinished job', () => {
  it('sends a recreated iframe back to the job instead of saying hello', async () => {
    await start();
    ui.frame().load();
    ui.frame().created(job(1));
    ui.last().frame = new FakeFrame(); // The portal moved the element.
    ui.frame().load();
    expect(ui.frame().hellos).toEqual([]);
    expect(ui.last().loads).toEqual([START, `${START}/job/${job(1)}`]);
    ui.frame().hello(job(1)); // Not from the new page: that one says ready first.
    expect(ui.frame().hellos).toEqual([]);
    ui.frame().load(job(1));
    expect(ui.frame().hellos).toHaveLength(1);
    expect(on.onJobCreated.mock.calls).toEqual([[{ jobId: job(1) }]]);
  });

  it('does not loop when the job address does not help: the load timer decides', async () => {
    await start({ jobId: job(1) });
    ui.frame().load();
    ui.frame().load();
    expect(ui.last().loads).toHaveLength(2);
    expect(ui.frame().hellos).toEqual([]);
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS);
    expect(codes()).toEqual(['load_timeout']);
  });

  it('continues after close, starts fresh after completion, a dead job or destroy', async () => {
    const open = async () => {
      await start();
      const address = ui.last().loads[0];
      ui.frame().load(address === START ? undefined : address?.split('/').at(-1));
      return address;
    };
    await open();
    ui.frame().created(job(1));
    handle.close();
    expect(on.onClose).toHaveBeenLastCalledWith({ jobId: job(1) });
    expect(await open()).toBe(`${START}/job/${job(1)}`);
    ui.frame().completed(job(1));
    handle.close();
    expect(await open()).toBe(START);

    for (const code of ['job_not_found', 'processing_failed'] as const) {
      ui.frame().created(job(9));
      ui.frame().say(WebToHost.error, { code, fatal: code === 'job_not_found' } as never);
      expect(on.onError).toHaveBeenLastCalledWith(expect.objectContaining({ code, message: code, jobId: job(9) }));
      handle.close();
      expect(await open()).toBe(START);
    }

    ui.frame().created(job(3));
    handle.destroy();
    expect(await open()).toBe(START);
    ui.frame().created(job(4));
    handle.close();
    handle.destroy(); // For the next person at this computer.
    expect(await open()).toBe(START);
  });

  it('lets an explicit jobId win', async () => {
    await start();
    ui.frame().load();
    ui.frame().created(job(1));
    handle.close();
    await start({ jobId: job(2) });
    expect(ui.last().loads).toEqual([`${START}/job/${job(2)}`]);
  });

  it('an old handle does not forget the job of a newer session', async () => {
    await start();
    ui.frame().load();
    ui.frame().created(job(1));
    const old = handle;
    old.close();
    await start({ jobId: job(2) });
    handle.close();
    old.destroy();
    await start();
    expect(ui.last().loads).toEqual([`${START}/job/${job(2)}`]);
  });
});

describe('events', () => {
  it('reports completion once per job, also when the page repeats it after a reload', async () => {
    await start();
    ui.frame().load();
    ui.frame().created(job(1));
    ui.frame().completed(job(1));
    ui.frame().load(job(1));
    ui.frame().completed(job(1));
    expect(on.onCompleted).toHaveBeenCalledTimes(1);
    expect(on.onCompleted.mock.calls[0]?.[0]).toMatchObject({ jobId: job(1), orderCode: 'ABC123' });
    ui.frame().created(job(2));
    ui.frame().completed(job(2));
    expect(on.onCompleted).toHaveBeenCalledTimes(2);
  });

  it('closes once, from the page, the view or the handle; then nothing', async () => {
    for (const close of [
      () => ui.frame().say(WebToHost.close, {}),
      () => ui.last().events.onCloseRequested(),
      () => handle.close(),
    ]) {
      on.onClose.mockReset();
      onEnd.mockReset();
      await start();
      const frame = ui.frame();
      frame.load();
      close();
      handle.close();
      const posts = frame.posts.length;
      frame.ready();
      handle.setConsent({ statistics: true });
      expect(frame.posts).toHaveLength(posts);
      expect(on.onClose.mock.calls).toEqual([[{}]]);
      expect(onEnd.mock.calls).toEqual([['closed']]);
      expect(ui.last().removed).toBe(1);
    }
  });

  it('destroys silently', async () => {
    const element = document.createElement('div');
    const heard = vi.fn();
    element.addEventListener('snap4id:close', heard);
    await start({}, { eventTarget: element });
    ui.frame().load();
    handle.destroy();
    handle.destroy();
    expect(on.onClose).not.toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
    expect(onEnd.mock.calls).toEqual([['destroyed']]);
  });

  it('fires bubbling DOM events with the same object', async () => {
    const parent = document.createElement('div');
    const element = parent.appendChild(document.createElement('div'));
    const heard: Array<[string, unknown]> = [];
    for (const name of ['job-created', 'completed', 'error', 'close'])
      parent.addEventListener(`snap4id:${name}`, (event) => heard.push([name, (event as CustomEvent).detail]));
    await start({}, { eventTarget: element });
    ui.frame().load();
    ui.frame().created(job(1));
    ui.frame().say(WebToHost.error, { code: 'maintenance', fatal: false, message: 'back soon' });
    ui.frame().completed(job(1));
    handle.close();
    expect(heard).toEqual([
      ['job-created', on.onJobCreated.mock.calls[0]?.[0]],
      ['error', { code: 'maintenance', message: 'back soon', fatal: false, jobId: job(1) }],
      ['completed', on.onCompleted.mock.calls[0]?.[0]],
      ['close', { jobId: job(1) }],
    ]);
  });

  it('survives callbacks that throw', async () => {
    Object.values(on).forEach((callback) =>
      callback.mockImplementation(() => {
        throw new Error('portal bug');
      }),
    );
    await start();
    ui.frame().load();
    ui.frame().created(job(1));
    ui.frame().say(WebToHost.error, { code: 'maintenance', fatal: false });
    ui.frame().request(job(1), ref(1));
    await settle();
    expect(ui.frame().results).toHaveLength(1);
    ui.frame().completed(job(1));
    handle.close();
    expect(onEnd).toHaveBeenCalledWith('closed');
    expect(ui.last().removed).toBe(1);
    expect(console.error).toHaveBeenCalledTimes(4);
  });

  it('lets a callback close or destroy the session', async () => {
    const element = document.createElement('div');
    const heard = vi.fn();
    element.addEventListener('snap4id:job-created', heard);
    on.onJobCreated.mockImplementation(() => handle.destroy());
    await start({}, { eventTarget: element });
    ui.frame().load();
    ui.frame().created(job(1));
    expect(heard).not.toHaveBeenCalled();
    expect(onEnd.mock.calls).toEqual([['destroyed']]);

    on.onError.mockImplementation(() => handle.close());
    await start({ unlock: undefined as never });
    ui.frame().load();
    expect(on.onClose).toHaveBeenCalledTimes(1);
    expect(ui.last().removed).toBe(1);
  });
});

describe('setConsent', () => {
  const consents = () =>
    ui.frame().received.map(({ type, payload }) => [type, (payload.consent as { statistics: boolean }).statistics]);

  it('goes with hello before it, as a message after it, and only when it changed', async () => {
    await start();
    ui.frame().ready();
    handle.setConsent({ statistics: false });
    handle.setConsent({ statistics: true });
    ui.frame().hello();
    handle.setConsent({ statistics: true });
    handle.setConsent({ statistics: false });
    expect(consents()).toEqual([
      [HostToWeb.hello, true],
      [HostToWeb.consentChanged, false],
    ]);
    ui.frame().ready();
    handle.setConsent({ statistics: true }); // The page is loading again: its hello gets it.
    ui.frame().hello();
    expect(consents().slice(2)).toEqual([[HostToWeb.hello, true]]);
  });

  it('only an explicit true switches statistics on', async () => {
    await start({ consent: { statistics: 'yes' } as never });
    ui.frame().load();
    handle.setConsent(undefined as never);
    expect(consents()).toEqual([[HostToWeb.hello, false]]);
  });
});

describe('unlock', () => {
  const outcomes = [
    ['unlocked', { status: 'succeeded' }],
    ['pending', { status: 'pending' }],
    ['denied', { status: 'failed', reason: 'not_entitled' }],
    ['nonsense', { status: 'failed', reason: 'unlock_unavailable' }],
  ] as const;
  it.each(outcomes)('%s', async (status, expected) => {
    unlock.mockResolvedValue({ status } as UnlockReply);
    await start();
    ui.frame().load();
    const id = ui.frame().request(job(1), ref(1));
    await settle();
    expect(unlock.mock.calls).toEqual([[{ jobId: job(1), paymentRef: ref(1) }]]);
    expect(ui.frame().results).toMatchObject([
      { replyTo: id, payload: { jobId: job(1), paymentRef: ref(1), ...expected } },
    ]);
  });

  it('answers a request that nothing can unlock, and reports it', async () => {
    await start({ unlock: undefined as never });
    ui.frame().ready();
    ui.frame().hello(undefined, 'snap4id');
    const id = ui.frame().request(job(1), ref(1));
    expect(ui.frame().results).toMatchObject([
      { replyTo: id, payload: { status: 'failed', reason: 'unlock_unavailable' } },
    ]);
    expect(codes()).toEqual(['unlock_not_configured']);
    expect(ui.last().failures).toEqual([]);
  });

  it('runs one at a time; a double click gets the success of the first', async () => {
    const pending = answers();
    await start();
    ui.frame().load();
    const first = ui.frame().request(job(1), ref(1));
    const second = ui.frame().request(job(1), ref(2));
    await settle();
    expect(unlock).toHaveBeenCalledTimes(1);
    pending[0]?.resolve('unlocked');
    await settle();
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(ui.frame().results).toMatchObject([
      { replyTo: first, payload: { paymentRef: ref(1), status: 'succeeded' } },
      { replyTo: second, payload: { paymentRef: ref(2), status: 'succeeded' } },
    ]);
  });

  it('runs the second when the first did not unlock', async () => {
    const pending = answers();
    await start();
    ui.frame().load();
    ui.frame().request(job(1), ref(1));
    ui.frame().request(job(1), ref(2));
    await settle();
    pending[0]?.resolve('denied');
    await settle();
    expect(unlock.mock.calls.map(([request]) => request.paymentRef)).toEqual([ref(1), ref(2)]);
    expect(ui.frame().results).toHaveLength(1);
    pending[1]?.resolve('unlocked');
    await settle();
    expect(ui.frame().results.map(({ payload }) => payload.status)).toEqual(['failed', 'succeeded']);
  });

  it('a reloaded page waits for the running unlock and gets only the answer to its own request', async () => {
    const pending = answers();
    await start();
    ui.frame().load();
    ui.frame().created(job(1));
    ui.frame().request(job(1), ref(1));
    ui.frame().request(job(1), ref(2));
    await settle();
    ui.frame().load(job(1));
    const id = ui.frame().request(job(1), ref(3));
    await settle();
    expect(unlock).toHaveBeenCalledTimes(1);
    pending[0]?.resolve('unlocked');
    await settle();
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(ui.frame().results).toMatchObject([{ replyTo: id, payload: { paymentRef: ref(3), status: 'succeeded' } }]);
  });

  it('never shows a late success to another job', async () => {
    const pending = answers();
    await start();
    ui.frame().load();
    ui.frame().request(job(1), ref(1));
    await settle();
    ui.frame().created(job(2)); // The user started over.
    const id = ui.frame().request(job(2), ref(2));
    pending[0]?.resolve('unlocked');
    await settle();
    expect(ui.frame().results).toEqual([]);
    expect(unlock).toHaveBeenLastCalledWith({ jobId: job(2), paymentRef: ref(2) });
    pending[1]?.resolve('denied');
    await settle();
    expect(ui.frame().results).toMatchObject([{ replyTo: id, payload: { jobId: job(2), status: 'failed' } }]);
  });

  it('closing starts no new attempt and drops the answer; opening again continues the job', async () => {
    const pending = answers();
    await start();
    ui.frame().load();
    ui.frame().created(job(1));
    ui.frame().request(job(1), ref(1));
    await settle();
    const frame = ui.frame();
    handle.close();
    expect(vi.getTimerCount()).toBe(0);
    pending[0]?.reject();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(frame.results).toEqual([]);

    await start();
    expect(ui.last().loads).toEqual([`${START}/job/${job(1)}`]);
    ui.frame().load(job(1));
    ui.frame().request(job(1), ref(2));
    await settle();
    handle.close(); // Now between two attempts.
    pending[1]?.resolve('unlocked');
    await settle();
    expect(unlock).toHaveBeenCalledTimes(2);
  });
});
