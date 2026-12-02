// Simulated Android & iOS E2E flows for the smart Install button, platform-specific guides,
// and one-tap Screen Wake Lock ("Keep screen on") while cooking.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { BASE_URL, PASSWORD, userEmail } from './env.ts';

const IOS_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IOS_CHROME_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1';
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

async function openSignedIn(
  browser: Browser,
  opts: { userAgent: string; initScript?: () => void },
): Promise<{ page: Page; close: () => Promise<void> }> {
  const ctx = await browser.newContext({
    baseURL: BASE_URL,
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
    locale: 'en-GB',
    userAgent: opts.userAgent,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('fkb.lang', 'en');
    localStorage.removeItem('fkb.installDismissed');
  });
  if (opts.initScript) await page.addInitScript(opts.initScript);
  await page.goto('/');
  await page.waitForFunction(() => '__fkbEmulatorSignIn' in window);
  await page.evaluate(
    ([e, p]) => (window as unknown as { __fkbEmulatorSignIn: (e: string, p: string) => Promise<void> }).__fkbEmulatorSignIn(e, p),
    [userEmail('member', 'en'), PASSWORD],
  );
  await page.waitForSelector('.bottom-nav');
  return { page, close: () => ctx.close() };
}

test.describe('device simulator flows (Android / iOS install & cooking wake lock)', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'phone-412-en', 'Runs once on phone-412-en with dedicated Android/iOS simulator contexts');
  });

  test('Android: 1-tap native install prompt updates state and collapses iPhone setup in Settings', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, { userAgent: ANDROID_UA });
    try {
      await expect(page.locator('.install-banner')).toBeVisible();
      // Dispatch a synthetic beforeinstallprompt event just like Chrome on Android does.
      await page.evaluate(() => {
        const w = window as unknown as { __promptCalled?: boolean };
        w.__promptCalled = false;
        const ev = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
        };
        ev.prompt = async () => {
          w.__promptCalled = true;
        };
        ev.userChoice = Promise.resolve({ outcome: 'accepted' });
        window.dispatchEvent(ev);
      });

      await page.locator('.install-banner button', { hasText: 'Install app' }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __promptCalled?: boolean }).__promptCalled)).toBe(true);
      await expect(page.locator('.install-banner')).toHaveCount(0);

      // Navigate to Settings: should show Installed badge + Android Share tip, and iPhone setup collapsed in <details>.
      await page.locator('nav.bottom-nav a[href="/settings"]').click();
      await expect(page.locator('.install-badge')).toContainText('Installed on this device');
      await expect(page.locator('.install-panel')).toContainText('Share → Family Cookbook');
      await expect(page.locator('details#iphone-share')).toBeVisible();
      await expect(page.locator('details#iphone-share')).not.toHaveAttribute('open', '');
    } finally {
      await close();
    }
  });

  test('Android: without native prompt, tapping Install opens the Android 3-step guide', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, { userAgent: ANDROID_UA });
    try {
      await page.locator('.install-banner button', { hasText: 'Install app' }).click();
      const dialog = page.locator('dialog.sheet[open]');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('Add to Home screen');
      await expect(dialog).toContainText('Share menu');
      await dialog.locator('button', { hasText: 'Done' }).click();
      await expect(dialog).toHaveCount(0);
    } finally {
      await close();
    }
  });

  test('iOS Safari: tapping Install opens Safari guide & links directly to expanded iPhone shortcut setup', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, { userAgent: IOS_SAFARI_UA });
    try {
      await expect(page.locator('.install-banner')).toContainText('iPhone/iPad');
      await page.locator('.install-banner button', { hasText: 'Install app' }).click();
      const dialog = page.locator('dialog.sheet[open]');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.callout-warn')).toHaveCount(0);
      await expect(dialog).toContainText('Add to Home Screen');
      await dialog.locator('a', { hasText: 'Set up iPhone share button' }).click();
      await expect(page).toHaveURL(/\/settings#iphone-share/);
      // On iOS, iPhone Share Shortcut section is expanded (section, not collapsed <details>).
      await expect(page.locator('section#iphone-share')).toBeVisible();
    } finally {
      await close();
    }
  });

  test('iOS Chrome (non-Safari): guide warns to open in Safari first', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, { userAgent: IOS_CHROME_UA });
    try {
      await page.locator('.install-banner button', { hasText: 'Install app' }).click();
      const dialog = page.locator('dialog.sheet[open]');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.callout-warn')).toContainText('Open this page in Safari first');
    } finally {
      await close();
    }
  });

  test('Recipe page: one-tap Keep screen on toggles Screen Wake Lock on and off', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, {
      userAgent: ANDROID_UA,
      initScript: () => {
        const w = window as unknown as { __wlRequests?: number; __wlReleases?: number };
        w.__wlRequests = 0;
        w.__wlReleases = 0;
        Object.defineProperty(navigator, 'wakeLock', {
          configurable: true,
          value: {
            request: async () => {
              w.__wlRequests = (w.__wlRequests ?? 0) + 1;
              const listeners: (() => void)[] = [];
              const sentinel = {
                released: false,
                addEventListener: (_t: string, fn: () => void) => listeners.push(fn),
                release: async () => {
                  if (sentinel.released) return;
                  sentinel.released = true;
                  w.__wlReleases = (w.__wlReleases ?? 0) + 1;
                  listeners.forEach((fn) => fn());
                },
              };
              return sentinel;
            },
          },
        });
      },
    });
    try {
      await page.evaluate(() => {
        history.pushState(null, '', '/r/topfenpalatschinken');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      const wakeBtn = page.locator('.wake-btn');
      await expect(wakeBtn).toBeVisible();
      await expect(wakeBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(wakeBtn).toContainText('Keep screen on');

      await wakeBtn.click();
      await expect(wakeBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(wakeBtn).toContainText('Screen stays on');
      expect(await page.evaluate(() => (window as unknown as { __wlRequests?: number }).__wlRequests)).toBe(1);

      await wakeBtn.click();
      await expect(wakeBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(wakeBtn).toContainText('Keep screen on');
      expect(await page.evaluate(() => (window as unknown as { __wlReleases?: number }).__wlReleases)).toBe(1);
    } finally {
      await close();
    }
  });

  test('Cookbooks: preexisting Private recipes cookbook shows only user-private recipes and pre-checks private import', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, { userAgent: ANDROID_UA });
    try {
      await page.evaluate(() => {
        history.pushState(null, '', '/c');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      const tile = page.locator('a.collection-tile-private[href="/c/private"]');
      await expect(tile).toBeVisible();
      await expect(tile).toContainText('Private recipes');
      await expect(tile).toContainText('Only you');

      await tile.click();
      await expect(page).toHaveURL(/\/c\/private$/);
      await expect(page.locator('.private-cookbook-callout')).toContainText('Only you can see these recipes');
      // Only the user's private recipe(s) appear — never family recipes like Topfenpalatschinken.
      const cards = page.locator('.recipe-list a.recipe-card');
      await expect(cards).toHaveCount(1);
      await expect(cards.first().locator('.badge-private')).toBeVisible();
      // Built-in private cookbook has no rename/share/delete buttons.
      await expect(page.locator('.page-header button[aria-label="Delete"]')).toHaveCount(0);
      await expect(page.locator('.page-header button[aria-label="Share"]')).toHaveCount(0);

      // "Add private recipe" pre-checks "Just for me for now" on Import.
      await page.locator('.private-cookbook-callout a[href="/import?private=1"]').click();
      await expect(page).toHaveURL(/\/import\?private=1$/);
      await expect(page.locator('.toggle-row input[type="checkbox"]')).toBeChecked();
    } finally {
      await close();
    }
  });
});
