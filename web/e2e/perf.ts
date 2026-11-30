// Lighthouse on phone parameters (mobile preset: Moto G class, 4x CPU slowdown, slow 4G, simulated)
// against the production build + emulators. Budgets: e2e/budgets.json. Reports: e2e/artifacts/lighthouse/.
// Usage: node e2e/perf.ts   (servers must be running – use `npm run test:perf`)
import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';
import puppeteer from 'puppeteer-core';
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARTIFACTS_DIR, BASE_URL, E2E_DIR, PASSWORD, chromePath, userEmail, type Role } from './env.ts';

type PageCfg = { name: string; path: string; signedIn: boolean; role?: Role };
const { lighthouse: cfg } = JSON.parse(readFileSync(join(E2E_DIR, 'budgets.json'), 'utf8')) as {
  lighthouse: { runs: number; pages: PageCfg[]; budgets: Record<string, number>; knownGaps?: Record<string, Record<string, number>> };
};
const OUT = join(ARTIFACTS_DIR, 'lighthouse');
mkdirSync(OUT, { recursive: true });

const chromeBin = chromePath(chromium.executablePath());
const chrome = await chromeLauncher.launch({ chromePath: chromeBin, chromeFlags: ['--headless=new', '--no-sandbox', '--no-proxy-server', '--disable-gpu'] });
const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${chrome.port}`, defaultViewport: null });
const origin = new URL(BASE_URL).origin;

async function cdp() {
  const page = (await browser.pages())[0] ?? (await browser.newPage());
  return { page, session: await page.createCDPSession() };
}

/** Cold network: no HTTP cache, no service worker – but keep sign-in (IndexedDB) for member pages. */
async function coldButSignedIn() {
  const { session } = await cdp();
  await session.send('Network.clearBrowserCache');
  await session.send('Storage.clearDataForOrigin', { origin, storageTypes: 'service_workers,cache_storage' });
  await session.detach();
}

let signedInAs: string | null = null;
async function signIn(role: Role) {
  const email = userEmail(role, 'de');
  if (signedInAs === email) return;
  const { page } = await cdp();
  await page.goto(BASE_URL, { waitUntil: 'load' });
  await page.waitForFunction(() => '__fkbEmulatorSignIn' in window, { timeout: 30_000 });
  await page.evaluate((e, p) => (window as unknown as { __fkbEmulatorSignIn: (e: string, p: string) => Promise<void> }).__fkbEmulatorSignIn(e, p), email, PASSWORD);
  await page.waitForSelector('.bottom-nav', { timeout: 30_000 });
  await page.goto('about:blank');
  signedInAs = email;
}

const METRICS = ['largest-contentful-paint', 'cumulative-layout-shift', 'total-blocking-time', 'first-contentful-paint', 'speed-index'] as const;
type Result = { score: number; metrics: Record<string, number>; scriptKB: number; html: string };

async function measure(p: PageCfg): Promise<Result> {
  if (p.signedIn) {
    await signIn(p.role ?? 'admin');
    await coldButSignedIn();
  } else signedInAs = null; // Lighthouse resets storage → signed out
  const res = await lighthouse(`${BASE_URL}${p.path}`, {
    port: chrome.port,
    output: 'html',
    logLevel: 'error',
    onlyCategories: ['performance'],
    disableStorageReset: p.signedIn,
    // Firestore keeps a long-poll channel open, so the network never goes "quiet": don't wait the default 45 s.
    maxWaitForLoad: 10_000,
    disableFullPageScreenshot: true,
  });
  if (!res) throw new Error(`Lighthouse returned nothing for ${p.name}`);
  const { lhr } = res;
  if (lhr.runtimeError) throw new Error(`${p.name}: ${lhr.runtimeError.code} ${lhr.runtimeError.message}`);
  const items = ((lhr.audits['network-requests']?.details as { items?: { resourceType?: string; transferSize?: number }[] })?.items ?? []);
  const scriptKB = items.filter((i) => i.resourceType === 'Script').reduce((s, i) => s + (i.transferSize ?? 0), 0) / 1024;
  return {
    score: Math.round((lhr.categories.performance.score ?? 0) * 100),
    metrics: Object.fromEntries(METRICS.map((m) => [m, lhr.audits[m]?.numericValue ?? NaN])),
    scriptKB,
    html: res.report as string,
  };
}

const failures: string[] = [];
const openGaps: string[] = [];
const summary: Record<string, unknown> = {};
try {
  for (const p of cfg.pages) {
    const runs: Result[] = [];
    for (let i = 0; i < cfg.runs; i++) runs.push(await measure(p));
    // Median run by performance score (Lighthouse's own recommendation for noisy single runs).
    const med = [...runs].sort((a, b) => a.score - b.score)[Math.floor(runs.length / 2)];
    writeFileSync(join(OUT, `${p.name}.html`), med.html);
    const m = med.metrics;
    summary[p.name] = { score: med.score, scores: runs.map((r) => r.score), ...m, scriptKB: Math.round(med.scriptKB) };
    console.log(
      `${p.name.padEnd(8)} perf ${med.score} (runs ${runs.map((r) => r.score).join('/')})  LCP ${Math.round(m['largest-contentful-paint'])} ms  CLS ${m['cumulative-layout-shift'].toFixed(3)}  TBT ${Math.round(m['total-blocking-time'])} ms  FCP ${Math.round(m['first-contentful-paint'])} ms  JS ${Math.round(med.scriptKB)} KB`,
    );
    // Real budget, unless a temporary known-gap allowance exists for this page and metric.
    const gaps = (cfg.knownGaps?.[p.name] ?? {}) as Record<string, number>;
    const check = (key: string, value: number, worse: (v: number, limit: number) => boolean, fmt: (v: number) => string) => {
      const target = cfg.budgets[key];
      const limit = gaps[key] ?? target;
      if (worse(value, limit)) failures.push(`${p.name}: ${key} ${fmt(value)} (limit ${fmt(limit)}${limit !== target ? `, target ${fmt(target)}` : ''})`);
      else if (worse(value, target)) openGaps.push(`${p.name}: ${key} ${fmt(value)} – target ${fmt(target)} (allowed for now: ${fmt(limit)})`);
    };
    check('performance', med.score, (v, l) => v < l, (v) => String(v));
    check('largest-contentful-paint', m['largest-contentful-paint'], (v, l) => v > l, (v) => `${Math.round(v)} ms`);
    check('total-blocking-time', m['total-blocking-time'], (v, l) => v > l, (v) => `${Math.round(v)} ms`);
    check('cumulative-layout-shift', m['cumulative-layout-shift'], (v, l) => v > l, (v) => v.toFixed(3));
  }
} finally {
  writeFileSync(join(OUT, 'summary.json'), JSON.stringify(summary, null, 2));
  await browser.disconnect();
  chrome.kill();
}

if (openGaps.length) console.warn(`\nKnown gaps (below target, within the temporary allowance in budgets.json):\n  ${openGaps.join('\n  ')}`);
if (failures.length) {
  console.error(`\nLighthouse budgets FAILED (reports in ${OUT}):\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`\nLighthouse budgets ok (reports in ${OUT})`);
