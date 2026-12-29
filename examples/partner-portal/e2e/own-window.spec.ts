/** Snap4ID in the portal's own window: `Snap4ID.mount` inside the school's `<dialog>` (`public/own-window.js`). */
import {
  capture,
  closeSnap,
  expect,
  expectCompleted,
  expectJob,
  focused,
  logIn,
  openSnap,
  pageCloses,
  pay,
  scan,
  snap,
  startButton,
  test,
} from './fixtures';

test('closed in each way, the same photo goes on; a finished one does not', async ({ page, stack, seen }) => {
  const dialog = page.locator('#photo-dialog');
  await logIn(page, 'Anna', 'overlay');
  await openSnap(page, 'modal');
  const id = await capture(page);

  const ways = {
    'the portal’s button': () => closeSnap(page, 'modal'),
    'Esc on the portal’s button': async () => {
      await page.locator('#close-photo').focus();
      await page.keyboard.press('Escape');
    },
    'the page itself': () => pageCloses(page, () => snap(page).locator('#btn-close').click()),
  };
  for (const [way, close] of Object.entries(ways)) {
    await test.step(way, async () => {
      await close();
      await expect(dialog).toBeHidden();
      // Nothing is left behind: no iframe, and not the script's own start button either.
      await expect(page.locator('#photo > *')).toHaveCount(0);
      expect(await focused(page)).toBe(await startButton(page).innerText());
      await startButton(page).click();
      await expectJob(page, id);
    });
  }

  await page.reload();
  await startButton(page).click();
  await expectJob(page, id);
  await pay(page, 'partner');
  await expectCompleted(page);
  await closeSnap(page, 'modal');
  expect(stack.jobs()).toMatchObject([{ jobId: id, status: 'paid' }]);

  await openSnap(page, 'modal');
  await expect(page.locator('iframe')).toHaveAttribute('src', /\/embed\/test-web-partner$/);
  expect(seen.violations).toEqual([]);
});

test('Esc pressed inside the page does not reach the portal', async ({ page, seen }) => {
  await logIn(page, 'Anna', 'overlay');
  await openSnap(page, 'modal');
  await snap(page).locator('#btn-step-capture').focus();
  await page.keyboard.press('Escape');
  // The page answers in order: once this press arrived, an earlier close would have too.
  await snap(page).locator('#btn-step-capture').click();
  await capture(page);
  await expect(page.locator('#photo-dialog')).toBeVisible();
  expect(seen.of('close')).toEqual([]);
});

test('fills the window, keeps the page behind still, accessibility', async ({ page }) => {
  await logIn(page, 'Anna', 'overlay');
  const warnings: string[] = [];
  page.on('console', (message) => message.type() === 'warning' && warnings.push(message.text()));
  const { width, height } = page.viewportSize()!;
  await openSnap(page, 'modal');

  const frame = (await page.locator('iframe').boundingBox())!;
  const header = (await page.locator('.dialog-header').boundingBox())!;
  expect(frame.width).toBe(Math.min(width, 960));
  expect(Math.round(header.height + frame.height)).toBe(Math.min(height, 900));
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).toBe('hidden');
  expect(warnings.filter((text) => /snap4id/i.test(text))).toEqual([]);
  expect(await scan(page)).toEqual([]);

  await closeSnap(page, 'modal');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe('hidden');
  expect(await scan(page)).toEqual([]);
});
