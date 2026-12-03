import { memo } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Lang } from '@shared/types';
import type { RecipeDoc } from '../data/types';
import { useCookbook } from '../data/cookbook';
import { iso, pickText } from '../lib/recipeText';
import { daysAgo, keyLabels, totalMinutes } from '../lib/discover';
import { dishFor } from '../lib/dish';
import { cardImagePath } from '../lib/image';
import { DishArt } from './DishArt';
import { StorageImage } from './StorageImage';
import { labelName } from './LabelChip';
import { Icon } from './Icon';

export type CardLayout = 'grid' | 'list' | 'feature' | 'mini';

/** "Sara, vor 2 Tagen" – who added it and when. */
export function useAddedAgo() {
  const { t } = useTranslation();
  return (recipe: RecipeDoc, name: string, now = new Date()) => {
    const d = daysAgo(recipe.createdAt, now);
    const ago = d === 0 ? t('home.ago.today') : d === 1 ? t('home.ago.yesterday') : t('home.ago.days', { count: d });
    return t('home.addedAgo', { name: iso(name), ago });
  };
}

/** Photo, or – for handwritten / photo-less recipes – a painted dish chosen from labels and title. */
export function RecipeThumb({
  recipe,
  priority = false,
  lcpKey,
}: {
  recipe: RecipeDoc;
  /** Above the fold: load right away (LCP). */
  priority?: boolean;
  lcpKey?: string;
}) {
  const img = cardImagePath(recipe); // small thumb.jpg when available; the recipe page hero keeps mainImage
  if (img) return priority ? <StorageImage path={img} alt="" loading="eager" fetchPriority="high" lcpKey={lcpKey} /> : <StorageImage path={img} alt="" />;
  // every known title (original + translations) – "Hummus", "حمص" and "Hummus with tahini" all count
  const titles = Object.values(recipe.text).map((t) => t?.title ?? '').join(' ');
  const { dish, tone } = dishFor(recipe.labels, titles);
  return <DishArt dish={dish} tone={tone} />;
}

export const RecipeCard = memo(function RecipeCard({
  recipe,
  layout = 'grid',
  unseen = false,
  addedBy,
  priority = false,
  lcpKey,
}: {
  recipe: RecipeDoc;
  layout?: CardLayout;
  unseen?: boolean;
  addedBy?: string;
  /** First cards on screen: photo loads eagerly with high priority. */
  priority?: boolean;
  lcpKey?: string;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { labelById, favoriteIds } = useCookbook();
  const { text, isOriginal } = pickText(recipe, lang);
  const title = text.title || recipe.text.original.title;
  const titleLang = isOriginal ? (recipe.originalLanguage === 'other' ? undefined : recipe.originalLanguage) : lang;
  const total = totalMinutes(recipe);
  const fav = favoriteIds.has(recipe.id);
  const tags = layout === 'mini' ? [] : keyLabels(recipe.labels, labelById, 2);

  return (
    <Link to={`/r/${recipe.id}`} className={`recipe-card layout-${layout}${unseen ? ' is-unseen' : ''}`}>
      <div className="recipe-card-img">
        <RecipeThumb recipe={recipe} priority={priority} lcpKey={lcpKey} />
        {unseen && <span className="badge-new">{t('home.newBadge')}</span>}
        {recipe.visibility === 'private' && (
          <span className="badge-private">
            <Icon name="lock" size={15} />
            <span>{t('privacy.badge')}</span>
          </span>
        )}
        {fav && (
          <span className="recipe-card-fav">
            <Icon name="heart" size={16} fill="currentColor" />
            <span className="sr-only">{t('recipe.favorite')}</span>
          </span>
        )}
      </div>
      <div className="recipe-card-body">
        <h3 dir="auto" lang={titleLang}>
          {title}
        </h3>
        {addedBy && <p className="recipe-card-by">{addedBy}</p>}
        {tags.length > 0 && (
          <p className="recipe-card-tags">
            {tags.map((id) => (
              <span key={id} className={`tag cat-${labelById.get(id)?.category ?? 'other'}`}>
                {labelName(labelById.get(id), id, lang)}
              </span>
            ))}
          </p>
        )}
        {(total || recipe.cookedCount > 0) && (
          <p className="recipe-card-meta">
            {total ? (
              <span>
                <Icon name="clock" size={15} /> {t('common.minutes', { count: total })}
              </span>
            ) : null}
            {recipe.cookedCount > 0 && (
              <span className="cooked">
                <Icon name="pot" size={15} /> {t('home.cooked', { count: recipe.cookedCount })}
              </span>
            )}
          </p>
        )}
      </div>
    </Link>
  );
});
