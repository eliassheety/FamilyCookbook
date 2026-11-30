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
- Auth: Google sign-in only. A user is a member iff `members/{lower(email)}` exists and `email_verified == true`.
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
1. Client (share target / paste / photo) uploads photos to `uploads/{uid}/{draftId}/…`, then creates `drafts/{draftId}` with `status:'processing'`, `input`.
   iPhone Shortcut → `POST /api/import` (Bearer import token) → function creates the draft the same way.
2. Trigger `onDraftCreated` (backend) calls `extractRecipe(input, ctx)` from `functions/src/ai` → writes `result`, `possibleDuplicates`, `status:'ready'` (or `failed` + `error`).
   AI-proposed labels are written to `labels/{id}` with `status:'proposed'`.
3. Client shows the edit screen (live listener on the draft). On save the client creates `recipes/{id}` (copying `uploads` photos to `recipes/{id}/original/` happens in function `onRecipeCreated`, which also moves images and sets `mainImage` if missing from `result.imageUrl`) and sets draft `status:'saved'`.
4. Drafts inbox = `drafts where ownerUid == me and status in ['processing','ready','failed']`.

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
| recipes | member | member (addedBy = self; with `draftId` only as the draft owner and id = draftId) | author or admin (others → suggestions); counters only by functions | — (soft delete via `deletedAt` by author/admin) |
| recipes/*/versions | member | functions | — | — |
| recipes/*/comments | member | member (authorUid = self) | author (text/images/editedAt only) | author or admin |
| suggestions | member | member (suggestedBy = self, status open, `proposed` validated) | — (functions) | — |
| collections | owner or sharedWith | owner | owner | owner |
| labels | member | member (status:'active', manual) | admin | admin |
| drafts | owner | owner (status processing) | owner (status saved/discarded only) | owner |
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
Per user and day (Vienna date) `aiUsage/{uid}_{YYYY-MM-DD}` counts AI calls (`onDraftCreated`, `reprocessDraft`, `translateRecipe`); limit 60/day. Over the limit: draft → `failed`, callables → `resource-exhausted`.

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
- CI: job `mobile-checks` (deploy waits for it; also runs for pushes to other branches).
