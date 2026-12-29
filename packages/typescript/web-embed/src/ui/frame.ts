export const ALLOW = 'camera; payment *; clipboard-write; web-share; screen-wake-lock; fullscreen';

/** The iframe, with exactly the attributes of the contract (§2). */
export function createFrame(document: Document, title: string): HTMLIFrameElement {
  const frame = document.createElement('iframe');
  frame.setAttribute('allow', ALLOW);
  frame.setAttribute('referrerpolicy', 'strict-origin');
  frame.title = title;
  return frame;
}

/**
 * Loads `src`, also when it is the address already there. The iframe is taken out first: changing the address of an
 * iframe in place adds an entry to the portal's history, and then "Back" would walk through it.
 */
export function loadFrame(frame: HTMLIFrameElement, parent: Element, src: string): void {
  frame.remove();
  frame.src = src;
  parent.append(frame);
}
