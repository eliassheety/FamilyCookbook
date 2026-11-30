import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import type { Member, UserProfile } from '@shared/types';
import { db } from '../firebase';
import { useMemberSession } from './session';
import type { DraftDoc, LabelDoc, Person, RecipeDoc } from './types';

interface CookbookData {
  recipes: RecipeDoc[]; // all, including trashed (filter with !deletedAt)
  recipesLoaded: boolean;
  recipeById: Map<string, RecipeDoc>;
  labels: LabelDoc[];
  labelById: Map<string, LabelDoc>;
  people: Person[];
  personByUid: Map<string, Person>;
  favoriteIds: Set<string>;
  openDrafts: DraftDoc[];
  /** First drafts snapshot arrived (lets Home show the drafts banner together with the list – no layout shift). */
  draftsLoaded: boolean;
  error: string | null;
}

const Ctx = createContext<CookbookData | null>(null);

export function CookbookProvider({ children }: { children: ReactNode }) {
  const { user } = useMemberSession();
  const [recipes, setRecipes] = useState<RecipeDoc[]>([]);
  const [recipesLoaded, setLoaded] = useState(false);
  const [labels, setLabels] = useState<LabelDoc[]>([]);
  const [members, setMembers] = useState<(Member & { id: string })[]>([]);
  const [users, setUsers] = useState<Map<string, UserProfile>>(new Map());
  const [favoriteIds, setFavs] = useState<Set<string>>(new Set());
  const [openDrafts, setDrafts] = useState<DraftDoc[]>([]);
  const [draftsLoaded, setDraftsLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onErr = (e: Error) => setError(e.message);
    const unsubs = [
      onSnapshot(
        collection(db, 'recipes'),
        (s) => {
          setRecipes(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RecipeDoc, 'id'>) })));
          setLoaded(true);
        },
        (e) => {
          onErr(e);
          setLoaded(true);
        },
      ),
      onSnapshot(collection(db, 'labels'), (s) => setLabels(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LabelDoc, 'id'>) }))), onErr),
      onSnapshot(collection(db, 'members'), (s) => setMembers(s.docs.map((d) => ({ id: d.id, ...(d.data() as Member) }))), onErr),
      onSnapshot(collection(db, 'users'), (s) => setUsers(new Map(s.docs.map((d) => [d.id, d.data() as UserProfile]))), onErr),
      onSnapshot(collection(db, 'users', user.uid, 'favorites'), (s) => setFavs(new Set(s.docs.map((d) => d.id))), onErr),
      onSnapshot(
        query(collection(db, 'drafts'), where('ownerUid', '==', user.uid), where('status', 'in', ['processing', 'ready', 'failed'])),
        (s) => {
          setDrafts(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DraftDoc, 'id'>) })));
          setDraftsLoaded(true);
        },
        (e) => {
          onErr(e);
          setDraftsLoaded(true);
        },
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user.uid]);

  const value = useMemo<CookbookData>(() => {
    // People = members joined with their user profiles (matched by uid or email).
    const byEmail = new Map<string, [string, UserProfile]>();
    users.forEach((p, uid) => byEmail.set((p.email ?? '').toLowerCase(), [uid, p]));
    const people: Person[] = [];
    for (const m of members) {
      const hit = (m.uid && users.has(m.uid) ? [m.uid, users.get(m.uid)!] : byEmail.get(m.id)) as [string, UserProfile] | undefined;
      const uid = hit?.[0] ?? m.uid;
      if (!uid) continue; // never signed in yet → can't be mentioned/shared with
      people.push({ uid, name: hit?.[1].displayName || m.displayName || m.id.split('@')[0], email: m.id, photoURL: hit?.[1].photoURL, role: m.role });
    }
    people.sort((a, b) => a.name.localeCompare(b.name));
    return {
      recipes,
      recipesLoaded,
      recipeById: new Map(recipes.map((r) => [r.id, r])),
      labels,
      labelById: new Map(labels.map((l) => [l.id, l])),
      people,
      personByUid: new Map(people.map((p) => [p.uid, p])),
      favoriteIds,
      openDrafts,
      draftsLoaded,
      error,
    };
  }, [recipes, recipesLoaded, labels, members, users, favoriteIds, openDrafts, draftsLoaded, error]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCookbook(): CookbookData {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCookbook outside CookbookProvider');
  return c;
}
