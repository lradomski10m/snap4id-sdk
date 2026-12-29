import type { Failure, ViewEvents } from '../internal';
import { texts } from '../texts';

/** The script's own panel, shown when the page can't help. */
export function renderFailure(document: Document, failure: Failure, events: ViewEvents): HTMLElement {
  const t = texts(document);
  const panel = document.createElement('div');
  panel.className = 'snap4id-panel';
  panel.setAttribute('role', 'alert');
  const sentence = document.createElement('p');
  sentence.textContent = t[failure.kind];
  panel.append(sentence);
  const add = (label: string, className: string, onClick: () => void) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', onClick);
    panel.append(button);
  };
  if (failure.retry) add(t.retry, 'snap4id-button', () => events.onRetryRequested());
  add(t.close, 'snap4id-button snap4id-plain', () => events.onCloseRequested());
  return panel;
}
