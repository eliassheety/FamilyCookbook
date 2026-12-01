import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import type { Lang } from '@shared/types';
import { db } from '../firebase';
import { updateRecipe } from '../data/api';
import { tsToDate, type VersionDoc } from '../data/types';
import { useCookbook } from '../data/cookbook';
import { intlLocale } from '../i18n';
import { Spinner, errorMessage } from './States';
import { useToast } from './Toast';

export function VersionHistory({ recipeId }: { recipeId: string }) {
  const { t, i18n } = useTranslation();
  const { personByUid } = useCookbook();
  const toast = useToast();
  const [versions, setVersions] = useState<VersionDoc[] | null>(null);
  useEffect(() => {
    getDocs(query(collection(db, 'recipes', recipeId, 'versions'), orderBy('createdAt', 'desc'), limit(30)))
      .then((s) => setVersions(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VersionDoc, 'id'>) }))))
      .catch(() => setVersions([]));
  }, [recipeId]);

  if (!versions) return <Spinner />;
  if (!versions.length) return <p className="muted">{t('recipe.historyEmpty')}</p>;
  const fmt = new Intl.DateTimeFormat(intlLocale(i18n.language as Lang), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <ol className="version-list">
      {versions.map((v) => {
        const d = tsToDate(v.createdAt);
        return (
          <li key={v.id}>
            <div>
              <strong dir="auto">{v.snapshot.text.original.title}</strong>
              <small>
                {t('recipe.versionBy', { v: v.snapshot.version, name: personByUid.get(v.changedBy)?.name ?? v.changedBy })}
                {d ? ` · ${fmt.format(d)}` : ''}
              </small>
            </div>
            <button
              className="btn btn-soft"
              onClick={async () => {
                if (!confirm(t('recipe.restoreConfirm'))) return;
                const s = v.snapshot;
                try {
                  await updateRecipe(recipeId, {
                    originalLanguage: s.originalLanguage, text: s.text, servings: s.servings ?? null, prepMinutes: s.prepMinutes ?? null,
                    cookMinutes: s.cookMinutes ?? null, totalMinutes: s.totalMinutes ?? null, labels: s.labels, removedLabels: s.removedLabels,
                    manualLabels: s.manualLabels, source: s.source, flags: s.flags ?? [], mainImage: s.mainImage ?? null, nutrition: s.nutrition ?? null,
                  });
                  toast(t('recipe.restored'));
                } catch (e) {
                  toast(errorMessage(e), 'error');
                }
              }}
            >
              {t('common.restore')}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
