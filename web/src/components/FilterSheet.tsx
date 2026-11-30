import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Lang, LabelCategory } from '@shared/types';
import type { RecipeDoc } from '../data/types';
import { useCookbook } from '../data/cookbook';
import { filterRecipes, sourceKey } from '../lib/filter';
import { facetCounts } from '../lib/discover';
import { Modal } from './Modal';
import { LabelChip, labelName } from './LabelChip';
import { Icon } from './Icon';

const CATEGORY_ORDER: LabelCategory[] = ['type', 'cuisine', 'occasion', 'diet', 'effort', 'method', 'ingredient', 'other'];

export interface FilterState {
  labels: string[];
  author: string | null;
  source: string | null;
  favoritesOnly: boolean;
}

/**
 * Everything-filter as a bottom sheet. Works on a local copy: counts update live as you tap,
 * nothing changes on the page until "Show n recipes".
 */
export function FilterSheet({ live, query, initial, onApply, onClose }: { live: RecipeDoc[]; query: string; initial: FilterState; onApply: (f: FilterState) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { labels, favoriteIds, personByUid } = useCookbook();
  const [f, setF] = useState<FilterState>(initial);

  const results = useMemo(
    () => filterRecipes(live, { query, labels: f.labels, author: f.author, source: f.source, favoritesOnly: f.favoritesOnly, favoriteIds }),
    [live, query, f, favoriteIds],
  );
  const counts = useMemo(() => facetCounts(results), [results]);
  const authors = useMemo(
    () =>
      [...new Set(live.map((r) => r.addedBy))]
        .map((uid) => ({ uid, name: personByUid.get(uid)?.name ?? live.find((r) => r.addedBy === uid)?.addedByName ?? uid }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [live, personByUid],
  );
  const sources = useMemo(() => [...new Set(live.map(sourceKey).filter((s): s is string => !!s))].sort(), [live]);

  // Only labels that would still give results (plus the ones already chosen).
  const grouped = useMemo(() => {
    const m = new Map<LabelCategory, typeof labels>();
    for (const l of labels) {
      if (l.status !== 'active') continue;
      if (!counts.get(l.id) && !f.labels.includes(l.id)) continue;
      const arr = m.get(l.category) ?? [];
      arr.push(l);
      m.set(l.category, arr);
    }
    for (const arr of m.values()) arr.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || labelName(a, a.id, lang).localeCompare(labelName(b, b.id, lang)));
    return CATEGORY_ORDER.filter((c) => m.has(c)).map((c) => [c, m.get(c)!] as const);
  }, [labels, counts, f.labels, lang]);

  const toggle = (id: string) => setF((s) => ({ ...s, labels: s.labels.includes(id) ? s.labels.filter((x) => x !== id) : [...s.labels, id] }));
  const dirty = f.labels.length > 0 || !!f.author || !!f.source || f.favoritesOnly;

  return (
    <Modal
      title={t('home.filters')}
      onClose={onClose}
      className="filter-sheet"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={() => setF({ labels: [], author: null, source: null, favoritesOnly: false })} disabled={!dirty}>
            {t('home.reset')}
          </button>
          <button type="button" className="btn btn-primary btn-lg grow" onClick={() => onApply(f)} disabled={results.length === 0}>
            {results.length === 0 ? t('home.noMatchTitle') : t('home.showResults', { count: results.length })}
          </button>
        </>
      }
    >
      <div className="filter-sheet-top">
        <button type="button" className={`chip chip-fav${f.favoritesOnly ? ' is-active' : ''}`} aria-pressed={f.favoritesOnly} onClick={() => setF((s) => ({ ...s, favoritesOnly: !s.favoritesOnly }))}>
          <Icon name="heart" size={18} fill={f.favoritesOnly ? 'currentColor' : 'none'} /> {t('home.favorites')}
        </button>
        <label className="field">
          <span>{t('home.author')}</span>
          <select value={f.author ?? ''} onChange={(e) => setF((s) => ({ ...s, author: e.target.value || null }))}>
            <option value="">{t('home.anyone')}</option>
            {authors.map((a) => (
              <option key={a.uid} value={a.uid}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        {sources.length > 1 && (
          <label className="field">
            <span>{t('home.source')}</span>
            <select value={f.source ?? ''} onChange={(e) => setF((s) => ({ ...s, source: e.target.value || null }))}>
              <option value="">{t('home.anySource')}</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {grouped.map(([cat, ls]) => (
        <fieldset key={cat} className="filter-group">
          <legend>{t(`labelCat.${cat}`)}</legend>
          <div className="chips">
            {ls.map((l) => (
              <LabelChip key={l.id} id={l.id} label={l} active={f.labels.includes(l.id)} count={f.labels.includes(l.id) ? undefined : (counts.get(l.id) ?? 0)} onClick={() => toggle(l.id)} />
            ))}
          </div>
        </fieldset>
      ))}
    </Modal>
  );
}
