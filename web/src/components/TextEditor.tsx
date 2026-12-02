import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Ingredient, Lang, RecipeText, UncertainFlag } from '@shared/types';
import { UNITS, normalizeUnit, unitDef } from '@shared/units';
import { Icon } from './Icon';
import { iso } from '../lib/recipeText';
import { formatIngredientAmount, parseAmountInput } from '../lib/scale';
import { intlLocale } from '../i18n';

const CUSTOM_UNIT = '__custom__';

/**
 * Amount field: free text ("1,5", "1 1/2", "½", "2-3"), parsed when leaving the field and then shown
 * the way the recipe page shows it ("1 ½", "2–3"). Unreadable input stays visible and is marked.
 */
function AmountInput({ ing, lang, onCommit }: { ing: Ingredient; lang: Lang; onCommit: (p: { amount: number | null; amountMax: number | null }) => void }) {
  const { t } = useTranslation();
  const errId = useId();
  const shown = formatIngredientAmount(ing, 1, intlLocale(lang));
  const [text, setText] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const commit = () => {
    if (text == null) return;
    const r = parseAmountInput(text);
    if (r === 'invalid') {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setText(null);
    if (r.amount !== ing.amount || (r.amountMax ?? null) !== (ing.amountMax ?? null)) onCommit(r);
  };
  return (
    <>
      <input
        className="ing-amount"
        dir="ltr"
        type="text"
        inputMode="text"
        autoComplete="off"
        data-fit
        aria-label={t('edit.amount')}
        placeholder={t('edit.amount')}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errId : undefined}
        value={text ?? shown}
        onFocus={() => text == null && setText(shown)}
        onChange={(e) => {
          setText(e.target.value);
          setInvalid(false);
        }}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), commit())}
      />
      {invalid && (
        <small id={errId} className="field-error ing-error" role="alert" dir="auto">
          {t('edit.amountInvalid')}
        </small>
      )}
    </>
  );
}

/** Unit field: native dropdown of the standard units (in the tab's language) with an "Other…" free-text escape hatch. */
function UnitInput({ ing, lang, onCommit }: { ing: Ingredient; lang: Lang; onCommit: (unit: string | null) => void }) {
  const { t } = useTranslation();
  const normalized = normalizeUnit(ing.unit);
  const isKnown = !!unitDef(normalized);
  const customStored = normalized && !isKnown ? normalized : null;
  const selectValue = normalized ?? '';
  const [customText, setCustomText] = useState<string | null>(null);

  const commitCustom = () => {
    if (customText == null) return;
    const unit = normalizeUnit(customText);
    setCustomText(null);
    if (unit !== ing.unit) onCommit(unit);
  };

  if (customText !== null) {
    return (
      <input
        className="ing-unit"
        autoFocus
        autoComplete="off"
        aria-label={t('edit.unit')}
        placeholder={t('edit.unit')}
        value={customText}
        onChange={(e) => setCustomText(e.target.value)}
        onBlur={commitCustom}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitCustom();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setCustomText(null);
          }
        }}
      />
    );
  }

  return (
    <select
      className={`ing-unit${selectValue ? '' : ' is-empty'}`}
      aria-label={t('edit.unit')}
      value={selectValue}
      onChange={(e) => {
        const v = e.target.value;
        if (v === CUSTOM_UNIT) {
          setCustomText(customStored ?? '');
          return;
        }
        const next = v || null;
        if (next !== ing.unit) onCommit(next);
      }}
    >
      <option value="">{selectValue ? t('edit.unitNone') : t('edit.unit')}</option>
      {UNITS.map((u) => (
        <option key={u.code} value={u.code}>
          {u.names[lang]}
        </option>
      ))}
      {customStored && <option value={customStored}>{customStored}</option>}
      <option value={CUSTOM_UNIT}>{t('edit.unitCustom')}</option>
    </select>
  );
}

function move<T>(arr: T[], i: number, d: number): T[] {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const next = arr.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export function FlagNote({ flag, onPick, onKeep }: { flag: UncertainFlag; onPick: (alt: string) => void; onKeep: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flag-note" role="note">
      <Icon name="alert" size={18} />
      <div>
        <p>
          <mark dir="auto">{t('edit.uncertain', { text: iso(flag.text) })}</mark> <span className="flag-reason">{flag.reason}</span>
        </p>
        <div className="flag-alts">
          {(flag.alternatives ?? []).map((a) => (
            <button type="button" key={a} className="chip chip-alt" onClick={() => onPick(a)} dir="auto">
              {a}
            </button>
          ))}
          <button type="button" className="chip chip-keep" onClick={onKeep}>
            {t('edit.keep')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Editor for one language version of the recipe text. Flags are only passed for the original. */
export function TextEditor({
  value,
  onChange,
  dir,
  lang,
  flags = [],
  onResolveFlag,
  onRowMove,
  onRowRemove,
  unitLang,
}: {
  value: RecipeText;
  onChange: (t: RecipeText) => void;
  dir: 'ltr' | 'rtl';
  lang: string;
  /** Language unit names and number formats are shown in (the tab's language). */
  unitLang: Lang;
  flags?: UncertainFlag[];
  onResolveFlag?: (flag: UncertainFlag, replacement: string | null) => void;
  onRowMove?: (list: 'ingredients' | 'steps', from: number, to: number) => void;
  onRowRemove?: (list: 'ingredients' | 'steps', index: number) => void;
}) {
  const { t } = useTranslation();
  const flagsFor = (path: string) => flags.filter((f) => f.field === path);
  const renderFlags = (list: UncertainFlag[]) =>
    onResolveFlag &&
    list.map((f, k) => <FlagNote key={`${f.field}:${f.text}:${k}`} flag={f} onPick={(alt) => onResolveFlag(f, alt)} onKeep={() => onResolveFlag(f, null)} />);
  const notes = (path: string) => renderFlags(flagsFor(path));
  const hasFlag = (path: string) => (flagsFor(path).length ? ' has-flag' : '');
  const setIng = (i: number, patch: Partial<Ingredient>) => onChange({ ...value, ingredients: value.ingredients.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  const moveIng = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= value.ingredients.length) return;
    onChange({ ...value, ingredients: move(value.ingredients, i, d) });
    onRowMove?.('ingredients', i, j);
  };
  const removeIng = (i: number) => {
    onChange({ ...value, ingredients: value.ingredients.filter((_, k) => k !== i) });
    onRowRemove?.('ingredients', i);
  };
  const moveStep = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= value.steps.length) return;
    onChange({ ...value, steps: move(value.steps, i, d) });
    onRowMove?.('steps', i, j);
  };
  const removeStep = (i: number) => {
    onChange({ ...value, steps: value.steps.filter((_, k) => k !== i) });
    onRowRemove?.('steps', i);
  };

  return (
    <div className="text-editor stack" dir={dir} lang={lang}>
      <label className={`field${hasFlag('title')}`}>
        <span>{t('edit.title')}</span>
        <input className="input-title" value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })} required />
        {notes('title')}
      </label>
      <label className={`field${hasFlag('description')}`}>
        <span>{t('edit.description')}</span>
        <textarea rows={2} value={value.description ?? ''} onChange={(e) => onChange({ ...value, description: e.target.value })} />
        {notes('description')}
      </label>

      <fieldset className="group">
        <legend>{t('edit.ingredients')}</legend>
        <ol className="ing-rows">
          {value.ingredients.map((ing, i) => {
            const p = `ingredients[${i}]`;
            const rowFlags = flags.filter((f) => f.field === p || f.field.startsWith(`${p}.`));
            return (
              <li key={i} className={`ing-row${rowFlags.length ? ' has-flag' : ''}`}>
                <div className="ing-grid">
                  <AmountInput ing={ing} lang={unitLang} onCommit={(p) => setIng(i, p)} />
                  <UnitInput ing={ing} lang={unitLang} onCommit={(unit) => setIng(i, { unit })} />
                  <input className="ing-name" aria-label={t('edit.name')} placeholder={t('edit.name')} value={ing.name} onChange={(e) => setIng(i, { name: e.target.value })} />
                  <input className="ing-note" aria-label={t('edit.note')} placeholder={t('edit.note')} value={ing.note ?? ''} onChange={(e) => setIng(i, { note: e.target.value || undefined })} />
                  <div className="row-actions">
                    <button type="button" className="icon-btn sm" onClick={() => moveIng(i, -1)} disabled={i === 0} aria-label={t('common.moveUp')}>
                      <Icon name="up" size={18} />
                    </button>
                    <button type="button" className="icon-btn sm" onClick={() => moveIng(i, 1)} disabled={i === value.ingredients.length - 1} aria-label={t('common.moveDown')}>
                      <Icon name="down" size={18} />
                    </button>
                    <button type="button" className="icon-btn sm danger" onClick={() => removeIng(i)} aria-label={t('edit.removeRow')}>
                      <Icon name="trash" size={18} />
                    </button>
                  </div>
                </div>
                {ing.originalText && <small className="as-written">{t('edit.asWritten', { text: iso(ing.originalText) })}</small>}
                {renderFlags(rowFlags)}
              </li>
            );
          })}
        </ol>
        <button type="button" className="btn btn-soft" onClick={() => onChange({ ...value, ingredients: [...value.ingredients, { amount: null, unit: null, name: '' }] })}>
          <Icon name="plus" /> {t('edit.addIngredient')}
        </button>
      </fieldset>

      <fieldset className="group">
        <legend>{t('edit.steps')}</legend>
        <ol className="step-rows">
          {value.steps.map((s, i) => (
            <li key={i} className={`step-row${hasFlag(`steps[${i}]`)}`}>
              <span className="step-num" aria-hidden="true">
                {i + 1}
              </span>
              <div className="step-body">
                <textarea rows={3} aria-label={t('edit.step', { n: i + 1 })} value={s} onChange={(e) => onChange({ ...value, steps: value.steps.map((x, k) => (k === i ? e.target.value : x)) })} />
                {notes(`steps[${i}]`)}
              </div>
              <div className="row-actions vertical">
                <button type="button" className="icon-btn sm" onClick={() => moveStep(i, -1)} disabled={i === 0} aria-label={t('common.moveUp')}>
                  <Icon name="up" size={18} />
                </button>
                <button type="button" className="icon-btn sm" onClick={() => moveStep(i, 1)} disabled={i === value.steps.length - 1} aria-label={t('common.moveDown')}>
                  <Icon name="down" size={18} />
                </button>
                <button type="button" className="icon-btn sm danger" onClick={() => removeStep(i)} aria-label={t('edit.removeRow')}>
                  <Icon name="trash" size={18} />
                </button>
              </div>
            </li>
          ))}
        </ol>
        <button type="button" className="btn btn-soft" onClick={() => onChange({ ...value, steps: [...value.steps, ''] })}>
          <Icon name="plus" /> {t('edit.addStep')}
        </button>
      </fieldset>

      <label className={`field${hasFlag('notes')}`}>
        <span>{t('edit.notes')}</span>
        <textarea rows={3} value={value.notes ?? ''} onChange={(e) => onChange({ ...value, notes: e.target.value })} />
        {notes('notes')}
      </label>
    </div>
  );
}
