/** The entry of `v1.js`: `window.Snap4ID` and the setup from HTML. The Snap4ID origin is the script's own. */
import { setupAuto } from './auto';
import { mountInline, openModal } from './default-entry';
import type { MountInline, OpenModal } from './internal';
import type { Handle, Options } from './types';

interface Snap4IdGlobal {
  open(options: Options): Handle;
  mount(element: HTMLElement, options: Options): Handle;
}

const global = window as Window & { Snap4ID?: Snap4IdGlobal };
// Only readable now, while the script runs for the first time. Read with the browser's own getter: an
// `<img name="currentScript">` in the page's content hides `document.currentScript` and would choose the origin.
const currentScript: unknown = Object.getOwnPropertyDescriptor(Document.prototype, 'currentScript')?.get?.call(
  document,
);
const src = currentScript instanceof HTMLScriptElement ? currentScript.src : '';

// A second copy of the script does nothing. `Snap4ID` may also be an element of the page with that id.
if (typeof global.Snap4ID?.mount !== 'function') {
  if (!src) {
    console.error('snap4id: load v1.js with <script src="…">; a copy inlined or bundled into the page does nothing');
  } else {
    const { origin } = new URL(src);
    const entry = { openModal: openModal as OpenModal, mountInline: mountInline as MountInline };
    global.Snap4ID = {
      open: (options) => entry.openModal({ ...options, origin }),
      mount: (element, options) => entry.mountInline(element, { ...options, origin }),
    };
    setupAuto(document, entry, origin);
  }
}
