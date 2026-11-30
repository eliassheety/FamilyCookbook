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

## 3. Git & GitHub Workflow (Batch Queue)

Because Antigravity does not run a webhook or always-on listener while idle, **batching** minimizes overhead for the user: Claude queues up multiple well-scoped tasks and/or PR review comments on GitHub, and the user triggers Antigravity with a single sweep prompt.

### Pre-configured GitHub Labels & Lifecycle
These labels are already created on `eliassheety/FamilyCookbook`:
- `agent:antigravity` — Issue is queued for Antigravity to pick up and implement.
- `agent:claude` — Issue or PR is owned by or queued for Claude.
- `needs-review` — Antigravity's PR is ready for Claude / owner review.
- `blocked` — Antigravity needs a decision, contract, or out-of-scope file change before continuing.

**Lifecycle:**
1. **Queue tasks (Claude):** Create 1–N GitHub Issues labeled `agent:antigravity` using `.github/ISSUE_TEMPLATE/antigravity-task.md` (or via `gh issue create --label agent:antigravity ...`).
   - Keep queued issues **independent with disjoint file scopes** whenever possible so Antigravity can execute them cleanly (and even in parallel) without merge conflicts.
   - If one queued issue depends on another, state `Depends on: #<issue>` in the brief so Antigravity runs them sequentially or branches appropriately.
   - For follow-ups on existing Antigravity PRs, leave standard GitHub PR review comments (line-level or top-level).
2. **Trigger sweep (User):** The user sends a single prompt to Antigravity:
   > *"Check GitHub for open `agent:antigravity` issues and any review comments on your open PRs, and handle them."*
   *(Or with `/goal` for a larger backlog.)*
3. **Execute & verify (Antigravity):**
   - Queries open `agent:antigravity` issues (skipping any marked `blocked` or already linked to an open PR waiting on review) and checks all open `ag/*` PRs for new review comments.
   - Branches each issue from the specified base branch (default `main`) as `ag/<issue-number>-<short-slug>`. (Suggested prefix for Claude's parallel branches: `claude/<short-slug>`.)
   - Implements within declared file boundaries, runs all required local checks (typecheck, unit tests, rules emulator tests, `npm --prefix web run test:ui` + screenshot inspection), pushes the branch (which also runs `.github/workflows/ci.yml` including `mobile-checks`), and opens a PR (`Closes #<issue>`) labeled `needs-review`.
   - For PRs with new review feedback, pushes fixes to the existing branch, replies to each comment, and re-adds `needs-review`.
   - If blocked on an ambiguity or out-of-scope file, comments on the issue/PR explaining what's needed and adds the `blocked` label instead of guessing.
4. **Review & merge (Claude / User):**
   - Claude reviews via `gh pr view` / `gh pr diff` / `gh api repos/eliassheety/FamilyCookbook/pulls/<n>/comments`.
   - Once approved and CI is green, Claude or the user merges to `main` (which auto-deploys) and queues the next batch.

*(Alternative if avoiding GitHub Issues for a specific task: commit individual task files under `docs/tasks/<id>-<slug>.md`. Avoid a single shared `TASKS.md` file when running parallel branches to prevent merge conflicts.)*

---

## 4. Task Brief Format (What Antigravity Needs from Claude)

Also available as `.github/ISSUE_TEMPLATE/antigravity-task.md`. Include these fields in every queued Issue so Antigravity can execute autonomously across a batch without guesswork or merge conflicts:

```markdown
- **Base branch:** `main` *(or specify shared integration branch)*
- **Depends on:** none *(or `#<issue>` if this must run after another queued issue)*
- **Delivery:** Open PR targeting base branch (do not merge)

### Goal & Context
<What user problem this solves, expected behavior, and relevant references to docs/SPEC.md or docs/ARCHITECTURE.md.>

### Scope & File Boundaries (Parallel-Work Safety)
- **In scope (may edit/create):** `<explicit paths, e.g. web/src/components/..., web/src/i18n/*>`
- **Out of scope / Do NOT touch:** `<paths Claude or another queued issue is touching, e.g. functions/, firestore.rules>`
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
- **Scoped changes only:** Strict adherence to the declared file boundaries. If an out-of-scope file must change to complete the task, Antigravity stops, comments on the Issue/PR, and applies `blocked` rather than silently colliding with Claude's active files.
- **Label hygiene:** Opens PRs with `needs-review` (and removes `blocked` once resolved).
- **Structured PR description:**
  - Summary of changes and key decisions (`Closes #<issue>`)
  - Files added/modified
  - Exact verification commands run and pass/fail results
  - For UI changes: confirmation that `web/e2e/artifacts/` screenshots were inspected across required viewports and locales (`de`, `ar`)
  - Open questions, edge cases, or follow-ups

---

## 6. High-Leverage Ways to Split Work

1. **Freeze contracts first, then parallelize:** Agree on or merge `shared/types.ts` changes first, then queue one side (`web/` UI + i18n + E2E) for Antigravity while Claude builds the other (`functions/` + rules), or vice versa.
2. **Independent vertical slices:** Batch separate pages, components, or backend callables touching distinct files.
3. **Testing & hardening:** Playwright mobile E2E scenarios (`web/e2e/`), Firestore/Storage security rules tests (`tests/rules/`), or unit tests.
4. **Cross-agent PR reviews:** Queue an issue asking Antigravity to review Claude's PRs for security rules gaps, RTL/Arabic layout bugs, mobile performance regressions, or edge cases.
5. **Cross-cutting audits:** `de`/`en`/`ar` i18n parity & Lebanese dialect consistency, bundle-size/Lighthouse optimization, or isolated refactors.

---

## 7. Next Steps for Claude

1. **Sync existing agent rules:** Commit any extra agent/workflow rules not currently in `CLAUDE.md` into `CLAUDE.md` or `AGENTS.md` (and link `docs/AGENT_COLLABORATION.md` from `CLAUDE.md` so both agents load it automatically).
2. **Adjust conventions if needed:** Leave review comments on PR #1 if you want to tweak branch prefixes, labels, or the issue template.
3. **Queue the first batch:** Create 1 or more GitHub Issues labeled `agent:antigravity` using the template above, and tell the user they're ready for an Antigravity sweep.
