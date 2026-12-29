/**
 * `open` and `mount` with the real views: one instance per page, so there is one modal at a time. For `index.ts`,
 * `browser.ts` and its setup from HTML; the package doesn't export it.
 */
import { createEntry } from './entry';
import { renderStartButton } from './ui/button';
import { createInlineView } from './ui/inline';
import { createModalView } from './ui/modal';

export const { openModal, mountInline } = /* @__PURE__ */ createEntry({
  createModalView,
  createInlineView,
  renderStartButton,
});
