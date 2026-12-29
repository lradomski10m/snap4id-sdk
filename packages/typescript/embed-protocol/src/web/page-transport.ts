/**
 * The page's end of the bridge when it runs in an iframe on a partner's website.
 *
 * `openWebTransport` listens, tells the parent it is there (`ready`), and learns the parent's origin from the answer
 * (`connect`). Nothing else is received or sent until the page has checked that origin (`checkParentOrigin`) and called
 * `accept`, which pins it, or `refuse`.
 */
import { Surface } from '../constants';
import { createWebToHost, parseHostToWeb } from '../messages';
import type { PageBridge, PageBridgeOptions } from '../page-client';
import { FrameType, parseFrame, readyFrame, refusedFrame, type RefusedReason } from './frames';
import { CONNECT_TIMEOUT_MS } from './timeouts';

/** The part of a browser window the transport uses. */
interface FramedWindow {
  readonly parent: { postMessage(message: unknown, targetOrigin: string): void };
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}

export interface WebTransport {
  /** The origin that sent `connect`, or null after the connect timeout. Settles once; never rejects. */
  readonly connected: Promise<string | null>;
  /**
   * Pins the origin; call it after the gate passed. Once only. Throws before `connected` has given an origin, after
   * `refuse`, and for an opaque origin (`"null"`), which could never be sent to.
   */
  accept(options: Omit<PageBridgeOptions<'web'>, 'window'>): PageBridge<'web'>;
  /**
   * Sends `refused` and closes the transport for this load. Never throws; sends nothing to a `"null"` origin, or when no
   * one connected. A bridge that was accepted before is no longer `available`.
   */
  refuse(reason: RefusedReason): void;
}

export interface WebTransportOptions {
  /** The page's window (a fake in tests). */
  window: object;
  /** Default `CONNECT_TIMEOUT_MS`. */
  connectTimeoutMs?: number;
}

const isOpaque = (origin: string): boolean => origin === '' || origin === 'null';

type State =
  | { name: 'waiting' }
  | { name: 'connected'; origin: string }
  | { name: 'accepted'; origin: string; options: Omit<PageBridgeOptions<'web'>, 'window'> }
  | { name: 'closed' };

export function openWebTransport({ window, connectTimeoutMs = CONNECT_TIMEOUT_MS }: WebTransportOptions): WebTransport {
  const win = window as FramedWindow;
  const parent = win.parent;
  let state: State = { name: 'waiting' };
  let settle: (origin: string | null) => void = () => undefined;
  const connected = new Promise<string | null>((resolve) => {
    settle = resolve;
  });

  const close = (): void => {
    state = { name: 'closed' };
    clearTimeout(timer);
    win.removeEventListener('message', onMessage);
    settle(null);
  };

  function onMessage(event: MessageEvent): void {
    if (event.source !== (parent as unknown)) return;
    if (state.name === 'waiting') {
      if (parseFrame(event.data)?.snap4id !== FrameType.connect) return;
      state = { name: 'connected', origin: event.origin };
      clearTimeout(timer);
      settle(event.origin);
    } else if (state.name === 'accepted' && event.origin === state.origin && typeof event.data === 'string') {
      const result = parseHostToWeb(event.data, Surface.web);
      if (result.ok) state.options.onMessage(result.message);
      else state.options.onInvalid?.(result, event.data);
    }
  }

  const timer = setTimeout(close, connectTimeoutMs);
  if ((parent as unknown) === window) {
    // Not in an iframe: nobody to talk to, and `ready` would only reach ourselves.
    close();
  } else {
    win.addEventListener('message', onMessage);
    parent.postMessage(readyFrame(), '*');
  }

  return {
    connected,

    accept(options) {
      if (state.name !== 'connected') throw new Error(`cannot accept: the web transport is ${state.name}`);
      const { origin } = state;
      if (isOpaque(origin)) throw new Error('cannot accept an opaque origin');
      const accepted: State = { name: 'accepted', origin, options };
      state = accepted;
      return {
        get available() {
          return state === accepted;
        },
        send(type, payload, sendOptions) {
          const message = createWebToHost(type, payload, { ...sendOptions, surface: Surface.web });
          if (state === accepted) {
            const json = JSON.stringify(message);
            parent.postMessage(json, origin);
            options.onSent?.(json);
          }
          return message.id;
        },
      };
    },

    refuse(reason) {
      if (state.name === 'connected' || state.name === 'accepted') {
        const { origin } = state;
        try {
          if (!isOpaque(origin)) parent.postMessage(refusedFrame(reason), origin);
        } catch {
          // An origin the browser does not take as a target (`file://` in some). The page still shows its screen.
        }
      }
      close();
    },
  };
}
