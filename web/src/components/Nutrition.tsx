// Nutrition ("Nährwerte / Makros"): optional, collapsed by default — editor section and recipe-page summary.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NUTRIENT_KEYS, type Lang, type Nutrition, type NutritionEstimate, type NutritionValues, type RecipeText } from '@shared/types';
import { unitName } from '@shared/units';
import { AI_CALL_TIMEOUT, call } from '../firebase';
import { intlLocale } from '../i18n';
import { nutritionTotals } from '../lib/scale';
import { aiErrorMessage } from '../lib/aiErrors';
import { Icon } from './Icon';

type Key = (typeof NUTRIENT_KEYS)[number];
/** "of which" rows are indented under their parent. */
const SUB: Partial<Record<Key, true>> = { sugar: true, saturatedFat: true };

export function emptyNutrition(): NutritionValues {
  return { kcal: null, protein: null, carbs: null, sugar: null, fat: null, saturatedFat: null, fiber: null, salt: null };
}

export function hasNutrition(n: Nutrition | null | undefined): n is Nutrition {
  return !!n && NUTRIENT_KEYS.some((k) => n.perServing?.[k] != null);
}

const fmtNum = (k: Key, v: number, locale: string) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: k === 'kcal' ? 0 : k === 'salt' ? 2 : 1 }).format(v);

export function formatNutrient(k: Key, v: number | null, locale: string, lang: Lang = 'de'): string {
  if (v == null) return '–';
  const num = fmtNum(k, v, locale);
  return k === 'kcal' ? `${num} kcal` : `${num} ${unitName('g', lang)}`;
}

/** Renders a formatted nutrient value with LTR isolation for numbers/Latin units so RTL doesn't flip "1.024 kcal" → "kcal 1.024". */
function NutrientCell({ k, v, locale, lang }: { k: Key; v: number | null; locale: string; lang: Lang }) {
  if (v == null) return <>–</>;
  const num = fmtNum(k, v, locale);
  if (k === 'kcal') return <bdi dir="ltr">{num} kcal</bdi>;
  return (
    <>
      <bdi dir="ltr">{num}</bdi> {unitName('g', lang)}
    </>
  );
}

/** "12,5" / "12.5" → 12.5; '' → null; anything else → undefined (invalid). */
export function parseNutrientInput(s: string): number | null | undefined {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n < 100000 ? n : undefined;
}

// ───────────── Editor ─────────────

export function NutritionEditor({
  value,
  onChange,
  text,
  servings,
}: {
  value: Nutrition | null | undefined;
  onChange: (n: Nutrition | null) => void;
  /** Text to estimate from (prefer de/en: metric amounts). */
  text: () => RecipeText;
  servings: number | null | undefined;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const locale = intlLocale(lang);
  const gramUnit = unitName('g', lang);
  const per = value?.perServing ?? emptyNutrition();
  const [drafts, setDrafts] = useState<Partial<Record<Key, string>>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<NutritionEstimate | null>(null);
  const has = hasNutrition(value);

  const setValue = (k: Key, raw: string) => {
    setDrafts((d) => ({ ...d, [k]: raw }));
    const v = parseNutrientInput(raw);
    if (v === undefined) return;
    onChange({ perServing: { ...per, [k]: v }, source: 'manual', servings: servings ?? null, confidence: value?.confidence ?? null, updatedAt: value?.updatedAt ?? new Date() });
  };

  async function calculate() {
    const src = text();
    if (!src.ingredients.some((i) => i.name.trim())) {
      setErr(t('nutrition.needIngredients'));
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await call('estimateNutrition', { text: src, servings: servings ?? null, lang }, { timeout: AI_CALL_TIMEOUT });
      setEstimate(res);
      setDrafts({});
      onChange({ perServing: res.perServing, source: 'ai', servings: res.servings, confidence: res.confidence, updatedAt: new Date() });
    } catch (e) {
      setErr(aiErrorMessage(e, t));
    } finally {
      setBusy(false);
    }
  }

  const unquantified = estimate?.items.filter((i) => i.unquantified) ?? [];

  return (
    <details className="group nutrition-edit" open={has || undefined}>
      <summary>
        <span className="summary-text">
          {t('nutrition.title')} <small>({t('common.optional')})</small>
        </span>
        <Icon name="down" size={18} className="summary-chevron" />
      </summary>
      <p className="hint small">{servings ? t('nutrition.perServingHint', { count: servings }) : t('nutrition.noServingsHint')}</p>
      <div className="btn-row">
        <button type="button" className="btn btn-soft" onClick={calculate} disabled={busy}>
          <Icon name="refresh" /> {busy ? t('nutrition.calculating') : t('nutrition.calculate')}
        </button>
        {has && (
          <button type="button" className="btn btn-link" onClick={() => (onChange(null), setDrafts({}), setEstimate(null))}>
            {t('nutrition.clear')}
          </button>
        )}
      </div>
      {err && <p className="form-error">{err}</p>}
      <div className="nutrient-grid">
        {NUTRIENT_KEYS.map((k) => (
          <label key={k} className={`field${SUB[k] ? ' is-sub' : ''}`}>
            <span>
              {t(`nutrition.${k}`)} <small>({k === 'kcal' ? 'kcal' : gramUnit})</small>
            </span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={drafts[k] ?? (per[k] == null ? '' : String(per[k]).replace('.', locale.startsWith('de') ? ',' : '.'))}
              aria-invalid={drafts[k] != null && parseNutrientInput(drafts[k]!) === undefined ? true : undefined}
              onChange={(e) => setValue(k, e.target.value)}
            />
          </label>
        ))}
      </div>
      {value && has && (
        <p className="small muted">
          {value.source === 'ai' ? t('nutrition.sourceAi') : t('nutrition.sourceManual')}
          {value.confidence ? ` · ${t('nutrition.confidence')}: ${t(`nutrition.conf.${value.confidence}`)}` : ''}
        </p>
      )}
      {estimate && (
        <div className="nutrition-breakdown">
          {unquantified.length > 0 && (
            <div className="callout callout-warn" role="note">
              <Icon name="alert" />
              <div>
                <strong>{t('nutrition.unquantified')}</strong>
                <ul>
                  {unquantified.map((i) => (
                    <li key={i.index} dir="auto">
                      {i.name}
                      {i.note ? ` – ${i.note}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {estimate.warnings.length > 0 && (
            <ul className="small muted">
              {estimate.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          <details className="nutrition-items">
            <summary>
              <span className="summary-text">{t('nutrition.breakdown')}</span>
              <Icon name="down" size={18} className="summary-chevron" />
            </summary>
            <ul className="nutrition-item-list">
              {estimate.items.map((i) => (
                <li key={i.index} className={i.unquantified ? 'is-unsure' : undefined}>
                  <span dir="auto">{i.name}</span>
                  <span className="num">
                    {i.grams != null && (
                      <>
                        <bdi dir="ltr">{new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(i.grams)}</bdi> {gramUnit} ·{' '}
                      </>
                    )}
                    <NutrientCell k="kcal" v={i.kcal} locale={locale} lang={lang} />
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </details>
  );
}

// ───────────── Recipe page ─────────────

export function NutritionView({ nutrition, servings }: { nutrition: Nutrition; servings: number | null }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const locale = intlLocale(lang);
  const per = nutrition.perServing;
  const totals = servings && servings > 0 ? nutritionTotals(per, servings) : null;
  // Isolate LTR numbers/kcal with Unicode LRI..PDI inside the interpolated summary string so RTL doesn't flip them.
  const ltr = (s: string) => `\u2066${s}\u2069`;
  const short = [
    per.kcal != null && ltr(formatNutrient('kcal', per.kcal, locale, lang)),
    per.protein != null && `${t('nutrition.proteinShort')} ${ltr(fmtNum('protein', per.protein, locale))} ${unitName('g', lang)}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <details className="nutrition-view">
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
            <tr key={k} className={SUB[k] ? 'is-sub' : undefined}>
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
