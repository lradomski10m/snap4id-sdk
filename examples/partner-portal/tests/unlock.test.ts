import { JobNotPayableError, NetworkError } from '@snap4id-sdk/partner-api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JOB, JOB_2, ORIGIN, REF, startPortal, type Portal } from './portal';

let portal: Portal;
beforeEach(async () => {
  portal = await startPortal();
});
afterEach(() => portal.stop());

const UNLOCKED = { status: 'unlocked' };

describe('POST /api/photo/unlock: the checks, in order', () => {
  it('401 without a login', async () => {
    const answer = await portal.request('/api/photo/unlock', { method: 'POST', body: '{}' });
    expect(answer.status).toBe(401);
  });

  it('403 without the script header or from another site, before anything else is looked at', async () => {
    const anna = await portal.login('anna');
    await anna.job(JOB);
    const body = { jobId: JOB, paymentRef: REF };
    const noHeader = await anna.post('/api/photo/unlock', body, { cookie: anna.cookie, origin: ORIGIN });
    const otherSite = await anna.post('/api/photo/unlock', body, {
      cookie: anna.cookie,
      origin: 'https://evil.example',
      'x-snap4id-embed': '1',
    });
    expect([noHeader.status, otherSite.status]).toEqual([403, 403]);
    // Not the script's "denied": nothing says the student's package lacks a photo.
    expect(otherSite.body).toEqual({ error: 'forbidden' });
    expect(portal.api.unlocks).toEqual([]);
  });

  it('404 for a job of nobody or of another student, and no grant is spent', async () => {
    const anna = await portal.login('anna');
    const jan = await portal.login('jan');
    expect((await anna.unlock(JOB)).status).toBe(404);
    await jan.job(JOB);
    expect((await anna.unlock(JOB)).status).toBe(404);
    expect(portal.api.unlocks).toEqual([]);
    expect(portal.state.data.grants.anna![0]!.state).toEqual({ status: 'free' });
  });

  it('400 for a body that is not a job id and a payment ref', async () => {
    const anna = await portal.login('anna');
    expect((await anna.post('/api/photo/unlock', { jobId: '../x', paymentRef: REF })).status).toBe(400);
  });
});

describe('the three students', () => {
  it('Anna: one photo is in the package; a second job is denied', async () => {
    const anna = await portal.login('anna');
    await anna.job(JOB);
    const grant = portal.state.data.grants.anna![0]!;
    expect((await anna.unlock(JOB)).body).toEqual(UNLOCKED);
    expect(portal.api.unlocks[0]).toEqual({
      jobId: JOB,
      input: { payment_ref: REF, platform: 'web', transaction_id: grant.id, environment: 'sandbox' },
    });
    expect(grant.state).toEqual({ status: 'used', jobId: JOB });

    await anna.job(JOB_2);
    const second = await anna.unlock(JOB_2);
    expect([second.status, second.body]).toEqual([403, { status: 'denied' }]);
    expect((await anna.unlock(JOB)).body).toEqual(UNLOCKED);
    await vi.waitFor(async () => expect((await anna.get('/student/photo')).text).toContain('ABC123'));
  });

  it('Jan: not in the package', async () => {
    const jan = await portal.login('jan');
    await jan.job(JOB);
    expect((await jan.unlock(JOB)).status).toBe(403);
    expect(portal.api.unlocks).toEqual([]);
  });

  it('the office cannot approve a request that does not exist', async () => {
    for (const job of ['__proto__', 'constructor', JOB])
      expect((await portal.office('/office/approve', `job=${job}`)).status).toBe(303);
    expect(({} as { granted?: boolean }).granted).toBeUndefined();
    expect(Object.keys(portal.state.data.grants)).not.toContain('undefined');
    expect(portal.api.unlocks).toEqual([]);
  });

  it('Ola: pending, then the office approves and the server unlocks by itself', async () => {
    const ola = await portal.login('ola');
    await ola.job(JOB);
    const answer = await ola.unlock(JOB);
    expect([answer.status, answer.body]).toEqual([202, { status: 'pending' }]);
    expect((await portal.request('/office')).text).toContain(JOB);
    expect(portal.api.unlocks).toEqual([]);

    expect((await portal.office('/office/approve', `job=${JOB}`, 'https://evil.example')).status).toBe(403);
    expect((await portal.office('/office/approve', `job=${JOB}`)).status).toBe(303);
    expect(portal.api.unlocks).toHaveLength(1);
    expect(portal.state.data.approvals).toEqual({});
    // Her open window asks again, for example after a reload.
    expect((await ola.unlock(JOB)).body).toEqual(UNLOCKED);
  });

  it('keeps one grant when an approval has to be repeated after a lost answer', async () => {
    const ola = await portal.login('ola');
    await ola.job(JOB);
    await ola.unlock(JOB);
    portal.api.failures.push(new NetworkError({ operation: 'unlockJob', attempts: 4 }));
    await portal.office('/office/approve', `job=${JOB}`);
    expect(portal.state.data.approvals[JOB]).toMatchObject({ granted: true });
    await portal.office('/office/approve', `job=${JOB}`);
    expect(portal.state.data.grants.ola).toHaveLength(1);
    expect(portal.state.data.grants.ola![0]!.state).toEqual({ status: 'used', jobId: JOB });
  });
});

describe('failures', () => {
  it('503 keeps the grant for this job, and the retry spends the same one', async () => {
    const anna = await portal.login('anna');
    await anna.job(JOB);
    portal.api.failures.push(new NetworkError({ operation: 'unlockJob', attempts: 4 }));
    expect((await anna.unlock(JOB)).status).toBe(503);
    expect(portal.state.data.grants.anna![0]!.state).toMatchObject({ status: 'reserved', jobId: JOB });
    expect((await anna.unlock(JOB)).body).toEqual(UNLOCKED);
    expect(new Set(portal.api.unlocks.map((u) => u.input.transaction_id)).size).toBe(1);
  });

  it('frees the grant when Snap4ID refuses the job', async () => {
    const anna = await portal.login('anna');
    await anna.job(JOB);
    portal.api.failures.push(new JobNotPayableError({ operation: 'unlockJob', attempts: 1 }));
    expect((await anna.unlock(JOB)).status).toBe(500);
    expect(portal.state.data.grants.anna![0]!.state).toEqual({ status: 'free' });
  });

  it('spends one grant once for two requests at the same time', async () => {
    const anna = await portal.login('anna');
    await anna.job(JOB);
    await anna.job(JOB_2);
    const answers = await Promise.all([anna.unlock(JOB), anna.unlock(JOB_2)]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 403]);
  });
});
