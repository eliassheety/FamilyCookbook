import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Draft, Lang, Nutrition, RecipeText, SourceLang, SourceType, UncertainFlag, Visibility } from '@shared/types';
import { remapFlagsOnMove, remapFlagsOnRemove, repairFlags } from '@shared/flags';
import type { EditableRecipe } from '../data/api';
import { AI_CALL_TIMEOUT, call } from '../firebase';
import { replaceInField } from '../lib/fieldPath';
import { dirFor, emptyText } from '../lib/recipeText';
import { TextEditor } from './TextEditor';
import { LabelEditor } from './LabelEditor';
import { StorageImage } from './StorageImage';
import { Lightbox } from './Lightbox';
import { Icon } from './Icon';
import { errorMessage } from './States';
import { NutritionEditor } from './Nutrition';
import { aiErrorMessage } from '../lib/aiErrors';

type Tab = 'original' | Lang;
const SOURCE_LANGS: SourceLang[] = ['de', 'en', 'ar', 'ar-Latn', 'other'];
const SOURCE_TYPES: SourceType[] = ['url', 'photo', 'text', 'manual'];

/** Removes empty rows so we don't store blank ingredients/steps. */
function clean(t: RecipeText | undefined): RecipeText | undefined {
  if (!t) return t;
  return {
    ...t,
    title: t.title.trim(),
    ingredients: t.ingredients
      .filter((i) => i.name.trim() || i.amount != null)
      .map(({ amountMax, ...i }) => (amountMax != null && i.amount != null && amountMax > i.amount ? { ...i, amountMax } : i)),
    steps: t.steps.map((s) => s.trim()).filter(Boolean),
  };
}

export function cleanRecipe(d: EditableRecipe): EditableRecipe {
  const text = { ...d.text, original: clean(d.text.original)! };
  for (const l of ['de', 'en', 'ar'] as const) if (text[l]) text[l] = clean(text[l]);
  return { ...d, text };
}

const numOrNull = (v: string) => (v === '' ? null : Math.max(0, Math.round(Number(v))) || null);

export function RecipeEditor({
  initial,
  mode,
  authorName,
  sourcePhotos = [],
  sourceText,
  warnings = [],
  duplicates = [],
  onSave,
  footerExtra,
  extraSection,
  visibility: initialVisibility,
  header,
}: {
  initial: EditableRecipe;
  mode: 'new' | 'direct' | 'suggest';
  authorName?: string;
  sourcePhotos?: string[];
  sourceText?: string;
  warnings?: string[];
  duplicates?: NonNullable<Draft['possibleDuplicates']>;
  onSave: (data: EditableRecipe, message?: string, visibility?: Visibility) => Promise<void>;
  footerExtra?: React.ReactNode;
  /** Optional extra fieldset (e.g. voice recordings) shown below Source. */
  extraSection?: React.ReactNode;
  /** Shows the "Who can see it?" choice: for new recipes, and for the author's own private recipe (switch = share). */
  visibility?: Visibility;
  /** Extra content above the form (e.g. the multi-recipe switcher). */
  header?: React.ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<EditableRecipe>(() => ({
    ...initial,
    flags: repairFlags(initial.flags, initial.text.original),
  }));
  const [tab, setTab] = useState<Tab>('original');
  const [originalDirty, setOriginalDirty] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<Visibility | undefined>(initialVisibility);
  const uiLang = i18n.language as Lang;

  const tabs = useMemo<Tab[]>(() => ['original', ...(['de', 'en', 'ar'] as Lang[]).filter((l) => l !== data.originalLanguage)], [data.originalLanguage]);
  const hasSource = sourcePhotos.length > 0 || !!sourceText;

  const setText = (which: Tab, value: RecipeText) => {
    if (which === 'original') setOriginalDirty(true);
    setData((d) => ({ ...d, text: { ...d.text, [which]: value } }));
  };

  const resolveFlag = (flag: UncertainFlag, replacement: string | null) =>
    setData((d) => ({
      ...d,
      text: replacement != null ? { ...d.text, original: replaceInField(d.text.original, flag.field, flag.text, replacement) } : d.text,
      flags: d.flags.filter((f) => f !== flag),
    }));

  const handleRowMove = (list: 'ingredients' | 'steps', from: number, to: number) =>
    setData((d) => ({ ...d, flags: remapFlagsOnMove(d.flags, list, from, to) }));

  const handleRowRemove = (list: 'ingredients' | 'steps', index: number) =>
    setData((d) => ({ ...d, flags: remapFlagsOnRemove(d.flags, list, index) }));

  async function retranslate() {
    setTranslating(true);
    setErr(null);
    try {
      const res = await call('translateRecipe', { text: clean(data.text.original)!, from: data.originalLanguage }, { timeout: AI_CALL_TIMEOUT });
      setData((d) => ({ ...d, text: { original: d.text.original, de: res.de, en: res.en, ar: d.originalLanguage === 'ar' ? undefined : (res.ar ?? d.text.ar) } }));
      setOriginalDirty(false);
    } catch (e) {
      setErr(aiErrorMessage(e, t));
    } finally {
      setTranslating(false);
    }
  }

  async function save() {
    if (!data.text.original.title.trim()) {
      setTab('original');
      setErr(t('edit.titleRequired'));
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      await onSave(cleanRecipe(data), message.trim() || undefined, visibility);
    } catch (e) {
      setErr(errorMessage(e));
      setSaving(false);
    }
  }

  const tabLabel = (tb: Tab) => (tb === 'original' ? t('edit.original') : t(`edit.langs.${tb}`));
  const currentText: RecipeText = tab === 'original' ? data.text.original : (data.text[tab] ?? emptyText());
  const textDir = tab === 'original' ? dirFor(data.originalLanguage) : dirFor(tab);
  const unitLang: Lang = tab !== 'original' ? tab : data.originalLanguage === 'de' || data.originalLanguage === 'en' || data.originalLanguage === 'ar' ? data.originalLanguage : uiLang;
  const textLang = tab === 'original' ? (data.originalLanguage === 'ar-Latn' ? 'ar-Latn' : data.originalLanguage === 'other' ? '' : data.originalLanguage) : tab;

  const sourcePanel = hasSource && (
    <aside className={`source-panel${showSource ? ' is-open' : ''}`} aria-label={t('edit.sourcePhotos')}>
      {sourcePhotos.length > 0 && (
        <div className="source-photos" data-carousel>
          {sourcePhotos.map((p, i) => (
            <button key={p} type="button" className="source-photo" onClick={() => setLightbox(i)} aria-label={`${t('edit.sourcePhotos')} ${i + 1}`}>
              <StorageImage path={p} alt="" />
            </button>
          ))}
        </div>
      )}
      {sourceText && (
        <div className="source-text">
          <h3>{t('edit.sourceText')}</h3>
          <p dir="auto">{sourceText}</p>
        </div>
      )}
    </aside>
  );

  return (
    <div className={`editor${hasSource ? ' with-source' : ''}`}>
      {warnings.length > 0 && (
        <div className="callout callout-warn" role="note">
          <Icon name="alert" />
          <div>
            <strong>{t('edit.warnings')}</strong>
            <ul>
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {duplicates.length > 0 && (
        <div className="callout callout-info" role="note">
          <Icon name="copy" />
          <div>
            <strong>{t('draft.duplicates')}</strong>
            <ul>
              {duplicates.map((d) => (
                <li key={d.recipeId}>
                  <Link to={`/r/${d.recipeId}`} dir="auto">
                    {d.title}
                  </Link>{' '}
                  <small>({d.reason === 'same-url' ? t('draft.dupSameUrl') : t('draft.dupSimilar')})</small>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {hasSource && (
        <button type="button" className="btn btn-soft source-toggle" onClick={() => setShowSource((v) => !v)} aria-expanded={showSource}>
          <Icon name="image" /> {showSource ? t('edit.hideSource') : t('edit.showSource')}
        </button>
      )}

      {header}
      <div className="editor-columns">
        {sourcePanel}
        <form
          className="editor-form stack"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="tabs lang-tabs" role="tablist">
            {tabs.map((tb) => (
              <button key={tb} type="button" role="tab" aria-selected={tab === tb} className="tab" onClick={() => setTab(tb)}>
                <span className="tab-text">
                  {tabLabel(tb)}
                  {tb === 'original' && <small>{t(`edit.langs.${data.originalLanguage}`)}</small>}
                </span>
                {tb === 'original' && data.flags.length > 0 && <span className="pill warn">{data.flags.length}</span>}
              </button>
            ))}
          </div>

          {tab === 'original' && (
            <label className="field field-inline">
              <span>{t('edit.originalLanguage')}</span>
              <select value={data.originalLanguage} onChange={(e) => setData((d) => ({ ...d, originalLanguage: e.target.value as SourceLang }))}>
                {SOURCE_LANGS.map((l) => (
                  <option key={l} value={l}>
                    {t(`edit.langs.${l}`)}
                  </option>
                ))}
              </select>
            </label>
          )}

          {tab === 'original' && data.flags.length > 0 && <p className="flag-summary">{t('edit.uncertainCount', { count: data.flags.length })}</p>}

          {originalDirty && (
            <div className="callout callout-info">
              <Icon name="translate" />
              <div>
                <p>{t('edit.retranslateHint')}</p>
                <button type="button" className="btn btn-soft" onClick={retranslate} disabled={translating}>
                  <Icon name="refresh" /> {translating ? t('edit.retranslating') : t('edit.retranslate')}
                </button>
              </div>
            </div>
          )}

          {tab !== 'original' && !data.text[tab] && (
            <div className="callout">
              <p>{t('edit.noTranslation')}</p>
              <button type="button" className="btn btn-soft" onClick={() => setText(tab, structuredClone(data.text.original))}>
                {t('edit.copyFromOriginal')}
              </button>
            </div>
          )}

          <TextEditor
            key={tab}
            value={currentText}
            onChange={(v) => setText(tab, v)}
            dir={textDir}
            lang={textLang}
            flags={tab === 'original' ? data.flags : []}
            onResolveFlag={tab === 'original' ? resolveFlag : undefined}
            onRowMove={tab === 'original' ? handleRowMove : undefined}
            onRowRemove={tab === 'original' ? handleRowRemove : undefined}
            unitLang={unitLang}
          />

          <fieldset className="group">
            <legend>{t('edit.servings')}</legend>
            <div className="num-row">
              <label className="field">
                <span>{t('edit.servings')}</span>
                <input inputMode="numeric" value={data.servings ?? ''} onChange={(e) => setData((d) => ({ ...d, servings: numOrNull(e.target.value) }))} />
              </label>
              <label className="field">
                <span>{t('edit.prep')}</span>
                <input inputMode="numeric" value={data.prepMinutes ?? ''} onChange={(e) => setData((d) => ({ ...d, prepMinutes: numOrNull(e.target.value) }))} />
              </label>
              <label className="field">
                <span>{t('edit.cook')}</span>
                <input inputMode="numeric" value={data.cookMinutes ?? ''} onChange={(e) => setData((d) => ({ ...d, cookMinutes: numOrNull(e.target.value) }))} />
              </label>
              <label className="field">
                <span>{t('edit.total')}</span>
                <input inputMode="numeric" value={data.totalMinutes ?? ''} onChange={(e) => setData((d) => ({ ...d, totalMinutes: numOrNull(e.target.value) }))} />
              </label>
            </div>
          </fieldset>

          <NutritionEditor
            value={data.nutrition}
            servings={data.servings}
            onChange={(n: Nutrition | null) => setData((d) => ({ ...d, nutrition: n }))}
            text={() => cleanRecipe(data).text[uiLang === 'ar' ? 'en' : uiLang] ?? cleanRecipe(data).text.de ?? cleanRecipe(data).text.en ?? cleanRecipe(data).text.original}
          />

          <fieldset className="group">
            <legend>{t('edit.labels')}</legend>
            <LabelEditor
              value={{ labels: data.labels, removedLabels: data.removedLabels, manualLabels: data.manualLabels }}
              onChange={(v) => setData((d) => ({ ...d, ...v }))}
            />
          </fieldset>

          <fieldset className="group">
            <legend>{t('edit.source')}</legend>
            <div className="num-row">
              <label className="field">
                <span>{t('edit.sourceType')}</span>
                <select value={data.source.type} onChange={(e) => setData((d) => ({ ...d, source: { ...d.source, type: e.target.value as SourceType } }))}>
                  {SOURCE_TYPES.map((s) => (
                    <option key={s} value={s}>
                      {t(`edit.sourceTypes.${s}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field grow">
                <span>{t('edit.sourceName')}</span>
                <input dir="auto" value={data.source.name ?? ''} placeholder={t('import.sourcePlaceholder')} onChange={(e) => setData((d) => ({ ...d, source: { ...d.source, name: e.target.value || undefined } }))} />
              </label>
            </div>
            <label className="field">
              <span>{t('edit.sourceUrl')}</span>
              <input type="url" dir="ltr" value={data.source.url ?? ''} onChange={(e) => setData((d) => ({ ...d, source: { ...d.source, url: e.target.value || undefined } }))} />
            </label>
            <label className="field">
              <span>{t('edit.sourceAuthor')}</span>
              <input dir="auto" value={data.source.author ?? ''} onChange={(e) => setData((d) => ({ ...d, source: { ...d.source, author: e.target.value || undefined } }))} />
            </label>
          </fieldset>

          {extraSection}

          {mode === 'suggest' && (
            <label className="field">
              <span>{t('edit.suggestMessage', { name: authorName ?? '' })}</span>
              <textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)} dir="auto" />
            </label>
          )}

          {visibility && mode !== 'suggest' && (
            <fieldset className="group visibility-choice">
              <legend>{t('privacy.legend')}</legend>
              <label className={`choice-row${visibility === 'family' ? ' is-on' : ''}`}>
                <input type="radio" name="visibility" checked={visibility === 'family'} onChange={() => setVisibility('family')} />
                <Icon name="users" />
                <span>{t('privacy.family')}</span>
              </label>
              <label className={`choice-row${visibility === 'private' ? ' is-on' : ''}`}>
                <input type="radio" name="visibility" checked={visibility === 'private'} onChange={() => setVisibility('private')} />
                <Icon name="lock" />
                <span>
                  {t('privacy.privateToggle')}
                  <small>{t('privacy.privateHint')}</small>
                </span>
              </label>
            </fieldset>
          )}

          {err && <p className="form-error">{t('common.error', { message: err })}</p>}

          <div className="save-bar">
            {footerExtra}
            <button type="submit" className="btn btn-primary btn-lg" disabled={saving}>
              <Icon name={mode === 'suggest' ? 'send' : 'check'} />
              {saving ? t('common.saving') : mode === 'new' ? t('edit.saveRecipe') : mode === 'suggest' ? t('edit.suggest') : t('edit.saveChanges')}
            </button>
          </div>
        </form>
      </div>
      {lightbox != null && <Lightbox paths={sourcePhotos} index={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}
