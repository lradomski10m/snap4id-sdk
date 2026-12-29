/** The script's UI and HTML setup in real browsers. The session is `fake-session.ts`. */
import { expect, test, type Page } from '@playwright/test';
import type { Failure } from '../../src/internal';
import type { TestWindow } from './fake-session';

const SNAP = 'http://localhost:3141';
const SHOTS = process.env.SHOTS_DIR;

const log = (page: Page) => page.evaluate(() => (window as unknown as TestWindow).__log);
const isPhone = (page: Page) => page.viewportSize()!.width < 640;
const frames = (page: Page) => page.locator('iframe');
const dialog = (page: Page) => page.locator('dialog');
const closeButton = (page: Page) => page.locator('dialog .bar button');
const start = (page: Page, name = 'Take ID photo') => page.getByRole('button', { name });

async function open(page: Page, query = '') {
  await page.goto(`/?${query}`);
  await page.waitForFunction(() => 'Snap4ID' in window);
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` });
}

const loaded = (page: Page) => expect(page.frameLocator('iframe').first().locator('h3')).toBeVisible();

const fail = (page: Page, failure: Failure, index = 0) =>
  page.evaluate(([f, i]) => (window as unknown as TestWindow).__sessions[i]!.view.showFailure(f), [
    failure,
    index,
  ] as const);

test('the iframe has exactly the attributes of the contract, in both displays', async ({ page }) => {
  for (const [name, path] of [
    ['basic', '/embed/demo-school'],
    ['inline', '/embed/demo-school'],
  ]) {
    await open(page, `page=${name}`);
    if (name === 'basic') await start(page).click();
    await loaded(page);
    const attributes = await frames(page).evaluate((frame) =>
      Object.fromEntries([...frame.attributes].map((a) => [a.name, a.value])),
    );
    expect(attributes).toEqual({
      allow: 'camera; payment *; clipboard-write; web-share; screen-wake-lock; fullscreen',
      referrerpolicy: 'strict-origin',
      title: 'ID photo',
      src: SNAP + path,
    });
  }
});

test('markup in the page cannot choose the Snap4ID origin', async ({ page }) => {
  await open(page, 'page=shadowed');
  await loaded(page);
  await expect(frames(page)).toHaveAttribute('src', `${SNAP}/embed/demo-school`);
});

test('the modal holds on a hostile page, locks scrolling and gives everything back', async ({ page }) => {
  await open(page, 'page=hostile');
  await page.evaluate(() => window.scrollTo({ top: 80, behavior: 'instant' }));
  const before = await page.evaluate(() => [
    document.documentElement.getAttribute('style'),
    document.body.getAttribute('style'),
    scrollY,
    document.body.children.length,
  ]);
  await start(page).click();
  await loaded(page);
  await shot(page, 'modal-hostile');

  const view = page.viewportSize()!;
  const box = (await dialog(page).boundingBox())!;
  if (isPhone(page)) {
    expect(box).toEqual({ x: 0, y: 0, width: view.width, height: view.height });
  } else {
    expect(box.width).toBe(Math.min(960, view.width - 48));
    expect(box.height).toBe(Math.min(900, view.height - 48));
    expect(Math.abs(box.x - (view.width - box.width) / 2)).toBeLessThan(2);
  }
  const close = (await closeButton(page).boundingBox())!;
  expect(close.width).toBeGreaterThanOrEqual(44);
  expect(close.height).toBeGreaterThanOrEqual(44);
  // Nothing of the portal is above it, its fixed header with the highest z-index included.
  const top = await page.evaluate(
    ([x, y]) => (document.elementFromPoint(x!, y!) as HTMLElement).shadowRoot !== null,
    [close.x + 22, close.y + 22],
  );
  expect(top).toBe(true);
  const frame = (await frames(page).boundingBox())!;
  expect(Math.round(frame.width)).toBe(Math.round(box.width));
  expect(frame.y + frame.height).toBeCloseTo(box.y + box.height, 0);
  await expect(closeButton(page)).toHaveCSS('letter-spacing', 'normal');

  await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden');
  if (!isPhone(page)) {
    await page.mouse.move(5, 5);
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => scrollY)).toBe(80);
  }

  await closeButton(page).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(frames(page)).toHaveCount(0);
  const after = await page.evaluate(() => [
    document.documentElement.getAttribute('style'),
    document.body.getAttribute('style'),
    scrollY,
    document.body.children.length,
  ]);
  expect(after).toEqual(before);
  expect(await log(page)).toEqual(['closeRequested demo-school', 'closed demo-school']);
});

test('focus starts on Close, stays off the page, and returns to the button; Esc closes', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const input = document.body.appendChild(document.createElement('input'));
    input.id = 'behind';
    document.addEventListener('keydown', (e) => (window as unknown as TestWindow).__log.push(`portal saw ${e.key}`));
  });
  await start(page).click();
  await loaded(page);
  await expect(closeButton(page)).toBeFocused();
  await expect(page.getByRole('dialog', { name: 'ID photo' })).toBeVisible();
  // The portal is inert.
  await page.evaluate(() => document.getElementById('behind')!.focus());
  await expect(closeButton(page)).toBeFocused();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).not.toBe('behind');
  }
  await closeButton(page).focus();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(start(page)).toBeFocused();
  const entries = await log(page);
  expect(entries.filter((e) => e.startsWith('closeRequested'))).toHaveLength(1);
  expect(entries).not.toContain('portal saw Escape');
});

test('loading again adds no history entry and keeps one iframe', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const w = window as unknown as TestWindow & { loads: number };
    w.loads = 0;
    addEventListener('message', (e) => {
      const view = w.__sessions[0]!.view;
      if (e.data === 'loaded' && e.source === view.frameWindow()) w.loads++;
    });
  });
  const before = await page.evaluate(() => history.length);
  await start(page).click();
  const loads = () => page.evaluate(() => (window as unknown as { loads: number }).loads);
  await expect.poll(loads).toBe(1);
  const src = `${SNAP}/embed/demo-school`;
  for (const [i, address] of [src, `${src}/job/eu-2`].entries()) {
    await page.evaluate((a) => (window as unknown as TestWindow).__sessions[0]!.view.showFrame(a), address);
    await expect.poll(loads).toBe(i + 2);
  }
  await expect(frames(page)).toHaveCount(1);
  await expect(closeButton(page)).toBeFocused();
  expect(await page.evaluate(() => history.length)).toBe(before);
});

test('the failure panel replaces the page in the modal; Try again brings it back', async ({ page }) => {
  await open(page);
  await start(page).click();
  await loaded(page);
  await fail(page, { kind: 'load_timeout', retry: true });
  await expect(frames(page)).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('The photo tool didn’t load.');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeFocused();
  await shot(page, 'modal-failure');
  await page.keyboard.press('Enter');
  await loaded(page);
  await fail(page, { kind: 'unlock_not_configured', retry: false });
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await page.locator('.snap4id-panel button').click();
  await expect(dialog(page)).toHaveCount(0);
});

test('inline: fills the element, 720 px high, never following the content', async ({ page }) => {
  await open(page, 'page=inline');
  await loaded(page);
  await shot(page, 'inline');
  const host = page.locator('[data-snap4id]');
  const box = (await frames(page).boundingBox())!;
  expect(box.height).toBe(720);
  expect(box.width).toBe((await host.boundingBox())!.width);
  await page.waitForTimeout(300);
  expect((await frames(page).boundingBox())!.height).toBe(720);
  expect(await host.evaluate((e) => e.shadowRoot)).toBeNull();
  await expect(dialog(page)).toHaveCount(0);
});

test('inline: any portal rule wins over the size, and a low iframe is warned about', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => m.type() === 'warning' && m.text().startsWith('snap4id') && warnings.push(m.text()));
  await open(page, 'page=empty');
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('iframe{height:500px;min-height:0}');
    document.adoptedStyleSheets = [sheet];
    const element = document.getElementById('later')!;
    (window as unknown as { Snap4ID: { mount(e: Element, o: object): void } }).Snap4ID.mount(element, {
      partnerId: 'demo-school',
    });
  });
  await loaded(page);
  expect((await frames(page).boundingBox())!.height).toBe(500);
  expect(warnings).toEqual([expect.stringContaining('500px')]);
});

test('inline: inside the portal shadow root the size still applies', async ({ page }) => {
  await open(page, 'page=empty');
  await page.evaluate(() => {
    const root = document.getElementById('later')!.attachShadow({ mode: 'open' });
    const element = root.appendChild(document.createElement('div'));
    (window as unknown as { Snap4ID: { mount(e: Element, o: object): void } }).Snap4ID.mount(element, {
      partnerId: 'demo-school',
    });
  });
  await loaded(page);
  expect((await frames(page).boundingBox())!.height).toBe(720);
});

test('inline: the failure panel stays in the element, and Close leads to the start button', async ({ page }) => {
  await open(page, 'page=inline&lang=pl');
  await loaded(page);
  await fail(page, { kind: 'load_timeout', retry: true });
  await expect(page.getByRole('alert')).toContainText('Nie udało się wczytać');
  await shot(page, 'inline-failure');
  await page.getByRole('button', { name: 'Zamknij' }).click();
  await expect(frames(page)).toHaveCount(0);
  await shot(page, 'inline-start-button');
  await start(page, 'Zrób zdjęcie do dokumentu').click();
  await loaded(page);
  await expect(start(page, 'Zrób zdjęcie do dokumentu')).toHaveCount(0);
});

test('several embeds, their own buttons and labels, and a form stays where it is', async ({ page }) => {
  await open(page, 'page=several');
  await loaded(page);
  await expect(frames(page)).toHaveCount(1);
  await expect(page.locator('#a button')).toHaveText('Take ID photo');
  await expect(page.locator('#d button')).toHaveText('Photo for licence');
  await expect(page.locator('#c button')).toHaveCount(0);
  await page.locator('#c').click();
  await expect(frames(page)).toHaveCount(2);
  await expect(page.locator('dialog iframe')).toHaveAttribute('src', `${SNAP}/embed/school-c/job/eu-1`);
  expect(page.url()).not.toContain('submitted');
  await closeButton(page).click();
  await expect(page.locator('#c')).toBeFocused();
  await page.locator('#a button').click();
  await expect(page.locator('dialog iframe')).toHaveAttribute('src', `${SNAP}/embed/school-a`);
  // The attributes are read at each opening.
  await closeButton(page).click();
  await page.locator('#a').evaluate((e) => e.setAttribute('data-job-id', 'eu-7'));
  await page.locator('#a button').click();
  await expect(page.locator('dialog iframe')).toHaveAttribute('src', `${SNAP}/embed/school-a/job/eu-7`);
});

test('elements added later are set up, moved ones kept, removed ones destroyed', async ({ page }) => {
  await open(page, 'page=empty');
  await page.evaluate(() => {
    document.getElementById('later')!.innerHTML =
      '<section id="s"><div data-snap4id="late" data-display="inline"></div></section><div data-snap4id="late2"></div>';
  });
  await loaded(page);
  await expect(start(page)).toBeVisible();
  await page.evaluate(() => document.body.prepend(document.getElementById('s')!));
  await page.waitForTimeout(100);
  expect(await log(page)).toEqual([]);
  await expect(frames(page)).toHaveCount(1);
  await page.evaluate(() => document.getElementById('s')!.remove());
  await expect.poll(() => log(page)).toEqual(['destroyed late']);
  await expect(frames(page)).toHaveCount(0);
  // A removed element takes its open modal with it, and the scroll lock too.
  await start(page).click();
  await expect(dialog(page)).toHaveCount(1);
  await page.evaluate(() => document.getElementById('later')!.remove());
  await expect(dialog(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.getAttribute('style'))).toBeNull();
});

/** What Turbo and htmx do with a page: keep a copy of the HTML, and put new elements made from it in the page. */
const throughPageCache = (page: Page) =>
  page.evaluate(() => {
    document.body.replaceWith(document.body.cloneNode(true));
  });

test('a page put back from a cache gets one working button and one iframe, and keeps its own content', async ({
  page,
}) => {
  await open(page, 'page=cached');
  await expect(page.locator(`#b iframe[src^="${SNAP}"]`)).toHaveCount(1);
  await throughPageCache(page);
  await throughPageCache(page);
  const button = page.locator('#a').getByRole('button', { name: 'Take ID photo' });
  await expect(button).toHaveCount(1);
  await expect(page.locator('#a p, #a .mine')).toHaveCount(2);
  await expect(page.locator(`#b iframe[src^="${SNAP}"]`)).toHaveCount(1);
  await expect(page.locator('#b iframe[title="Portal frame"]')).toHaveCount(1);
  await button.click();
  await expect(dialog(page)).toHaveCount(1);
  await closeButton(page).click();

  // The same with our start button and our failure panel in the inline element.
  const inlineSession = (await page.evaluate(() => (window as unknown as TestWindow).__sessions.length)) - 2;
  await fail(page, { kind: 'load_timeout', retry: true }, inlineSession);
  await expect(page.locator('#b [role=alert]')).toHaveCount(1);
  await throughPageCache(page);
  await expect(page.locator('#b [role=alert]')).toHaveCount(0);
  await expect(page.locator(`#b iframe[src^="${SNAP}"]`)).toHaveCount(1);
});

test('mount in a cached element takes our leftovers away, never what is in use', async ({ page }) => {
  await open(page, 'page=empty');
  const mount = () =>
    page.evaluate(() => {
      const { Snap4ID } = window as unknown as { Snap4ID: { mount(e: Element, o: object): void } };
      Snap4ID.mount(document.getElementById('later')!, { partnerId: 'demo-school' });
    });
  await mount();
  await loaded(page);
  await throughPageCache(page);
  await mount();
  await loaded(page);
  await expect(frames(page)).toHaveCount(1);
  await mount(); // A second one on purpose: the first keeps its iframe.
  await expect(frames(page)).toHaveCount(2);
});

test('a morphing update that takes only our button away gets it back', async ({ page }) => {
  await open(page, 'page=several');
  const button = page.locator('#a button');
  await button.evaluate((e) => e.remove());
  await expect(button).toHaveCount(1);
  await button.click();
  await expect(dialog(page)).toHaveCount(1);
  await closeButton(page).click();
  // New content instead of it is the portal's decision.
  await page.locator('#a').evaluate((e) => (e.textContent = 'Done'));
  await page.waitForTimeout(100);
  await expect(button).toHaveCount(0);
  await expect(page.locator('#a')).toHaveText('Done');
});

test('a replaced <body> closes the window and lets the page scroll again', async ({ page }) => {
  await open(page, 'page=hostile');
  await page.evaluate(() => window.scrollTo({ top: 80, behavior: 'instant' }));
  await start(page).click();
  await loaded(page);
  await page.evaluate(() => {
    const body = document.createElement('body');
    body.append(Object.assign(document.createElement('p'), { textContent: 'Another page' }));
    document.body.replaceWith(body);
    window.scrollTo({ top: 5, behavior: 'instant' });
  });
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('style'))).toBeNull();
  expect((await log(page)).filter((e) => /^(closed|destroyed) /.test(e))).toHaveLength(1);
  // The place on the page before means nothing here.
  expect(await page.evaluate(() => scrollY)).toBe(5);
});

test('a window whose element is moved within the page stays open', async ({ page }) => {
  await open(page);
  await start(page).click();
  await loaded(page);
  await page.evaluate(() => {
    const wrapper = document.createElement('div');
    wrapper.append(...document.body.childNodes);
    document.body.append(wrapper);
  });
  await page.waitForTimeout(100);
  expect(await log(page)).toEqual([]);
  await expect(frames(page)).toHaveCount(1);
});

test('an element with the id "Snap4ID" does not disable the script', async ({ page }) => {
  await open(page, 'page=named');
  await start(page).click();
  await loaded(page);
  expect(await page.evaluate(() => typeof (window as unknown as { Snap4ID: { open: unknown } }).Snap4ID.open)).toBe(
    'function',
  );
});

test('a browser without Object.hasOwn gets the "too old" panel, which can be closed', async ({ page }) => {
  await page.addInitScript(() => {
    delete (Object as Partial<ObjectConstructor>).hasOwn;
  });
  await open(page, 'real');
  await page
    .locator('[data-snap4id]')
    .evaluate((e) => e.setAttribute('data-job-id', 'eu-00000000-0000-4000-8000-000000000001'));
  await start(page).click();
  await expect(page.getByRole('alert')).toContainText('too old');
  await page.locator('.snap4id-panel button').click();
  await expect(dialog(page)).toHaveCount(0);
});

test('a second copy of the script does nothing', async ({ page }) => {
  await open(page, 'page=several');
  await loaded(page);
  await page.evaluate(
    (src) =>
      new Promise((resolve) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = resolve;
        document.head.append(script);
      }),
    `${SNAP}/web-embed/v1.js`,
  );
  await expect(page.locator('#a button')).toHaveCount(1);
  await expect(frames(page)).toHaveCount(1);
});

test('configuration mistakes are logged with the attribute name', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await open(page, 'page=broken');
  await start(page).click();
  const all = errors.join('\n');
  for (const text of ['data-snap4id needs', 'data-display must be', 'data-display="inline" needs', 'data-unlock-url']) {
    expect(all).toContain(text);
  }
  await expect(frames(page)).toHaveCount(0);
});

for (const csp of ['self', 'none']) {
  test(`a strict policy (default-src '${csp}') with the contract's lines is enough`, async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as TestWindow;
      w.__log = [];
      document.addEventListener('securitypolicyviolation', (e) => w.__log.push(`violation ${e.violatedDirective}`));
    });
    await open(page, `page=several&csp=${csp}`);
    await loaded(page);
    await expect(page.locator('#a button')).toHaveCSS('background-color', 'rgb(37, 99, 235)');
    expect((await frames(page).boundingBox())!.height).toBe(720);
    await page.locator('#a button').click();
    await expect(closeButton(page)).toHaveCSS('width', '44px');
    await fail(page, { kind: 'load_timeout', retry: true }, 1);
    await closeButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect((await log(page)).filter((e) => e.startsWith('violation'))).toEqual([]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  });
}

test('the camera reaches the iframe under the contract Permissions-Policy', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium has a fake camera in Playwright');
  await open(page, 'csp=self');
  await start(page).click();
  await loaded(page);
  const frame = page.frames().find((f) => f.url().startsWith(SNAP))!;
  const tracks = await frame.evaluate(async () =>
    (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks().map((t) => t.kind),
  );
  expect(tracks).toEqual(['video']);
});

test('the dialog keeps above an on-screen keyboard on a phone', async ({ page }) => {
  // No browser here has a real keyboard, so the visual viewport is faked.
  await page.addInitScript(() => {
    const fake = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: fake });
  });
  await open(page);
  await start(page).click();
  await loaded(page);
  const view = page.viewportSize()!;
  const resize = (height: number, offsetTop: number, scale = 1) =>
    page.evaluate(
      (values) => {
        Object.assign(window.visualViewport!, values);
        window.visualViewport!.dispatchEvent(new Event('resize'));
      },
      { height, offsetTop, scale },
    );
  const full = (await dialog(page).boundingBox())!;

  await resize(view.height - 300, 40);
  const box = (await dialog(page).boundingBox())!;
  if (isPhone(page)) {
    expect([box.y, box.height]).toEqual([40, view.height - 300]);
    const frame = (await frames(page).boundingBox())!;
    expect(frame.y + frame.height).toBeCloseTo(box.y + box.height, 0);
    await shot(page, 'modal-keyboard');
  } else {
    expect(box).toEqual(full);
  }
  // Pinch zoom is not a keyboard; a closed keyboard gives the full screen back.
  await resize(view.height / 2, 0, 2);
  expect(await dialog(page).boundingBox()).toEqual(full);
  await resize(view.height, 0);
  expect(await dialog(page).boundingBox()).toEqual(full);
});

test('screenshots in Polish', async ({ page }) => {
  await open(page, 'lang=pl');
  await shot(page, 'start-button-pl');
  await start(page, 'Zrób zdjęcie do dokumentu').click();
  await loaded(page);
  await expect(page.getByRole('dialog', { name: 'Zdjęcie do dokumentu' })).toBeVisible();
  await shot(page, 'modal-pl');
});
