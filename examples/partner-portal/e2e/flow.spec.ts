/** The whole flow, in both displays and payment modes, and through each way of integrating. */
import {
  capture,
  closeSnap,
  DISPLAYS,
  expect,
  expectCompleted,
  expectGrantUsed,
  expectPhotoOnPortal,
  grantsOfAnna,
  logIn,
  openSnap,
  pay,
  PAYMENTS,
  portalFor,
  test,
} from './fixtures';

for (const payment of PAYMENTS) {
  test.describe(`${payment} pays`, () => {
    test.use({ portalEnv: portalFor(payment) });

    for (const display of DISPLAYS) {
      test(`full run, ${display}`, async ({ page, stack, seen }) => {
        await logIn(page, 'Anna', display);
        await openSnap(page, display);
        const id = await capture(page);
        await pay(page, payment);
        await expectCompleted(page);
        await expectPhotoOnPortal(page);
        await closeSnap(page, display);

        expect(seen.of('job-created').map((e) => e.detail.jobId)).toEqual([id]);
        expect(seen.of('completed').map((e) => e.detail.jobId)).toEqual([id]);
        expect(seen.of('error')).toEqual([]);
        expect(stack.jobs()).toMatchObject([{ jobId: id, status: 'paid' }]);
        await expect.poll(() => Object.values(stack.portalData().webhooks)).toMatchObject([{ jobId: id, payment }]);
        if (payment === 'partner') await expectGrantUsed(stack, id);
        else expect(grantsOfAnna(stack)).toEqual([{ status: 'free' }]);
      });
    }

    for (const view of ['js', 'react', 'overlay']) {
      test(`full run through the ${view} view`, async ({ page, stack, seen }) => {
        await logIn(page, 'Anna', view);
        await openSnap(page, 'modal');
        const id = await capture(page);
        await pay(page, payment);
        await expectCompleted(page);
        await expectPhotoOnPortal(page);
        await closeSnap(page, 'modal');
        expect(stack.jobs()).toMatchObject([{ jobId: id, status: 'paid' }]);
        expect(seen.violations).toEqual([]);
      });
    }
  });
}
