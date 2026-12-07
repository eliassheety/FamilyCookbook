// Every screen state the family sees on a phone. Each one runs on every device × language project.
import type { Page } from '@playwright/test';
import type { Lang, Role } from './env.ts';
import { DEFAULT_LABELS } from '../../shared/labels.seed.ts';

export interface Scenario {
  name: string;
  role: Role | 'signedOut';
  path: (uid: string) => string;
  /** Selector that must be visible before checking (proves the right screen rendered). */
  ready: string;
  /** Interaction after load (open a sheet, switch a tab, type …). */
  act?: (page: Page, lang: Lang) => Promise<void>;
  /** Skip the bottom-nav overlap check (screens without the app shell). */
  noShell?: boolean;
}

const labelName = (id: string, lang: Lang) => DEFAULT_LABELS.find((l) => l.id === id)!.names[lang];

const clickTab = (i: number) => async (page: Page) => {
  await page.locator('[role=tab]').nth(i).click();
};

export const SCENARIOS: Scenario[] = [
  { name: 'login', role: 'signedOut', path: () => '/', ready: '.welcome .btn-primary', noShell: true },
  { name: 'no-access', role: 'stranger', path: () => '/', ready: '.welcome .btn-link', noShell: true },

  { name: 'home', role: 'admin', path: () => '/', ready: '.browse .recipe-grid li' },
  { name: 'home-member', role: 'member', path: () => '/', ready: '.browse .recipe-grid li' },
  { name: 'home-list', role: 'member', path: () => '/', ready: '.browse .recipe-grid li', act: async (p) => p.locator('.seg button').nth(1).click() },
  { name: 'home-filtered', role: 'admin', path: () => '/?l=lebanese,vegan&f=1', ready: '.active-chips' },
  // Own private "try first" recipes: shelf on home (home-member) and the filter.
  { name: 'home-private', role: 'member', path: () => '/?p=1', ready: '.browse .recipe-grid li .badge-private' },
  {
    name: 'home-search',
    role: 'admin',
    path: () => '/',
    ready: '.search input',
    act: async (p, lang) => {
      // A label name that also matches recipe titles: results plus label suggestions ("as filter").
      await p.locator('.search input').fill(labelName('soup', lang));
      await p.locator('.label-hits').waitFor();
    },
  },
  {
    name: 'home-filter-sheet',
    role: 'admin',
    path: () => '/',
    ready: '.filter-open',
    act: async (p) => {
      await p.locator('.filter-open').click();
      await p.locator('dialog[open]').waitFor();
    },
  },

  { name: 'import-link', role: 'admin', path: () => '/import', ready: '.choice-grid' },
  { name: 'import-photos', role: 'admin', path: () => '/import', ready: '.choice-grid', act: clickTab(1) },
  {
    name: 'import-photos-filled',
    role: 'member',
    path: () => '/import',
    ready: '.choice-grid',
    act: async (p) => {
      await clickTab(1)(p);
      await p.locator('.pdf-picker input[type=file]').setInputFiles({
        name: 'Omas-Lieblingskuchen-Weihnachten-2026.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\n%sample\n'),
      });
      await p.locator('.pdf-item').waitFor();
      const fields = p.locator('form.panel input[dir=auto]');
      await fields.nth(0).fill('Omas Pizzateig mit Sauerteig und Rosmarin');
      await fields.nth(1).fill('nur das Rezept auf der linken Seite');
      await p.locator('.toggle-row input').check();
    },
  },
  {
    name: 'import-voice',
    role: 'member',
    path: () => '/import',
    ready: '.choice-grid',
    act: async (p) => {
      await clickTab(2)(p);
      await p.locator('.voice-panel').waitFor();
    },
  },
  {
    name: 'import-voice-recording',
    role: 'member',
    path: () => '/import?tab=voice',
    ready: '.voice-panel',
    act: async (p) => {
      // Stub MediaRecorder in-page to verify Start → Done (saved clip) + active Pause/Done controls on 360px ar/de/en.
      await p.evaluate(() => {
        const fakeStream = { getTracks: () => [{ stop: () => undefined }] };
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: { getUserMedia: async () => fakeStream },
        });
        class FakeRec {
          state: 'inactive' | 'recording' | 'paused' = 'inactive';
          mimeType = 'audio/webm';
          ondataavailable: ((e: { data: Blob }) => void) | null = null;
          onstop: (() => void) | null = null;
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
        (window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRec;
      });
      await p.locator('.voice-main-btn').click();
      await p.locator('.voice-controls button').nth(1).click(); // Done → saves Part 1
      await p.locator('.voice-clips .voice-clip').waitFor();
      await p.locator('.voice-main-btn').click(); // Record Part 2
      await p.locator('.voice-controls button').nth(0).click(); // Pause → shows Continue + Done + Part 1 clip together
      await p.locator('.voice-live.is-paused').waitFor();
    },
  },
  { name: 'import-manual', role: 'admin', path: () => '/import', ready: '.choice-grid', act: clickTab(3) },
  { name: 'new-recipe', role: 'member', path: () => '/new', ready: '.ing-unit' },

  { name: 'drafts', role: 'admin', path: () => '/drafts', ready: 'main li' },
  { name: 'draft-edit', role: 'admin', path: (uid) => `/drafts/ready-${uid}`, ready: '.ing-unit' },
  {
    name: 'draft-voice-source',
    role: 'member',
    path: (uid) => `/drafts/voice-${uid}`,
    ready: '.source-toggle',
    act: async (p) => {
      await p.locator('.source-toggle').click();
      await p.locator('.source-text p').waitFor();
    },
  },
  { name: 'draft-processing', role: 'member', path: (uid) => `/drafts/processing-${uid}`, ready: 'main .page, main .state' },
  // Two recipes on one photo: the picker list, then the editor of the second one.
  { name: 'draft-multi', role: 'member', path: (uid) => `/drafts/multi-${uid}`, ready: '.multi-list .multi-item' },
  {
    name: 'draft-multi-edit',
    role: 'admin',
    path: (uid) => `/drafts/multi-${uid}`,
    ready: '.multi-list .multi-item',
    act: async (p) => {
      await p.locator('.multi-item .btn-primary').nth(1).click();
      await p.locator('.ing-unit').first().waitFor();
    },
  },

  { name: 'recipe', role: 'admin', path: () => '/r/topfenpalatschinken', ready: '.step-list' },
  {
    name: 'recipe-large-text',
    role: 'member',
    path: () => '/r/warak-enab',
    ready: '.step-list',
    act: async (p) => {
      await p.evaluate(() => {
        localStorage.setItem('fkb.textSize', 'large');
        document.documentElement.dataset.textSize = 'large';
      });
    },
  },
  { name: 'recipe-member', role: 'member', path: () => '/r/warak-enab', ready: '.step-list' },
  { name: 'recipe-edit', role: 'admin', path: () => '/r/topfenpalatschinken/edit', ready: '.ing-unit' },
  { name: 'recipe-suggest', role: 'member', path: () => '/r/kipferl/edit', ready: '.ing-unit' },
  // Private recipe: lock banner + share button, fraction/range amounts, count units.
  { name: 'recipe-private', role: 'member', path: (uid) => `/r/private-${uid}`, ready: '.callout-private .btn-primary' },
  {
    name: 'recipe-nutrition',
    role: 'admin',
    path: (uid) => `/r/private-${uid}`,
    ready: '.nutrition-view summary',
    act: async (p) => {
      await p.locator('.nutrition-view summary').click();
      await p.locator('.stepper button').nth(1).click(); // 3 servings → totals column changes
      await p.locator('.nutrition-table').waitFor();
    },
  },
  {
    name: 'recipe-share-dialog',
    role: 'member',
    path: (uid) => `/r/private-${uid}`,
    ready: '.callout-private .btn-primary',
    act: async (p) => {
      await p.locator('.callout-private .btn-primary').click();
      await p.locator('dialog[open]').waitFor();
    },
  },
  // Editor of the private recipe: fractions/ranges in the amount field, nutrition section (open: has values), visibility choice.
  { name: 'recipe-edit-private', role: 'member', path: (uid) => `/r/private-${uid}/edit`, ready: '.nutrition-edit[open] .nutrient-grid' },
  {
    name: 'recipe-edit-amount-error',
    role: 'admin',
    path: (uid) => `/r/private-${uid}/edit`,
    ready: '.ing-amount',
    act: async (p) => {
      const amount = p.locator('.ing-amount').nth(3);
      await amount.fill('ein bisschen');
      await amount.blur();
      await p.locator('.ing-error').waitFor();
    },
  },

  { name: 'collections', role: 'admin', path: () => '/c', ready: 'main a[href^="/c/"]' },
  { name: 'collection-view', role: 'admin', path: (uid) => `/c/xmas-${uid}`, ready: 'main a[href^="/r/"]' },
  { name: 'collection-print', role: 'admin', path: (uid) => `/c/xmas-${uid}/print`, ready: '.print-recipe .step-list', noShell: true },
  { name: 'collection-private', role: 'member', path: () => '/c/private', ready: 'main a[href^="/r/"]' },
  { name: 'settings', role: 'member', path: () => '/settings', ready: 'main .page' },
  {
    name: 'settings-large-text',
    role: 'member',
    path: () => '/settings',
    ready: '.text-size-switch',
    act: async (p) => {
      await p.locator('.text-size-switch button').nth(1).click();
    },
  },

  // The overview must show the open counts (seeded requests, suggestions, proposed labels).
  { name: 'admin', role: 'admin', path: () => '/admin', ready: '.section-card.has-todo .pill' },
  { name: 'admin-requests', role: 'admin', path: () => '/admin?s=requests', ready: '.admin-list li' },
  { name: 'admin-suggestions', role: 'admin', path: () => '/admin?s=suggestions', ready: '.admin-list li' },
  { name: 'admin-labels', role: 'admin', path: () => '/admin?s=labels', ready: '.admin-list li' },
  { name: 'admin-members', role: 'admin', path: () => '/admin?s=members', ready: '.admin-list li' },
  { name: 'admin-trash', role: 'admin', path: () => '/admin?s=trash', ready: '.admin-list li' },
];
