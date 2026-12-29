/**
 * Any order of steps, any crash, any lost answer: a grant pays for one photo and is never lost. fast-check picks the
 * order in which waiting steps go on; `helpers/web-unlock-world.ts` is the model they run in.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { unlockWithGrant, type Grant, type GrantStore, type WebUnlockReply } from '../examples/web-unlock';
import { JobNotPayableError, TimeoutError, NetworkError } from '../src/index';
import {
  Crash,
  MemoryGrantStore,
  Snap4IdModel,
  type Step,
  type StoreFault,
  type UnlockFault,
} from './helpers/web-unlock-world';

interface Scenario {
  grants: number;
  /** Photos asked for at the same time: `[0, 0, 1]` is two tabs on one photo and a third on another. */
  requests: number[];
  unlockFaults: UnlockFault[];
  storeFaults: StoreFault[];
  /** What happens to the first photo meanwhile. */
  firstPhoto: 'nothing' | 'paid otherwise' | 'expires';
}

const scenario: fc.Arbitrary<Scenario> = fc.record({
  grants: fc.integer({ min: 1, max: 2 }),
  requests: fc.array(fc.integer({ min: 0, max: 1 }), { minLength: 1, maxLength: 4 }),
  unlockFaults: fc.array(
    fc.constantFrom<UnlockFault>('none', 'lost_before', 'lost_after', 'late', 'server_crash', 'partner_crash'),
    { maxLength: 6 },
  ),
  storeFaults: fc.array(fc.constantFrom<StoreFault>('none', 'none', 'crash_before', 'crash_after'), { maxLength: 8 }),
  firstPhoto: fc.constantFrom('nothing', 'paid otherwise', 'expires'),
});

/** Ways to break the example or its surroundings; the property must notice each of them. */
interface Breakage {
  store?: (grants: MemoryGrantStore, step: Step) => GrantStore;
  forgetLastPhoto?: boolean;
  freeOnTimeout?: boolean;
}

const jobId = (n: number): string => `photo-${n}`;

async function run(s: fc.Scheduler, given: Scenario, broken: Breakage = {}): Promise<void> {
  const step: Step = (label) => s.schedule(Promise.resolve(), label);
  const snap4id = new Snap4IdModel(step);
  const grantIds = Array.from({ length: given.grants }, (_, i) => `grant-${i}`);
  const store = new MemoryGrantStore(grantIds, step);
  snap4id.faults = [...given.unlockFaults];
  store.faults = [...given.storeFaults];
  [0, 1].forEach((n) => snap4id.addJob(jobId(n)));

  const { client } = snap4id;
  const deps = {
    client: broken.freeOnTimeout
      ? {
          ...client,
          unlock: ((job, input, options) =>
            client.unlock(job, input, options).catch((e: unknown) => {
              const unclear = e instanceof TimeoutError || e instanceof NetworkError;
              throw unclear ? new JobNotPayableError({ operation: 'unlockJob', attempts: 1 }) : e;
            })) as typeof client.unlock,
        }
      : client,
    grants: broken.store?.(store, step) ?? store,
    environment: 'production' as const,
    log: () => undefined,
    // One second is longer than Snap4ID needs to finish what it is doing right now.
    sleep: async () => {
      await Promise.allSettled([...snap4id.running]);
    },
  };
  let refs = 0;
  const ask = (job: string): Promise<WebUnlockReply> =>
    unlockWithGrant(deps, { userId: 'user', jobId: job, paymentRef: `ref-${refs++}` });

  // The bad day: everything at once, with faults.
  const answers = given.requests.map(async (n) => {
    await step(`request photo-${n}`);
    try {
      return { job: jobId(n), reply: await ask(jobId(n)) };
    } catch (error) {
      if (error instanceof Crash) return undefined;
      throw error;
    }
  });
  const event = step(`photo-0 ${given.firstPhoto}`).then(() => {
    if (given.firstPhoto === 'paid otherwise') snap4id.payOtherwise(jobId(0));
    if (given.firstPhoto === 'expires') snap4id.expire(jobId(0));
  });
  const isPaid = (job: string): boolean => snap4id.jobs.get(job)!.paidBy !== null;
  const check = ({ job, reply }: { job: string; reply: WebUnlockReply }): void => {
    if (reply.status === 200) expect(isPaid(job), `${job} was reported unlocked`).toBe(true);
  };
  for (const answer of await s.waitFor(Promise.all(answers))) if (answer !== undefined) check(answer);
  await s.waitFor(Promise.all([event, ...[...snap4id.running].map((p) => p.catch(() => undefined))]));

  // The next day: everything works again, one request at a time.
  snap4id.faults = [];
  store.faults = [];
  const askAgain = async (job: string): Promise<WebUnlockReply> => {
    const reply = await s.waitFor(ask(job));
    check({ job, reply });
    return reply;
  };
  for (const n of new Set(given.requests)) {
    const reply = await askAgain(jobId(n));
    const expected = snap4id.jobs.get(jobId(n))!.expired ? [200, 403, 500] : [200, 403];
    expect(expected, 'a repeated request ends in an answer').toContain(reply.status);
  }
  // Spend what is left on new photos. A grant that was lost pays for nothing.
  for (let n = 2; ; n++) {
    snap4id.addJob(jobId(n));
    if ((await askAgain(jobId(n))).status === 403) break;
    expect(n, 'more photos than grants').toBeLessThan(2 + given.grants);
  }
  for (const id of grantIds) {
    expect(store.state(id).status).toBe('used');
    if (!snap4id.tiedToExpired(id)) expect(snap4id.photosPaidBy(id), `photos paid by ${id}`).toHaveLength(1);
  }
}

const property = (broken?: Breakage, given = scenario) =>
  fc.asyncProperty(fc.scheduler(), given, (s, g) => run(s, g, broken));

/** Tabs on a photo that is paid otherwise meanwhile, and a second photo that wants the same grant. */
const contested: fc.Arbitrary<Scenario> = fc.record({
  grants: fc.constant(1),
  requests: fc.shuffledSubarray([0, 0, 0, 1], { minLength: 4 }),
  unlockFaults: fc.array(fc.constantFrom<UnlockFault>('none', 'server_crash'), { maxLength: 3 }),
  storeFaults: fc.constant([]),
  firstPhoto: fc.constant('paid otherwise'),
});

describe('unlockWithGrant under any order of events', () => {
  it('never spends a grant twice and never loses one', async () => {
    await fc.assert(property(), { numRuns: 3_000 });
  }, 60_000);

  it('keeps the grant when another photo waits for it to be let go', async () => {
    await fc.assert(property({}, contested), { numRuns: 3_000 });
  }, 60_000);

  // The property is only worth something if it fails for code that is wrong. (Leaving out the wait before the second try
  // needs too rare an order to be found here; `web-unlock.test.ts` has that case.)
  const broken: [string, string, Breakage, fc.Arbitrary<Scenario>?][] = [
    [
      'the last photo of a grant is forgotten',
      'photos paid by',
      {
        store: (memory) => ({
          transaction: (userId, change) =>
            memory.transaction(userId, (grants) => {
              const result = change(grants);
              grants.forEach((grant) => delete grant.lastPhoto);
              return result;
            }),
        }),
      },
      contested,
    ],
    ['a timeout frees the grant', 'photos paid by', { freeOnTimeout: true }],
    [
      'the store is not atomic',
      'photos paid by',
      {
        store: (memory, step) => ({
          transaction: async (userId, change) => {
            const copy = await memory.transaction(userId, (grants) => structuredClone(grants));
            const result = change(copy);
            await step('write back');
            memory.grants.splice(0, Infinity, ...(copy as Grant[]));
            return result;
          },
        }),
      },
    ],
  ];
  it.each(broken)(
    'notices when %s',
    async (_name, message, breakage, given) => {
      const result = await fc.check(property(breakage, given), { numRuns: 20_000, seed: 1, endOnFailure: true });
      expect(result.failed).toBe(true);
      expect(String(result.errorInstance)).toContain(message);
    },
    60_000,
  );
});
