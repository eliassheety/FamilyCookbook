// Layout checks on real phone parameters: every screen × device × language.
import { test as base, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { ARTIFACTS_DIR, PASSWORD, userEmail, userUid, type Lang } from './env.ts';
import { SCENARIOS } from './scenarios.ts';
import { runLayoutChecks, type Violation } from './layout-checks.ts';

const test = base.extend<{ lang: Lang }>({ lang: ['de', { option: true }] });

const SHOTS = `${ARTIFACTS_DIR}/screens`;
mkdirSync(SHOTS, { recursive: true });
mkdirSync(`${ARTIFACTS_DIR}/violations`, { recursive: true });

async function settle(page: Page) {
  // Load every image now (the screenshot is full-page; lazy images off-screen would never load),
  // then wait for fonts, spinners and images.
  await page.evaluate(async () => {
    document.querySelectorAll('img[loading=lazy]').forEach((i) => ((i as HTMLImageElement).loading = 'eager'));
    await document.fonts.ready;
  });
  await page
    .waitForFunction(
      () => {
        // Placeholders off to the side (carousels) or in collapsed panels resolve only when opened.
        const shown = (e: Element) => {
          const r = e.getBoundingClientRect();
          return e.checkVisibility() && r.right > 0 && r.left < innerWidth;
        };
        if (document.querySelector('.state-loading')) return false;
        if (Array.from(document.querySelectorAll('.img-placeholder')).some(shown)) return false;
        return Array.from(document.images).every((i) => i.complete || !i.checkVisibility());
      },
      null,
      { timeout: 10_000 },
    )
    .catch(() => undefined); // missing photos show as placeholders — still a valid layout to check
  // Let late snapshots land: wait until the DOM has been quiet for 300 ms (at most 4 s).
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let timer = setTimeout(done, 300);
        const obs = new MutationObserver(() => {
          clearTimeout(timer);
          timer = setTimeout(done, 300);
        });
        const hard = setTimeout(done, 4_000);
        function done() {
          obs.disconnect();
          clearTimeout(hard);
          resolve();
        }
        obs.observe(document.body, { subtree: true, childList: true, characterData: true });
      }),
  );
}

function format(v: Violation[]) {
  return v.map((x) => `  [${x.check}] ${x.element}: ${x.detail}`).join('\n');
}

for (const sc of SCENARIOS) {
  test(sc.name, async ({ page, lang }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((l) => {
      if (!localStorage.getItem('fkb.lang')) localStorage.setItem('fkb.lang', l);
    }, lang);

    if (sc.role !== 'signedOut') {
      await page.goto('/');
      await page.waitForFunction(() => '__fkbEmulatorSignIn' in window);
      await page.evaluate(([e, p]) => (window as unknown as { __fkbEmulatorSignIn: (e: string, p: string) => Promise<void> }).__fkbEmulatorSignIn(e, p), [userEmail(sc.role, lang), PASSWORD]);
      await page.waitForSelector(sc.role === 'stranger' ? '.welcome .btn-link' : '.bottom-nav');
    }
    const path = sc.path(userUid(sc.role === 'signedOut' ? 'admin' : sc.role, lang));
    if (sc.role === 'signedOut' || sc.role === 'stranger') await page.goto(path);
    else if (path !== '/')
      // In-app navigation (like a tap) instead of a second full page load – much faster.
      await page.evaluate((p) => {
        history.pushState(null, '', p);
        dispatchEvent(new PopStateEvent('popstate'));
      }, path);
    await expect(page.locator(sc.ready).first(), `screen "${sc.name}" did not render (${sc.ready})`).toBeVisible();
    await settle(page);
    if (sc.act) {
      await sc.act(page, lang);
      await settle(page);
    }

    const opts = { expectDir: lang === 'ar' ? 'rtl' : 'ltr', minTarget: 44, checkBottomNav: false } as const;
    const violations = await page.evaluate(runLayoutChecks, opts);

    const shot = `${SHOTS}/${sc.name}--${info.project.name}.png`;
    try {
      await page.screenshot({ path: shot, fullPage: true, scale: 'css', animations: 'disabled', timeout: 15_000 });
    } catch {
      // Very long full-page captures occasionally stall in headless Chrome – keep at least the viewport.
      await page.screenshot({ path: shot, scale: 'css', timeout: 10_000 }).catch(() => undefined);
    }
    await info.attach('screenshot', { path: shot, contentType: 'image/png' }).catch(() => undefined);

    if (!sc.noShell) {
      // Bottom-nav overlap needs the page scrolled to its end (dialogs stay open on top).
      // Scroll to the end and stay there until the page height has been stable for a moment
      // (late Firestore snapshots can still add rows at the bottom).
      await page
        .waitForFunction(
          () => {
            const el = document.documentElement;
            const w = window as unknown as { __lastH?: number; __stableSince?: number };
            scrollTo({ top: el.scrollHeight, behavior: 'instant' });
            if (w.__lastH !== el.scrollHeight) {
              w.__lastH = el.scrollHeight;
              w.__stableSince = performance.now();
              return false;
            }
            return scrollY + innerHeight >= el.scrollHeight - 2 && performance.now() - (w.__stableSince ?? 0) > 600;
          },
          null,
          { timeout: 8_000, polling: 150 },
        )
        .catch(() => undefined);
      await page.waitForTimeout(50);
      const nav = await page.evaluate(runLayoutChecks, { ...opts, checkBottomNav: true });
      violations.push(...nav.filter((v) => v.check === 'bottom-nav'));
    }
    writeFileSync(`${ARTIFACTS_DIR}/violations/${sc.name}--${info.project.name}.json`, JSON.stringify(violations, null, 1));
    expect(errors, `uncaught page errors on "${sc.name}"`).toEqual([]);
    expect(violations.length, `${violations.length} layout problem(s) on "${sc.name}" (${info.project.name}), screenshot ${shot}:\n${format(violations)}\n`).toBe(0);
  });
}
