import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import type { CollectionDoc } from './types';

export { PRIVATE_COLLECTION_ID, privateRecipesOf } from '../lib/privateCookbook';

/** My own collections + those shared with me. */
export function useCollections(uid: string) {
  const [mine, setMine] = useState<CollectionDoc[] | null>(null);
  const [shared, setShared] = useState<CollectionDoc[] | null>(null);
  useEffect(() => {
    const map = (s: { docs: { id: string; data: () => unknown }[] }) => s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CollectionDoc, 'id'>) }));
    const a = onSnapshot(query(collection(db, 'collections'), where('ownerUid', '==', uid)), (s) => setMine(map(s)), () => setMine([]));
    const b = onSnapshot(query(collection(db, 'collections'), where('sharedWith', 'array-contains', uid)), (s) => setShared(map(s)), () => setShared([]));
    return () => {
      a();
      b();
    };
  }, [uid]);
  return { mine, shared };
}
