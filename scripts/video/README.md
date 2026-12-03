# Family Cookbook — 75-second Showcase Video Pipeline

Generates two portrait (1080×1920, H.264 + AAC, `+faststart`, ≤ 15 MB) showcase videos of Family Cookbook — **English** (`family-cookbook-75s-en.mp4`) and **Lebanese Arabic** (`family-cookbook-75s-ar.mp4`) — plus `.srt` subtitles and sample frames.

## Model & reproducibility
- **Pinned TTS model:** `gemini-3.8-flash-tts` (prebuilt voice `Sulafat`, Lebanese Arabic style direction for `ar`, warm family narration for `en`).
- **Emulator-only & deterministic AI:** The recording runs exclusively against the local Firebase emulators (`demo-kochbuch`) with invented demo recipes and editorial demo photos (`scripts/video/assets/`). All recipe translations (EN/DE/AR) are pre-seeded, and the photo-import step writes a deterministic stubbed draft directly to the Firestore emulator — no external AI calls are made during recording and **no production Firebase credentials** are ever present.
- **Native BiDi subtitles:** Burned-in subtitles (`≥ 50 px` on 1080×1920, max 2 lines) are rendered in Chromium using the bundled `Source Sans 3` and `Noto Naskh Arabic` web fonts, ensuring exact Unicode BiDi ordering for embedded Latin words (`Safari`, `Family Cookbook`) in Arabic RTL.

## Usage

```bash
# English + Arabic (requires GEMINI_API_KEY for real Gemini 3.8 Flash TTS; fails fast if unset)
GEMINI_API_KEY=... npm run video -- --lang en
GEMINI_API_KEY=... npm run video -- --lang ar

# Silent local visual preview without calling TTS API (explicit opt-in)
npm run video -- --lang en --mock-tts --skip-build
```

Outputs:
- `scripts/video/.work/out/family-cookbook-75s-<lang>.mp4` *(gitignored — upload to GitHub Release `guide-v1`)*
- `scripts/video/subtitles-<lang>.srt` *(regenerated with exact TTS timings on every voiced run and uploaded alongside the MP4s)*
- `scripts/video/.work/frames/<lang>/sample-*.png` *(3 sample frames per language)*

## Optional real phone install clips
Playwright cannot capture native OS install dialogs. To splice real screen recordings into the Android / iPhone install sections, drop 4–5 s portrait MP4 clips into `scripts/video/clips/`:
- `android-en.mp4` (and optionally `android-ar.mp4`)
- `ios-en.mp4` (and optionally `ios-ar.mp4`)

If only `-en.mp4` clips are provided, the Arabic build automatically uses them with Arabic subtitles. Without clips, the pipeline records and highlights the app's real in-app install guide steps (`install.androidSteps` / `install.iosSteps`).

## GitHub Actions (automated TTS + Release upload)
Run the **Build Showcase Videos** workflow (`.github/workflows/video-guide.yml`) via **Actions → Run workflow**. It uses `secrets.GEMINI_API_KEY` (no production Firebase credentials), renders both EN and AR videos, uploads them as workflow artifacts, and optionally publishes them to the `guide-v1` GitHub Release.
