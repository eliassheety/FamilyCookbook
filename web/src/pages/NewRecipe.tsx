import { useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Lang, Visibility } from '@shared/types';
import { aiErrorMessage } from '../lib/aiErrors';
import { useMemberSession } from '../data/session';
import { autoTranslateRecipe, createRecipe } from '../data/api';
import { emptyText } from '../lib/recipeText';
import { PageHeader } from '../components/Layout';
import { RecipeEditor } from '../components/RecipeEditor';
import { useToast } from '../components/Toast';

export default function NewRecipe() {
  const { t, i18n } = useTranslation();
  const { user, displayName } = useMemberSession();
  const nav = useNavigate();
  const toast = useToast();
  const state = (useLocation().state ?? {}) as { sourceName?: string; name?: string; visibility?: Visibility };
  const text = emptyText();
  if (state.name?.trim()) text.title = state.name.trim();
  text.ingredients = [{ amount: null, unit: null, name: '' }];
  text.steps = [''];
  return (
    <div className="page page-wide">
      <PageHeader title={t('import.tabManual')} back />
      <RecipeEditor
        initial={{
          originalLanguage: i18n.language as Lang,
          text: { original: text },
          servings: 4,
          prepMinutes: null,
          cookMinutes: null,
          totalMinutes: null,
          labels: [],
          removedLabels: [],
          manualLabels: [],
          source: { type: 'manual', name: state.sourceName?.trim() || undefined },
          flags: [],
        }}
        mode="new"
        visibility={state.visibility ?? 'family'}
        onSave={async (data, _message, visibility) => {
          const id = await createRecipe({ data, uid: user.uid, name: displayName, originalImages: [], visibility });
          toast(t('edit.saved'));
          // Non-blocking: fill in missing translations in the background. On failure the recipe page offers "Translate now".
          autoTranslateRecipe(id, data).catch((e) => toast(t('edit.translateFailed', { reason: aiErrorMessage(e, t) }), 'error'));
          nav(`/r/${id}`, { replace: true });
        }}
      />
    </div>
  );
}
