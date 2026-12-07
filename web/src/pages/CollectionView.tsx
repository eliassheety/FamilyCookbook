import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import type { Lang } from '@shared/types';
import { db } from '../firebase';
import { useMemberSession } from '../data/session';
import { useCookbook } from '../data/cookbook';
import { PRIVATE_COLLECTION_ID, privateRecipesOf } from '../data/collections';
import { setCollectionMembership } from '../data/api';
import type { CollectionDoc } from '../data/types';
import { filterRecipes } from '../lib/filter';
import { displayTitle } from '../lib/recipeText';
import { PageHeader } from '../components/Layout';
import { RecipeCard } from '../components/RecipeCard';
import { Modal } from '../components/Modal';
import { Empty, NotFound, Spinner, errorMessage } from '../components/States';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';

export default function CollectionView() {
  const { id = '' } = useParams();
  const isPrivateBook = id === PRIVATE_COLLECTION_ID;
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { user } = useMemberSession();
  const { recipes, recipesLoaded, recipeById, people } = useCookbook();
  const nav = useNavigate();
  const toast = useToast();
  const [c, setC] = useState<CollectionDoc | null | undefined>(undefined);
  const [modal, setModal] = useState<'add' | 'share' | 'rename' | null>(null);
  const [q, setQ] = useState('');
  const [name, setName] = useState('');

  useEffect(() => {
    if (isPrivateBook) return;
    return onSnapshot(doc(db, 'collections', id), (s) => setC(s.exists() ? ({ id: s.id, ...s.data() } as CollectionDoc) : null), () => setC(null));
  }, [id, isPrivateBook]);
  const privateItems = useMemo(() => (isPrivateBook ? privateRecipesOf(recipes, user.uid) : []), [isPrivateBook, recipes, user.uid]);
  const candidates = useMemo(() => (isPrivateBook ? [] : filterRecipes(recipes, { query: q, labels: [] }).slice(0, 60)), [isPrivateBook, recipes, q]);

  if (isPrivateBook) {
    if (!recipesLoaded) return <Spinner />;
    return (
      <div className="page">
        <PageHeader title={t('collections.privateTitle')} back />
        <div className="callout callout-private private-cookbook-callout">
          <Icon name="lock" />
          <div>
            <p>{t('collections.privateBanner')}</p>
            <Link to="/import?private=1" className="btn btn-soft">
              <Icon name="plus" /> {t('collections.addPrivate')}
            </Link>
          </div>
        </div>
        {privateItems.length === 0 ? (
          <Empty title={t('collections.privateEmpty')} body={t('collections.privateEmptyBody')} />
        ) : (
          <>
            <div className="btn-row collection-actions">
              <Link to={`/c/${PRIVATE_COLLECTION_ID}/print`} className="btn btn-soft">
                <Icon name="printer" /> {t('collections.exportPdf')}
              </Link>
            </div>
            <div className="recipe-list">
              {privateItems.map((r) => (
                <div key={r.id} className="collection-item">
                  <RecipeCard recipe={r} layout="list" />
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  if (c === undefined) return <Spinner />;
  if (c === null) return <NotFound text={t('collections.notFound')} />;
  const own = c.ownerUid === user.uid;
  const items = c.recipeIds.map((rid) => recipeById.get(rid)).filter((r) => r && !r.deletedAt) as NonNullable<ReturnType<typeof recipeById.get>>[];
  const ref = doc(db, 'collections', id);
  const run = (p: Promise<unknown>) => p.catch((e) => toast(errorMessage(e), 'error'));

  return (
    <div className="page">
      <PageHeader title={c.name} back>
        {own && (
          <>
            <button className="icon-btn" onClick={() => (setName(c.name), setModal('rename'))} aria-label={t('common.rename')}>
              <Icon name="pen" />
            </button>
            <button className="icon-btn" onClick={() => setModal('share')} aria-label={t('collections.share')}>
              <Icon name="users" />
            </button>
            <button
              className="icon-btn danger"
              aria-label={t('common.delete')}
              onClick={async () => {
                if (!confirm(t('collections.deleteConfirm'))) return;
                await run(deleteDoc(ref));
                nav('/c', { replace: true });
              }}
            >
              <Icon name="trash" />
            </button>
          </>
        )}
      </PageHeader>

      {(own || items.length > 0) && (
        <div className="btn-row collection-actions">
          {own && (
            <button className="btn btn-soft" onClick={() => setModal('add')}>
              <Icon name="plus" /> {t('collections.addRecipes')}
            </button>
          )}
          {items.length > 0 && (
            <Link to={`/c/${id}/print`} className="btn btn-soft">
              <Icon name="printer" /> {t('collections.exportPdf')}
            </Link>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <Empty title={t('collections.emptyCollection')} />
      ) : (
        <div className="recipe-list">
          {items.map((r) => (
            <div key={r.id} className="collection-item">
              <RecipeCard recipe={r} layout="list" />
              {own && (
                <button className="icon-btn danger" onClick={() => run(setCollectionMembership(id, r.id, false))} aria-label={t('common.remove')}>
                  <Icon name="close" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {modal === 'add' && (
        <Modal title={t('collections.addRecipes')} onClose={() => setModal(null)}>
          <div className="search">
            <Icon name="search" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('home.searchPlaceholder')} aria-label={t('common.search')} />
          </div>
          <ul className="check-list">
            {candidates.map((r) => {
              const on = c.recipeIds.includes(r.id);
              return (
                <li key={r.id}>
                  <label className="check-row">
                    <input type="checkbox" checked={on} onChange={() => run(setCollectionMembership(id, r.id, !on))} />
                    <span dir="auto">{displayTitle(r, lang)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </Modal>
      )}

      {modal === 'share' && (
        <Modal title={t('collections.sharedWith')} onClose={() => setModal(null)}>
          <ul className="check-list">
            {people
              .filter((p) => p.uid !== user.uid)
              .map((p) => {
                const on = c.sharedWith.includes(p.uid);
                return (
                  <li key={p.uid}>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() =>
                          run(updateDoc(ref, { sharedWith: on ? c.sharedWith.filter((x) => x !== p.uid) : [...c.sharedWith, p.uid], updatedAt: serverTimestamp() }))
                        }
                      />
                      <span>{p.name}</span>
                      <small>{p.email}</small>
                    </label>
                  </li>
                );
              })}
          </ul>
        </Modal>
      )}

      {modal === 'rename' && (
        <Modal title={t('common.rename')} onClose={() => setModal(null)}>
          <form
            className="inline-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              await run(updateDoc(ref, { name: name.trim(), updatedAt: serverTimestamp() }));
              setModal(null);
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label={t('common.rename')} dir="auto" autoFocus />
            <button className="btn btn-primary" disabled={!name.trim()}>
              {t('common.save')}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
