import { defineConfig, devices } from '@playwright/test';

/**
 * Chromium has a camera to grant or refuse; the other engines have none in Playwright. The full Chromium, not the headless
 * shell, which has no camera for a page that was granted one.
 */
const camera = { channel: 'chromium', launchOptions: { args: ['--use-fake-device-for-media-stream'] } };

/** Browser tests of the portal against the fake Snap4ID page, in every engine, at desktop and phone size. */
export default defineConfig({
  testDir: './e2e',
  // Builds what the fake page serves; the servers themselves are one set per worker (e2e/stack.ts).
  globalSetup: './e2e/build.ts',
  outputDir: './e2e/out',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { trace: 'retain-on-failure', ignoreHTTPSErrors: true },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'], ...camera } },
    { name: 'firefox-desktop', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit-desktop', use: { ...devices['Desktop Safari'] } },
    { name: 'chromium-phone', use: { ...devices['Pixel 7'], ...camera } },
    // Playwright has no mobile mode for Firefox: a phone-sized window only.
    { name: 'firefox-phone', use: { ...devices['Desktop Firefox'], viewport: { width: 390, height: 844 } } },
    { name: 'webkit-phone', use: { ...devices['iPhone 14'] } },
  ],
});
