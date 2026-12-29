import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { hostShimSource, HostToWeb, WebToHost, type HostToWebMessage, type WebToHostPayload } from '../src';
import {
  CONNECT_TIMEOUT_MS,
  connectFrame,
  createPageBridge,
  detectHost,
  openWebTransport,
  RefusedReason,
  type PageBridge,
  type PageBridgeOptions,
} from '../src/page-client';
import { envelopeJson, REF, ZONED } from './helpers';

const PORTAL = 'https://portal.example';
const EVIL = 'https://evil.example';

/** An iframe's window: its parent records what it is sent; `deliver` is the browser handing over a message. */
function framed() {
  const listeners = new Set<(event: MessageEvent) => void>();
  const order: string[] = [];
  const parent = {
    sent: [] as Array<{ message: unknown; target: string }>,
    postMessage(message: unknown, target: string) {
      order.push('post');
      parent.sent.push({ message, target });
    },
  };
  const window = {
    parent,
    addEventListener(_type: string, listener: (event: MessageEvent) => void) {
      order.push('listen');
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: (event: MessageEvent) => void) => listeners.delete(listener),
  };
  const deliver = (data: unknown, origin = PORTAL, source: unknown = parent) =>
    [...listeners].forEach((listener) => listener({ data, origin, source } as MessageEvent));
  return { window, parent, deliver, order, listeners };
}

const handlers = () => ({ onMessage: vi.fn(), onInvalid: vi.fn(), onSent: vi.fn() });
const hostHello = envelopeJson(HostToWeb.hello, {
  protocolVersion: '1.0',
  platform: 'web',
  appVersion: '1.0.0',
  display: 'modal',
});
const pageHello: WebToHostPayload<'hello', 'web'> = {
  protocolVersion: '1.0',
  page: { partnerId: 'test-web' },
  payment: 'partner',
};

async function accepted(origin = PORTAL) {
  const frame = framed();
  const transport = openWebTransport({ window: frame.window });
  frame.deliver(connectFrame(), origin);
  await transport.connected;
  const on = handlers();
  const bridge = transport.accept(on);
  frame.parent.sent.length = 0;
  return { ...frame, transport, bridge, on };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('detectHost', () => {
  it('prefers the shim, then the iframe', () => {
    const shimmed: Record<string, unknown> = { parent: {}, ReactNativeWebView: { postMessage: () => undefined } };
    new Function('window', hostShimSource())(shimmed);
    expect(detectHost(shimmed)).toBe('app');
    expect(detectHost(framed().window)).toBe('web');
    const top: { parent?: unknown } = {};
    top.parent = top;
    expect(detectHost(top)).toBe('none');
    expect(detectHost({})).toBe('none');
  });
});

describe('openWebTransport', () => {
  it('listens first, then says ready once, to anybody and without data', () => {
    const { window, parent, order } = framed();
    openWebTransport({ window });
    expect(order).toEqual(['listen', 'post']);
    expect(parent.sent).toEqual([{ message: { snap4id: 'ready', v: 1 }, target: '*' }]);
  });

  it('reports the origin the browser gives for connect, whatever the message says', async () => {
    const { window, deliver } = framed();
    const transport = openWebTransport({ window });
    deliver({ ...connectFrame(), origin: PORTAL }, EVIL);
    await expect(transport.connected).resolves.toBe(EVIL);
  });

  it('takes the first connect only', async () => {
    const { window, deliver } = framed();
    const transport = openWebTransport({ window });
    deliver(connectFrame(), PORTAL);
    deliver(connectFrame(), EVIL);
    await expect(transport.connected).resolves.toBe(PORTAL);
    transport.accept(handlers()).send(WebToHost.hello, pageHello);
  });

  it('ignores a connect that is not from the parent, and anything that is not a connect', async () => {
    const { window, deliver } = framed();
    const transport = openWebTransport({ window });
    deliver(connectFrame(), PORTAL, window);
    deliver(connectFrame(), PORTAL, null);
    deliver(connectFrame(), PORTAL, { postMessage: () => undefined });
    deliver({ snap4id: 'ready', v: 1 });
    deliver({ snap4id: 'connect', v: 2 });
    deliver(JSON.stringify(connectFrame()));
    deliver(hostHello);
    deliver(undefined);
    expect(() => transport.accept(handlers())).toThrow(/waiting/);
    vi.advanceTimersByTime(CONNECT_TIMEOUT_MS);
    await expect(transport.connected).resolves.toBeNull();
  });

  it('gives up after the timeout, for good', async () => {
    const { window, deliver, listeners, parent } = framed();
    const transport = openWebTransport({ window });
    let result: string | null | undefined;
    void transport.connected.then((origin) => (result = origin));
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS - 1);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toBeNull();
    expect(listeners.size).toBe(0);
    deliver(connectFrame());
    expect(() => transport.accept(handlers())).toThrow(/closed/);
    transport.refuse(RefusedReason.embed_unavailable);
    expect(parent.sent).toHaveLength(1);
  });

  it('leaves no timer behind once connected', async () => {
    const { window, deliver } = framed();
    openWebTransport({ window, connectTimeoutMs: 100 });
    expect(vi.getTimerCount()).toBe(1);
    deliver(connectFrame());
    expect(vi.getTimerCount()).toBe(0);
  });

  it('finds nobody at the top level, and tells nobody', async () => {
    const top = { postMessage: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), parent: {} };
    top.parent = top;
    await expect(openWebTransport({ window: top }).connected).resolves.toBeNull();
    expect(top.postMessage).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('accept', () => {
  it('sends JSON envelopes to the pinned origin only', async () => {
    const { bridge, parent, on } = await accepted();
    expect(bridge.available).toBe(true);
    const id = bridge.send(WebToHost.hello, pageHello, { replyTo: 'x' });
    expect(parent.sent).toHaveLength(1);
    const { message, target } = parent.sent[0]!;
    expect(target).toBe(PORTAL);
    expect(typeof message).toBe('string');
    expect(JSON.parse(message as string)).toEqual({ v: 1, id, type: 'hello', payload: pageHello, replyTo: 'x' });
    expect(on.onSent).toHaveBeenCalledExactlyOnceWith(message);
  });

  it('validates with the web payloads, whatever surface the caller names', async () => {
    const { bridge, parent } = await accepted();
    expect(() => bridge.send(WebToHost.hello, { protocolVersion: '1.0', page: { partnerId: 'p' } } as never)).toThrow();
    bridge.send(WebToHost.purchaseRequest, { jobId: ZONED, paymentRef: REF }, { surface: 'app' as 'web' });
    expect(parent.sent).toHaveLength(1);
  });

  it('receives from the parent at the pinned origin only', async () => {
    const { deliver, on, window } = await accepted();
    deliver(hostHello, EVIL);
    deliver(hostHello, 'null');
    deliver(hostHello, `${PORTAL}:444`);
    deliver(hostHello, PORTAL, window);
    deliver(hostHello, PORTAL, null);
    deliver('not json', EVIL);
    expect(on.onMessage).not.toHaveBeenCalled();
    expect(on.onInvalid).not.toHaveBeenCalled();
    deliver(hostHello);
    expect(on.onMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'hello', payload: expect.objectContaining({ display: 'modal' }) }),
    );
  });

  it('hands an invalid envelope to onInvalid, and ignores what is not text', async () => {
    const { deliver, on } = await accepted();
    const app = envelopeJson(HostToWeb.hello, { protocolVersion: '1.0', platform: 'ios', appVersion: '1' });
    deliver(app);
    expect(on.onInvalid).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ kind: 'invalid_payload', replyExpected: true, id: 'm-1' }),
      app,
    );
    deliver(JSON.parse(hostHello));
    deliver(connectFrame());
    deliver({ type: 'webpackOk' });
    expect(on.onInvalid).toHaveBeenCalledTimes(1);
    expect(on.onMessage).not.toHaveBeenCalled();
  });

  it('gets nothing that arrived before it', async () => {
    const { window, deliver } = framed();
    const transport = openWebTransport({ window });
    deliver(connectFrame());
    deliver(hostHello);
    await transport.connected;
    const on = handlers();
    transport.accept(on);
    expect(on.onMessage).not.toHaveBeenCalled();
  });

  it('works once', async () => {
    const { transport } = await accepted();
    expect(() => transport.accept(handlers())).toThrow(/accepted/);
  });

  it.each(['null', ''])('refuses to pin the opaque origin %j', async (origin) => {
    const { window, deliver } = framed();
    const transport = openWebTransport({ window });
    deliver(connectFrame(), origin);
    await expect(transport.connected).resolves.toBe(origin);
    expect(() => transport.accept(handlers())).toThrow(/opaque/);
  });
});

describe('refuse', () => {
  const connect = async (origin: string) => {
    const frame = framed();
    const transport = openWebTransport({ window: frame.window });
    frame.deliver(connectFrame(), origin);
    await transport.connected;
    frame.parent.sent.length = 0;
    return { ...frame, transport };
  };

  it('tells the connected origin why, once, and closes', async () => {
    const { transport, parent, listeners } = await connect(EVIL);
    transport.refuse(RefusedReason.origin_not_allowed);
    transport.refuse(RefusedReason.embed_unavailable);
    expect(parent.sent).toEqual([
      { message: { snap4id: 'refused', v: 1, reason: 'origin_not_allowed' }, target: EVIL },
    ]);
    expect(listeners.size).toBe(0);
    expect(() => transport.accept(handlers())).toThrow(/closed/);
  });

  it.each(['null', ''])('sends nothing to the opaque origin %j', async (origin) => {
    const { transport, parent } = await connect(origin);
    transport.refuse(RefusedReason.origin_not_allowed);
    expect(parent.sent).toEqual([]);
  });

  it('does not throw when the browser rejects the target', async () => {
    const { transport, parent } = await connect('file://');
    parent.postMessage = () => {
      throw new SyntaxError('Invalid target origin');
    };
    expect(() => transport.refuse(RefusedReason.origin_not_allowed)).not.toThrow();
  });

  it('before anybody connected: sends nothing, and settles connected', async () => {
    const { window, parent } = framed();
    const transport = openWebTransport({ window });
    transport.refuse(RefusedReason.embed_unavailable);
    await expect(transport.connected).resolves.toBeNull();
    expect(parent.sent).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes an accepted bridge: nothing in, nothing out', async () => {
    const { transport, bridge, parent, deliver, on } = await accepted();
    transport.refuse(RefusedReason.verification_failed);
    parent.sent.length = 0;
    expect(bridge.available).toBe(false);
    expect(bridge.send(WebToHost.close, {})).toEqual(expect.any(String));
    deliver(hostHello);
    expect(parent.sent).toEqual([]);
    expect(on.onSent).not.toHaveBeenCalled();
    expect(on.onMessage).not.toHaveBeenCalled();
  });
});

describe('the app bridge', () => {
  it('ignores the web: no page global on accept, app payloads in createPageBridge', async () => {
    const { window } = await accepted();
    expect(window).not.toHaveProperty('Snap4IdBridge');
    const win: { Snap4IdBridge?: { receive(json: string): void } } = {};
    const on = handlers();
    createPageBridge({ window: win, ...on });
    win.Snap4IdBridge?.receive(hostHello);
    expect(on.onInvalid).toHaveBeenCalledOnce();
  });
});

describe('types', () => {
  it('follow the surface', () => {
    type WebBridge = PageBridge<'web'>;
    // Never run: these lines only have to compile, or not.
    const compiles = (web: WebBridge, app: PageBridge): void => {
      web.send('purchase.request', { jobId: ZONED, paymentRef: REF });
      web.send('hello', pageHello);
      // @ts-expect-error an app hello has no place on the web
      web.send('hello', { protocolVersion: '1.0', page: { partnerId: 'p' }, trustMode: 'verifier' });
      // @ts-expect-error not a web message
      web.send('artifact.save', { jobId: ZONED, code: 'photo' });
      app.send('artifact.save', { jobId: ZONED, code: 'photo' });
      // @ts-expect-error a store purchase needs its product and binding
      app.send('purchase.request', { jobId: ZONED, paymentRef: REF });
    };
    expect(compiles).toBeTypeOf('function');
    expectTypeOf<Parameters<PageBridgeOptions['onMessage']>[0]>().toEqualTypeOf<HostToWebMessage>();
    expectTypeOf<Parameters<PageBridgeOptions<'web'>['onMessage']>[0]>().toEqualTypeOf<HostToWebMessage<'web'>>();
  });
});
