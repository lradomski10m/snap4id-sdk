/** What the student sees when the unlock is refused, waits for the office, or meets trouble on the way. */
import {
  capture,
  expect,
  expectCompleted,
  expectGrantUsed,
  expectPhotoOnPortal,
  grantsOfAnna,
  logIn,
  openSnap,
  pay,
  snap,
  startButton,
  status,
  test,
} from './fixtures';

const UNLOCK = '**/api/photo/unlock';

test('denied: the package has no photo', async ({ page, stack }) => {
  await logIn(page, 'Jan');
  await openSnap(page, 'modal');
  await capture(page);
  await pay(page, 'partner');
  await expect(status(page)).toHaveText('Not included in your package');
  await expect(snap(page).locator('#btn-purchase')).toBeDisabled();
  expect(stack.jobs()).toMatchObject([{ status: 'payment' }]);
});

test('pending, then the office approves and the open window shows the photo', async ({ page, stack, context }) => {
  await logIn(page, 'Ola');
  await openSnap(page, 'modal');
  const id = await capture(page);
  await pay(page, 'partner');
  await expect(status(page)).toHaveText('Waiting for approval. You may leave');
  expect(stack.jobs()).toMatchObject([{ status: 'payment' }]);

  const office = await context.newPage();
  await office.goto('/office');
  // Closing the tab earlier could cancel the request.
  const approved = office.waitForResponse((response) => response.url().endsWith('/office/approve'));
  await office.locator('li', { hasText: id }).getByRole('button', { name: 'Zatwierdź' }).click();
  await approved;
  await office.close();

  await expectCompleted(page);
  await expectPhotoOnPortal(page);
});

test('Snap4ID answers 503 once: the backend tries again', async ({ page, stack }) => {
  await logIn(page, 'Anna');
  await openSnap(page, 'modal');
  const id = await capture(page);
  await stack.faults([{ status: 503 }]);
  await pay(page, 'partner');
  await expectCompleted(page);
  await expectGrantUsed(stack, id);
});

test('the site answers 503 once: the script tries again', async ({ page, stack }) => {
  let calls = 0;
  await page.route(UNLOCK, (route) => (++calls === 1 ? route.fulfill({ status: 503 }) : route.continue()));
  await logIn(page, 'Anna');
  await openSnap(page, 'modal');
  const id = await capture(page);
  await pay(page, 'partner');
  await expectCompleted(page);
  expect(calls).toBe(2);
  await expectGrantUsed(stack, id);
});

test('503 three times: the script gives up, and the student can try again', async ({ page, stack }) => {
  let calls = 0;
  await page.route(UNLOCK, (route) => (++calls <= 3 ? route.fulfill({ status: 503 }) : route.continue()));
  await logIn(page, 'Anna');
  await openSnap(page, 'modal');
  const id = await capture(page);
  await pay(page, 'partner');
  // 1 s and 3 s between the attempts.
  await expect(status(page)).toHaveText('Could not unlock. Try again', { timeout: 10_000 });
  expect(calls).toBe(3);
  expect(grantsOfAnna(stack)).toEqual([{ status: 'free' }]);

  await pay(page, 'partner');
  await expectCompleted(page);
  await expectGrantUsed(stack, id);
});

test('the answer to the page is lost after the unlock: one grant, one photo', async ({ page, stack }) => {
  const answers: number[] = [];
  await page.route(UNLOCK, async (route) => {
    const response = await route.fetch();
    answers.push(response.status());
    if (answers.length === 1) await route.abort();
    else await route.fulfill({ response });
  });
  await logIn(page, 'Anna');
  await openSnap(page, 'modal');
  const id = await capture(page);
  await pay(page, 'partner');
  await expectCompleted(page);
  await expect.poll(() => answers).toEqual([200, 200]);
  await expectGrantUsed(stack, id);
});

test("Snap4ID's answer to the backend is lost after the unlock: one grant, one photo", async ({ page, stack }) => {
  await logIn(page, 'Anna');
  await openSnap(page, 'modal');
  const id = await capture(page);
  await stack.faults([{ drop: true }]);
  await pay(page, 'partner');
  await expectCompleted(page);
  await expectPhotoOnPortal(page);
  await expectGrantUsed(stack, id);
});

test('one brief transaction_already_used does not cost the grant', async ({ page, stack }) => {
  await logIn(page, 'Anna');
  await openSnap(page, 'modal');
  const id = await capture(page);
  await stack.faults([{ code: 'transaction_already_used' }]);
  await pay(page, 'partner');
  await expectCompleted(page);
  await expectGrantUsed(stack, id);
});

test('a double click opens one window and unlocks one photo', async ({ page, stack, seen }) => {
  await logIn(page, 'Anna');
  await startButton(page).dblclick();
  await expect(page.locator('iframe')).toHaveCount(1);
  await expect(page.locator('dialog')).toHaveCount(1);
  await expect(status(page)).toHaveText('Connected to the host');
  const id = await capture(page);
  await snap(page).locator('#btn-purchase').dblclick();
  await expectCompleted(page);
  await expectPhotoOnPortal(page);
  // The window stays open: after a double click that put an iframe under the pointer, Playwright's Firefox can lose the
  // next click (also on a page without Snap4ID).
  await expect(page.locator('iframe')).toHaveCount(1);
  expect(seen.of('completed')).toHaveLength(1);
  expect(stack.jobs()).toHaveLength(1);
  await expectGrantUsed(stack, id);
});
