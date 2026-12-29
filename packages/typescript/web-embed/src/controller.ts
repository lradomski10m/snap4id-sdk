/** Runs a session: feeds `session.ts` with what happens and carries out its effects. */
import {
  createWebHost,
  HostToWeb,
  LOAD_TIMEOUT_MS,
  PROTOCOL_VERSION,
} from '@snap4id-sdk/embed-protocol/web-host';
import { DomEvent, type StartSession } from './internal';
import { checkOptions } from './options';
import { isDead, markDead, recall, remember } from './resume';
import { initialState, isOver, step, type Effect, type Emitted, type Input } from './session';
import type { StatisticsConsent } from './types';
import { runUnlock } from './unlock';

/** Set by the build. */
declare const __WEB_EMBED_VERSION__: string | undefined;
const APP_VERSION = typeof __WEB_EMBED_VERSION__ === 'string' ? __WEB_EMBED_VERSION__ : '0.0.0-dev';

const allowed = (consent: StatisticsConsent | undefined): boolean => consent?.statistics === true;

/** What the partner's code throws is the partner's problem, never the session's. */
function safely(callback: () => void): void {
  try {
    callback();
  } catch (error) {
    console.error('Snap4ID: a callback failed', error);
  }
}

export const startSession: StartSession = (request) => {
  const { options, display, origin, resumeKey, eventTarget } = request;
  const { unlockUrl } = checkOptions({ ...options, origin });
  let state = initialState({
    canUnlock: !!(options.unlock || unlockUrl),
    consent: allowed(options.consent),
    jobId: options.jobId && !isDead(options.jobId) ? options.jobId : recall(resumeKey),
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopUnlock: (() => void) | undefined;
  let silent = false;

  const dispatch = (input: Input): void => {
    const [next, effects] = step(state, input);
    state = next;
    effects.forEach(run);
  };

  const view = request.createView({
    onCloseRequested: () => dispatch({ type: 'close' }),
    onRetryRequested: () => dispatch({ type: 'retry' }),
  });
  const host = createWebHost({
    window,
    frame: () => view.frameWindow(),
    pageOrigin: origin,
    onReady: () => dispatch({ type: 'ready' }),
    onRefused: (reason) => dispatch({ type: 'refused', reason }),
    onMessage: (message) => dispatch({ type: 'message', message }),
    onInvalid: (failure) => dispatch({ type: 'invalid', failure }),
  });

  const setTimer = (on: boolean): void => {
    clearTimeout(timer);
    if (on) timer = setTimeout(() => dispatch({ type: 'timeout' }), LOAD_TIMEOUT_MS);
  };

  const emit = ({ event, detail }: Emitted): void => {
    if (silent) return;
    safely(() => {
      if (event === 'jobCreated') options.onJobCreated?.(detail);
      else if (event === 'completed') options.onCompleted?.(detail);
      else if (event === 'close') options.onClose?.(detail);
      else options.onError?.(detail);
    });
    // The callback may have destroyed the session.
    if (!silent) eventTarget?.dispatchEvent(new CustomEvent(DomEvent[event], { detail, bubbles: true }));
  };

  function run(effect: Effect): void {
    switch (effect.type) {
      case 'load':
        setTimer(true);
        view.showFrame(`${origin}/embed/${options.partnerId}${effect.jobId ? `/job/${effect.jobId}` : ''}`);
        break;
      case 'timer':
        setTimer(effect.on);
        break;
      case 'hello':
        host.send(
          HostToWeb.hello,
          {
            protocolVersion: PROTOCOL_VERSION,
            platform: 'web',
            appVersion: APP_VERSION,
            display,
            consent: { statistics: effect.consent },
            ...(options.theme && { theme: options.theme }),
            ...(options.copy && { copy: options.copy }),
          },
          effect,
        );
        break;
      case 'send':
        host.send(effect.message.type, effect.message.payload, effect);
        break;
      case 'unlock':
        stopUnlock = runUnlock({ ...options, unlockUrl }, effect.request, (outcome) =>
          dispatch({ type: 'unlocked', outcome }),
        );
        break;
      case 'fail':
        setTimer(false);
        view.showFailure(effect.failure);
        break;
      case 'end':
        setTimer(false);
        stopUnlock?.();
        host.dispose();
        view.remove();
        remember(resumeKey, effect.jobId);
        break;
      case 'dead':
        markDead(effect.jobId);
        break;
      case 'emit':
        emit(effect);
        break;
      case 'ended':
        request.onEnd?.(effect.reason);
    }
  }

  // In a microtask: opening and destroying in the same tick loads nothing, and no callback runs before the caller has
  // its handle. The two newest things we need stand for the supported browsers: `adoptedStyleSheets` for the UI, and
  // `Object.hasOwn` for the messages. Nothing that runs without them may use them.
  queueMicrotask(() => dispatch({ type: 'start', supported: 'adoptedStyleSheets' in document && 'hasOwn' in Object }));

  return {
    close: () => dispatch({ type: 'close' }),
    destroy() {
      silent = true;
      // After `close()`, too, "start fresh next time" must hold; a newer session's job stays.
      if (isOver(state) && recall(resumeKey) === state.jobId) remember(resumeKey, undefined);
      dispatch({ type: 'destroy' });
    },
    setConsent: (consent) => dispatch({ type: 'consent', statistics: allowed(consent) }),
  };
};
