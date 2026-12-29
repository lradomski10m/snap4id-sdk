import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/**
 * From `packages/web-embed`: `npx playwright test -c tests/browser/playwright.config.ts` (ports 3140 and 3141; Chromium
 * and WebKit). `SHOTS_DIR=<absolute folder>` saves screenshots. Playwright is a dev dependency of this
 * package.
 */
const camera = {
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
};

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: '../../dist/browser-tests',
  workers: 2,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:3140' },
  webServer: {
    command: `npx tsx "${fileURLToPath(new URL('./server.ts', import.meta.url))}"`,
    port: 3141,
    reuseExistingServer: false,
  },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'], ...camera } },
    { name: 'chromium-phone', use: { ...devices['Pixel 7'], ...camera } },
    { name: 'webkit-desktop', use: { ...devices['Desktop Safari'] } },
    { name: 'webkit-phone', use: { ...devices['iPhone 14'] } },
  ],
});
