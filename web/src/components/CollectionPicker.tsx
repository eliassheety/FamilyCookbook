import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMemberSession } from '../data/session';
import { useCollections } from '../data/collections';
import { createCollection, setCollectionMembership } from '../data/api';
import { Modal } from './Modal';
import { Spinner, errorMessage } from './States';
import { useToast } from './Toast';
import { Icon } from './Icon';

export function CollectionPicker({ recipeId, onClose }: { recipeId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { user } = useMemberSession();
  const { mine } = useCollections(user.uid);
  const [name, setName] = useState('');
  const toast = useToast();

  return (
    <Modal title={t('collections.pick')} onClose={onClose}>
      {!mine ? (
        <Spinner />
      ) : (
        <ul className="check-list">
          {mine.map((c) => {
            const on = c.recipeIds.includes(recipeId);
            return (
              <li key={c.id}>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => setCollectionMembership(c.id, recipeId, !on).catch((e) => toast(errorMessage(e), 'error'))}
                  />
                  <span dir="auto">{c.name}</span>
                  <small>{t('collections.recipes', { count: c.recipeIds.length })}</small>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          try {
            await createCollection(user.uid, name.trim(), [recipeId]);
            toast(t('collections.added', { name: name.trim() }));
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
    </Modal>
  );
}
