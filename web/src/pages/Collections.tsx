import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMemberSession } from '../data/session';
import { useCollections } from '../data/collections';
import { useCookbook } from '../data/cookbook';
import { createCollection } from '../data/api';
import type { CollectionDoc } from '../data/types';
import { PageHeader } from '../components/Layout';
import { Empty, Spinner, errorMessage } from '../components/States';
import { StorageImage } from '../components/StorageImage';
import { Icon } from '../components/Icon';
import { cardImagePath } from '../lib/image';
import { useToast } from '../components/Toast';

function CollectionTile({ c, owner }: { c: CollectionDoc; owner?: string }) {
  const { t } = useTranslation();
  const { recipeById } = useCookbook();
  const visible = c.recipeIds.map((id) => recipeById.get(id)).filter((r): r is NonNullable<typeof r> => !!r && !r.deletedAt);
  const covers = visible
    .map((r) => cardImagePath(r) ?? r.originalImages[0])
    .filter(Boolean)
    .slice(0, 3) as string[];
  return (
    <Link to={`/c/${c.id}`} className="collection-tile">
      <div className="collection-covers" aria-hidden="true">
        {covers.length ? covers.map((p) => <StorageImage key={p} path={p} alt="" />) : <Icon name="book" size={40} />}
      </div>
      <div>
        <h3 dir="auto">{c.name}</h3>
        <small>
          {t('collections.recipes', { count: visible.length })}
          {owner ? ` · ${t('collections.by', { name: owner })}` : c.sharedWith.length ? ` · ${t('collections.sharedWith')} ${c.sharedWith.length}` : ''}
        </small>
      </div>
    </Link>
  );
}

export default function Collections() {
  const { t } = useTranslation();
  const { user } = useMemberSession();
  const { personByUid } = useCookbook();
  const { mine, shared } = useCollections(user.uid);
  const [name, setName] = useState('');
  const toast = useToast();

  return (
    <div className="page">
      <PageHeader title={t('collections.title')} />
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          try {
            await createCollection(user.uid, name.trim());
            setName('');
          } catch (err) {
            toast(errorMessage(err), 'error');
          }
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('collections.namePlaceholder')} aria-label={t('collections.create')} dir="auto" />
        <button className="btn btn-primary" disabled={!name.trim()}>
          <Icon name="plus" /> {t('collections.create')}
        </button>
      </form>

      {!mine ? (
        <Spinner />
      ) : (
        <>
          <h2 className="section-title">{t('collections.mine')}</h2>
          {mine.length === 0 ? (
            <Empty title={t('collections.empty')} body={t('collections.emptyBody')} />
          ) : (
            <div className="collection-grid">
              {mine.map((c) => (
                <CollectionTile key={c.id} c={c} />
              ))}
            </div>
          )}
          {shared && shared.length > 0 && (
            <>
              <h2 className="section-title">{t('collections.shared')}</h2>
              <div className="collection-grid">
                {shared.map((c) => (
                  <CollectionTile key={c.id} c={c} owner={personByUid.get(c.ownerUid)?.name ?? ''} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
