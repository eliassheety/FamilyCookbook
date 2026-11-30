import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Lang } from '@shared/types';

export const LANGS: Lang[] = ['de', 'en', 'ar'];
export const LANG_NAMES: Record<Lang, string> = { de: 'Deutsch', en: 'English', ar: 'العربية' };
const STORAGE_KEY = 'fkb.lang';

export function detectLanguage(): Lang {
  const stored = localStorage.getItem(STORAGE_KEY) as Lang | null;
  if (stored && LANGS.includes(stored)) return stored;
  for (const l of navigator.languages ?? [navigator.language]) {
    const base = l.slice(0, 2).toLowerCase();
    if (LANGS.includes(base as Lang)) return base as Lang;
  }
  return 'de';
}

/** Locale for Intl formatting; Arabic keeps Western digits, which is what the family uses in Lebanon and Austria. */
export function intlLocale(lang: Lang): string {
  return lang === 'ar' ? 'ar-LB-u-nu-latn' : lang === 'de' ? 'de-AT' : 'en-GB';
}

function applyDocumentLang(lang: Lang) {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

// Only the language in use is downloaded (each locale is its own small chunk, loaded in parallel
// with the Firebase config at startup) – keeps the first screen's JavaScript small on phones.
const LOADERS: Record<Lang, () => Promise<{ default: Record<string, unknown> }>> = {
  de: () => import('./de'),
  en: () => import('./en'),
  ar: () => import('./ar'),
};

async function loadLanguage(lang: Lang) {
  if (i18n.hasResourceBundle(lang, 'translation')) return;
  const { default: messages } = await LOADERS[lang]();
  i18n.addResourceBundle(lang, 'translation', messages, true, true);
}

export async function setLanguage(lang: Lang) {
  await loadLanguage(lang);
  localStorage.setItem(STORAGE_KEY, lang);
  applyDocumentLang(lang);
  await i18n.changeLanguage(lang);
}

const initial = detectLanguage();
applyDocumentLang(initial);

/** Resolves once the UI language is loaded – render after this. */
export const i18nReady: Promise<void> = i18n
  .use(initReactI18next)
  .init({
    resources: {},
    lng: initial,
    // Every locale has every key (enforced by defineLocale), so no fallback bundle is needed.
    fallbackLng: false,
    interpolation: { escapeValue: false },
  })
  .then(() => loadLanguage(initial))
  .then(() => i18n.changeLanguage(initial))
  .then(() => undefined);

export default i18n;
