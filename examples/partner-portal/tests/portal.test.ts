import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JOB, PHOTO, SNAP4ID, startPortal, type Portal } from './portal';

let portal: Portal;
afterEach(() => portal.stop());

const copied = () => vi.waitFor(() => expect(portal.state.data.jobs[JOB]!.files).toEqual([PHOTO]));

describe('pages', () => {
  it('sends the strict policy, with payment permission only when students pay in the window', async () => {
    portal = await startPortal();
    const { headers } = await portal.request('/');
    expect(headers.get('content-security-policy')).toContain(`script-src 'self' ${SNAP4ID}; frame-src ${SNAP4ID}`);
    expect(headers.get('content-security-policy')).not.toContain('unsafe');
    expect(headers.get('permissions-policy')).toBe(`camera=(self "${SNAP4ID}")`);
    await portal.stop();
    portal = await startPortal({ payment: 'snap4id' });
    expect((await portal.request('/')).headers.get('permissions-policy')).toContain(
      `payment=(self "${SNAP4ID}" "https://js.stripe.com")`,
    );
  });

  it('puts Snap4ID on the page in each way, with the unfinished job until it is gone', async () => {
    portal = await startPortal();
    const anna = await portal.login('anna');
    const page = (await anna.get('/student')).text;
    expect(page).toContain(`<script src="${SNAP4ID}/web-embed/v1.js" async></script>`);
    expect(page).toContain('data-snap4id="test-web-partner" data-unlock-url="/api/photo/unlock"');
    expect(page).not.toContain('data-job-id');
    expect((await anna.get('/student?view=inline')).text).toContain('data-display="inline"');
    expect((await anna.get('/student?view=js')).text).toContain('id="open-photo" data-partner="test-web-partner"');

    const overlay = (await anna.get('/student?view=overlay')).text;
    expect(overlay).toContain('<dialog id="photo-dialog"');
    expect(overlay).toContain('id="open-photo" data-partner="test-web-partner"');
    expect(overlay).toContain('<script src="/own-window.js" type="module">');
    expect(overlay).not.toContain('/student.js');

    const react = (await anna.get('/student?view=react')).text;
    expect(react).toContain('<script src="/react-view.js" type="module">');
    expect(react).not.toContain('v1.js');

    await anna.job(JOB);
    expect((await anna.get('/student')).text).toContain(`data-job-id="${JOB}"`);
    await anna.job(JOB, { gone: true });
    expect((await anna.get('/student')).text).not.toContain('data-job-id');
  });

  it('gives no unlock URL when the student pays', async () => {
    portal = await startPortal({ payment: 'snap4id', partnerId: 'test-web-snap4id' });
    const anna = await portal.login('anna');
    expect((await anna.get('/student')).text).not.toContain('data-unlock-url');
  });

  it('sends a visitor without a login to the login page, and serves its scripts and style', async () => {
    portal = await startPortal();
    expect((await portal.request('/student')).status).toBe(303);
    expect((await portal.request('/student.js')).text).toContain('snap4id:job-created');
    expect((await portal.request('/own-window.js')).text).toContain('Snap4ID.mount');
    expect((await portal.request('/events.js')).text).toContain('/api/photo/jobs');
    expect((await portal.request('/react-view.js')).text).toContain('react-photo');
    expect((await portal.request('/portal.css')).status).toBe(200);
    expect((await portal.request('/../src/config.ts')).status).toBe(404);
  });

  it('keeps sessions over HTTPS in a Secure cookie', async () => {
    portal = await startPortal();
    const answer = await portal.office('/login', 'student=anna');
    expect(answer.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Lax; Secure$/);
  });
});

describe('POST /api/photo/jobs', () => {
  it("takes a job of this school, once: another student can't claim it", async () => {
    portal = await startPortal();
    const anna = await portal.login('anna');
    const jan = await portal.login('jan');
    expect((await anna.job('eu-9b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b')).status).toBe(404);
    expect((await anna.job(JOB)).status).toBe(200);
    expect((await anna.job(JOB)).status).toBe(200);
    expect((await jan.job(JOB)).status).toBe(404);
    expect(portal.state.data.jobs[JOB]!.userId).toBe('anna');
  });
});

describe('POST /webhooks/snap4id', () => {
  it.each(['partner', 'snap4id'] as const)('copies the photo, once per event (payment: %s)', async (payment) => {
    portal = await startPortal({ payment });
    const anna = await portal.login('anna');
    const jan = await portal.login('jan');
    await anna.job(JOB);
    portal.api.paid.add(JOB);

    expect((await portal.webhook(JOB, payment)).body).toEqual({ duplicate: false });
    expect((await portal.webhook(JOB, payment)).body).toEqual({ duplicate: true });
    await copied();
    expect(Object.values(portal.state.data.webhooks)).toMatchObject([{ jobId: JOB, payment, deliveries: 2 }]);
    expect(existsSync(join(portal.config.dataDir, 'files', JOB, PHOTO))).toBe(true);

    expect((await anna.get(`/files/${JOB}/${PHOTO}`)).text).toBe('JPEG-BYTES');
    expect((await jan.get(`/files/${JOB}/${PHOTO}`)).status).toBe(404);
    expect((await portal.request(`/files/${JOB}/${PHOTO}`)).status).toBe(404);
  });

  it('rejects a changed body', async () => {
    portal = await startPortal();
    expect((await portal.webhook(JOB, 'partner', true)).status).toBe(401);
    expect(portal.state.data.webhooks).toEqual({});
  });

  it('keeps a paid job for the student who reports it afterwards', async () => {
    portal = await startPortal({ payment: 'snap4id' });
    portal.api.paid.add(JOB);
    await portal.webhook(JOB, 'snap4id');
    const anna = await portal.login('anna');
    await anna.job(JOB);
    await copied();
    expect((await anna.get('/student/photo')).text).toContain(PHOTO);
  });
});
