/** How Snap4ID sits on a strict portal's page: policy, consent, size, camera, keyboard and focus, storage. */
import type { Page } from '@playwright/test';
import {
  capture,
  CLOSE,
  closeSnap,
  DISPLAYS,
  expect,
  expectCompleted,
  expectPhotoOnPortal,
  focused,
  logIn,
  markFrame,
  openSnap,
  pageCloses,
  pay,
  PAYMENTS,
  portalFor,
  scan,
  snap,
  startButton,
  status,
  test,
} from './fixtures';
import type { ConsentWindow } from './react-harness';

for (const payment of PAYMENTS) {
  test.describe(`${payment} pays`, () => {
    test.use({ portalEnv: portalFor(payment) });

    test('no violation of the strict policy, in any view', async ({ page, seen }) => {
      await logIn(page, 'Anna');
      const headers = (await page.reload())!.headers();
      expect(headers['content-security-policy']).toContain("default-src 'self'");
      for (const view of ['inline', 'overlay', 'js', 'react', 'modal']) {
        await page.goto(`/student?view=${view}`);
        const display = view === 'inline' ? 'inline' : 'modal';
        await openSnap(page, display);
        await closeSnap(page, display);
      }
      await openSnap(page, 'modal');
      await capture(page);
      await pay(page, payment);
      await expectCompleted(page);
      await expectPhotoOnPortal(page);
      await closeSnap(page, 'modal');
      expect(seen.violations).toEqual([]);

      // The control: the policy is in force, and a violation would have been noticed.
      await page.evaluate(() => document.body.setAttribute('style', 'color: red'));
      await expect.poll(() => seen.violations).not.toEqual([]);
    });
  });
}

const consentLine = (page: Page) => snap(page).locator('#consent');
const ON = 'Consent: statistics on, marketing off';
const OFF = 'Consent: statistics off, marketing off';

for (const display of DISPLAYS) {
  test(`consent changed through setConsent reaches the page, ${display}`, async ({ page }) => {
    await logIn(page, 'Anna', 'js');
    await page.waitForFunction(() => 'Snap4ID' in window);
    type Win = {
      handle: { setConsent(consent: object): void };
      Snap4ID: Record<'open' | 'mount', (...args: unknown[]) => Win['handle']>;
    };
    await page.evaluate((inline) => {
      const win = window as unknown as Win;
      const options = { partnerId: 'test-web-partner', unlockUrl: '/api/photo/unlock' };
      const element = document.createElement('div');
      document.querySelector('main')!.append(element);
      win.handle = inline ? win.Snap4ID.mount(element, options) : win.Snap4ID.open(options);
    }, display === 'inline');
    await expect(consentLine(page)).toHaveText(OFF);
    const reloaded = await markFrame(page);
    for (const statistics of [true, false]) {
      await page.evaluate((value) => (window as unknown as Win).handle.setConsent({ statistics: value }), statistics);
      await expect(consentLine(page)).toHaveText(statistics ? ON : OFF);
    }
    expect(await reloaded()).toBe(false);
  });

  test(`consent changed through the React prop reaches the page, ${display}`, async ({ page }) => {
    await page.goto(`/__e2e/react-${display}`);
    if (display === 'modal') await page.getByRole('button', { name: 'Take photo' }).click();
    await expect(consentLine(page)).toHaveText(OFF);
    const reloaded = await markFrame(page);
    for (const statistics of [true, false]) {
      await page.evaluate((value) => (window as unknown as ConsentWindow).setStatistics(value), statistics);
      await expect(consentLine(page)).toHaveText(statistics ? ON : OFF);
    }
    expect(await reloaded()).toBe(false);
  });

  test(`long content in the page does not change the iframe's size, ${display}`, async ({ page }) => {
    await logIn(page, 'Anna', display);
    await openSnap(page, display);
    const size = async () => {
      const { width, height } = (await page.locator('iframe').boundingBox())!;
      return { width, height };
    };
    const before = await size();
    await snap(page)
      .locator('body')
      .evaluate((body) => {
        const long = body.ownerDocument.createElement('div');
        long.style.height = '5000px';
        long.style.width = '3000px';
        body.append(long);
      });
    // Two frames of the portal's page, for a resize to have happened.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(await size()).toEqual(before);
  });
}

test.describe('camera', () => {
  // The other engines have no fake camera in Playwright.
  test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium only');

  for (const display of DISPLAYS) {
    test(`granted to the portal, the page in the iframe gets it, ${display}`, async ({ page, context, stack }) => {
      await context.grantPermissions(['camera'], { origin: stack.portal });
      await logIn(page, 'Anna', display);
      await openSnap(page, display);
      await snap(page).locator('#btn-check-camera').click();
      await expect(status(page)).toHaveText('Camera: allowed');
    });

    test(`blocked, the page is told so, ${display}`, async ({ page, context }) => {
      await context.clearPermissions();
      const cdp = await context.newCDPSession(page);
      await logIn(page, 'Anna', display);
      await cdp.send('Browser.setPermission', {
        permission: { name: 'camera' },
        setting: 'denied',
        origin: new URL(page.url()).origin,
      });
      await openSnap(page, display);
      await snap(page).locator('#btn-check-camera').click();
      await expect(status(page)).toHaveText('Camera: blocked (NotAllowedError)');
    });
  }
});

test('the window: focus, inert background, scroll lock, Esc from inside, accessibility', async ({ page }) => {
  await logIn(page, 'Anna');
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 500 });
  const overflow = () => page.evaluate(() => getComputedStyle(document.documentElement).overflowY);
  const before = await overflow();
  await startButton(page).scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => scrollY);

  await startButton(page).click();
  expect(await focused(page)).toBe(CLOSE);
  await expect(status(page)).toHaveText('Connected to the host');
  expect(await overflow()).toBe('hidden');
  // Inert: the portal's own controls behind the window can't be focused.
  expect(
    await page.evaluate(() => {
      const logout = document.querySelector<HTMLElement>('button.link')!;
      logout.focus();
      return document.activeElement === logout;
    }),
  ).toBe(false);
  expect(await scan(page)).toEqual([]);

  // A press inside the page: the portal's document never sees the key, the page asks to be closed.
  await snap(page).locator('#btn-step-capture').focus();
  await pageCloses(page, () => page.keyboard.press('Escape'));
  expect(await focused(page)).toBe(await startButton(page).innerText());
  expect(await overflow()).toBe(before);
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
  expect(await scan(page)).toEqual([]);
});

test('inline: Esc closes nothing, accessibility', async ({ page, seen }) => {
  await logIn(page, 'Anna', 'inline');
  await openSnap(page, 'inline');
  await snap(page).locator('#btn-step-capture').focus();
  await page.keyboard.press('Escape');
  // The page answers in order: once this press arrived, an earlier close would have too.
  await snap(page).locator('#btn-step-capture').click();
  await capture(page);
  await expect(page.locator('iframe')).toHaveCount(1);
  expect(seen.of('close')).toEqual([]);
  expect(await scan(page)).toEqual([]);
});

for (const display of DISPLAYS) {
  test(`nothing is stored and no iframe is left, ${display}`, async ({ page, context }) => {
    await logIn(page, 'Anna', display);
    await openSnap(page, display);
    await capture(page);
    await pay(page, 'partner');
    await expectCompleted(page);
    await closeSnap(page, display);
    await expect(page.locator('iframe')).toHaveCount(0);
    expect(
      await page.evaluate(async () => ({
        local: Object.keys(localStorage),
        session: Object.keys(sessionStorage),
        databases: (await indexedDB.databases()).map((database) => database.name),
        caches: await caches.keys(),
        cookies: document.cookie,
      })),
    ).toEqual({ local: [], session: [], databases: [], caches: [], cookies: '' });
    // The portal's own session cookie, and nothing else.
    expect((await context.cookies()).map((cookie) => cookie.name.replace(/\d+$/, ''))).toEqual(['portal_sid_']);
  });
}
