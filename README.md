# Familienkochbuch

A private, shared family cookbook. Add recipes by tapping **Share** in any app (Instagram, TikTok, browser, photos) — the app reads them (also handwritten pages, Arabic and Arabizi), translates them into German, English and Arabic, labels them automatically and lets you correct everything before saving.

- **Setup (one-time):** [docs/SETUP.md](docs/SETUP.md)
- **iPhone share button:** [docs/IPHONE_SHORTCUT.md](docs/IPHONE_SHORTCUT.md)
- **What it does:** [docs/SPEC.md](docs/SPEC.md)
- **How it's built:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

Stack: React PWA (`web/`), Firebase Auth/Firestore/Storage/Functions (`functions/`), Claude API for reading and translating recipes. Every push to `main` deploys automatically via GitHub Actions.
