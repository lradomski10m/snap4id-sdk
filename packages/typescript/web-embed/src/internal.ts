/**
 * The seam between the session (`session.ts`, `controller.ts`, `unlock.ts`, `resume.ts`, `options.ts`, `entry.ts`) and
 * the UI (`ui/`, `texts.ts`, `auto.ts`, `browser.ts`). Each side is built and tested against these types alone.
 *
 * - The session decides; the view renders and reports what the user did. A view holds no session state, sends no
 *   message and calls no partner callback.
 * - The session never touches the DOM, except through a `SessionView` and to dispatch the four DOM events.
 * - Not exported from the package.
 */
import type { Display, Handle, Options } from './types';

/** What the user did in the script's own UI (never inside the iframe). */
export interface ViewEvents {
  /** The close button, or Esc while focus is in our bar or panel. */
  onCloseRequested(): void;
  /** "Try again" on the failure panel. */
  onRetryRequested(): void;
}

/** Why the script shows its own panel instead of the page. Only `retry: true` shows "Try again". */
export interface Failure {
  /** `browser_unsupported` is a text choice only: the partner still gets `load_timeout`. */
  kind: 'load_timeout' | 'unlock_not_configured' | 'unsupported_protocol' | 'browser_unsupported';
  retry: boolean;
}

/**
 * One window or inline area, for one session. Created hidden and empty: nothing loads before `showFrame`.
 * Every method is safe after `remove()` and then does nothing.
 */
export interface SessionView {
  /**
   * Loads `src` in the iframe: creates the iframe (attributes of the contract) or points the existing one at `src`,
   * and takes a failure panel away. The session has its message listener in place before it calls this. The same
   * address again must load again.
   */
  showFrame(src: string): void;
  /** The current iframe's window, or null. Read on every message, because the browser may have recreated the iframe. */
  frameWindow(): Window | null;
  /** Removes the iframe (camera off) and shows the failure panel with Close and, if `retry`, Try again. */
  showFailure(failure: Failure): void;
  /**
   * Takes everything away: iframe, dialog, scroll lock, listeners; gives focus back. Calls no `ViewEvents`. An inline
   * view leaves its element empty; `MountInline` decides whether a start button follows.
   */
  remove(): void;
}

export type CreateView = (events: ViewEvents) => SessionView;

/** `ui/modal.ts`. `opener` gets the focus back; default: the element focused when the modal opens. */
export type CreateModalView = (context: { document: Document; opener?: HTMLElement }) => CreateView;
/** `ui/inline.ts`. */
export type CreateInlineView = (context: { element: HTMLElement }) => CreateView;
/** `ui/button.ts`: a `<button type="button">` in `element`. `label` absent = the default text in the page's language. */
export type RenderStartButton = (context: { element: HTMLElement; label?: string; onStart: () => void }) => {
  remove(): void;
  /** Puts it back if the portal's code has taken it out. */
  restore(): void;
};

/** What only our own callers put in the options, because `/react` can only call the public `open` and `mount`. */
export interface HiddenOptions {
  /** `mount`: the text of the start button. */
  label?: string;
  /** `open`: whose unfinished job it is, instead of everybody's with the same options. */
  owner?: object;
}

/**
 * What identifies "the last unfinished job": the element, or for `open` the partner plus its unlock URL, for each owner
 * or `unlock` function apart.
 */
export type ResumeKey = object | string;

export interface SessionRequest {
  options: Options;
  display: Display;
  /** The Snap4ID origin, already checked. */
  origin: string;
  createView: CreateView;
  resumeKey: ResumeKey;
  /** Gets the bubbling `snap4id:*` DOM events; absent for `open` without an element. */
  eventTarget?: Element;
  /** After the session ended for any reason, once; `destroyed` = through `destroy()`. After `onClose`. */
  onEnd?: (reason: 'closed' | 'destroyed') => void;
}

/** `controller.ts`. Throws on a configuration error, before anything is shown. */
export type StartSession = (request: SessionRequest) => Handle;

/**
 * What `auto.ts` and `browser.ts` call, from `default-entry.ts`. The public `open` / `mount` are these without the extras.
 * `OpenModal` closes a modal that is already open first.
 */
export type OpenModal = (options: Options, extras?: { element?: HTMLElement; opener?: HTMLElement }) => Handle;
/**
 * The handle covers the element, not one session: after a close the start button appears there, and pressing it starts
 * the next session. `destroy()` ends all of it.
 */
export type MountInline = (element: HTMLElement, options: Options, extras?: { label?: string }) => Handle;

/** The DOM events, on the element that carries `data-snap4id` or was given to `mount`. `detail` = the callback's object. */
export const DomEvent = {
  jobCreated: 'snap4id:job-created',
  completed: 'snap4id:completed',
  close: 'snap4id:close',
  error: 'snap4id:error',
} as const;
