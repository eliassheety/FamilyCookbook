# Video "Family Cookbook in 75 seconds": brief for Antigravity

**Owner:** Elias · **Producer:** Antigravity (Gemini) · **Script:** Claude

**One** short showcase video, **about 75 seconds (max. 80 s)**, in **two versions: English and Arabic (Lebanese)**. The app is simply used, in one continuous flow, with a few short spoken sentences on top. No tutorial, no chapters.

## Rules
- **Only the emulator with invented demo data** (extend `web/e2e/seed.ts`: hummus, tabbouleh, Wiener Schnitzel, Kaiserschmarrn, ka'ak with nice CC0 or self-made photos). No real family data.
- **UI language = voice-over language.** English version: app in English; Arabic version: app in Arabic (right to left). On-screen labels come from `web/src/i18n/en.ts` / `ar.ts`. If a label differs, adjust the voice-over, not the app.
- Don't commit the videos to git. Upload them as **GitHub release assets** (`guide-v1`). Commit only the scripts (`scripts/video/`) and the `.srt` files. Branch `ag/video-guide`, PR as usual.

## Format
- **Portrait 1080×1920**, app recording in a simple phone frame on a calm background in the app theme's colours.
- **≈ 75 s (max. 80 s)** per version, H.264 `-preset veryfast -crf 23`, AAC, `+faststart`, **≤ 15 MB** (for WhatsApp).
- **Subtitles burned in** (large, max. 2 lines; Arabic right to left in an Arabic font such as Noto Naskh Arabic), plus separate `.srt` files.
- Visible **tap circle** at every tap. Smooth but not hectic: about 0.5 s pause after each tap.
- Music: none, or very quiet and royalty-free.
- Output: `family-cookbook-75s-en.mp4`, `family-cookbook-75s-ar.mp4`.

## Pipeline
1. Playwright against the emulator + seed, like `web/e2e/run.ts`: Android Chrome UA at `412×915` (dpr 2.625) and iPhone Safari UA at `390×844` for the iPhone part. Record with `recordVideo`, **once per language**.
2. **Voice first:** Gemini TTS per sentence and language (check the current TTS model on ai.google.dev). The voice should be calm, warm and friendly, not too fast. **Arabic in Lebanese dialect**, not Modern Standard Arabic, and the Arabic voice must sound Lebanese. Measure the durations and fit the recording to them. Never speed up the voice. If the Arabic version runs longer, hold the shots longer.
3. ffmpeg: frame + video + voice + subtitles.
4. One command for future updates: `npm run video -- --lang en|ar`.

## Script (≈ 75 s)

| Time | Picture (actions in the app) | VO English | VO Arabic (Lebanese) |
|---|---|---|---|
| 0–6 s | Home screen with recipe cards, slow scroll through the "New" strip | "This is our Family Cookbook — all the family's recipes in one place." | «هيدا كتاب طبخ العيلة – كل وصفات العيلة بمحل واحد.» |
| 6–22 s | Tap **"Filters"** / **«الفلاتر»** → the label groups appear → choose **"Vegetarian"** / **«نباتي»** and **"Quick"** / **«سريعة»** → fewer cards; briefly highlight the labels on a card. Then search "Hummus" → open the recipe → photo, **"Added by"** → servings + → amounts change → tap the heart | "Every recipe is sorted automatically with labels — like vegetarian or quick — so you find the right one in seconds. Open it, change the servings — the amounts adjust automatically." | «كل وصفة بتتصنّف أوتوماتيكياً بتصنيفات – متل نباتي أو سريعة – وهيك بتلاقي اللي بدّك ياه بثواني. افتحها، وغيّر عدد الحصص – والكميات بتتعدّل لحالها.» |
| 22–30 s | Switch the recipe language (English version: EN → AR → back to EN; Arabic version: AR → EN → back to AR) → **"Show original"** / **«اعرض الأصل»** (handwritten page) | "Every recipe comes in English, German and Arabic — and the original is always there too." | «كل وصفة موجودة بالعربي والإنكليزي والألماني – والأصل دايماً معها.» |
| 30–44 s | **"Add recipe"** / **«إضافة وصفة»** → **"Photos"** / **«صور»** → demo photo of a cookbook page → draft is read → ingredients and steps appear → **"Save"** / **«حفظ»** | "New recipe? Just take a photo of the page from a book or notebook — the AI reads the rest." | «عندك وصفة جديدة؟ صوّر الصفحة من الكتاب أو الدفتر – والباقي بيقراه الذكاء الاصطناعي.» |
| 44–50 s | Back in "Add a recipe" → briefly highlight **"Link or text"** / **«رابط أو نص»** and **"Speak it"** / **«احكي الوصفة»** (no full flow) | "Or share a link — or simply say the recipe out loud." | «أو شارك رابط – أو احكي الوصفة بصوتك وبس.» |
| 50–60 s | **Installing on Android:** Android Chrome UA. Show the banner **"Install Family Cookbook"** / **«ثبّت Family Cookbook»** → tap **"Install app"** / **«تثبيت التطبيق»** → the in-app steps (`install.androidSteps`) appear; highlight each for about 2 s. Then the Android phone clip from Elias (see below). | "To use it like an app on Android, tap 'Install app' and confirm. After that, you can share recipes here from any app." | «لتستعمله متل أي تطبيق عالأندرويد، اكبس «تثبيت التطبيق» وأكّد. وبعدها فيك تشارك وصفات لهون من أي تطبيق.» |
| 60–70 s | **Installing on iPhone:** cut to the iPhone Safari UA. Banner → **"Install app"** → the iOS steps (`install.iosSteps`) appear: share icon → "Add to Home Screen" → "Add", highlighting each step. Then the iPhone phone clip. | "On iPhone, open the page in Safari, tap the Share button, then 'Add to Home Screen'." | «عالآيفون، افتح الصفحة بـ Safari، اكبس على زر المشاركة، وبعدين «إضافة إلى الشاشة الرئيسية».» |
| 70–75 s | End card: app icon on a home screen + "Family Cookbook" (Arabic version also «كتاب طبخ العيلة») | "And off you go — enjoy your meal!" | «ويلّا – صحتين وعافية!» |

The installation part is deliberately a bit more detailed (≈ 20 s), because it's the step where most people get stuck.

**Elias or a family member checks the Arabic text before the TTS run.** Put the Arabic sentences in the PR, wait for an OK, then generate the voice.

## Phone clips from Elias (≈ 4–5 s each, optional but recommended)
Playwright can't record the system dialogs. Elias records with his phone's built-in screen recording, **once in English and once in Arabic phone language**, or only in English if that's too much effort:
- **Android (Chrome):** tap the real installation dialog "Install" → the icon appears on the home screen → tap it → the app opens.
- **iPhone (Safari):** Share → "Add to Home Screen" → "Add" → tap the icon → the app opens.

Notifications off. **Without the clips:** only the in-app steps with highlighting, then the end card. Don't fake the system dialogs.

## Acceptance
- [ ] Two videos (en, ar), each ≈ 75 s (max. 80 s), ≤ 15 MB, portrait, subtitles legible on a 360 px phone.
- [ ] Demo data only; every label mentioned is visible exactly when it is spoken.
- [ ] Arabic version: UI right to left, Lebanese voice, subtitles right to left; text approved by Elias.
- [ ] Release link + 3 sample frames per language in the PR.
