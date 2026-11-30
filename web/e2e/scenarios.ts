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
  { name: 'import-manual', role: 'admin', path: () => '/import', ready: '.choice-grid', act: clickTab(2) },
  { name: 'new-recipe', role: 'member', path: () => '/new', ready: '.ing-unit' },

  { name: 'drafts', role: 'admin', path: () => '/drafts', ready: 'main li' },
  { name: 'draft-edit', role: 'admin', path: (uid) => `/drafts/ready-${uid}`, ready: '.ing-unit' },
  { name: 'draft-processing', role: 'member', path: (uid) => `/drafts/processing-${uid}`, ready: 'main .page, main .state' },

  { name: 'recipe', role: 'admin', path: () => '/r/topfenpalatschinken', ready: '.step-list' },
  { name: 'recipe-member', role: 'member', path: () => '/r/warak-enab', ready: '.step-list' },
  { name: 'recipe-edit', role: 'admin', path: () => '/r/topfenpalatschinken/edit', ready: '.ing-unit' },
  { name: 'recipe-suggest', role: 'member', path: () => '/r/kipferl/edit', ready: '.ing-unit' },

  { name: 'collections', role: 'admin', path: () => '/c', ready: 'main a[href^="/c/"]' },
  { name: 'collection-view', role: 'admin', path: (uid) => `/c/xmas-${uid}`, ready: 'main a[href^="/r/"]' },
  { name: 'settings', role: 'member', path: () => '/settings', ready: 'main .page' },

  // The overview must show the open counts (seeded requests, suggestions, proposed labels).
  { name: 'admin', role: 'admin', path: () => '/admin', ready: '.section-card.has-todo .pill' },
  { name: 'admin-requests', role: 'admin', path: () => '/admin?s=requests', ready: '.admin-list li' },
  { name: 'admin-suggestions', role: 'admin', path: () => '/admin?s=suggestions', ready: '.admin-list li' },
  { name: 'admin-labels', role: 'admin', path: () => '/admin?s=labels', ready: '.admin-list li' },
  { name: 'admin-members', role: 'admin', path: () => '/admin?s=members', ready: '.admin-list li' },
  { name: 'admin-trash', role: 'admin', path: () => '/admin?s=trash', ready: '.admin-list li' },
];
