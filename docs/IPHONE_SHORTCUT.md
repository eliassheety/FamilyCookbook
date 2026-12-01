# iPhone share button – "Ins Familienkochbuch"

iPhones don't let web apps appear in the Share menu, so iPhone users get a Shortcut that does the same job.
Once an admin has built it once (below) and shared the iCloud link, every other iPhone user only needs **steps A**.

## A. For each iPhone user (~2 minutes)
1. Open the cookbook in Safari → **Settings → Set up iPhone share button** → **Create key** → **Copy**.
2. Tap the iCloud link shown there (or the one an admin sent you) → **Add Shortcut**.
3. When asked, paste your key. Done.
4. Test: in Instagram/Safari tap **Share → Ins Familienkochbuch**. You'll see "Gespeichert – im Kochbuch prüfen". The recipe waits in **Drafts** in the app.

Tip: also add the cookbook to the home screen (Safari → Share → **Add to Home Screen**).

## B. Building the Shortcut once (admin, ~10 minutes)
Open the **Shortcuts** app → **+** → name it **Ins Familienkochbuch**.

1. Tap the **ⓘ** (details) → turn on **Show in Share Sheet**. Under "Share Sheet Types" keep only **Images, Text, URLs, Safari web pages**.
2. In the first block "Receive … from Share Sheet" → set "If there's no input" to **Stop and Respond**.
3. Add action **Text** → put a placeholder `PASTE-KEY-HERE`. Long-press → rename the variable output to **Key**.
   (When sharing the Shortcut, mark this as an "Import Question" so each user is asked for their own key: Shortcut details → **Setup** → add the Text field.)
4. Add **Get URLs from Input** (input: Shortcut Input) → output **URLs**.
5. Add **Get Text from Input** (input: Shortcut Input) → output **SharedText**.
6. Add **Get Images from Input** (input: Shortcut Input) → output **Images**.
7. Add **Repeat with Each** item in **Images**:
   - **Resize Image** Repeat Item → width **2000** (auto height)
   - **Convert Image** to **JPEG**, quality 0.8
   - **Base64 Encode** (Line breaks: **None**)
   - **Add to Variable** → **ImageList**
8. After the repeat: **Combine Text** **ImageList** with **Custom** separator `,` → output **ImagesB64**.
9. Add **Get Contents of URL**:
   - URL: `https://familycookbook-28a20.web.app/api/import`
   - Method: **POST**
   - Headers: `Authorization` = `Bearer ` + **Key**
   - Request Body: **JSON** with fields
     - `url` (Text) = **URLs**
     - `text` (Text) = **SharedText**
     - `images` (Text) = **ImagesB64**
     - optional `name` (Text) = a recipe name (e.g. from an **Ask for Input** action "Name des Rezepts?", may be left empty) — used as the recipe title
10. Add **Get Dictionary Value** `message` from **Contents of URL** → **Show Notification** with it.
11. Share the Shortcut: long-press → **Share → Copy iCloud Link**. Put that link in the app config (`web/src/config.ts`, `SHORTCUT_ICLOUD_URL`) so it shows in Settings, or just send it to the family.

Limits: up to 6 photos per share, at most 4 MB each and 30 MB for the whole request (Cloud Run refuses requests over 32 MB) — keep the **Resize Image → 2000** step, then a photo is ~1 MB. HEIC is accepted too (converted to JPEG on the server). Too big → the Shortcut shows "Zu viele oder zu große Fotos…" (HTTP 413). If a recipe from Instagram arrives without text, share a screenshot of the caption instead.

Not yet tested on a real iPhone — please report what breaks and it'll be adjusted.
