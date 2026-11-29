import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Lang } from '@shared/types';
import en from './en';
import de from './de';
import ar from './ar';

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

export async function setLanguage(lang: Lang) {
  localStorage.setItem(STORAGE_KEY, lang);
  applyDocumentLang(lang);
  await i18n.changeLanguage(lang);
}

const initial = detectLanguage();
applyDocumentLang(initial);

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, de: { translation: de }, ar: { translation: ar } },
  lng: initial,
  fallbackLng: 'de',
  interpolation: { escapeValue: false },
});

export default i18n;
