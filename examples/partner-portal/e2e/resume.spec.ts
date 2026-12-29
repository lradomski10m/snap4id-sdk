/**
 * An unfinished job is continued, never silently replaced: the same job id, one `onJobCreated`, one job on Snap4ID.
 * And the opposite: after completion and after `destroy()`, opening starts a new job.
 */
import type { Page } from '@playwright/test';
import {
  capture,
  closeSnap,
  DISPLAYS,
  expect,
  expectCompleted,
  expectGrantUsed,
  expectJob,
  expectPhotoOnPortal,
  logIn,
  markFrame,
  openSnap,
  pay,
  portalFor,
  snap,
  START,
  startButton,
  status,
  test,
  type Display,
  type Recorder,
} from './fixtures';
import type { Stack } from './stack';

/** Finishes the job the test started, and checks that there never was a second one. */
function expectOneJob(stack: Stack, seen: Recorder, id: string): void {
  expect(seen.of('job-created').map((e) => e.detail.jobId)).toEqual([id]);
  expect(seen.of('completed').map((e) => e.detail.jobId)).toEqual([id]);
  expect(stack.jobs()).toMatchObject([{ jobId: id, status: 'paid' }]);
}

/** Takes the iframe out of its parent and puts it back, which makes the browser load its first address again. */
const reinsertFrame = (page: Page) =>
  page.evaluate(() => {
    const roots = [document, ...[...document.querySelectorAll('*')].flatMap((e) => e.shadowRoot ?? [])];
    const frame = roots.map((root) => root.querySelector('iframe')).find(Boolean)!;
    const parent = frame.parentNode!;
    frame.remove();
    parent.append(frame);
  });

for (const display of DISPLAYS) {
  test.describe(display, () => {
    test(`close and open again`, async ({ page, stack, seen }) => {
      await logIn(page, 'Anna', display);
      await openSnap(page, display);
      const id = await capture(page);
      await closeSnap(page, display);
      expect(seen.of('close').map((e) => e.detail.jobId)).toEqual([id]);

      await startButton(page).click();
      await expectJob(page, id);
      await expect(page.locator('iframe')).toHaveAttribute('src', new RegExp(`/job/${id}$`));
      await pay(page, 'partner');
      await expectCompleted(page);
      expectOneJob(stack, seen, id);
    });

    test('the portal moves the element and recreates the iframe', async ({ page, stack, seen }) => {
      await logIn(page, 'Anna', display);
      await openSnap(page, display);
      const id = await capture(page);

      const moved = await markFrame(page);
      await page.evaluate(() => document.querySelector('header')!.append(document.querySelector('[data-snap4id]')!));
      // Inline, the iframe travels with the element and loads again; the window is not inside the element.
      await expect.poll(moved).toBe(display === 'inline');
      await expectJob(page, id);

      const recreated = await markFrame(page);
      await reinsertFrame(page);
      await expect.poll(recreated).toBe(true);
      await expectJob(page, id);
      await expect(page.locator('iframe')).toHaveAttribute('src', new RegExp(`/job/${id}$`));

      await pay(page, 'partner');
      await expectCompleted(page);
      await expectPhotoOnPortal(page);
      await expect(page.locator('iframe')).toHaveCount(1);
      expectOneJob(stack, seen, id);
    });

    test('the iframe reloads while the site is unlocking', async ({ page, stack, seen }) => {
      await logIn(page, 'Anna', display);
      await openSnap(page, display);
      const id = await capture(page);
      await stack.faults([{ delayMs: 3000 }]);
      const asked = page.waitForRequest('**/api/photo/unlock');
      await pay(page, 'partner');
      await asked;

      const reloaded = await markFrame(page);
      await snap(page)
        .locator('body')
        .evaluate(() => void setTimeout(() => location.reload()));
      await expect.poll(reloaded).toBe(true);
      // The new page found the job unpaid, so the unlock was still on its way.
      await expectJob(page, id);
      expect(stack.jobs()).toMatchObject([{ status: 'payment' }]);

      await expectCompleted(page);
      await expectPhotoOnPortal(page);
      expectOneJob(stack, seen, id);
      await expectGrantUsed(stack, id);
    });

    test.describe('the user pays', () => {
      test.use({ portalEnv: portalFor('snap4id') });

      test('the iframe reloads during payment', async ({ page, stack, seen }) => {
        await logIn(page, 'Anna', display);
        await openSnap(page, display);
        const id = await capture(page);
        await snap(page).locator('#btn-pay-declined').click();
        await expect(status(page)).toHaveText('Payment declined. Try again');

        const reloaded = await markFrame(page);
        await snap(page)
          .locator('body')
          .evaluate(() => void setTimeout(() => location.reload()));
        await expect.poll(reloaded).toBe(true);
        await expect(status(page)).toHaveText('Connected to the host');
        await expectJob(page, id);
        await pay(page, 'snap4id');
        await expectCompleted(page);
        expectOneJob(stack, seen, id);
      });
    });

    test('a full page reload, with the job id the portal saved', async ({ page, stack, seen }) => {
      await logIn(page, 'Anna', display);
      await openSnap(page, display);
      const id = await capture(page);
      await page.reload();
      await expect(page.locator('[data-snap4id]')).toHaveAttribute('data-job-id', id);
      if (display === 'modal') await startButton(page).click();
      await expectJob(page, id);
      await pay(page, 'partner');
      await expectCompleted(page);
      expectOneJob(stack, seen, id);
    });

    test('after completion, opening starts a new job', async ({ page, stack, seen }) => {
      await logIn(page, 'Anna', display);
      await openSnap(page, display);
      const first = await capture(page);
      await pay(page, 'partner');
      await expectCompleted(page);
      await closeSnap(page, display);

      await startButton(page).click();
      await expect(status(page)).toHaveText('Connected to the host');
      await expect(page.locator('iframe')).toHaveAttribute('src', /\/embed\/test-web-partner$/);
      const second = await capture(page);
      expect(second).not.toBe(first);
      expect(seen.of('job-created').map((e) => e.detail.jobId)).toEqual([first, second]);
      expect(stack.jobs()).toHaveLength(2);
    });

    test('after destroy(), opening starts a new job', async ({ page, stack, seen }) => {
      await logIn(page, 'Anna', 'js');
      await openByApi(page, display);
      const first = await capture(page);
      // The control: a close() remembers the job.
      await page.evaluate(() => (window as unknown as ApiWindow).handle.close());
      await openByApi(page, display);
      await expectJob(page, first);
      expect(stack.jobs()).toHaveLength(1);

      await page.evaluate(() => (window as unknown as ApiWindow).handle.destroy());
      await expect(page.locator('iframe')).toHaveCount(0);
      await openByApi(page, display);
      await expect(page.locator('iframe')).toHaveAttribute('src', /\/embed\/test-web-partner$/);
      const second = await capture(page);
      expect(second).not.toBe(first);
      expect(stack.jobs()).toHaveLength(2);
      expect(seen.violations).toEqual([]);
    });
  });
}

for (const display of DISPLAYS) {
  test(`a cached copy of the page leaves no dead button or iframe behind, ${display}`, async ({ page }) => {
    await logIn(page, 'Anna', display);
    await openSnap(page, display);
    await closeAndRestore(page, display);

    await expect(page.locator('[data-snap4id] > *')).toHaveCount(1);
    await openSnap(page, display);
    await capture(page);
  });
}

/** What Turbo or htmx do when going back: the element is replaced by a copy of its markup, without the listeners. */
async function closeAndRestore(page: Page, display: Display): Promise<void> {
  // Inline, the copy is taken with the iframe in place.
  if (display === 'modal') await closeSnap(page, display);
  await expect(page.locator('[data-snap4id] > *')).toHaveCount(1);
  await page.evaluate(() => {
    const element = document.querySelector('[data-snap4id]')!;
    element.replaceWith(element.cloneNode(true));
  });
}

test('a job id that ended as not found is ignored until the page reloads', async ({ page, stack, seen }) => {
  const gone = 'eu-00000000-0000-4000-8000-000000000000';
  const open = () =>
    page.evaluate((jobId) => {
      const win = window as unknown as ApiWindow;
      win.handle = win.Snap4ID.open({
        partnerId: 'test-web-partner',
        unlockUrl: '/api/photo/unlock',
        jobId,
        onError: (error: { code: string }) => void (win.failed = error.code),
      });
    }, gone);
  const frame = page.locator('iframe');
  await logIn(page, 'Anna', 'js');
  await page.waitForFunction(() => 'Snap4ID' in window);
  await open();
  await expect(frame).toHaveAttribute('src', new RegExp(`/job/${gone}$`));
  await expect.poll(() => page.evaluate(() => (window as unknown as ApiWindow).failed)).toBe('job_not_found');

  await page.evaluate(() => (window as unknown as ApiWindow).handle.close());
  await open();
  await expect(frame).toHaveAttribute('src', /\/embed\/test-web-partner$/);
  await expect(status(page)).toHaveText('Connected to the host');

  await page.reload();
  await page.waitForFunction(() => 'Snap4ID' in window);
  await open();
  await expect(frame).toHaveAttribute('src', new RegExp(`/job/${gone}$`));
  expect(stack.jobs()).toEqual([]);
  expect(seen.violations).toEqual([]);
});

test.describe('React', () => {
  test('inline: the finished photo stays when the site clears the saved job id', async ({ page, stack }) => {
    await logIn(page, 'Anna');
    await page.goto('/__e2e/react-saved-job');
    await openSnap(page, 'inline');
    const id = await capture(page);
    await expect(page.locator('#saved')).toHaveText(id);
    const reloaded = await markFrame(page);
    await pay(page, 'partner');
    await expect(page.locator('#saved')).toHaveText('nothing saved');
    await expectCompleted(page);
    await expect(snap(page).locator('#files a')).not.toHaveCount(0);
    expect(await reloaded()).toBe(false);
    expect(stack.jobs()).toMatchObject([{ jobId: id, status: 'paid' }]);
  });

  test('two buttons on one page make two photos', async ({ page, stack }) => {
    const press = async (name: string) => {
      await page.getByRole('button', { name }).click();
      await expect(status(page)).toHaveText(/^(Connected to the host|Processed)$/);
    };
    await logIn(page, 'Anna');
    await page.goto('/__e2e/react-two-buttons');
    await press('First photo');
    const first = await capture(page);
    await closeSnap(page, 'modal');

    await press('Second photo');
    await expect(page.locator('iframe')).toHaveAttribute('src', /\/embed\/test-web-partner$/);
    const second = await capture(page);
    expect(second).not.toBe(first);
    await closeSnap(page, 'modal');

    // And each button still has its own.
    await press('First photo');
    await expectJob(page, first);
    expect(stack.jobs()).toHaveLength(2);
  });
});

interface ApiWindow {
  handle: { close(): void; destroy(): void };
  target?: HTMLElement;
  failed?: string;
  Snap4ID: {
    open(options: object): ApiWindow['handle'];
    mount(element: HTMLElement, options: object): ApiWindow['handle'];
  };
}

/** `Snap4ID.open` or `Snap4ID.mount` on the portal's page, again with the same target. */
async function openByApi(page: Page, display: Display): Promise<void> {
  await expect(page.locator('#open-photo')).toHaveText(START);
  await page.waitForFunction(() => 'Snap4ID' in window);
  await page.evaluate((inline) => {
    const win = window as unknown as ApiWindow;
    const options = {
      partnerId: 'test-web-partner',
      unlockUrl: '/api/photo/unlock',
      // The portal's part of `onJobCreated`, which `capture` waits for.
      onJobCreated: (detail: { jobId: string }) =>
        void fetch('/api/photo/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Snap4ID-Embed': '1' },
          body: JSON.stringify({ jobId: detail.jobId }),
        }),
    };
    if (!inline) win.handle = win.Snap4ID.open(options);
    else {
      if (!win.target) {
        win.target = document.createElement('div');
        document.querySelector('main')!.append(win.target);
      }
      win.handle = win.Snap4ID.mount(win.target, options);
    }
  }, display === 'inline');
  await expect(status(page)).toHaveText(/Connected to the host|Processed/);
}
