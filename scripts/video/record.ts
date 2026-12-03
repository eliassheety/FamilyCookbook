// Step 2: Record the app in Playwright against the local Firebase emulators + demo seed.
// - Part 1 (Android Chrome UA, 412x915, dpr 2.625): Scenes 1–6 (Home → Filters → Hummus → Languages/Originals → Photo Import → Other Imports → Android Install).
// - Part 2 (iPhone Safari UA, 390x844, dpr 3, non-standalone): Scene 7 (iOS Install).
// Every tap draws a visible copper ripple circle + ~0.5s calm pause, and each scene holds to match the
// measured voice-over duration in durations.json (never speeding up the voice).
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import playwright from '../../web/node_modules/@playwright/test/index.js';
import type { Locator, Page } from '../../web/node_modules/@playwright/test/index.js';
const { chromium } = playwright;
import { BASE_URL, BUILD_DIR, BUILD_ENV, E2E_DIR, HOST, PASSWORD, PORTS, PROJECT_ID, REPO_DIR, WEB_DIR, chromePath, userEmail } from '../../web/e2e/env.ts';
import { seed } from '../../web/e2e/seed.ts';
import { seedVideoOverlay, stubKaakDraftReady } from './seed-video.ts';
import { UI_LABELS, type VideoLang } from './script.ts';
import type { VoiceTrackMeta } from './tts.ts';

const DIR = dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = join(DIR, 'assets');

export interface SceneSegmentTiming {
  id: string;
  part: 'android' | 'ios' | 'outro';
  /** Start time inside its recorded clip (seconds). */
  clipStartSec: number;
  /** End time inside its recorded clip (seconds). */
  clipEndSec: number;
  /** Actual duration of this scene in the final video (seconds). */
  durationSec: number;
}

export interface RecordingManifest {
  lang: VideoLang;
  androidVideo: string;
  iosVideo: string;
  androidSize: { width: number; height: number };
  iosSize: { width: number; height: number };
  segments: SceneSegmentTiming[];
}

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IOS_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/** Injected into every page: 60Hz rAF cubic-eased scrolling + gliding touch pointer + copper tap ripple + spotlight. */
const VISUAL_HELPER_INIT = `
(() => {
  const style = document.createElement('style');
  style.textContent = \`
    #fkb-pointer {
      position: fixed;
      z-index: 2147483646;
      pointer-events: none;
      width: 26px;
      height: 26px;
      margin: -13px 0 0 -13px;
      border-radius: 50%;
      background: rgba(184, 86, 43, 0.34);
      border: 2.5px solid rgba(255, 252, 247, 0.92);
      box-shadow: 0 3px 12px rgba(34, 24, 14, 0.28);
      opacity: 0;
      left: 206px;
      top: 460px;
      transition: left 340ms cubic-bezier(0.22, 1, 0.36, 1), top 340ms cubic-bezier(0.22, 1, 0.36, 1), transform 180ms ease, opacity 240ms ease;
    }
    #fkb-pointer.is-visible { opacity: 1; }
    #fkb-pointer.is-press { transform: scale(0.78); background: rgba(184, 86, 43, 0.62); }
    #fkb-tap-dot {
      position: fixed;
      z-index: 2147483647;
      pointer-events: none;
      width: 46px;
      height: 46px;
      margin: -23px 0 0 -23px;
      border-radius: 50%;
      border: 3px solid #b8562b;
      background: rgba(184, 86, 43, 0.22);
      box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.72), 0 4px 16px rgba(0, 0, 0, 0.18);
      transform: scale(0.4);
      opacity: 0;
      transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 340ms ease;
    }
    #fkb-tap-dot.is-show { transform: scale(1.06); opacity: 1; }
    #fkb-tap-dot.is-fade { transform: scale(1.42); opacity: 0; }
    .fkb-spotlight {
      outline: 3px solid #b8562b !important;
      outline-offset: 4px !important;
      box-shadow: 0 0 0 8px rgba(184, 86, 43, 0.18) !important;
      border-radius: 12px !important;
      transition: outline-color 220ms ease, box-shadow 220ms ease !important;
    }
  \`;
  const mount = () => {
    if (!document.head.contains(style)) document.head.appendChild(style);
    if (!document.getElementById('fkb-pointer')) {
      const ptr = document.createElement('div');
      ptr.id = 'fkb-pointer';
      document.body.appendChild(ptr);
    }
    if (!document.getElementById('fkb-tap-dot')) {
      const dot = document.createElement('div');
      dot.id = 'fkb-tap-dot';
      document.body.appendChild(dot);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  window.__fkbSmoothScrollBy = (target, dx, dy, durationMs = 700) =>
    new Promise((resolve) => {
      const isWin = !target || target === window;
      const sx = isWin ? window.scrollX : target.scrollLeft;
      const sy = isWin ? window.scrollY : target.scrollTop;
      const t0 = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - t0) / Math.max(1, durationMs));
        const k = ease(p);
        if (isWin) window.scrollTo(sx + dx * k, sy + dy * k);
        else {
          target.scrollLeft = sx + dx * k;
          target.scrollTop = sy + dy * k;
        }
        if (p < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });

  window.__fkbSmoothScrollToY = (targetY, durationMs = 650) =>
    window.__fkbSmoothScrollBy(window, 0, targetY - window.scrollY, durationMs);

  window.__fkbSmoothIntoView = (el, durationMs = 480) => {
    if (!el) return Promise.resolve();
    const rect = el.getBoundingClientRect();
    // Check if inside a scrollable dialog/sheet container first
    let scroller = el.parentElement;
    while (scroller && scroller !== document.body && scroller !== document.documentElement) {
      const oy = getComputedStyle(scroller).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && scroller.scrollHeight > scroller.clientHeight + 4) {
        const sRect = scroller.getBoundingClientRect();
        const pad = 48;
        if (rect.top < sRect.top + pad || rect.bottom > sRect.bottom - pad) {
          const dy = rect.top - (sRect.top + sRect.height * 0.42);
          return window.__fkbSmoothScrollBy(scroller, 0, dy, durationMs);
        }
        return Promise.resolve();
      }
      scroller = scroller.parentElement;
    }
    const padTop = 80;
    const padBottom = 110;
    if (rect.top >= padTop && rect.bottom <= window.innerHeight - padBottom) return Promise.resolve();
    const targetY = Math.max(0, window.scrollY + rect.top - window.innerHeight * 0.36);
    return window.__fkbSmoothScrollToY(targetY, durationMs);
  };

  window.__fkbMovePointer = (x, y) => {
    mount();
    const ptr = document.getElementById('fkb-pointer');
    if (!ptr) return;
    ptr.classList.add('is-visible');
    ptr.style.left = x + 'px';
    ptr.style.top = y + 'px';
  };

  window.__fkbShowTap = (x, y) => {
    mount();
    const ptr = document.getElementById('fkb-pointer');
    if (ptr) {
      ptr.classList.add('is-visible', 'is-press');
      ptr.style.left = x + 'px';
      ptr.style.top = y + 'px';
      setTimeout(() => ptr.classList.remove('is-press'), 190);
    }
    const dot = document.getElementById('fkb-tap-dot');
    if (!dot) return;
    dot.classList.remove('is-show', 'is-fade');
    dot.style.left = x + 'px';
    dot.style.top = y + 'px';
    void dot.offsetWidth;
    dot.classList.add('is-show');
    setTimeout(() => {
      dot.classList.remove('is-show');
      dot.classList.add('is-fade');
    }, 340);
  };
})();
`;

async function sleep(ms: number) {
  if (ms > 0) await new Promise((r) => setTimeout(r, ms));
}

async function waitUntil(startMs: number, targetSec: number) {
  const remaining = startMs + targetSec * 1000 - Date.now();
  if (remaining > 0) await sleep(remaining);
}

async function smoothIntoView(locator: Locator, durationMs = 460) {
  await locator.evaluate(
    (el, dur) => (window as unknown as { __fkbSmoothIntoView?: (e: Element, d: number) => Promise<void> }).__fkbSmoothIntoView?.(el, dur),
    durationMs,
  );
  await sleep(80);
}

async function tap(page: Page, locator: Locator, pauseAfterMs = 500) {
  await smoothIntoView(locator, 420);
  const box = await locator.boundingBox();
  if (!box) throw new Error('tap(): target element has no bounding box');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.evaluate(
    ([x, y]) => (window as unknown as { __fkbMovePointer?: (a: number, b: number) => void }).__fkbMovePointer?.(x, y),
    [cx, cy] as const,
  );
  await sleep(300);
  await page.evaluate(
    ([x, y]) => (window as unknown as { __fkbShowTap?: (a: number, b: number) => void }).__fkbShowTap?.(x, y),
    [cx, cy] as const,
  );
  await sleep(120);
  await locator.click();
  await sleep(pauseAfterMs);
}

async function spotlight(locator: Locator, holdMs: number) {
  await smoothIntoView(locator, 420);
  await locator.evaluate((el) => el.classList.add('fkb-spotlight'));
  await sleep(holdMs);
  await locator.evaluate((el) => el.classList.remove('fkb-spotlight'));
}

async function smoothScroll(page: Page, deltaY: number, durationMs = 900) {
  await page.evaluate(
    ([dy, dur]) => (window as unknown as { __fkbSmoothScrollBy?: (t: null, x: number, y: number, d: number) => Promise<void> }).__fkbSmoothScrollBy?.(null, 0, dy, dur),
    [deltaY, durationMs] as const,
  );
}

async function smoothScrollToTop(page: Page, durationMs = 680) {
  await page.evaluate(
    (dur) => (window as unknown as { __fkbSmoothScrollToY?: (y: number, d: number) => Promise<void> }).__fkbSmoothScrollToY?.(0, dur),
    durationMs,
  );
}

/** Strip API keys and credentials before spawning emulators, Vite, static server, or Chromium. */
function sanitizedEnv(extra?: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  const blocked = new Set([
    'GEMINI_API_KEY',
    'ANTHROPIC_API_KEY',
    'GMAIL_USER',
    'GMAIL_APP_PASSWORD',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'GH_TOKEN',
    'GITHUB_TOKEN',
  ]);
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !blocked.has(k)) env[k] = v;
  }
  return { ...env, ...extra };
}

async function signIn(page: Page, lang: VideoLang) {
  const email = userEmail('admin', lang);
  await page.goto(BASE_URL, { waitUntil: 'load' });
  await page.waitForFunction(() => '__fkbEmulatorSignIn' in window, { timeout: 30_000 });
  await page.evaluate(
    ([e, p, l]) => {
      localStorage.removeItem('fkb.installDismissed');
      localStorage.setItem('fkb.lang', l);
      return (window as unknown as { __fkbEmulatorSignIn: (a: string, b: string) => Promise<void> }).__fkbEmulatorSignIn(e, p);
    },
    [email, PASSWORD, lang] as const,
  );
  await page.waitForSelector('.bottom-nav', { timeout: 30_000 });
  await page.waitForSelector('.recipe-card', { timeout: 25_000 });
  await sleep(700);
  // Wait for visible card images to load so frames never show blank placeholders
  await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll('img')].filter((i) => i.getBoundingClientRect().top < window.innerHeight * 1.5);
    await Promise.all(
      imgs.map((img) =>
        img.complete ? Promise.resolve() : new Promise((res) => { img.onload = res; img.onerror = res; setTimeout(res, 2500); }),
      ),
    );
  });
}

export interface EmulatorEnv {
  cleanup: () => void;
}

export async function startEmulatorEnv(skipBuild = false): Promise<EmulatorEnv> {
  const children: ChildProcess[] = [];
  const spawnBg = (cmd: string, argv: string[], opts: { cwd?: string; env?: Record<string, string> } = {}) => {
    const child = spawn(cmd, argv, {
      cwd: opts.cwd ?? WEB_DIR,
      env: sanitizedEnv(opts.env),
      stdio: 'ignore',
      detached: true,
    });
    children.push(child);
    return child;
  };
  const runSyncAsync = (cmd: string, argv: string[], opts: { cwd?: string; env?: Record<string, string> } = {}) =>
    new Promise<number>((resolve) => {
      const child = spawn(cmd, argv, { cwd: opts.cwd ?? WEB_DIR, env: sanitizedEnv(opts.env), stdio: 'inherit' });
      child.on('exit', (c) => resolve(c ?? 1));
    });
  const up = async (url: string, timeoutMs: number, what: string) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      try {
        await fetch(url);
        return;
      } catch {
        await sleep(300);
      }
    }
    throw new Error(`${what} did not start (${url})`);
  };
  const cleanup = () => {
    for (const c of children) {
      try {
        if (c.pid) process.kill(-c.pid, 'SIGTERM');
      } catch {
        /* already gone */
      }
    }
  };

  const emuDir = join(E2E_DIR, '.emu');
  mkdirSync(emuDir, { recursive: true });
  copyFileSync(join(REPO_DIR, 'firestore.rules'), join(emuDir, 'firestore.rules'));
  copyFileSync(join(E2E_DIR, 'storage.test.rules'), join(emuDir, 'storage.rules'));
  writeFileSync(
    join(emuDir, 'firebase.json'),
    JSON.stringify({
      firestore: { rules: 'firestore.rules' },
      storage: { rules: 'storage.rules' },
      emulators: {
        auth: { port: PORTS.auth, host: HOST },
        firestore: { port: PORTS.firestore, host: HOST, websocketPort: PORTS.websocket },
        storage: { port: PORTS.storage, host: HOST },
        hub: { port: PORTS.hub, host: HOST },
        logging: { port: PORTS.logging, host: HOST },
        ui: { enabled: false },
        singleProjectMode: true,
      },
    }),
  );

  const reuseEmu = await fetch(`http://${HOST}:${PORTS.firestore}/`).then(() => true, () => false);
  if (!reuseEmu) {
    const [cmd, ...pre] = (process.env.FIREBASE_CLI ?? 'npx -y firebase-tools@14').split(' ');
    console.log('[video:rec] starting Firebase emulators (auth, firestore, storage)');
    spawnBg(cmd, [...pre, 'emulators:start', '--project', PROJECT_ID, '--only', 'auth,firestore,storage'], { cwd: emuDir });
  }

  const buildPromise =
    skipBuild && existsSync(join(BUILD_DIR, 'index.html'))
      ? Promise.resolve(0)
      : (console.log('[video:rec] building web app (emulator config)'),
        runSyncAsync('npx', ['vite', 'build', '--manifest', '--outDir', BUILD_DIR, '--emptyOutDir', '--logLevel', 'warn'], {
          env: BUILD_ENV,
        }));

  await Promise.all([
    up(`http://${HOST}:${PORTS.firestore}/`, 120_000, 'Firestore emulator'),
    up(`http://${HOST}:${PORTS.auth}/`, 120_000, 'Auth emulator'),
    up(`http://${HOST}:${PORTS.storage}/`, 120_000, 'Storage emulator'),
  ]);
  if ((await buildPromise) !== 0) {
    cleanup();
    throw new Error('web build failed');
  }

  const reusePreview = await fetch(BASE_URL).then(() => true, () => false);
  if (!reusePreview) {
    spawnBg('node', ['e2e/serve.ts', BUILD_DIR, String(PORTS.preview)]);
    await up(BASE_URL, 30_000, 'static preview server');
  }

  return { cleanup };
}

export async function recordLanguage(lang: VideoLang, voiceMeta: VoiceTrackMeta, workDir: string): Promise<RecordingManifest> {
  // Fresh deterministic demo data + editorial photos for each language recording
  await seed();
  await seedVideoOverlay();

  const recDir = join(workDir, 'recordings', lang);
  mkdirSync(recDir, { recursive: true });

  const labels = UI_LABELS[lang];
  const exe = chromePath(chromium.executablePath());
  const segments: SceneSegmentTiming[] = [];
  // Playwright records at CSS viewport size; matching recordVideo.size to viewport avoids gray padding.
  const recordSizeAndroid = { width: 412, height: 915 };
  const recordSizeIos = { width: 390, height: 844 };
  let androidVideoPath = '';
  let iosVideoPath = '';

  async function withRetry<T>(label: string, fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (e) {
        lastErr = e;
        if (attempt < maxAttempts) {
          console.warn(`[video:rec] ${lang}/${label} attempt ${attempt} failed (${e instanceof Error ? e.message.split('\n')[0] : e}) — retrying`);
          await sleep(1000);
        }
      }
    }
    throw lastErr;
  }

  // ── PART 1: Android Chrome UA (412x915, dpr 2) ──
  const androidPart = await withRetry('android', async () => {
    const partSegs: SceneSegmentTiming[] = [];
    const b = await chromium.launch({
      executablePath: exe,
      headless: true,
      env: sanitizedEnv(),
      args: ['--no-sandbox', '--no-proxy-server'],
    });
    try {
      const androidCtx = await b.newContext({
        viewport: { width: 412, height: 915 },
        deviceScaleFactor: 2,
        userAgent: ANDROID_UA,
        locale: lang === 'ar' ? 'ar-LB' : 'en-US',
        hasTouch: true,
        isMobile: true,
        serviceWorkers: 'block',
        recordVideo: { dir: recDir, size: recordSizeAndroid },
      });
      await androidCtx.addInitScript(VISUAL_HELPER_INIT);
      const page = await androidCtx.newPage();
      const tRecStart = Date.now();
      await signIn(page, lang);

      // Wait a moment so Home is completely settled before Scene 1 starts
      await sleep(350);

      // ── Scene 1: Home + silky rAF glide through "New" strip ──
      {
        const target = voiceMeta.scenes.home.sceneSec;
        const s0 = Date.now();
        const clipStartSec = (s0 - tRecStart) / 1000;
        await sleep(650);
        const strip = page.locator('.rail').first();
        if (await strip.isVisible().catch(() => false)) {
          await smoothIntoView(strip, 700);
          await sleep(250);
          const dirMult = lang === 'ar' ? -1 : 1;
          await strip.evaluate(
            (el, dx) =>
              (window as unknown as { __fkbSmoothScrollBy?: (t: Element, x: number, y: number, d: number) => Promise<void> }).__fkbSmoothScrollBy?.(
                el,
                dx,
                0,
                2200,
              ),
            dirMult * 360,
          );
          await sleep(300);
          await smoothScrollToTop(page, 750);
        }
        await waitUntil(s0, target);
        const clipEndSec = (Date.now() - tRecStart) / 1000;
        partSegs.push({ id: 'home', part: 'android', clipStartSec, clipEndSec, durationSec: clipEndSec - clipStartSec });
        console.log(`[video:rec] ${lang}/home: ${(clipEndSec - clipStartSec).toFixed(2)}s (target ${target}s)`);
      }

      // ── Scene 2: Filters (Vegetarian + Quick) → highlight card labels → search Hummus → open → Added by → servings + → heart ──
      {
        const target = voiceMeta.scenes.filters_recipe.sceneSec;
        const s0 = Date.now();
        const clipStartSec = (s0 - tRecStart) / 1000;

        const filtersBtn = page.getByRole('button', { name: new RegExp(labels.filters) }).first();
        await tap(page, filtersBtn, 400);

        const sheet = page.locator('.filter-sheet');
        await sheet.waitFor({ state: 'visible', timeout: 10_000 });
        const vegChip = sheet.getByRole('button', { name: new RegExp(labels.vegetarian) }).first();
        await tap(page, vegChip, 380);
        const quickChip = sheet.getByRole('button', { name: new RegExp(labels.quick) }).first();
        await tap(page, quickChip, 380);

        const applyBtn = sheet.locator('footer .btn-primary, .modal-foot .btn-primary, .btn-primary').last();
        await tap(page, applyBtn, 450);

        const firstCardChips = page.locator('.recipe-card .card-tags, .recipe-card .chips, .recipe-card').first();
        await spotlight(firstCardChips, 600);

        const searchInput = page.locator('.search input[type="search"]').first();
        await tap(page, searchInput, 220);
        await searchInput.pressSequentially(labels.searchHummus, { delay: 60 });
        await sleep(380);

        const hummusCard = page.locator('a.recipe-card[href="/r/hummus"]').first();
        await tap(page, hummusCard, 520);
        await page.waitForSelector('.recipe-title', { timeout: 10_000 });

        await spotlight(page.locator('.byline').first(), 500);

        const moreServingsBtn = page.locator('.stepper button').last();
        await tap(page, moreServingsBtn, 440);
        await tap(page, moreServingsBtn, 440);

        await smoothScrollToTop(page, 520);
        const favBtn = page.locator('.hero-actions button[aria-pressed]').first();
        await tap(page, favBtn, 360);

        await waitUntil(s0, target);
        const clipEndSec = (Date.now() - tRecStart) / 1000;
        partSegs.push({ id: 'filters_recipe', part: 'android', clipStartSec, clipEndSec, durationSec: clipEndSec - clipStartSec });
        console.log(`[video:rec] ${lang}/filters_recipe: ${(clipEndSec - clipStartSec).toFixed(2)}s (target ${target}s)`);
      }

      // ── Scene 3: Switch recipe language mirroring spoken order (EN: DE → AR → EN; AR: EN → DE → AR) + Original pages ──
      {
        const target = voiceMeta.scenes.languages.sceneSec;
        const s0 = Date.now();
        const clipStartSec = (s0 - tRecStart) / 1000;

        const langSwitch = page.locator('.recipe-lang');
        await smoothIntoView(langSwitch, 380);

        // Spoken order:
        // - EN: "English, German and Arabic" → already on EN, tap DE (~1.7s), then AR (~2.7s), then back to EN (~4.1s)
        // - AR: "بالعربي والإنكليزي والألماني" → already on AR, tap EN (~1.7s), then DE (~2.7s), then back to AR (~4.1s)
        const [firstCode, secondCode, backCode] = lang === 'en' ? (['de', 'ar', 'en'] as const) : (['en', 'de', 'ar'] as const);
        await waitUntil(s0, 1.15);
        await tap(page, langSwitch.locator(`button[lang="${firstCode}"]`), 350);
        await waitUntil(s0, 2.2);
        await tap(page, langSwitch.locator(`button[lang="${secondCode}"]`), 450);
        await waitUntil(s0, 3.55);
        await tap(page, langSwitch.locator(`button[lang="${backCode}"]`), 240);

        const origHeading = page.getByRole('heading', { name: labels.originalPhotos }).first();
        if (await origHeading.isVisible().catch(() => false)) {
          await smoothIntoView(origHeading, 650);
          await sleep(160);
          const origThumb = origHeading.locator('..').locator('button, img').first();
          if (await origThumb.isVisible().catch(() => false)) {
            await tap(page, origThumb, 950);
            const closeLb = page.locator('.lightbox button, [role="dialog"] button').first();
            if (await closeLb.isVisible().catch(() => false)) await tap(page, closeLb, 220);
          }
        } else {
          await smoothScroll(page, 500, 800);
        }

        await waitUntil(s0, target);
        const clipEndSec = (Date.now() - tRecStart) / 1000;
        partSegs.push({ id: 'languages', part: 'android', clipStartSec, clipEndSec, durationSec: clipEndSec - clipStartSec });
        console.log(`[video:rec] ${lang}/languages: ${(clipEndSec - clipStartSec).toFixed(2)}s (target ${target}s)`);
      }

      // ── Scene 4: Add a recipe → Photos → handwritten notebook page → stubbed draft ready → Save recipe ──
      {
        const target = voiceMeta.scenes.photo_import.sceneSec;
        const s0 = Date.now();
        const clipStartSec = (s0 - tRecStart) / 1000;

        const addNav = page.locator('.bottom-nav a[href="/import"]').first();
        await tap(page, addNav, 350);
        await page.waitForSelector('.choice-grid', { timeout: 10_000 });

        const photosTab = page.getByRole('tab', { name: labels.tabPhotos }).first();
        await tap(page, photosTab, 350);

        const fileInput = page.locator('input[type="file"]').first();
        await fileInput.setInputFiles(join(ASSETS_DIR, 'notebook_page.jpg'));
        await sleep(750);

        const submitBtn = page.locator('form button[type="submit"]').first();
        await tap(page, submitBtn, 260);

        await page.waitForURL(/\/drafts\/([^/?#]+)/, { timeout: 20_000 });
        const match = page.url().match(/\/drafts\/([^/?#]+)/);
        if (!match) throw new Error(`Expected /drafts/:id URL, got ${page.url()}`);
        const draftId = match[1];

        await sleep(850);
        await stubKaakDraftReady(draftId);

        await page.waitForSelector('.recipe-editor, form .btn-primary', { timeout: 15_000 });
        await sleep(550);

        await smoothScroll(page, 540, 1150);
        await sleep(320);

        const saveBtn = page.getByRole('button', { name: labels.saveRecipe }).first();
        await tap(page, saveBtn, 550);
        await page.waitForURL(/\/r\//, { timeout: 15_000 });

        await waitUntil(s0, target);
        const clipEndSec = (Date.now() - tRecStart) / 1000;
        partSegs.push({ id: 'photo_import', part: 'android', clipStartSec, clipEndSec, durationSec: clipEndSec - clipStartSec });
        console.log(`[video:rec] ${lang}/photo_import: ${(clipEndSec - clipStartSec).toFixed(2)}s (target ${target}s)`);
      }

      // ── Scene 5: Back in "Add a recipe" → briefly highlight "Link or text" and "Speak it" ──
      {
        const target = voiceMeta.scenes.other_imports.sceneSec;
        const s0 = Date.now();
        const clipStartSec = (s0 - tRecStart) / 1000;

        const addNav = page.locator('.bottom-nav a[href="/import"]').first();
        await tap(page, addNav, 500);
        await page.waitForSelector('.choice-grid', { timeout: 10_000 });

        const linkTab = page.getByRole('tab', { name: labels.tabLink }).first();
        await spotlight(linkTab, 1300);

        const voiceTab = page.getByRole('tab', { name: labels.tabVoice }).first();
        await tap(page, voiceTab, 400);
        await spotlight(voiceTab, 1300);

        await waitUntil(s0, target);
        const clipEndSec = (Date.now() - tRecStart) / 1000;
        partSegs.push({ id: 'other_imports', part: 'android', clipStartSec, clipEndSec, durationSec: clipEndSec - clipStartSec });
        console.log(`[video:rec] ${lang}/other_imports: ${(clipEndSec - clipStartSec).toFixed(2)}s (target ${target}s)`);
      }

      // ── Scene 6: Installing on Android (Banner → "Install app" → install.androidSteps highlighted) ──
      {
        const target = voiceMeta.scenes.install_android.sceneSec;
        const s0 = Date.now();
        const clipStartSec = (s0 - tRecStart) / 1000;

        const homeNav = page.locator('.bottom-nav a[href="/"]').first();
        await tap(page, homeNav, 600);
        await smoothScrollToTop(page, 400);

        const banner = page.locator('.install-banner').first();
        await banner.waitFor({ state: 'visible', timeout: 10_000 });
        await spotlight(banner, 850);

        const installBtn = banner.getByRole('button', { name: labels.installButton }).first();
        await tap(page, installBtn, 500);

        const steps = page.locator('.howto li');
        await steps.first().waitFor({ state: 'visible', timeout: 10_000 });
        const count = await steps.count();
        const perStepMs = Math.max(1150, Math.floor(((target - 3.8) * 1000) / Math.max(1, count)));
        for (let i = 0; i < count; i++) {
          await spotlight(steps.nth(i), perStepMs);
          await sleep(120);
        }

        await waitUntil(s0, target);
        const clipEndSec = (Date.now() - tRecStart) / 1000;
        partSegs.push({ id: 'install_android', part: 'android', clipStartSec, clipEndSec, durationSec: clipEndSec - clipStartSec });
        console.log(`[video:rec] ${lang}/install_android: ${(clipEndSec - clipStartSec).toFixed(2)}s (target ${target}s)`);
      }

      const vAndroid = page.video();
      await androidCtx.close();
      const videoPath = (await vAndroid?.path()) ?? '';
      if (!videoPath) throw new Error('Android Playwright video was not saved');
      return { videoPath, partSegs };
    } finally {
      await b.close();
    }
  });
  androidVideoPath = androidPart.videoPath;
  segments.push(...androidPart.partSegs);

  // ── PART 2: iPhone Safari UA (390x844, dpr 2, non-standalone) in a fresh Chromium process ──
  const iosPart = await withRetry('ios', async () => {
    const partSegs: SceneSegmentTiming[] = [];
    const iosBrowser = await chromium.launch({
      executablePath: exe,
      headless: true,
      env: sanitizedEnv(),
      args: ['--no-sandbox', '--no-proxy-server'],
    });
    try {
      const iosCtx = await iosBrowser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        userAgent: IOS_SAFARI_UA,
        locale: lang === 'ar' ? 'ar-LB' : 'en-US',
        hasTouch: true,
        isMobile: true,
        serviceWorkers: 'block',
        recordVideo: { dir: recDir, size: recordSizeIos },
      });
      await iosCtx.addInitScript(VISUAL_HELPER_INIT);
      const iosPage = await iosCtx.newPage();
      const tIosStart = Date.now();
      await signIn(iosPage, lang);
      await sleep(350);

      // ── Scene 7: Installing on iPhone (Banner → "Install app" → install.iosSteps highlighted) ──
      {
        const target = voiceMeta.scenes.install_ios.sceneSec;
        const s0 = Date.now();
        const clipStartSec = (s0 - tIosStart) / 1000;

        const banner = iosPage.locator('.install-banner').first();
        await banner.waitFor({ state: 'visible', timeout: 10_000 });
        await spotlight(banner, 700);

        const installBtn = banner.getByRole('button', { name: labels.installButton }).first();
        await tap(iosPage, installBtn, 450);

        const steps = iosPage.locator('.howto li');
        await steps.first().waitFor({ state: 'visible', timeout: 10_000 });
        const count = await steps.count();
        const perStepMs = Math.max(950, Math.floor(((target - 3.2) * 1000) / Math.max(1, count)));
        for (let i = 0; i < count; i++) {
          await spotlight(steps.nth(i), perStepMs);
          await sleep(120);
        }

        await waitUntil(s0, target);
        const clipEndSec = (Date.now() - tIosStart) / 1000;
        partSegs.push({ id: 'install_ios', part: 'ios', clipStartSec, clipEndSec, durationSec: clipEndSec - clipStartSec });
        console.log(`[video:rec] ${lang}/install_ios: ${(clipEndSec - clipStartSec).toFixed(2)}s (target ${target}s)`);
      }

      const vIos = iosPage.video();
      await iosCtx.close();
      const videoPath = (await vIos?.path()) ?? '';
      if (!videoPath) throw new Error('iOS Playwright video was not saved');
      return { videoPath, partSegs };
    } finally {
      await iosBrowser.close();
    }
  });
  iosVideoPath = iosPart.videoPath;
  segments.push(...iosPart.partSegs);

  // Add outro timing entry
  segments.push({
    id: 'outro',
    part: 'outro',
    clipStartSec: 0,
    clipEndSec: voiceMeta.scenes.outro.sceneSec,
    durationSec: voiceMeta.scenes.outro.sceneSec,
  });

  const manifest: RecordingManifest = {
    lang,
    androidVideo: androidVideoPath,
    iosVideo: iosVideoPath,
    androidSize: recordSizeAndroid,
    iosSize: recordSizeIos,
    segments,
  };
  writeFileSync(join(recDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}
