import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  connectFrame,
  HostToWeb,
  PROTOCOL_VERSION,
  readyFrame,
  refusedFrame,
  WebToHost,
  type Artifact,
  type HostCopy,
  type HostCopyId,
  type HostTheme,
  type WebHostHello,
} from '../src';
import { openWebTransport } from '../src/page-client';
import { createWebHost, type Artifact as PlainArtifact, type WebHostOptions } from '../src/web-host';
import type { HostCopy as PlainCopy, HostCopyId as PlainCopyId, HostTheme as PlainTheme } from '../src/web-host';
import { envelopeJson, REF, ZONED } from './helpers';

const SNAP4ID = 'https://snap4.id';
const PORTAL = 'https://portal.example';
const hello: WebHostHello = {
  protocolVersion: PROTOCOL_VERSION,
  platform: 'web',
  appVersion: '1.0.0',
  display: 'modal',
};
const purchaseRequest = envelopeJson(WebToHost.purchaseRequest, { jobId: ZONED, paymentRef: REF });

class FakeWindow {
  readonly listeners = new Set<(event: MessageEvent) => void>();
  readonly sent: Array<{ message: unknown; target: string }> = [];
  addEventListener = (_type: string, listener: (event: MessageEvent) => void) => void this.listeners.add(listener);
  removeEventListener = (_type: string, listener: (event: MessageEvent) => void) =>
    void this.listeners.delete(listener);
  postMessage(message: unknown, target: string): void {
    this.sent.push({ message, target });
  }
  deliver(data: unknown, origin: string, source: unknown): void {
    [...this.listeners].forEach((listener) => listener({ data, origin, source } as MessageEvent));
  }
}

let portal: FakeWindow;
let iframe: FakeWindow | null;
const on = { onReady: vi.fn(), onRefused: vi.fn(), onMessage: vi.fn(), onInvalid: vi.fn() };
const open = (extra: Partial<WebHostOptions> = {}) =>
  createWebHost({ window: portal, frame: () => iframe as unknown as Window, pageOrigin: SNAP4ID, ...on, ...extra });
const nothingReported = () => Object.values(on).forEach((callback) => expect(callback).not.toHaveBeenCalled());

beforeEach(() => {
  portal = new FakeWindow();
  iframe = new FakeWindow();
  Object.values(on).forEach((callback) => callback.mockReset());
});

describe('createWebHost', () => {
  it('answers every ready with connect, to the Snap4ID origin only, before it reports it', () => {
    on.onReady.mockImplementation(() => expect(iframe?.sent.length).toBe(on.onReady.mock.calls.length));
    open();
    for (let i = 1; i <= 3; i++) {
      portal.deliver(readyFrame(), SNAP4ID, iframe);
      expect(on.onReady).toHaveBeenCalledTimes(i);
    }
    expect(iframe?.sent).toEqual(Array(3).fill({ message: { snap4id: 'connect', v: 1 }, target: SNAP4ID }));
  });

  it('listens to its own iframe at the Snap4ID origin only', () => {
    open();
    for (const data of [readyFrame(), refusedFrame('origin_not_allowed'), purchaseRequest, 'not json']) {
      portal.deliver(data, 'https://evil.example', iframe);
      portal.deliver(data, 'http://snap4.id', iframe);
      portal.deliver(data, `${SNAP4ID}:8443`, iframe);
      portal.deliver(data, 'https://snap4.id.evil.example', iframe);
      portal.deliver(data, 'null', iframe);
      portal.deliver(data, SNAP4ID, portal);
      portal.deliver(data, SNAP4ID, new FakeWindow());
      portal.deliver(data, SNAP4ID, null);
    }
    nothingReported();
    expect(iframe?.sent).toEqual([]);
  });

  it('listens to nobody while there is no iframe, not even to a message without a source', () => {
    iframe = null;
    const host = open();
    portal.deliver(readyFrame(), SNAP4ID, null);
    portal.deliver(readyFrame(), SNAP4ID, undefined);
    nothingReported();
    expect(host.send(HostToWeb.back, {})).toEqual(expect.any(String));
  });

  it('follows the iframe when the browser recreates it', () => {
    open();
    const old = iframe;
    iframe = new FakeWindow();
    portal.deliver(readyFrame(), SNAP4ID, old);
    nothingReported();
    portal.deliver(readyFrame(), SNAP4ID, iframe);
    expect(iframe.sent).toHaveLength(1);
    expect(old?.sent).toEqual([]);
  });

  it('reports a refusal, messages and invalid messages', () => {
    open();
    portal.deliver(refusedFrame('verification_failed'), SNAP4ID, iframe);
    expect(on.onRefused).toHaveBeenCalledExactlyOnceWith('verification_failed');
    portal.deliver(purchaseRequest, SNAP4ID, iframe);
    expect(on.onMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'm-1', type: 'purchase.request', payload: { jobId: ZONED, paymentRef: REF } }),
    );
    const bad = envelopeJson(WebToHost.purchaseRequest, { jobId: ZONED });
    portal.deliver(bad, SNAP4ID, iframe);
    expect(on.onInvalid).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ kind: 'invalid_payload', replyExpected: true, id: 'm-1' }),
      bad,
    );
  });

  it('ignores what is neither text nor a frame for it', () => {
    open();
    for (const data of [connectFrame(), { snap4id: 'ready', v: 2 }, JSON.parse(purchaseRequest), 7, null, undefined]) {
      portal.deliver(data, SNAP4ID, iframe);
    }
    nothingReported();
  });

  it('sends JSON envelopes to the Snap4ID origin', () => {
    const id = open().send(HostToWeb.hello, hello, { replyTo: 'm-1' });
    const [{ message, target } = { message: '', target: '' }] = iframe?.sent ?? [];
    expect(target).toBe(SNAP4ID);
    expect(JSON.parse(message as string)).toEqual({ v: 1, id, type: 'hello', payload: hello, replyTo: 'm-1' });
  });

  it('does nothing after dispose', () => {
    const host = open();
    host.dispose();
    host.dispose();
    expect(portal.listeners.size).toBe(0);
    host.send(HostToWeb.back, {});
    expect(iframe?.sent).toEqual([]);
  });

  it.each(['*', '', 'null', 'snap4.id', 'https://snap4.id/', 'https://SNAP4.id', 'https://snap4.id:443'])(
    'refuses %j as the Snap4ID origin',
    (pageOrigin) => {
      expect(() => open({ pageOrigin })).toThrow();
      expect(portal.listeners.size).toBe(0);
    },
  );
});

describe('both ends together', () => {
  it('shake hands, talk, and shake hands again after a reload', async () => {
    // The two windows, wired as a browser would: each side sees the other's origin and window.
    const page = new FakeWindow();
    iframe = page;
    const pageView = Object.assign(page, { parent: portal });
    page.postMessage = (message, target) => {
      if (target === SNAP4ID) page.deliver(message, PORTAL, portal);
    };
    portal.postMessage = (message, target) => {
      if (target === '*' || target === PORTAL) portal.deliver(message, SNAP4ID, page);
    };
    const host = open();
    on.onMessage.mockImplementation((message: { type: string; id: string }) => {
      if (message.type === WebToHost.hello) host.send(HostToWeb.hello, hello, { replyTo: message.id });
    });
    for (let load = 1; load <= 2; load++) {
      page.listeners.clear();
      const transport = openWebTransport({ window: pageView });
      await expect(transport.connected).resolves.toBe(PORTAL);
      const onMessage = vi.fn();
      const bridge = transport.accept({ onMessage });
      const id = bridge.send(WebToHost.hello, {
        protocolVersion: PROTOCOL_VERSION,
        page: { partnerId: 'test-web' },
        payment: 'partner',
      });
      expect(onMessage).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ type: 'hello', payload: hello, replyTo: id }),
      );
      expect(on.onReady).toHaveBeenCalledTimes(load);
    }
  });
});

describe('plain types', () => {
  it('equal the types of the schemas', () => {
    expectTypeOf<PlainTheme>().toEqualTypeOf<HostTheme>();
    expectTypeOf<PlainCopyId>().toEqualTypeOf<HostCopyId>();
    expectTypeOf<PlainCopy>().toEqualTypeOf<HostCopy>();
    expectTypeOf<PlainArtifact>().toEqualTypeOf<Artifact>();
  });
});
