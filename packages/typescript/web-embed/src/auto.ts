/** Setup from `data-snap4id` attributes (spec 4.5), for the elements there now and those added later. */
import type { MountInline, OpenModal } from './internal';
import type { Display, Handle, Options } from './types';
import { renderStartButton } from './ui/button';

export interface Entry {
  openModal: OpenModal;
  mountInline: MountInline;
}

const SELECTOR = '[data-snap4id]';

function report(element: Element, problem: string): void {
  console.error(`snap4id: ${problem}`, element);
}

/** The attributes as they are now, or null after saying what is wrong with them. */
function read(element: HTMLElement, origin: string): { display: Display; options: Options } | null {
  const partnerId = element.getAttribute('data-snap4id')?.trim();
  if (!partnerId) {
    report(element, 'data-snap4id needs a partner id');
    return null;
  }
  const display = element.getAttribute('data-display') || 'modal';
  if (display !== 'modal' && display !== 'inline') {
    report(element, `data-display must be "modal" or "inline", not "${display}"`);
    return null;
  }
  if (display === 'inline' && element.tagName === 'BUTTON') {
    report(element, 'data-display="inline" needs an element that can hold the page, such as a <div>, not a <button>');
    return null;
  }
  const options: Options = { partnerId, origin };
  const unlockUrl = element.getAttribute('data-unlock-url');
  if (unlockUrl) options.unlockUrl = unlockUrl;
  const jobId = element.getAttribute('data-job-id');
  if (jobId) options.jobId = jobId;
  return { display, options };
}

/** A wrong value that only the session can tell, such as a bad unlock URL. */
function guard(element: HTMLElement, start: () => Handle): Handle | undefined {
  try {
    return start();
  } catch (error) {
    report(element, `check data-unlock-url and data-job-id: ${(error as Error).message}`);
    return undefined;
  }
}

interface Active {
  undo(): void;
  /** Puts our button back if it was taken out. */
  restore?(): void;
}

/** Sets one element up. */
function setUp(element: HTMLElement, entry: Entry, origin: string): Active | undefined {
  const config = read(element, origin);
  if (!config) return undefined;
  const label = element.getAttribute('data-label');
  let handle: Handle | undefined;

  if (config.display === 'inline') {
    handle = guard(element, () => entry.mountInline(element, config.options, label ? { label } : {}));
    return { undo: () => handle?.destroy() };
  }

  // Read again at each press: a portal may have changed the attributes since.
  const open = (opener?: HTMLElement) => {
    const now = read(element, origin);
    if (now)
      handle = guard(element, () => entry.openModal(now.options, opener ? { element, opener } : { element })) ?? handle;
  };

  if (element.tagName === 'BUTTON') {
    const onClick = (event: Event) => {
      // Inside a form the button would otherwise submit it and leave the page.
      event.preventDefault();
      element.focus({ preventScroll: true });
      open(element);
    };
    element.addEventListener('click', onClick);
    return {
      undo() {
        element.removeEventListener('click', onClick);
        handle?.destroy();
      },
    };
  }

  const button = renderStartButton({ element, ...(label ? { label } : {}), onStart: () => open() });
  return {
    undo() {
      button.remove();
      handle?.destroy();
    },
    restore: () => button.restore(),
  };
}

export function setupAuto(document: Document, entry: Entry, origin: string): void {
  const active = new Map<Node, Active>();

  const add = (element: HTMLElement) => {
    if (active.has(element) || !element.isConnected) return;
    const set = setUp(element, entry, origin);
    if (set) active.set(element, set);
  };

  const scan = (node: Node) => {
    if (node.nodeType !== 1) return;
    const element = node as HTMLElement;
    if (element.matches(SELECTOR)) add(element);
    element.querySelectorAll<HTMLElement>(SELECTOR).forEach(add);
  };

  // A moved element is removed and added in one go: only what is still out after a microtask is gone.
  const sweep = () => {
    for (const [element, { undo }] of active) {
      if (element.isConnected) continue;
      active.delete(element);
      undo();
    }
  };

  const Observer = (document.defaultView as Window & typeof globalThis).MutationObserver;
  new Observer((records) => {
    for (const record of records) record.addedNodes.forEach(scan);
    const removals = records.filter((record) => record.removedNodes.length);
    if (removals.length) queueMicrotask(sweep);
    // A morphing update (Turbo, htmx) takes out what the server's HTML doesn't have, our button too. When the portal puts
    // something else there instead, that is what it wants.
    for (const { target } of removals) {
      if (!records.some((record) => record.target === target && record.addedNodes.length))
        active.get(target)?.restore?.();
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  scan(document.documentElement);
}
