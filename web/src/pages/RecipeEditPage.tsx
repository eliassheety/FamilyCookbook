import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useCookbook } from '../data/cookbook';
import { useMemberSession } from '../data/session';
import { createSuggestion, publishRecipe, updateRecipe, type EditableRecipe } from '../data/api';
import type { RecipeDoc } from '../data/types';
import { iso } from '../lib/recipeText';
import { PageHeader } from '../components/Layout';
import { RecipeEditor } from '../components/RecipeEditor';
import { NotFound, Spinner } from '../components/States';
import { useToast } from '../components/Toast';

export function toEditable(r: RecipeDoc): EditableRecipe {
  return {
    originalLanguage: r.originalLanguage,
    text: structuredClone(r.text),
    servings: r.servings ?? null,
    prepMinutes: r.prepMinutes ?? null,
    cookMinutes: r.cookMinutes ?? null,
    totalMinutes: r.totalMinutes ?? null,
    labels: r.labels ?? [],
    removedLabels: r.removedLabels ?? [],
    manualLabels: r.manualLabels ?? [],
    source: { ...r.source },
    flags: r.flags ?? [],
    nutrition: r.nutrition ?? null,
  };
}

export default function RecipeEditPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const { recipeById, recipesLoaded, personByUid } = useCookbook();
  const { user, isAdmin, displayName } = useMemberSession();
  const nav = useNavigate();
  const toast = useToast();
  const recipe = recipeById.get(id);

  if (!recipesLoaded) return <Spinner />;
  if (!recipe || recipe.deletedAt) return <NotFound text={t('recipe.notFound')} />;

  const isOwnPrivate = recipe.visibility === 'private' && recipe.addedBy === user.uid;
  const canEdit = recipe.addedBy === user.uid || (isAdmin && recipe.visibility !== 'private');
  const authorName = personByUid.get(recipe.addedBy)?.name ?? recipe.addedByName;

  return (
    <div className="page page-wide">
      <PageHeader title={t('edit.editTitle')} back />
      <RecipeEditor
        initial={toEditable(recipe)}
        mode={canEdit ? 'direct' : 'suggest'}
        authorName={authorName}
        sourcePhotos={recipe.originalImages}
        visibility={isOwnPrivate ? 'private' : undefined}
        onSave={async (data, message, visibility) => {
          if (canEdit) {
            await updateRecipe(id, data);
            if (isOwnPrivate && visibility === 'family') {
              await publishRecipe(id);
              toast(t('privacy.shared'));
            } else toast(t('edit.saved'));
          } else {
            const { text, servings, prepMinutes, cookMinutes, totalMinutes, labels, source } = data;
            await createSuggestion({
              recipeId: id,
              suggestedBy: user.uid,
              suggestedByName: displayName,
              proposed: { text, servings, prepMinutes, cookMinutes, totalMinutes, labels, source },
              baseVersion: recipe.version ?? 1,
              message,
            });
            toast(t('edit.suggested', { name: iso(authorName) }));
          }
          nav(`/r/${id}`, { replace: true });
        }}
      />
    </div>
  );
}
