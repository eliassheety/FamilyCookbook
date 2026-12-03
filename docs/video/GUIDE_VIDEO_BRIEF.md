# Video "Family Cookbook in 1 minute": brief for Antigravity

**Owner:** Elias · **Producer:** Antigravity (Gemini) · **Script:** Claude

**One** short showcase video, **at most 60 seconds**. The app is simply used, in one continuous flow, with a few short spoken sentences on top. No tutorial, no chapters.

## Rules
- **Only the emulator with invented demo data** (extend `web/e2e/seed.ts`: hummus, tabbouleh, Wiener Schnitzel, Kaiserschmarrn, ka'ak with nice CC0 or self-made photos). No real family data.
- On-screen labels come from `web/src/i18n/*.ts`. If a label differs, adjust the voice-over, not the app.
- Don't commit the video to git. Upload it as a **GitHub release asset** (`guide-v1`). Commit only the scripts (`scripts/video/`) and the `.srt` file. Branch `ag/video-guide`, PR as usual.

## Format
- **Portrait 1080×1920**, app recording in a simple phone frame on a calm background in the app theme's colours.
- **≤ 60 s**, H.264 `-preset veryfast -crf 23`, AAC, `+faststart`, **≤ 15 MB** (for WhatsApp).
- **Subtitles burned in** (large, max. 2 lines), plus a separate `.srt`.
- Visible **tap circle** at every tap. Smooth but not hectic: about 0.5 s pause after each tap.
- Music: none, or very quiet and royalty-free.
- **German** first; **Lebanese Arabic** and English afterwards. Elias checks the Arabic text before the voice is generated. UI language = voice-over language.

## Pipeline
1. Playwright (`412×915`, dpr 2.625, Android Chrome UA) against the emulator + seed, like `web/e2e/run.ts`, recording with `recordVideo`.
2. **Voice first:** Gemini TTS per sentence (check the current TTS model on ai.google.dev; calm, warm, friendly voice). Measure the durations and fit the recording to them. Never speed up the voice.
3. ffmpeg: frame + video + voice + subtitles → `family-cookbook-1min-<lang>.mp4`.
4. One command for future updates: `npm run video -- --lang de`.

## Script (≈ 55 s, German master)

| Time | Picture (actions in the app) | Voice-over |
|---|---|---|
| 0–6 s | Home screen with recipe cards, slow scroll through the "New" strip | „Das ist unser Familien-Kochbuch – alle Rezepte der Familie an einem Ort." |
| 6–16 s | Search "Hummus" → open the recipe → photo, "Hinzugefügt von" → servings + → amounts change → tap the heart | „Rezept suchen, öffnen, Portionen anpassen – die Mengen rechnen sich mit." |
| 16–24 s | In the recipe tap DE → AR (layout switches to right to left) → **"Original zeigen"** (handwritten page) | „Jedes Rezept gibt's auf Deutsch, Englisch und Arabisch – und das Original immer dazu." |
| 24–40 s | **+ / "Rezept hinzufügen"** → **"Fotos"** → demo photo of a cookbook page → draft is read → ingredients and steps appear → **Save** | „Neues Rezept? Einfach die Seite aus Buch oder Heft fotografieren – den Rest liest die KI." |
| 40–48 s | Back in "Rezept hinzufügen" → briefly highlight **"Link oder Text"** and **"Einsprechen"** (no full flow) | „Oder einen Link teilen – oder das Rezept einfach einsprechen." |
| 48–55 s | In-app **"Installieren"** button highlighted → end card: app icon + "Family Cookbook" + "Link bei Elias" | „Auf den Startbildschirm holen – und los geht's. Guten Appetit!" |

Optional: if Elias provides a **≤ 5 s** phone clip (icon on the home screen tapped → app opens), use it instead of the end card. No other phone recordings needed.

## Acceptance
- [ ] ≤ 60 s, ≤ 15 MB, portrait, subtitles legible on a 360 px phone.
- [ ] Demo data only; every label mentioned is visible exactly when it is spoken.
- [ ] Arabic version: UI right to left, Lebanese voice, subtitles right to left (after the text is approved).
- [ ] Release link + 3 sample frames in the PR.
