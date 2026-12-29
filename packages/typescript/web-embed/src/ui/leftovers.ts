import { ALLOW } from './frame';

/** On what the script adds to the portal's elements, except the iframe: its attributes are the contract's. */
const OWN = 'data-snap4id-own';
const inUse = new WeakSet<Element>();

/** Every node put straight into a portal's element goes through here. */
export function own<E extends Element>(element: E): E {
  if (element.tagName !== 'IFRAME') element.setAttribute(OWN, '');
  inUse.add(element);
  return element;
}

/** Page caches (Turbo, htmx) put the page back with dead copies of what we had added. The portal's own content stays. */
export function removeCopies(parent: Element): void {
  for (const child of [...parent.children]) {
    if (!inUse.has(child) && (child.hasAttribute(OWN) || child.getAttribute('allow') === ALLOW)) child.remove();
  }
}
