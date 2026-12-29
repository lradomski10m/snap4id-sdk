import type { CreateModalView, ViewEvents } from '../internal';
import { texts } from '../texts';
import { renderFailure } from './error-panel';
import { createFrame, loadFrame } from './frame';
import { fitAboveKeyboard } from './keyboard';
import { lockScroll } from './scroll-lock';
import { adopt, MODAL_CSS } from './styles';

/** A native modal `<dialog>` in a shadow root on `<body>`: top layer, inert background, and the portal's CSS stays out. */
function openDialog(document: Document, events: ViewEvents, opener: HTMLElement | undefined) {
  const t = texts(document);
  let focused = document.activeElement as HTMLElement | null;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement as HTMLElement;
  const returnTo = opener ?? focused;

  const create = <K extends keyof HTMLElementTagNameMap>(tag: K) => document.createElement(tag);
  const host = create('div');
  const root = host.attachShadow({ mode: 'open' });
  const dialog = create('dialog');
  // Plain boxes: `<header>` and `<main>` would add a second banner and main landmark to the portal's page.
  const bar = create('div');
  const heading = create('h2');
  const close = create('button');
  const body = create('div');
  bar.className = 'bar';
  body.className = 'body';
  heading.id = 'title';
  heading.textContent = t.title;
  dialog.setAttribute('aria-labelledby', heading.id);
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label', t.close);
  bar.append(heading, close);
  dialog.append(bar, body);
  root.append(dialog);
  adopt(root, MODAL_CSS);
  (document.body ?? document.documentElement).append(host);

  let gone = false;
  const requestClose = (event?: Event) => {
    event?.preventDefault();
    if (!gone) events.onCloseRequested();
  };
  close.addEventListener('click', () => requestClose());
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    // The portal's own Esc handlers must not act on this key too.
    event.stopPropagation();
    requestClose(event);
  });
  // The browser's other ways to close a dialog, such as the Back gesture on Android.
  dialog.addEventListener('cancel', requestClose);
  dialog.addEventListener('close', () => requestClose());

  const unlock = lockScroll(document);
  // The portal may replace `<body>` and the window with it: nobody could close it then, and the scroll lock would stay.
  // Checked after the change is complete, so moving it within the page is fine.
  const watch = new MutationObserver(() => {
    if (!host.isConnected) requestClose();
  });
  watch.observe(document, { childList: true, subtree: true });
  // Below the floor there may be no `showModal`; the "too old" panel is then shown in an ordinary dialog.
  if (dialog.showModal) dialog.showModal();
  else dialog.setAttribute('open', '');
  const unfit = fitAboveKeyboard(document.defaultView as Window, dialog);
  close.focus();

  return {
    body,
    /** After the iframe was taken out, so the focus doesn't stay nowhere. */
    keepFocus() {
      if (!root.activeElement) close.focus();
    },
    remove() {
      gone = true;
      watch.disconnect();
      const samePage = host.isConnected;
      unfit();
      dialog.close?.();
      host.remove();
      unlock(samePage);
      if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
    },
  };
}

export const createModalView: CreateModalView =
  ({ document, opener }) =>
  (events) => {
    let dialog: ReturnType<typeof openDialog> | undefined;
    let frame: HTMLIFrameElement | undefined;
    let panel: HTMLElement | undefined;
    let removed = false;

    const clear = () => {
      panel?.remove();
      panel = undefined;
      return (dialog ??= openDialog(document, events, opener));
    };

    return {
      showFrame(src) {
        if (removed) return;
        const { body, keepFocus } = clear();
        frame ??= createFrame(document, texts(document).title);
        loadFrame(frame, body, src);
        keepFocus();
      },
      frameWindow: () => frame?.contentWindow ?? null,
      showFailure(failure) {
        if (removed) return;
        const { body } = clear();
        frame?.remove();
        frame = undefined;
        panel = renderFailure(document, failure, events);
        body.append(panel);
        panel.querySelector('button')?.focus();
      },
      remove() {
        if (removed) return;
        removed = true;
        frame?.remove();
        dialog?.remove();
        dialog = frame = panel = undefined;
      },
    };
  };
