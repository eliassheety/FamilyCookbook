import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { collection, doc, getDoc, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { NUTRIENT_KEYS, type Ingredient, type Lang, type Nutrition } from '@shared/types';
import { unitName } from '@shared/units';
import { AI_CALL_TIMEOUT, call, db } from '../firebase';
import { useCookbook } from '../data/cookbook';
import { useMemberSession } from '../data/session';
import { autoTranslateRecipe, missingTranslations, savePrivateNote, setFavorite, trashRecipe, updateRecipe } from '../data/api';
import { availableRecipeLangs, dirFor, iso, pickRecipeLang, type RecipeLangChoice } from '../lib/recipeText';
import { sourceKey } from '../lib/filter';
import { formatIngredientAmount, servingsFactor } from '../lib/scale';
import { groupIngredients, printWithTitle } from '../lib/print';
import { looksUnstructured } from '../lib/repair';
import { useWakeLock } from '../lib/wakeLock';
import { intlLocale } from '../i18n';
import { StorageImage, resolveImageUrl } from '../components/StorageImage';
import { StorageAudio } from '../components/StorageAudio';
import { LabelChip } from '../components/LabelChip';
import { markSeen } from '../lib/seen';
import { Icon } from '../components/Icon';
import { NotFound, Spinner, errorMessage } from '../components/States';
import { useToast } from '../components/Toast';
import type { CommentDoc, RecipeDoc, SuggestionDoc } from '../data/types';

const NutritionView = lazy(() => import('../components/NutritionView'));
const Comments = lazy(() => import('../components/Comments').then((m) => ({ default: m.Comments })));
const Lightbox = lazy(() => import('../components/Lightbox').then((m) => ({ default: m.Lightbox })));
const CollectionPicker = lazy(() => import('../components/CollectionPicker').then((m) => ({ default: m.CollectionPicker })));
const VersionHistory = lazy(() => import('../components/VersionHistory').then((m) => ({ default: m.VersionHistory })));
const SuggestionCard = lazy(() => import('../components/SuggestionCard').then((m) => ({ default: m.SuggestionCard })));
const SharePrivateDialog = lazy(() => import('../components/SharePrivateDialog'));

function hasNutrition(n: Nutrition | null | undefined): n is Nutrition {
  return !!n && NUTRIENT_KEYS.some((k) => n.perServing?.[k] != null);
}

function useRecipeComments(recipeId: string, enabled: boolean) {
  const [comments, setComments] = useState<CommentDoc[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(
      query(collection(db, 'recipes', recipeId, 'comments'), orderBy('createdAt', 'asc')),
      (s) => setComments(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentDoc, 'id'>) }))),
      () => setComments([]),
    );
  }, [recipeId, enabled]);
  return comments;
}

function IngredientRow({ ing, factor, locale, unitLang, checked, onToggle }: { ing: Ingredient; factor: number; locale: string; unitLang: Lang; checked: boolean; onToggle: () => void }) {
  const amt = formatIngredientAmount(ing, factor, locale);
  return (
    <li className={`ing${checked ? ' is-checked' : ''}`}>
      <button type="button" onClick={onToggle} aria-pressed={checked}>
        <span className="ing-qty">
          {/* numbers, fractions and ranges always read left to right ("1 ½", "2–3"), also in Arabic */}
          {amt && <bdi dir="ltr">{amt}</bdi>}
          {amt && ing.unit ? ' ' : ''}
          {unitName(ing.unit, unitLang)}
        </span>
        <span className="ing-name">
          {ing.name}
          {ing.note && <small>{ing.note}</small>}
          {ing.originalText && factor === 1 && <small className="as-written">{ing.originalText}</small>}
        </span>
      </button>
    </li>
  );
}

/** Open suggestions for a recipe — only subscribed for its author / admins (who can decide them). */
function useOpenSuggestions(recipeId: string, enabled: boolean) {
  const [items, setItems] = useState<SuggestionDoc[]>([]);
  useEffect(() => {
    if (!enabled) return setItems([]);
    return onSnapshot(
      query(collection(db, 'suggestions'), where('recipeId', '==', recipeId), where('status', '==', 'open')),
      (s) => setItems(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SuggestionDoc, 'id'>) }))),
      () => setItems([]),
    );
  }, [recipeId, enabled]);
  return items;
}

function SuggestionsPanel({ recipe, items, focusId }: { recipe: RecipeDoc; items: SuggestionDoc[]; focusId: string | null }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(!!focusId);
  const focusPresent = !!focusId && items.some((s) => s.id === focusId);
  useEffect(() => {
    if (!focusPresent) return;
    setOpen(true);
    // Wait for the cards to render, then bring the linked one into view.
    const h = requestAnimationFrame(() =>
      (document.getElementById(`suggestion-${focusId}`) ?? ref.current)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
    return () => cancelAnimationFrame(h);
  }, [focusPresent, focusId]);
  if (!items.length) return null;
  return (
    <section ref={ref} className="recipe-suggestions" aria-labelledby="sugg-h">
      <h2 id="sugg-h">
        <button className="btn btn-link" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {t('recipe.suggestions')} <span className="pill">{items.length}</span>
        </button>
      </h2>
      {open && (
        <Suspense fallback={null}>
          <ul className="admin-list">
            {items.map((s) => (
              <SuggestionCard key={s.id} s={s} recipe={recipe} showRecipeLink={false} highlight={s.id === focusId} />
            ))}
          </ul>
        </Suspense>
      )}
    </section>
  );
}

/** Missing de/en/ar versions (e.g. the automatic translation of a typed-in recipe failed) → "Translate now". */
function TranslateNow({ recipe }: { recipe: RecipeDoc }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const missing = missingTranslations(recipe);
  if (!missing.length) return null;
  return (
    <div className="callout callout-info translate-now" role="note">
      <Icon name="translate" />
      <div>
        <p>{t('recipe.translationsMissing', { langs: missing.map((l) => t(`edit.langs.${l}`)).join(', ') })}</p>
        {err && <p className="form-error">{err}</p>}
        <button
          type="button"
          className="btn btn-soft"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setErr(null);
            try {
              await autoTranslateRecipe(recipe.id, recipe);
              toast(t('recipe.translatedNow'));
            } catch (e) {
              const { aiErrorMessage } = await import('../lib/aiErrors');
              setErr(aiErrorMessage(e, t));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Icon name="refresh" /> {busy ? t('recipe.translatingNow') : t('recipe.translateNow')}
        </button>
      </div>
    </div>
  );
}

export default function RecipeView() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const nav = useNavigate();
  const toast = useToast();
  const { recipeById, recipesLoaded, labelsLoaded, labelById, favoriteIds, personByUid } = useCookbook();
  const { user, isAdmin } = useMemberSession();
  const liveRecipe = recipeById.get(id);
  const [directRecipe, setDirectRecipe] = useState<{ id: string; doc: RecipeDoc | null } | null>(null);
  // Direct landing on /r/:id: subscribe to this single recipe doc (~2 KB) so Firestore serves it
  // immediately from persistentLocalCache when available instead of waiting on a network getDoc or all family recipes.
  useEffect(() => {
    if (liveRecipe || recipesLoaded || !id) return;
    return onSnapshot(
      doc(db, 'recipes', id),
      (s) => setDirectRecipe({ id, doc: s.exists() ? ({ id: s.id, ...(s.data() as Omit<RecipeDoc, 'id'>) } as RecipeDoc) : null }),
      () => setDirectRecipe({ id, doc: null }),
    );
  }, [id, liveRecipe, recipesLoaded]);

  const directHit = directRecipe?.id === id ? directRecipe : null;
  const recipe = liveRecipe ?? directHit?.doc ?? undefined;
  const [heroSettled, setHeroSettled] = useState(false);
  useEffect(() => {
    setHeroSettled(false);
    const tmr = setTimeout(() => setHeroSettled(true), 900);
    return () => clearTimeout(tmr);
  }, [id]);
  // Start resolving + fetching the hero image as soon as the recipe doc arrives (even while labels hydrate).
  useEffect(() => {
    const heroPath = recipe?.mainImage;
    if (!heroPath) return;
    void resolveImageUrl(heroPath)
      .then((u) => {
        const img = new Image();
        img.src = u;
      })
      .catch(() => undefined);
  }, [recipe?.mainImage]);
  const commentsEnabled = heroSettled || (!!recipe && !recipe.mainImage);
  const comments = useRecipeComments(id, commentsEnabled);
  const [params] = useSearchParams();
  const focusSuggestion = params.get('suggestion');
  const mayDecide = !!recipe && (recipe.addedBy === user.uid || isAdmin);
  const openSuggestions = useOpenSuggestions(id, mayDecide);

  const [viewLang, setViewLang] = useState<RecipeLangChoice | null>(null);
  const [servings, setServings] = useState<number | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [lightbox, setLightbox] = useState<{ paths: string[]; i: number } | null>(null);
  const [picker, setPicker] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [menu, setMenu] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [calcNutrition, setCalcNutrition] = useState<{ id: string; value: Nutrition } | null>(null);
  const [calcBusy, setCalcBusy] = useState(false);
  const [calcErr, setCalcErr] = useState<string | null>(null);
  const [tidyBusy, setTidyBusy] = useState(false);
  const [tidyErr, setTidyErr] = useState<string | null>(null);
  const noteLoaded = useRef('');
  const mainInput = useRef<HTMLInputElement>(null);
  const wake = useWakeLock();

  useEffect(() => {
    setViewLang(null);
    setCalcErr(null);
    setTidyErr(null);
  }, [id, lang]);

  useEffect(() => {
    if (recipe) markSeen(user.uid, id);
  }, [id, user.uid, !!recipe]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    getDoc(doc(db, 'users', user.uid, 'notes', id))
      .then((s) => {
        const txt = (s.data()?.text as string | undefined) ?? '';
        noteLoaded.current = txt;
        setNote(txt);
      })
      .catch(() => setNote(''));
  }, [id, user.uid]);

  const cookedPhotos = useMemo(() => (comments ?? []).flatMap((c) => c.imagePaths ?? []), [comments]);

  if (!recipe && !recipesLoaded && !directHit) return <Spinner />;
  if (!recipe) return <NotFound text={t('recipe.notFound')} />;
  if (recipe.deletedAt && !isAdmin) return <NotFound text={t('recipe.inTrash')} />;

  const choices = availableRecipeLangs(recipe);
  const { choice, text, isOriginal, textLang } = pickRecipeLang(recipe, lang, viewLang);
  const textDir = dirFor(textLang);
  const htmlLang = textLang === 'de' || textLang === 'en' || textLang === 'ar' ? textLang : undefined;
  const base = recipe.servings ?? null;
  const wanted = servings ?? base ?? 0;
  const factor = servingsFactor(base, wanted);
  const isPrivate = recipe.visibility === 'private';
  const canEdit = recipe.addedBy === user.uid || (isAdmin && !isPrivate);
  const unitLang: Lang = htmlLang ?? lang;
  const recipeLocale = intlLocale(unitLang);
  const fav = favoriteIds.has(id);
  const hero = recipe.mainImage ?? cookedPhotos[0] ?? recipe.originalImages[0] ?? null;
  const author = personByUid.get(recipe.addedBy)?.name ?? recipe.addedByName;
  const sourceLabel = recipe.source.name || recipe.source.author || sourceKey(recipe) || '';
  const langName = t(`edit.langs.${recipe.originalLanguage}`);

  const groups = groupIngredients(text.ingredients);

  const needsTidy = looksUnstructured(recipe);

  async function toggleFav() {
    try {
      await setFavorite(user.uid, id, !fav);
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }

  async function runTidy() {
    if (tidyBusy) return;
    setTidyBusy(true);
    setTidyErr(null);
    try {
      const repaired = await call('repairRecipe', { recipeId: id }, { timeout: AI_CALL_TIMEOUT });
      nav(`/r/${id}/edit`, { state: { repaired } });
    } catch (e) {
      const { aiErrorMessage } = await import('../lib/aiErrors');
      setTidyErr(aiErrorMessage(e, t));
    } finally {
      setTidyBusy(false);
    }
  }

  return (
    <article className="page recipe">
      <div className="recipe-hero">
        {hero ? (
          <button className="hero-img" onClick={() => setLightbox({ paths: [hero], i: 0 })} aria-label={text.title}>
            <StorageImage path={hero} alt="" loading="eager" fetchPriority="high" lcpKey={`fkb.lcp:${id}`} onLoad={() => setHeroSettled(true)} />
          </button>
        ) : (
          <div className="hero-img hero-empty" aria-hidden="true">
            <span>{text.title.charAt(0)}</span>
          </div>
        )}
        <div className="hero-actions">
          <button className="icon-btn on-photo" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))} aria-label={t('common.back')}>
            <Icon name="back" className="flip-rtl" />
          </button>
          <span className="grow" />
          <button className={`icon-btn on-photo${fav ? ' is-fav' : ''}`} onClick={toggleFav} aria-pressed={fav} aria-label={fav ? t('recipe.unfavorite') : t('recipe.favorite')}>
            <Icon name="heart" fill={fav ? 'currentColor' : 'none'} />
          </button>
          <button className="icon-btn on-photo" onClick={() => setPicker(true)} aria-label={t('recipe.addToCollection')}>
            <Icon name="folder" />
          </button>
          <Link className="icon-btn on-photo" to={`/r/${id}/edit`} aria-label={t('common.edit')}>
            <Icon name="pen" />
          </Link>
          {canEdit && (
            <button className="icon-btn on-photo" onClick={() => setMenu((v) => !v)} aria-expanded={menu} aria-label={t('recipe.more')}>
              <Icon name="more" />
            </button>
          )}
        </div>
        {menu && canEdit && (
          <div className="menu" role="menu">
            <button role="menuitem" onClick={() => (setMenu(false), mainInput.current?.click())}>
              <Icon name="camera" /> {t('recipe.uploadMain')}
            </button>
            {!recipe.deletedAt && (
              <button role="menuitem" disabled={tidyBusy} onClick={() => (setMenu(false), void runTidy())}>
                <Icon name="sparkles" /> {tidyBusy ? t('recipe.tidyingWithAi') : t('recipe.tidyWithAi')}
              </button>
            )}
            <button role="menuitem" onClick={() => (setMenu(false), setShowHistory(true))}>
              <Icon name="history" /> {t('recipe.history')}
            </button>
            <button
              role="menuitem"
              className="danger"
              onClick={async () => {
                setMenu(false);
                if (!confirm(t('recipe.deleteConfirm'))) return;
                try {
                  await trashRecipe(id, user.uid);
                  toast(t('recipe.deleted'));
                  nav('/', { replace: true });
                } catch (e) {
                  toast(t('common.error', { message: errorMessage(e) }), 'error');
                }
              }}
            >
              <Icon name="trash" /> {t('common.delete')}
            </button>
          </div>
        )}
        <input
          ref={mainInput}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const { uploadDisplayPhoto } = await import('../data/api');
              const path = await uploadDisplayPhoto(`recipes/${id}/main.jpg`, f);
              await updateRecipe(id, { mainImage: `${path}` });
              toast(t('recipe.mainSet'));
            } catch (err) {
              const { uploadErrorMessage } = await import('../lib/image');
              toast(uploadErrorMessage(err, t), 'error');
            }
          }}
        />
      </div>

      <div className="recipe-body">
        <div className="print-brand" aria-hidden="true">
          <span>{t('app.name')}</span>
        </div>
        {recipe.deletedAt && <div className="callout callout-warn no-print">{t('recipe.inTrash')}</div>}
        {isPrivate && (
          <div className="callout callout-private" role="note">
            <Icon name="lock" />
            <div>
              <p>{t('privacy.banner')}</p>
              {recipe.addedBy === user.uid && !recipe.deletedAt && (
                <button type="button" className="btn btn-primary" onClick={() => setSharing(true)}>
                  <Icon name="share" /> {t('privacy.share')}
                </button>
              )}
            </div>
          </div>
        )}
        {canEdit && !recipe.deletedAt && (needsTidy || tidyBusy || tidyErr) ? (
          <div className="callout callout-info translate-now no-print" role="note">
            <Icon name="sparkles" />
            <div>
              <p>{tidyBusy ? t('recipe.tidyingWithAi') : t('recipe.tidyHint')}</p>
              {tidyErr && <p className="form-error">{tidyErr}</p>}
              <button type="button" className="btn btn-soft" disabled={tidyBusy} onClick={() => void runTidy()}>
                <Icon name="sparkles" /> {tidyBusy ? t('recipe.tidyingWithAi') : t('recipe.tidyWithAi')}
              </button>
            </div>
          </div>
        ) : (
          canEdit && !recipe.deletedAt && <TranslateNow recipe={recipe} />
        )}
        {canEdit && <SuggestionsPanel recipe={recipe} items={openSuggestions} focusId={focusSuggestion} />}
        <header className="recipe-head" dir={textDir} lang={htmlLang}>
          <h1 className="recipe-title">{text.title}</h1>
          {text.description && <p className="recipe-desc">{text.description}</p>}
        </header>

        <p className="byline">
          {t('recipe.addedBy', { name: iso(author) })}
          {sourceLabel && (
            <>
              {' · '}
              {recipe.source.url ? (
                <a href={recipe.source.url} target="_blank" rel="noopener noreferrer" dir="auto">
                  {t('recipe.from', { source: iso(sourceLabel) })}
                </a>
              ) : (
                <span dir="auto">{t('recipe.from', { source: iso(sourceLabel) })}</span>
              )}
            </>
          )}
        </p>

        {recipe.labels.length > 0 && (
          <div className="chips">
            {labelsLoaded
              ? recipe.labels.map((l) => (
                  <Link key={l} to={`/?l=${encodeURIComponent(l)}`} className="chip-link">
                    <LabelChip id={l} label={labelById.get(l)} />
                  </Link>
                ))
              : recipe.labels.map((l) => (
                  <span key={l} className="chip chip-placeholder" aria-hidden="true">
                    &nbsp;
                  </span>
                ))}
          </div>
        )}

        <div className="recipe-facts">
          {(recipe.totalMinutes || recipe.prepMinutes || recipe.cookMinutes) && (
            <span className="fact">
              <Icon name="clock" /> {t('common.minutes', { count: recipe.totalMinutes ?? (recipe.prepMinutes ?? 0) + (recipe.cookMinutes ?? 0) })}
            </span>
          )}
          {recipe.cookedCount > 0 && (
            <span className="fact">
              <Icon name="pot" /> {t('recipe.cookedCount', { count: recipe.cookedCount })}
            </span>
          )}
          {wake.supported && (
            <button
              type="button"
              className={`wake-btn${wake.active ? ' is-on' : ''}`}
              aria-pressed={wake.active}
              onClick={() => void wake.toggle()}
            >
              <Icon name="sun" size={17} /> {wake.active ? t('recipe.keepAwakeOn') : t('recipe.keepAwake')}
            </button>
          )}
          <button
            type="button"
            className="print-btn no-print"
            onClick={() => printWithTitle(text.title, t('app.name'))}
          >
            <Icon name="printer" size={17} /> {t('recipe.exportPdf')}
          </button>
          {choices.length > 1 ? (
            <div className="lang-switch compact recipe-lang" role="radiogroup" aria-label={t('settings.language')}>
              <Icon name="translate" size={16} />
              {choices.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  lang={c === 'original' ? undefined : c}
                  aria-checked={choice === c}
                  className={choice === c ? 'is-active' : ''}
                  onClick={() => setViewLang(c)}
                >
                  {c === 'original' ? t('recipe.showOriginal') : c === 'ar' ? 'عربي' : c.toUpperCase()}
                </button>
              ))}
            </div>
          ) : recipe.originalLanguage !== lang ? (
            <span className="fact">
              <Icon name="translate" /> {t('recipe.original', { lang: langName })}
            </span>
          ) : null}
        </div>
        {!isOriginal && <p className="muted small">{t('recipe.translatedFrom', { lang: langName })}</p>}

        <div className="recipe-cols">
          <section className="ingredients" aria-labelledby="ing-h">
            <div className="section-head">
              <h2 id="ing-h">{t('recipe.ingredients')}</h2>
              {base ? (
                <div className="stepper" role="group" aria-label={t('recipe.servings')}>
                  <button onClick={() => setServings(Math.max(1, wanted - 1))} aria-label={t('recipe.fewer')} disabled={wanted <= 1}>
                    <Icon name="minus" />
                  </button>
                  <output aria-live="polite">
                    {wanted} <small>{t('recipe.servings')}</small>
                  </output>
                  <button onClick={() => setServings(wanted + 1)} aria-label={t('recipe.moreServings')}>
                    <Icon name="plus" />
                  </button>
                </div>
              ) : null}
            </div>
            <div dir={textDir} lang={htmlLang}>
              {groups.map((g, gi) => (
                <div key={gi} className="ing-group-block">
                  {g.name && <h3 className="ing-group">{g.name}</h3>}
                  <ul className="ing-list">
                    {g.items.map(([ing, i]) => (
                      <IngredientRow
                        key={i}
                        ing={ing}
                        factor={factor}
                        locale={recipeLocale}
                        unitLang={unitLang}
                        checked={checked.has(`${i}`)}
                        onToggle={() =>
                          setChecked((s) => {
                            const n = new Set(s);
                            if (n.has(`${i}`)) n.delete(`${i}`);
                            else n.add(`${i}`);
                            return n;
                          })
                        }
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <p className="muted small no-print">{t('recipe.checkHint')}</p>
            {(() => {
              const shownNutrition = hasNutrition(recipe.nutrition)
                ? recipe.nutrition
                : calcNutrition?.id === recipe.id && hasNutrition(calcNutrition.value)
                  ? calcNutrition.value
                  : null;
              if (shownNutrition) {
                return (
                  <Suspense fallback={null}>
                    <NutritionView nutrition={shownNutrition} servings={base ? wanted : null} defaultOpen={calcNutrition?.id === recipe.id} />
                  </Suspense>
                );
              }
              const metricText = recipe.text[lang === 'ar' ? 'en' : lang] ?? recipe.text.de ?? recipe.text.en ?? recipe.text.original;
              const hasIngredients = metricText.ingredients.some((i) => i.name.trim());
              if (recipe.deletedAt || !hasIngredients) return null;
              const calculate = async () => {
                if (calcBusy) return;
                setCalcBusy(true);
                setCalcErr(null);
                try {
                  const res = await call(
                    'estimateNutrition',
                    { text: metricText, servings: recipe.servings ?? null, lang, recipeId: recipe.id },
                    { timeout: AI_CALL_TIMEOUT },
                  );
                  setCalcNutrition({
                    id: recipe.id,
                    value: { perServing: res.perServing, source: 'ai', servings: res.servings, confidence: res.confidence, updatedAt: new Date() },
                  });
                } catch (e) {
                  const { aiErrorMessage } = await import('../lib/aiErrors');
                  setCalcErr(aiErrorMessage(e, t));
                } finally {
                  setCalcBusy(false);
                }
              };
              return (
                <div className="nutrition-view nutrition-empty">
                  <div className="nutrition-empty-row">
                    <strong>{t('nutrition.title')}</strong>
                    <button type="button" className="btn btn-soft nutrition-calc-btn" onClick={() => void calculate()} disabled={calcBusy}>
                      <Icon name="refresh" /> {calcBusy ? t('nutrition.calculating') : t('nutrition.calculate')}
                    </button>
                  </div>
                  {calcErr && <p className="form-error small">{calcErr}</p>}
                </div>
              );
            })()}
          </section>

          <section className="steps" aria-labelledby="steps-h">
            <h2 id="steps-h">{t('recipe.steps')}</h2>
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
                <h3>{t('recipe.notes')}</h3>
                <p>{text.notes}</p>
              </aside>
            )}
          </section>
        </div>

        {(recipe.originalAudio?.length ?? 0) > 0 && (
          <section className="recipe-audio" aria-labelledby="audio-h">
            <h2 id="audio-h">
              <Icon name="mic" size={18} /> {t('recipe.originalAudio')}
            </h2>
            <p className="hint">{t('recipe.originalAudioHint')}</p>
            <ul className="voice-clips">
              {recipe.originalAudio!.map((p, i) => (
                <li key={p} className="voice-clip">
                  {recipe.originalAudio!.length > 1 && (
                    <div className="voice-clip-head">
                      <span className="voice-clip-title">
                        <strong>{t('voice.partN', { n: i + 1 })}</strong>
                      </span>
                    </div>
                  )}
                  <StorageAudio path={p} label={t('voice.partN', { n: i + 1 })} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {recipe.originalImages.length > 0 && (
          <section className="no-print" aria-labelledby="orig-h">
            <h2 id="orig-h">{t('recipe.originalPhotos')}</h2>
            <div className="gallery" data-carousel>
              {recipe.originalImages.map((p, i) => (
                <figure key={p} className="cooked">
                  <button className="thumb" onClick={() => setLightbox({ paths: recipe.originalImages, i })} aria-label={`${t('recipe.originalPhotos')} ${i + 1}`}>
                    <StorageImage path={p} alt="" />
                  </button>
                  {canEdit && recipe.mainImage !== p && (
                    <button
                      className="btn btn-link sm"
                      onClick={() =>
                        updateRecipe(id, { mainImage: p })
                          .then(() => toast(t('recipe.mainSet')))
                          .catch((e) => toast(errorMessage(e), 'error'))
                      }
                    >
                      {t('recipe.setAsMain')}
                    </button>
                  )}
                </figure>
              ))}
            </div>
          </section>
        )}

        {cookedPhotos.length > 0 && (
          <section className="no-print" aria-labelledby="cooked-h">
            <h2 id="cooked-h">
              {t('recipe.cookedGallery')} <span className="pill">{recipe.cookedCount || cookedPhotos.length}</span>
            </h2>
            <div className="gallery" data-carousel>
              {cookedPhotos.map((p, i) => (
                <figure key={p} className="cooked">
                  <button className="thumb" onClick={() => setLightbox({ paths: cookedPhotos, i })} aria-label={`${t('recipe.cookedGallery')} ${i + 1}`}>
                    <StorageImage path={p} alt="" />
                  </button>
                  {canEdit && recipe.mainImage !== p && (
                    <button
                      className="btn btn-link sm"
                      onClick={() =>
                        updateRecipe(id, { mainImage: p })
                          .then(() => toast(t('recipe.mainSet')))
                          .catch((e) => toast(errorMessage(e), 'error'))
                      }
                    >
                      {t('recipe.setAsMain')}
                    </button>
                  )}
                </figure>
              ))}
            </div>
          </section>
        )}

        <section className="private-note" aria-labelledby="note-h">
          <h2 id="note-h">{t('recipe.myNote')}</h2>
          <textarea
            rows={2}
            dir="auto"
            value={note ?? ''}
            disabled={note == null}
            placeholder={t('recipe.notePlaceholder')}
            onChange={(e) => setNote(e.target.value)}
            onBlur={async () => {
              if (note == null || note === noteLoaded.current) return;
              try {
                await savePrivateNote(user.uid, id, note);
                noteLoaded.current = note;
                toast(t('recipe.noteSaved'));
              } catch (e) {
                toast(errorMessage(e), 'error');
              }
            }}
          />
        </section>

        {commentsEnabled && (
          <Suspense fallback={null}>
            <Comments recipeId={id} comments={comments} />
          </Suspense>
        )}

        {canEdit && showHistory && (
          <section className="no-print" aria-labelledby="hist-h">
            <h2 id="hist-h">{t('recipe.history')}</h2>
            <Suspense fallback={null}>
              <VersionHistory recipeId={id} />
            </Suspense>
          </section>
        )}
      </div>

      {lightbox && (
        <Suspense fallback={null}>
          <Lightbox paths={lightbox.paths} index={lightbox.i} onClose={() => setLightbox(null)} />
        </Suspense>
      )}
      {picker && (
        <Suspense fallback={null}>
          <CollectionPicker recipeId={id} onClose={() => setPicker(false)} />
        </Suspense>
      )}
      {sharing && (
        <Suspense fallback={null}>
          <SharePrivateDialog recipeId={id} onClose={() => setSharing(false)} />
        </Suspense>
      )}
    </article>
  );
}
