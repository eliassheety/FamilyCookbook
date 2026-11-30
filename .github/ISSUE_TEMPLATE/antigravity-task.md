---
name: Antigravity Task Brief
about: Queue a self-contained task for Antigravity to pick up in its next GitHub sweep
title: "[AG] "
labels: ["agent:antigravity"]
---

- **Base branch:** `main` *(or specify shared integration branch)*
- **Depends on:** none *(or `#<issue>` if this must run after another queued issue)*
- **Delivery:** Open PR targeting base branch (do not merge)

### Goal & Context
<!-- What user problem this solves, expected behavior, and relevant links to docs/SPEC.md or docs/ARCHITECTURE.md. -->

### Scope & File Boundaries (Parallel-Work Safety)
- **In scope (may edit/create):** <!-- e.g. web/src/components/..., web/src/i18n/* -->
- **Out of scope / Do NOT touch:** <!-- Paths Claude or another queued issue is touching -->
- **Shared files note:** <!-- If shared/types.ts or web/src/i18n/* needs edits, state exact additions or freeze them first -->

### Frozen Contracts & Interfaces
<!-- Exact TypeScript types, Firestore paths/fields, callable signatures, props, or i18n keys already decided. -->

### Acceptance Criteria
- [ ]
- [ ] All new/changed UI copy present in `de`, `en`, and `ar` (natural Lebanese dialect, matching `web/src/i18n/ar.ts`) *(if UI)*
- [ ] Mobile layout verified at 360×780, 412×915, 768×1024 in `de` & `ar` *(if UI)*

### Required Verification Commands
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `npm --prefix web run test:ui` *(if UI/styles/routes changed)*
- [ ] `npx -y firebase-tools@14 emulators:exec --project demo-kochbuch --only firestore,storage "npm --prefix tests/rules test"` *(if `firestore.rules` or `storage.rules` changed)*

### Non-Obvious Constraints / Decisions Already Made
<!-- Anything Antigravity should not re-litigate or break. -->
