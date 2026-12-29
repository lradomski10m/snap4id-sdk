import { WebPayment } from '@snap4id-sdk/embed-protocol';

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
  // On a website only.
  page: 'page',
  refused: 'refused',
  tryAgain: 'btn-try-again',
  payTest: 'btn-pay',
  payDeclined: 'btn-pay-declined',
  checkCamera: 'btn-check-camera',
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
  connecting: 'Connecting…',
  siteNotAllowed: 'This site is not allowed to use Snap4ID',
  unavailableOnSite: 'This page is not available on this site',
  notVerified: 'We couldn’t verify your browser',
  tryAgain: 'Try again',
  payTest: 'Pay (test)',
  payDeclined: 'Pay, declined (test)',
  checkCamera: 'Check camera',
  backToSite: 'Back to the site',
} as const;

/** Where the page runs: in a host app's WebView, or in an iframe on a website. */
export type UiSurface = 'app' | 'web';

export interface Ui {
  root: HTMLElement;
  el<T extends HTMLElement = HTMLElement>(id: string): T;
  setStatus(text: string): void;
  setJobId(jobId: string | null): void;
  showNoHost(): void;
  showUnavailable(): void;
  /** Website: the origin gate passed, so show the page, with the controls of the partner's payment mode. */
  showPage(payment: WebPayment): void;
  /** Website: the page stays closed for this load; only the reason shows. */
  showRefused(text: string): void;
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

export function buildUi(doc: Document, surface: UiSurface = 'app'): Ui {
  const web = surface === 'web';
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

  const status = make('p', { id: Ids.status, textContent: web ? Labels.connecting : 'Starting…' });
  status.setAttribute('role', 'status');
  const jobId = make('p', { id: Ids.jobId, textContent: 'No job yet' });

  const photoInput = make('input', { id: Ids.photoInput, type: 'file', accept: 'image/*' });
  photoInput.setAttribute('aria-label', Labels.photo);
  const photoLabel = make('label', { htmlFor: Ids.photoInput, textContent: Labels.photo });

  const canGoBack = make('input', { id: Ids.canGoBack, type: 'checkbox' });
  canGoBack.setAttribute('aria-label', Labels.canGoBack);
  const canGoBackLabel = make('label', { htmlFor: Ids.canGoBack }, canGoBack, ` ${Labels.canGoBack}`);

  const rowOf = (...children: Node[]) => make('div', { className: 'row' }, ...children);
  const purchase = button(Ids.purchase, Labels.purchase);
  const payTest = button(Ids.payTest, Labels.payTest);
  const payDeclined = button(Ids.payDeclined, Labels.payDeclined);
  // The app has a store purchase and the device's own save and share; a website has neither.
  const payRow = web
    ? [rowOf(purchase, payTest, payDeclined, button(Ids.complete, Labels.complete))]
    : [rowOf(purchase, button(Ids.complete, Labels.complete))];
  const deviceRow = web
    ? rowOf(button(Ids.checkCamera, Labels.checkCamera))
    : rowOf(button(Ids.save, Labels.save), button(Ids.share, Labels.share));

  const controls = make(
    'div',
    { id: Ids.controls },
    make('div', {}, photoLabel, ' ', photoInput),
    rowOf(button(Ids.create, Labels.create), button(Ids.process, Labels.process)),
    ...payRow,
    rowOf(button(Ids.completeAgain, Labels.completeAgain)),
    deviceRow,
    rowOf(
      button(Ids.stepCapture, 'Step changed: capture'),
      button(Ids.stepProcessing, 'Step changed: processing'),
      button(Ids.stepPayment, 'Step changed: payment'),
      button(Ids.stepDone, 'Step changed: done'),
    ),
    make('div', {}, canGoBackLabel),
    rowOf(button(Ids.close, Labels.close), button(Ids.fatal, Labels.fatal), button(Ids.nonFatal, Labels.nonFatal)),
  );

  const noHost = make('p', { id: Ids.noHost, textContent: Labels.noHost, hidden: true });
  const unavailable = make('p', { id: Ids.unavailable, textContent: Labels.unavailable, hidden: true });
  const consent = make('p', { id: Ids.consent, textContent: '' });
  const hostOverrides = make('p', { id: Ids.hostOverrides, textContent: '' });
  const price = make('p', { id: Ids.price, textContent: '' });
  const done = make('section', { id: Ids.done, hidden: true });
  const messages = make('ul', { id: Ids.messages });
  const messagesTitle = make('h2', { textContent: 'Messages' });
  const heading = make('h1', { textContent: 'Fake Snap4ID page' });
  const refused = make('p', { id: Ids.refused, hidden: true });
  const tryAgain = button(Ids.tryAgain, Labels.tryAgain);
  tryAgain.hidden = true;
  if (web) {
    const page = make('div', { id: Ids.page, hidden: true }, jobId, consent, hostOverrides);
    page.append(controls, done, messagesTitle, messages);
    root.append(heading, status, noHost, refused, tryAgain, page);
  } else {
    root.append(heading, status, jobId, noHost, unavailable, consent, hostOverrides, price, controls, done);
    root.append(messagesTitle, messages);
  }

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
    showPage: (payment) => {
      el(Ids.page).hidden = false;
      const partner = payment === WebPayment.partner;
      purchase.hidden = !partner;
      payTest.hidden = payDeclined.hidden = partner;
    },
    showRefused: (text) => {
      refused.hidden = false;
      refused.textContent = text;
      status.textContent = text;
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
      if (backToApp) done.append(button(Ids.backToApp, web ? Labels.backToSite : Labels.backToApp));
    },
  };
}
