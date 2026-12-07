# Familienkochbuch – Architecture & Contracts

Product spec: see the project doc "familienkochbuch-spec.md" (summary in docs/SPEC.md).
Data model + function contracts: `shared/types.ts` (single source of truth — change it only in coordination).

## Repo layout
```
shared/            types.ts, labels.seed.ts (default label list, de/en/ar)
functions/         Firebase Cloud Functions v2 (Node 22, TypeScript, bundled with esbuild → lib/index.js)
  src/index.ts     exports all functions
  src/ai/          AI pipeline (Claude API): extract, translate, tag  — owned by AI agent
  src/…            triggers, callables, http, email, scheduled        — owned by backend agent
firestore.rules, storage.rules, firestore.indexes.json                 — owned by backend agent
tests/rules/       security-rules tests (emulator)                     — owned by backend agent
web/               React + Vite + TypeScript PWA                       — owned by frontend agent
.github/workflows/ CI + deploy
docs/              architecture, setup guide, iPhone Shortcut guide
```

## Conventions
- Region for all functions: `europe-west3` (Frankfurt). Firestore/Storage location recommended: `europe-west3`.
- Secrets (defineSecret): `ANTHROPIC_API_KEY`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`.
- Params (defineString): `INITIAL_ADMINS` (comma-separated emails), `AI_MODEL` (default `claude-sonnet-5-5`), `AI_MODEL_FAST` (default `claude-haiku-5-5`), `APP_URL` (default `https://${GCLOUD_PROJECT}.web.app`).
- Web app reads its Firebase config from `/__/firebase/init.json` (served automatically by Firebase Hosting) — no project id hard-coded. For local dev: `web/.env.local` with `VITE_FIREBASE_*`.
- Auth: Google sign-in and passwordless email sign-in links (both produce `email_verified == true`). A user is a member iff `members/{lower(email)}` exists and `email_verified == true`.
- Default Arabic dialect for Arabizi/Arabic: Lebanese.
- Timestamps: always `serverTimestamp()`.

## Storage paths
| Path | Who writes | Notes |
|---|---|---|
| `uploads/{uid}/{draftId}/{n}.jpg` | owner (member) | import photos, full quality, ≤ 15 MB each |
| `recipes/{recipeId}/original/{n}.jpg` | functions only (copied from `uploads/` by `onRecipeCreated`); author/admin may delete | full-quality source scans (handwritten pages) — kept forever |
| `recipes/{recipeId}/main.jpg` | recipe author/admin | compressed (≤ 1600px, ~80% JPEG), client-side; web-import photos are downscaled by `onRecipeCreated` (sharp, ≤ 1600px, JPEG 82, no metadata) |
| `recipes/{recipeId}/thumb.jpg` | functions only | card thumbnail (≤ 600px, JPEG 78) of the current `mainImage`; recipe fields `thumbImage` + `thumbFor` (= mainImage it was made from), kept in sync by `onRecipeCreated`/`onRecipeUpdated` |
| `comments/{recipeId}/{commentId}/{n}.jpg` | comment author | compressed cooking photos |
| `backups/…` | functions only | weekly JSON export |
All reads: members only.

## Import flow
1. Client (share target / paste / photo / pdf / voice) uploads photos, PDFs (≤ 3 files, ≤ 15 MB each) or audio clips to `uploads/{uid}/{draftId}/…`, then creates `drafts/{draftId}` with `status:'processing'`, `input`.
   iPhone Shortcut → `POST /api/import` (Bearer import token) → function creates the draft the same way.
2. Trigger `onDraftCreated` (backend) calls `extractRecipe(input, ctx)` from `functions/src/ai` (sending PDFs as native Claude `document` blocks) → writes `result`, `possibleDuplicates`, `status:'ready'` (or `failed` + `error`).
   AI-proposed labels are written to `labels/{id}` with `status:'proposed'`.
   Temporary draft PDFs (and unkept audio clips) are deleted immediately in `onDraftUpdated`/`onDraftDeleted` once the draft is saved or discarded.
3. Client shows the edit screen (live listener on the draft). On save the client creates `recipes/{id}` (copying `uploads` photos to `recipes/{id}/original/` happens in function `onRecipeCreated`, which also moves images and sets `mainImage` if missing from `result.imageUrl`) and sets draft `status:'saved'`.
   **Several recipes in one import** (double page, card with two recipes): `result.recipes[]` lists all of them (`result`'s own top-level fields = `recipes[0]`; older drafts have no `recipes`).
   The user saves each one separately; recipe ids are `{draftId}` for the first and `{draftId}-{n}` (n = 1…99) for the others, all with `draftId` set and the same `originalImages`.
   The draft becomes `saved` when all are saved or the user taps "Done" (unsaved ones are dropped).
   Optional hints in `input`: `name` (recipe name — AI hint, replaces the AI title of the original when one recipe is found) and `note` (e.g. "only the left recipe").
   `draft.visibility: 'private'` ("Erst mal nur für mich" at import) preselects private on the edit screen.
4. Drafts inbox = `drafts where ownerUid == me and status in ['processing','ready','failed']`.

## Photos
- Client: every import photo is re-encoded to JPEG ≤ 2000 px (canvas, EXIF-rotated); HEIC that the browser can't decode is uploaded as `.heic` (image/heic); anything else undecodable → clear error. Comment/main photos must decode (JPEG ≤ 1600 px).
- Server (`functions/src/lib/aiImage.ts`): before Claude, every photo is normalised with sharp (HEIC via libheif/`heic-decode`) to JPEG ≤ 1600 px, shrunk until it fits a per-image budget (≤ 3.5 MB base64, all photos together ≤ 20 MB) — never dropped for size. The iPhone endpoint stores JPEG originals (≤ 2400 px); `onRecipeCreated` converts HEIC/AVIF uploads to JPEG originals.
- No readable photo, or an AI answer without the tool result → the draft fails with an error and "Try again" (never "no recipe found").

## Private recipes ("try first")
`recipes.visibility`: `'family'` (default; **absent = family** for old docs) or `'private'` — visible to its author only, **not even to admins**.
- Client lists recipes with two queries, merged: `where('visibility','==','family')` + `where('addedBy','==',uid)` (rules only allow provably safe lists).
  Old docs without the field are backfilled by `functions/scripts/backfill-visibility.mjs` (deploy workflow, after each deploy) and by `purgeTrash` daily; `onRecipeCreated` sets it for old clients.
- Comments, versions, favorites, notes, cookbooks and Storage files (main/thumb/original/comment photos) of a private recipe: author only. No suggestions on private recipes. `uploads/` are owner-only.
- "Share with the family": author sets `visibility:'family'` + `publishedAt = now` (rules); author and `createdAt` stay. Never back to private. The "new" strip uses `publishedAt ?? createdAt`.
- Functions: no mention/suggestion emails for private recipes; duplicate check only against recipes the importer can see.

## Amounts, units, nutrition
- `Ingredient.amount` is a decimal (fractions stored as decimals), `amountMax` the upper bound of a range. Parsing of "1,5", "1 1/2", "½", "2-3": `shared/amount.ts` (editor + AI validator).
- Unit codes + de/en/ar names + aliases: `shared/units.ts` (g, kg, ml, l, tsp, tbsp, cup, pc, pinch, knifetip, clove, bunch, can, pack, cube, tub, slice, handful; free text allowed).
- `Recipe.nutrition = { perServing: {kcal, protein, carbs, sugar, fat, saturatedFat, fiber, salt}, source: 'ai'|'manual', servings, confidence, updatedAt }`,
  estimated by the callable `estimateNutrition` (per-ingredient values from the AI, sums/per-serving computed in code).

## AI module interface (functions/src/ai/index.ts)
```ts
extractRecipe(input: ImportInput, ctx: { labels: (Label & {id:string})[]; dialect: 'lebanese'; loadImage: (path) => Promise<{data: Buffer; mediaType: string}>; fetchUrl?: (url) => Promise<{html: string; finalUrl: string}> }): Promise<ExtractionResult>
translateRecipeText(text: RecipeText, from: SourceLang): Promise<{ de: RecipeText; en: RecipeText; ar?: RecipeText }>
translateComment(text: string): Promise<{ language: SourceLang; translations: Partial<Record<Lang,string>> }>
assignLabels(recipe: Pick<Recipe,'text'|'source'>, labels): Promise<string[]>   // used for backfill
```
Pure functions with an injectable Anthropic client so they can be unit-tested with fakes.

## Permissions matrix (enforced in firestore.rules)
| Collection | read | create | update | delete |
|---|---|---|---|---|
| members | member | — (functions) | — (functions) | — |
| users/{uid} | member | self | self | — |
| users/{uid}/favorites,notes | self | self | self | self |
| recipes | member (private: author only; lists filtered by visibility or addedBy) | member (addedBy = self; with `draftId` only as the draft owner and id = draftId or draftId-n) | author or admin (private: author only; others → suggestions); counters only by functions; visibility only private → family by the author | — (soft delete via `deletedAt` by author/admin) |
| recipes/*/versions | member | functions | — | — |
| recipes/*/comments | member (private recipe: author only) | member (authorUid = self; private recipe: author only) | author (text/images/editedAt only) | author or admin (not on private recipes) |
| suggestions | member | member (suggestedBy = self, status open, `proposed` validated) | — (functions) | — |
| collections | owner or sharedWith | owner (added recipe must be visible to the owner) | owner (one recipe added at a time, must be visible to the owner) | owner |
| labels | member | member (status:'active', manual) | admin | admin |
| drafts | owner | owner (status processing; optional visibility) | owner (status saved/discarded only) | owner |
| accessRequests | admin; self-request by requester | member (referral) or any signed-in non-member (self, own email) | — (functions) | — |
| importTokens, importRateLimits, aiUsage, mail, backups | — | — | — | — |

## Emails (nodemailer, Gmail SMTP)
- @mention in a comment → each mentioned member (except the author).
- New access request → all admins.
- Access approved → invitee (with app link). Declined → referring member.
- Suggestion decided → suggester. New suggestion → recipe author + admins.
Mail language = recipient's `users/{uid}.language` (fallback de). Templates live in `functions/src/email/templates.ts`.

## Scheduled
- `weeklyBackup` (Sun 03:00 Europe/Vienna): JSON export of all collections to `backups/YYYY-MM-DD.json`.
- `purgeTrash` (daily): hard-delete recipes with `deletedAt` older than 30 days (and their Storage files); old drafts and `aiUsage` counters.
- `sweepStuckDrafts` (every 15 min): drafts still `processing` after 10 min → `failed` with a friendly error (the pipeline itself has a 240 s deadline).

## AI rate limit
Per user and day (Vienna date) `aiUsage/{uid}_{YYYY-MM-DD}` counts AI calls (`onDraftCreated`, `reprocessDraft`, `translateRecipe`, `estimateNutrition`); limit 60/day. Over the limit: draft → `failed`, callables → `resource-exhausted`.

## Mobile checks (web/e2e) — run on every push
`npm --prefix web run test:ui` (= `test:mobile` + `test:perf`; needs Java for the emulators). One run of `e2e/run.ts`:
starts the Auth/Firestore/Storage emulators (project `demo-kochbuch`, repo `firestore.rules`, test-only `e2e/storage.test.rules`),
seeds realistic data (`e2e/seed.ts`), builds the production bundle with emulator config into `e2e/.build` and serves it gzip'ed (`e2e/serve.ts`).
- **Layout** (`mobile.spec.ts`, Playwright/Chromium): every screen in `e2e/scenarios.ts` × 360×780 / 412×915 / 768×1024 × de/en/ar.
  Fails on: horizontal overflow, sideways scrollers not marked `data-carousel` (or carousels that don't peek the next item),
  clipped control labels and input placeholders, tap targets < 44 px (exceptions: `data-allow-small`), bottom nav covering content, wrong `dir`.
  Screenshots + per-screen findings: `web/e2e/artifacts/` (uploaded as a CI artifact).
- **Performance** (`perf.ts`, Lighthouse mobile preset) for login, home, recipe, and the bundle budget (`bundle-size.ts`). Budgets: `e2e/budgets.json`
  (its `knownGaps` are temporary per-page allowances — shrink them, don't grow them).
- CI: job `mobile-checks` runs on every branch push (`ci.yml`); `deploy.yml` verifies that the deployed tree matches a merged PR head with a green `mobile-checks` run and otherwise runs `mobile-checks` on `main` before deploying.
