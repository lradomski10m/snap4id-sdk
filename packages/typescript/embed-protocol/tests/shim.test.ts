// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createHostToWeb, deliverScript, HostToWeb, ParseFailureKind, hostShimSource, WebToHost } from '../src';
import { createPageBridge } from '../src/page-client';
import { REF, ZONED } from './helpers';

function makeWindow() {
  const posted: string[] = [];
  const win = window as unknown as Record<string, unknown>;
  for (const key of ['Snap4IdHost', 'Snap4IdBridge', '__snap4idHostDeliver']) delete win[key];
  win.ReactNativeWebView = { postMessage: (json: string) => posted.push(json) };
  // eslint-disable-next-line no-eval
  (0, eval)(hostShimSource());
  return { posted, run: (script: string) => (0, eval)(script) };
}

const back = () => JSON.stringify(createHostToWeb(HostToWeb.back, {}));

describe('transport shim and page bridge', () => {
  it('queues host messages until the page is ready, then delivers them in order', () => {
    const { run } = makeWindow();
    run(deliverScript(back()));
    run(
      deliverScript(
        JSON.stringify(createHostToWeb(HostToWeb.consentChanged, { consent: { statistics: true, marketing: false } })),
      ),
    );
    const received: string[] = [];
    createPageBridge({ window, onMessage: (m) => received.push(m.type) });
    expect(received).toEqual([HostToWeb.back, HostToWeb.consentChanged]);
    run(deliverScript(back()));
    expect(received).toHaveLength(3);
  });
  it('sends validated page messages to the host', () => {
    const { posted } = makeWindow();
    const bridge = createPageBridge({ window, onMessage: () => undefined });
    expect(bridge.available).toBe(true);
    bridge.send(WebToHost.jobCreated, { jobId: ZONED });
    expect(JSON.parse(posted[0] as string)).toMatchObject({
      v: 1,
      type: WebToHost.jobCreated,
      payload: { jobId: ZONED },
    });
  });
  it('reports invalid host messages instead of throwing', () => {
    const { run } = makeWindow();
    const onInvalid = vi.fn();
    createPageBridge({ window, onMessage: () => undefined, onInvalid });
    run(deliverScript('{"v":1,"id":"x","type":"back","payload":7}'));
    expect(onInvalid).toHaveBeenCalledOnce();
  });
  it('is unavailable without a host', () => {
    const win = {} as Record<string, unknown>;
    const bridge = createPageBridge({ window: win, onMessage: () => undefined });
    expect(bridge.available).toBe(false);
    expect(() => bridge.send(WebToHost.close, {})).not.toThrow();
  });
  it('does not install twice', () => {
    makeWindow();
    const first = (window as unknown as Record<string, unknown>).Snap4IdHost;
    (0, eval)(hostShimSource());
    expect((window as unknown as Record<string, unknown>).Snap4IdHost).toBe(first);
  });
  it('delivers an unsolicited purchase.result (no replyTo) to onMessage', () => {
    const { run } = makeWindow();
    const received: unknown[] = [];
    createPageBridge({ window, onMessage: (m) => received.push(m) });
    run(
      deliverScript(
        JSON.stringify(
          createHostToWeb(HostToWeb.purchaseResult, { jobId: ZONED, paymentRef: REF, status: 'succeeded' }),
        ),
      ),
    );
    expect(received).toHaveLength(1);
    expect((received[0] as { replyTo?: string }).replyTo).toBeUndefined();
  });
  it('passes the full failure (kind, replyExpected) to onInvalid', () => {
    const { run } = makeWindow();
    const onInvalid = vi.fn();
    createPageBridge({ window, onMessage: () => undefined, onInvalid });
    run(deliverScript('{"v":1,"id":"h1","type":"hello","payload":{}}'));
    run(deliverScript('{"v":2,"id":"h2","type":"hello","payload":{}}'));
    run(deliverScript('{"v":1,"id":"h3","type":"nope","payload":{}}'));
    const failures = onInvalid.mock.calls.map((c) => c[0]);
    expect(failures.map((f) => f.kind)).toEqual([
      ParseFailureKind.invalidPayload,
      ParseFailureKind.unsupportedVersion,
      ParseFailureKind.unknownType,
    ]);
    expect(failures.map((f) => f.replyExpected)).toEqual([true, true, false]);
    expect(failures[0].id).toBe('h1');
  });
  it('send throws on an invalid payload and posts nothing', () => {
    const { posted } = makeWindow();
    const onSent = vi.fn();
    const bridge = createPageBridge({ window, onMessage: () => undefined, onSent });
    expect(() => bridge.send(WebToHost.jobCreated, { jobId: 'not-a-job' } as never)).toThrow();
    expect(posted).toHaveLength(0);
    expect(onSent).not.toHaveBeenCalled();
  });
  it('always answers the host hello: page hello without trustMode is valid', () => {
    const { posted } = makeWindow();
    const bridge = createPageBridge({ window, onMessage: () => undefined });
    bridge.send(
      WebToHost.hello,
      { protocolVersion: '1.0', page: { partnerId: 'test-verifier' } },
      { replyTo: 'host-hello-1' },
    );
    expect(JSON.parse(posted[0] as string)).toMatchObject({ type: WebToHost.hello, replyTo: 'host-hello-1' });
  });
});
