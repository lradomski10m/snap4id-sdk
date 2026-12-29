/**
 * The host's end of the bridge on a partner's website: what the script (`web-embed`) runs in the partner's page. No Zod
 * and no other third-party code; messages from the page are validated with the generated schemas.
 */
import { buildEnvelope, parseEnvelope, type ParseFailure } from './envelope';
import { WEB_SCHEMAS } from './generated/web-schemas';
import type { HostToWebPayload, HostToWebType, WebToHostMessage } from './messages';
import { connectFrame, FrameType, parseFrame, type RefusedReason } from './web/frames';
import { checkAgainst, type WebSchema } from './web/validate';

export * from './constants';
export * from './error-codes';
export { ParseFailureKind, type ParseFailure } from './envelope';
export { isJobId } from './job-id';
export * from './web/frames';
export * from './web/script-errors';
export * from './web/timeouts';
export type { Artifact, HostCopy, HostCopyId, HostTheme } from './web/types';

/** A message from the page. */
export type PageMessage = WebToHostMessage<'web'>;

/** The part of a browser window the host uses. */
interface HostWindow {
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}

export interface WebHostOptions {
  /** The partner page's window. */
  window: object;
  /** The iframe's current window; read on every message, because the browser may have recreated the iframe. */
  frame: () => Window | null;
  /** The Snap4ID origin: the only one this end talks to. */
  pageOrigin: string;
  /**
   * The page listens; `connect` has just been sent. Called for every load of the page in the iframe, so also in the
   * middle of a session: the handshake starts again each time.
   */
  onReady(): void;
  onRefused(reason: RefusedReason): void;
  onMessage(message: PageMessage): void;
  /** Not a valid message. `failure.replyExpected`: the page waits for an `error` with `replyTo`. */
  onInvalid(failure: ParseFailure, raw: string): void;
}

export interface WebHost {
  /** Sends to the page and returns the message id. Sends nothing without an iframe, or after `dispose`. */
  send<T extends HostToWebType<'web'>>(
    type: T,
    payload: HostToWebPayload<T, 'web'>,
    options?: { replyTo?: string | undefined },
  ): string;
  /** Stops listening and sending, for good. */
  dispose(): void;
}

const checkEnvelope = checkAgainst(WEB_SCHEMAS.envelope);
const payloadSchemas: Readonly<Record<string, WebSchema>> = WEB_SCHEMAS.payloads;

/** Parse a message of the page. Never throws. The script's counterpart of `parseWebToHost(raw, Surface.web)`. */
export function parsePageMessage(raw: unknown) {
  return parseEnvelope<PageMessage>(raw, checkEnvelope, (type) =>
    Object.hasOwn(payloadSchemas, type) ? checkAgainst(payloadSchemas[type] as WebSchema) : null,
  );
}

/** Listens at once. Throws when `pageOrigin` is not an exact origin, so nothing is ever sent to `*`. */
export function createWebHost(options: WebHostOptions): WebHost {
  const { frame, pageOrigin } = options;
  if (new URL(pageOrigin).origin !== pageOrigin) throw new Error(`not an origin: ${pageOrigin}`);
  const win = options.window as HostWindow;
  let disposed = false;

  const post = (message: unknown): void => {
    if (!disposed) frame()?.postMessage(message, pageOrigin);
  };

  const onMessage = (event: MessageEvent): void => {
    const source = frame();
    if (source === null || event.source !== source || event.origin !== pageOrigin) return;
    if (typeof event.data === 'string') {
      const result = parsePageMessage(event.data);
      if (result.ok) options.onMessage(result.message);
      else options.onInvalid(result, event.data);
      return;
    }
    const received = parseFrame(event.data);
    if (received?.snap4id === FrameType.ready) {
      post(connectFrame());
      options.onReady();
    } else if (received?.snap4id === FrameType.refused) {
      options.onRefused(received.reason);
    }
  };
  win.addEventListener('message', onMessage);

  return {
    send(type, payload, { replyTo } = {}) {
      const message = buildEnvelope(type, payload, { replyTo });
      post(JSON.stringify(message));
      return message.id;
    },
    dispose() {
      disposed = true;
      win.removeEventListener('message', onMessage);
    },
  };
}
