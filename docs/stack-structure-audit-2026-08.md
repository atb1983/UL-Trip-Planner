# Trip Dialed Stack & Structure Audit

**Date:** 2026-08-21 — **rev 2** (re-audited at HEAD `6e248963` after PR-S1/S2/S5 landed; rev 1 evidence was taken at HEAD `34d2a7a2`)  
**Status:** Current-state assessment  
**Scope:** Dependency health, stack/toolchain choices, repository structure, build pipeline, test infrastructure, and documentation accuracy  
**Verdict:** The architecture is **sound and unusually disciplined** for this class of application. Layering, security seams, and gate tooling are real and coherent. Of the five remediation PRs issued by rev 1, **three have landed** (PR-S1, PR-S2, PR-S5) and `npm audit --omit=dev` now reports **0 vulnerabilities** (was 31, incl. 6 criticals; the full audit including dev deps is also 0). Remaining debt: **PR-S3** (Mongoose 8 / single driver major) is staged uncommitted in the working tree with every server-side suite green; **PR-S4** (test runner) is open — its stop-on-first-failure behavior currently orphans **38 of 133 suites** behind a pre-existing `ActiveTripView.tests.js` baseline failure (81 assertions, reproducible at HEAD, unrelated to dependencies); the two mega-view files remain covered by the decomposition plan.

Companion documents: `docs/architecture-security-legacy-audit-2026-08.md` (architecture/security/legacy migration), `docs/god-file-decomposition-plan.md` (extraction sequencing), `docs/threat-model.md`.

---

## 1. Evidence base

Rev 2 re-ran the full evidence base on branch `polishing` at HEAD `6e248963`, with one uncommitted working-tree change (the PR-S3 dependency bump in `package.json`/`package-lock.json`):

| Command / check | Rev 1 (`34d2a7a2`) | Rev 2 (`6e248963` + WIP) |
|---|---|---|
| `node --version` | v26.5.1 (engines: `>=22.12.0`) | unchanged |
| `npm ls mongodb mongoose express zod` | express@4.22.2, mongodb@7.5.0, mongoose@7.8.10, zod@4.4.3 | express@4.22.2, mongodb@6.20.0, mongoose@8.24.3, zod@4.4.3 |
| `npm ls mongodb` (full tree) | **two driver majors** — 7.5.0 top-level, 5.9.2 nested under Mongoose 7 | **one driver major** — mongodb@6.20.0 deduped across top-level, connect-mongo, and mongoose@8.24.3 |
| `npm ls docker` | docker@1.0.0 installed; zero source imports | **removed** (PR-S1) |
| `npm audit --omit=dev` | **31 vulnerabilities (1 low, 10 moderate, 14 high, 6 critical)** | **0 vulnerabilities** (PR-S1, Aug 2026). **Regressed to 17 (6 critical, 7 high) by Sep 2026** and cleared again — see §4.9 |
| `.env.example` | **missing** (README referenced it; `.gitignore` whitelisted it) | present; drift gate in `server/env-contract.tests.js` covers **16 variables** (PR-S2) |
| CI dependency gate | non-blocking (`\|\| true`) | **blocking**; report uploaded as CI artifact (PR-S1) |
| README structure section | stale paths (`server/index.js`, `MIGRATION.md`, …) | points at AGENTS.md §1.1; no dead references (PR-S5) |
| `npm test` | single `&&` chain | 133-suite `&&` chain (unchanged); rev-2 run stopped at suite 95/133 |
| `wc -l` over largest sources | see §4.4 | re-measured; unchanged (§4.4) |

---

## 2. Stack inventory

| Layer | Technology | Assessment |
|---|---|---|
| Runtime | Node ≥22.12 (running v26.5.1) | ✅ Modern; engines pinned |
| HTTP server | Express 4.22 | ✅ Stable major; no need to rush Express 5 |
| ODM / DB | Mongoose 8.24 + native `mongodb` driver 6.20 (single major, WIP PR-S3) + MongoDB 7 (Docker dev container) | ✅ Aligned in working tree; rev 1 carried two driver majors ⚠️ |
| Validation | Zod 4.4 (RPC schemas) | ✅ Current major |
| Auth | Passport 0.6 (local + Google OAuth20), `express-session` + `connect-mongo` MongoStore | ✅ Correct pattern; passport 0.7+ available as maintenance bump |
| Frontend | Vanilla ESM modules, no framework | ✅ Deliberate; consistent with include-pipeline constraints |
| Bundler | Vite 6, build-only (no dev server); custom plugins replicate legacy GAS include pipeline | ✅ Transitional by design; Phase 2 dev-server path documented in `vite.config.mjs` |
| Styling | Source-of-truth tokens (`src/styles/styles/_tokens.css`) → generated theme CSS | ✅ Generated-output policy enforced by gates |
| Desktop | Electron 43 wrapper, own `package.json`, own CI job | ✅ Cleanly isolated from web dependency tree and web gates |
| Mobile | Capacitor app under `mobile/` | ✅ Documented in AGENTS.md §1.1 since PR-S5. Rev 1: undocumented ⚠️ |
| Testing | 133 plain-Node test suites chained in `npm test`; subset uses `node:test`; ~30 audit/gate scripts wired into `check:all` / `check:gates` | ✅ Rigorous; ⚠️ runner does not scale (§4.5) |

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

> **Status (rev 2): RESOLVED** — PR-S1 landed (`6c73d09b`): dependency removed, bcrypt bumped to 6, CI dependency gate flipped to blocking with the report uploaded as an artifact. `npm audit --omit=dev`: 31 → **0**.

- Listed in `package.json` `dependencies` but **imported nowhere** in the codebase. Docker is used exclusively via CLI in npm scripts (`dev:mongo:stop`, `dev:up`).
- The package is an abandoned Docker Remote API client that drags in the ancient `request` ecosystem. It is the source of most of the 31 audit findings, including both criticals visible in the tree:
  - `ejs ≤3.1.9` — template injection (critical);
  - `form-data ≤2.5.5` — unsafe boundary randomness + CRLF injection (critical);
  - plus high-severity `hawk`/`boom`/`hoek`, `tough-cookie`, `uuid`, `fast-uri`, `image-size`, `ip-address`.
- Symptom: `npm audit fix --force` proposes "install docker@0.2.14" — it is trying to "fix" the dead package itself.

**Remediation:** remove `docker` from `dependencies`, run `npm install`, re-run `npm audit --omit=dev`. Expected outcome: vulnerability count drops to near zero without any code change. No runtime behavior depends on it.

### 4.2 P0 — `.env.example` missing

> **Status (rev 2): RESOLVED** — PR-S2 landed (`6f11f093`): `.env.example` authored from the env contract; drift gate in `server/env-contract.tests.js` covers 16 variables and asserts `SESSION_SECRET` is never shipped commented-out and `MONGO_URI` has a working local default; `audit:secrets` passes with the template present.

- README quick start instructs `cp .env.example .env`; `.gitignore` explicitly whitelists it (`!.env.example`, `!**/.env.example`) — but the file was never committed.
- Consequence: fresh clones cannot complete documented setup; required-variable names live only in code (`server/env-contract.js`, `server/bootstrap/config.mjs`).

**Remediation:** author `.env.example` from the env-contract definition — variable names plus safe placeholders only, no real values. Add a CI check (or extend `audit:secrets`) that fails when a variable consumed by `env-contract.js` is absent from `.env.example`.

### 4.3 P1 — Duplicate MongoDB drivers shipped

> **Status (rev 2): RESOLVED IN WORKING TREE — uncommitted, do not lose it.** The tree already contains the PR-S3 change: `mongodb ~6.20.0` + `mongoose ^8.24.3`. Verified in rev 2: a single driver major (`npm ls mongodb` → 6.20.0 deduped across top-level, connect-mongo, and mongoose); both direct-driver call sites (`ObjectId` in `server/account-deletion.js`, `ServerApiVersion` in `server/db-lifecycle.js`) are API-compatible with driver 6; and **every server-side suite passed** in the rev-2 `npm test` run — including `bootstrap/database.tests.js`, `auth.integration.tests.js`, `mongo-indexes.tests.js`, and `account-deletion.tests.js`. Outstanding before commit: a fully green `npm test` (blocked only by the unrelated §4.5 baseline failure) and a pass against a live Mongo 7 container (no container was up during rev 2; the DB-backed suites passed via their injected/offline seams).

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

> **Status (rev 3):** `TripDesignerView.mjs` was decomposed in Aug 2026 into `js/views/trip-designer/` (17 ESM modules + `state.mjs`) — it is no longer a god file. `ActiveTripView.mjs` (8,656) remains open. Tracked under `docs/god-file-decomposition-plan.md`; not duplicated here.

| File | Lines |
|---|---|
| `src/views/ActiveTripView.mjs` | 8,656 |
| `src/views/ActiveTripView.html` | 7,449 |
| `src/views/TripDesignerView.html` | 6,875 |
| `src/views/DialogSavedLocation.html` | 3,540 |
| `server/server.js` | 3,414 |
| `src/views/Landing.html` | 3,002 |
| `src/views/DashboardView.mjs` | 2,982 |

ESLint LOC ceilings are `warn`-severity, so these pass gates. The two view pairs (~17k lines each including HTML) concentrate nearly all open UX-polish TODO items — every change there carries elevated regression risk, which the large chained test suite partially offsets.

**Remediation:** continue the extraction sequence in `docs/god-file-decomposition-plan.md` (state/data access → pure renderers → event wiring → thin mount). `TripDesignerView` was decomposed first (Aug 2026); prioritize the remaining large surfaces — `ActiveTripView` (`*.mjs` + `*.html` pair) is now the largest open candidate.

### 4.5 P1 — Test runner does not scale

> **Status (rev 2): OPEN — priority raised by live evidence.** The rev-2 `npm test` run stopped at suite **95 of 133** (`src/views/ActiveTripView.tests.js`, 81 failing assertions — a pre-existing baseline failure on `polishing`, reproducible at HEAD since that file is unmodified in the working tree). Stop-on-first-failure meant the remaining **38 suites never ran**, so any regression behind suite 95 is currently invisible to a plain `npm test`. This is the strongest yet argument for PR-S4 slice 1.

`npm test` is a single ~133-suite `&&` chain. Properties:

- adding a test file requires editing the chain (easy to forget; partially mitigated by `audit:test-coverage`);
- serial execution; no parallelism, no per-file isolation, no built-in filtering;
- failure output stops at the first failing command;
- a growing minority of suites already use `node:test` (`src/auth/Login.tests.js`, `src/views/Landing.ux.tests.js`, …), so the codebase is split across two conventions.

**Remediation:** migrate incrementally to `node --test` auto-discovery (glob-based test files, delete the chain). Suites using plain asserts keep working under `node:test` with minimal wrapping; new suites should be written against `node:test` directly.

### 4.6 P2 — README "Project Structure" section is stale

> **Status (rev 2): RESOLVED** — PR-S5 landed (`6e248963`): the section now defers to AGENTS.md §1.1 as the normative map; no dead path references remain in the README.

It describes `server/index.js`, `server/build-html.js`, root-level `*.html` sources, `MIGRATION.md`/`QUICKSTART.md`/`SETUP.md` — none of which match the current tree (`server/server.js`, `server/build-legacy-pipeline.js`, `src/views/*.html`, docs under `docs/`). Setup instructions elsewhere in the same README are correct.

**Remediation:** rewrite the section against the actual layout (or replace it with a pointer to AGENTS.md §1.1, which is accurate and normative).

### 4.7 P2 — `mobile/` undocumented

> **Status (rev 2): RESOLVED** — PR-S5 landed: AGENTS.md §1.1 now carries a `mobile/` row mirroring the `desktop/` entry (own dependency tree, excluded from web gates/root lint, plan reference `docs/mobile-app-plan.md`, own CI workflows `mobile.yml` / `android-release.yml`).

A Capacitor app (`mobile/` with `android/`, `ios/`, `capacitor.config.json`) exists. ESLint ignores it and it is outside web gates, but AGENTS.md §1.1's area table does not mention it (unlike `desktop/`, which is fully specified). There is a `docs/mobile-app-plan.md`, so the omission appears to be doc drift rather than a hidden workstream.

**Remediation:** add a `mobile/` row to the AGENTS.md area table (own dependency tree, excluded from web gates, plan reference), mirroring the `desktop/` entry.

### 4.8 P2 — Mixed CJS/ESM in `server/` (accepted transitional state)

> **Status (rev 2): OPEN (accepted)** — no change; keep the `createRequire` bridge pattern out of new feature code.

Bootstrap/auth modules are ESM importing CommonJS helpers via `createRequire` bridges. This works, is applied consistently, and matches the documented migration direction (new code ESM-first). No action needed beyond keeping the bridge pattern out of new feature code.

### 4.9 P1 — Production tree regressed to 17 advisories (`sgp4` ships `mocha@2` at runtime)

> **Status (rev 3): RESOLVED** — `npm run audit:dependencies` reports **0 vulnerabilities**; the CI gate (`npm audit --audit-level=high --omit=dev`) is green again.

**Symptom.** The PR-S1 baseline did not hold: five weeks of newly published advisories against four production chains took the serving tree back to 17 findings (6 critical, 7 high). Because the CI step is blocking, this failed every push — the failure is dependency drift, not a regression in any commit.

**Root cause — the interesting one.** `sgp4@1.0.10` (the **latest** release) declares `mocha: ^2.2.5` in its own `dependencies` — its test runner, shipped as a runtime dependency of a satellite-orbit propagator. That single edge drags `mocha@2.5.3` (2016) into production installs, and with it `growl`, `minimist`, `mkdirp`, `diff`, `debug`, `glob`, `minimatch` — five of the six criticals. Nothing in this app ever executes `mocha`; `server/services/StarlinkDataService.js` requires `sgp4` for `twoline2rv`/`propogate`/`gstime` and nothing else. There is no upstream fix to wait for.

The remaining chains were ordinary version drift inside existing semver ranges: `@openmeteo/weather-map-layer@0.1.0 → 0.1.1` (with `maplibre-gl` 5.24.0 → 6.10.0), `nodemailer@9.0.1 → 9.1.1`, and `express@4.22.2 → 4.22.3` with `body-parser`/`qs`.

**Remedy.** In-range `npm audit fix` for the drifted chains, plus three `overrides` in `package.json` to cut the `sgp4` chain at its root:

- `mocha: ^11.7.5` — replaces the 2.5.3 tree (and the criticals with it). Safe because the package is never loaded at runtime.
- `diff: ^8.0.3`, `serialize-javascript: ^7.1.1` — the two advisories that live *inside* mocha 11's own tree; `npm audit fix` cannot reach them (its only suggestion is a `--force` mocha move), so they are pinned explicitly at their first patched versions rather than left as permanent gate noise.

**Shipped bytes, not just the lockfile.** `src/vendor/om-weather-map-layer.js` is a committed esbuild bundle of `@openmeteo/weather-map-layer` and is what the browser actually serves at `/vendor/om-weather-map-layer.js` — clearing the advisory while leaving that artifact on 0.1.0 would have fixed the report and not the code. It was regenerated from 0.1.1 (same exported surface: `addLeafletProtocolSupport`, `omProtocol`, `defaultOmProtocolSettings`, `updateCurrentBounds`), mirrored and re-stamped; `scripts/build-om-vendor.mjs` now reads the version from the installed package instead of a hardcoded string, which is how the header kept claiming `0.1.0`.

**Takeaway for the next round.** `audit:dependencies` is a *point-in-time* gate: a green run is not a durable property, and when a dependency's fix lives in a package nobody runs (`mocha` here), an `overrides` entry with a stated reason beats waiting or a `--force` downgrade. Any bump to `@openmeteo/weather-map-layer`/`maplibre-gl` must be paired with `node scripts/build-om-vendor.mjs` + `npm run build`.

---

## 5. Non-findings (checked, no issue)

- **Node version skew:** engines `>=22.12.0`, local runtime v26.5.1 — within range.
- **Express 4 vs 5:** no pressure to upgrade; with §4.1 landed, `npm audit` is clean on the pinned line (rev 2: 0 findings including dev dependencies).
- **Zod 4 / Vite 6 / Electron 43:** current majors; no action.
- **Session security:** cookie options come from `security-baseline.getSessionCookieOptions(env)`; production requires explicit `SESSION_SECRET` (fail-closed contract tested).
- **Static serving surface:** `/assets`, `/js`, `/fragments`, `/styles`, `/fixtures/:filename` are bounded mounts; fixtures are treated as publicly readable by policy (documented in `vite.config.mjs` and mirrored in dev `fs.allow`). Rev 3 adds `/src/utils` — bounded to `public/src/utils` (Config/Theme/WeatherGrades, the build mirrors `staticFilesPlugin` emits; NOT `presenters/`, whose URL is an authenticated route registered later in `server.js` and would otherwise be shadowed — the mount is registered before it), mounted only OUTSIDE dev, where `server/bootstrap/vite.mjs` serves those same URLs from live source. Without it the shell's own `<script type="module" src="src/utils/Config.mjs">` answered with Express's HTML 404, and `nosniff` made the browser refuse the module (Firefox `NS_ERROR_CORRUPTED_CONTENT`), leaving `window.MAP_CONFIG` undefined; `server/bootstrap.tests.js` now pins both the JavaScript content type and the mount's inability to escape `public/src`. The service worker half of the same boundary (these URLs are cacheable build output OUTSIDE dev and live dev modules inside it) is recorded in the entry above. **Resolved in rev 4 (the offline half):** `js/offline-cache.mjs` classified every `/src/` URL as `network-only` (its documented dev-module bypass), so an offline boot lost `window.MAP_CONFIG` (and `APP_CONSTANTS` / `CONFIG` / `UNIFIED_ACTIVITIES` with it) even though the rest of the shell was cached. The bypass is a *dev-server* rule, so the classifier now takes an explicit `shellModules` option and the worker MEASURES which one it is: `src/sw.js` probes `/@vite/client` (a dev server answers its HMR client with JavaScript; production answers 404 or the app's HTML fallback) and only then lets the shell's root-level entries (`SHELL_MODULE_PATHS` — exactly the mirrored `src/utils/*.mjs` set, pinned against `vite.config.mjs` by `js/offline-cache.tests.js`) cache as static assets. Install then PRECACHES them, so the first offline boot works without a second page load; an inconclusive probe stays off and activate retries, so a transient failure heals inside the same generation. The authenticated fourth mirror (`src/presenters/PluginsPresenter.js`) is deliberately never on the list — authenticated bytes must not enter a shared cache. No `CACHE_VERSION` bump: entry shapes are unchanged, and a bump would purge every downloaded offline map tile.
- **Secrets hygiene:** local `.env` present with restrictive permissions (600) and correctly ignored; no secrets observed in tracked files during this pass.

---

## 6. Recommended sequence

| # | Action | PR | Effort | Impact | Status (rev 2) |
|---|---|---|---|---|---|
| 1 | Remove `docker` dependency; reinstall; make dependency audit blocking | **PR-S1** | Minutes | Clears the bulk of 31 vulnerabilities incl. both criticals | ✅ Landed `6c73d09b` — audit now 0 |
| 2 | Author `.env.example` from env-contract variables (+ gate to keep it in sync) | **PR-S2** | < 1 hr | Restores documented onboarding | ✅ Landed `6f11f093` — 16-variable drift gate |
| 3 | Fix README structure section (point at AGENTS.md §1.1) | **PR-S5** | Minutes | Documentation accuracy | ✅ Landed `6e248963` |
| 4 | Document `mobile/` in AGENTS.md §1.1 | **PR-S5** | Minutes | Documentation completeness | ✅ Landed `6e248963` |
| 5 | Decide Mongoose 8 upgrade window (driver alignment) | **PR-S3** | Planned PR | Removes dual-driver debt | 🔨 Staged uncommitted in working tree; server suites green; needs commit + live-DB pass |
| 6 | Begin `node --test` migration for new suites; retire the `&&` chain opportunistically | **PR-S4** | Incremental | Test infra scalability | ⬜ Open — 38/133 suites currently orphaned by stop-on-first-failure |
| 7 | Continue god-file decomposition (TripDesignerView done; next: ActiveTripView) | existing plan | Ongoing program | Reduces highest-risk change surface | 🟢 TripDesignerView decomposed Aug 2026; remaining candidates open |

Rev-1 items 1–4 have landed. The remaining sequence is: commit PR-S3 (already staged; verify against a live Mongo container first), then start PR-S4 slice 1 so baseline failures can no longer mask downstream suites. Item 7 continues under `docs/god-file-decomposition-plan.md` and the PR-A series — it is intentionally **not** duplicated here.

---

## 7. Remediation PRs

New **PR-S** series (stack/structure), disjoint from the PR-A architecture/security series in `docs/architecture-security-legacy-audit-2026-08.md`.

### PR-S1 — Remove rogue `docker` dependency; make the dependency audit blocking — P0

> **Status (rev 2): LANDED** (`6c73d09b`). Exit criteria met: `npm audit --omit=dev` reports 0 high/critical findings (0 total); the CI step is blocking with the report uploaded as an artifact; lint and server suites pass.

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

> **Status (rev 2): LANDED** (`6f11f093`). Drift gate live in `server/env-contract.tests.js`: 16 contract variables must appear in `.env.example`, `SESSION_SECRET` must never ship commented out, `MONGO_URI` must have a working local default; `audit:secrets` passes with the template present.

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

> **Status (rev 2): IN PROGRESS — staged uncommitted in the working tree** (`package.json`/`package-lock.json`: `mongodb ~6.20.0`, `mongoose ^8.24.3`). Rev-2 evidence: single driver major across the tree; both direct-driver call sites compatible with driver 6; all server-side suites pass. Remaining before commit: a fully green `npm test` (blocked only by the unrelated §4.5 baseline failure) and a run of the DB-backed suites against a live Mongo 7 container.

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

> **Status (rev 2): OPEN — priority raised by live evidence.** The rev-2 run demonstrated the failure mode concretely: 81 pre-existing assertion failures in `ActiveTripView.tests.js` (suite 95 of 133) silently prevented the remaining 38 suites from running at all. Slice 1 (discovery-based runner) would surface the full failure set in one pass instead of stopping at the first failing file.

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

> **Status (rev 2): LANDED** (`6e248963`). README structure section now defers to AGENTS.md §1.1; the `mobile/` row is present; no dead path references remain in the README.

**Priority:** P2 documentation  
**Risk:** Trivial  
**Scope:** `README.md`, `AGENTS.md`

Background: the README "Project Structure" section describes a layout that no longer exists (`server/index.js`, `build-html.js`, root-level HTML sources, `MIGRATION.md`/`QUICKSTART.md`/`SETUP.md`). Separately, the Capacitor app under `mobile/` is absent from AGENTS.md §1.1's area table even though ESLint and the gates already exclude it, and `docs/mobile-app-plan.md` exists.

Tasks:

- replace the README structure section with the actual tree, or (preferred) a short pointer to AGENTS.md §1.1 so there is one normative map instead of two drifting copies;
- add a `mobile/` row to the AGENTS.md §1.1 table mirroring the `desktop/` entry: own dependency tree, excluded from web gates/root lint, plan reference `docs/mobile-app-plan.md`, own CI workflows (`mobile.yml`, `android-release.yml`);
- sweep the README for other dead references (e.g. the SETUP.md link target) while in the file.

**Exit criteria:** every path referenced by README exists in the tree; AGENTS.md §1.1 accounts for every top-level directory that contains code.
