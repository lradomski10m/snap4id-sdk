import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runUnlock, type UnlockTarget } from '../src/unlock';
import { job, ref } from './helpers';

const request = { jobId: job(1), paymentRef: ref(1) };
const done = vi.fn();
const fetchMock = vi.fn<typeof fetch>();
const reply = (status: number, body: unknown = '') =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const run = (target: Partial<UnlockTarget> = {}) =>
  runUnlock({ unlockUrl: 'https://portal.example/unlock', ...target }, request, done);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  done.mockReset();
  fetchMock.mockReset();
});
afterEach(() => {
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the request', () => {
  it('is the one of the contract; own headers are added but replace nothing', async () => {
    fetchMock.mockResolvedValue(reply(200, { status: 'unlocked' }));
    run({ unlockHeaders: () => ({ 'X-CSRF': 't', 'content-type': 'text/plain', 'x-snap4id-embed': '0' }) });
    await wait(0);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://portal.example/unlock');
    expect(init).toMatchObject({ method: 'POST', credentials: 'include', redirect: 'error' });
    expect(Object.fromEntries(init.headers as Headers)).toEqual({
      'content-type': 'application/json',
      'x-csrf': 't',
      'x-snap4id-embed': '1',
    });
    expect(JSON.parse(init.body as string)).toEqual(request);
  });

  it('gives up without a call when unlockHeaders throws', async () => {
    run({
      unlockHeaders: () => {
        throw new Error('no token');
      },
    });
    await wait(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(done.mock.calls).toEqual([['unavailable']]);
  });
});

describe('answers that count at once', () => {
  it.each([
    [200, { status: 'unlocked', more: 1 }, 'unlocked'],
    [202, { status: 'pending' }, 'pending'],
    [403, { status: 'denied' }, 'denied'],
    [200, { status: 'pending' }, 'unavailable'],
    [200, { status: 'denied' }, 'unavailable'],
    [201, { status: 'unlocked' }, 'unavailable'],
    [202, { status: 'unlocked' }, 'unavailable'],
    [403, { status: 'unlocked' }, 'unavailable'],
    [403, 'Forbidden', 'unavailable'],
    [401, { status: 'unlocked' }, 'unavailable'],
    [404, '', 'unavailable'],
    [200, '<html>', 'unavailable'],
    [200, 'null', 'unavailable'],
    [200, { status: 'toString' }, 'unavailable'],
    [200, { status: 200 }, 'unavailable'],
  ])('%i %j → %s', async (status, body, outcome) => {
    fetchMock.mockResolvedValue(reply(status, body));
    run();
    await wait(0);
    expect(done.mock.calls).toEqual([[outcome]]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('retries', () => {
  it.each([
    ['network error', () => Promise.reject(new TypeError('failed'))],
    ['429', () => Promise.resolve(reply(429, { status: 'unlocked' }))],
    ['500', () => Promise.resolve(reply(500))],
    ['503', () => Promise.resolve(reply(503))],
  ])('%s: after 1 s and 3 s, with fresh headers and the same body', async (_name, answer) => {
    let token = 0;
    fetchMock.mockImplementation(answer);
    run({ unlockHeaders: () => ({ 'X-CSRF': String(++token) }) });
    await wait(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await wait(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await wait(2_999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(done).not.toHaveBeenCalled();
    await wait(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(done.mock.calls).toEqual([['unavailable']]);
    const sent = fetchMock.mock.calls.map(([, init]) => init as RequestInit);
    expect(sent.map((init) => (init.headers as Headers).get('X-CSRF'))).toEqual(['1', '2', '3']);
    expect(new Set(sent.map((init) => init.body)).size).toBe(1);
  });

  it('stops retrying once there is an answer', async () => {
    fetchMock.mockResolvedValueOnce(reply(503)).mockResolvedValueOnce(reply(200, { status: 'unlocked' }));
    run();
    await wait(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(done.mock.calls).toEqual([['unlocked']]);
  });

  it('gives each attempt 20 s, then aborts it', async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    run();
    await wait(19_999);
    const signal = (fetchMock.mock.calls[0]?.[1] as RequestInit).signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    await wait(1);
    expect(signal.aborted).toBe(true);
    await wait(1_000 + 20_000 + 3_000 + 20_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(done.mock.calls).toEqual([['unavailable']]);
  });

  it('stop: no abort, no new attempt, no answer', async () => {
    let fail = () => {};
    fetchMock.mockImplementation(() => new Promise((_, reject) => (fail = () => reject(new Error('late')))));
    const stop = run();
    await wait(0);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(((fetchMock.mock.calls[0]?.[1] as RequestInit).signal as AbortSignal).aborted).toBe(false);
    fail();
    await wait(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
  });
});

describe('a custom function', () => {
  it.each([
    ['rejects', () => Promise.reject(new Error('offline')), 3],
    [
      'throws',
      () => {
        throw new Error('bug');
      },
      3,
    ],
    ['never answers', () => new Promise<never>(() => {}), 3],
    ['answers nothing', () => Promise.resolve(undefined as never), 1],
    ['answers something else', () => Promise.resolve({ status: 'ok' } as never), 1],
  ])('%s', async (_name, unlock, calls) => {
    const spy = vi.fn(unlock);
    run({ unlock: spy, unlockUrl: undefined });
    await wait(70_000);
    expect(spy).toHaveBeenCalledTimes(calls);
    expect(done.mock.calls).toEqual([['unavailable']]);
  });
});
