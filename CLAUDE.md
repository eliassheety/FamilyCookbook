# Familienkochbuch — rules for anyone (human or AI) working in this repo

Read docs/SPEC.md, docs/ARCHITECTURE.md and shared/types.ts before changing anything.

## Mobile-first is a hard requirement
The family uses the app almost only on phones (mostly Android, some iPhone), in German, English and Arabic (RTL).
Every UI change must be checked on real phone parameters before it is called done — not only when the owner notices.

- Check at **360×780** (small Android) and **412×915** (Pixel-class), plus 768×1024 tablet, in **de** and **ar** at minimum.
- Run `npm --prefix web run test:ui` (layout checks + Lighthouse mobile budgets). It must pass; CI blocks deploys if it doesn't.
- Look at the screenshots in `web/e2e/artifacts/` yourself before reporting.
- Never let menus, tabs, segmented controls or the bottom nav scroll sideways or clip text. All options must be visible at once.
  Horizontal scrolling is only allowed for content carousels (`data-carousel`), which must visibly peek the next item.
- Tap targets ≥ 44×44 px. Long German words and Arabic RTL must wrap cleanly.
- Performance budgets (mobile, throttled): Performance ≥ 85, LCP ≤ 2.5 s, CLS ≤ 0.1, TBT ≤ 300 ms, initial JS ≤ 300 KB gzip.

## Other standing rules
- All UI strings in de/en/ar; Arabic in natural Lebanese dialect, consistent with web/src/i18n/ar.ts.
- Security rules are the whitelist boundary: every rules change needs tests in tests/rules and
  `npx -y firebase-tools@14 emulators:exec --project demo-kochbuch --only firestore,storage "npm --prefix tests/rules test"` green.
- Never put secrets in the repo. Keys live in GitHub secrets → Google Secret Manager (see docs/SETUP.md).
- Callable functions must keep `invoker: 'public'` (auth is checked in code).
- Every push to main deploys to production (familycookbook-28a20.web.app).
