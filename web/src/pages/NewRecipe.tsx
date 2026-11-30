import { useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { Lang } from '@shared/types';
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
  const state = (useLocation().state ?? {}) as { sourceName?: string };
  const text = emptyText();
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
        onSave={async (data) => {
          const id = await createRecipe({ data, uid: user.uid, name: displayName, originalImages: [] });
          toast(t('edit.saved'));
          // Non-blocking: fill in missing translations in the background.
          autoTranslateRecipe(id, data).catch(() => toast(t('edit.translateFailed'), 'error'));
          nav(`/r/${id}`, { replace: true });
        }}
      />
    </div>
  );
}
