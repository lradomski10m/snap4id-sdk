/**
 * What a session does, as a pure function: `step(state, input)` gives the next state and the effects to run, in order.
 * No DOM, no timers, no callbacks; `controller.ts` runs the effects.
 */
import {
  HostToWeb,
  isCompatibleProtocol,
  ParseFailureKind,
  WebToHost,
  type ErrorCode,
  type PageMessage,
  type ParseFailure,
  type RefusedReason,
  type ScriptErrorCode,
} from '@snap4id-sdk/embed-protocol/web-host';
import type { Failure } from './internal';
import type { CloseEvent, CompletedEvent, ErrorEvent, JobCreatedEvent, UnlockRequest } from './types';
import type { UnlockOutcome } from './unlock';

/**
 * `loading`: an address was set and the page has not reported yet; whatever arrives is from the page before it.
 * `connecting`: the page listens, its `hello` is missing. `open` / `completed`: our `hello` was sent to this load.
 */
export type Phase = 'loading' | 'connecting' | 'open' | 'completed' | 'refused' | 'failed' | 'closed' | 'destroyed';

/** A purchase request of the page. `id` = the message to answer; absent once the page that asked is gone. */
interface Asked extends UnlockRequest {
  id?: string;
}

export interface State {
  phase: Phase;
  canUnlock: boolean;
  /** Statistics allowed. */
  consent: boolean;
  /** The job the page works on. */
  jobId?: string | undefined;
  /** Jobs that must not be continued: `completed` was reported, or the page gave the job up (`dead`). */
  ended: Readonly<Record<string, 'completed' | 'dead'>>;
  /** The iframe was sent to this job and has not confirmed it yet. */
  redirected?: string | undefined;
  /** The first one runs, the others wait. */
  unlocks: readonly Asked[];
}

export type Input =
  | { type: 'start'; supported: boolean }
  | { type: 'ready' }
  | { type: 'refused'; reason: RefusedReason }
  | { type: 'message'; message: PageMessage }
  | { type: 'invalid'; failure: ParseFailure }
  | { type: 'timeout' }
  | { type: 'unlocked'; outcome: UnlockOutcome }
  | { type: 'retry' }
  | { type: 'consent'; statistics: boolean }
  | { type: 'close' }
  | { type: 'destroy' };

/** The partner's events. */
export type Emitted =
  | { event: 'jobCreated'; detail: JobCreatedEvent }
  | { event: 'completed'; detail: CompletedEvent }
  | { event: 'close'; detail: CloseEvent }
  | { event: 'error'; detail: ErrorEvent };

export type Effect =
  /** Points the iframe at the job, or at the start; starts the load timer. */
  | { type: 'load'; jobId: string | undefined }
  | { type: 'timer'; on: boolean }
  | { type: 'hello'; replyTo: string; consent: boolean }
  | { type: 'send'; message: Outgoing; replyTo?: string | undefined }
  | { type: 'unlock'; request: UnlockRequest }
  /** Shows our own panel instead of the page; stops the load timer. */
  | { type: 'fail'; failure: Failure }
  /** Takes everything down and remembers `jobId`, or forgets. */
  | { type: 'end'; jobId: string | undefined }
  /** The page gave the job up: nothing on this page opens it again. */
  | { type: 'dead'; jobId: string }
  /** Always after the effects above, because the partner's code may call the handle. */
  | ({ type: 'emit' } & Emitted)
  | { type: 'ended'; reason: 'closed' | 'destroyed' };

type Outgoing =
  | {
      type: typeof HostToWeb.purchaseResult;
      payload: UnlockRequest &
        ({ status: 'succeeded' | 'pending' } | { status: 'failed'; reason: 'not_entitled' | 'unlock_unavailable' });
    }
  | { type: typeof HostToWeb.consentChanged; payload: { consent: { statistics: boolean } } }
  | {
      type: typeof HostToWeb.error;
      payload: { code: 'unsupported_protocol'; fatal: true } | { code: 'invalid_message'; fatal: false };
    };

type Step = [State, Effect[]];

export const initialState = (from: Pick<State, 'canUnlock' | 'consent' | 'jobId'>): State => ({
  ...from,
  phase: 'loading',
  ended: {},
  unlocks: [],
});

export const isOver = ({ phase }: State): boolean => phase === 'closed' || phase === 'destroyed';
const isLive = ({ phase }: State): boolean => phase === 'open' || phase === 'completed';

/** The job that must not get lost. */
const unfinished = ({ jobId, ended }: State): string | undefined => (jobId && !ended[jobId] ? jobId : undefined);

const report = (s: State, code: ScriptErrorCode | ErrorCode, fatal = true, message: string = code): Effect => ({
  type: 'emit',
  event: 'error',
  detail: { code, message, fatal, ...jobOf(s) },
});
const jobOf = ({ jobId }: State): { jobId?: string } => (jobId ? { jobId } : {});

/** The iframe's page is going: nobody waits for its requests any more. The running unlock goes on. */
const pageGone = (s: State, phase: Phase): State => ({
  ...s,
  phase,
  unlocks: s.unlocks.slice(0, 1).map(({ jobId, paymentRef }) => ({ jobId, paymentRef })),
});

const failed = (s: State, kind: Failure['kind'], code: ScriptErrorCode | ErrorCode, retry = false): Step => [
  pageGone(s, 'failed'),
  [{ type: 'fail', failure: { kind, retry } }, report(s, code)],
];

const load = (s: State): Step => [pageGone(s, 'loading'), [{ type: 'load', jobId: unfinished(s) }]];

/** The page works on this job now. A waiting unlock for another job would pay for a photo nobody asks for any more. */
const workOn = (s: State, jobId: string | undefined): State => ({
  ...s,
  jobId,
  unlocks: s.unlocks.filter((asked, i) => i === 0 || asked.jobId === jobId),
});

const answer = ({ id, jobId, paymentRef }: Asked, outcome: UnlockOutcome): Effect => ({
  type: 'send',
  replyTo: id,
  message: {
    type: HostToWeb.purchaseResult,
    payload: {
      jobId,
      paymentRef,
      ...(outcome === 'unlocked'
        ? { status: 'succeeded' }
        : outcome === 'pending'
          ? { status: 'pending' }
          : { status: 'failed', reason: outcome === 'denied' ? 'not_entitled' : 'unlock_unavailable' }),
    },
  },
});

export function step(s: State, input: Input): Step {
  if (isOver(s)) return [s, []];
  switch (input.type) {
    case 'start':
      return input.supported ? load(s) : failed(s, 'browser_unsupported', 'load_timeout');
    case 'retry':
      return s.phase === 'failed' ? load(s) : [s, []];
    case 'ready':
      // Every load starts the handshake over. In `failed` no iframe is left.
      return s.phase === 'failed' ? [s, []] : [pageGone(s, 'connecting'), [{ type: 'timer', on: true }]];
    case 'refused':
      if (s.phase !== 'connecting') return [s, []];
      return [{ ...s, phase: 'refused' }, [{ type: 'timer', on: false }, report(s, input.reason)]];
    case 'timeout':
      return failed(s, 'load_timeout', 'load_timeout', true);
    case 'message':
      return s.phase === 'connecting' || isLive(s) ? onMessage(s, input.message) : [s, []];
    case 'invalid':
      return s.phase === 'connecting' || isLive(s) ? onInvalid(s, input.failure) : [s, []];
    case 'unlocked':
      return onUnlocked(s, input.outcome);
    case 'consent': {
      const { statistics } = input;
      if (statistics === s.consent) return [s, []];
      const message = { type: HostToWeb.consentChanged, payload: { consent: { statistics } } } as const;
      return [{ ...s, consent: statistics }, isLive(s) ? [{ type: 'send', message }] : []];
    }
    case 'close':
      return [
        { ...s, phase: 'closed' },
        [
          { type: 'end', jobId: unfinished(s) },
          { type: 'emit', event: 'close', detail: jobOf(s) },
          { type: 'ended', reason: 'closed' },
        ],
      ];
    case 'destroy':
      return [
        { ...s, phase: 'destroyed' },
        [
          { type: 'end', jobId: undefined },
          { type: 'ended', reason: 'destroyed' },
        ],
      ];
  }
}

function onMessage(s: State, message: PageMessage): Step {
  if (message.type === WebToHost.close) return step(s, { type: 'close' });
  if (message.type === WebToHost.error) {
    const { code, fatal, message: text } = message.payload;
    const reported = report(s, code, fatal, text || code);
    const jobId = code === 'job_not_found' || code === 'processing_failed' ? unfinished(s) : undefined;
    if (!jobId) return [s, [reported]];
    return [{ ...s, ended: { ...s.ended, [jobId]: 'dead' } }, [{ type: 'dead', jobId }, reported]];
  }
  if (message.type === WebToHost.hello) {
    const { protocolVersion, payment, page } = message.payload;
    if (!isCompatibleProtocol(protocolVersion)) return unsupported(s, message.id);
    if (payment === 'partner' && !s.canUnlock) return failed(s, 'unlock_not_configured', 'unlock_not_configured');
    const job = unfinished(s);
    if (job && page.jobId !== job) {
      // The browser recreated the iframe from an older address. If the job's own address didn't help either, leave the
      // load timer running: starting over silently would lose the photo.
      return s.redirected === job ? [s, []] : load({ ...s, redirected: job });
    }
    return [
      { ...workOn(s, page.jobId), phase: 'open', redirected: undefined },
      [
        { type: 'timer', on: false },
        { type: 'hello', replyTo: message.id, consent: s.consent },
      ],
    ];
  }
  if (!isLive(s)) return [s, []];
  if (message.type === WebToHost.jobCreated) {
    const { jobId } = message.payload;
    if (jobId === s.jobId) return [s, []];
    return [{ ...workOn(s, jobId), phase: 'open' }, [{ type: 'emit', event: 'jobCreated', detail: { jobId } }]];
  }
  if (message.type === WebToHost.jobCompleted) {
    const { jobId, orderCode, artifacts } = message.payload;
    return [
      { ...workOn(s, jobId), phase: 'completed', ended: { ...s.ended, [jobId]: 'completed' } },
      s.ended[jobId] === 'completed'
        ? []
        : [{ type: 'emit', event: 'completed', detail: { jobId, orderCode, artifacts } }],
    ];
  }
  if (message.type === WebToHost.purchaseRequest) {
    const { jobId, paymentRef } = message.payload;
    const asked = { id: message.id, jobId, paymentRef };
    const next = workOn(s, jobId);
    if (!s.canUnlock) return [next, [answer(asked, 'unavailable'), report(next, 'unlock_not_configured')]];
    return [
      { ...next, unlocks: [...next.unlocks, asked] },
      next.unlocks.length ? [] : [{ type: 'unlock', request: { jobId, paymentRef } }],
    ];
  }
  return [s, []];
}

function onUnlocked(s: State, outcome: UnlockOutcome): Step {
  const [first, ...waiting] = s.unlocks;
  if (!first) return [s, []];
  // One success is enough for everybody who asked about the same job.
  const answered = [first, ...waiting.filter(({ jobId }) => outcome === 'unlocked' && jobId === first.jobId)];
  const unlocks = waiting.filter((asked) => !answered.includes(asked));
  const next = unlocks[0];
  return [
    { ...s, unlocks },
    [
      ...answered
        // Only to the page that asked, and only while it still works on that job.
        .filter(({ id, jobId }) => id && jobId === s.jobId && isLive(s))
        .map((asked) => answer(asked, outcome)),
      ...(next ? [{ type: 'unlock', request: { jobId: next.jobId, paymentRef: next.paymentRef } } as const] : []),
    ],
  ];
}

function onInvalid(s: State, { kind, id, type, replyExpected }: ParseFailure): Step {
  if (!replyExpected) return [s, []];
  if (kind === ParseFailureKind.unsupportedVersion && type === WebToHost.hello) return unsupported(s, id);
  const message = { type: HostToWeb.error, payload: { code: 'invalid_message', fatal: false } } as const;
  return [s, [{ type: 'send', message, replyTo: id }]];
}

function unsupported(s: State, replyTo: string | undefined): Step {
  const message = { type: HostToWeb.error, payload: { code: 'unsupported_protocol', fatal: true } } as const;
  const [next, effects] = failed(s, 'unsupported_protocol', 'unsupported_protocol');
  return [next, [{ type: 'send', message, replyTo }, ...effects]];
}
