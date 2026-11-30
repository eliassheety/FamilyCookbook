import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { collection, doc, getDoc, onSnapshot, query, where } from 'firebase/firestore';
import type { Ingredient, Lang } from '@shared/types';
import { db } from '../firebase';
import { useCookbook } from '../data/cookbook';
import { useMemberSession } from '../data/session';
import { savePrivateNote, setFavorite, trashRecipe, updateRecipe, uploadDisplayPhoto } from '../data/api';
import { dirFor, iso, pickText } from '../lib/recipeText';
import { sourceKey } from '../lib/filter';
import { formatAmount, scaleAmount, servingsFactor } from '../lib/scale';
import { intlLocale } from '../i18n';
import { StorageImage } from '../components/StorageImage';
import { Lightbox } from '../components/Lightbox';
import { LabelChip } from '../components/LabelChip';
import { markSeen } from '../lib/seen';
import { Comments, useComments } from '../components/Comments';
import { CollectionPicker } from '../components/CollectionPicker';
import { VersionHistory } from '../components/VersionHistory';
import { Icon } from '../components/Icon';
import { NotFound, Spinner, errorMessage } from '../components/States';
import { useToast } from '../components/Toast';
import { SuggestionCard } from '../components/SuggestionCard';
import type { RecipeDoc, SuggestionDoc } from '../data/types';

function unitLabel(unit: string | null, t: (k: string) => string): string {
  if (!unit) return '';
  const known = ['g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'pc', 'pinch', 'cup'];
  return known.includes(unit) ? t(`units.${unit}`) : unit;
}

function IngredientRow({ ing, factor, locale, checked, onToggle, t }: { ing: Ingredient; factor: number; locale: string; checked: boolean; onToggle: () => void; t: (k: string) => string }) {
  const amt = formatAmount(scaleAmount(ing.amount, factor), ing.unit, locale);
  return (
    <li className={`ing${checked ? ' is-checked' : ''}`}>
      <button type="button" onClick={onToggle} aria-pressed={checked}>
        <span className="ing-qty">
          {amt} {amt && unitLabel(ing.unit, t)}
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
        <ul className="admin-list">
          {items.map((s) => (
            <SuggestionCard key={s.id} s={s} recipe={recipe} showRecipeLink={false} highlight={s.id === focusId} />
          ))}
        </ul>
      )}
    </section>
  );
}

export default function RecipeView() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const locale = intlLocale(lang);
  const nav = useNavigate();
  const toast = useToast();
  const { recipeById, recipesLoaded, labelById, favoriteIds, personByUid } = useCookbook();
  const { user, isAdmin } = useMemberSession();
  const recipe = recipeById.get(id);
  const comments = useComments(id);
  const [params] = useSearchParams();
  const focusSuggestion = params.get('suggestion');
  const mayDecide = !!recipe && (recipe.addedBy === user.uid || isAdmin);
  const openSuggestions = useOpenSuggestions(id, mayDecide);

  const [showOriginal, setShowOriginal] = useState(false);
  const [servings, setServings] = useState<number | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [lightbox, setLightbox] = useState<{ paths: string[]; i: number } | null>(null);
  const [picker, setPicker] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [menu, setMenu] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const noteLoaded = useRef('');
  const mainInput = useRef<HTMLInputElement>(null);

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

  if (!recipesLoaded) return <Spinner />;
  if (!recipe) return <NotFound text={t('recipe.notFound')} />;
  if (recipe.deletedAt && !isAdmin) return <NotFound text={t('recipe.inTrash')} />;

  const { text, isOriginal } = pickText(recipe, lang, showOriginal);
  const hasTranslation = !!recipe.text[lang]?.title && recipe.originalLanguage !== lang;
  const textDir = isOriginal ? dirFor(recipe.originalLanguage) : dirFor(lang);
  const base = recipe.servings ?? null;
  const wanted = servings ?? base ?? 0;
  const factor = servingsFactor(base, wanted);
  const canEdit = recipe.addedBy === user.uid || isAdmin;
  const fav = favoriteIds.has(id);
  const hero = recipe.mainImage ?? cookedPhotos[0] ?? recipe.originalImages[0] ?? null;
  const author = personByUid.get(recipe.addedBy)?.name ?? recipe.addedByName;
  const sourceLabel = recipe.source.name || recipe.source.author || sourceKey(recipe) || '';
  const langName = t(`edit.langs.${recipe.originalLanguage}`);

  // Ingredient groups keep their order of first appearance.
  const groups: { name?: string; items: [Ingredient, number][] }[] = [];
  text.ingredients.forEach((ing, i) => {
    const g = groups.find((x) => x.name === ing.group);
    if (g) g.items.push([ing, i]);
    else groups.push({ name: ing.group, items: [[ing, i]] });
  });

  async function toggleFav() {
    try {
      await setFavorite(user.uid, id, !fav);
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }

  return (
    <article className="page recipe">
      <div className="recipe-hero">
        {hero ? (
          <button className="hero-img" onClick={() => setLightbox({ paths: [hero], i: 0 })} aria-label={text.title}>
            <StorageImage path={hero} alt="" loading="eager" fetchPriority="high" />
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
              const path = await uploadDisplayPhoto(`recipes/${id}/main.jpg`, f);
              await updateRecipe(id, { mainImage: `${path}` });
              toast(t('recipe.mainSet'));
            } catch (err) {
              toast(errorMessage(err), 'error');
            }
          }}
        />
      </div>

      <div className="recipe-body">
        {recipe.deletedAt && <div className="callout callout-warn">{t('recipe.inTrash')}</div>}
        {canEdit && <SuggestionsPanel recipe={recipe} items={openSuggestions} focusId={focusSuggestion} />}
        <header className="recipe-head" dir={textDir} lang={isOriginal ? (recipe.originalLanguage === 'other' ? undefined : recipe.originalLanguage) : lang}>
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
            {recipe.labels.map((l) => (
              <Link key={l} to={`/?l=${encodeURIComponent(l)}`} className="chip-link">
                <LabelChip id={l} label={labelById.get(l)} />
              </Link>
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
          {hasTranslation ? (
            <button className={`btn btn-soft lang-toggle${isOriginal ? ' is-on' : ''}`} onClick={() => setShowOriginal((v) => !v)} aria-pressed={isOriginal}>
              <Icon name="translate" />
              {isOriginal ? t('recipe.showTranslation') : t('recipe.original', { lang: langName })}
            </button>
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
            <div dir={textDir}>
              {groups.map((g, gi) => (
                <div key={gi}>
                  {g.name && <h3 className="ing-group">{g.name}</h3>}
                  <ul className="ing-list">
                    {g.items.map(([ing, i]) => (
                      <IngredientRow
                        key={i}
                        ing={ing}
                        factor={factor}
                        locale={locale}
                        t={t}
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
            <p className="muted small">{t('recipe.checkHint')}</p>
          </section>

          <section className="steps" aria-labelledby="steps-h">
            <h2 id="steps-h">{t('recipe.steps')}</h2>
            <ol className="step-list" dir={textDir}>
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
              <aside className="recipe-notes" dir={textDir}>
                <h3>{t('recipe.notes')}</h3>
                <p>{text.notes}</p>
              </aside>
            )}
          </section>
        </div>

        {recipe.originalImages.length > 0 && (
          <section aria-labelledby="orig-h">
            <h2 id="orig-h">{t('recipe.originalPhotos')}</h2>
            <div className="gallery" data-carousel>
              {recipe.originalImages.map((p, i) => (
                <button key={p} className="thumb" onClick={() => setLightbox({ paths: recipe.originalImages, i })} aria-label={`${t('recipe.originalPhotos')} ${i + 1}`}>
                  <StorageImage path={p} alt="" />
                </button>
              ))}
            </div>
          </section>
        )}

        {cookedPhotos.length > 0 && (
          <section aria-labelledby="cooked-h">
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

        <Comments recipeId={id} comments={comments} />

        {canEdit && showHistory && (
          <section aria-labelledby="hist-h">
            <h2 id="hist-h">{t('recipe.history')}</h2>
            <VersionHistory recipeId={id} />
          </section>
        )}
      </div>

      {lightbox && <Lightbox paths={lightbox.paths} index={lightbox.i} onClose={() => setLightbox(null)} />}
      {picker && <CollectionPicker recipeId={id} onClose={() => setPicker(false)} />}
    </article>
  );
}
