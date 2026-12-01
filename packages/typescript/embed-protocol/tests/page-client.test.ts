import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hostShimSource } from '../src';
import { HOST_WAIT_GRACE_MS, hostPresent, waitForHost } from '../src/page-client';

/** A late shim must not be mistaken for "no host": Android injects it from `onPageStarted`, racing the page. */
describe('waitForHost', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const shimmed = (win: Record<string, unknown>) => {
    win.ReactNativeWebView = { postMessage: () => undefined };
    new Function('window', hostShimSource())(win);
  };

  it('resolves true at once when the shim is already there', async () => {
    const win: Record<string, unknown> = {};
    shimmed(win);
    expect(hostPresent(win)).toBe(true);
    await expect(waitForHost(win)).resolves.toBe(true);
  });

  it('resolves true when the shim arrives within the grace', async () => {
    const win: Record<string, unknown> = {};
    const result = waitForHost(win);
    await vi.advanceTimersByTimeAsync(400);
    shimmed(win);
    await vi.advanceTimersByTimeAsync(50);
    await expect(result).resolves.toBe(true);
  });

  it('resolves false only after the whole grace without a shim', async () => {
    const win: Record<string, unknown> = {};
    let settled: boolean | undefined;
    void waitForHost(win).then((value) => (settled = value));
    await vi.advanceTimersByTimeAsync(HOST_WAIT_GRACE_MS - 100);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toBe(false);
  });

  it('honours a custom grace', async () => {
    const result = waitForHost({}, { graceMs: 100, pollMs: 10 });
    await vi.advanceTimersByTimeAsync(150);
    await expect(result).resolves.toBe(false);
  });
});
