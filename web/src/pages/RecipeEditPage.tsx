import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { ExtractedRecipe } from '@shared/types';
import { useCookbook } from '../data/cookbook';
import { useMemberSession } from '../data/session';
import { createSuggestion, publishRecipe, updateRecipe, uploadRecipeAudio, type EditableRecipe } from '../data/api';
import { deleteStorageFile } from '../firebase';
import type { RecipeDoc } from '../data/types';
import { iso } from '../lib/recipeText';
import { applyRepairedToEditable } from '../lib/repair';
import { PageHeader } from '../components/Layout';
import { RecipeEditor } from '../components/RecipeEditor';
import { RecipeAudioEditor, type PendingAudioClip } from '../components/RecipeAudioEditor';
import { Icon } from '../components/Icon';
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
  const locState = (useLocation().state ?? {}) as { repaired?: ExtractedRecipe & { warnings?: string[] } };
  const recipe = recipeById.get(id);

  const [removedAudio, setRemovedAudio] = useState<string[]>([]);
  const [pendingAudio, setPendingAudio] = useState<PendingAudioClip[]>([]);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [usePhotoAsMain, setUsePhotoAsMain] = useState(true);
  const pendingRef = useRef<PendingAudioClip[]>([]);
  useEffect(() => {
    pendingRef.current = pendingAudio;
  }, [pendingAudio]);
  useEffect(() => {
    return () => {
      for (const c of pendingRef.current) URL.revokeObjectURL(c.url);
    };
  }, []);

  if (!recipesLoaded) return <Spinner />;
  if (!recipe || recipe.deletedAt) return <NotFound text={t('recipe.notFound')} />;

  const isOwnPrivate = recipe.visibility === 'private' && recipe.addedBy === user.uid;
  const canEdit = recipe.addedBy === user.uid || (isAdmin && recipe.visibility !== 'private');
  const authorName = personByUid.get(recipe.addedBy)?.name ?? recipe.addedByName;
  const existingAudio = (recipe.originalAudio ?? []).filter((p) => !removedAudio.includes(p));
  const repaired = canEdit ? locState.repaired : undefined;
  const canPromotePhoto = Boolean(repaired && !recipe.mainImage && recipe.originalImages.length > 0);
  const initialData = repaired ? applyRepairedToEditable(recipe, repaired) : toEditable(recipe);

  return (
    <div className="page page-wide">
      <PageHeader title={t('edit.editTitle')} back />
      <RecipeEditor
        key={repaired ? 'repaired' : 'live'}
        initial={initialData}
        mode={canEdit ? 'direct' : 'suggest'}
        authorName={authorName}
        sourcePhotos={recipe.originalImages}
        warnings={repaired?.warnings ?? []}
        visibility={isOwnPrivate ? 'private' : undefined}
        header={
          repaired ? (
            <div className="callout callout-info" role="status">
              <Icon name="sparkles" />
              <div>
                <p>{t('recipe.tidyBanner')}</p>
                {canPromotePhoto && (
                  <label className="check-row tidy-photo-opt">
                    <input type="checkbox" checked={usePhotoAsMain} onChange={(e) => setUsePhotoAsMain(e.target.checked)} />
                    <span>{t('recipe.tidyUsePhoto')}</span>
                  </label>
                )}
              </div>
            </div>
          ) : undefined
        }
        extraSection={
          canEdit ? (
            <RecipeAudioEditor
              existingPaths={existingAudio}
              pendingClips={pendingAudio}
              onRemoveExisting={(p) => setRemovedAudio((prev) => (prev.includes(p) ? prev : [...prev, p]))}
              onAddPending={(clip) => setPendingAudio((prev) => [...prev, clip])}
              onRemovePending={(clipId) =>
                setPendingAudio((prev) => {
                  const target = prev.find((c) => c.id === clipId);
                  if (target) URL.revokeObjectURL(target.url);
                  return prev.filter((c) => c.id !== clipId);
                })
              }
              onRecordingStateChange={setIsRecordingAudio}
            />
          ) : undefined
        }
        onSave={async (data, message, visibility) => {
          if (canEdit) {
            if (isRecordingAudio) throw new Error(t('voice.finishFirst'));
            const audioChanged = removedAudio.length > 0 || pendingAudio.length > 0;
            let nextAudio: string[] | undefined;
            if (audioChanged) {
              const uploaded: string[] = [];
              for (const clip of pendingAudio) uploaded.push(await uploadRecipeAudio(id, clip.blob));
              nextAudio = [...existingAudio, ...uploaded];
            }
            const patch: Parameters<typeof updateRecipe>[1] = {
              ...data,
              ...(nextAudio !== undefined ? { originalAudio: nextAudio } : {}),
              ...(canPromotePhoto && usePhotoAsMain ? { mainImage: recipe.originalImages[0] } : {}),
            };
            await updateRecipe(id, patch);
            if (removedAudio.length) {
              // Best-effort client cleanup (onRecipeUpdated also removes deleted recipe audio files).
              await Promise.all(removedAudio.map((p) => deleteStorageFile(p).catch(() => undefined)));
            }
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
