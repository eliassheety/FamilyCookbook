import type { Collection, Comment, Draft, Label, Member, Recipe, RecipeVersion, Suggestion, AccessRequest, UserProfile, Ts } from '@shared/types';

export type WithId<T> = T & { id: string };
export type RecipeDoc = WithId<Recipe>;
export type LabelDoc = WithId<Label>;
export type DraftDoc = WithId<Draft>;
export type CommentDoc = WithId<Comment>;
export type CollectionDoc = WithId<Collection>;
export type SuggestionDoc = WithId<Suggestion>;
export type VersionDoc = WithId<RecipeVersion>;
export type RequestDoc = WithId<AccessRequest>;
export type MemberDoc = WithId<Member>;
export type UserDoc = WithId<UserProfile>;

/** A family member we can show / mention / share with. */
export interface Person {
  uid: string;
  name: string;
  email: string;
  photoURL?: string;
  role: Member['role'];
}

/** users/{uid}/importTokens/{tokenId} — metadata mirror written by functions (assumption, see report). */
export interface ImportTokenMeta {
  label: string;
  createdAt: Ts;
  lastUsedAt?: Ts | null;
  revoked: boolean;
}

export function tsToDate(ts: Ts | null | undefined): Date | null {
  if (!ts) return null;
  if (ts instanceof Date) return ts;
  const maybe = ts as unknown as { toDate?: () => Date };
  if (typeof maybe.toDate === 'function') return maybe.toDate();
  if (typeof ts.seconds === 'number') return new Date(ts.seconds * 1000);
  return null;
}

export function tsMillis(ts: Ts | null | undefined): number {
  return tsToDate(ts)?.getTime() ?? Date.now(); // pending serverTimestamp → now
}
