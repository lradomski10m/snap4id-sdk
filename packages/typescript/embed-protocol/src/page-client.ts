import {
  createWebToHost,
  parseHostToWeb,
  type CreateOptions,
  type HostToWebMessage,
  type ParseFailure,
  type WebToHostPayload,
  type WebToHostType,
} from './messages';
import { PAGE_GLOBAL, SHIM_GLOBAL } from './shim';

interface ShimWindow {
  [SHIM_GLOBAL]?: { postMessage(json: string): void; ready(): void };
  [PAGE_GLOBAL]?: { receive(json: string): void };
}

export interface PageBridge {
  /** False when no host injected the shim (the page was opened in a plain browser). */
  readonly available: boolean;
  send<T extends WebToHostType>(type: T, payload: WebToHostPayload<T>, options?: CreateOptions): string;
}

export interface PageBridgeOptions {
  window: object;
  onMessage(message: HostToWebMessage): void;
  /** Receives the full parse failure (`kind`, `replyExpected`, `id`) so the page can answer `invalid_message` / `unsupported_protocol`. */
  onInvalid?(failure: ParseFailure, raw: string): void;
  onSent?(json: string): void;
}

/** How long a page waits for the host shim before concluding "no host" (`waitForHost`). */
export const HOST_WAIT_GRACE_MS = 1500;
/** How often `waitForHost` looks for the shim. */
export const HOST_WAIT_POLL_MS = 25;

export interface WaitForHostOptions {
  /** Default `HOST_WAIT_GRACE_MS`. */
  graceMs?: number;
  /** Default `HOST_WAIT_POLL_MS`. */
  pollMs?: number;
}

/** The host shim (`window.Snap4IdHost`) is present now. */
export function hostPresent(window: object): boolean {
  return (window as ShimWindow)[SHIM_GLOBAL] !== undefined;
}

/**
 * Resolves true as soon as the host shim is present, false after `graceMs` without it. Call it before
 * `createPageBridge`, which reads the shim once: a host may inject the shim a moment after the page's first script
 * (react-native-webview on Android without document-start injection evaluates it from `onPageStarted`), so a page
 * must not conclude "no host" on a single synchronous check. Resolves synchronously-fast (next microtask) when the
 * shim is already there, so a page inside a host never waits.
 */
export function waitForHost(window: object, options: WaitForHostOptions = {}): Promise<boolean> {
  if (hostPresent(window)) return Promise.resolve(true);
  const graceMs = options.graceMs ?? HOST_WAIT_GRACE_MS;
  const pollMs = options.pollMs ?? HOST_WAIT_POLL_MS;
  return new Promise<boolean>((resolve) => {
    const started = Date.now();
    const poll = () => {
      if (hostPresent(window)) resolve(true);
      else if (Date.now() - started >= graceMs) resolve(false);
      else setTimeout(poll, pollMs);
    };
    setTimeout(poll, pollMs);
  });
}

/** The page side of the bridge: what Snap4ID's embed mode (and the fake page) runs inside the host's WebView. */
export function createPageBridge(options: PageBridgeOptions): PageBridge {
  const win = options.window as ShimWindow;
  const host = win[SHIM_GLOBAL];
  win[PAGE_GLOBAL] = {
    receive(json: string) {
      const result = parseHostToWeb(json);
      if (result.ok) options.onMessage(result.message);
      else options.onInvalid?.(result, json);
    },
  };
  host?.ready();
  return {
    available: host !== undefined,
    send(type, payload, sendOptions) {
      const message = createWebToHost(type, payload, sendOptions);
      const json = JSON.stringify(message);
      host?.postMessage(json);
      options.onSent?.(json);
      return message.id;
    },
  };
}
