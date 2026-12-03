# Video "Family Cookbook in 75 seconds": brief for Antigravity

**Owner:** Elias · **Producer:** Antigravity (Gemini) · **Script:** Claude

**One** short showcase video, **about 75 seconds (max. 80 s)**, in **two versions: English and Arabic (Lebanese)** (German version intentionally omitted per owner decision; the app still supports DE/EN/AR and the 22–30 s scene shows the EN/DE/AR recipe translations). The app is simply used, in one continuous flow, with a few short spoken sentences on top. No tutorial, no chapters.

## Rules
- **Only the emulator with invented demo data** (extend `web/e2e/seed.ts` + video seed overlay: hummus with labels `vegetarian` and `quick` alongside `mezze, lebanese, vegan, chickpeas, party`, plus tabbouleh, Wiener Schnitzel, Kaiserschmarrn, ka'ak, and a handwritten notebook page with self-made / CC0 photos). No real family data.
- **Deterministic AI in the emulator — no external AI calls or production credentials during recording:**
  - All recipe translations (EN/DE/AR) and labels in the emulator are **pre-seeded**.
  - The 30–44 s photo-import step uses a **deterministic stubbed draft response** written directly to the Firestore emulator (no demo photo is sent to Google/Anthropic during recording, and every run is reproducible).
  - The recording environment must **never** hold production Firebase credentials. Only the separate voice-over step (`scripts/video/tts.ts`) calls the Gemini TTS API (`GEMINI_API_KEY`).
- **UI language = voice-over language.** English version: app in English; Arabic version: app in Arabic (right to left). On-screen labels come from `web/src/i18n/en.ts` / `ar.ts`. If a label differs, adjust the voice-over, not the app.
- Don't commit the videos to git. Upload them as **GitHub release assets** (`guide-v1`). Commit only the scripts (`scripts/video/`), demo photo assets, and the `.srt` files. Branch `ag/video-guide`, PR as usual.

## Format
- **Portrait 1080×1920**, app recording in a simple phone frame on a calm background in the app theme's colours.
- **≈ 75 s (max. 80 s)** per version, H.264 `-preset veryfast -crf 23`, AAC, `+faststart`, **≤ 15 MB** (for WhatsApp).
- **Subtitles burned in** (≥ 48 px at 1080 px width, max. 2 lines; Arabic right to left in Noto Naskh Arabic with verified Unicode BiDi ordering for embedded Latin words like `Safari` and `Family Cookbook`), plus separate `.srt` files.
- Visible **tap circle** at every tap. Smooth but not hectic: about 0.5 s pause after each tap.
- Music: none, or very quiet and royalty-free.
- Output: `family-cookbook-75s-en.mp4`, `family-cookbook-75s-ar.mp4`.

## Pipeline
1. Playwright against the emulator + seed, like `web/e2e/run.ts`:
   - Android Chrome UA at `412×915` (dpr 2.625) for the main flow and Android install (`InstallBanner` renders automatically on Android UA without `beforeinstallprompt`, and tapping `"Install app"` opens `install.androidSteps`; if showing the native prompt banner state instead, dispatch a synthetic `beforeinstallprompt` via `addInitScript`).
   - iPhone Safari UA at `390×844` (non-standalone, Safari UA matching `isIosSafari` so `openInSafari` warning is not triggered) for the iPhone install part.
   - Record with `recordVideo`, **once per language**.
2. **Voice first:** Gemini TTS per sentence and language (pinned model `gemini-3.8-flash-tts`, documented in `scripts/video/README.md`). The voice should be calm, warm and friendly, not too fast. **Arabic in Lebanese dialect**, not Modern Standard Arabic, and the Arabic voice must sound Lebanese. Measure the durations and fit the recording to them. Never speed up the voice. If the Arabic version runs longer, hold the shots longer.
3. ffmpeg: frame + video + voice + subtitles.
4. One command for future updates: `npm run video -- --lang en|ar`.

## Script (≈ 75 s)

| Time | Picture (actions in the app) | VO English | VO Arabic (Lebanese) |
|---|---|---|---|
| 0–6 s | Home screen with recipe cards, slow scroll through the "New" strip | "This is our Family Cookbook — all the family's recipes in one place." | «هيدا كتاب طبخ العيلة – كل وصفات العيلة بمحل واحد.» |
| 6–22 s | Tap **"Filters"** / **«الفلاتر»** → the label groups appear → choose **"Vegetarian"** / **«نباتي»** and **"Quick"** / **«سريعة»** → fewer cards; briefly highlight the labels on a card. Then search "Hummus" (seeded with `vegetarian` + `quick`) → open the recipe → photo, **"Added by"** / **«أضافها»** → servings `+` → amounts change → tap the heart | "Every recipe is sorted automatically with labels — like vegetarian or quick — so you find the right one in seconds. Open it, change the servings — the amounts adjust automatically." | «كل وصفة بتتصنّف أوتوماتيكياً بتصنيفات – متل نباتي أو سريعة – وهيك بتلاقي اللي بدّك ياه بثواني. افتحها، وغيّر عدد الحصص – والكميات بتتعدّل لحالها.» |
| 22–30 s | Switch the recipe language (English version: EN → AR → **"Original"**; Arabic version: AR → EN → **"الأصل"** via `recipe.showOriginal`) and briefly scroll to **"Original pages"** / **«الصفحات الأصلية»** (`recipe.originalPhotos`, showing the handwritten notebook page) | "Every recipe comes in English, German and Arabic — and the original is always there too." | «كل وصفة موجودة بالعربي والإنكليزي والألماني – والأصل دايماً معها.» |
| 30–44 s | **"Add a recipe"** / **«إضافة وصفة»** → **"Photos"** / **«صور»** → demo photo of a handwritten notebook page → stubbed draft is populated → ingredients and steps appear → **"Save recipe"** / **«احفظ الوصفة»** | "New recipe? Just take a photo of the page from a book or notebook — the AI reads the rest." | «عندك وصفة جديدة؟ صوّر الصفحة من الكتاب أو الدفتر – والباقي بيقراه الذكاء الاصطناعي.» |
| 44–50 s | Back in **"Add a recipe"** / **«إضافة وصفة»** → briefly highlight **"Link or text"** / **«رابط أو نص»** and **"Speak it"** / **«احكي الوصفة»** (no full flow) | "Or share a link — or simply say the recipe out loud." | «أو شارك رابط – أو احكي الوصفة بصوتك وبس.» |
| 50–60 s | **Installing on Android:** Android Chrome UA. Show the banner **"Install Family Cookbook"** / **«ثبّت Family Cookbook»** → tap **"Install app"** / **«تثبيت التطبيق»** → the in-app steps (`install.androidSteps`) appear; highlight each step (~2 s each). If Elias supplies the optional Android phone clip, it replaces the step walk-through. | "To use it like an app on Android, tap 'Install app' and follow the quick menu steps. After that, you can share recipes here from any app." | «لتستعمله متل أي تطبيق عالأندرويد، اكبس «تثبيت التطبيق» واتّبع الخطوات السريعة. وبعدها فيك تشارك وصفات لهون من أي تطبيق.» |
| 60–70 s | **Installing on iPhone:** cut to the iPhone Safari UA (non-standalone). Banner → **"Install app"** / **«تثبيت التطبيق»** → the iOS steps (`install.iosSteps`) appear: share icon → "Add to Home Screen" → "Add", highlighting each step (~2 s each). If Elias supplies the optional iPhone clip, it replaces the step walk-through. | "On iPhone, open the page in Safari, tap the Share button, then 'Add to Home Screen'." | «عالآيفون، افتح الصفحة بـ Safari، اكبس على زر المشاركة، وبعدين «إضافة إلى الشاشة الرئيسية».» |
| 70–75 s | End card: app icon on a home screen + "Family Cookbook" (Arabic version also «كتاب طبخ العيلة») | "And off you go — enjoy your meal!" | «ويلّا – صحتين وعافية!» |

The installation part is deliberately a bit more detailed (≈ 20 s), because it's the step where most people get stuck.

**Elias or a family member checks the Arabic text before the TTS run.** Put the Arabic sentences in the PR, wait for an OK, then generate the voice.

## Phone clips from Elias (≈ 4–5 s each, optional)
Playwright can't record the system dialogs. Elias may optionally record with his phone's built-in screen recording (an English-only phone clip is fine for both versions, with Arabic subtitles on the Arabic version):
- **Android (Chrome):** tap the real installation dialog "Install" → the icon appears on the home screen → tap it → the app opens.
- **iPhone (Safari):** Share → "Add to Home Screen" → "Add" → tap the icon → the app opens.

Notifications off. **Without the clips:** only the in-app steps with highlighting, then the end card. Don't fake the system dialogs.

## Acceptance
- [ ] Two videos (en, ar), each ≈ 75 s (max. 80 s), ≤ 15 MB, portrait 1080×1920, burned-in subtitles ≥ 48 px at 1080 wide (legible on a 360 px phone).
- [ ] Demo data only (emulator + deterministic stubbed draft; no production credentials); every label mentioned is visible exactly when it is spoken.
- [ ] Arabic version: UI right to left, Lebanese voice (`gemini-3.8-flash-tts`), subtitles right to left with verified BiDi ordering for Latin words (`Safari`, `Family Cookbook`); text approved by Elias.
- [ ] Release link (`guide-v1`) + 3 sample frames per language in the PR.
