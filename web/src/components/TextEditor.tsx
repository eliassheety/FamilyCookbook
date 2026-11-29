import { useTranslation } from 'react-i18next';
import type { Ingredient, RecipeText, UncertainFlag } from '@shared/types';
import { Icon } from './Icon';
import { iso } from '../lib/recipeText';

const UNITS = ['g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'pc', 'pinch', 'cup'];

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
}: {
  value: RecipeText;
  onChange: (t: RecipeText) => void;
  dir: 'ltr' | 'rtl';
  lang: string;
  flags?: UncertainFlag[];
  onResolveFlag?: (flag: UncertainFlag, replacement: string | null) => void;
}) {
  const { t } = useTranslation();
  const flagsFor = (path: string) => flags.filter((f) => f.field === path);
  const notes = (path: string) =>
    onResolveFlag &&
    flagsFor(path).map((f, k) => <FlagNote key={k} flag={f} onPick={(alt) => onResolveFlag(f, alt)} onKeep={() => onResolveFlag(f, null)} />);
  const hasFlag = (path: string) => (flagsFor(path).length ? ' has-flag' : '');
  const setIng = (i: number, patch: Partial<Ingredient>) => onChange({ ...value, ingredients: value.ingredients.map((x, k) => (k === i ? { ...x, ...patch } : x)) });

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
            const rowFlag = flags.some((f) => f.field.startsWith(p));
            return (
              <li key={i} className={`ing-row${rowFlag ? ' has-flag' : ''}`}>
                <div className="ing-grid">
                  <input
                    className="ing-amount"
                    inputMode="decimal"
                    aria-label={t('edit.amount')}
                    placeholder={t('edit.amount')}
                    value={ing.amount ?? ''}
                    onChange={(e) => {
                      const v = e.target.value.replace(',', '.');
                      setIng(i, { amount: v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : ing.amount });
                    }}
                  />
                  <input className="ing-unit" list="unit-list" aria-label={t('edit.unit')} placeholder={t('edit.unit')} value={ing.unit ?? ''} onChange={(e) => setIng(i, { unit: e.target.value || null })} />
                  <input className="ing-name" aria-label={t('edit.name')} placeholder={t('edit.name')} value={ing.name} onChange={(e) => setIng(i, { name: e.target.value })} />
                  <input className="ing-note" aria-label={t('edit.note')} placeholder={t('edit.note')} value={ing.note ?? ''} onChange={(e) => setIng(i, { note: e.target.value || undefined })} />
                  <div className="row-actions">
                    <button type="button" className="icon-btn sm" onClick={() => onChange({ ...value, ingredients: move(value.ingredients, i, -1) })} disabled={i === 0} aria-label={t('common.moveUp')}>
                      <Icon name="up" size={18} />
                    </button>
                    <button type="button" className="icon-btn sm" onClick={() => onChange({ ...value, ingredients: move(value.ingredients, i, 1) })} disabled={i === value.ingredients.length - 1} aria-label={t('common.moveDown')}>
                      <Icon name="down" size={18} />
                    </button>
                    <button type="button" className="icon-btn sm danger" onClick={() => onChange({ ...value, ingredients: value.ingredients.filter((_, k) => k !== i) })} aria-label={t('edit.removeRow')}>
                      <Icon name="trash" size={18} />
                    </button>
                  </div>
                </div>
                {ing.originalText && <small className="as-written">{t('edit.asWritten', { text: iso(ing.originalText) })}</small>}
                {notes(`${p}.name`)}
                {notes(`${p}.note`)}
                {notes(`${p}.unit`)}
                {notes(`${p}.originalText`)}
              </li>
            );
          })}
        </ol>
        <button type="button" className="btn btn-soft" onClick={() => onChange({ ...value, ingredients: [...value.ingredients, { amount: null, unit: null, name: '' }] })}>
          <Icon name="plus" /> {t('edit.addIngredient')}
        </button>
        <datalist id="unit-list">
          {UNITS.map((u) => (
            <option key={u} value={u}>
              {t(`units.${u}`)}
            </option>
          ))}
        </datalist>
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
                <button type="button" className="icon-btn sm" onClick={() => onChange({ ...value, steps: move(value.steps, i, -1) })} disabled={i === 0} aria-label={t('common.moveUp')}>
                  <Icon name="up" size={18} />
                </button>
                <button type="button" className="icon-btn sm" onClick={() => onChange({ ...value, steps: move(value.steps, i, 1) })} disabled={i === value.steps.length - 1} aria-label={t('common.moveDown')}>
                  <Icon name="down" size={18} />
                </button>
                <button type="button" className="icon-btn sm danger" onClick={() => onChange({ ...value, steps: value.steps.filter((_, k) => k !== i) })} aria-label={t('edit.removeRow')}>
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
