/**
 * The session's invariants (spec section 8) over random orders of frames, messages, timers, unlock answers, closes and
 * reloads. The page here is hostile and forgetful: it may say anything at any time. Everything is judged from outside:
 * what reached the iframe's window, the partner's callbacks, the unlock calls and the clock.
 */
import fc from 'fast-check';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HostToWeb, WebToHost } from '@snap4id-sdk/embed-protocol/web-host';
import { startSession } from '../src/controller';
import type { Handle, Options, UnlockReply } from '../src/types';
import { FakeFrame, fakeViews, job, ref, settle, SNAP4ID, type Received } from './helpers';

const jobs = fc.integer({ min: 1, max: 2 });
const command = fc.oneof(
  { weight: 5, arbitrary: fc.record({ do: fc.constant('ready' as const) }) },
  {
    weight: 7,
    arbitrary: fc.record({
      do: fc.constant('hello' as const),
      // Mostly the job of the iframe's address, as the real page does.
      says: fc.oneof({ weight: 4, arbitrary: fc.constant('address' as const) }, fc.constant('none' as const), jobs),
      version: fc.oneof({ weight: 15, arbitrary: fc.constant('1.0') }, fc.constant('2.0')),
    }),
  },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('refused' as const) }) },
  { weight: 4, arbitrary: fc.record({ do: fc.constant('created' as const), job: jobs }) },
  { weight: 6, arbitrary: fc.record({ do: fc.constant('request' as const), job: jobs }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('completed' as const), job: jobs }) },
  {
    weight: 1,
    arbitrary: fc.record({
      do: fc.constant('pageError' as const),
      code: fc.constantFrom('processing_failed' as const, 'job_not_found' as const, 'maintenance' as const),
    }),
  },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('recreate' as const) }) },
  {
    weight: 6,
    arbitrary: fc.record({
      do: fc.constant('unlock' as const),
      answer: fc.constantFrom('unlocked' as const, 'pending' as const, 'denied' as const, 'offline' as const),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({ do: fc.constant('wait' as const), ms: fc.constantFrom(500, 1_000, 3_000, 19_999, 20_000) }),
  },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('consent' as const), statistics: fc.boolean() }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('forged' as const), job: jobs }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('retry' as const) }) },
  {
    weight: 1,
    arbitrary: fc.record({ do: fc.constantFrom('close' as const, 'pageClose' as const, 'destroy' as const) }),
  },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('reopen' as const) }) },
);
type Command = typeof command extends fc.Arbitrary<infer C> ? C : never;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** What must be reachable for the test to mean something. */
const seen = { hello: 0, redirect: 0, succeeded: 0, shared: 0, retried: 0, dropped: 0, resumed: 0, consent: 0 };

/** One opening, from start to close, with everything the invariants need to know about it. */
class Run {
  over: 'closed' | 'destroyed' | undefined;
  consent = false;
  /** What the page may count on: `undefined` before its `ready`, then whether our hello reached this load. */
  load:
    | {
        said: Received[];
        pageHellos: Map<string, string | undefined>;
        /** Requests not answered yet: message id → job. */
        asked: Map<string, string>;
        told?: boolean;
      }
    | undefined;
  refused = false;
  job: string | undefined;
  readonly dead = new Set<string>();
  readonly completed = new Set<string>();
  readonly unlocked = new Set<string>();
  /** The part of `load.asked` that must get an answer: the page never moved on to another job since. */
  awaited = new Map<string, string>();
  readonly requested = new Set<string>();
  calls: Array<{ job: string; since: number; settle: (answer: UnlockReply['status'] | 'offline') => void }> = [];
  closes = 0;
  /** Found inside the partner's callbacks, where the session would swallow a failing `expect`. */
  private readonly broken: string[] = [];
  private counted = 0;
  private frames: FakeFrame[] = [];
  readonly ui = fakeViews();
  readonly handle: Handle;

  constructor(key: object, remembered: string | undefined) {
    this.job = remembered;
    const alive = () => this.must(!this.over, 'callback after the end');
    this.handle = startSession({
      options: {
        partnerId: 'demo-school',
        unlock: (request) => this.unlock(request),
        onJobCreated: alive,
        onCompleted: ({ jobId }) => {
          alive();
          this.must(!this.completed.has(jobId), 'completed twice');
          this.completed.add(jobId);
        },
        onError: alive,
        onClose: () => {
          this.must(this.over !== 'destroyed', 'onClose after destroy');
          this.must(++this.closes === 1, 'closed twice');
        },
      },
      display: 'modal',
      origin: SNAP4ID,
      createView: this.ui.createView,
      resumeKey: key,
    });
  }

  private must(holds: boolean, what: string): void {
    if (!holds) this.broken.push(what);
  }

  private unlock({ jobId, paymentRef }: Parameters<NonNullable<Options['unlock']>>[0]): Promise<UnlockReply> {
    this.must(!this.over, 'unlock call after the end');
    this.must(this.requested.has(`${jobId} ${paymentRef}`), 'unlock without a request');
    // A function that didn't answer in 20 s was given up: it is not running any more as far as the script can know.
    this.calls = this.calls.filter(({ since }) => Date.now() - since < 20_000);
    this.must(this.calls.length === 0, 'two unlock calls at the same time');
    return new Promise((resolve, reject) => {
      const call = {
        job: jobId,
        since: Date.now(),
        settle: (answer: UnlockReply['status'] | 'offline') => {
          this.calls = this.calls.filter((other) => other !== call);
          if (answer === 'unlocked') this.unlocked.add(jobId);
          if (answer === 'offline') {
            seen.retried++;
            reject(new Error(answer));
          } else resolve({ status: answer });
        },
      };
      this.calls.push(call);
    });
  }

  get frame(): FakeFrame | null {
    return this.ui.last().frame;
  }
  get unfinished(): string | undefined {
    return this.job && !this.dead.has(this.job) && !this.completed.has(this.job) ? this.job : undefined;
  }
  get live(): boolean {
    return !!this.load?.said.some(({ type }) => type === HostToWeb.hello);
  }
  /** The page works on another job: nobody waits for the old one's requests. */
  workOn(jobId: string | undefined): void {
    this.job = jobId;
    for (const [id, other] of this.awaited) if (other !== jobId) this.awaited.delete(id);
  }

  /** Reads what arrived in the iframe since last time, and checks each message. */
  check(): void {
    expect(this.broken).toEqual([]);
    const { frame } = this;
    if (frame && !this.frames.includes(frame)) {
      this.frames.push(frame);
      this.counted = 0;
    }
    for (const old of this.frames)
      for (const { target } of old.posts) expect(target, 'sent to another origin').toBe(SNAP4ID);
    if (!frame || this.over) return;
    const fresh = frame.received.slice(this.counted);
    this.counted += fresh.length;
    for (const message of fresh) {
      const { load } = this;
      expect(load, 'a message before ready').toBeDefined();
      if (!load) return;
      const { type, payload, replyTo = '' } = message;
      if (type === HostToWeb.hello) {
        seen.hello++;
        expect(load.pageHellos.has(replyTo), 'hello without the page hello').toBe(true);
        const said = load.pageHellos.get(replyTo);
        if (this.unfinished) expect(said, 'hello without the unfinished job').toBe(this.unfinished);
        this.workOn(said);
        load.told = (payload.consent as { statistics: boolean }).statistics;
      } else if (type !== HostToWeb.error) {
        expect(this.live, `${type} before hello`).toBe(true);
      }
      load.said.push(message);
      if (type === HostToWeb.consentChanged) {
        seen.consent++;
        const { statistics } = payload.consent as { statistics: boolean };
        expect(statistics, 'consent sent again').not.toBe(load.told);
        load.told = statistics;
      }
      if (type === HostToWeb.purchaseResult) {
        const jobId = payload.jobId as string;
        expect(load.asked.get(replyTo), 'an answer to a request this load did not make').toBe(jobId);
        expect(jobId, 'an answer about another job').toBe(this.job);
        load.asked.delete(replyTo);
        this.awaited.delete(replyTo);
        if (payload.status === 'succeeded') {
          seen.succeeded++;
          expect(this.unlocked, 'success without an unlock of that job').toContain(jobId);
        }
      }
    }
    if (fresh.filter(({ payload }) => payload.status === 'succeeded').length > 1) seen.shared++;
    if (this.live) expect(this.load?.told, 'the page does not have the latest consent').toBe(this.consent);
  }
}

async function play(commands: Command[]): Promise<void> {
  const key = {};
  let refs = 0;
  const past: Run[] = [];
  let run = new Run(key, undefined);
  await settle();

  const end = (how: 'closed' | 'destroyed', act: () => void) => {
    if (run.over) {
      act();
      if (how === 'destroyed') run.over = how; // Forgets, also after a close.
      return;
    }
    if (how === 'destroyed') run.over = how;
    act();
    run.over = how;
    expect(run.closes).toBe(how === 'closed' ? 1 : 0);
    expect(run.frame, 'an iframe after the end').toBeNull();
    expect(vi.getTimerCount(), 'a timer after the end').toBe(0);
  };

  for (const c of commands) {
    const { frame } = run;
    const loads = run.ui.last().loads.length;
    const connecting = !!run.load && !run.refused;
    switch (c.do) {
      case 'ready':
        if (!frame) break;
        run.load = { said: [], pageHellos: new Map(), asked: new Map() };
        run.refused = false;
        run.awaited.clear();
        frame.ready();
        break;
      case 'hello': {
        if (!frame) break;
        const address = run.ui.last().loads.at(-1)?.split('/job/')[1];
        const says = c.says === 'address' ? address : c.says === 'none' ? undefined : job(c.says);
        // Known before the answer arrives, because the answer comes at once.
        run.load?.pageHellos.set(`page-${frame.sentCount + 1}`, says);
        frame.hello(says, 'partner', c.version);
        break;
      }
      case 'refused':
        if (connecting && !run.live) run.refused = true;
        frame?.refuse('verification_failed');
        break;
      case 'created':
        if (run.live) run.workOn(job(c.job));
        frame?.created(job(c.job));
        break;
      case 'request': {
        if (!frame) break;
        const [jobId, paymentRef] = [job(c.job), ref(refs++ % 10)];
        run.requested.add(`${jobId} ${paymentRef}`);
        if (run.live) {
          run.workOn(jobId);
          run.awaited.set(`page-${frame.sentCount + 1}`, jobId);
          run.load?.asked.set(`page-${frame.sentCount + 1}`, jobId);
        }
        frame.request(jobId, paymentRef);
        break;
      }
      case 'completed':
        if (run.live) run.workOn(job(c.job));
        frame?.completed(job(c.job));
        if (run.live) expect(run.completed, 'completion lost').toContain(job(c.job));
        break;
      case 'pageError':
        if (frame && connecting && run.job && c.code !== 'maintenance') run.dead.add(run.job);
        frame?.say(WebToHost.error, { code: c.code, fatal: c.code === 'job_not_found' } as never);
        break;
      case 'recreate':
        if (frame) run.ui.last().frame = new FakeFrame();
        break;
      case 'unlock':
        for (const each of [...past, run]) {
          if (each.over) seen.dropped += each.calls.length;
          each.calls[0]?.settle(c.answer);
        }
        break;
      case 'wait':
        await vi.advanceTimersByTimeAsync(c.ms);
        break;
      case 'consent':
        if (!run.over) run.consent = c.statistics;
        run.handle.setConsent({ statistics: c.statistics });
        break;
      case 'forged':
        if (!frame) break;
        for (const [origin, source] of [
          ['https://evil.example', frame],
          [SNAP4ID, new FakeFrame()],
          [SNAP4ID, window],
        ] as const) {
          frame.deliver({ snap4id: 'ready', v: 1 }, origin, source);
          const payload = { jobId: job(c.job), paymentRef: ref(0) };
          frame.deliver(JSON.stringify({ v: 1, id: 'f', type: WebToHost.purchaseRequest, payload }), origin, source);
          frame.deliver(JSON.stringify({ v: 1, id: 'f', type: WebToHost.close, payload: {} }), origin, source);
        }
        break;
      case 'retry':
        run.ui.last().events.onRetryRequested();
        break;
      case 'close':
        end('closed', () => run.handle.close());
        break;
      case 'pageClose':
        if (frame && connecting) end('closed', () => frame.say(WebToHost.close, {}));
        else frame?.say(WebToHost.close, {});
        break;
      case 'destroy':
        end('destroyed', () => run.handle.destroy());
        break;
      case 'reopen': {
        const remembered = run.unfinished;
        end('closed', () => run.handle.close());
        const expected = run.over === 'closed' ? remembered : undefined;
        past.push(run);
        run = new Run(key, expected);
        await settle();
        const address = `${SNAP4ID}/embed/demo-school${expected ? `/job/${expected}` : ''}`;
        expect(run.ui.last().loads, 'the wrong job on opening again').toEqual([address]);
        if (expected) seen.resumed++;
        break;
      }
    }
    await settle();
    [...past, run].forEach((each) => each.check());
    if (run.ui.last().loads.length > loads && c.do !== 'reopen') {
      // A new address: what the page before it still says doesn't count.
      if (c.do === 'hello') seen.redirect++;
      expect(run.ui.last().loads.at(-1)?.split('/job/')[1], 'a load without the unfinished job').toBe(run.unfinished);
      run.load = undefined;
      run.refused = false;
      run.awaited.clear();
    }
    if (!run.frame) {
      run.load = undefined;
      run.awaited.clear();
    }
  }

  // Nobody is left waiting: even if the partner never answers again, every request gets its answer.
  if (!run.over) {
    await vi.advanceTimersByTimeAsync(70_000 * (run.awaited.size + 2));
    run.check();
    if (run.frame) expect([...run.awaited], 'requests without an answer').toEqual([]);
  }
  end('destroyed', () => run.handle.destroy());
  await vi.advanceTimersByTimeAsync(70_000);
  [...past, run].forEach((each) => each.check());
}

/** Two requests for one job, one unlock: rare enough in 600 random orders that `seen.shared` was 0 now and then. */
const sharedUnlock: Command[] = [
  { do: 'created', job: 1 },
  { do: 'request', job: 1 },
  { do: 'request', job: 1 },
  { do: 'unlock', answer: 'unlocked' },
];

it('holds its invariants whatever happens', { timeout: 600_000 }, async () => {
  const runs = Number(process.env.PROPERTY_RUNS ?? 600);
  await fc.assert(
    fc.asyncProperty(fc.array(command, { minLength: 5, maxLength: 40 }), async (commands) => {
      vi.clearAllTimers();
      // Most orders are only interesting once the page is through.
      await play([{ do: 'ready' }, { do: 'hello', says: 'address', version: '1.0' }, ...commands]);
    }),
    { numRuns: runs + 1, examples: [[sharedUnlock]] },
  );
  for (const [what, times] of Object.entries(seen)) expect(times, `never happened: ${what}`).toBeGreaterThan(0);
});
