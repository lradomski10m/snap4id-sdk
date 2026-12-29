import type { RenderStartButton } from '../internal';
import { texts } from '../texts';
import { own, removeCopies } from './leftovers';
import { adopt, PAGE_CSS } from './styles';

export const renderStartButton: RenderStartButton = ({ element, label, onStart }) => {
  const document = element.ownerDocument;
  const button = own(document.createElement('button'));
  button.type = 'button';
  button.className = 'snap4id-button';
  button.textContent = label || texts(document).button;
  button.addEventListener('click', () => {
    // Safari doesn't focus a clicked button; the modal gives the focus back to the focused element.
    button.focus({ preventScroll: true });
    onStart();
  });
  removeCopies(element);
  element.append(button);
  adopt(element.getRootNode(), PAGE_CSS);
  return {
    remove: () => button.remove(),
    restore() {
      if (!button.isConnected) element.append(button);
    },
  };
};
