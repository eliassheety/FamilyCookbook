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

  test('Settings: Normal / Large text size toggle enlarges typography and persists across reload', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, { userAgent: ANDROID_UA });
    try {
      await page.evaluate(() => {
        history.pushState(null, '', '/settings');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      const btns = page.locator('.text-size-switch button');
      await expect(btns.nth(0)).toHaveAttribute('aria-checked', 'true');
      const normalPx = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));

      await btns.nth(1).click();
      await expect(btns.nth(1)).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('html')).toHaveAttribute('data-text-size', 'large');
      const largePx = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
      expect(largePx).toBeGreaterThan(normalPx + 2);

      // Persists immediately on reload via index.html pre-paint script
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-text-size', 'large');
      await expect(page.locator('.text-size-switch button').nth(1)).toHaveAttribute('aria-checked', 'true');
    } finally {
      await close();
    }
  });

  test('Voice import: pause/resume recording, add WhatsApp voice note, and submit voice draft', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, {
      userAgent: ANDROID_UA,
      initScript: () => {
        // Minimal MediaRecorder + getUserMedia stub so we exercise the full Pause / Resume / Done flow in headless Chromium.
        const fakeStream = { getTracks: () => [{ stop: () => undefined }] };
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: { getUserMedia: async () => fakeStream },
        });
        class FakeMediaRecorder {
          state: 'inactive' | 'recording' | 'paused' = 'inactive';
          mimeType = 'audio/webm';
          ondataavailable: ((e: { data: Blob }) => void) | null = null;
          onstop: (() => void) | null = null;
          onerror: (() => void) | null = null;
          static isTypeSupported(t: string) {
            return t.startsWith('audio/webm');
          }
          start() {
            this.state = 'recording';
          }
          pause() {
            this.state = 'paused';
          }
          resume() {
            this.state = 'recording';
          }
          stop() {
            this.state = 'inactive';
            this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' }) });
            this.onstop?.();
          }
        }
        (window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeMediaRecorder;
      },
    });
    try {
      await page.evaluate(() => {
        history.pushState(null, '', '/import?tab=voice');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      await expect(page.locator('.voice-panel')).toBeVisible();

      // Switch speaking language to Arabic
      await page.locator('.voice-panel .lang-switch button[lang="ar"]').click();
      await expect(page.locator('.voice-panel .lang-switch button[lang="ar"]')).toHaveAttribute('aria-checked', 'true');

      // Tap Start → Pause → Continue → Done
      await page.locator('.voice-main-btn').click();
      await expect(page.locator('.voice-live.is-recording')).toBeVisible();
      await page.locator('.voice-controls button').nth(0).click();
      await expect(page.locator('.voice-live.is-paused')).toBeVisible();
      await page.locator('.voice-controls button').nth(0).click();
      await expect(page.locator('.voice-live.is-recording')).toBeVisible();
      await page.locator('.voice-controls button').nth(1).click();

      // Saved clip appears with playback control
      await expect(page.locator('.voice-clips .voice-clip')).toHaveCount(1);
      await expect(page.locator('.voice-clips audio')).toHaveCount(1);

      // Start over from idle with saved clips asks for inline confirmation first; "Keep" preserves clips
      await page.locator('.voice-idle .voice-restart-btn').click();
      await expect(page.locator('.voice-confirm')).toBeVisible();
      await page.locator('.voice-confirm-actions button').nth(1).click();
      await expect(page.locator('.voice-confirm')).toHaveCount(0);
      await expect(page.locator('.voice-clips .voice-clip')).toHaveCount(1);

      // If mic fails when confirming Start over, previously saved clips stay intact
      await page.evaluate(() => {
        const md = navigator.mediaDevices as { getUserMedia: () => Promise<unknown>; __orig?: () => Promise<unknown> };
        md.__orig = md.getUserMedia;
        md.getUserMedia = async () => {
          throw new Error('Permission denied');
        };
      });
      await page.locator('.voice-idle .voice-restart-btn').click();
      await page.locator('.voice-confirm-actions button.danger').click();
      await expect(page.locator('.voice-panel .form-error')).toBeVisible();
      await expect(page.locator('.voice-clips .voice-clip')).toHaveCount(1);

      // Restore mic; confirming Start over now deletes saved clips and starts fresh recording
      await page.evaluate(() => {
        const md = navigator.mediaDevices as { getUserMedia: () => Promise<unknown>; __orig?: () => Promise<unknown> };
        if (md.__orig) md.getUserMedia = md.__orig;
      });
      await page.locator('.voice-idle .voice-restart-btn').click();
      await page.locator('.voice-confirm-actions button.danger').click();
      await expect(page.locator('.voice-live.is-recording')).toBeVisible();
      await expect(page.locator('.voice-clips')).toHaveCount(0);

      // Start over within the first 10s with 0 saved clips restarts immediately (no extra confirmation)
      await page.locator('.voice-live .voice-restart-btn').click();
      await expect(page.locator('.voice-live.is-recording')).toBeVisible();
      await expect(page.locator('.voice-timer')).toHaveText('00:00');
      await expect(page.locator('.voice-clips')).toHaveCount(0);

      // Finish the fresh take and submit
      await page.locator('.voice-controls button').nth(1).click();
      await expect(page.locator('.voice-clips .voice-clip')).toHaveCount(1);

      // Submit creates a voice draft in Firestore/Storage emulator and navigates to /drafts/:id
      await page.locator('.voice-panel button[type="submit"]').click();
      await expect(page).toHaveURL(/\/drafts\/.+$/);
    } finally {
      await close();
    }
  });

  test('Voice dictation: Start over ignores stale SpeechRecognition onresult/onend and meets >=44px tap target', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, {
      userAgent: ANDROID_UA,
      initScript: () => {
        const instances: Array<{
          started: boolean;
          aborted: boolean;
          onresult: ((e: unknown) => void) | null;
          onerror: ((e: unknown) => void) | null;
          onend: (() => void) | null;
          capturedResult?: ((e: unknown) => void) | null;
          capturedEnd?: (() => void) | null;
        }> = [];
        class FakeSpeechRecognition {
          lang = '';
          continuous = false;
          interimResults = false;
          started = false;
          aborted = false;
          onresult: ((e: unknown) => void) | null = null;
          onerror: ((e: unknown) => void) | null = null;
          onend: (() => void) | null = null;
          capturedResult: ((e: unknown) => void) | null = null;
          capturedEnd: (() => void) | null = null;
          constructor() {
            instances.push(this);
          }
          start() {
            this.started = true;
            this.capturedResult = this.onresult;
            this.capturedEnd = this.onend;
          }
          stop() {
            this.aborted = true;
          }
          abort() {
            this.aborted = true;
          }
        }
        (window as unknown as { SpeechRecognition: unknown; __srInstances: unknown }).SpeechRecognition = FakeSpeechRecognition;
        (window as unknown as { __srInstances: unknown }).__srInstances = instances;
      },
    });
    try {
      await page.evaluate(() => {
        history.pushState(null, '', '/import?tab=voice');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      await page.locator('.voice-mode-link').click();
      await page.locator('.voice-main-btn').click();

      // Emit an initial sentence (>= 20 chars) from recognizer #0
      await page.evaluate(() => {
        const list = (window as unknown as { __srInstances: Array<{ onresult: ((e: unknown) => void) | null }> }).__srInstances;
        list[0].onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'Take two cups of flour and mix well' } }] });
      });
      await expect(page.locator('.voice-panel textarea')).toHaveValue('Take two cups of flour and mix well');

      // Tap target height of dictation Start over button must be >= 44 px
      const btnBox = await page.locator('.voice-restart-btn').boundingBox();
      expect(btnBox?.height ?? 0).toBeGreaterThanOrEqual(44);

      // Clicking Start over with >=20 chars shows confirmation; confirming restarts with recognizer #1
      await page.locator('.voice-restart-btn').click();
      await expect(page.locator('.voice-confirm')).toBeVisible();
      await page.locator('.voice-confirm-actions button.danger').click();
      await expect(page.locator('.voice-panel textarea')).toHaveValue('');

      // Simulate old recognizer #0 firing stale late onresult AND onend (even via captured handlers)
      await page.evaluate(() => {
        const list = (window as unknown as {
          __srInstances: Array<{
            onresult: ((e: unknown) => void) | null;
            onend: (() => void) | null;
            capturedResult: ((e: unknown) => void) | null;
            capturedEnd: (() => void) | null;
          }>;
        }).__srInstances;
        list[0].capturedResult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'STALE OLD SENTENCE' } }] });
        list[0].capturedEnd?.();
      });
      // Wait past the 180ms auto-restart window to verify no duplicate 3rd recognizer spawns
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => (window as unknown as { __srInstances: unknown[] }).__srInstances.length)).toBe(2);
      await expect(page.locator('.voice-panel textarea')).toHaveValue('');

      // New recognizer #1 still receives fresh speech cleanly
      await page.evaluate(() => {
        const list = (window as unknown as { __srInstances: Array<{ onresult: ((e: unknown) => void) | null }> }).__srInstances;
        list[1].onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'Fresh recipe start' } }] });
      });
      await expect(page.locator('.voice-panel textarea')).toHaveValue('Fresh recipe start');
    } finally {
      await close();
    }
  });

  test('Editor: unit dropdown selects standard units and supports custom free-text units', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, { userAgent: ANDROID_UA });
    try {
      await page.evaluate(() => {
        history.pushState(null, '', '/new');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      const unitSelect = page.locator('select.ing-unit').first();
      await expect(unitSelect).toBeVisible();
      await expect(unitSelect).toHaveValue('');

      // Pick a standard unit from the dropdown
      await unitSelect.selectOption('tbsp');
      await expect(unitSelect).toHaveValue('tbsp');

      // Pick "Other…" to enter a custom free-text unit, then confirm it stays in the select
      await unitSelect.selectOption('__custom__');
      const customInput = page.locator('input.ing-unit').first();
      await expect(customInput).toBeVisible();
      await customInput.fill('Stange');
      await customInput.press('Enter');
      await expect(page.locator('select.ing-unit').first()).toHaveValue('Stange');

      // Entering an alias in custom mode snaps back to the canonical standard unit
      await page.locator('select.ing-unit').first().selectOption('__custom__');
      await page.locator('input.ing-unit').first().fill('Esslöffel');
      await page.locator('input.ing-unit').first().press('Enter');
      await expect(page.locator('select.ing-unit').first()).toHaveValue('tbsp');

      // Clearing back to no unit
      await page.locator('select.ing-unit').first().selectOption('');
      await expect(page.locator('select.ing-unit').first()).toHaveValue('');
    } finally {
      await close();
    }
  });

  test('Recipe page: non-author can calculate and immediately view nutrition on a recipe without nutrition', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, { userAgent: ANDROID_UA });
    try {
      let seenRecipeId: string | undefined;
      await page.route('**/estimateNutrition', async (route) => {
        const body = route.request().postDataJSON() as { data?: { recipeId?: string } } | null;
        seenRecipeId = body?.data?.recipeId;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            result: {
              perServing: { kcal: 380, protein: 14.5, carbs: 42, sugar: 4.1, fat: 16.2, saturatedFat: 3.1, fiber: 5.2, salt: 1.4 },
              servings: 4,
              confidence: 'high',
              items: [],
            },
          }),
        });
      });

      await page.evaluate(() => {
        history.pushState(null, '', '/r/warak-enab');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      const calcBtn = page.locator('.nutrition-empty .nutrition-calc-btn');
      await expect(calcBtn).toBeVisible();
      await calcBtn.click();

      await expect(page.locator('details.nutrition-view[open]')).toBeVisible();
      await expect(page.locator('.nutrition-table')).toContainText('380 kcal');
      expect(seenRecipeId).toBe('warak-enab');
    } finally {
      await close();
    }
  });

  test('Export to PDF: single recipe and whole cookbook print flows set clean PDF titles and hide app chrome in print media', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, {
      userAgent: ANDROID_UA,
      initScript: () => {
        const w = window as unknown as { __printedTitles?: string[] };
        w.__printedTitles = [];
        window.print = () => {
          w.__printedTitles!.push(document.title);
          window.dispatchEvent(new Event('afterprint'));
        };
      },
    });
    try {
      // 1) Single recipe PDF export
      await page.evaluate(() => {
        history.pushState(null, '', '/r/topfenpalatschinken');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      const printBtn = page.locator('.print-btn');
      await expect(printBtn).toBeVisible();
      await expect(printBtn).toContainText('Save as PDF');
      const baseTitle = await page.title();
      await printBtn.click();
      const printedSingle = await page.evaluate(() => (window as unknown as { __printedTitles: string[] }).__printedTitles);
      expect(printedSingle).toHaveLength(1);
      expect(printedSingle[0]).toContain('Family Cookbook');
      expect(await page.title()).toBe(baseTitle);

      // Verify @media print hides interactive chrome while showing brand header & recipe content
      await page.emulateMedia({ media: 'print' });
      await expect(page.locator('.bottom-nav')).toBeHidden();
      await expect(page.locator('.hero-actions')).toBeHidden();
      await expect(page.locator('.private-note')).toBeHidden();
      await expect(page.locator('.print-brand')).toBeVisible();
      await expect(page.locator('.recipe-title')).toBeVisible();
      await page.emulateMedia({ media: 'screen' });

      // 2) Whole cookbook PDF export from Private recipes
      await page.evaluate(() => {
        history.pushState(null, '', '/c/private');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      const exportBookLink = page.locator('.collection-actions a', { hasText: 'Export as PDF' });
      await expect(exportBookLink).toBeVisible();
      await exportBookLink.click();
      await expect(page).toHaveURL(/\/c\/private\/print$/);
      await expect(page.locator('.print-cover-title')).toContainText('Private recipes');
      await expect(page.locator('.print-toc-list li')).toHaveCount(1);
      await expect(page.locator('.print-recipe')).toHaveCount(1);

      await page.locator('.print-go-btn').click();
      const printedAll = await page.evaluate(() => (window as unknown as { __printedTitles: string[] }).__printedTitles);
      expect(printedAll).toHaveLength(2);
      expect(printedAll[1]).toBe('Private recipes — Family Cookbook');
    } finally {
      await close();
    }
  });

  test('Recipe page: Fix with AI in More menu opens editor pre-filled with repaired ingredients, steps, and review banner', async ({ browser }) => {
    const { page, close } = await openSignedIn(browser, { userAgent: ANDROID_UA });
    try {
      let seenRecipeId: string | undefined;
      await page.route('**/repairRecipe', async (route) => {
        const body = route.request().postDataJSON() as { data?: { recipeId?: string } } | null;
        seenRecipeId = body?.data?.recipeId;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            result: {
              originalLanguage: 'en',
              text: {
                original: {
                  title: 'Clean Pizza Dough',
                  description: 'Soft overnight dough.',
                  ingredients: [
                    { amount: 500, unit: 'g', name: 'flour' },
                    { amount: 325, unit: 'ml', name: 'water' },
                  ],
                  steps: ['Mix ingredients well.', 'Rest overnight and bake.'],
                },
                de: {
                  title: 'Sauberer Pizzateig',
                  description: 'Weicher Über-Nacht-Teig.',
                  ingredients: [
                    { amount: 500, unit: 'g', name: 'Mehl' },
                    { amount: 325, unit: 'ml', name: 'Wasser' },
                  ],
                  steps: ['Zutaten gut mischen.', 'Über Nacht ruhen lassen und backen.'],
                },
                en: {
                  title: 'Clean Pizza Dough',
                  description: 'Soft overnight dough.',
                  ingredients: [
                    { amount: 500, unit: 'g', name: 'flour' },
                    { amount: 325, unit: 'ml', name: 'water' },
                  ],
                  steps: ['Mix ingredients well.', 'Rest overnight and bake.'],
                },
              },
              servings: 4,
              prepMinutes: 15,
              cookMinutes: 12,
              totalMinutes: 27,
              labels: ['vegetarian'],
              flags: [],
              warnings: [],
            },
          }),
        });
      });

      // Open the member's own private recipe (author has the More menu)
      await page.evaluate(() => {
        history.pushState(null, '', '/c/private');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      await page.locator('.recipe-list a.recipe-card').first().click();
      await expect(page.locator('.recipe-title')).toBeVisible();

      // Open ⋮ menu and tap "Fix with AI"
      await page.locator('.hero-actions button[aria-label="More"]').click();
      const tidyItem = page.locator('.menu button[role="menuitem"]', { hasText: 'Fix with AI' });
      await expect(tidyItem).toBeVisible();
      await tidyItem.click();

      // Navigates to edit page pre-filled with AI-repaired content and review banner
      await expect(page).toHaveURL(/\/r\/.+\/edit$/);
      await expect(page.locator('.callout-info')).toContainText('AI tidied up this recipe');
      await expect(page.locator('input.input-title')).toHaveValue('Clean Pizza Dough');
      expect(seenRecipeId).toMatch(/^private-/);
    } finally {
      await close();
    }
  });
});
