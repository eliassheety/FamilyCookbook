# AGENTS.md — for AI coding agents (Gemini/Jules, Claude, Codex, …)

The binding project rules are in **CLAUDE.md** — read it completely before doing anything. They apply to every agent.

Short version:
- Read docs/SPEC.md, docs/ARCHITECTURE.md and shared/types.ts first.
- Work on a branch and open a pull request. Never push to `main` directly — every push to `main` deploys to production.
- Mobile-first: `npm --prefix web run test:ui` must pass (360/412 px phones + tablet, de/en/ar). Review the screenshots in `web/e2e/artifacts/`.
- Security rules are the family whitelist: any change to firestore.rules/storage.rules needs tests in tests/rules and a green rules run.
- All UI text in German, English and Lebanese Arabic.
- Never add secrets or API keys to the repo.

Setup for a fresh VM:
```
npm ci --prefix functions && npm ci --prefix web && npm ci --prefix tests/rules
npm --prefix functions run typecheck && npm --prefix functions test
npm --prefix web run typecheck && npm --prefix web test
```

## Review loop (automated)
- **Claude reviews every PR automatically** (`.github/workflows/claude-review.yml`) when it is opened and on every push, and posts one review titled "Review (Claude)" / "Re-review (Claude)" ending in a verdict line. Claude never pushes or merges.
- **Antigravity fixes** review findings on the same branch — for now only when the owner comments `@antigravity fix` on the PR (planned: automatic, max. 2 fix rounds per PR, then the owner decides).
- Only the owner merges. Merge only when the verdict is "OK to merge" and the push run's `mobile-checks` is green.
