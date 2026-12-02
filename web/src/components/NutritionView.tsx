// Read-only nutrition summary & table for the recipe page (kept separate from NutritionEditor to keep recipe JS lean).
import { useTranslation } from 'react-i18next';
import { NUTRIENT_KEYS, type Lang, type Nutrition } from '@shared/types';
import { unitName } from '@shared/units';
import { intlLocale } from '../i18n';
import { nutritionTotals } from '../lib/scale';
import { Icon } from './Icon';

export type NutrientKey = (typeof NUTRIENT_KEYS)[number];
/** "of which" rows are indented under their parent. */
export const SUB_NUTRIENTS: Partial<Record<NutrientKey, true>> = { sugar: true, saturatedFat: true };

export function hasNutrition(n: Nutrition | null | undefined): n is Nutrition {
  return !!n && NUTRIENT_KEYS.some((k) => n.perServing?.[k] != null);
}

export const fmtNutrientNum = (k: NutrientKey, v: number, locale: string) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: k === 'kcal' ? 0 : k === 'salt' ? 2 : 1 }).format(v);

export function formatNutrient(k: NutrientKey, v: number | null, locale: string, lang: Lang = 'de'): string {
  if (v == null) return '–';
  const num = fmtNutrientNum(k, v, locale);
  return k === 'kcal' ? `${num} kcal` : `${num} ${unitName('g', lang)}`;
}

/** Renders a formatted nutrient value with LTR isolation for numbers/Latin units so RTL doesn't flip "1.024 kcal" → "kcal 1.024". */
export function NutrientCell({ k, v, locale, lang }: { k: NutrientKey; v: number | null; locale: string; lang: Lang }) {
  if (v == null) return <>–</>;
  const num = fmtNutrientNum(k, v, locale);
  if (k === 'kcal') return <bdi dir="ltr">{num} kcal</bdi>;
  return (
    <>
      <bdi dir="ltr">{num}</bdi> {unitName('g', lang)}
    </>
  );
}

export function NutritionView({ nutrition, servings, defaultOpen }: { nutrition: Nutrition; servings: number | null; defaultOpen?: boolean }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const locale = intlLocale(lang);
  const per = nutrition.perServing;
  const totals = servings && servings > 0 ? nutritionTotals(per, servings) : null;
  // Isolate LTR numbers/kcal with Unicode LRI..PDI inside the interpolated summary string so RTL doesn't flip them.
  const ltr = (s: string) => `\u2066${s}\u2069`;
  const short = [
    per.kcal != null && ltr(formatNutrient('kcal', per.kcal, locale, lang)),
    per.protein != null && `${t('nutrition.proteinShort')} ${ltr(fmtNutrientNum('protein', per.protein, locale))} ${unitName('g', lang)}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <details className="nutrition-view" open={defaultOpen || undefined}>
      <summary>
        <span className="summary-text">
          <strong>{t('nutrition.title')}</strong>
          {short && <small>{t('nutrition.summary', { values: short })}</small>}
        </span>
        <Icon name="down" size={18} className="summary-chevron" />
      </summary>
      <table className="nutrition-table">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">{t('nutrition.title')}</span>
            </th>
            <th scope="col">{t('nutrition.perServing')}</th>
            {totals && <th scope="col">{t('nutrition.forServings', { count: servings! })}</th>}
          </tr>
        </thead>
        <tbody>
          {NUTRIENT_KEYS.map((k) => (
            <tr key={k} className={SUB_NUTRIENTS[k] ? 'is-sub' : undefined}>
              <th scope="row">{t(`nutrition.${k}`)}</th>
              <td>
                <NutrientCell k={k} v={per[k]} locale={locale} lang={lang} />
              </td>
              {totals && (
                <td>
                  <NutrientCell k={k} v={totals[k]} locale={locale} lang={lang} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">
        {nutrition.source === 'ai' ? t('nutrition.sourceAi') : t('nutrition.sourceManual')}
        {nutrition.confidence ? ` · ${t('nutrition.confidence')}: ${t(`nutrition.conf.${nutrition.confidence}`)}` : ''}
      </p>
    </details>
  );
}

export default NutritionView;
