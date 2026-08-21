# Trip Dialed Stack & Structure Audit

**Date:** 2026-08-21  
**Status:** Current-state assessment  
**Scope:** Dependency health, stack/toolchain choices, repository structure, build pipeline, test infrastructure, and documentation accuracy  
**Verdict:** The architecture is **sound and unusually disciplined** for this class of application. Layering, security seams, and gate tooling are real and coherent. Debt is concentrated in one rogue dependency (source of nearly all reported vulnerabilities), a missing configuration template, MongoDB driver duplication, and the two mega-view files already covered by the decomposition plan.

Companion documents: `docs/architecture-security-legacy-audit-2026-08.md` (architecture/security/legacy migration), `docs/god-file-decomposition-plan.md` (extraction sequencing), `docs/threat-model.md`.

---

## 1. Evidence base

Findings below were produced by direct inspection on branch `polishing` (HEAD `34d2a7a2`):

| Command / check | Result |
|---|---|
| `node --version` | v26.5.1 (engines: `>=22.12.0`) |
| `npm ls mongodb mongoose express zod` | express@4.22.2, mongodb@7.5.0, mongoose@7.8.10, zod@4.4.3 |
| `npm ls mongodb` (full tree) | mongoose@7.8.10 → **mongodb@5.9.2** nested under top-level **mongodb@7.5.0** |
| `npm ls docker` | docker@1.0.0 installed at top level |
| grep for `require('docker')` / `from 'docker'` across `server/`, `src/`, `js/`, `scripts/` | **zero imports** |
| `npm audit --omit=dev` | **31 vulnerabilities (1 low, 10 moderate, 14 high, 6 critical)** |
| `wc -l` over largest sources | see §4.4 |
| `.env.example` presence | **missing** (README references it; `.gitignore` whitelists it) |

---

## 2. Stack inventory

| Layer | Technology | Assessment |
|---|---|---|
| Runtime | Node ≥22.12 (running v26.5.1) | ✅ Modern; engines pinned |
| HTTP server | Express 4.22 | ✅ Stable major; no need to rush Express 5 |
| ODM / DB | Mongoose 7.8 + native `mongodb` driver 7.5 + MongoDB 7 (Docker dev container) | ⚠️ Driver duplication (§4.3) |
| Validation | Zod 4.4 (RPC schemas) | ✅ Current major |
| Auth | Passport 0.6 (local + Google OAuth20), `express-session` + `connect-mongo` MongoStore | ✅ Correct pattern; passport 0.7+ available as maintenance bump |
| Frontend | Vanilla ESM modules, no framework | ✅ Deliberate; consistent with include-pipeline constraints |
| Bundler | Vite 6, build-only (no dev server); custom plugins replicate legacy GAS include pipeline | ✅ Transitional by design; Phase 2 dev-server path documented in `vite.config.mjs` |
| Styling | Source-of-truth tokens (`src/styles/styles/_tokens.css`) → generated theme CSS | ✅ Generated-output policy enforced by gates |
| Desktop | Electron 43 wrapper, own `package.json`, own CI job | ✅ Cleanly isolated from web dependency tree and web gates |
| Mobile | Capacitor app under `mobile/` | ⚠️ Exists but undocumented in AGENTS.md §1.1 (§4.7) |
| Testing | ~150 plain-Node test scripts chained in `npm test`; subset uses `node:test`; ~30 audit/gate scripts wired into `check:all` / `check:gates` | ✅ Rigorous; ⚠️ runner does not scale (§4.5) |

---

## 3. What is sound (keep doing this)

1. **Documented architecture is real on disk.** `server/bootstrap/`, `server/auth/`, `server/rpc/` domain handlers, security middleware, services/repositories split — all present and consistent with AGENTS.md §4.1. The RPC transport is an explicit allowlist with Zod validation and a documented legacy bridge inventory.
2. **Security posture is well above average.**
   - CSRF protection with *documented* pre-auth exemptions (`server/bootstrap/middleware.mjs`), token endpoint flow;
   - 17 distinct rate limiters keyed per route, IP or user;
   - request correlation IDs (`X-Request-Id`) + structured operational/security logging seams with redaction;
   - security-header baseline module; `trust proxy = 1` in production only;
   - persistent Mongo-backed session store, named cookie, injected store seam for tests;
   - fail-closed environment contract (`server/env-contract.js` + tests);
   - API keys encrypted at rest (AES-256-GCM) and exposed only as masked DTOs.
3. **Vite config is security-conscious.** `server.fs.allow` is an explicit allowlist (two root ESM entry points + `public/js` + `fixtures`) rather than a blanket project-root open; comments record why (no `/package.json`, `/.env`, `/scripts` exposure). The dev URL resolver mirrors the same narrowness.
4. **ESLint flat config** splits per execution environment (CJS Node / ESM Node / browser classic / browser ESM), enforces LOC ceilings (warn), bans bare `console.log/debug/info` in `src/**/*.mjs`, and bans raw `localStorage` access outside the Storage abstraction.
5. **Desktop isolation is textbook**: separate dependency tree, excluded from root lint and web gates, own pure-logic test suite and CI job.
6. **Generated-output policy is mechanically enforced** (mirror-pair checks, orphan audits, legacy-manifest gate), not just documented.

---

## 4. Findings

Severity reflects exploitability × exposure for this deployment model (self-hostable, cookie-authenticated browser app).

### 4.1 P0 — Rogue `docker@1.0.0` runtime dependency

- Listed in `package.json` `dependencies` but **imported nowhere** in the codebase. Docker is used exclusively via CLI in npm scripts (`dev:mongo:stop`, `dev:up`).
- The package is an abandoned Docker Remote API client that drags in the ancient `request` ecosystem. It is the source of most of the 31 audit findings, including both criticals visible in the tree:
  - `ejs ≤3.1.9` — template injection (critical);
  - `form-data ≤2.5.5` — unsafe boundary randomness + CRLF injection (critical);
  - plus high-severity `hawk`/`boom`/`hoek`, `tough-cookie`, `uuid`, `fast-uri`, `image-size`, `ip-address`.
- Symptom: `npm audit fix --force` proposes "install docker@0.2.14" — it is trying to "fix" the dead package itself.

**Remediation:** remove `docker` from `dependencies`, run `npm install`, re-run `npm audit --omit=dev`. Expected outcome: vulnerability count drops to near zero without any code change. No runtime behavior depends on it.

### 4.2 P0 — `.env.example` missing

- README quick start instructs `cp .env.example .env`; `.gitignore` explicitly whitelists it (`!.env.example`, `!**/.env.example`) — but the file was never committed.
- Consequence: fresh clones cannot complete documented setup; required-variable names live only in code (`server/env-contract.js`, `server/bootstrap/config.mjs`).

**Remediation:** author `.env.example` from the env-contract definition — variable names plus safe placeholders only, no real values. Add a CI check (or extend `audit:secrets`) that fails when a variable consumed by `env-contract.js` is absent from `.env.example`.

### 4.3 P1 — Duplicate MongoDB drivers shipped

```
mongodb@7.5.0          ← direct dependency (connect-mongo peer; ObjectId in account-deletion.js,
                          ServerApiVersion in db-lifecycle.js)
mongoose@7.8.10
  └── mongodb@5.9.2    ← pinned internally by Mongoose 7
```

Two major versions of the driver ship in one `node_modules`. Nothing is broken today (separate module instances; Mongoose talks to its own copy), but:

- double maintenance surface and install weight;
- coordinated upgrades (e.g., MongoDB server version features) silently diverge between the Mongoose path and the direct-driver path;
- the direct-driver usage surface is tiny (two symbols), which makes consolidation cheap.

**Remediation options (in order of preference):**
1. Plan a Mongoose 8 upgrade (aligns on driver 6.x; check breaking changes: strict mode defaults, query middleware).
2. Interim: keep versions but document the split and forbid new direct `mongodb` imports outside the two existing call sites.

### 4.4 P1 — God files (known; restated with current measurements)

| File | Lines |
|---|---|
| `src/views/TripDesignerView.mjs` | 9,691 |
| `src/views/ActiveTripView.mjs` | 8,656 |
| `src/views/ActiveTripView.html` | 7,449 |
| `src/views/TripDesignerView.html` | 6,875 |
| `src/views/DialogSavedLocation.html` | 3,540 |
| `server/server.js` | 3,414 |
| `src/views/Landing.html` | 3,002 |
| `src/views/DashboardView.mjs` | 2,982 |

ESLint LOC ceilings are `warn`-severity, so these pass gates. The two view pairs (~17k lines each including HTML) concentrate nearly all open UX-polish TODO items — every change there carries elevated regression risk, which the large chained test suite partially offsets.

**Remediation:** continue the extraction sequence in `docs/god-file-decomposition-plan.md` (state/data access → pure renderers → event wiring → thin mount). Prioritize `TripDesignerView` first: it has the largest size *and* the largest pending change list.

### 4.5 P1 — Test runner does not scale

`npm test` is a single ~150-command `&&` chain. Properties:

- adding a test file requires editing the chain (easy to forget; partially mitigated by `audit:test-coverage`);
- serial execution; no parallelism, no per-file isolation, no built-in filtering;
- failure output stops at the first failing command;
- a growing minority of suites already use `node:test` (`src/auth/Login.tests.js`, `src/views/Landing.ux.tests.js`, …), so the codebase is split across two conventions.

**Remediation:** migrate incrementally to `node --test` auto-discovery (glob-based test files, delete the chain). Suites using plain asserts keep working under `node:test` with minimal wrapping; new suites should be written against `node:test` directly.

### 4.6 P2 — README "Project Structure" section is stale

It describes `server/index.js`, `server/build-html.js`, root-level `*.html` sources, `MIGRATION.md`/`QUICKSTART.md`/`SETUP.md` — none of which match the current tree (`server/server.js`, `server/build-legacy-pipeline.js`, `src/views/*.html`, docs under `docs/`). Setup instructions elsewhere in the same README are correct.

**Remediation:** rewrite the section against the actual layout (or replace it with a pointer to AGENTS.md §1.1, which is accurate and normative).

### 4.7 P2 — `mobile/` undocumented

A Capacitor app (`mobile/` with `android/`, `ios/`, `capacitor.config.json`) exists. ESLint ignores it and it is outside web gates, but AGENTS.md §1.1's area table does not mention it (unlike `desktop/`, which is fully specified). There is a `docs/mobile-app-plan.md`, so the omission appears to be doc drift rather than a hidden workstream.

**Remediation:** add a `mobile/` row to the AGENTS.md area table (own dependency tree, excluded from web gates, plan reference), mirroring the `desktop/` entry.

### 4.8 P2 — Mixed CJS/ESM in `server/` (accepted transitional state)

Bootstrap/auth modules are ESM importing CommonJS helpers via `createRequire` bridges. This works, is applied consistently, and matches the documented migration direction (new code ESM-first). No action needed beyond keeping the bridge pattern out of new feature code.

---

## 5. Non-findings (checked, no issue)

- **Node version skew:** engines `>=22.12.0`, local runtime v26.5.1 — within range.
- **Express 4 vs 5:** no pressure to upgrade; no known blocking advisories in the pinned line once §4.1 lands.
- **Zod 4 / Vite 6 / Electron 43:** current majors; no action.
- **Session security:** cookie options come from `security-baseline.getSessionCookieOptions(env)`; production requires explicit `SESSION_SECRET` (fail-closed contract tested).
- **Static serving surface:** `/assets`, `/js`, `/fragments`, `/styles`, `/fixtures/:filename` are bounded mounts; fixtures are treated as publicly readable by policy (documented in `vite.config.mjs` and mirrored in dev `fs.allow`).
- **Secrets hygiene:** local `.env` present with restrictive permissions (600) and correctly ignored; no secrets observed in tracked files during this pass.

---

## 6. Recommended sequence

| # | Action | PR | Effort | Impact |
|---|---|---|---|---|
| 1 | Remove `docker` dependency; reinstall; make dependency audit blocking | **PR-S1** | Minutes | Clears the bulk of 31 vulnerabilities incl. both criticals |
| 2 | Author `.env.example` from env-contract variables (+ gate to keep it in sync) | **PR-S2** | < 1 hr | Restores documented onboarding |
| 3 | Fix README structure section (point at AGENTS.md §1.1) | **PR-S5** | Minutes | Documentation accuracy |
| 4 | Document `mobile/` in AGENTS.md §1.1 | **PR-S5** | Minutes | Documentation completeness |
| 5 | Decide Mongoose 8 upgrade window (driver alignment) | **PR-S3** | Planned PR | Removes dual-driver debt |
| 6 | Begin `node --test` migration for new suites; retire the `&&` chain opportunistically | **PR-S4** | Incremental | Test infra scalability |
| 7 | Continue god-file decomposition, `TripDesignerView` first | existing plan | Ongoing program | Reduces highest-risk change surface |

Items 1–2 are safe, mechanical, and independent of the in-flight `polishing` branch work; they can land without touching the modified files. Item 7 continues under `docs/god-file-decomposition-plan.md` and the PR-A series — it is intentionally **not** duplicated here.

---

## 7. Remediation PRs

New **PR-S** series (stack/structure), disjoint from the PR-A architecture/security series in `docs/architecture-security-legacy-audit-2026-08.md`.

### PR-S1 — Remove rogue `docker` dependency; make the dependency audit blocking — P0

**Priority:** P0 security/hygiene  
**Risk:** Low (dead-code removal; zero imports exist)  
**Scope:** `package.json`, `package-lock.json`, `.github/workflows/ci.yml`

Background: `docker@1.0.0` is installed but imported nowhere (Docker is used via CLI in npm scripts only). It drags in the abandoned `request` ecosystem and accounts for most of the 31 `npm audit` findings, including both criticals (`ejs` template injection, `form-data` CRLF injection). CI currently runs `audit:dependencies` **non-blocking** (`|| true`) with an honest "graph is not clean yet" comment — that comment should become false after this PR.

Tasks:

- remove `"docker"` from `dependencies`; run `npm install` to sync the lockfile;
- verify zero source references before removal (`grep -r "require('docker')\|from 'docker'"` across `server/ src/ js/ scripts/ desktop/`);
- re-run `npm audit --omit=dev` and record before/after counts in the PR description;
- confirm any remaining advisories do not touch runtime code paths;
- flip the CI step to blocking: remove `|| true`, fail on `--audit-level=high`, rewrite the stale "not clean yet" comment;
- optionally wire `npm run audit:dependencies` into `check:gates` so local pre-commit parity matches CI.

**Exit criteria:** `npm audit --omit=dev` reports zero high/critical findings; a deliberately introduced vulnerable dependency would fail CI; `npm test` and `npm run lint` pass unchanged.

### PR-S2 — Restore `.env.example` from the environment contract, with a drift gate — P0

**Priority:** P0 onboarding/configuration  
**Risk:** Low (template file only; must contain no real values)  
**Scope:** `.env.example` (new), `server/env-contract.js`, `server/bootstrap/config.mjs`, `scripts/validate-config.mjs` or `server/env-contract.tests.js`, README quick start

Background: README instructs `cp .env.example .env` and `.gitignore` whitelists the file (`!.env.example`), but it was never committed. Required-variable names live only in code.

Tasks:

- enumerate every variable consumed by the env contract (required production vars: `SESSION_SECRET`, `MONGO_URI`; optional integrations: OAuth credentials, mail/resend, provider API keys, encryption keys);
- author `.env.example` with names + safe placeholders only (e.g. `SESSION_SECRET=<openssl rand -hex 32>`); no real credentials, no real connection strings;
- add a drift gate: every variable name known to `env-contract.js` must appear in `.env.example` (extend `env-contract.tests.js` or `validate-config.mjs`) so future variables cannot ship undocumented;
- walk the fresh-clone path end to end: clone → `cp .env.example .env` → fill values → `npm run dev:up`;
- confirm `audit:secrets` passes with the new file present (placeholders must not trip the scanner).

**Exit criteria:** documented setup works on a fresh clone; the drift gate fails when a contract variable lacks a template entry; no secret-scanner regressions.

### PR-S3 — MongoDB driver alignment via Mongoose 8 upgrade — P1

**Priority:** P1 dependency health  
**Risk:** Medium (ODM major upgrade; touches persistence layer)  
**Scope:** `package.json`, `server/bootstrap/database.mjs`, `server/account-deletion.js` (`ObjectId`), `server/db-lifecycle.js` (`ServerApiVersion`), `connect-mongo` compatibility, integration tests

Background: the tree ships two driver majors — top-level `mongodb@7.5.0` (direct dep + connect-mongo peer) and `mongodb@5.9.2` pinned inside `mongoose@7.8.10`. Direct-driver usage is tiny (two symbols), which keeps consolidation cheap.

Tasks:

- inventory all direct `mongodb` imports (currently two call sites) and confirm nothing else bypasses Mongoose;
- review Mongoose 7 → 8 breaking changes relevant to the models in use (strict-mode defaults, query middleware signatures, removed callback APIs);
- upgrade Mongoose, aligning on a single driver major across the tree;
- run the full suite including `server/bootstrap/database.tests.js`, auth integration, RPC domain-handler tests, and account-deletion tests against the Dockerized Mongo 7 container;
- record rollback (revert commit + lockfile) and any behavior deltas observed.

**Exit criteria:** `npm ls mongodb` shows exactly one driver major version; all persistence-touching tests pass; no dual-driver warnings remain in the dependency tree.

### PR-S4 — Test runner migration to `node --test` — P1 (incremental)

**Priority:** P1 test infrastructure  
**Risk:** Medium (broad but mechanical surface; execute in slices)  
**Scope:** root `package.json` `test` script, ~150 test files, `scripts/audit-test-coverage.mjs` conventions

Background: `npm test` is one ~150-command `&&` chain: serial, stop-on-first-failure, requires editing the chain for every new test file, and the codebase is split between plain-assert scripts and a growing minority of `node:test` suites.

Tasks:

- slice 1: switch `npm test` to `node --test` discovery over the existing directories while keeping plain-assert files working; assert an identical pass/fail set vs the old chain on a clean tree;
- slice 2: migrate plain-assert suites to `node:test` incrementally (mechanical wrapping), one directory at a time;
- keep `audit:test-coverage` source/test pairing rules in sync with any naming/location changes;
- decide and document parallelism defaults; keep DB-dependent integration suites serial via dedicated npm scripts if needed;
- retire the `&&` chain entirely once discovery covers everything.

**Exit criteria:** adding a test file requires no `package.json` edit; failure output lists all failing files, not just the first; total suite wall time is not worse than today; `check:all` stays green.

### PR-S5 — Documentation accuracy pass: README structure + AGENTS.md `mobile/` row — P2

**Priority:** P2 documentation  
**Risk:** Trivial  
**Scope:** `README.md`, `AGENTS.md`

Background: the README "Project Structure" section describes a layout that no longer exists (`server/index.js`, `build-html.js`, root-level HTML sources, `MIGRATION.md`/`QUICKSTART.md`/`SETUP.md`). Separately, the Capacitor app under `mobile/` is absent from AGENTS.md §1.1's area table even though ESLint and the gates already exclude it, and `docs/mobile-app-plan.md` exists.

Tasks:

- replace the README structure section with the actual tree, or (preferred) a short pointer to AGENTS.md §1.1 so there is one normative map instead of two drifting copies;
- add a `mobile/` row to the AGENTS.md §1.1 table mirroring the `desktop/` entry: own dependency tree, excluded from web gates/root lint, plan reference `docs/mobile-app-plan.md`, own CI workflows (`mobile.yml`, `android-release.yml`);
- sweep the README for other dead references (e.g. the SETUP.md link target) while in the file.

**Exit criteria:** every path referenced by README exists in the tree; AGENTS.md §1.1 accounts for every top-level directory that contains code.
