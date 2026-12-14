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
  /** Decimal amount (fractions are stored as decimals: ½ → 0.5); lower bound of a range. Metric where converted (g, ml, pcs …). */
  amount: number | null;
  /** Upper bound of a range ("2–3 Eier" → amount 2, amountMax 3). Absent/null = no range. */
  amountMax?: number | null;
  /** Unit code from shared/units.ts (g, kg, ml, l, tsp, tbsp, cup, pc, pinch, clove, bunch, can, pack, slice, cube, tub, knifetip, handful) or free text. */
  unit: string | null;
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

/** 'family' = everyone in the cookbook (default; absent = family). 'private' = only the author ("try first"), not even admins. */
export type Visibility = 'family' | 'private';

/** Nutrition values (per serving). null = unknown. kcal; everything else in grams. */
export interface NutritionValues {
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  sugar: number | null; // of which sugars
  fat: number | null;
  saturatedFat: number | null; // of which saturates
  fiber: number | null;
  salt: number | null;
}
export const NUTRIENT_KEYS = ['kcal', 'protein', 'carbs', 'sugar', 'fat', 'saturatedFat', 'fiber', 'salt'] as const satisfies readonly (keyof NutritionValues)[];

/** Recipe.nutrition — optional, per serving. */
export interface Nutrition {
  perServing: NutritionValues;
  source: 'ai' | 'manual';
  /** Servings the estimate was made for (the recipe's servings at that time). */
  servings?: number | null;
  /** AI confidence of the last estimate (kept when the user edits values). */
  confidence?: 'low' | 'medium' | 'high' | null;
  updatedAt: Ts;
}

/** Result of the estimateNutrition callable. */
export interface NutritionEstimate {
  perServing: NutritionValues;
  total: NutritionValues;
  servings: number; // servings the totals were divided by
  items: {
    index: number; // ingredient index in the text sent
    name: string;
    grams: number | null; // metric amount used for the estimate (g or ml ≈ g)
    kcal: number | null;
    protein: number | null;
    carbs: number | null;
    fat: number | null;
    /** true = amount missing/unclear ("salt to taste", "1 handful") → estimated loosely or left out. */
    unquantified: boolean;
    note?: string;
  }[];
  confidence: 'low' | 'medium' | 'high';
  warnings: string[];
}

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
  /** Optional preserved voice recordings (Storage paths under recipes/{id}/audio/…, e.g. a grandparent telling the recipe). */
  originalAudio?: string[];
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

  /** Absent = 'family' (recipes created before private recipes existed). Only private → family is allowed later. */
  visibility?: Visibility;
  /** When a private recipe was shared with the family (createdAt/addedBy stay). */
  publishedAt?: Ts | null;
  nutrition?: Nutrition | null;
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
  text?: string; // pasted text, shared caption, Arabizi, dictated transcript …
  /** Storage paths of uploaded photos (uploads/{uid}/{draftId}/…), in page order. */
  imagePaths?: string[];
  /** Storage paths of uploaded voice recordings / audio notes (uploads/{uid}/{draftId}/…), in recording order. */
  audioPaths?: string[];
  /** Storage paths of uploaded PDF documents (uploads/{uid}/{draftId}/…), in reading order. */
  pdfPaths?: string[];
  /** True when `text` came from spoken dictation (tells the AI to distill tangents, pauses and self-corrections). */
  spoken?: boolean;
  /** Optional hint for the main spoken language (helps dialect transcription; mixed languages still allowed). */
  spokenLang?: Lang;
  /** Optional hint from the user, e.g. "Oma's notebook". */
  sourceName?: string;
  /** Optional recipe name from the user. Hint for the AI, and it replaces the AI title of the original (single recipe). */
  name?: string;
  /** Optional note for the AI, e.g. "only the recipe on the left page". */
  note?: string;
}

/** One recipe found in an import (a photo/page can hold several). */
export interface ExtractedRecipe {
  originalLanguage: SourceLang;
  text: Recipe['text'];
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  labels: string[]; // existing active label ids
  flags: UncertainFlag[];
}

/**
 * What the AI pipeline returns. The top-level recipe fields are the FIRST recipe (older drafts only have those);
 * `recipes` lists every recipe found (recipes[0] equals the top-level fields). Clients: `result.recipes?.length ? result.recipes : [result]`.
 */
export interface ExtractionResult extends ExtractedRecipe {
  recipes?: ExtractedRecipe[];
  proposedLabels: { id: string; category: LabelCategory; names: Record<Lang, string> }[];
  source: RecipeSource;
  imageUrl?: string | null; // remote image found on the web page (og:image / JSON-LD image)
  /** Raw transcript when audio clips were transcribed server-side (shown under "Show source" on draft review). */
  transcript?: string;
  isRecipe: boolean; // false if the input didn't contain a recipe
  warnings: string[]; // e.g. "Instagram caption not available — share a screenshot instead"
}

/** drafts/{id} — created by the client (or the iPhone import endpoint); processed by a trigger. */
export interface Draft {
  ownerUid: string;
  status: 'processing' | 'ready' | 'failed' | 'saved' | 'discarded';
  via: 'share-target' | 'shortcut' | 'paste' | 'photo' | 'pdf' | 'voice' | 'manual';
  input: ImportInput;
  /** Chosen at import ("Erst mal nur für mich"): the edit screen starts with this visibility. */
  visibility?: Visibility;
  /** True when the user chose to keep voice recordings on the saved recipe (prevents immediate draft audio deletion before copy). */
  keepAudio?: boolean;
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
  /** Member. Estimate nutrition from the ingredients (AI, counts against the daily AI quota). Prefer the de/en text (metric amounts). When recipeId is set and the recipe has no nutrition yet, the estimate is also saved on the recipe for the family. */
  estimateNutrition: { req: { text: RecipeText; servings: number | null; lang?: Lang; recipeId?: string }; res: NutritionEstimate };
  /** Author or admin. Re-parse a messy/unstructured recipe with AI into clean ingredients, steps, metadata, labels, and de/en/ar translations (returned for review in the editor). */
  repairRecipe: { req: { recipeId: string }; res: ExtractedRecipe & { warnings: string[] } };
}

/** HTTPS endpoint for the iPhone Shortcut: POST /api/import
 *  Header: Authorization: Bearer <import token>
 *  Body (JSON): { url?: string; text?: string; name?: string (recipe name hint); images?: string[] (base64 JPEG/PNG, max 6) }
 *  Response: 200 { ok: true, draftId, message } | 401 | 400
 *  Hosting rewrite: /api/import → function importHttp.
 */
export type ImportHttpBody = { url?: string; text?: string; name?: string; images?: string[] };
