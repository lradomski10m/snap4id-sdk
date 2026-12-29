/**
 * Stands in for the session side of the seam (`src/default-entry.ts`), with the real views: enough of it to drive the UI in a
 * browser. What the view reports and what would reach the partner goes to `window.__log`.
 */
import type { MountInline, OpenModal, SessionView } from '../../src/internal';
import type { Handle, Options } from '../../src/types';
import { renderStartButton } from '../../src/ui/button';
import { createInlineView } from '../../src/ui/inline';
import { createModalView } from '../../src/ui/modal';

export interface FakeSession {
  view: SessionView;
  options: Options;
  src: string;
}
export type TestWindow = Window & { __log: string[]; __sessions: FakeSession[] };

const w = window as unknown as TestWindow;
w.__log ??= [];
w.__sessions ??= [];

const address = (o: Options) => `${o.origin}/embed/${o.partnerId}${o.jobId ? `/job/${o.jobId}` : ''}`;

function check(options: Options) {
  if (options.unlockUrl?.startsWith('ftp:')) throw new Error('unlockUrl must be same-origin or https');
}

function start(options: Options, createView: ReturnType<typeof createModalView>, onEnd: () => void): Handle {
  let over = false;
  const end = (what: string) => {
    if (over) return;
    over = true;
    view.remove();
    w.__log.push(`${what} ${options.partnerId}`);
    onEnd();
  };
  const view = createView({
    onCloseRequested: () => {
      w.__log.push(`closeRequested ${options.partnerId}`);
      end('closed');
    },
    onRetryRequested: () => {
      w.__log.push(`retry ${options.partnerId}`);
      view.showFrame(address(options));
    },
  });
  w.__sessions.push({ view, options, src: address(options) });
  view.showFrame(address(options));
  return { close: () => end('closed'), destroy: () => end('destroyed'), setConsent: () => {} };
}

let openHandle: Handle | undefined;

export const openModal: OpenModal = (options, extras) => {
  check(options);
  openHandle?.close();
  const context = { document, ...(extras?.opener ? { opener: extras.opener } : {}) };
  openHandle = start(options, createModalView(context), () => {});
  return openHandle;
};

export const mountInline: MountInline = (element, options, extras) => {
  check(options);
  let session: Handle | undefined;
  let button: { remove(): void } | undefined;
  let gone = false;
  const begin = () => {
    button?.remove();
    if (gone) return;
    session = start(options, createInlineView({ element }), () => {
      if (!gone) button = renderStartButton({ element, ...extras, onStart: begin });
    });
  };
  queueMicrotask(begin);
  return {
    close: () => session?.close(),
    destroy() {
      gone = true;
      button?.remove();
      session?.destroy();
    },
    setConsent: () => {},
  };
};
