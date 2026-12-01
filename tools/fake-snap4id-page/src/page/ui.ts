/** The fake page's DOM: plain elements with stable ids and visible labels (Maestro taps by text or id). */
export const Ids = {
  noHost: 'no-host',
  unavailable: 'unavailable',
  consent: 'consent',
  hostOverrides: 'host-overrides',
  price: 'price',
  controls: 'controls',
  status: 'status',
  jobId: 'job-id',
  photoInput: 'photo-input',
  create: 'btn-create',
  process: 'btn-process',
  purchase: 'btn-purchase',
  complete: 'btn-complete',
  completeAgain: 'btn-complete-again',
  save: 'btn-save',
  share: 'btn-share',
  stepCapture: 'btn-step-capture',
  stepProcessing: 'btn-step-processing',
  stepPayment: 'btn-step-payment',
  stepDone: 'btn-step-done',
  canGoBack: 'chk-can-go-back',
  close: 'btn-close',
  fatal: 'btn-fatal',
  nonFatal: 'btn-nonfatal',
  done: 'done',
  files: 'files',
  backToApp: 'btn-back-to-app',
  messages: 'messages',
} as const;

export const Labels = {
  noHost: 'Open this in the app',
  unavailable: 'This page is not available for this app',
  create: 'Create job',
  process: 'Process',
  purchase: 'Request purchase',
  complete: 'Complete',
  completeAgain: 'Send completion again',
  save: 'Save',
  share: 'Share',
  canGoBack: 'Can go back',
  close: 'Close',
  fatal: 'Fatal error',
  nonFatal: 'Non-fatal error',
  backToApp: 'Back to app',
  photo: 'Photo',
} as const;

export interface Ui {
  root: HTMLElement;
  el<T extends HTMLElement = HTMLElement>(id: string): T;
  setStatus(text: string): void;
  setJobId(jobId: string | null): void;
  showNoHost(): void;
  showUnavailable(): void;
  setConsent(text: string): void;
  /** The host's `hello.theme` / `hello.copy`, echoed as text (never markup). */
  setHostOverrides(text: string): void;
  /** The store price the host returned for the product (the price result), as text. */
  setPrice(text: string): void;
  logMessage(direction: 'in' | 'out', type: string, payload: unknown): void;
  /** Replace the done area. Items are `{filename, url}` links; `image` shows one picture. */
  renderDone(parts: { files?: { filename: string; url: string }[]; image?: string; backToApp: boolean }): void;
}

const PAYLOAD_PREVIEW_CHARS = 120;

export function buildUi(doc: Document): Ui {
  const root = doc.getElementById('app') ?? doc.body;
  root.textContent = '';

  const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Partial<HTMLElementTagNameMap[K]> & { id?: string } = {},
    ...children: (Node | string)[]
  ): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    Object.assign(node, props);
    node.append(...children);
    return node;
  };
  const button = (id: string, label: string): HTMLButtonElement => {
    const node = make('button', { id, type: 'button', textContent: label });
    node.setAttribute('aria-label', label);
    return node;
  };

  const status = make('p', { id: Ids.status, textContent: 'Starting…' });
  status.setAttribute('role', 'status');
  const jobId = make('p', { id: Ids.jobId, textContent: 'No job yet' });

  const photoInput = make('input', { id: Ids.photoInput, type: 'file', accept: 'image/*' });
  photoInput.setAttribute('aria-label', Labels.photo);
  const photoLabel = make('label', { htmlFor: Ids.photoInput, textContent: Labels.photo });

  const canGoBack = make('input', { id: Ids.canGoBack, type: 'checkbox' });
  canGoBack.setAttribute('aria-label', Labels.canGoBack);
  const canGoBackLabel = make('label', { htmlFor: Ids.canGoBack }, canGoBack, ` ${Labels.canGoBack}`);

  const controls = make(
    'div',
    { id: Ids.controls },
    make('div', {}, photoLabel, ' ', photoInput),
    make('div', { className: 'row' }, button(Ids.create, Labels.create), button(Ids.process, Labels.process)),
    make('div', { className: 'row' }, button(Ids.purchase, Labels.purchase), button(Ids.complete, Labels.complete)),
    make('div', { className: 'row' }, button(Ids.completeAgain, Labels.completeAgain)),
    make('div', { className: 'row' }, button(Ids.save, Labels.save), button(Ids.share, Labels.share)),
    make(
      'div',
      { className: 'row' },
      button(Ids.stepCapture, 'Step changed: capture'),
      button(Ids.stepProcessing, 'Step changed: processing'),
      button(Ids.stepPayment, 'Step changed: payment'),
      button(Ids.stepDone, 'Step changed: done'),
    ),
    make('div', {}, canGoBackLabel),
    make(
      'div',
      { className: 'row' },
      button(Ids.close, Labels.close),
      button(Ids.fatal, Labels.fatal),
      button(Ids.nonFatal, Labels.nonFatal),
    ),
  );

  const noHost = make('p', { id: Ids.noHost, textContent: Labels.noHost, hidden: true });
  const unavailable = make('p', { id: Ids.unavailable, textContent: Labels.unavailable, hidden: true });
  const consent = make('p', { id: Ids.consent, textContent: '' });
  const hostOverrides = make('p', { id: Ids.hostOverrides, textContent: '' });
  const price = make('p', { id: Ids.price, textContent: '' });
  const done = make('section', { id: Ids.done, hidden: true });
  const messages = make('ul', { id: Ids.messages });
  root.append(
    make('h1', { textContent: 'Fake Snap4ID page' }),
    status,
    jobId,
    noHost,
    unavailable,
    consent,
    hostOverrides,
    price,
    controls,
    done,
    make('h2', { textContent: 'Messages' }),
    messages,
  );

  const el = <T extends HTMLElement = HTMLElement>(id: string): T => {
    const node = doc.getElementById(id);
    if (!node) throw new Error(`missing element #${id}`);
    return node as T;
  };

  return {
    root,
    el,
    setStatus: (text) => {
      status.textContent = text;
    },
    setJobId: (id) => {
      jobId.textContent = id ? `Job ${id}` : 'No job yet';
    },
    showNoHost: () => {
      noHost.hidden = false;
      controls.hidden = true;
      status.textContent = Labels.noHost;
    },
    showUnavailable: () => {
      unavailable.hidden = false;
      controls.hidden = true;
      status.textContent = Labels.unavailable;
    },
    setConsent: (text) => {
      consent.textContent = text;
    },
    setHostOverrides: (text) => {
      hostOverrides.textContent = text;
    },
    setPrice: (text) => {
      price.textContent = text;
    },
    logMessage: (direction, type, payload) => {
      const text = JSON.stringify(payload) ?? '';
      const short = text.length > PAYLOAD_PREVIEW_CHARS ? `${text.slice(0, PAYLOAD_PREVIEW_CHARS)}…` : text;
      const item = make('li', { textContent: `${direction === 'in' ? 'IN' : 'OUT'} ${type} ${short}` });
      item.dataset.direction = direction;
      item.dataset.type = type;
      messages.prepend(item);
    },
    renderDone: ({ files, image, backToApp }) => {
      done.textContent = '';
      done.hidden = false;
      done.append(make('h2', { textContent: 'Done' }));
      if (image) done.append(make('img', { src: image, alt: 'Your photo', width: 160 }));
      if (files) {
        const list = make('ul', { id: Ids.files });
        for (const file of files) {
          list.append(
            make('li', {}, make('a', { href: file.url, textContent: file.filename, download: file.filename })),
          );
        }
        done.append(list);
      }
      if (backToApp) done.append(button(Ids.backToApp, Labels.backToApp));
    },
  };
}
