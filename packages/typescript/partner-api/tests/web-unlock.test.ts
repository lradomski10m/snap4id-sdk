/** The cases a partner should think about, one by one. All orders together: `web-unlock.property.test.ts`. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkBrowserRequest, unlockWithGrant, type Grant, type WebUnlockReply } from '../examples/web-unlock';
import {
  AbortedError,
  EnvironmentNotAllowedError,
  InvalidArgumentError,
  InvalidPlatformError,
  JobNotPayableError,
  ServerError,
  TransactionAlreadyUsedError,
  UnauthorizedError,
  UnexpectedResponseError,
} from '../src/index';
import { validateRequest } from '../src/contract';
import type { PartnerApiErrorInit } from '../src/index';
import { Crash, MemoryGrantStore, PAID_OTHERWISE, Snap4IdModel } from './helpers/web-unlock-world';

const J1 = 'photo-1';
const J2 = 'photo-2';
const G = 'grant-1';
const PAYMENT_REF = '3b241101-e2bb-4255-8caf-4136c566a962';
const UNLOCKED = { status: 200, body: { status: 'unlocked' } };
const DENIED = { status: 403, body: { status: 'denied' } };
const REFUSED = { status: 500, body: { error: 'unlock_refused' } };
const TRY_AGAIN = { status: 503, body: { error: 'try_again' } };
const free = { status: 'free' };
const usedFor = (jobId: string | null) => ({ status: 'used', jobId });
const heldFor = (jobId: string) => expect.objectContaining({ status: 'reserved', jobId });

function setup(grantIds = [G]) {
  const step = () => Promise.resolve();
  const snap4id = new Snap4IdModel(step);
  const grants = new MemoryGrantStore(grantIds, step);
  [J1, J2].forEach((id) => snap4id.addJob(id));
  const log = vi.fn();
  const sleep = vi.fn((_ms: number) => Promise.resolve());
  const deps = { client: { ...snap4id.client }, grants, environment: 'production' as const, log, sleep };
  const ask = (jobId: string, paymentRef = `ref-${jobId}`): Promise<WebUnlockReply> =>
    unlockWithGrant(deps, { userId: 'user', jobId, paymentRef });
  const setState = (state: Grant['state']): void => void (grants.grants[0]!.state = state);
  return { snap4id, grants, deps, ask, log, sleep, setState };
}

const error = (attempts = 1): PartnerApiErrorInit => ({ operation: 'unlockJob', attempts, requestId: 'r-1' });

afterEach(() => vi.restoreAllMocks());

describe('unlockWithGrant', () => {
  it('uses the grant for the photo, and answers a repeat without calling Snap4ID', async () => {
    const { ask, grants, snap4id } = setup();
    expect(await ask(J1)).toEqual(UNLOCKED);
    expect(grants.state(G)).toEqual(usedFor(J1));
    expect(await ask(J1)).toEqual(UNLOCKED);
    expect(snap4id.unlockCalls).toHaveLength(1);
  });

  it('sends a valid web unlock, and saves the reservation before the call', async () => {
    const { ask, grants, deps } = setup();
    const unlock = vi.spyOn(deps.client, 'unlock').mockImplementation(async (jobId, input) => {
      expect(grants.state(G)).toEqual({ status: 'reserved', jobId, paymentRef: PAYMENT_REF });
      expect(validateRequest('unlockJob', input)).toEqual({ ok: true });
      return { job_id: jobId, status: 'paid', order_code: '7SNSNA' };
    });
    expect(await ask(J1, PAYMENT_REF)).toEqual(UNLOCKED);
    expect(unlock).toHaveBeenCalledWith(
      J1,
      { payment_ref: PAYMENT_REF, platform: 'web', transaction_id: G, environment: 'production' },
      { signal: expect.any(AbortSignal) },
    );
  });

  it('denies without a grant left', async () => {
    const { ask } = setup();
    await ask(J1);
    expect(await ask(J2)).toEqual(DENIED);
    expect(await setup([]).ask(J1)).toEqual(DENIED);
  });

  it('a double click, or two tabs on one photo: one grant, both unlocked', async () => {
    const { ask, grants, snap4id } = setup([G, 'grant-2']);
    expect(await Promise.all([ask(J1, 'ref-a'), ask(J1, 'ref-b')])).toEqual([UNLOCKED, UNLOCKED]);
    expect(grants.state(G)).toEqual(usedFor(J1));
    expect(grants.state('grant-2')).toEqual(free);
    expect(snap4id.photosPaidBy(G)).toEqual([J1]);
  });

  it('two photos want the last grant: one is unlocked, the other denied', async () => {
    const { ask, snap4id } = setup();
    expect(await Promise.all([ask(J1), ask(J2)])).toEqual([UNLOCKED, DENIED]);
    expect(snap4id.photosPaidBy(G)).toEqual([J1]);
  });

  it('two photos and two grants: both unlocked', async () => {
    const { ask, snap4id } = setup([G, 'grant-2']);
    expect(await Promise.all([ask(J1), ask(J2)])).toEqual([UNLOCKED, UNLOCKED]);
    expect(snap4id.photosPaidBy(G)).toEqual([J1]);
    expect(snap4id.photosPaidBy('grant-2')).toEqual([J2]);
  });

  it('a crash between the call and its answer: the next request repeats the same call', async () => {
    const { ask, grants, snap4id, deps } = setup();
    snap4id.faults = ['partner_crash'];
    await expect(ask(J1, 'ref-a')).rejects.toBeInstanceOf(Crash);
    expect(grants.state(G)).toEqual(heldFor(J1));

    const unlock = vi.spyOn(deps.client, 'unlock');
    expect(await ask(J1, 'ref-b')).toEqual(UNLOCKED);
    expect(unlock.mock.calls[0]![1]).toMatchObject({ payment_ref: 'ref-a', transaction_id: G });
    expect(grants.state(G)).toEqual(usedFor(J1));
  });

  it('a crash, then another photo: the first photo gets the grant it may already have', async () => {
    const { ask, grants, snap4id } = setup();
    snap4id.faults = ['partner_crash'];
    await expect(ask(J1)).rejects.toBeInstanceOf(Crash);
    expect(await ask(J2)).toEqual(DENIED);
    expect(grants.state(G)).toEqual(usedFor(J1));
    expect(await ask(J1)).toEqual(UNLOCKED);
  });

  it('a timeout, then success', async () => {
    const { ask, grants, snap4id } = setup();
    snap4id.faults = ['late'];
    expect(await ask(J1)).toEqual(TRY_AGAIN);
    expect(grants.state(G)).toEqual(heldFor(J1));
    expect(await ask(J1)).toEqual(UNLOCKED);
    expect(snap4id.photosPaidBy(G)).toEqual([J1]);
  });

  it('while the first photo has no clear answer, another photo waits', async () => {
    const { ask, grants, snap4id } = setup();
    snap4id.faults = ['lost_after', 'lost_before'];
    expect(await ask(J1)).toEqual(TRY_AGAIN);
    expect(await ask(J2)).toEqual(TRY_AGAIN);
    expect(grants.state(G)).toEqual(heldFor(J1));
  });

  it('already_paid: the photo is unlocked and the grant is free for the next one', async () => {
    const { ask, grants, snap4id } = setup();
    snap4id.payOtherwise(J1);
    expect(await ask(J1)).toEqual(UNLOCKED);
    expect(grants.state(G)).toEqual(free);
    expect(await ask(J2)).toEqual(UNLOCKED);
    expect(snap4id.jobs.get(J1)!.paidBy).toBe(PAID_OTHERWISE);
    expect(snap4id.photosPaidBy(G)).toEqual([J2]);
  });

  it('transaction_already_used for a moment after a grant was let go: waits a second and tries again', async () => {
    const { ask, grants, snap4id, sleep } = setup();
    snap4id.claims.set(G, J1);
    sleep.mockImplementation(async () => void snap4id.claims.delete(G));
    expect(await ask(J2)).toEqual(UNLOCKED);
    expect(sleep.mock.calls).toEqual([[1_000]]);
    expect(grants.state(G)).toEqual(usedFor(J2));
  });

  it('transaction_already_used twice: the grant is spent, never freed; another grant is taken', async () => {
    const one = setup();
    one.snap4id.claims.set(G, J1);
    expect(await one.ask(J2)).toEqual(DENIED);
    expect(one.grants.state(G)).toEqual(usedFor(null));
    expect(one.log).toHaveBeenCalledWith(expect.stringContaining('contact Snap4ID'), { grantId: G });

    const two = setup([G, 'grant-2']);
    two.snap4id.claims.set(G, J1);
    expect(await two.ask(J2)).toEqual(UNLOCKED);
    expect(two.grants.state('grant-2')).toEqual(usedFor(J2));
  });

  it('a late call ties a freed grant to its old photo again: repeating that call brings the grant back', async () => {
    const { ask, grants, snap4id } = setup();
    snap4id.payOtherwise(J1);
    expect(await ask(J1)).toEqual(UNLOCKED);
    snap4id.claims.set(G, J1); // another tab's call for J1, which Snap4ID began before J1 was paid, and never finished
    expect(await ask(J2)).toEqual(UNLOCKED);
    expect(grants.state(G)).toEqual(usedFor(J2));
  });

  it('... and while that repeat has no clear answer, nothing is decided', async () => {
    const { ask, grants, snap4id } = setup();
    snap4id.payOtherwise(J1);
    await ask(J1);
    snap4id.claims.set(G, J1);
    snap4id.faults = ['none', 'lost_before'];
    expect(await ask(J2)).toEqual(TRY_AGAIN);
    expect(grants.state(G)).toEqual(heldFor(J2));
    expect(await ask(J2)).toEqual(UNLOCKED);
  });

  it('a photo that can no longer be paid: refused, and the grant is free', async () => {
    const { ask, grants, snap4id } = setup();
    snap4id.expire(J1);
    expect(await ask(J1)).toEqual(REFUSED);
    expect(grants.state(G)).toEqual(free);
    expect(await ask('photo-unknown')).toEqual(REFUSED);
    expect(await ask(J2)).toEqual(UNLOCKED);
  });

  it('a lost call for a photo that then expired does not block the next photo', async () => {
    const { ask, snap4id } = setup();
    snap4id.faults = ['lost_before'];
    expect(await ask(J1)).toEqual(TRY_AGAIN);
    snap4id.expire(J1);
    expect(await ask(J2)).toEqual(UNLOCKED);
  });

  it.each([
    ['job_not_payable', new JobNotPayableError(error())],
    ['invalid_platform', new InvalidPlatformError(error())],
    ['invalid_argument', new InvalidArgumentError(error(0))],
    ['unauthorized', new UnauthorizedError(error())],
    ['environment_not_allowed', new EnvironmentNotAllowedError(error())],
  ])('refused at the first try with %s: the grant is free, and the reason is logged', async (code, refusal) => {
    const { ask, grants, deps, log } = setup();
    vi.spyOn(deps.client, 'unlock').mockRejectedValue(refusal);
    expect(await ask(J1)).toEqual(REFUSED);
    expect(grants.state(G)).toEqual(free);
    expect(log).toHaveBeenCalledWith('unlock failed', { code, requestId: 'r-1', jobId: J1, grantId: G });
  });

  it('a wrong key says nothing about an earlier call: the grant stays with its photo', async () => {
    const { ask, grants, snap4id, deps } = setup();
    snap4id.faults = ['lost_after'];
    expect(await ask(J1)).toEqual(TRY_AGAIN);
    const unlock = vi.spyOn(deps.client, 'unlock').mockRejectedValue(new UnauthorizedError(error()));
    expect(await ask(J1)).toEqual(REFUSED);
    expect(await ask(J2)).toEqual(REFUSED);
    expect(grants.state(G)).toEqual(heldFor(J1));
    unlock.mockRestore();
    expect(await ask(J1)).toEqual(UNLOCKED);

    // The same when the client itself tried more than once: its first try may have worked.
    const other = setup();
    vi.spyOn(other.deps.client, 'unlock').mockRejectedValue(new UnauthorizedError(error(2)));
    expect(await other.ask(J1)).toEqual(REFUSED);
    expect(other.grants.state(G)).toEqual(heldFor(J1));
  });

  it.each([
    ['server_error', new ServerError(error(4))],
    ['aborted', new AbortedError(error())],
    ['unexpected_response', new UnexpectedResponseError(error())],
  ])('no clear answer (%s): the grant stays with its photo', async (_code, failure) => {
    const { ask, grants, deps } = setup();
    vi.spyOn(deps.client, 'unlock').mockRejectedValue(failure);
    expect(await ask(J1)).toEqual(TRY_AGAIN);
    expect(grants.state(G)).toEqual(heldFor(J1));
  });

  it('stops after 12 seconds in all', async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    const { ask, grants, deps } = setup();
    vi.spyOn(deps.client, 'unlock').mockImplementation(async (_jobId, _input, options) => {
      limit.abort();
      expect(options?.signal?.aborted).toBe(true);
      throw new TransactionAlreadyUsedError(error());
    });
    await ask(J1);
    expect(timeout).toHaveBeenCalledExactlyOnceWith(12_000);
    expect(await ask(J1)).toEqual(TRY_AGAIN);
    expect(grants.state(G).status).not.toBe('free');
  });
});

describe('checkBrowserRequest', () => {
  const portalOrigin = 'https://portal.example';
  const good = { 'x-snap4id-embed': '1', origin: portalOrigin };

  it('accepts the Snap4ID script on your own page', () => {
    expect(checkBrowserRequest(good, { portalOrigin })).toBe(true);
  });

  it.each([
    ['no Snap4ID header', { origin: portalOrigin }],
    ['another header value', { ...good, 'x-snap4id-embed': 'true' }],
    ['no Origin', { 'x-snap4id-embed': '1' }],
    ['another site', { ...good, origin: 'https://evil.example' }],
    ['a site that starts the same', { ...good, origin: `${portalOrigin}.evil.example` }],
    ['http', { ...good, origin: 'http://portal.example' }],
    ['a sandboxed page', { ...good, origin: 'null' }],
    ['two origins', { ...good, origin: [portalOrigin, portalOrigin] }],
  ])('refuses %s', (_name, headers) => {
    expect(checkBrowserRequest(headers, { portalOrigin })).toBe(false);
  });
});
