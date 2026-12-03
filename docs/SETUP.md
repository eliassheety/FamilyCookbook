# Setup – Familienkochbuch

## Already done (30 Nov 2026)
Firebase project **FamilyCookbook** (`familycookbook-28a20`), Blaze plan with budget:
- Authentication: Google sign-in + **Email/Password → Email link (passwordless sign-in)** on (public name "Familienkochbuch", support email = the admin's Gmail).
- Firestore: `europe-west3` (Frankfurt), production mode, weekly native backup on Sundays (kept 98 days).
- Storage: bucket `familycookbook-28a20.firebasestorage.app` in `EUROPE-WEST3`.
- Web app "Familienkochbuch Web" registered, with Hosting.
- Deploy identity: service account `github-deploy@familycookbook-28a20.iam.gserviceaccount.com`
  (Firebase Admin, Cloud Functions Admin, Service Account User, Secret Manager Admin, Cloud Scheduler Admin,
  Artifact Registry Admin, Cloud Build Editor, Cloud Run Admin, Service Usage Admin). **No key exists.**
- Keyless GitHub login: Workload Identity pool `github`, provider `familycookbook`, accepting only the repository
  `eliassheety/FamilyCookbook`, allowed to act as `github-deploy`.

- APIs enabled: IAM Service Account Credentials (keyless login), Cloud Billing (deploy check).
- One-time service-agent permissions: compute SA → Cloud Run Invoker + Eventarc Event Receiver;
  Pub/Sub service agent → Service Account Token Creator.

Every push to `main` now deploys automatically (`.github/workflows/deploy.yml`).

## Still to do by you (only things that involve your own keys)

### 1. AI key (5 min)
1. https://platform.claude.com → sign in / create account (separate from a Claude subscription).
2. **Settings → Billing → Buy credits** (≈ $10 lasts a long time; leave auto-recharge off).
3. **Settings → API keys → Create key** → name `familienkochbuch` → copy it.
4. GitHub repo → **Settings → Secrets and variables → Actions → New repository secret** → `ANTHROPIC_API_KEY`.

### 2. Voice recipe transcription key (2 min, for recorded audio / WhatsApp voice notes)
1. https://aistudio.google.com/apikey → sign in with Google → **Create API key** → copy it.
2. GitHub repo → **Settings → Secrets and variables → Actions → New repository secret** → `GEMINI_API_KEY`.
(Without this key, live browser dictation still works using `ANTHROPIC_API_KEY`; adding `GEMINI_API_KEY` enables full audio recording & WhatsApp voice note transcription, especially strong for Lebanese Arabic.)

### 3. Email sender (5 min)
1. Create a Gmail account, e.g. `familienkochbuch.app@gmail.com`, turn on **2-Step Verification**.
2. In that account: **App passwords** → create `Familienkochbuch` → copy the 16-character password.
3. GitHub secrets: `GMAIL_USER` = the address, `GMAIL_APP_PASSWORD` = the app password.

After adding secrets: GitHub → **Actions → Deploy → Run workflow** (copies them into Google Secret Manager).
Until then the app runs, but AI import and emails are off (recipes can still be entered manually).

### 4. Optional: more first admins
GitHub → Settings → Secrets and variables → Actions → **Variables** → `INITIAL_ADMINS` = `you@gmail.com,other@gmail.com`.
Set it to your admin email before the first deploy (no default, so no email lives in the repo). After the first admin exists, promote people in the app's Admin screen instead.

## If a deploy fails with a permission error about service agents
The log prints the exact `gcloud projects add-iam-policy-binding …` lines needed. Add those roles in Google Cloud → IAM
(Grant access) as project owner, then re-run the workflow. `github-deploy` deliberately has no IAM-admin rights.

## First use
1. Open https://familycookbook-28a20.web.app on your phone → **Sign in with Google** → **Become admin**.
2. Android Chrome: menu → **Install app**. "Familienkochbuch" then appears in the Share menu.
3. iPhone users: docs/IPHONE_SHORTCUT.md.
