/** Who Snap4ID works for, and who can't talk to the window on the portal's page. */
import {
  createWebToHost,
  HostToWeb,
  PurchaseStatus,
  WebToHost,
  type Artifact,
} from '@snap4id-sdk/embed-protocol';
import type { Frame, Page } from '@playwright/test';
import {
  capture,
  DISPLAYS,
  expect,
  expectJob,
  logIn,
  openSnap,
  portalFor,
  snap,
  startButton,
  status,
  test,
} from './fixtures';

const NOT_ALLOWED = 'This site is not allowed to use Snap4ID';

test.describe('a site Snap4ID does not list', () => {
  test.use({ portalEnv: { SNAP4ID_PARTNER_ID: 'test-web-other-site' } });

  for (const display of DISPLAYS) {
    test(`gets a refusal and no job, ${display}`, async ({ page, stack, seen }) => {
      await logIn(page, 'Anna', display);
      if (display === 'modal') await startButton(page).click();
      await expect(snap(page).locator('#refused')).toHaveText(NOT_ALLOWED);
      await expect(snap(page).locator('#btn-create')).toBeHidden();
      await expect.poll(() => seen.of('error').map((e) => e.detail.code)).toEqual(['origin_not_allowed']);
      expect(stack.jobs()).toEqual([]);
    });
  }
});

test('a sandboxed page, whose origin is null, gets nothing', async ({ page, stack, seen }) => {
  await page.clock.install();
  await page.goto('/__e2e/sandboxed');
  await page.getByRole('button', { name: 'Take ID photo' }).click();
  // The sandbox covers the iframe too: Snap4ID's page has no origin of its own there and never gets going.
  await expect(page.locator('iframe')).toHaveCount(1);
  await expect(snap(page).locator('#btn-create')).toBeHidden();
  expect(seen.of('error')).toEqual([]);
  await page.clock.fastForward(20_000);
  await expect(page.getByRole('alert')).toContainText('didn’t load');
  await expect.poll(() => seen.of('error').map((e) => e.detail.code)).toEqual(['load_timeout']);
  await expect(page.locator('iframe')).toHaveCount(0);
  expect(stack.jobs()).toEqual([]);
});

test('another site can not frame the portal', async ({ page, stack }) => {
  const asked: string[] = [];
  page.on('request', (request) => void asked.push(request.url().replace(stack.portal, '')));
  await page.goto(`${stack.hostile}/__e2e/framing-student`);
  await page.waitForLoadState('load');
  // The frame asked for the page and then showed none of it: not even its style sheet was loaded. What is inside a
  // blocked frame can't be asked: Playwright's Firefox never answers.
  expect(asked).toContain('/');
  expect(asked).not.toContain('/portal.css');
  // The control: shown, the same page does load it.
  await page.goto('/');
  await expect.poll(() => asked).toContain('/portal.css');
});

test('Snap4ID refuses when another site frames an unprotected page of the portal', async ({ page, stack }) => {
  // The control: on its own, the same page works.
  await page.goto('/__e2e/bare');
  await page.getByRole('button', { name: 'Take ID photo' }).click();
  await expect(status(page)).toHaveText('Connected to the host');

  await page.goto(`${stack.hostile}/__e2e/framing-bare`);
  const portal = page.frameLocator('iframe');
  await portal.getByRole('button', { name: 'Take ID photo' }).click();
  const framed = portal.frameLocator('iframe');
  await expect(framed.locator('#refused')).toHaveText(NOT_ALLOWED);
  await expect(framed.locator('#btn-create')).toBeHidden();
  expect(stack.jobs()).toEqual([]);
});

const PAYMENT_REF = '7c0b6f2e-3f1a-4f53-9a7e-2d1c0b6e9a10';
const ARTIFACT: Artifact = {
  code: 'photo-main',
  title: 'Photo',
  filename: 'forged.jpg',
  mimeType: 'image/jpeg',
  url: 'https://evil.example/forged.jpg',
  expiresAt: '2099-01-01T00:00:00.000Z',
};

/** Messages as the real page sends them: from its iframe they would do what they say. */
const fromPage = (jobId: string) => [
  createWebToHost(WebToHost.jobCompleted, { jobId, orderCode: 'FORGED', artifacts: [ARTIFACT] }),
  createWebToHost(WebToHost.purchaseRequest, { jobId, paymentRef: PAYMENT_REF }, { surface: 'web' }),
  createWebToHost(WebToHost.close, {}),
];

const post = (frame: Frame | Page, messages: object[], to: 'self' | 'parent') =>
  frame.evaluate(
    ([list, target]) => {
      const receiver = target === 'self' ? window : window.parent;
      for (const message of list) receiver.postMessage(JSON.stringify(message), '*');
      receiver.postMessage({ snap4id: 'ready', v: 1 }, '*');
    },
    [messages, to] as const,
  );

for (const display of DISPLAYS) {
  test(`forged messages change nothing, ${display}`, async ({ page, stack, seen }) => {
    let unlocks = 0;
    page.on('request', (request) => void (request.url().endsWith('/api/photo/unlock') && unlocks++));
    await logIn(page, 'Anna', display);
    await openSnap(page, display);
    const id = await capture(page);
    const real = page.frames().find((frame) => frame.url().startsWith(`${stack.snap4id}/embed/`))!;

    // Another iframe, even one of Snap4ID's own origin.
    await page.evaluate(async (src) => {
      const other = document.createElement('iframe');
      other.name = 'other';
      other.src = src;
      other.hidden = true;
      await new Promise((resolve) => {
        other.onload = resolve;
        document.querySelector('footer')!.append(other);
      });
    }, `${stack.snap4id}/web-embed/v1.js`);
    const other = page.frame({ name: 'other' })!;
    await post(page, fromPage(id), 'self');
    await post(other, fromPage(id), 'parent');
    // Towards Snap4ID's page: an answer only the site may give, sent by someone else.
    const answer = JSON.stringify({
      ...createWebToHost(WebToHost.close, {}),
      type: HostToWeb.purchaseResult,
      payload: { jobId: id, paymentRef: PAYMENT_REF, status: PurchaseStatus.succeeded },
    });
    await other.evaluate((json) => window.parent.frames[0]!.postMessage(json, '*'), answer);
    // Messages are delivered in order: a marker sent after them has arrived only when they all have.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          window.addEventListener('message', (event) => event.data === 'marker' && resolve());
          window.postMessage('marker', '*');
        }),
    );

    await expectJob(page, id);
    await expect(status(page)).toHaveText('Processed');
    await expect(page.locator('#photo-status')).toContainText('Zdjęcie: brak');
    expect(seen.of('completed')).toEqual([]);
    expect(seen.of('close')).toEqual([]);
    expect(unlocks).toBe(0);

    // The control: the same message from the real iframe is taken.
    await post(real, fromPage(id).slice(0, 1), 'parent');
    await expect.poll(() => seen.of('completed').map((e) => e.detail.jobId)).toEqual([id]);
    expect(stack.jobs()).toMatchObject([{ status: 'processed' }]);
  });
}

test.describe('the user pays', () => {
  test.use({ portalEnv: portalFor('snap4id') });

  test('the site cannot say the photo is paid', async ({ page, stack }) => {
    await logIn(page, 'Anna');
    await openSnap(page, 'modal');
    const id = await capture(page);
    // The site's own page is the one sender Snap4ID's page listens to: saying "paid" still unlocks nothing.
    const answer = {
      ...createWebToHost(WebToHost.close, {}),
      type: HostToWeb.purchaseResult,
      payload: { jobId: id, paymentRef: PAYMENT_REF, status: PurchaseStatus.succeeded },
    };
    await page.evaluate(
      ([json, origin]) => {
        const roots = [...document.querySelectorAll('*')].flatMap((e) => e.shadowRoot ?? []);
        const frame = roots.map((root) => root.querySelector('iframe')).find(Boolean)!;
        frame.contentWindow!.postMessage(json, origin);
      },
      [JSON.stringify(answer), stack.snap4id] as const,
    );
    await expect(status(page)).toHaveText('Unlocked, waiting for the photo…');
    await expect(snap(page).locator('#files')).toHaveCount(0);
    expect(stack.jobs()).toMatchObject([{ status: 'processed' }]);
  });
});
