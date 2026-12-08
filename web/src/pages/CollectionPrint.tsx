import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { doc, onSnapshot } from 'firebase/firestore';
import { NUTRIENT_KEYS, type Lang, type Nutrition } from '@shared/types';
import { unitName } from '@shared/units';
import { db } from '../firebase';
import { useMemberSession } from '../data/session';
import { useCookbook } from '../data/cookbook';
import { PRIVATE_COLLECTION_ID, privateRecipesOf } from '../data/collections';
import type { CollectionDoc, RecipeDoc } from '../data/types';
import { intlLocale } from '../i18n';
import { dirFor, iso, pickRecipeLang } from '../lib/recipeText';
import { sourceKey } from '../lib/filter';
import { formatIngredientAmount } from '../lib/scale';
import { groupIngredients, printWithTitle } from '../lib/print';
import { StorageImage, resolveImageUrl } from '../components/StorageImage';
import { LabelChip } from '../components/LabelChip';
import { Icon } from '../components/Icon';
import { Empty, NotFound, Spinner } from '../components/States';

function hasNutrition(n: Nutrition | null | undefined): n is Nutrition {
  return !!n && NUTRIENT_KEYS.some((k) => n.perServing?.[k] != null);
}

function recipeTotalMinutes(r: RecipeDoc): number {
  return r.totalMinutes ?? (r.prepMinutes ?? 0) + (r.cookMinutes ?? 0);
}

function PrintRecipeChapter({
  recipe,
  index,
  total,
  bookTitle,
  lang,
  includePhotos,
}: {
  recipe: RecipeDoc;
  index: number;
  total: number;
  bookTitle: string;
  lang: Lang;
  includePhotos: boolean;
}) {
  const { t } = useTranslation();
  const { labelById, labelsLoaded, personByUid } = useCookbook();
  const { text, textLang } = pickRecipeLang(recipe, lang, null);
  const textDir = dirFor(textLang);
  const htmlLang = textLang === 'de' || textLang === 'en' || textLang === 'ar' ? textLang : undefined;
  const unitLang: Lang = htmlLang ?? lang;
  const recipeLocale = intlLocale(unitLang);
  const groups = groupIngredients(text.ingredients);
  const hero = includePhotos ? (recipe.mainImage ?? recipe.originalImages[0] ?? null) : null;
  const author = personByUid.get(recipe.addedBy)?.name ?? recipe.addedByName;
  const sourceLabel = recipe.source.name || recipe.source.author || sourceKey(recipe) || '';
  const minutes = recipeTotalMinutes(recipe);
  const nut = hasNutrition(recipe.nutrition) ? recipe.nutrition : null;
  const uiLocale = intlLocale(lang);

  return (
    <article id={`print-r-${recipe.id}`} className="print-recipe">
      <div className="print-recipe-eyebrow">
        <span dir="auto">{bookTitle}</span>
        <span className="print-recipe-index" dir="ltr">
          {index + 1} / {total}
        </span>
      </div>

      <header className="print-recipe-head" dir={textDir} lang={htmlLang}>
        <h2 className="print-recipe-title">{text.title}</h2>
        {text.description && <p className="print-recipe-desc">{text.description}</p>}
      </header>

      <p className="print-recipe-byline">
        {t('recipe.addedBy', { name: iso(author) })}
        {sourceLabel && (
          <>
            {' · '}
            <span dir="auto">{t('recipe.from', { source: iso(sourceLabel) })}</span>
          </>
        )}
      </p>

      <div className="print-recipe-meta">
        {minutes > 0 && (
          <span className="print-fact">
            <Icon name="clock" size={16} /> {t('common.minutes', { count: minutes })}
          </span>
        )}
        {recipe.servings ? (
          <span className="print-fact">
            <Icon name="pot" size={16} /> {t('print.servingsCount', { count: recipe.servings })}
          </span>
        ) : null}
        {labelsLoaded &&
          recipe.labels.map((l) => (
            <LabelChip key={l} id={l} label={labelById.get(l)} />
          ))}
      </div>

      {hero && (
        <figure className="print-recipe-hero">
          <StorageImage path={hero} alt="" loading="eager" decoding="sync" />
        </figure>
      )}

      <div className="print-recipe-cols">
        <section className="print-ingredients">
          <h3>{t('recipe.ingredients')}</h3>
          <div dir={textDir} lang={htmlLang}>
            {groups.map((g, gi) => (
              <div key={gi} className="ing-group-block">
                {g.name && <h4 className="print-ing-group">{g.name}</h4>}
                <ul className="print-ing-list">
                  {g.items.map(([ing, i]) => {
                    const amt = formatIngredientAmount(ing, 1, recipeLocale);
                    return (
                      <li key={i} className="print-ing">
                        <span className="print-ing-qty">
                          {amt && <bdi dir="ltr">{amt}</bdi>}
                          {amt && ing.unit ? ' ' : ''}
                          {unitName(ing.unit, unitLang)}
                        </span>
                        <span className="print-ing-name">
                          {ing.name}
                          {ing.note && <small>{ing.note}</small>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          {nut && (
            <div className="print-nutrition">
              <h4>
                {t('nutrition.title')} <small>({t('nutrition.perServing')})</small>
              </h4>
              <dl className="print-nutrition-grid">
                {NUTRIENT_KEYS.map((k) => {
                  const v = nut.perServing[k];
                  if (v == null) return null;
                  const num = new Intl.NumberFormat(uiLocale, { maximumFractionDigits: k === 'kcal' ? 0 : k === 'salt' ? 2 : 1 }).format(v);
                  return (
                    <div key={k} className="print-nutrition-row">
                      <dt>{t(`nutrition.${k}`)}</dt>
                      <dd>
                        {k === 'kcal' ? (
                          <bdi dir="ltr">{num} kcal</bdi>
                        ) : (
                          <>
                            <bdi dir="ltr">{num}</bdi> {unitName('g', lang)}
                          </>
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          )}
        </section>

        <section className="print-steps">
          <h3>{t('recipe.steps')}</h3>
          <ol className="step-list" dir={textDir} lang={htmlLang}>
            {text.steps.map((s, i) => (
              <li key={i}>
                <span className="step-num" aria-hidden="true">
                  {i + 1}
                </span>
                <p>{s}</p>
              </li>
            ))}
          </ol>
          {text.notes && (
            <aside className="recipe-notes" dir={textDir} lang={htmlLang}>
              <h4>{t('recipe.notes')}</h4>
              <p>{text.notes}</p>
            </aside>
          )}
        </section>
      </div>
    </article>
  );
}

export default function CollectionPrint() {
  const { id = '' } = useParams();
  const isPrivateBook = id === PRIVATE_COLLECTION_ID;
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const nav = useNavigate();
  const { user } = useMemberSession();
  const { recipes, recipesLoaded, recipeById, personByUid } = useCookbook();
  const [c, setC] = useState<CollectionDoc | null | undefined>(undefined);
  const [includePhotos, setIncludePhotos] = useState(true);
  const [photosPending, setPhotosPending] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [id]);

  useEffect(() => {
    if (isPrivateBook) return;
    return onSnapshot(doc(db, 'collections', id), (s) => setC(s.exists() ? ({ id: s.id, ...s.data() } as CollectionDoc) : null), () => setC(null));
  }, [id, isPrivateBook]);

  const items = useMemo(() => {
    if (isPrivateBook) return privateRecipesOf(recipes, user.uid);
    if (!c) return [];
    return c.recipeIds.map((rid) => recipeById.get(rid)).filter((r): r is RecipeDoc => !!r && !r.deletedAt);
  }, [isPrivateBook, recipes, user.uid, c, recipeById]);

  const heroPaths = useMemo(
    () => items.map((r) => r.mainImage ?? r.originalImages[0] ?? null).filter((p): p is string => !!p),
    [items],
  );

  // Pre-resolve and warm hero photos so printing produces crisp images without blank placeholders.
  useEffect(() => {
    if (!includePhotos || heroPaths.length === 0) {
      setPhotosPending(false);
      return;
    }
    let alive = true;
    setPhotosPending(true);
    void Promise.allSettled(
      heroPaths.map((p) =>
        resolveImageUrl(p).then(
          (url) =>
            new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => resolve();
              img.onerror = () => resolve();
              img.src = url;
            }),
        ),
      ),
    ).then(() => {
      if (alive) setPhotosPending(false);
    });
    return () => {
      alive = false;
    };
  }, [includePhotos, heroPaths]);

  if (isPrivateBook && !recipesLoaded) return <Spinner />;
  if (!isPrivateBook && (c === undefined || !recipesLoaded)) return <Spinner />;
  if (!isPrivateBook && c === null) return <NotFound text={t('collections.notFound')} />;

  const bookTitle = isPrivateBook ? t('collections.privateTitle') : c!.name;
  const ownerName = !isPrivateBook && c!.ownerUid !== user.uid ? (personByUid.get(c!.ownerUid)?.name ?? null) : null;
  const exportedDate = new Intl.DateTimeFormat(intlLocale(lang), { dateStyle: 'medium' }).format(new Date());
  const backPath = `/c/${id}`;

  return (
    <div className="print-page">
      <header className="print-toolbar no-print">
        <div className="print-toolbar-row">
          <button
            type="button"
            className="icon-btn"
            onClick={() => (history.length > 1 ? nav(-1) : nav(backPath))}
            aria-label={t('common.back')}
          >
            <Icon name="back" className="flip-rtl" />
          </button>
          <span className="print-toolbar-title">{t('print.title')}</span>
          <button
            type="button"
            className="btn btn-primary print-go-btn"
            disabled={items.length === 0}
            onClick={() => printWithTitle(bookTitle, t('app.name'))}
          >
            <Icon name="printer" size={20} /> {t('print.savePdf')}
          </button>
        </div>
        {items.length > 0 && (
          <div className="print-toolbar-sub">
            {heroPaths.length > 0 && (
              <label className="print-photo-toggle">
                <input type="checkbox" checked={includePhotos} onChange={(e) => setIncludePhotos(e.target.checked)} />
                <span>{t('print.includePhotos')}</span>
              </label>
            )}
            <span className="print-toolbar-hint">
              {photosPending ? t('print.loadingPhotos') : t('print.tip')}
            </span>
          </div>
        )}
      </header>

      <main className="print-book" id="main">
        {items.length === 0 ? (
          <div className="page">
            <Empty
              title={t('print.empty')}
              action={
                <Link to={backPath} className="btn btn-soft">
                  {t('common.back')}
                </Link>
              }
            />
          </div>
        ) : (
          <>
            <section className="print-cover">
              <p className="print-cover-brand">{t('app.name')}</p>
              <div className="print-cover-rule" aria-hidden="true" />
              <h1 className="print-cover-title" dir="auto">
                {bookTitle}
              </h1>
              <p className="print-cover-meta">
                {t('collections.recipes', { count: items.length })}
                {ownerName && <> · {t('collections.by', { name: iso(ownerName) })}</>}
                {' · '}
                {t('print.exportedOn', { date: exportedDate })}
              </p>

              <nav className="print-toc" aria-labelledby="print-toc-h">
                <h2 id="print-toc-h">{t('print.contents')}</h2>
                <ol className="print-toc-list">
                  {items.map((r, i) => {
                    const { text, textLang } = pickRecipeLang(r, lang, null);
                    const mins = recipeTotalMinutes(r);
                    return (
                      <li key={r.id}>
                        <a href={`#print-r-${r.id}`} className="print-toc-link">
                          <span className="print-toc-num" dir="ltr">
                            {i + 1}
                          </span>
                          <span className="print-toc-name" dir={dirFor(textLang)}>
                            {text.title}
                          </span>
                          {mins > 0 && <span className="print-toc-meta">{t('common.minutes', { count: mins })}</span>}
                        </a>
                      </li>
                    );
                  })}
                </ol>
              </nav>
            </section>

            {items.map((r, i) => (
              <PrintRecipeChapter
                key={r.id}
                recipe={r}
                index={i}
                total={items.length}
                bookTitle={bookTitle}
                lang={lang}
                includePhotos={includePhotos}
              />
            ))}
          </>
        )}
      </main>
    </div>
  );
}
