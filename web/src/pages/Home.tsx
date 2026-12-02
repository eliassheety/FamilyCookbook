import { Suspense, lazy, memo, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useCookbook } from '../data/cookbook';
import { useMemberSession } from '../data/session';
import { filterRecipes } from '../lib/filter';
import { tsMs, isUnseen, matchLabels, newRecipes, oftenCooked, relatedLabels, suggestQuickFilters, facetCounts } from '../lib/discover';
import { useSeen } from '../lib/seen';
import { useLineClamp } from '../lib/useLineClamp';
import { iso } from '../lib/recipeText';
import { RecipeCard, useAddedAgo } from '../components/RecipeCard';
import { LabelChip } from '../components/LabelChip';
import type { FilterState } from '../components/FilterSheet';
import { Empty, ErrorState, Spinner } from '../components/States';
import { Icon } from '../components/Icon';
import { DishArt } from '../components/DishArt';
import { InstallBanner } from '../components/InstallApp';
import type { LabelDoc } from '../data/types';
import { LANGS } from '../i18n';

const FilterSheet = lazy(() => import('../components/FilterSheet').then((m) => ({ default: m.FilterSheet })));

type QuickItem = 'fav' | 'mine' | { id: string; count: number };

/** Isolated so useLineClamp re-renders only these few filter chips instead of every RecipeCard on Home. */
const QuickFilterBar = memo(function QuickFilterBar({
  quick,
  clampKey,
  filtering,
  filterCount,
  labelById,
  onOpenSheet,
  onToggleLabel,
  onPrivate,
  onFavorites,
}: {
  quick: QuickItem[];
  clampKey: string;
  filtering: boolean;
  filterCount: number;
  labelById: Map<string, LabelDoc>;
  onOpenSheet: () => void;
  onToggleLabel: (id: string) => void;
  onPrivate: () => void;
  onFavorites: () => void;
}) {
  const { t } = useTranslation();
  const barRef = useRef<HTMLDivElement>(null);
  const shown = useLineClamp(barRef, quick.length, clampKey);
  return (
    <div className="filter-bar" ref={barRef} role="group" aria-label={filtering ? t('home.narrowDown') : t('home.suggested')}>
      <button className={`btn btn-soft filter-open${filterCount ? ' has-count' : ''}`} onClick={onOpenSheet} aria-haspopup="dialog">
        <Icon name="filter" /> {t('home.allFilters')}
        {filterCount > 0 && <span className="pill">{filterCount}</span>}
      </button>
      {quick.slice(0, shown).map((q) =>
        q === 'mine' ? (
          <button key="mine" type="button" className="chip chip-private" aria-pressed={false} onClick={onPrivate}>
            <Icon name="lock" size={18} /> {t('privacy.filter')}
          </button>
        ) : q === 'fav' ? (
          <button key="fav" type="button" className="chip chip-fav" aria-pressed={false} onClick={onFavorites}>
            <Icon name="heart" size={18} /> {t('home.favorites')}
          </button>
        ) : (
          <LabelChip key={q.id} id={q.id} label={labelById.get(q.id)} count={q.count} suggest={filtering} onClick={() => onToggleLabel(q.id)} />
        ),
      )}
      {shown < quick.length && (
        <button type="button" className="chip chip-more" onClick={onOpenSheet} aria-haspopup="dialog">
          {t('home.moreFilters', { count: quick.length - shown })}
        </button>
      )}
    </div>
  );
});

/** Below this many recipes the whole cookbook fits on one screen – no shelves, just the list. */
const SHELF_MIN = 5;

export default function Home() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { user, isAdmin, changeLanguage } = useMemberSession();
  const { recipes, recipesLoaded, draftsLoaded, labels, labelById, favoriteIds, openDrafts, personByUid, error } = useCookbook();
  const seen = useSeen(user.uid);
  const addedAgo = useAddedAgo();
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState(false);
  const [layout, setLayout] = useState<'grid' | 'list'>(() => (localStorage.getItem('fkb.layout') as 'grid' | 'list') || 'grid');
  const now = useMemo(() => new Date(), []);

  // Filters live in the URL so they can be shared, restored and linked from a recipe's labels.
  const q = params.get('q') ?? '';
  const active = useMemo(() => (params.get('l') ?? '').split(',').filter(Boolean), [params]);
  const author = params.get('a');
  const source = params.get('s');
  const favoritesOnly = params.get('f') === '1';
  const privateOnly = params.get('p') === '1';

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const setLabels = (ids: string[]) => update({ l: ids.join(',') || null });
  const toggleLabel = (id: string) => setLabels(active.includes(id) ? active.filter((x) => x !== id) : [...active, id]);
  const applySheet = (f: FilterState) => {
    update({ l: f.labels.join(',') || null, a: f.author, s: f.source, f: f.favoritesOnly ? '1' : null });
    setSheet(false);
  };
  const clearAll = () => update({ l: null, a: null, s: null, f: null, q: null, p: null });

  const live = useMemo(() => recipes.filter((r) => !r.deletedAt).sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt)), [recipes]);
  // My private "try first" recipes (nobody else gets them from Firestore).
  const mine = useMemo(() => live.filter((r) => r.visibility === 'private' && r.addedBy === user.uid), [live, user.uid]);
  const base = { labels: active, author, source, favoritesOnly, favoriteIds };
  const results = useMemo(
    () => filterRecipes(privateOnly ? mine : live, { query: q, ...base }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, mine, q, params, favoriteIds],
  );
  // Same filters without the text query – used to suggest labels while typing.
  const withoutQuery = useMemo(
    () => (q ? filterRecipes(privateOnly ? mine : live, { query: '', ...base }) : results),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, q, params, favoriteIds, results],
  );

  const filterCount = active.length + (author ? 1 : 0) + (source ? 1 : 0) + (favoritesOnly ? 1 : 0) + (privateOnly ? 1 : 0);
  const filtering = filterCount > 0 || q.trim().length > 0;

  const labelHits = useMemo(() => matchLabels(q, labels, facetCounts(withoutQuery), active, 4), [q, labels, withoutQuery, active]);
  const suggestions = useMemo(
    () => (filtering ? relatedLabels(results, labelById, active, 8) : suggestQuickFilters({ results, labelById, now, active, max: 6 })),
    [filtering, results, labelById, active, now],
  );

  const quick = useMemo<('fav' | 'mine' | (typeof suggestions)[number])[]>(
    () => [
      ...(!privateOnly && mine.length > 0 && !filtering ? (['mine'] as const) : []),
      ...(!favoritesOnly && favoriteIds.size > 0 && !filtering ? (['fav'] as const) : []),
      ...suggestions,
    ],
    [privateOnly, mine.length, favoritesOnly, favoriteIds.size, filtering, suggestions],
  );
  const clampKey = `${lang}|${quick.map((x) => (typeof x === 'string' ? x : `${x.id}:${x.count}`)).join(',')}|${filterCount}`;

  const showShelves = !filtering && live.length >= SHELF_MIN;
  const fresh = useMemo(() => (showShelves ? newRecipes(live, now).slice(0, 10) : []), [showShelves, live, now]);
  const often = useMemo(() => (showShelves ? oftenCooked(live, 8) : []), [showShelves, live]);
  const unseenIds = useMemo(() => new Set(live.filter((r) => isUnseen(r, seen, user.uid, now)).map((r) => r.id)), [live, seen, user.uid, now]);
  const freshUnseen = fresh.filter((r) => unseenIds.has(r.id)).length;
  const nameOf = (uid: string, fallback: string) => (uid === user.uid ? t('home.you') : (personByUid.get(uid)?.name ?? fallback));

  const authorName = author ? nameOf(author, live.find((r) => r.addedBy === author)?.addedByName ?? author) : '';

  return (
    <div className="page home">
      <header className="home-hero">
        <div className="home-bar">
          <p className="home-greeting">{t('home.greeting')}</p>
          <div className="home-bar-actions">
            <div className="lang-switch compact" role="radiogroup" aria-label={t('settings.language')}>
              {LANGS.map((l) => (
                <button
                  key={l}
                  type="button"
                  role="radio"
                  lang={l}
                  aria-checked={lang === l}
                  className={lang === l ? 'is-active' : ''}
                  onClick={() => void changeLanguage(l)}
                >
                  {l === 'ar' ? 'عربي' : l.toUpperCase()}
                </button>
              ))}
            </div>
            {isAdmin && (
              <Link to="/settings" className="icon-btn" aria-label={t('nav.settings')} title={t('nav.settings')}>
                <Icon name="gear" size={20} />
              </Link>
            )}
          </div>
        </div>
        <h1 className="wordmark">{t('app.name')}</h1>
        <div className="search" role="search">
          <Icon name="search" />
          <input
            type="search"
            value={q}
            onChange={(e) => update({ q: e.target.value || null })}
            placeholder={t('home.searchPlaceholder')}
            aria-label={t('common.search')}
            aria-describedby={labelHits.length && results.length ? 'label-hits' : undefined}
            enterKeyHint="search"
          />
        </div>
        {labelHits.length > 0 && results.length > 0 && (
          <div className="label-hits" id="label-hits" aria-live="polite">
            <span className="label-hits-hint">{t('home.asFilter')}</span>
            {labelHits.map((s) => (
              <LabelChip
                key={s.id}
                id={s.id}
                label={labelById.get(s.id)}
                count={s.count}
                suggest
                onClick={() => update({ q: null, l: [...active, s.id].join(',') })}
              />
            ))}
          </div>
        )}
      </header>

      {openDrafts.length > 0 && (
        <Link to="/drafts" className="drafts-banner">
          <Icon name="inbox" />
          <span>{t('home.draftsWaiting', { count: openDrafts.length })}</span>
        </Link>
      )}

      {draftsLoaded && <InstallBanner />}

      {error && !recipes.length ? (
        <ErrorState message={error} onRetry={() => location.reload()} />
      ) : !recipesLoaded || !draftsLoaded ? (
        <Spinner />
      ) : live.length === 0 ? (
        <div className="home-empty">
          <DishArt dish="stew" tone="saffron" className="home-empty-art" />
          <Empty
            title={t('home.emptyTitle')}
            body={t('home.emptyBody')}
            action={
              <Link to="/import" className="btn btn-primary btn-lg">
                <Icon name="plus" /> {t('home.addRecipe')}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {!filtering && mine.length > 0 && (
            <section className="shelf shelf-private" aria-labelledby="private-h">
              <div className="shelf-head">
                <h2 id="private-h">
                  <Icon name="lock" size={20} /> {t('privacy.section')}
                </h2>
                <span className="shelf-note">{t('privacy.sectionHint')}</span>
              </div>
              <ul className="shelf-track" data-carousel>
                {mine.map((r) => (
                  <li key={r.id}>
                    <RecipeCard recipe={r} layout="mini" />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {fresh.length > 0 && (
            <section className="shelf shelf-new" aria-labelledby="new-h">
              <div className="shelf-head">
                <h2 id="new-h">{t('home.newTitle')}</h2>
                {freshUnseen > 0 && <span className="shelf-note">{t('home.unseen', { count: freshUnseen })}</span>}
              </div>
              <ul className="shelf-track" data-carousel>
                {fresh.map((r, i) => (
                  <li key={r.id}>
                    <RecipeCard recipe={r} layout="feature" priority={i < 2} lcpKey={i === 0 ? 'fkb.lcpHome' : undefined} unseen={unseenIds.has(r.id)} addedBy={addedAgo(r, nameOf(r.addedBy, r.addedByName), now)} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {often.length >= 2 && (
            <section className="shelf shelf-cooked" aria-labelledby="cooked-h">
              <div className="shelf-head">
                <h2 id="cooked-h">{t('home.oftenCooked')}</h2>
              </div>
              <ul className="shelf-track" data-carousel>
                {often.map((r) => (
                  <li key={r.id}>
                    <RecipeCard recipe={r} layout="mini" />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="browse" aria-labelledby="all-h">
            <div className="browse-head">
              <h2 id="all-h">{filtering ? t('home.count', { count: results.length }) : t('home.allRecipes')}</h2>
              {!filtering && (
                <span className="browse-total">
                  <span aria-hidden="true">{live.length}</span>
                  <span className="sr-only">{t('home.count', { count: live.length })}</span>
                </span>
              )}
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

            {/* One wrapping row, never wider than the screen: at most two lines, the rest behind "+N". */}
            <QuickFilterBar
              quick={quick}
              clampKey={clampKey}
              filtering={filtering}
              filterCount={filterCount}
              labelById={labelById}
              onOpenSheet={() => setSheet(true)}
              onToggleLabel={toggleLabel}
              onPrivate={() => update({ p: '1' })}
              onFavorites={() => update({ f: '1' })}
            />

            {filtering && (
              <div className="chips active-chips" aria-label={t('home.activeFilters')}>
                {q.trim() && (
                  <span className="chip chip-plain">
                    <Icon name="search" size={16} />
                    <span dir="auto">{iso(q.trim())}</span>
                    <button type="button" className="chip-x" onClick={() => update({ q: null })} aria-label={`${t('common.remove')}: ${q}`}>
                      ×
                    </button>
                  </span>
                )}
                {privateOnly && (
                  <span className="chip chip-plain">
                    <Icon name="lock" size={16} /> {t('privacy.filter')}
                    <button type="button" className="chip-x" onClick={() => update({ p: null })} aria-label={`${t('common.remove')}: ${t('privacy.filter')}`}>
                      ×
                    </button>
                  </span>
                )}
                {favoritesOnly && (
                  <span className="chip chip-plain">
                    <Icon name="heart" size={16} fill="currentColor" /> {t('home.favorites')}
                    <button type="button" className="chip-x" onClick={() => update({ f: null })} aria-label={`${t('common.remove')}: ${t('home.favorites')}`}>
                      ×
                    </button>
                  </span>
                )}
                {active.map((id) => (
                  <LabelChip key={id} id={id} label={labelById.get(id)} onRemove={() => toggleLabel(id)} />
                ))}
                {author && (
                  <span className="chip chip-plain">
                    {t('home.byName', { name: iso(authorName) })}
                    <button type="button" className="chip-x" onClick={() => update({ a: null })} aria-label={`${t('common.remove')}: ${authorName}`}>
                      ×
                    </button>
                  </span>
                )}
                {source && (
                  <span className="chip chip-plain">
                    <span dir="auto">{source}</span>
                    <button type="button" className="chip-x" onClick={() => update({ s: null })} aria-label={`${t('common.remove')}: ${source}`}>
                      ×
                    </button>
                  </span>
                )}
                {filterCount + (q ? 1 : 0) > 1 && (
                  <button type="button" className="btn btn-link sm" onClick={clearAll}>
                    {t('home.clearFilters')}
                  </button>
                )}
              </div>
            )}

            {results.length === 0 ? (
              <Empty
                title={t('home.noMatchTitle')}
                body={labelHits.length ? t('home.tryLabel') : t('home.noMatchBody')}
                action={
                  labelHits.length ? (
                    <div className="chips">
                      {labelHits.map((s) => (
                        <LabelChip key={s.id} id={s.id} label={labelById.get(s.id)} count={s.count} suggest onClick={() => update({ q: null, l: [...active, s.id].join(',') })} />
                      ))}
                    </div>
                  ) : (
                    <button type="button" className="btn" onClick={clearAll}>
                      {t('home.clearFilters')}
                    </button>
                  )
                }
              />
            ) : (
              <ul className={`recipe-${layout}`}>
                {results.map((r, i) => (
                  <li key={r.id}>
                    <RecipeCard recipe={r} layout={layout} priority={!showShelves && i < 2} unseen={unseenIds.has(r.id)} />
                  </li>
                ))}
                {!filtering && live.length < SHELF_MIN && (
                  <li>
                    <Link to="/import" className={`add-tile layout-${layout}`}>
                      <Icon name="plus" size={28} />
                      <span>{t('home.addAnother')}</span>
                    </Link>
                  </li>
                )}
              </ul>
            )}
          </section>
        </>
      )}

      {sheet && (
        <Suspense fallback={null}>
          <FilterSheet
            live={live}
            query={q}
            initial={{ labels: active, author, source, favoritesOnly }}
            onApply={applySheet}
            onClose={() => setSheet(false)}
          />
        </Suspense>
      )}
    </div>
  );
}

