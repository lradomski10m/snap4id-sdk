/** `open` and `mount` on top of sessions; `default-entry.ts` gives them the real UI. */
import { startSession } from './controller';
import type {
  CreateInlineView,
  CreateModalView,
  HiddenOptions,
  MountInline,
  OpenModal,
  RenderStartButton,
} from './internal';
import { checkOptions } from './options';
import { openKey, remember } from './resume';
import type { Handle } from './types';

export interface Ui {
  createModalView: CreateModalView;
  createInlineView: CreateInlineView;
  renderStartButton: RenderStartButton;
}

export function createEntry(ui: Ui): { openModal: OpenModal; mountInline: MountInline } {
  let modal: Handle | undefined;
  let replacing = false;

  const openModal: OpenModal = (options, { element, opener } = {}) => {
    const { origin, unlockUrl } = checkOptions(options);
    // An `onClose` that opens again, called because another `open` takes over: that other one wins.
    if (replacing) throw new Error('Snap4ID: another window is being opened');
    replacing = true;
    try {
      modal?.close();
    } finally {
      replacing = false;
    }
    return (modal = startSession({
      options,
      display: 'modal',
      origin,
      createView: ui.createModalView({ document, ...(opener && { opener }) }),
      resumeKey: element ?? openKey(options.partnerId, unlockUrl, (options as HiddenOptions).owner ?? options.unlock),
      ...(element && { eventTarget: element }),
    }));
  };

  const mountInline: MountInline = (element, options, extras = {}) => {
    const { origin } = checkOptions(options);
    let { consent } = options;
    let session: Handle | undefined;
    let button: { remove(): void } | undefined;
    let destroyed = false;

    const start = (): void => {
      button?.remove();
      session = startSession({
        options: { ...options, ...(consent && { consent }) },
        display: 'inline',
        origin,
        createView: ui.createInlineView({ element }),
        resumeKey: element,
        eventTarget: element,
        onEnd() {
          if (destroyed) return;
          const label = extras.label ?? (options as HiddenOptions).label;
          button = ui.renderStartButton({ element, ...(label !== undefined && { label }), onStart: start });
        },
      });
    };
    start();

    return {
      close: () => session?.close(),
      destroy() {
        if (destroyed) return;
        destroyed = true;
        session?.destroy();
        button?.remove();
        remember(element, undefined);
      },
      setConsent(next) {
        // Also while only the start button shows: the next session must know.
        consent = next;
        session?.setConsent(next);
      },
    };
  };

  return { openModal, mountInline };
}
