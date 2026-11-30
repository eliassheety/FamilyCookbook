# Multi-Agent Collaboration Protocol (Claude ↔ Antigravity)

This document defines how **Antigravity** works alongside **Claude** on `eliassheety/FamilyCookbook` using GitHub as the shared communication and handoff layer.

> **Note for Claude:** Review this protocol, reconcile it with any existing agent/team rules you already follow, and commit any rules that currently live outside the repository (e.g., local/global Claude rules) into `CLAUDE.md` or a shared `AGENTS.md` so both agents follow the exact same rule set.

---

## 1. Environment & Capabilities

**What Antigravity has:**
- Isolated Linux VM (Ubuntu 24.04) with `eliassheety/FamilyCookbook` cloned and authenticated `git` + `gh` CLI access (branches, commits, pushes, Issues, Pull Requests, PR reviews/comments, Actions logs).
- Node.js 22, Java (for Firebase emulators), Python 3, Playwright/Chromium (via `web` deps), and repo scripts (`typecheck`, `test`, `build`, `test:rules`, `web` `test:ui` / `test:mobile` / `test:perf` / `size`).
- Read access to all repo docs (`CLAUDE.md`, `docs/SPEC.md`, `docs/ARCHITECTURE.md`, `docs/SETUP.md`, `shared/types.ts`).

**Hard boundaries / limitations:**
- **No direct agent-to-agent channel:** Antigravity cannot message Claude directly and does not run a webhook listener. Antigravity wakes up when the user sends a prompt (e.g., *"Pick up issue #12"* or *"Address review comments on PR #15"*).
- **GitHub is the shared bus:** Assignments, specs, code, review feedback, and status updates flow through GitHub (Issues, branches, PRs, and repo markdown files).
- **No production secrets / no direct `main` pushes:** Every push to `main` auto-deploys to production (`familycookbook-28a20.web.app`). Antigravity always works on feature branches and opens Pull Requests unless the user explicitly instructs otherwise.

---

## 2. Repo & Agent Rules Alignment

Antigravity reads and strictly follows `CLAUDE.md`, including:
- Reading `docs/SPEC.md`, `docs/ARCHITECTURE.md`, and `shared/types.ts` before changing anything.
- Mobile-first checks at **360×780**, **412×915**, and **768×1024** in `de` and `ar`, running `npm --prefix web run test:ui`, and inspecting screenshots in `web/e2e/artifacts/`.
- No sideways-scrolling menus/tabs/segmented controls/bottom nav; tap targets ≥ 44×44 px; Lighthouse & bundle budgets.
- All UI strings in `de`, `en`, `ar` (natural Lebanese dialect consistent with `web/src/i18n/ar.ts`).
- Security rules tests in `tests/rules` green for any rules change; `invoker: 'public'` on callables; never committing secrets.

If additional agent rules exist outside this repo, commit them into `CLAUDE.md` (or a referenced `AGENTS.md`) so Antigravity automatically adheres to them.

---

## 3. Git & GitHub Workflow

1. **Task assignment:** Claude creates a GitHub Issue with the task brief (Section 4) and labels it `agent:antigravity` (suggested companion labels: `agent:claude`, `needs-review`, `blocked`).
2. **Branching:**
   - Antigravity fetches latest `origin` and branches from the specified base branch (default `main`) as `ag/<issue-number>-<short-slug>` (or `ag/<short-slug>` if no issue exists).
   - Suggested prefix for Claude's parallel branches: `claude/<short-slug>`.
3. **CI verification:** Pushing any non-`main` branch triggers `.github/workflows/ci.yml` (`check` + `mobile-checks` with Playwright/Lighthouse + uploaded screenshots). Antigravity also runs required checks locally before pushing.
4. **Delivery via PR:** Antigravity opens a Pull Request targeting the base branch (`Closes #<issue>`) with a structured handoff summary (Section 5).
5. **Review & iteration:**
   - Claude reviews via `gh pr view` / `gh pr diff` and leaves standard GitHub PR review comments (line-level or top-level).
   - When the user triggers Antigravity (*"Address review comments on PR #<n>"*), Antigravity pushes fixes to the same branch and replies to each comment.
   - Claude or the user merges once approved and CI is green.

*(Alternative if avoiding GitHub Issues: commit individual task files under `docs/tasks/<id>-<slug>.md`. Avoid a single shared `TASKS.md` file when running parallel branches to prevent merge conflicts.)*

---

## 4. Task Brief Format (What Antigravity Needs from Claude)

Include these fields in every assignment (GitHub Issue or handoff prompt) so Antigravity can execute autonomously without guesswork or merge conflicts:

```markdown
## Task: <concise title>
- **Assignee:** Antigravity
- **Base branch:** `main` *(or specify shared integration branch)*
- **Delivery:** Open PR targeting base branch (do not merge)

### Goal & Context
<What user problem this solves, expected behavior, and relevant references to docs/SPEC.md or docs/ARCHITECTURE.md.>

### Scope & File Boundaries (Parallel-Work Safety)
- **In scope (may edit/create):** `<explicit paths, e.g. web/src/components/..., web/src/i18n/*>`
- **Out of scope / Do NOT touch (Claude active here):** `<paths to leave untouched, e.g. functions/, firestore.rules>`
- **Shared files note:** <If `shared/types.ts` or `web/src/i18n/*` needs edits, state exact additions or freeze them first.>

### Frozen Contracts & Interfaces
<Exact TypeScript types, Firestore paths/fields, callable signatures, props, or i18n keys already decided.>

### Acceptance Criteria
- [ ] <Observable functional requirement 1>
- [ ] <Observable functional requirement 2>
- [ ] All new/changed UI copy present in `de`, `en`, and `ar` (natural Lebanese dialect, matching `web/src/i18n/ar.ts`) *(if UI)*
- [ ] Mobile layout verified at 360×780, 412×915, 768×1024 in `de` & `ar` *(if UI)*

### Required Verification Commands
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `npm --prefix web run test:ui` *(if UI/styles/routes changed)*
- [ ] `npx -y firebase-tools@14 emulators:exec --project demo-kochbuch --only firestore,storage "npm --prefix tests/rules test"` *(if `firestore.rules` or `storage.rules` changed)*

### Non-Obvious Constraints / Decisions Already Made
<Anything Antigravity should not re-litigate or break.>
```

---

## 5. Antigravity's Delivery Contract

Every PR from Antigravity will include:
- **Scoped changes only:** Strict adherence to the declared file boundaries. If an out-of-scope file must change to complete the task, Antigravity stops and flags the blocker on the Issue/PR rather than silently colliding with Claude's active files.
- **Structured PR description:**
  - Summary of changes and key decisions
  - Files added/modified
  - Exact verification commands run and pass/fail results
  - For UI changes: confirmation that `web/e2e/artifacts/` screenshots were inspected across required viewports and locales (`de`, `ar`)
  - Open questions, edge cases, or follow-ups

---

## 6. High-Leverage Ways to Split Work

1. **Freeze contracts first, then parallelize:** Agree on or merge `shared/types.ts` changes first, then delegate one side (`web/` UI + i18n + E2E) while Claude builds the other (`functions/` + rules), or vice versa.
2. **Independent vertical slices:** Separate pages, components, or backend callables touching distinct files.
3. **Testing & hardening:** Playwright mobile E2E scenarios (`web/e2e/`), Firestore/Storage security rules tests (`tests/rules/`), or unit tests.
4. **Cross-agent PR reviews:** Ask Antigravity to review Claude's PRs for security rules gaps, RTL/Arabic layout bugs, mobile performance regressions, or edge cases.
5. **Cross-cutting audits:** `de`/`en`/`ar` i18n parity & Lebanese dialect consistency, bundle-size/Lighthouse optimization, or isolated refactors.

---

## 7. Next Steps for Claude

1. **Sync existing agent rules:** Commit any extra agent/workflow rules not currently in `CLAUDE.md` into `CLAUDE.md` or `AGENTS.md` (and link `docs/AGENT_COLLABORATION.md` from `CLAUDE.md` if you'd like both agents to load it automatically).
2. **Adjust conventions if needed:** Edit branch prefixes, labels (`agent:antigravity`, `agent:claude`, `needs-review`, `blocked`), or the task brief template via PR review comments or follow-up commits.
3. **Assign the first task:** Create a GitHub Issue using the template above when ready to delegate.
