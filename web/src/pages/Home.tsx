import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Lang, LabelCategory } from '@shared/types';
import { useCookbook } from '../data/cookbook';
import { filterRecipes, labelCounts, sourceKey } from '../lib/filter';
import { tsMillis } from '../data/types';
import { RecipeCard } from '../components/RecipeCard';
import { LabelChip, labelName } from '../components/LabelChip';
import { Empty, ErrorState, Spinner } from '../components/States';
import { Icon } from '../components/Icon';

const CATEGORY_ORDER: LabelCategory[] = ['type', 'cuisine', 'method', 'diet', 'occasion', 'effort', 'ingredient', 'other'];

export default function Home() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { recipes, recipesLoaded, labels, labelById, favoriteIds, openDrafts, personByUid, error } = useCookbook();
  const [params, setParams] = useSearchParams();
  const [showFilters, setShowFilters] = useState(false);
  const [layout, setLayout] = useState<'grid' | 'list'>(() => (localStorage.getItem('fkb.layout') as 'grid' | 'list') || 'grid');

  const q = params.get('q') ?? '';
  const active = (params.get('l') ?? '').split(',').filter(Boolean);
  const author = params.get('a');
  const source = params.get('s');
  const favoritesOnly = params.get('f') === '1';

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const toggleLabel = (id: string) => update({ l: (active.includes(id) ? active.filter((x) => x !== id) : [...active, id]).join(',') || null });

  const live = useMemo(() => recipes.filter((r) => !r.deletedAt), [recipes]);
  const results = useMemo(
    () =>
      filterRecipes(live, { query: q, labels: active, author, source, favoritesOnly, favoriteIds }).sort(
        (a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, q, params, favoriteIds],
  );
  const counts = useMemo(() => labelCounts(results), [results]);
  const authors = useMemo(() => [...new Set(live.map((r) => r.addedBy))].map((uid) => ({ uid, name: personByUid.get(uid)?.name ?? live.find((r) => r.addedBy === uid)?.addedByName ?? uid })), [live, personByUid]);
  const sources = useMemo(() => [...new Set(live.map(sourceKey).filter((s): s is string => !!s))].sort(), [live]);

  const grouped = useMemo(() => {
    const m = new Map<LabelCategory, typeof labels>();
    for (const l of labels) {
      if (l.status !== 'active') continue;
      if (!counts.get(l.id) && !active.includes(l.id)) continue;
      const arr = m.get(l.category) ?? [];
      arr.push(l);
      m.set(l.category, arr);
    }
    for (const arr of m.values()) arr.sort((a, b) => labelName(a, a.id, lang).localeCompare(labelName(b, b.id, lang)));
    return CATEGORY_ORDER.filter((c) => m.has(c)).map((c) => [c, m.get(c)!] as const);
  }, [labels, counts, active, lang]);

  const filterCount = active.length + (author ? 1 : 0) + (source ? 1 : 0) + (favoritesOnly ? 1 : 0);

  return (
    <div className="page home">
      <header className="home-hero">
        <p className="home-greeting">{t('home.greeting')}</p>
        <h1 className="wordmark">{t('app.name')}</h1>
        <div className="search">
          <Icon name="search" />
          <input
            type="search"
            value={q}
            onChange={(e) => update({ q: e.target.value || null })}
            placeholder={t('home.searchPlaceholder')}
            aria-label={t('common.search')}
            enterKeyHint="search"
          />
        </div>
      </header>

      {openDrafts.length > 0 && (
        <Link to="/drafts" className="drafts-banner">
          <Icon name="inbox" />
          <span>{t('home.draftsWaiting', { count: openDrafts.length })}</span>
        </Link>
      )}

      <div className="toolbar">
        <button className={`btn btn-soft${filterCount ? ' has-count' : ''}`} onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}>
          <Icon name="filter" /> {t('home.filters')}
          {filterCount > 0 && <span className="pill">{filterCount}</span>}
        </button>
        <button className={`btn btn-soft${favoritesOnly ? ' is-on' : ''}`} aria-pressed={favoritesOnly} onClick={() => update({ f: favoritesOnly ? null : '1' })}>
          <Icon name="heart" fill={favoritesOnly ? 'currentColor' : 'none'} /> {t('home.favorites')}
        </button>
        <span className="toolbar-spacer" />
        <div className="seg" role="group" aria-label={t('home.view')}>
          {(['grid', 'list'] as const).map((l) => (
            <button
              key={l}
              aria-pressed={layout === l}
              aria-label={t(`home.${l}`)}
              onClick={() => {
                setLayout(l);
                localStorage.setItem('fkb.layout', l);
              }}
            >
              <Icon name={l} size={20} />
            </button>
          ))}
        </div>
      </div>

      {active.length > 0 && (
        <div className="chips active-chips">
          {active.map((id) => (
            <LabelChip key={id} id={id} label={labelById.get(id)} onRemove={() => toggleLabel(id)} />
          ))}
        </div>
      )}

      {showFilters && (
        <section className="filters" aria-label={t('home.filters')}>
          <div className="filters-row">
            <label className="field field-inline">
              <span>{t('home.author')}</span>
              <select value={author ?? ''} onChange={(e) => update({ a: e.target.value || null })}>
                <option value="">{t('home.anyone')}</option>
                {authors.map((a) => (
                  <option key={a.uid} value={a.uid}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field field-inline">
              <span>{t('home.source')}</span>
              <select value={source ?? ''} onChange={(e) => update({ s: e.target.value || null })}>
                <option value="">{t('home.anySource')}</option>
                {sources.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {grouped.map(([cat, ls]) => (
            <div key={cat} className="filter-group">
              <h3>{t(`labelCat.${cat}`)}</h3>
              <div className="chips">
                {ls.map((l) => (
                  <LabelChip key={l.id} id={l.id} label={l} active={active.includes(l.id)} count={counts.get(l.id) ?? 0} onClick={() => toggleLabel(l.id)} />
                ))}
              </div>
            </div>
          ))}
          {filterCount > 0 && (
            <button className="btn btn-link" onClick={() => update({ l: null, a: null, s: null, f: null })}>
              {t('home.clearFilters')}
            </button>
          )}
        </section>
      )}

      {error && !recipes.length ? (
        <ErrorState message={error} onRetry={() => location.reload()} />
      ) : !recipesLoaded ? (
        <Spinner />
      ) : live.length === 0 ? (
        <Empty
          title={t('home.emptyTitle')}
          body={t('home.emptyBody')}
          action={
            <Link to="/import" className="btn btn-primary btn-lg">
              <Icon name="plus" /> {t('home.addRecipe')}
            </Link>
          }
        />
      ) : results.length === 0 ? (
        <Empty title={t('home.noMatchTitle')} body={t('home.noMatchBody')} />
      ) : (
        <>
          <p className="result-count">{t('home.count', { count: results.length })}</p>
          <div className={`recipe-${layout}`}>
            {results.map((r) => (
              <RecipeCard key={r.id} recipe={r} layout={layout} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
