// "Real phone" layout checks. Run through `npm run test:mobile` (starts emulators, seeds, builds and serves the app).
import { defineConfig, chromium } from '@playwright/test';
import { BASE_URL, LANGS, chromePath } from './env.ts';

const ANDROID_SMALL = 'Mozilla/5.0 (Linux; Android 13; moto g54 5G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const PIXEL = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const TABLET = 'Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const DEVICES = {
  'phone-360': { viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: ANDROID_SMALL },
  'phone-412': { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, userAgent: PIXEL },
  'tablet-768': { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: TABLET },
};

const executablePath = chromePath(chromium.executablePath());

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts$/,
  outputDir: './artifacts/test-results',
  fullyParallel: true,
  workers: process.env.CI ? 4 : Number(process.env.E2E_WORKERS ?? 4),
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { outputFolder: './artifacts/report', open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    launchOptions: { executablePath, args: ['--no-proxy-server'] },
  },
  projects: Object.entries(DEVICES).flatMap(([device, use]) =>
    LANGS.map((lang) => ({
      name: `${device}-${lang}`,
      use: { ...use, locale: lang === 'de' ? 'de-AT' : lang === 'ar' ? 'ar-LB' : 'en-GB', lang },
    })),
  ),
});
