import type { CreateInlineView } from '../internal';
import { texts } from '../texts';
import { renderFailure } from './error-panel';
import { createFrame, loadFrame } from './frame';
import { own, removeCopies } from './leftovers';
import { adopt, PAGE_CSS } from './styles';

const MARK = 'data-snap4id-inline';
const MIN_HEIGHT = 600;

/** The iframe straight in the element, without a shadow root, so the portal can style it. No focus trap, no Esc. */
export const createInlineView: CreateInlineView =
  ({ element }) =>
  (events) => {
    const document = element.ownerDocument;
    let frame: HTMLIFrameElement | undefined;
    let panel: HTMLElement | undefined;
    let removed = false;
    let warned = false;
    removeCopies(element);

    const prepare = () => {
      element.setAttribute(MARK, '');
      adopt(element.getRootNode(), PAGE_CSS);
      panel?.remove();
      panel = undefined;
    };

    return {
      showFrame(src) {
        if (removed) return;
        prepare();
        frame ??= own(createFrame(document, texts(document).title));
        loadFrame(frame, element, src);
        const height = frame.offsetHeight;
        if (!warned && height > 0 && height < MIN_HEIGHT) {
          warned = true;
          console.warn(`snap4id: the iframe is ${height}px high; give it at least ${MIN_HEIGHT}px`, element);
        }
      },
      frameWindow: () => frame?.contentWindow ?? null,
      showFailure(failure) {
        if (removed) return;
        const hadFocus = frame !== undefined && document.activeElement === frame;
        prepare();
        frame?.remove();
        frame = undefined;
        panel = own(renderFailure(document, failure, events));
        element.append(panel);
        if (hadFocus) panel.querySelector('button')?.focus({ preventScroll: true });
      },
      remove() {
        if (removed) return;
        removed = true;
        frame?.remove();
        panel?.remove();
        frame = panel = undefined;
        element.removeAttribute(MARK);
      },
    };
  };
