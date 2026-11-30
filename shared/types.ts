// Shared data model for Familienkochbuch.
// Used by web/ (imported via path alias "@shared") and functions/ (bundled by esbuild).
// Firestore timestamps are typed as `Ts` so both firebase (web) and firebase-admin types fit.

export type Ts = { seconds: number; nanoseconds: number } | Date;

/** UI / reading languages. */
export type Lang = 'de' | 'en' | 'ar';

/** Language a recipe was originally written in. 'ar-Latn' = Arabizi (Arabic in Latin letters). */
export type SourceLang = 'de' | 'en' | 'ar' | 'ar-Latn' | 'other';

export type Role = 'admin' | 'member';

// ───────────────────────────── Members & users ─────────────────────────────

/** members/{emailLower} — the whitelist. Document ID = lower-cased email. */
export interface Member {
  email: string; // lower-cased
  role: Role;
  displayName?: string;
  uid?: string; // set on first sign-in
  addedBy?: string; // uid of admin, or 'bootstrap'
  addedAt: Ts;
}

/** users/{uid} — profile, written by the user themself. */
export interface UserProfile {
  email: string;
  displayName: string;
  photoURL?: string;
  language: Lang; // reading + UI language
  createdAt: Ts;
}

/** users/{uid}/favorites/{recipeId} — existence = favorite. */
export interface Favorite {
  createdAt: Ts;
}

/** users/{uid}/notes/{recipeId} — private note on a recipe. */
export interface PrivateNote {
  text: string;
  updatedAt: Ts;
}

/** collections/{id} — personal cookbook (subset of family recipes, by reference). */
export interface Collection {
  ownerUid: string;
  name: string;
  recipeIds: string[];
  sharedWith: string[]; // uids that can view
  createdAt: Ts;
  updatedAt: Ts;
}

// ───────────────────────────── Recipes ─────────────────────────────

export interface Ingredient {
  amount: number | null; // metric where converted (g, ml, pcs …)
  unit: string | null; // 'g' | 'kg' | 'ml' | 'l' | 'tsp' | 'tbsp' | 'pc' | 'pinch' | free text
  name: string;
  note?: string; // "finely chopped", explanation of unfamiliar ingredient
  originalText?: string; // amount as written in the source, e.g. "2 kase", "1 cup"
  group?: string; // "For the dough"
}

/** One language version of the recipe text. */
export interface RecipeText {
  title: string;
  description?: string;
  ingredients: Ingredient[];
  steps: string[];
  notes?: string;
}

export interface UncertainFlag {
  /** Which field: 'title' | 'ingredients[3].name' | 'steps[2]' … (path inside RecipeText of the ORIGINAL). */
  field: string;
  text: string; // the uncertain word/phrase as read
  reason: string; // short explanation, e.g. "handwriting unclear", "Arabizi word ambiguous"
  alternatives?: string[];
}

export type SourceType = 'url' | 'photo' | 'text' | 'manual';

export interface RecipeSource {
  type: SourceType;
  url?: string; // normalized URL for url imports
  name?: string; // "Oma's notebook", "Instagram @foo", "Sacher Kochbuch S. 42"
  author?: string; // original creator if known (Instagram account, book author)
}

export interface Recipe {
  originalLanguage: SourceLang;
  /** original = text exactly as in the source language; de/en/ar = translations (ar only if original not Arabic script). */
  text: {
    original: RecipeText;
    de?: RecipeText;
    en?: RecipeText;
    ar?: RecipeText;
  };
  servings?: number | null;
  prepMinutes?: number | null;
  cookMinutes?: number | null;
  totalMinutes?: number | null;

  labels: string[]; // label ids
  removedLabels: string[]; // label ids manually removed — never re-added automatically
  manualLabels: string[]; // label ids added by a human (subset of labels)

  source: RecipeSource;
  addedBy: string; // uid
  addedByName: string;

  /** Storage paths. */
  mainImage?: string | null; // compressed display image
  originalImages: string[]; // full-quality scans/photos of the source (handwritten pages etc.)
  /** Small card image (recipes/{id}/thumb.jpg, ≤ 600px) — written by functions only; null if none could be made. */
  thumbImage?: string | null;
  /** The mainImage path thumbImage was made from (functions only). thumbFor !== mainImage → thumb outdated. */
  thumbFor?: string | null;

  flags: UncertainFlag[];

  cookedCount: number; // number of comments with cooking photos
  commentCount: number;

  createdAt: Ts;
  updatedAt: Ts;
  deletedAt?: Ts | null; // trash bin (purged after 30 days)
  deletedBy?: string | null;
  version: number; // set/bumped only by functions
  draftId?: string; // draft this recipe was imported from (set on create, immutable)
  updatedBy?: string; // last editor uid (set by functions for server-side edits)
}

/** recipes/{id}/versions/{versionId} — snapshot before each update (written by functions). */
export interface RecipeVersion {
  snapshot: Recipe;
  changedBy: string;
  createdAt: Ts;
}

/** recipes/{id}/comments/{commentId} */
export interface Comment {
  authorUid: string;
  authorName: string;
  text: string;
  language?: SourceLang; // detected by functions
  translations?: Partial<Record<Lang, string>>; // filled by functions
  imagePaths: string[]; // cooking photos (Storage paths)
  mentions: string[]; // uids of @-mentioned members (set by client)
  createdAt: Ts;
  editedAt?: Ts | null;
}

/** suggestions/{id} — edit proposed by someone who is not author/admin. */
export interface Suggestion {
  recipeId: string;
  suggestedBy: string;
  suggestedByName: string;
  /** Proposed full replacement of the editable fields. */
  proposed: Pick<Recipe, 'text' | 'servings' | 'prepMinutes' | 'cookMinutes' | 'totalMinutes' | 'labels' | 'source'>;
  baseVersion: number;
  message?: string;
  status: 'open' | 'accepted' | 'rejected';
  createdAt: Ts;
  decidedBy?: string;
  decidedAt?: Ts;
}

// ───────────────────────────── Labels ─────────────────────────────

export type LabelCategory = 'type' | 'cuisine' | 'method' | 'diet' | 'occasion' | 'effort' | 'ingredient' | 'other';

/** labels/{id} — id is a stable slug, e.g. "sweets", "austrian", "airfryer". */
export interface Label {
  category: LabelCategory;
  names: Record<Lang, string>;
  status: 'active' | 'proposed';
  proposedBy?: 'ai' | string; // 'ai' or uid
  proposedFor?: string; // recipeId that triggered the AI proposal
  createdAt: Ts;
}

// ───────────────────────────── Import / drafts ─────────────────────────────

export interface ImportInput {
  url?: string;
  text?: string; // pasted text, shared caption, Arabizi …
  /** Storage paths of uploaded photos (uploads/{uid}/{draftId}/…), in page order. */
  imagePaths?: string[];
  /** Optional hint from the user, e.g. "Oma's notebook". */
  sourceName?: string;
}

/** What the AI pipeline returns. */
export interface ExtractionResult {
  originalLanguage: SourceLang;
  text: Recipe['text'];
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  labels: string[]; // existing active label ids
  proposedLabels: { id: string; category: LabelCategory; names: Record<Lang, string> }[];
  source: RecipeSource;
  flags: UncertainFlag[];
  imageUrl?: string | null; // remote image found on the web page (og:image / JSON-LD image)
  isRecipe: boolean; // false if the input didn't contain a recipe
  warnings: string[]; // e.g. "Instagram caption not available — share a screenshot instead"
}

/** drafts/{id} — created by the client (or the iPhone import endpoint); processed by a trigger. */
export interface Draft {
  ownerUid: string;
  status: 'processing' | 'ready' | 'failed' | 'saved' | 'discarded';
  via: 'share-target' | 'shortcut' | 'paste' | 'photo' | 'manual';
  input: ImportInput;
  result?: ExtractionResult;
  possibleDuplicates?: { recipeId: string; title: string; reason: 'same-url' | 'similar-title' }[];
  error?: string;
  createdAt: Ts;
  updatedAt: Ts;
}

// ───────────────────────────── Access ─────────────────────────────

/** accessRequests/{id} */
export interface AccessRequest {
  email: string; // lower-cased
  name?: string;
  note?: string;
  type: 'referral' | 'self';
  referredBy?: string; // uid when type = referral
  referredByName?: string;
  requesterUid?: string; // when type = self
  status: 'open' | 'approved' | 'declined';
  createdAt: Ts;
  decidedBy?: string;
  decidedAt?: Ts;
}

/** importTokens/{sha256(token)} — functions-only collection. */
export interface ImportToken {
  uid: string;
  tokenId?: string;
  label: string; // "iPhone Elias"
  createdAt: Ts;
  lastUsedAt?: Ts | null;
  revoked: boolean;
}

/** users/{uid}/importTokens/{tokenId} — owner-readable metadata (no secret). */
export interface ImportTokenMeta {
  label: string;
  createdAt: Ts;
  lastUsedAt?: Ts | null;
  revoked: boolean;
}

// ───────────────────────────── Callable function contracts ─────────────────────────────
// All callables: region europe-west3, require auth + whitelisted member unless noted.

export interface Callables {
  /** Any signed-in user whose email is in INITIAL_ADMINS param; only works while no admin exists. */
  claimAdmin: { req: Record<string, never>; res: { ok: boolean } };
  /** Admin. */
  decideAccessRequest: { req: { requestId: string; approve: boolean; role?: Role }; res: { ok: boolean } };
  /** Admin. Remove member / change role. */
  setMemberRole: { req: { email: string; role: Role | 'remove' }; res: { ok: boolean } };
  /** Member. Returns the plain token ONCE. */
  createImportToken: { req: { label: string }; res: { token: string; tokenId: string } };
  revokeImportToken: { req: { tokenId: string }; res: { ok: boolean } };
  /** Recipe author or admin. */
  decideSuggestion: { req: { suggestionId: string; accept: boolean; /** Apply even if the recipe changed since the suggestion (version mismatch). */ force?: boolean }; res: { ok: boolean } };
  /** Admin. Approve/reject an AI-proposed label; approve triggers backfill. */
  decideLabel: { req: { labelId: string; approve: boolean }; res: { ok: boolean; backfilled?: number } };
  /** Member. Re-run AI on an existing draft (e.g. after adding photos). */
  reprocessDraft: { req: { draftId: string }; res: { ok: boolean } };
  /** Member. Translate free text on demand (used by edit screen when a user edits the original). */
  translateRecipe: { req: { text: RecipeText; from: SourceLang }; res: { de: RecipeText; en: RecipeText; ar?: RecipeText } };
}

/** HTTPS endpoint for the iPhone Shortcut: POST /api/import
 *  Header: Authorization: Bearer <import token>
 *  Body (JSON): { url?: string; text?: string; images?: string[] (base64 JPEG/PNG, max 6) }
 *  Response: 200 { ok: true, draftId, message } | 401 | 400
 *  Hosting rewrite: /api/import → function importHttp.
 */
export type ImportHttpBody = { url?: string; text?: string; images?: string[] };
