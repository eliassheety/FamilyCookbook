import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Lang } from '@shared/types';
import type { RecipeDoc } from '../data/types';
import { useCookbook } from '../data/cookbook';
import { displayTitle } from '../lib/recipeText';
import { StorageImage } from './StorageImage';
import { labelName } from './LabelChip';
import { Icon } from './Icon';

export function RecipeCard({ recipe, layout = 'grid' }: { recipe: RecipeDoc; layout?: 'grid' | 'list' }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { labelById, favoriteIds } = useCookbook();
  const title = displayTitle(recipe, lang);
  const img = recipe.mainImage ?? recipe.originalImages?.[0] ?? null;
  const total = recipe.totalMinutes ?? ((recipe.prepMinutes ?? 0) + (recipe.cookMinutes ?? 0) || null);
  return (
    <Link to={`/r/${recipe.id}`} className={`recipe-card layout-${layout}`}>
      <div className="recipe-card-img">
        {img ? <StorageImage path={img} alt="" /> : <span className="recipe-card-initial" aria-hidden="true">{title.trim().charAt(0)}</span>}
        {favoriteIds.has(recipe.id) && (
          <span className="recipe-card-fav" aria-label={t('recipe.favorite')}>
            <Icon name="heart" size={18} fill="currentColor" />
          </span>
        )}
      </div>
      <div className="recipe-card-body">
        <h3 dir="auto">{title}</h3>
        <p className="recipe-card-meta">
          {recipe.labels.slice(0, 2).map((id) => (
            <span key={id}>{labelName(labelById.get(id), id, lang)}</span>
          ))}
          {total ? <span>{t('common.minutes', { count: total })}</span> : null}
          {recipe.cookedCount > 0 && <span className="cooked">{t('home.cooked', { count: recipe.cookedCount })}</span>}
        </p>
      </div>
    </Link>
  );
}
