/** The stack, the portal's students and the steps of the flow that the tests share. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type FrameLocator, type Page } from '@playwright/test';
import { startStack, type Payment, type Stack } from './stack';

export const START = 'Zrób zdjęcie do PKK';
export const CLOSE = 'Zamknij';
export const DISPLAYS = ['modal', 'inline'] as const;
export const PAYMENTS = ['partner', 'snap4id'] as const;
export type Display = (typeof DISPLAYS)[number];
export type { Payment };

export interface Seen {
  name: string;
  detail: { jobId?: string; code?: string };
}

export interface Recorder {
  /** The script's DOM events, also from before a reload. */
  events: Seen[];
  /** Content-Security-Policy violations of the portal's pages. */
  violations: string[];
  of(name: 'job-created' | 'completed' | 'close' | 'error'): Seen[];
}

interface Fixtures {
  /** Which portal this test gets; `test.use({ portalEnv: … })`. */
  portalEnv: Record<string, string>;
  stack: Stack;
  seen: Recorder;
}

export const test = base.extend<Fixtures, { workerStack: Stack }>({
  workerStack: [
    async ({}, use) => {
      const stack = await startStack();
      await use(stack);
      await stack.stop();
    },
    { scope: 'worker', timeout: 60_000 },
  ],
  portalEnv: [{}, { option: true }],
  baseURL: async ({ workerStack }, use) => use(workerStack.portal),
  // A fresh portal for every test, also for one that does not ask for the stack.
  stack: [
    async ({ workerStack, portalEnv }, use) => {
      await workerStack.reset(portalEnv);
      await use(workerStack);
    },
    { auto: true },
  ],
  seen: [
    async ({ context }, use) => {
      const events: Seen[] = [];
      const violations: string[] = [];
      await context.exposeBinding('__e2eEvent', (_, event: Seen) => void events.push(event));
      await context.exposeBinding('__e2eViolation', (_, text: string) => void violations.push(text));
      await context.addInitScript(() => {
        const report = window as unknown as Record<string, (value: unknown) => void>;
        for (const name of ['job-created', 'completed', 'close', 'error']) {
          document.addEventListener(`snap4id:${name}`, (event) =>
            report['__e2eEvent']!({ name, detail: (event as CustomEvent).detail }),
          );
        }
        document.addEventListener('securitypolicyviolation', (event) =>
          report['__e2eViolation']!(`${event.violatedDirective} ${event.blockedURI}`),
        );
      });
      await use({ events, violations, of: (name) => events.filter((event) => event.name === name) });
    },
    { auto: true },
  ],
});

export { expect };

export const portalFor = (payment: Payment) => ({ PORTAL_PAYMENT: payment });

export async function logIn(page: Page, student: 'Anna' | 'Jan' | 'Ola', view: string = 'modal'): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(`^${student}`) }).click();
  await page.waitForURL('**/student');
  if (view !== 'modal') await page.goto(`/student?view=${view}`);
}

/** The Snap4ID page in its iframe, in the window or in the portal's page. `other` is a test's own second frame. */
export const snap = (page: Page): FrameLocator => page.frameLocator('iframe:not([name="other"])');
export const status = (page: Page) => snap(page).locator('#status');
export const startButton = (page: Page) => page.getByRole('button', { name: START });

/** Opens Snap4ID: the window needs a press, the inline page is there by itself. */
export async function openSnap(page: Page, display: Display): Promise<void> {
  if (display === 'modal') await startButton(page).click();
  await expect(status(page)).toHaveText('Connected to the host');
}

/**
 * A press inside the iframe on which the page asks to be closed. The iframe goes away during the press, and Chromium then
 * sometimes never answers it: what counts is that the iframe is gone, not that the press returned.
 */
export async function pageCloses(page: Page, press: () => Promise<void>): Promise<void> {
  void press().catch(() => undefined);
  await expect(page.locator('iframe')).toHaveCount(0);
}

export async function closeSnap(page: Page, display: Display): Promise<void> {
  if (display === 'modal') await page.getByRole('button', { name: CLOSE }).click();
  // Inline has no close button of ours: the page asks for it.
  else await pageCloses(page, () => snap(page).locator('#btn-close').click());
  await expect(page.locator('iframe')).toHaveCount(0);
}

export async function jobId(page: Page): Promise<string> {
  const line = snap(page).locator('#job-id');
  await expect(line).toHaveText(/^Job [a-z]+-[0-9a-f-]{36}$/);
  return (await line.innerText()).slice('Job '.length);
}

/** The page in the iframe works on `id`. */
export async function expectJob(page: Page, id: string): Promise<void> {
  await expect(snap(page).locator('#job-id')).toHaveText(`Job ${id}`);
}

/** Creates and processes a job; returns once the portal's backend knows it is the student's. */
export async function capture(page: Page): Promise<string> {
  const reported = page.waitForResponse((response) => response.url().endsWith('/api/photo/jobs'));
  await snap(page).locator('#btn-create').click();
  const id = await jobId(page);
  expect((await reported).status()).toBe(200);
  await snap(page).locator('#btn-process').click();
  await expect(status(page)).toHaveText('Processed');
  return id;
}

export const pay = (page: Page, payment: Payment) =>
  snap(page)
    .locator(payment === 'partner' ? '#btn-purchase' : '#btn-pay')
    .click();

export async function expectCompleted(page: Page): Promise<void> {
  await expect(status(page)).toHaveText(/^Completed, order [0-9A-Z]+$/);
}

export const grantsOfAnna = (stack: Stack) => stack.portalData().grants['anna']!.map((grant) => grant.state);

/**
 * Anna's only grant paid for `id`. The page hears from Snap4ID that the photo is paid, sometimes a moment before the
 * portal's server has the answer to its unlock and saves the grant as used; until then it is `reserved`.
 */
export async function expectGrantUsed(stack: Stack, id: string): Promise<void> {
  await expect.poll(() => grantsOfAnna(stack)).toMatchObject([{ status: 'used', jobId: id }]);
}

/**
 * The student's page shows the copied files; it looks every 5 s, hence the longer wait. Behind an open window it is
 * inert, but it is there.
 */
export async function expectPhotoOnPortal(page: Page): Promise<void> {
  await expect(page.locator('#photo-status')).toContainText('Zdjęcie gotowe', { timeout: 10_000 });
  await expect(page.locator('#photo-status li')).not.toHaveCount(0);
}

/** Marks the page now in the iframe; `reloaded` is true once another page took its place. */
export async function markFrame(page: Page): Promise<() => Promise<boolean | undefined>> {
  const body = snap(page).locator('body');
  await body.evaluate(() => void ((window as unknown as { marked: boolean }).marked = true));
  // Undefined while the old page is just going away.
  return (): Promise<boolean | undefined> =>
    body.evaluate(() => !(window as unknown as { marked?: boolean }).marked).catch(() => undefined);
}

/** The portal's own page and the script's UI; Snap4ID's page inside the iframe is not this repository's to scan. */
export const scan = async (page: Page) =>
  (await new AxeBuilder({ page }).options({ iframes: false }).analyze()).violations.map(
    (violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(' ')}`,
  );

/** The label or text of what has the focus, also inside the script's window. */
export const focused = (page: Page) =>
  page.evaluate(() => {
    let element = document.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    return element?.getAttribute('aria-label') ?? element?.textContent ?? '';
  });
