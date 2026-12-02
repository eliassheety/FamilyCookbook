import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMemberSession } from '../data/session';
import { PRIVATE_COLLECTION_ID, privateRecipesOf, useCollections } from '../data/collections';
import { useCookbook } from '../data/cookbook';
import { createCollection } from '../data/api';
import type { CollectionDoc, RecipeDoc } from '../data/types';
import { PageHeader } from '../components/Layout';
import { Spinner, errorMessage } from '../components/States';
import { StorageImage } from '../components/StorageImage';
import { Icon } from '../components/Icon';
import { cardImagePath } from '../lib/image';
import { useToast } from '../components/Toast';

function coverPaths(items: RecipeDoc[]): string[] {
  return items
    .map((r) => cardImagePath(r) ?? r.originalImages[0])
    .filter(Boolean)
    .slice(0, 3) as string[];
}

function CollectionTile({ c, owner }: { c: CollectionDoc; owner?: string }) {
  const { t } = useTranslation();
  const { recipeById } = useCookbook();
  const visible = c.recipeIds.map((id) => recipeById.get(id)).filter((r): r is NonNullable<typeof r> => !!r && !r.deletedAt);
  const covers = coverPaths(visible);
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

/** Preexisting personal cookbook that automatically gathers all recipes only visible to the current user. */
function PrivateCollectionTile({ items }: { items: RecipeDoc[] }) {
  const { t } = useTranslation();
  const covers = coverPaths(items);
  return (
    <Link to={`/c/${PRIVATE_COLLECTION_ID}`} className="collection-tile collection-tile-private">
      <div className="collection-covers" aria-hidden="true">
        {covers.length ? covers.map((p) => <StorageImage key={p} path={p} alt="" />) : <Icon name="lock" size={38} />}
      </div>
      <div>
        <h3 className="collection-title-private">
          <Icon name="lock" size={16} />
          <span>{t('collections.privateTitle')}</span>
        </h3>
        <small>
          {t('collections.recipes', { count: items.length })} · {t('collections.onlyYou')}
        </small>
      </div>
    </Link>
  );
}

export default function Collections() {
  const { t } = useTranslation();
  const { user } = useMemberSession();
  const { recipes, personByUid } = useCookbook();
  const { mine, shared } = useCollections(user.uid);
  const [name, setName] = useState('');
  const toast = useToast();
  const privateItems = useMemo(() => privateRecipesOf(recipes, user.uid), [recipes, user.uid]);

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
          <div className="collection-grid">
            <PrivateCollectionTile items={privateItems} />
            {mine.map((c) => (
              <CollectionTile key={c.id} c={c} />
            ))}
          </div>
          {mine.length === 0 && <p className="hint collections-custom-hint">{t('collections.emptyBody')}</p>}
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
