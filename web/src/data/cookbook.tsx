import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import type { Member, UserProfile } from '@shared/types';
import { db } from '../firebase';
import { useMemberSession } from './session';
import type { DraftDoc, LabelDoc, Person, RecipeDoc } from './types';

interface CookbookData {
  recipes: RecipeDoc[]; // family recipes + my own (incl. my private ones), including trashed (filter with !deletedAt)
  recipesLoaded: boolean;
  recipeById: Map<string, RecipeDoc>;
  labels: LabelDoc[];
  labelsLoaded: boolean;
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
const LABELS_CACHE = 'fkb.labels';

function readCachedLabels(): LabelDoc[] {
  try {
    const raw = localStorage.getItem(LABELS_CACHE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LabelDoc[]) : [];
  } catch {
    return [];
  }
}

export function CookbookProvider({ children }: { children: ReactNode }) {
  const { user } = useMemberSession();
  const { pathname } = useLocation();
  const isSingleRecipeEntry = /^\/r\/[^/]+$/.test(pathname);
  const [recipes, setRecipes] = useState<RecipeDoc[]>([]);
  const [recipesLoaded, setLoaded] = useState(false);
  const [labels, setLabels] = useState<LabelDoc[]>(readCachedLabels);
  const [labelsLoaded, setLabelsLoaded] = useState(() => labels.length > 0);
  const labelsSigRef = useRef(labels.length ? JSON.stringify(labels) : '');
  const [members, setMembers] = useState<(Member & { id: string })[]>([]);
  const [users, setUsers] = useState<Map<string, UserProfile>>(new Map());
  const [favoriteIds, setFavs] = useState<Set<string>>(new Set());
  const favSigRef = useRef('');
  const [openDrafts, setDrafts] = useState<DraftDoc[]>([]);
  const [draftsLoaded, setDraftsLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // When landing directly on /r/:id, let the single-recipe fetch + hero image run uncontested first.
  const [fullSyncReady, setFullSyncReady] = useState(!isSingleRecipeEntry);
  const secondaryStarted = useRef(false);

  useEffect(() => {
    if (!fullSyncReady && !isSingleRecipeEntry) setFullSyncReady(true);
  }, [fullSyncReady, isSingleRecipeEntry]);

  // Subscribe in one batch when fullSyncReady (Home) so Firestore multiplexes all core targets in a single Listen round-trip.
  // On direct /r/:id entry, subscribe only to tiny labels + favorites first, then start the full cookbook after 2.2 s.
  useEffect(() => {
    const onErr = (e: Error) => setError(e.message);
    const unsubs: (() => void)[] = [
      onSnapshot(
        collection(db, 'labels'),
        (s) => {
          const next = s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LabelDoc, 'id'>) }));
          const sig = JSON.stringify(next);
          if (sig !== labelsSigRef.current) {
            labelsSigRef.current = sig;
            setLabels(next);
            try {
              localStorage.setItem(LABELS_CACHE, sig);
            } catch {
              /* ignore quota errors */
            }
          }
          setLabelsLoaded(true);
        },
        (e) => {
          onErr(e);
          setLabelsLoaded(true);
        },
      ),
      onSnapshot(
        collection(db, 'users', user.uid, 'favorites'),
        (s) => {
          const ids = s.docs.map((d) => d.id).sort();
          const sig = ids.join(',');
          if (sig !== favSigRef.current) {
            favSigRef.current = sig;
            setFavs(new Set(ids));
          }
        },
        onErr,
      ),
    ];
    let secondaryTimer: ReturnType<typeof setTimeout> | null = null;
    let fullSyncTimer: ReturnType<typeof setTimeout> | null = null;
    let fullStarted = false;
    secondaryStarted.current = false;

    const startSecondary = () => {
      if (secondaryStarted.current) return;
      secondaryStarted.current = true;
      unsubs.push(
        onSnapshot(collection(db, 'members'), (s) => setMembers(s.docs.map((d) => ({ id: d.id, ...(d.data() as Member) }))), onErr),
        onSnapshot(collection(db, 'users'), (s) => setUsers(new Map(s.docs.map((d) => [d.id, d.data() as UserProfile]))), onErr),
      );
    };

    const startFullSync = () => {
      if (fullStarted) return;
      fullStarted = true;
      // Two queries (security rules only allow provably safe lists): all family recipes + all of my own
      // (incl. my private "try first" recipes and recipes from before the visibility field existed). Merged by id.
      const parts: { family: RecipeDoc[] | null; mine: RecipeDoc[] | null } = { family: null, mine: null };
      const merge = () => {
        if (!parts.family || !parts.mine) return;
        const byId = new Map<string, RecipeDoc>();
        for (const r of parts.family) byId.set(r.id, r);
        for (const r of parts.mine) byId.set(r.id, r);
        setRecipes([...byId.values()]);
        setLoaded(true);
        // Defer secondary people lists past LCP so Home's initial paint & cards aren't re-rendered mid-paint.
        if (!secondaryStarted.current && !secondaryTimer) secondaryTimer = setTimeout(startSecondary, 1200);
      };
      const recipeListener = (key: keyof typeof parts) =>
        onSnapshot(
          key === 'family' ? query(collection(db, 'recipes'), where('visibility', '==', 'family')) : query(collection(db, 'recipes'), where('addedBy', '==', user.uid)),
          (s) => {
            parts[key] = s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RecipeDoc, 'id'>) }));
            merge();
          },
          (e) => {
            onErr(e);
            parts[key] = parts[key] ?? [];
            merge();
          },
        );
      unsubs.push(
        recipeListener('family'),
        recipeListener('mine'),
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
      );
    };

    if (fullSyncReady) startFullSync();
    else fullSyncTimer = setTimeout(() => setFullSyncReady(true), 2200);

    return () => {
      if (secondaryTimer) clearTimeout(secondaryTimer);
      if (fullSyncTimer) clearTimeout(fullSyncTimer);
      unsubs.forEach((u) => u());
    };
  }, [user.uid, fullSyncReady]);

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
      labelsLoaded,
      labelById: new Map(labels.map((l) => [l.id, l])),
      people,
      personByUid: new Map(people.map((p) => [p.uid, p])),
      favoriteIds,
      openDrafts,
      draftsLoaded,
      error,
    };
  }, [recipes, recipesLoaded, labels, labelsLoaded, members, users, favoriteIds, openDrafts, draftsLoaded, error]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCookbook(): CookbookData {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCookbook outside CookbookProvider');
  return c;
}
