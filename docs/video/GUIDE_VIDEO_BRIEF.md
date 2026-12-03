# Video guide "First steps": production brief for Antigravity

**Owner:** Elias · **Producer:** Antigravity (Gemini) · **Script:** Claude · **Status:** ready to produce

A short, friendly video guide for the family, including the older family members, that shows the first steps in Family Cookbook. It is produced **automatically from this script**. Screen recordings are made with Playwright against the emulator with demo data, the voice-over comes from Gemini TTS, and everything is assembled with ffmpeg. Only the two install chapters need a real phone recording from Elias. A machine can't capture the system dialogs of Android or iOS.

---

## 1. Ground rules

1. **Never record production.** Use only the Firebase emulator with **invented demo data**: no real family names, emails, recipes or photos. Demo user "Mira Demo", demo admin "Admin Demo". Build on `web/e2e/seed.ts` and add nice demo recipes there, e.g. hummus, tabbouleh, Wiener Schnitzel, Kaiserschmarrn, ka'ak. Food photos must be self-made or free stock (CC0). Mark the source in `docs/video/CREDITS.md`.
2. **On-screen labels come from the code.** The button names in the script below are indicative. The source of truth is `web/src/i18n/{de,en,ar}.ts`. If a label differs, adjust the voice-over text, **not** the app.
3. **Large files don't go into git.** Commit only scripts (`scripts/video/`), subtitles (`.srt`) and this brief. Upload the finished videos as **GitHub release assets** (tag `guide-v1`) and put the link in the PR.
4. **Branch + PR** as usual (`ag/video-guide`). The Claude review checks the scripts.

## 2. Format

| | |
|---|---|
| Aspect ratio | **Portrait 1080×1920**, phone-friendly and shareable on WhatsApp |
| Layout | App recording **inside a simple phone frame** on a warm, calm background in the app theme's colours (Cedar & Copper). Chapter title at the top, subtitles at the bottom. |
| Length | **6 chapters, 20–50 s each**, about 3–4 min in total. Each chapter as its own file + one full video. |
| Languages | **German** (master, text below) → then **Arabic (Lebanese)** and **English**. The UI in the recording is **always in the same language as the voice-over**. |
| Subtitles | **Always burned in** (many watch without sound): large font, max. 2 lines, high contrast. Arabic right to left. Also provide them as a separate `.srt`. |
| Pace | Slow. Each action finishes **before** the voice talks about the next one. Pause ≥ 1 s after each tap. |
| Tap marker | A visible circle or ripple at every tap (inject CSS/JS during recording) so viewers can see where to tap. |
| Highlight | Draw a soft frame around the element being discussed for 1–2 s before tapping it. |
| Music | Preferably none. If any, very quiet and royalty-free (≤ -28 LUFS under the voice). |
| Encoding | H.264, `-preset veryfast -crf 23`, AAC 128k, `+faststart`. Aim for **≤ 15 MB per chapter** so it fits in WhatsApp. |

## 3. Pipeline (automated)

```
scripts/video/
  scenes.ts         # scene list = machine-readable version of section 5 (id, lang, voText, actions)
  record.ts         # Playwright: emulator + seed, 412x915 @dpr 2.625, Android Chrome UA, recordVideo per scene
  tts.ts            # Gemini TTS per scene → scene-<id>-<lang>.wav, write duration to a manifest
  assemble.sh       # ffmpeg: frame + title + video + voice + burned-in subtitles; per chapter + full
  make-srt.ts       # .srt from voText + TTS durations
```

1. **Start the demo environment:** reuse the emulator setup from `web/e2e/run.ts` / `serve.ts` (same ports and `E2E_PORT_OFFSET` logic), with the seed extended by the demo recipes.
2. **Voice first, then picture:** generate the TTS audio per scene first and measure its length. The recording of that scene must last at least as long, so wait in the script with `waitForTimeout` or hold the last frame. **Never speed up or cut the voice.**
3. **Recording:** Playwright `recordVideo`, `slowMo ≈ 250 ms`, light mode, no notifications or banners. Set the language through the app's own language switch, as a user would, or through the stored setting.
4. **TTS (Gemini API):**
   - Check the current TTS model on ai.google.dev, because model names change. Use a calm, warm, friendly voice and speak slowly (style prompt e.g. *"speak slowly, warmly and clearly, like explaining something to your grandmother"*).
   - **Arabic in Lebanese dialect**, consistent with `web/src/i18n/ar.ts`, not Modern Standard Arabic.
   - Use the existing secret `GEMINI_API_KEY` locally or in a workflow job and **never commit it**.
5. **Assembly** with ffmpeg as described in section 2. Chapter title as a short intro card (1.5 s) per chapter.
6. **Check:** watch every chapter yourself. The voice must match the picture, no label may be cut off, and Arabic must be right to left. Then make the PR with sample screenshots (one frame per chapter) and the release link.

## 4. Phone recording by Elias (only chapter 2)

Playwright can't record system dialogs. Elias records these two short clips **on his phone with the built-in screen recording** and puts them in `docs/video/raw/` locally (not in git) or hands them over:

- **Android (Chrome):** open the app link → in the app tap **"Install"** (or Chrome menu ⋮ → "Install app") → confirm → go back to the home screen, the icon is there → open it with one tap.
- **iPhone (Safari):** open the app link **in Safari** → Share button (square with arrow) → **"Add to Home Screen"** → "Add" → the icon is on the home screen → open it.
- Also an Android clip of **"Share → Family Cookbook"** from another app (e.g. a recipe page in Chrome or Instagram) for chapter 5b.

Tips: turn off Do Not Disturb, notifications and the status-bar clock if possible, and set the phone language to match the video language. If no clip is available: replace the chapter with **3–4 illustrated still frames** (screenshot + arrow + text) and mark it `TODO` in the PR.

---

## 5. Script (German master)

Format per scene: **Picture** = what is shown or done · **VO** = voice-over (spoken exactly like this, same as the subtitle).

### Chapter 0: Intro (≈ 10 s) — `00-intro`
- **Picture:** Home screen with several recipe cards, slow scroll, logo/title "Family Cookbook".
- **VO:** „Willkommen im Familien-Kochbuch! Hier sammeln wir unsere Rezepte – von Omas Heft bis zum Instagram-Video. In ein paar Minuten zeig ich dir, wie alles geht."

### Chapter 1: Getting in (≈ 35 s) — `01-zugang`
1. **Picture:** Sign-in page → tap "Sign in with Google" → (emulator) choose the demo account.
   **VO:** „Öffne den Link, den du von uns bekommen hast, und melde dich mit deinem Google-Konto an."
2. **Picture:** The "no access yet" page → fill in the message field ("I'm Mira, Sami's cousin") → tap **"Zugang anfragen"**.
   **VO:** „Beim ersten Mal kennt dich das Kochbuch noch nicht. Schreib kurz, wer du bist, und tipp auf ‚Zugang anfragen'."
3. **Picture:** Switch to the admin view: "Zugangsanfragen" → **"Freischalten"**. Back to Mira: the home screen loads.
   **VO:** „Ein Admin aus der Familie schaltet dich frei – und schon bist du drin."

### Chapter 2: Putting it on your phone (≈ 45 s) — `02-installieren` *(phone recording, see section 4)*
1. **Picture:** Android clip.
   **VO:** „Damit du das Kochbuch wie eine App öffnen kannst, holst du es auf den Startbildschirm. Auf Android tippst du auf ‚Installieren' und bestätigst."
2. **Picture:** iPhone clip.
   **VO:** „Am iPhone öffnest du den Link in Safari, tippst unten auf das Teilen-Symbol und dann auf ‚Zum Home-Bildschirm'."
3. **Picture:** Icon on the home screen, it opens.
   **VO:** „Ab jetzt findest du das Kochbuch hier – mit einem Tipp."

### Chapter 3: Browsing recipes (≈ 50 s) — `03-stoebern`
1. **Picture:** Home screen: highlight the "New" strip, scroll slowly through the cards.
   **VO:** „Oben siehst du die neuesten Rezepte der Familie. Darunter findest du alle anderen."
2. **Picture:** Type "Hummus" into search → results. Then **"Filter"** → choose a label, e.g. "vegetarisch" → fewer cards.
   **VO:** „Such nach einem Namen – oder tipp auf ‚Filter' und wähl zum Beispiel ‚vegetarisch' oder ‚schnell'."
3. **Picture:** Open a recipe: photo, "Hinzugefügt von", source. Change the servings with + → amounts adjust.
   **VO:** „Im Rezept siehst du, wer es hinzugefügt hat und woher es kommt. Mit Plus und Minus passt du die Portionen an – die Mengen rechnen sich mit."
4. **Picture:** Tap the heart → "Favorit". Turn on **"Bildschirm anlassen"**.
   **VO:** „Mit dem Herz merkst du dir ein Rezept. Und beim Kochen sorgt ‚Bildschirm anlassen' dafür, dass dein Handy nicht ausgeht."

### Chapter 4: Language and text size (≈ 35 s) — `04-sprache`
1. **Picture:** Language switch on the home screen: Deutsch → العربية → the interface changes to right to left → back.
   **VO:** „Das Kochbuch spricht Deutsch, Englisch und Arabisch. Hier stellst du deine Sprache um."
2. **Picture:** In a recipe: tap the DE / EN / AR switch, then **"Original zeigen"** (e.g. the handwritten Arabic page).
   **VO:** „Jedes Rezept wird automatisch übersetzt. Und mit ‚Original zeigen' siehst du immer, wie es ursprünglich geschrieben war."
3. **Picture:** Settings → **"Schriftgröße"** → set to large → recipe text visibly larger.
   **VO:** „Ist dir die Schrift zu klein? In den Einstellungen unter ‚Schriftgröße' machst du alles größer."

### Chapter 5: Adding a recipe (≈ 50 s + 20 s) — `05-hinzufuegen`
1. **Picture:** Tap the + / "Rezept hinzufügen" → briefly show the four options: **"Link oder Text"**, **"Fotos"**, **"Einsprechen"**, **"Selbst eintippen"**.
   **VO:** „Ein neues Rezept fügst du hier hinzu – als Link, als Foto, gesprochen oder selbst getippt."
2. **Picture:** **"Fotos"** → choose a demo photo of a cookbook page from the gallery (fixture) → upload → the draft is read.
   **VO:** „Am einfachsten: Fotografier die Seite aus dem Buch oder dem Heft. Die KI liest das Rezept für dich – auch Handschrift und Arabisch."
3. **Picture:** Draft page: title, ingredients and steps filled in → change an amount → **"Erst mal nur für mich"** is visible → save.
   **VO:** „Schau kurz drüber und verbessere, was nicht stimmt. Willst du es erst ausprobieren? Dann wähl ‚Erst mal nur für mich' – die Familie sieht es erst, wenn du es teilst."
4. **Picture:** **"Einsprechen"** → (demo audio as the microphone fixture) record → "Fertig" → draft.
   **VO:** „Oder du sprichst das Rezept einfach ein – so, wie du es jemandem in der Küche erklären würdest."

**Chapter 5b: Sharing from other apps (≈ 20 s)** — `05b-teilen` *(Android phone clip, see section 4)*
- **VO:** „Rezept auf Instagram oder einer Webseite gefunden? Tipp auf ‚Teilen' und wähl ‚Family Cookbook' – fertig."

### Chapter 6: Wrap-up (≈ 15 s) — `06-abschluss`
- **Picture:** Recipe with comments: a comment with a photo of the cooked dish, @mention.
- **VO:** „Unter jedem Rezept kannst du Fragen stellen und Fotos von deinem Ergebnis zeigen. Viel Spaß beim Kochen – und teil deine Rezepte mit uns!"

---

## 6. Translations
- **Arabic:** natural **Lebanese**, warm and simple, same tone as `ar.ts` ("كتاب طبخ العيلة"). **Elias or a family member checks the Arabic text before the TTS run.** Put the text in the PR, then generate audio.
- **English:** simple and friendly, same content.
- Translate the UI labels **not freely**: take them exactly from `en.ts` / `ar.ts`.

## 7. Acceptance criteria
- [ ] 7 chapter files + 1 full video per language (de; ar and en once the text is approved).
- [ ] No real data visible; demo data only.
- [ ] Voice and picture in sync, no cut-off sentences, subtitles legible on a 360 px phone.
- [ ] Every label mentioned is visible on screen exactly when it is spoken.
- [ ] Arabic: UI right to left, Lebanese voice-over, subtitles right to left.
- [ ] Videos as a GitHub release asset, ≤ 15 MB per chapter; scripts + .srt in the PR.
- [ ] `scripts/video/README.md`: how to regenerate the video after UI changes with one command (`npm run video -- --lang de`).
