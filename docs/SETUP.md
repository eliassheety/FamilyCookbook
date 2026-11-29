# Setup guide – Familienkochbuch

One-time setup, about 30–40 minutes. Best done on a laptop. You never paste a key or password into chat — everything secret goes into GitHub or Google directly.

## 1. Create the Firebase project (10 min)
1. Go to https://console.firebase.google.com → **Add project** → name it e.g. `familienkochbuch` → Google Analytics **off**.
2. Bottom left **Upgrade** → **Blaze** (pay as you go). Then in Google Cloud Billing set a **budget alert of €5**. Expected cost at family size: ~€0.
3. **Build → Authentication → Get started → Sign-in method → Google → Enable** (choose your support email). Save.
4. **Build → Firestore Database → Create database** → location **europe-west3 (Frankfurt)** → production mode.
5. **Build → Storage → Get started** → same location → production mode.
6. **Project settings (gear) → General**: note the **Project ID** (e.g. `familienkochbuch-a1b2c`).
7. **Authentication → Settings → Authorized domains**: `<project-id>.web.app` and `<project-id>.firebaseapp.com` are there by default — nothing to do unless you add your own domain later.

## 2. Deploy key for GitHub (10 min)
GitHub needs a key that is allowed to deploy. It stays in GitHub's encrypted secrets.
1. Open https://console.cloud.google.com/iam-admin/serviceaccounts and select your project.
2. **Create service account** → name `github-deploy` → **Create and continue** → add these roles:
   - Firebase Admin
   - Cloud Functions Admin
   - Service Account User
   - Secret Manager Admin
   - Cloud Scheduler Admin
   - Artifact Registry Administrator
   - Cloud Build Editor
   → **Done**.
3. Click the new account → **Keys → Add key → Create new key → JSON**. A file downloads.
4. In GitHub: repo **FamilyCookbook → Settings → Secrets and variables → Actions**:
   - **Secrets** tab → **New repository secret** `FIREBASE_SERVICE_ACCOUNT` → paste the **whole content** of the JSON file → Save. Then delete the downloaded file.
   - **Variables** tab → **New repository variable**:
     - `FIREBASE_PROJECT_ID` = your project ID
     - `INITIAL_ADMINS` = the admins' Google emails, comma-separated, e.g. `elias@gmail.com,someone@gmail.com`

## 3. AI key (5 min)
1. https://platform.claude.com → sign in / create account (separate from a Claude subscription).
2. **Settings → Billing → Buy credits** (≈ $10 lasts a long time; leave auto-recharge off).
3. **Settings → API keys → Create key** → name `familienkochbuch` → copy it once.
4. GitHub → **Settings → Secrets and variables → Actions → Secrets** → `ANTHROPIC_API_KEY` = the key.

## 4. Email sender (5 min)
Used for @mention emails and access requests.
1. Create a new Gmail account, e.g. `familienkochbuch.app@gmail.com`.
2. In that account: **Google Account → Security → 2-Step Verification → On**.
3. **Google Account → Security → App passwords** (or search "App passwords") → create one named `Familienkochbuch` → copy the 16-character password.
4. GitHub → Secrets: `GMAIL_USER` = the Gmail address, `GMAIL_APP_PASSWORD` = the app password.

## 5. First deploy
1. GitHub → **Actions → "Sync function secrets" → Run workflow** (copies the AI key and Gmail password into Google Secret Manager; values are never printed). Wait for the green tick.
2. GitHub → **Actions → "Deploy" → Run workflow** (afterwards it runs automatically on every change). First run takes ~5–10 minutes.
   - If it fails with a message about enabling an API, open the link in the log, click **Enable**, and run it again (first deploys sometimes need 1–2 retries while Google enables services).
3. Open `https://<project-id>.web.app` on your phone → **Sign in with Google** → tap **Become admin** (works for the emails in `INITIAL_ADMINS`).
4. In Chrome on Android: menu → **Install app** / **Add to home screen**. Now "Familienkochbuch" appears in the Share menu.

## 6. Invite the family
- Admin screen → members can be approved from access requests. Simplest start: send the link to family members; they sign in, tap **Request access**, you approve.
- iPhone users: see docs/IPHONE_SHORTCUT.md (one-time, ~2 min per phone).

## Changing things later
- New admin emails: change the `INITIAL_ADMINS` variable only matters before the first admin exists; afterwards promote people in the app's Admin screen.
- Rotate the AI key: create a new key, update the GitHub secret, run "Sync function secrets", then revoke the old key.
