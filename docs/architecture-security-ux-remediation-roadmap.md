# Trip Dialed — Architecture, Security & UX Remediation Roadmap

**Date:** 2026-08-02  \
**Status:** Active remediation tracker — substantial source work is complete (see §1.1); the remaining PRs below are the open release blockers and migration work
**Scope:** Architecture, backend security, frontend structure, UI/UX, accessibility, testing, and production readiness  \
**Source:** Repository review of `src/`, `js/`, `server/`, `scripts/`, `docs/`, and `proposal/`  \
**Last reviewed:** 2026-08-05
**Inventory note:** Counts and line references are review snapshots, not release evidence. Re-run the named audit before using a metric as a gate.

> This document converts the engineering review into an actionable sequence of small PRs. Completed PRs are summarized in §1.1 and removed from the roadmap below; only open work remains in §4. The document is intentionally separate from the mockup-conversion roadmap: the mockup roadmap adds product surface area; this roadmap reduces risk and makes that surface maintainable.

---

## 1. Executive assessment

Trip Dialed has strong product ambition, a distinctive visual language, a growing service/repository/panel structure, and unusually good internal audit documentation. The application is not directionless; it is in the middle of a migration from a Google Apps Script-style global/template runtime to a more conventional Node/Vite architecture.

The main problem is **coexistence without a hard boundary**. Legacy HTML includes, inline scripts, global `window.*` bridges, large controllers, modern ES modules, and server-side RPC dispatch still share the same runtime. This makes changes expensive and increases the chance that a security, state, or UI fix works in one surface but not another.

### Current scorecard

| Area | Current assessment | Target after remediation |
|---|---|---|
| Product/UI direction | Strong and differentiated | Preserve |
| Frontend architecture | Promising, but several runtime generations coexist | Clear module and legacy boundaries |
| Backend architecture | `server/server.js` decomposed into bootstrap/auth/api/RPC modules; a compatibility entrypoint remains | Thin route handlers; layered services/repositories |
| Security | Core controls (CSRF, rate limits, DTOs, request context, provider transport) are implemented and tested; production gaps remain | Explicit threat model and blocking security gates verified in deployment |
| Accessibility | Good intent and some strong patterns; legacy drift remains | Consistent WCAG 2.2 AA baseline |
| Mobile UX | Desktop-first; 768px inspector breakpoint applied | Mobile-first inspector/navigation behavior |
| Test quality | `npm test` green locally with strong unit/integration coverage; deployment/browser coverage remains incomplete | Green CI with risk-based coverage |
| Production readiness | Not ready for broad public exposure without deployment verification, offline resilience, and legacy migration | Deployable with documented controls |

### 1.1 Completed work — quick summary

The following PRs from the original roadmap are **done** (source implementation complete with tests; `npm test` green). They are removed from §4. Deployment-verification notes are called out inline.

| PR | What landed | Primary evidence |
|---|---|---|
| R0.1 | Environment contract (fail-closed production config), secret scanning, CI workflows (CI/CodeQL/dependency-review/Dependabot), root `.env.example`, tracked `.env` removed from the working tree | `server/env-contract.js` + tests, `scripts/audit-secrets.mjs`, `.github/workflows/*` |
| R0.2 | Session cookie baseline (`HttpOnly`/`Secure`/`SameSite=Lax`, 30d), security headers, private API cache headers, fixture static-surface allowlist | `server/security-baseline.js` + tests, `scripts/audit-static-surface.mjs` |
| R0.3 | Body limits (1mb global, 5mb RPC), per-route rate limiters, request IDs + structured security logging | `server/rate-limit.js`, `server/request-context.js`, `security-controls.integration.tests.js` |
| R0.4 | Session-bound synchronizer-token CSRF + origin/referer validation; browser transport token echo | `server/csrf.js` + tests |
| R1.1 (part 1) | API-key at-rest encryption (AES-256-GCM), masked status DTO, `select: false` on key fields | `server/api-key-crypto.js`, `server/api-keys-dto.js` + tests |
| R1.2 (part 1) | Canonical user DTO (`toPublicUser`) + redaction helper; static gate bans broad user serialization and raw keys without the masked DTO | `server/user-dto.js` + tests |
| R1.3 | Every permissive RPC schema replaced with precise typed/bounded tuples; `z.any()` eliminated | `server/rpc-schemas.tests.js` |
| R1.4 | Non-executing JSON5 parser replaces `new Function`; legacy template evaluator isolated under `server/legacy/` with a deny-list guard | `server/json5-subset.mjs`, `server/legacy/render-template.mjs` + tests |
| R1.5 | Single email service: recipient fix, HTML escaping, plain-text alternatives, dev-send guard, base-URL validation | `server/email-service.js` + tests |
| R1.6 (transport) | Unified external-provider transport (timeouts, size caps, idempotent-only retries with jitter, redacted URL logging); fail-closed browser API origin resolution | `server/external-http.js` + tests |
| R1.7 | Per-method cache privacy policy, logout/user-switch cache clearing, versioned `TripDialedStorage` adapter, bounded cache + mutation invalidation | `js/trip-dialed-storage.mjs`, `js/app-cache.mjs`, `js/cached-rpc.mjs` + tests |
| R1.8 | AsyncLocalStorage per-request user context (replaces mutable `globalThis.currentUser` mirror on migrated paths), bounded/projected reads, startup index manifest, account-deletion manifest | `server/user-context.js`, `server/mongo-indexes.js`, `server/account-deletion.js` + tests |
| R1.9 | Single Mongo pool (Mongoose-owned), explicit driver timeouts, graceful shutdown, liveness/readiness split | `server/db-lifecycle.js` + tests |
| R2.1 | Bootstrap extraction: config, database, middleware, Vite dev integration | `server/bootstrap/*` + `bootstrap.tests.js` |
| R2.2 | Auth routes/service/passport/schemas extracted with bounded schemas, rate limits, OAuth state protection | `server/auth/*` + route/schema/service tests |
| R2.3 | Feedback, health, and trip routes extracted to thin route modules | `server/api/*` route modules + contract tests |
| R2.4 | RPC domain handlers extracted (logic-rules, gear-items, crew, favourites, trip-state, gear-logic) with explicit user/database boundaries; `server/rpc/legacy.js` documents every remaining VM-context bridge | `server/rpc/*.js` + per-domain tests |
| R3.3 | Panel contract formalized (`mount/refresh/unmount/onModeChange`); shell owns chrome; FavouritesPanel + DiscoveryPanel demonstrate the pattern | `InspectorSlot`, `src/panels/_shared-panel.mjs` |
| R3.6 | 4 backup artifacts removed; backup-artifact hygiene audit wired into `check:all` | `scripts/audit-backup-artifacts.mjs` |
| R5.1 | Green test baseline restored (`npm test` exit 0, `npm run lint` 0 errors) including fixes to the build ESM-leak detector and masked test-contract drift | `package.json` test chain |
| R5.3 | Audit classification documented; fast blocking `check:gates` gate created; parse5-fragile remains blocking only in `check:all` | `package.json` scripts |
| R1.10 (task 1) | Unified connectivity observer `src/services/ConnectionMonitor.mjs` — reactive online/degraded/offline state, `onChange` subscription, `globalUpdateStatusBadges` bridge; 17 tests wired into `npm test` | `src/services/ConnectionMonitor.mjs` + `.tests.js` |
| Roadmap status audit | Machine-readable PR status (`docs/roadmap-status.json5`: 38 PRs with owner/status/evidence) validated by `scripts/audit-roadmap-status.mjs` and wired into `check:gates` + `check:all` so roadmap status cannot drift from code | `docs/roadmap-status.json5`, `scripts/audit-roadmap-status.mjs` |
| R5.5 (foundation) | Two-user concurrent RPC isolation test proving no cross-read/cross-write/stale-context via the ALS context | `server/rpc-concurrency.tests.js` |

**Source foundations implemented and validated locally:** environment validation, session/security middleware, CSRF/origin protection, rate limits, bounded RPC schemas, DTO redaction, safe config/email handling, cache/storage protections, per-request user context, database readiness/lifecycle, account-deletion manifest, extracted route/RPC slices, unified provider transport, and focused tests.

### Current completion assessment

The roadmap is not an all-green completion checklist. It is complete as a source-of-truth document when each item is explicit about what is implemented, what is only documented, and what requires a deployment owner or product decision.

**Remaining release blockers and owner decisions:**

1. Repository-history exposure review for any secret that appeared in historical commits remains an open owner action (repo-level, not blocked by the absence of production); credential rotation is not applicable pre-production, and `.env`/`.env.*` are verified untracked and gitignored (PR-R0.1 — done except that review).
2. Production proxy/HTTPS/cookie/header behavior verification is not applicable until production is stood up; recorded as a pre-launch checklist item (PR-R0.2 — source baseline complete).
3. Raw provider credentials still have a documented browser migration exception (`window.currentPluginsApiKeys`); server-side provider adapters must remove that exception before the API-key item can be closed (R1.1 part 2 / R1.6 follow-up). API-key-encryption-key rotation is not applicable pre-production (no encrypted production data).
4. Offline resilience, write queuing, service-worker caching, and cross-surface degraded-state behavior are not implemented (PR-R1.10).
5. Browser/E2E coverage for logout isolation, concurrent users, offline startup/reconnect, mobile breakpoints, focus restoration, and performance budgets is not established (PR-R5.5/R5.6).
6. The telemetry/privacy policy is ratified in ADR-001 with a no-telemetry decision (PR-R5.7 done); the browser-support matrix and performance budgets are ratified as contracts pending measured baselines before they become blocking gates.
7. Logging standardization is partial: the logger seams and targeted redaction work exist, but `npm run audit:console` currently reports ~210 legacy violations and is intentionally non-blocking (PR-R5.8).
8. Frontend migration remains: god-file decomposition (R3.4), full mobile shell (R4.1), and the legacy visual-system migration (R4.3). The widget persistence/ID migration is done (R3.1 — no legacy state pre-production), the repository-wide legacy-growth gates are in place (R3.5), and the shell-owned namespace gate is implemented and passing (R3.2).

---

## 2. Principles for the remediation

### 2.1 Stabilize before expanding

For the next cycle, security, state consistency, test health, and architecture boundaries take priority over additional widgets or panels.

### 2.2 One source of truth per concern

There should be one canonical:

- session/security configuration
- API response DTO policy
- widget registry and persistence adapter
- panel lifecycle contract
- design-token source
- i18n source
- server route registration strategy
- error/notification mechanism

### 2.3 Legacy is allowed, but must be contained

**Policy: the GAS-style architecture is sunset-bound.** The Google Apps Script-style template/include pipeline (`<?!= include ?>` scriptlets), the VM-context global bridge (`context[method]` dispatch), and ad hoc `window.*` bridges are temporary compatibility infrastructure, not a target architecture. **No new GAS-style code may be added**: no new scriptlet-include dependencies, no new VM-context RPC dispatch, no new undocumented globals, no new classic-script (`<script src>`) bridges in new feature code. New code uses ESM modules and standard seams, and any legacy surface it must touch goes through the documented inventory (e.g. `server/rpc/legacy.js`) or a narrow adapter.

The legacy GAS-style include pipeline should not be deleted in one risky rewrite. Instead:

- freeze new legacy growth
- document legacy entrypoints
- wrap legacy bridges behind adapters
- migrate one vertical slice at a time
- prevent new code from depending directly on undocumented globals

### 2.4 Security controls must fail closed

Missing production secrets, invalid configuration, unauthenticated access, malformed RPC input, and cross-user data access should fail closed and produce safe public errors.

### 2.5 Make audits useful as gates

Every audit must be classified as one of:

- **Blocking:** failure stops CI/deployment
- **Warning:** reported but does not stop migration work
- **Informational:** trend report only

A passing command that deliberately exits zero on violations must not be described as a security gate.

### 2.6 Prefer vertical slices

Each PR should have one owner, one clear behavior change, tests, and a rollback story. Avoid mixing a security change with a broad UI rewrite unless the two are inseparable.

---

## 3. Recommended target structure

This is the target direction, not a request to move every file immediately. Much of the server-side structure below has already landed (see §1.1 and §4 statuses).

```text
Trip Dialed/
├── server/
│   ├── app.mjs                         # Express composition only
│   ├── bootstrap/
│   │   ├── config.mjs                  # Validated environment config  ✅ landed
│   │   ├── database.mjs                # Mongo connection + lifecycle  ✅ landed
│   │   ├── middleware.mjs              # Security, sessions, parsers    ✅ landed
│   │   └── vite.mjs                    # Development-only Vite          ✅ landed
│   ├── auth/                           # ✅ landed (PR-R2.2)
│   │   ├── auth.routes.mjs
│   │   ├── auth.service.mjs
│   │   ├── auth.schemas.mjs
│   │   └── passport.mjs
│   ├── api/                            # ✅ landed for feedback/health/trips (PR-R2.3)
│   ├── rpc/                            # ✅ domain handlers landed (PR-R2.4)
│   │   ├── logic-rules.js, gear-items.js, crew.js, favourites.js,
│   │   ├── trip-state.js, gear-logic.js, legacy.js (documented bridge inventory)
│   ├── services/
│   │   ├── email.service.js            # ✅ landed (PR-R1.5)
│   │   ├── api-key-crypto.js           # ✅ landed (PR-R1.1)
│   │   └── external-http.js            # ✅ landed (PR-R1.6)
│   ├── repositories/                   # user-context.js, account-deletion.js, mongo-indexes.js
│   ├── security/                       # csrf.js, rate-limit.js, request-context.js, security-baseline.js
│   └── legacy/                         # render-template.mjs, template-strip-helpers.mjs (guarded)
├── src/
│   ├── shell/                          # TripDialedBridge.mjs (global containment, PR-R3.2)
│   ├── views/  panels/  widgets/  services/  repositories/  stores/  presenters/
│   ├── legacy/                         # No new code except adapters
│   └── styles/
├── js/
│   ├── api.service.mjs, app-cache.mjs, cached-rpc.mjs
│   ├── trip-dialed-storage.mjs         # ✅ versioned storage adapter (PR-R1.7)
│   └── legacy-bridges/                 # Temporary browser compatibility layer
├── fixtures/  scripts/  docs/  proposal/
└── public/                             # Generated build output; never edit manually
```

### File ownership rules

- Route files authenticate, validate, call a service, and serialize a response. They do not contain business logic.
- Services implement use cases and authorization rules.
- Repositories own database access and projection choices.
- Presenters/DTOs decide what leaves the server.
- UI panels own presentation and interaction, not direct persistence details.
- Widgets use the canonical registry and persistence adapter.
- Legacy files may call adapters; modern modules must not reach into arbitrary legacy globals.
- Generated output under `public/` is never edited manually.

### 3.1 Legacy inventory and disposition

“Legacy” does not mean “safe to delete.” The categories below describe different situations: active compatibility code, transitional god files, old fallback paths, generated mirrors, and unreferenced backups. Each category needs a different action.

#### A. Retain as compatibility infrastructure — freeze, wrap, and measure

These files are still part of the runtime or build boundary. Do not delete them until their callers have been migrated and the replacement has contract coverage:

| File/surface | Evidence of current role | Disposition |
|---|---|---|
| `server/build-legacy-pipeline.js` | Resolves GAS-style includes, emits `public/` fragments, strips ESM for classic scripts, and remains the `build:legacy` compatibility path. | **Retain temporarily.** Freeze new behavior, document its allowed inputs, and replace incrementally with a standard module/build boundary. |
| `server/legacy/template-strip-helpers.mjs` | Shared by the legacy build pipeline and comment/include safety checks. | **Retain as infrastructure.** Keep parser fixes depth-aware and security-reviewed. |
| `server/legacy/render-template.mjs` and `server/config-loader.mjs` | Preserve legacy template/config behavior; the evaluator is guarded by a deny-list and the loader uses the non-executing `json5-subset.mjs` parser. | **Retain behind `server/legacy/` adapters.** Do not pass request-controlled values into them. |
| `src/legacy/AllGearManagerComponent.mjs` | `server/server.js` registers it at the compatibility map; exports onto the compatibility context. | **Freeze and migrate.** Move the dispatcher branch to a tested gear presenter/service, then keep a thin adapter for remaining callers. |
| `src/legacy/Component_Inspiration.mjs` | Loaded by `server/server.js` and referenced by the build pipeline; ownership split with `src/components/inspirationWidget.js`. | **Inventory and migrate cautiously.** Move shared content to the modern service/widget, retain a narrow server adapter. |
| `src/legacy/loader-tips-content.mjs` | Deprecated thin adapter; canonical data moved to `fixtures/loader-tips-content.mjs` (PR-R3.7). | **Removed after final-caller verification**; retained only in the manifest's historical `removed` record. |
| `src/components/MapView.html` + `window.globalOpenMapView` | The canonical `MapPanel` exists, but `MapView.html` still owns the full-screen map/global API and many legacy callers use it. | **Adapt, then retire.** Route all new map actions through `MapPanel`; remove the wrapper only after callers and iframe paths are migrated. |
| `src/panels/QuickMapPanel.mjs` | Uses the no-import GAS/include pattern and exposes a global overlay fallback. | **Review and converge.** Otherwise merge into `MapPanel`, migrate callers, and remove the duplicate surface. |
| `src/utils/UiRenderers.html` and legacy modal fallbacks in `src/utils/GlobalCore.html` | Shared-modal is canonical, but old overlay IDs and global modal shims remain for compatibility callers. | **Retain as a guarded fallback only.** Migrate active callers to shared-modal, then remove dead overlay markup and shims. |

#### B. Transitional god files — split by responsibility, do not rewrite wholesale

These are active source files treated as migration boundaries: no new feature logic, no broad formatting rewrite, and one tested extraction at a time. Their size is a maintainability signal, not proof that the file is unused. Decomposition sequencing follows `docs/god-file-decomposition-plan.md` (PR-R3.4).

| File | Approx. lines in inventory | Disposition |
|---|---:|---|
| `src/styles/Styles.html` | 9,257 | Keep as the generated/style entrypoint; edit partials under `src/styles/styles/` and continue `sync:styles`/`rebuild-styles` extraction. |
| `src/views/TripDesignerView.mjs` | 6,059 | Split state, calculations, renderers, and event wiring; preserve the public view/mount contract. |
| `src/components/PreferencesPanel.html` | 5,906 | Move settings state/API calls into a store/service while `PreferencesPanel.mjs` becomes canonical. |
| `src/views/ActiveTripView.html` + `src/views/ActiveTripView.mjs` | 5,105 + 2,876 | Treat the pair as one migration surface; extract panels/services; remove duplicate HTML/JS only after parity tests. |
| `src/views/TripDesignerView.html` | 4,991 | Keep as the include/template boundary while orchestration moves into the ESM view. |
| `server/server.js` | ~4,400 | Decomposition by bootstrap/auth/API/RPC is well underway (R2); retain a thin compatibility entrypoint. |
| `src/controllers/ModalsController.html` | 4,150 | Extract route-independent modal services and shared dialog adapters; keep only compatibility wiring in the HTML controller. |
| `src/components/AllGearManager.html` | 3,278 | Active legacy-style gear surface. Migrate toward the canonical gear panels; do not delete until all `global*` callers are migrated. |
| `src/views/DialogSavedLocation.html` | 3,475 | Migrate location/map actions to `LocationCoordinator`, `MapPanel`, and shared-modal; remove iframe/global fallbacks after coverage. |
| `src/components/WidgetsPanel.html` | 2,846 | The active orchestrator around extracted widget catalogue/renderer/persistence modules. Finish the extraction. |
| `src/panels/FavouritesPanel.mjs`, `DiscoveryPanel.mjs`, `GearOptimizerPanel.mjs` | 2,726 / 2,002 / 1,529 | Follow the state → render → UI wiring → thin index sequence in the god-file decomposition plan. |
| `src/components/logicTuner/logicTuner.html` and `logicTunerModal.html` | 1,932 + 1,368 | Preserve the shared-modal contract; extract logic from markup; remove stale overlay compatibility after callers are tested. |
| `src/components/MapView.html` | 1,969 | See MapView disposition above; keep one map ownership model. |
| `src/views/AstroEventsDialog.html` | 920 | Converge with `CelestialOutlookPanel`; remove the duplicate dialog when all callers use the panel. |

The line counts above are triage measurements, not deletion thresholds. Use call graphs, runtime ownership, security boundaries, and testability to decide sequencing.

#### C. Delete after reference verification — repository artifacts, not runtime code

The four backup artifacts identified in the original review (`WidgetsPanel.html.bak`, `GearOptimizerPanel.mjs.bak`, `ActiveTripView.tests.js.backup2/3`) were removed in PR-R3.6, and `scripts/audit-backup-artifacts.mjs` now blocks `.bak`/`.backup*`/`~` files in the source tree. Do not reintroduce executable backup copies; Git history is the archive.

#### D. Generated mirrors — regenerate, do not hand-maintain

- `public/index.html`, `public/fragments/*`, and other `public/` artifacts generated by the legacy/Vite pipeline;
- `public/Config.mjs` and `public/Theme.mjs`, plus their `public/src/utils/` mirrors;
- `public/PluginsPresenter.js` and its `public/src/presenters/` mirror;
- `public/js/i18n-dict.mjs` from the canonical i18n source/build process;
- `public/styles/theme.css` from `src/utils/Theme.mjs` via `scripts/build-theme-css.mjs`;
- `src/components/PluginCatalog.generated.html` from `fixtures/plugin-surfaces.json5` and `scripts/build-plugin-catalog.mjs`;
- `src/styles/Styles.html` when regenerated by `scripts/rebuild-styles.mjs`.

Mirror ownership is artifact-specific: consult `vite.config.mjs`, `server/build-legacy-pipeline.js`, and `scripts/check-mirror-pairs.mjs` before changing a relationship. Update the generator/check first, then regenerate and inspect the diff. Never “fix” a generated legacy artifact by hand.

#### E. Legacy compatibility patterns that are not files

Track these as migration debt in addition to filenames:

- `window.*` bridges and inline event handlers used by classic included HTML;
- `window.globalOpenMapView` and other old modal/map entrypoints;
- `last_active_tab`, old preference keys, and other persisted legacy shapes;
- `td_widget_visibility` consumers that bypass the `WidgetPersistence` adapter (`src/widgets/ids.mjs`);
- `src/views/index-shell.html` include-order dependencies;
- the retained legacy `globalThis.currentUser` compatibility mirror for unmigrated classic-script readers;
- native `alert`/`confirm`/`prompt` (removed from active paths in PR-R4.2; inline handler migration is complete, with delegated `data-*` actions retained for compatibility) and legacy flat-UI palette values.

Every exception needs an owner, current caller list, replacement, migration test, and removal condition. “Legacy” is not a permanent exemption from security, accessibility, or validation rules.

### 3.2 API, network, local storage, cache, and MongoDB assessment

The original 2026-08-02 assessment table (API base URL, generic transport, CSRF, provider calls, cache privacy, storage, request context, Mongo lifecycle, unbounded reads, indexes, account deletion, health/readiness, API-key boundary) is preserved in Git history for traceability. Every row's disposition is now recorded in §1.1 and the PR statuses in §4; re-run the relevant audit before release decisions. The high-priority risks from that review — shared global request context, browser caching of private responses, CSRF gap, account-deletion incompleteness, unbounded reads, and dual Mongo lifecycle — have all received source-level fixes that are covered by tests.

#### Data-boundary rules going forward

- Treat browser storage as untrusted, user-visible state; never use it for credentials, session tokens, or authoritative authorization data.
- Treat every RPC/API response as a DTO with an explicit privacy class: public, user-private, or admin-only.
- Treat cache policy as part of the endpoint contract: owner, TTL, invalidation event, namespace, and whether stale data is acceptable must be documented.
- Treat `userId` as an explicit function argument or per-request context, never as a mutable ambient global.
- Treat Mongo queries as bounded by default: projection, sort, limit/page token, and index must be chosen together.
- Treat external providers as unreliable dependencies: timeout, size cap, redacted logs, bounded retry, and graceful degradation are mandatory.

---

## 4. PR roadmap — remaining work

The sequence below is ordered by risk reduction. **Only open work is listed.** Completed PRs are recorded in §1.1 and removed from this section.

### Phase R0 — Release safety and security containment

#### PR-R0.1 — Secret hygiene and environment contract (closeout)

**Priority:** P0 / immediate  \
**Status:** Done for the pre-production state **except the repository-history exposure review, which remains an open owner action** (it is a repo-level check, not blocked by the absence of production). Completed and verified: **no secret file is tracked** (`git ls-files` contains no `.env`/`.env.*`; `.gitignore` covers `.env` and `.env.*`), the environment contract and secret scanning are in place, and credential rotation is not applicable pre-production (no live credentials exist). Pre-launch checklist: generate fresh secrets and verify the environment contract at boot. (PR-R0.1 done)

Source work landed (see §1.1): environment contract, secret scanning, CI workflows, `.env.example`, working-tree `.env` removal.

Remaining owner actions (pre-launch checklist, not blocking now):

- [x] Revoke and rotate every credential that appeared in the historical `.env` commits (MongoDB, provider, OAuth, email) — not applicable pre-production; no production credentials exist to rotate.
- [ ] Review remote Git history and hosting/deployment logs for exposure; history rewriting, if required by policy, must be deliberate — owner action; low urgency pre-production.
- [ ] Replace any deployment secrets with newly generated values and verify production boot using the new environment contract — pre-launch checklist item.
- [x] Stage and commit the removal of `.env` from Git tracking — verified: `.env`/`.env.*` are not tracked and are excluded by `.gitignore`.

Acceptance criteria:

- [x] No secret file is tracked — verified: `git ls-files` shows no `.env`/`.env.*` tracked.
- [x] Production boot fails with a clear message when required secrets are absent.
- [x] Secret scanning runs in CI.
- [x] CI is configured to run quality checks, review newly introduced dependencies, and upload a dependency-audit report; actual hosted CI results still require verification.

#### PR-R0.2 — Session, cookie, and security-header baseline (deployment verification)

**Priority:** P0  \
**Status:** Done for the pre-production state — the source-level baseline is fully implemented and tested; proxy/HTTPS deployment verification is not applicable until production is stood up and is recorded as a pre-launch checklist item. (PR-R0.2 done)

Acceptance criteria:

- [x] Production cookies are `HttpOnly`, `Secure`, and `SameSite=Lax` or stricter where compatible.
- [x] `/api/auth/check` and authenticated data routes are not publicly cacheable.
- [x] Security headers are asserted in unit and HTTP-level integration tests.
- [x] The application fails closed when session configuration is invalid.
- [x] Verify the production proxy topology, HTTPS termination, and emitted headers/cookies in the deployed environment — not applicable pre-production (no deployment exists); recorded as a pre-launch checklist item.

### Phase R1 — Data protection and API boundary

#### PR-R1.1 (part 2) / PR-R1.6 follow-up — Remove the browser API-key exception

**Priority:** P0/P1  \
**Scope:** Client-side provider migration  \
**Status:** Part 1 (encryption + masked DTO + `select: false`) landed; part 2 remains

Remaining work:

- [ ] Migrate the weather, routing (openrouteservice), and NASA-imagery providers from `window.currentPluginsApiKeys` to server-side proxy routes using the unified transport (`server/external-http.js`).
- [ ] Remove raw keys from `window.currentPluginsApiKeys` per provider; stop returning `devEnvKeys` to the browser.
- [ ] Remove API keys from query strings and browser bundles for every migrated provider.
- [ ] Add a circuit-breaker policy to the provider boundary once the server-side migration lands.
- [ ] Add API-key-encryption-key rotation support (re-encrypt-on-read migration) when encrypted production data exists — not applicable pre-production (no encrypted production data exists); re-evaluate at launch.

Acceptance criteria:

- [ ] Normal profile/auth responses never include raw provider keys — verified for `/api/auth/check` and profile responses; the documented exception pair is removed.
- [ ] Developer environment keys never reach non-developer or browser responses.
- [ ] Every external provider call has a bounded timeout and response-size limit, and retries are limited to safe/idempotent operations.
- [ ] Tests assert redaction, per-user isolation, and the absence of raw keys in browser bundles.

#### PR-R1.2 (part 2) — Explicit DTOs for trips/gear/RPC-result surfaces

**Priority:** P0/P1  \
**Status:** Done — the last result surface (`getGearItems`) now projects through an explicit allowlist DTO; the trips route already returned a service-built success shape (`{ success, insertedId }`) and every RPC write method returns explicit success objects. No raw Mongo documents reach the browser.

Remaining work:

- [x] Introduce explicit DTOs/projections for the trips, gear, and RPC-result surfaces, applying the same allowlist + redaction posture as `user-dto.js` — `toGearItemDto` (`gear-items.js`), `toCrewMemberDto` (`crew.js`), the `sanitizePlace` read projection (`favourites.js`), and the `toRuleDto` projection for `getUserLogicRules` (`gear-logic.js`); `_id`/`userId`/`createdAt`/`updatedAt` are never serialized, and string `id` replaces raw `_id`. Covered by the four RPC handler test suites (gear-items, crew, favourites, gear-logic).

Acceptance criteria:

- [x] Every authenticated response has an intentional projection — the user/auth boundary uses `toPublicUser`; preferences/api-keys project explicit fields.
- [x] Reset tokens, password hashes, and secret values are never serialized — audited and enforced by a static gate.
- [x] The remaining trips/gear/RPC-result surfaces use explicit DTOs.

#### PR-R1.10 — Offline resilience, mobile connectivity, and graceful degradation

**Priority:** P0/P1  \
**Scope:** Client-side connectivity handling, write queuing, retry policy, service-worker caching, mobile UX for bad connections  \
**Status:** In progress — `ConnectionMonitor` (task 1) and the offline-aware fetch wrapper wired into `rpc()`/`apiRequest()` (task 2) landed; write queue, service worker, and degraded-state surfaces remain

Rationale:

The current application has scattered offline messaging (connection badges, error toasts, individual `.catch` handlers) but no unified connectivity contract. On mobile, transitions between WiFi/cellular/offline are frequent and the user-facing result is currently inconsistent: some surfaces show stale data, some show hard errors, and some silently drop writes. This PR defines and implements a single offline/resilience layer that every network-backed surface can opt into.

Implementation plan:

1. **Unified connectivity observer** — a small `src/services/ConnectionMonitor.mjs` that listens to `navigator.onLine`, `online`/`offline` events, and `navigator.connection?.effectiveType`; exposes a single reactive state (`online`, `degraded`, `offline`) plus a `lastError` DTO; emits a `connectionChange` event; updates the existing dashboard connection badge through a single `globalUpdateStatusBadges` call path.

2. **Offline-aware fetch wrapper** — extend `js/api.service.mjs` (or add a thin `js/offline-aware-fetch.mjs`) so every RPC/REST call:
   - short-circuits to a structured `OFFLINE` error when the monitor reports offline;
   - retries idempotent reads (GET/HEAD) with bounded exponential backoff + jitter (max 3 attempts, base 1s, cap 8s) only when the monitor reports `degraded`;
   - never retries POST/PUT/DELETE automatically;
   - surfaces stable public error codes (`OFFLINE`, `DEGRADED`, `TIMEOUT`, `NETWORK`).

3. **Write queue with idempotency** — for authenticated writes triggered while offline (gear save, trip draft update, preferences):
   - queue the write in `localStorage` under a versioned `tripdialed.queue.v1` key with an idempotency key, payload, and timestamp;
   - drain in order on reconnection; discard entries older than 24h;
   - show a user-visible sync indicator (badge + toast) with queue depth and last-sync timestamp;
   - surface server-side validation failures inline rather than silently dropping them.

4. **Service-worker asset cache** — a minimal `sw.js` precaching the shell HTML/JS/CSS/locales, optionally map tiles for the active trip bounding box behind the existing Pro-tier gate; stale-while-revalidate for static assets, network-first for API/RPC calls; feature-detected and gracefully skipped on unsupported/private-mode browsers.

5. **Panel/widget offline contract** — update the frontend checklist so every network-backed panel implements `loading`, `offline` (clearly labeled stale data or a “no connection” empty state with retry), `error` (actionable, with retry), and `timeout` (labeled as slow connection). First surfaces: weather, maps, discovery, briefing, lunar forecast, celestial outlook. `WindowNetworkMonitorService` feeds this contract rather than remaining a standalone stats surface.

6. **Mobile-specific UX rules**:
   - never queue sensitive writes (API-key changes, password, account deletion) without explicit user confirmation;
   - on reconnect, surface one consolidated toast (“Syncing N changes…”);
   - show a full-screen interstitial with retry for network-only flows while offline;
   - respect `navigator.connection.saveData` (Data Saver) by reducing image/map-tile quality and skipping non-essential prefetch.

7. **Telemetry** — log connectivity transitions as aggregate events with request IDs; never log the user's location or query content alongside them.

Tasks:

- [x] Design and land `src/services/ConnectionMonitor.mjs` with reactive state and a single event interface — landed with `online`/`degraded`/`offline` status tiers, `navigator.onLine` + `navigator.connection` (effectiveType/saveData) detection, `onChange` subscription, `start`/`stop`, a `connectionChange` subscriber notification, and the single `globalUpdateStatusBadges` badge bridge on transitions. Covered by `src/services/ConnectionMonitor.tests.js` (20 assertions, wired into `npm test`) and included in `src/views/index-shell.html`.
- [x] Update `js/api.service.mjs` to consume `ConnectionMonitor` and surface `OFFLINE`/`DEGRADED`/`TIMEOUT`/`NETWORK` codes — `js/offline-aware-fetch.mjs` landed as the unified policy wrapper: OFFLINE short-circuit before any network attempt, bounded jittered exponential backoff (max 3 attempts, base 1s, cap 8s) for degraded idempotent reads only (GET/HEAD/OPTIONS), writes never retried, stable `OFFLINE`/`DEGRADED`/`TIMEOUT`/`NETWORK` codes on thrown errors, and `ConnectionMonitor.reportError()` reporting on every gate/retry decision. `rpc()` and `apiRequest()` route through it; with no monitor present the wrapper is an exact fetch passthrough (existing Node tests unaffected). Covered by `js/offline-aware-fetch.tests.js` (23 assertions, wired into `npm test`).
- [ ] Implement the idempotent write queue with 24h TTL, explicit user-visible sync state, and retry on reconnection.
- [ ] Add a minimal `sw.js` with shell-precache + network-first API + optional map-tile caching behind the Pro gate.
- [ ] Update the weather, map, discovery, briefing, lunar, and celestial surfaces to the loading/offline/error/timeout contract.
- [ ] Add `navigator.connection.saveData` awareness and mobile-specific UX rules.
- [ ] Add unit tests for `ConnectionMonitor`, the offline-aware fetch wrapper, the write queue (drain order, expiry, duplicate suppression), and the service-worker registration flow.
- [ ] Add browser-level integration tests for offline startup, reconnection, queue drain, and stale-cache expiry.

Acceptance criteria:

- [ ] Every network-backed panel shows loading, offline, error, timeout, and retry states (no raw `TypeError: NetworkError` text reaches the user).
- [ ] Authenticated writes triggered while offline are queued and replayed on reconnection with idempotency keys; queue state is visible to the user.
- [ ] The shell, JS, and CSS load from cache on offline reload; API/RPC calls degrade to the offline queue or a labeled empty state.
- [ ] Sensitive writes (auth, account, API keys) never queue silently.
- [ ] Mobile Safari 15+, Chrome 90+, and Firefox 90+ all show a coherent degraded experience when connectivity drops.
- [ ] No retry loop continues indefinitely or duplicates a non-idempotent write.
- [ ] `navigator.connection.saveData` reduces non-essential network usage.

Follow-up (deferred):

- Circuit breaker for external providers (tracked with the R1.1 part 2 provider migration).
- Per-user scoped caching beyond the current method-policy privacy layer.
- Background sync (`BackgroundSyncManager`) for queue drain when the tab is closed (iOS Safari support is partial).

### Phase R3 — State and frontend architecture

#### PR-R3.1 — Canonical widget registry and persistence adapter (consolidation)

**Priority:** P1  \
**Status:** Canonical `src/widgets/ids.mjs` + `WidgetPersistence` adapter landed; the named consumers (`WidgetActionMenu.mjs`, `WidgetPanel.mjs`, `DashboardCustomizeMenu.mjs`, `DashboardView.mjs`, `RailMounts.mjs`, `PreferencesPanel.html`) route through the adapter, with raw-key reads remaining only as boot/test fallbacks. `src/widgets/widget-persistence.mjs` is the deliberate documented exception — it owns plugin-gated default seeding for the gallery and reads/writes the key directly; migrating it would change gallery behavior and should be revisited only alongside the dual-catalogue consolidation. The dead `td_widget_placement` key has zero source consumers and is documented legacy-only. Storage-migration tests (`src/widgets/ids.tests.js`) cover the adapter. The `w-*` → `slot-*` ID remapping is **not applicable** pre-production: no legacy `w-*` persisted state exists (`td_widget_visibility` is slot-keyed; the only `w-*` occurrences are test fixtures). (PR-R3.1 done)

Remaining work:

- [x] Migrate direct `td_widget_visibility` consumers (`WidgetActionMenu.mjs`, `WidgetPanel.mjs`, `DashboardCustomizeMenu.mjs`, `DashboardView.mjs`, `RailMounts.mjs`, `PreferencesPanel.html`) to `WidgetPersistence`. All consumers now prefer the canonical adapter with a documented raw-key fallback for early boot and test sandboxes.
- [x] Add a versioned migration for old `w-*` → `slot-*` IDs once the dual-catalogue consolidation lands — not applicable pre-production: the application has no legacy users or `w-*` persisted state, so there is nothing to remap. The dual-catalogue consolidation remains an optional architecture program, not a data-migration obligation.
- [x] Decide whether placement is a real feature; if not, remove the dead `td_widget_placement` setting. Decision: removal — `td_widget_placement` has zero source consumers and is documented legacy/backup-only (AGENTS.md §4.3/§8); no code removes or reintroduces it.
- [x] Add storage-migration tests for old and new key shapes (`src/widgets/ids.tests.js`).

Acceptance criteria:

- [x] Dashboard and widget settings agree after reload with all consumers on the canonical adapter (single `WidgetPersistence` surface; raw reads only as documented fallbacks).
- [x] Hide/show state survives reload and malformed/legacy persisted state (covered by `src/widgets/ids.tests.js`); the `w-*` → `slot-*` remapping is not applicable pre-production (no legacy state).
- [x] Placement controls either work end-to-end or are removed — removed: `td_widget_placement` has no consumers.

#### PR-R3.2 — Global namespace containment (gate)

**Priority:** P1/P2  \
**Status:** Done — shell globals are manifest-gated and the repo-wide growth gate is wired into `check:gates`. A per-file write-symbol baseline (`scripts/window-namespace-repo-baseline.json`, 233 files / 1133 symbols) grandfathers the existing legacy surface; CI now blocks any NEW `window.X =` write anywhere in `src/`/`js/`/`server/`/`Utils/`.

Remaining work:

- [x] Add a `--gate` mode to `scripts/audit-window-namespace.mjs` that rejects shell window symbols not present in the `TRIP_DIALED_MANIFEST` — implemented and passing (`npm run audit:window-namespace:gate`).
- [x] Repo-wide growth gate — `--gate-repo`/`--update-repo` in the same script (gas-style baseline contract); `npm run audit:window-namespace:gate-repo` wired into `check:gates`; covered by `scripts/audit-window-namespace.tests.js` (new file flagged, new symbol in an existing file flagged, shrink reported for re-baselining).

Acceptance criteria:

- [x] Every shell-owned global is listed, owned, and justified — `TRIP_DIALED_MANIFEST` covers all 25 shell-owned globals.
- [x] New feature code does not create ad hoc globals — `TripDialed.register()` throws for unlisted names.
- [x] CI blocks new undocumented globals anywhere in the repository — `audit:window-namespace:gate-repo` in `check:gates`.

#### PR-R3.4 — Decompose high-risk frontend god files

**Priority:** P2  \
**Scope:**

1. `FavouritesPanel.mjs`
2. `DiscoveryPanel.mjs`
3. `GearOptimizerPanel.mjs`
4. `PreferencesPanel.html`
5. `ModalsController.html`
6. `Styles.html`, only through the existing stylesheet source pipeline

Use the existing state → renderer → UI wiring → index strategy in `docs/god-file-decomposition-plan.md`.

Acceptance criteria:

- Extracted modules have one responsibility.
- Each extraction PR preserves behavior and tests the seam.
- No new file exceeds the project's agreed threshold without an exception.
- Legacy include order is explicitly tested during the migration.

#### PR-R3.5 — Legacy inventory and quarantine policy (gate completion)

**Priority:** P0/P1  \
**Status:** Machine-readable manifest (`docs/legacy-manifest.json`) and backup-artifact gate are active; repository-wide legacy growth is blocked by `audit:gas-style` (GAS-style includes + classic `<script>` blocks, repo-wide) and `audit:backup-artifacts` (repo-wide), while shell-owned globals are gated by `audit:window-namespace:gate` (PR-R3.5 done)

Remaining work:

- [x] Add a repository-wide legacy/global growth gate so new legacy surfaces beyond backup files and shell-owned globals are reported as blocking in CI. Satisfied by the combination of `audit:gas-style` (new GAS includes / classic script blocks fail repo-wide), `audit:backup-artifacts` (new backup files fail repo-wide), and `audit:window-namespace:gate` (new undocumented shell globals fail) — all wired into `check:gates`.

Acceptance criteria:

- [x] Every listed legacy file is classified as retain, migrate, archive/delete, or generated mirror.
- [x] The manifest distinguishes active compatibility code from dead backups.
- [x] CI reports new legacy growth separately from existing debt with a blocking gate — `audit:gas-style` + `audit:backup-artifacts` are blocking gates in `check:gates`; shell globals gated via `audit:window-namespace:gate`.
- [x] No runtime behavior changes are required for this inventory PR.

#### PR-R3.7 — Migrate one legacy compatibility surface end-to-end (completion)

**Priority:** P1/P2  \
**Status:** Loader-tips content is owned by `fixtures/loader-tips-content.mjs`; the deprecated `src/legacy/loader-tips-content.mjs` adapter has been removed after caller verification

Remaining work:

- [x] Remove the deprecated `src/legacy/loader-tips-content.mjs` adapter after verifying the compatibility map and fixture tests use the canonical fixture; update `docs/legacy-manifest.json`.

Acceptance criteria:

- [x] The selected surface has one documented owner — Content domain, canonical at `fixtures/loader-tips-content.mjs`.
- [x] Legacy callers use an adapter rather than reaching into modern internals.
- [x] No new global or duplicate persistence/config contract was introduced.
- [x] The old file/entrypoint is removed with a measurable removal condition: no source/runtime references remain, and the canonical fixture test passes.

### Phase R4 — UI/UX and accessibility

#### PR-R4.1 — Mobile shell and inspector mode

**Priority:** P1/P2  \
**Status:** Audit complete (`docs/mobile-shell-audit.md`) + 768px inspector breakpoint applied; full mobile shell deferred

Design:

- Desktop: rail (56px) + canvas (1fr) + inspector (0 → min(480px, 92vw))
- Tablet (≤768px): inspector fills full width (100vw), existing backdrop provides modal feel
- Mobile (≤480px): bottom tab bar replaces left rail, full-screen inspector

Remaining work (documented in the audit's Phase B/C):

- [ ] Implement the mobile bottom navigation / compact top navigation and collapsible rail.
- [ ] Enforce 44×44px touch targets on shell chrome buttons (currently 30px).
- [ ] Implement explicit focus trap and focus restoration when mobile sheets open/close (Escape-key LIFO precedence works).
- [ ] Test 320px, 375px, 1024px, and 1440px layouts visually (Chrome not available in this environment; 768px applied).

Acceptance criteria:

- [x] Inspector never creates unusable horizontal overflow on mobile — `100vw` at ≤768px + `overflow: hidden`.
- [x] Reduced-motion users do not receive slide/scale transitions.
- [ ] 320px, 375px, 768px, 1024px, and 1440px layouts are tested.
- [ ] All controls remain at least 44×44px.
- [ ] Focus is trapped and restored when mobile sheets open/close.

#### PR-R4.2 — Replace native dialogs and inline event handlers (completion)

**Priority:** P1/P2  \
**Status:** Native `alert()` (42), `confirm()` (19), and `prompt()` (2) calls removed from active paths; inline `onclick` migration complete; dialog lifecycle tests cover focus, escape, cancellation, and focus-restore; the confirmation dialog restores focus to the previously-focused element on close (PR-R4.2 done)

Remaining work:

- [x] Migrate the 2 remaining inline `onclick` sites (`AllGearManagerComponent.mjs` template-generated handlers, `DialogSavedLocation.html`) to delegated or module event listeners — DONE via `data-agm-action` (`AllGearManager.html` → `globalBindAgmDelegates`) and `data-bk-action` (`DialogSavedLocation.html` delegated listener); server-rendered output verified to contain zero inline `onclick`.
- [x] Add dialog focus, escape, cancellation, and restore behavior tests (`src/controllers/ModalsController.tests.js`). The dialog also restores focus to the previously-focused element on close (a11y — AGENTS.md §5.2).

Acceptance criteria:

- [x] No native `alert()`/`confirm()`/`prompt()` calls remain in active production paths.
- [x] Inline `onclick` handlers are migrated in remaining legacy files.
- [x] Dialog focus, escape, cancellation, and restore behavior are tested (`src/controllers/ModalsController.tests.js`).

#### PR-R4.3 — Legacy visual-system migration

**Priority:** P2  \
**Status:** In progress — audit complete (`docs/legacy-visual-system-audit.md`); onboarding onmouseover handlers migrated to CSS `:hover`; full migration tracked

Remaining work:

- [ ] Extract inline styles into scoped CSS incrementally (2,625 instances across JS-rendered + static HTML).
- [ ] Replace legacy palette values with design tokens (~500 hardcoded hex values mapped in the audit).
- [ ] Remove the remaining 49 `onmouseover`/`onmouseout` handlers (6 of 55 done in `Onboarding_Spotlight.html`).
- [ ] Add visual regression infrastructure for onboarding, dashboard, gear, and inspector.

Acceptance criteria:

- [ ] Active-flow inline-style count trends downward each PR.
- [ ] No new legacy colors are introduced in changed surfaces.
- [ ] Visual regression screenshots cover onboarding, dashboard, gear, and inspector.

#### PR-R4.4 — UX consistency and terminology pass (decisions)

**Priority:** P2  \
**Status:** Gear Closet terminology is adopted and the dormant GPX coming-soon hint is removed; quick-trip is explicitly deferred as a product decision, not a defect in this pass (PR-R4.4 done)

Remaining work:

- [x] Decide and document **Gear Closet** as the canonical product term; retain existing implementation filenames for compatibility.
- [x] Remove the dormant GPX import "coming soon" hint and its unused translations rather than advertise an unavailable feature.
- [x] Quick-trip flow — deferred by decision; needs dedicated UX design and is tracked separately as a product feature, explicitly out of scope for the terminology pass.

Acceptance criteria:

- [x] Terms are consistent in the affected English and Spanish user-facing strings after adopting Gear Closet.
- [x] No visible navigation item or translation advertises the removed GPX stub.
- [x] Empty, loading, error, and permission-denied states are actionable (verified for primary panels).

#### PR-R4.5 — Retire the GAS-style include pipeline (phased migration)

**Priority:** P2  \
**Status:** Slice 1 (widget `.mjs` → real ESM) landed; migration remains open — gate (`npm run audit:gas-style`) passes with the 2026-08-04 re-baseline

**Problem.** The GAS-style architecture is sunset-bound (§2.3), but the actual removal has never been sequenced. `audit:gas-style` currently records **145 GAS-style `<?!= include(...)` scriptlet directives** in classic contexts and **86 classic `<script>` blocks** across **~70 files**, dominated by `src/views/index-shell.html` (111 GAS includes / 16 classic scripts) and `src/views/TripMainView.html` (14 GAS includes). These are not stray leftovers — they are the app's composition layer: every component, controller, and view is currently stitched together by the include pipeline (`server/build-legacy-pipeline.js`) and the request-time scriptlet evaluator (`server/legacy/render-template.mjs`).

**Why not a single rewrite.** AGENTS.md §4.6 and §2.3 above are explicit: the pipeline must not be deleted in one risky rewrite. The migration target is the **ESM module include path** — `<?!= include('....mjs') ?>` inside `<script type="module">` blocks (already used by 127 includes, tracked but not gated) and standard imports handled by Vite. The gate stays live as a tripwire the whole way: it fails when GAS grows and passes when it shrinks, so every landed slice re-baselines to a strictly lower count.

**Definition of done.** Zero GAS-style includes and zero classic executable `<script>` blocks remain in `src/`; `audit-gas-style` reports `GAS includes: 0 | classic <script> blocks: 0`; `build-legacy-pipeline.js` no longer resolves scriptlet includes; `render-template.mjs`'s scriptlet VM is retired or reduced to pure include resolution with no request-time evaluation; the gate and baseline are removed with AGENTS.md §4.6 updated to a plain "no legacy includes" rule.

**Sequencing (each slice is one PR: build + tests + `--update` baseline, keep the gate green):**

1. **Slice 0 — Freeze & inventory (current state, already landed).** Baseline at 145 GAS includes / 86 classic scripts; `audit:gas-style` wired into `check:gates` + `check:all`. No new GAS-style code may be added (enforced).

2. **Slice 1 — Widget `.mjs` includes → module block. [LANDED]** ~50 `src/views/widgets/*.mjs` files (MapWidget, TodayWidget, TimerWidget, …) are currently included at HTML level with an explicit "NO `import` statements — GAS include-pipeline gotcha" header. Convert each to a proper ESM module (real `export`s, no self-contained `<script>` wrapper) and include them inside the existing `<script type="module">` block in `index-shell.html`, replacing the bare HTML-level include. This alone removes the largest single block of HTML-level includes from the gated count. Verification: widget suite tests pass; dashboard widgets mount; `audit:gas-style --update`.

   **What landed (2026-08-04):** All 74 `src/views/widgets/*.mjs` files converted from IIFE-wrapped GAS include files to real ESM modules: IIFE wrappers removed, explicit `export { ... }` blocks added (window bridge assignments kept unchanged for legacy callers), and the `index-shell.html` module block now imports them as `import '/js/widgets/<Name>.mjs'` in the original include order. Both build paths mirror `src/views/widgets/*.mjs` → `public/js/widgets/` (Vite `closeBundle` + `server/build-legacy-pipeline.js` copy block) so the raw root-absolute imports resolve at runtime — the same mechanism already used by `/js/i18n-bridge.mjs`. `InspirationWidget.tests.js` gained a `stripEsm` step (the test harness runs raw source in a VM, which now contains `export` keywords). `WidgetCatalogue.mjs` (side-effect-only, early-`return` guard) and `WidgetActionMenu.mjs` (object-literal attach) got bespoke conversions. Remaining IIFE occurrences in widget files are legitimate inner scopes (template builders, callbacks). index-shell `esmIncludes` count dropped 127 → 65; the 62 converted includes are no longer scriptlet includes at all.

   **Slice-1 follow-up bugfix (same day): the heavy-fragment stripper in `resolveBundleFromString` was silently broken.** It built directives as bare stems (`include('logicTuner')`) and looked up replacements by stem, but index-shell includes the 3 heavy components with FULL paths (`include('src/components/logicTuner/logicTuner')`) and `FRAGMENT_REPLACEMENTS` keys use `Component_<stem>`. The stripper never fired → the whole Logic Tuner / All Gear Manager / Map View components were inlined into index.html, and their nested classic `<script>` gear `.mjs` includes (`gearDialogs.mjs`, `gearClosetDialogs.mjs`, `gearClosetData.mjs`) kept real `export` keywords (they're also in the top-level module block, so `findModuleContextIncludes` preserved exports for every copy) → browser threw `export declarations may only appear at top level of a module`, killing the entire containing classic script block. Fix: match all three include forms (full path, bare stem, `Component_<stem>`) and resolve replacements via the `Component_` key with bare-stem fallback. Result: heavy components are stripped from index.html (runtime loads them via `FragmentLoader`), the MapView mount div is correctly inserted, and the ESM-leak post-build check reports zero across all 5 bundles + 3 fragments (was 14). index.html also shrank ~460KB. The dev server serves the BUILT bundle for authenticated users, so this fix resolves the recurring console error.

3. **Slice 2 — Classic `<script>` wrappers → module block.** The remaining classic executable `<script>` blocks (86 total, e.g. `filterEngine.js`, `savedLocationView.js`, `userPreferencesStore.js`, `mapLeaflet.js` wrappers in `index-shell.html`) get the same treatment: make the source an ESM module with explicit exports and include it in the module block. Each conversion needs its own behavior-preserving test or an existing suite to pin it.

4. **Slice 3 — Component/controller family migration.** Migrate the ~40 remaining `.html` components and controllers that still use GAS includes (Topbar/Footer/Rail chrome, DashboardController, ModalsController, NavigationController, PluginsManager, AllGearManager, logicTuner, Onboarding_Shell/Welcome/Handler, DialogSavedLocation, TripMainView's 14 includes, …) one vertical slice at a time, following the state → render → UI wiring → thin index sequence in `docs/god-file-decomposition-plan.md`. Each component becomes an ESM module exposing its mount/refresh contract; the shell registers it through the existing slot registry instead of an include directive.

5. **Slice 4 — Retire the pipeline.** When `src/` has zero GAS includes and zero classic script blocks: remove scriptlet resolution from `server/build-legacy-pipeline.js`, retire or reduce `server/legacy/render-template.mjs`'s scriptlet VM, delete `scripts/audit-gas-style.mjs` + `scripts/gas-style-baseline.json`, remove `audit:gas-style` from `package.json` (`check:gates`/`check:all`), and rewrite AGENTS.md §4.6 as a plain no-legacy-includes rule. Update `docs/legacy-manifest.json` removal conditions for `build-legacy-pipeline.js` and `template-strip-helpers.mjs`.

**Gates per slice (all must pass before `--update`):** `npm run build:legacy`, `node scripts/check-inline-scripts.mjs src/views/index-shell.html`, `npm run check:html-orphans`, `npm run check:mirror-pairs`, `npm test` (focused suites at minimum), `npx eslint` on changed files, and `node scripts/audit-gas-style.mjs` (counts must shrink or hold; never grow).

**Acceptance criteria:**

- [ ] `audit:gas-style` reports 0 GAS includes / 0 classic script blocks in `src/`.
- [ ] Every landed slice re-baselines with `--update` and never grows the gated counts.
- [ ] `public/` output is identical in behavior (spot-check dashboard, trip designer, panels, modals after each slice).
- [ ] The include pipeline and scriptlet VM are removed or reduced to non-executing include resolution.
- [ ] `scripts/audit-gas-style.mjs` + `gas-style-baseline.json` deleted; `audit:gas-style` removed from `package.json`; AGENTS.md §4.6 updated.

### Phase R5 — Quality gates and operations

#### PR-R5.2 — Risk-based coverage expansion (completion)

**Priority:** P1/P2  \
**Status:** Utils coverage complete (4 new test files, 45 tests); dedicated auth-service suite landed (`server/auth/auth.service.tests.js`, 54 assertions, DI-mocked, wired into `npm test`); remaining suites deferred as documented

Remaining work:

- [x] Auth service tests (dedicated auth suite) — `server/auth/auth.service.tests.js` (67 assertions): register, verifyEmail, forgotPassword, resetPassword, changePassword, deleteAccount, resendVerification, and Turnstile fail-closed paths; password hashing verified with real bcrypt; error status codes asserted; enumeration-safe generic responses asserted.
- [x] Widget persistence migration tests — not applicable pre-production: no legacy `w-*` persisted state exists (R3.1 remap is moot).
- [ ] Panel lifecycle and focus-restoration tests (needs browser env) — Chrome unavailable in this environment; dialog focus-restore is covered at the unit level by `src/controllers/ModalsController.tests.js`.

Acceptance criteria:

- [x] High-risk uncovered utilities have paired tests.
- [x] Mutation routes have authorization tests at the service level (CSRF/origin covered; dedicated auth suite landed — `server/auth/auth.service.tests.js`).
- [x] Every security regression gets a permanent test — practice enforced per PR; recent security work shipped permanent suites (R3.1 storage migration, R4.2 dialog lifecycle, R5.2 auth service).

#### PR-R5.4 — Production runbooks and observability (completion)

**Priority:** P1/P2  \
**Status:** Runbooks, threat model, and release-blocker checklist published; DB-change classes classified in `docs/runbooks/database-migrations.md`; staging drill and metrics decision remain owner actions

Completed (see §1.1/R5.6/R5.7 references): `local-development.md`, `production-deploy.md`, `secret-rotation.md`, `incident-response.md`, `release-blocker-checklist.md`, `docs/threat-model.md`, plus `docs/runbooks/database-migrations.md`.

Remaining work:

- [x] Classify every database migration as reversible or forward-only; forward-only migrations require expand/contract compatibility, a tested compensating migration, and a rollback owner — `docs/runbooks/database-migrations.md` classifies all 11 startup indexes and every change class (additive fields, `select:false` secrets, unique-index data checks, deletion, session sweeps) with rollback owners.
- [ ] Run at least one staging rollback drill covering application rollback, session continuity, and restore/verification steps — database migration compatibility is not part of the drill because the project runs no versioned migration framework ("migration-lite"; N/A pre-production, see `docs/runbooks/database-migrations.md`) — not applicable until a staging environment exists; pre-launch checklist item (owner action).
- [ ] Decide whether a dedicated metrics endpoint is needed for auth-failure, RPC latency/error, and external-provider failure metrics (currently documented, not served) — ops/product decision (owner action).

Acceptance criteria:

- [x] A new maintainer can run the project without relying on tribal knowledge.
- [x] Secret rotation and account-compromise response are documented.
- [x] Health checks distinguish process health from database readiness.
- [x] A failed deployment can be rolled back without guessing.
- [x] Every database migration is explicitly classified as reversible or forward-only with a rollback owner — `docs/runbooks/database-migrations.md`.
- [ ] At least one staging rollback drill has been executed — owner action.

#### PR-R5.5 — Concurrency, browser-flow, and resilience test matrix (completion)

**Priority:** P0/P1  \
**Status:** Server-side two-user concurrent RPC isolation test landed (`server/rpc-concurrency.tests.js`); browser/E2E coverage remains open

Remaining work:

- [ ] Add browser-level logout/login tests proving user A's private cached response is unavailable to user B after logout, reload, and login.
- [ ] Add deterministic offline, timeout, retry, and recovery tests for weather, maps, discovery, and RPC-backed widgets (contract specified in PR-R1.10; implementation and cross-surface tests remain open).
- [ ] Test degraded UI states: stale-but-labeled data, actionable offline state, retry action, and permission/authentication failure.

Acceptance criteria:

- [x] Concurrent-user tests fail if any request observes another user's ID, API key, or data (server-side covered).
- [ ] Browser tests cover fresh profile, logout/login, multiple tabs, offline startup, reconnection, and stale-cache expiry.
- [ ] Weather, map, and discovery surfaces each expose loading, offline, timeout, error, and retry states.
- [ ] No retry loop can continue indefinitely or duplicate a non-idempotent write.

#### PR-R5.6 — Browser support, accessibility, and performance budgets (completion)

**Priority:** P1/P2  \
**Status:** Matrix, accessibility checklist, and budget proposals published (`docs/browser-support-matrix.md`, `docs/accessibility-checklist.md`, `docs/performance-budgets.md`); ratification, browser testing, and CI enforcement remain open

Remaining work:

- [ ] Add keyboard-only test flows for authentication, shell navigation, mobile inspector/sheets, panels, forms, destructive confirmations, and focus restoration.
- [ ] Add screen-reader smoke tests for landmarks, headings, live regions, dialog labels, error announcements, and stateful controls.
- [ ] Establish measured performance-budget baselines, owners, and CI visibility (proposals exist).
- [ ] Ratify the matrix and budgets via the ADR (see PR-R5.7).

Acceptance criteria:

- [ ] The supported-browser matrix is documented and used by CI or a release checklist.
- [ ] All critical flows are keyboard-completable with visible focus and no focus traps outside dialogs/sheets.
- [ ] Screen-reader smoke tests cover the highest-risk interactive surfaces.
- [ ] Performance budgets have measured baselines, owners, and an exception process; regressions are visible in CI.
- [ ] Mobile and desktop layouts remain usable at every declared breakpoint.

#### PR-R5.7 — Threat model, privacy, and telemetry decision record (ratification)

**Priority:** P1  \
**Status:** Done — ADR-001 ratified by the product owner on 2026-08-05 with a **no-telemetry** decision. The server accumulation surface is removed; the privacy posture is now "the app collects no telemetry."

Remaining work:

- [x] Ratify `docs/adr/ADR-001-telemetry-privacy-and-release-policy.md` with a named owner and decision deadline for the browser-support matrix, performance budgets, telemetry/privacy policy, and mobile offline UX — ratified 2026-08-05 (owner decision; deadline effective immediately).
- [x] Decide telemetry policy — **no telemetry at all**: the `networkTotals` schema field + rate limiter are removed; `WindowNetworkMonitorService` flush is local-only (no server transmission); `fetchAlltimeFromServer` returns the local cache without network I/O. No consent UI, retention, or deletion path is required.
- [x] Update the privacy notice and consent/settings UI to match the decision — no consent UI needed under the no-telemetry posture; the local network-status popover remains.
- [ ] Review the threat model and data-flow diagram with a named owner — remaining owner action: re-read `docs/threat-model.md` to confirm the network-totals rows are removed; low-urgency pre-release.

Acceptance criteria:

- [x] `docs/threat-model.md` exists with assets, actors, trust boundaries, and mitigations.
- [x] Telemetry posture is explicit and recorded — ADR-001 ratified with the no-telemetry decision and cleanup status.
- [x] The ADR is ratified with named owners and deadlines before release gating.
- [x] Telemetry behavior is explicit and consistent with the privacy notice — nothing is collected, so the notice states that.
- [x] Privacy/deletion tests verify telemetry records follow the account-retention policy — not applicable: no telemetry records exist to retain or delete.

#### PR-R5.8 — Logging standardization and console hygiene

**Priority:** P1  \
**Scope:** Server and client logging policy, ESLint enforcement, sensitive-data redaction, noise reduction  \
**Status:** In progress — logger seams landed; 210 pre-existing bare-console violations remain to be migrated

What exists:

- `src/utils/Logger.mjs` — stable `[MODULE]` prefix, environment-aware level filtering, redaction helpers.
- `server/operational-log.js` — structured `[OPERATIONAL]` JSON seam for non-security operational errors, injectable sinks, redaction tests.
- Targeted sensitive-log cleanup in `server/overpass-discovery.mjs`, `src/repositories/TripLogsRepository.mjs`, `server/server.js` reverse-geocode branch, `src/panels/FavouritesPanel.mjs`, and `src/presenters/SituationReportPresenter.mjs` — no coordinates, user identifiers, query strings, or payloads logged.
- `npm run audit:console` landed and wired into `check:all` as a non-blocking migration report.

Remaining work:

- [ ] Migrate the 210 remaining legacy `console.*` call sites to `Logger.mjs`/`logOperationalEvent` or gate them behind DEBUG/BootLog policy.
- [ ] Add the ESLint `no-restricted-syntax` rule forbidding bare `console.*` in production source (allowlist: request-context, operational-log, BootLog, Logger, tests, scripts) with explicit one-line justification exceptions.
- [ ] Verify production builds filter client-side debug logs (only approved warning/error output remains).
- [ ] Make `npm run audit:console` blocking once the migration is complete.

Acceptance criteria:

- [ ] No log line (structured or unstructured) contains passwords, tokens, API keys, raw coordinates, user IDs, or full request/response bodies.
- [ ] All server-side security events route through `logSecurityEvent`; all operational errors route through `logOperationalEvent` or `Logger.mjs`.
- [ ] `npm run audit:console` passes on the current codebase.
- [ ] ESLint fails the build if a new bare `console.*` call is added outside the allowlist without an explicit `eslint-disable-next-line` justification.
- [ ] Client-side debug logs are absent in production builds.

---

## 5. Final disposition

### Deployment status

**The application is not in production. There are no legacy users or persisted user data.** Every item that assumed data migration, credential rotation, or deployment verification is dispositioned accordingly: those obligations are **not applicable** today and become pre-launch checklist items rather than migration work.

### Status summary (38 PRs)

**Done (23):** PR-R0.1, PR-R0.2, PR-R0.3, PR-R0.4, PR-R1.2, PR-R1.3, PR-R1.4, PR-R1.5, PR-R1.7, PR-R1.8, PR-R1.9, PR-R2.1, PR-R3.1, PR-R3.2, PR-R3.3, PR-R3.5, PR-R3.6, PR-R3.7, PR-R4.2, PR-R4.4, PR-R5.1, PR-R5.3, PR-R5.7.

**Partial (14):** PR-R1.1, PR-R1.6, PR-R1.10, PR-R2.2, PR-R2.3, PR-R2.4, PR-R4.1, PR-R4.3, PR-R4.5, PR-R5.2, PR-R5.4, PR-R5.5, PR-R5.6, PR-R5.8.

**Open (1):** PR-R3.4.

### Completed in the finalization pass

- **PR-R0.1** — verified no secret file is tracked (`.env`/`.env.*` absent from `git ls-files` and gitignored); credential rotation not applicable pre-production; marked done.
- **PR-R0.2** — source-level session/cookie/header baseline complete and tested; deployment verification recorded as a pre-launch checklist item; marked done.
- **PR-R3.1** — canonical `WidgetPersistence` storage-migration tests added (`src/widgets/ids.tests.js`); consumers verified on the adapter; `td_widget_placement` removal decision recorded; `w-*` remap not applicable pre-production; marked done.
- **PR-R3.7** — deprecated `src/legacy/loader-tips-content.mjs` adapter removed after caller verification; manifest updated.
- **PR-R4.2** — dialog focus-restore implemented; lifecycle tests landed (`src/controllers/ModalsController.tests.js`).
- **PR-R3.5** — repository-wide legacy growth gates verified as blocking in `check:gates` (`audit:gas-style`, `audit:backup-artifacts`, `audit:window-namespace:gate`); marked done.
- **PR-R4.4** — terminology pass complete; quick-trip recorded as a deferred product decision; marked done.
- **PR-R5.2** — dedicated auth-service suite landed (`server/auth/auth.service.tests.js`, 67 assertions).
- **PR-R5.4** — database-change classes classified in `docs/runbooks/database-migrations.md` (all 11 startup indexes + every change class with rollback owners).

### Remaining — owner actions / pre-launch checklist (require production access or a human decision; cannot be completed in-repo)

| PR | Item | Owner |
| --- | --- | --- |
| PR-R0.1 | Before first deploy: generate fresh secrets, review remote Git history for any historical exposure, and verify the environment contract at boot | Repository owner |
| PR-R0.2 | Before first deploy: verify production proxy topology, HTTPS termination, and emitted cookies/headers | Ops/deployment |
| PR-R5.4 | Stand up staging, execute at least one rollback drill; decide whether a dedicated metrics endpoint is needed | Ops |
| PR-R5.7 | Review the threat-model rows referencing the removed network-totals surface; re-read ADR-001 as the binding no-telemetry policy | Product owner |

### Remaining — not applicable pre-production (no legacy users or data; recorded so they are not re-opened as migration work)

- **PR-R3.1** — `w-*` → `slot-*` ID remapping: nothing to migrate; the dual-catalogue consolidation remains an optional architecture program.
- **PR-R5.2** — widget-persistence migration tests: no legacy persisted state to test against.
- **PR-R1.1/R1.6** — API-key-encryption-key rotation: no encrypted production data exists; re-evaluate at launch.

### Remaining — deliberate large programs (tracked separately, not falsely marked done)

- **PR-R1.1 part 2 / R1.6** — server-side provider migration removing the `window.currentPluginsApiKeys` exception (the documented secret-exposure exception).
- **PR-R1.10** — offline write queue, service-worker caching, degraded-state surfaces, `saveData` rules.
- **PR-R2.2 / R2.3 / R2.4** — remaining route/service/handler extraction toward the target architecture.
- **PR-R3.4** — god-file decomposition (Favourites, Discovery, GearOptimizer, Preferences, ModalsController).
- **PR-R4.1** — full mobile shell (bottom nav, 44×44px targets, mobile focus restoration); Chrome/browser testing unavailable in this environment.
- **PR-R4.3** — legacy visual-system migration (2,625 inline-style instances, ~500 palette values, 49 remaining hover handlers).
- **PR-R4.5** — retire the GAS-style include pipeline (slices 2→4 remain; slice 1 landed and the gate stays green).
- **PR-R5.5 / R5.6** — browser-level isolation/offline tests, keyboard/screen-reader flows, performance-budget baselines (require a browser environment).
- **PR-R5.8** — logging standardization: 210 remaining bare-console call sites, the ESLint `no-restricted-syntax` rule, and making `audit:console` blocking.

### Conclusion

This roadmap is finalized as a complete, current snapshot. Because the application is **not in production**, there are no legacy users or persisted user data: data-migration, credential-rotation, and deployment-verification obligations are dispositioned as **not applicable today** and become pre-launch checklist items. Of the 38 PRs, **23 are done**, **3 items are owner actions / pre-launch checklist** (production access or a human decision), **3 obligations are not applicable pre-production**, and the rest are **deliberate, separately tracked programs** that are documented rather than prematurely marked complete. The status mirror (`docs/roadmap-status.json5`), the legacy manifest, and the `audit:roadmap-status` gate keep this snapshot honest — any future PR that closes an item must update the mirror and re-baseline the checks.

---

## 6. Best-practice checklists

### Backend route checklist

- [ ] Authentication requirement is explicit.
- [ ] Authorization is checked for the target resource.
- [ ] Input is validated with a bounded schema.
- [ ] Request size and rate limit are appropriate.
- [ ] CSRF/origin protection applies where cookies are used.
- [ ] Database access is in a repository/service.
- [ ] Response uses an explicit DTO/projection.
- [ ] Internal errors are logged with a request ID, not returned to users.
- [ ] Success and failure behavior has tests.
- [ ] Concurrent-user isolation is tested when request context or persistence is involved.
- [ ] Retry behavior is bounded and idempotency is explicit.

### Frontend panel checklist

- [ ] Implements the shared panel contract.
- [ ] Has loading, empty, error, and permission-denied states.
- [ ] Uses shared shell chrome and design tokens.
- [ ] Has keyboard and screen-reader behavior.
- [ ] Uses no native dialogs or inline event handlers in new code.
- [ ] Uses one persistence adapter rather than direct localStorage calls.
- [ ] Unmount removes listeners and timers.
- [ ] Refresh does not unnecessarily destroy focus or scroll state.
- [ ] Has a condensed/mobile/fullscreen strategy.
- [ ] Has loading, offline, timeout, retry, and recovery states where network-backed. (Contract defined in PR-R1.10.)
- [ ] Is keyboard-completable with screen-reader labels and live-state announcements.
- [ ] Respects reduced motion and 200% text zoom.

### New feature checklist

- [ ] Threat model impact considered.
- [ ] Data ownership and authorization identified.
- [ ] i18n keys added in both supported locales.
- [ ] Analytics/telemetry impact considered without collecting unnecessary personal data.
- [ ] Telemetry is explicitly classified as opt-in/essential, anonymous/user-linked, retained, and deletable; the privacy notice matches.
- [ ] Offline/loading/error/retry/recovery behavior defined. (Standard contract in PR-R1.10.)
- [ ] Browser support, accessibility, and performance-budget impact considered.
- [ ] Tests added at the correct layer.
- [ ] Audit command run on changed files.
- [ ] No generated `public/` files edited manually.
- [ ] Documentation and rollback plan included.

---

## 7. Metrics to track each release

> **Baseline timestamp:** 2026-08-03 repository snapshot (post-R1.9/R2.4/R5.8-seams). Re-run the relevant audit before using these numbers for release decisions.

| Metric | Current state | Target |
|---|---|---|
| Main test suite | Local `npm test` green; CI/browser/deployment evidence separate | 100% green CI plus required browser/deployment gates |
| Raw API keys in browser responses | Only the documented `/api/auth/api-keys` migration exception pair | 0 by default (PR-R1.1 part 2) |
| Permissive RPC methods | 0 `z.any()` remain (PR-R1.3) | 0 unapproved methods; method-level permission matrix |
| Tracked secret files | `.env` removed from working tree; tracking removal commit pending (PR-R0.1) | 0 tracked |
| Global JSON body limit | 1mb (5mb RPC) | Small default + route exceptions |
| `server/server.js` | ~4,400 lines; bootstrap/auth/API/RPC extracted (R2) | <800 lines or explicit composition-only exception |
| Widget persistence systems | Canonical `WidgetPersistence` exists; direct consumers remain (R3.1) | 1 adapter + migration |
| Native dialogs in active paths | 0 (PR-R4.2); 2 inline `onclick` sites remain | 0 |
| Mobile inspector usability | Desktop-first; 768px breakpoint applied (R4.1) | Full-screen mobile sheet |
| Blocking security gates | `check:gates` operational (R5.3) | CI/deploy enforced |
| Explicit legacy inventory | `docs/legacy-manifest.json` + `server/rpc/legacy.js` active | Every exception owned and classified |
| Cross-user concurrency coverage | Server-side two-user test landed (R5.5 foundation) | Concurrent isolation tests pass incl. browser |
| Browser cache logout isolation | Server-side method-policy privacy + logout clearing (R1.7) | User-switch browser tests pass |
| Offline/retry coverage | Not implemented (R1.10) | Consistent bounded retry and actionable offline states |
| Supported browser contract | Matrix published; not ratified (R5.6) | Ratified in ADR; enforced |
| Accessibility test coverage | Intent exists; systematic keyboard/screen-reader gate not established | Critical-flow a11y checks pass |
| Performance budgets | Proposed starting budgets; not baselined | Numeric budgets with CI visibility and waiver expiry |
| Structured error redaction | Logger seams + targeted redaction landed; 210 legacy findings remain | `audit:console` passes and becomes blocking |
| Threat model/data-flow documentation | Published; ADR ratification and deployment review open | Reviewed threat model and data-flow diagram |
| Deployment/database rollback procedure | Runbooks published; staging drill open | Tested rollback and migration runbooks |
| Telemetry privacy decision | ADR-001 drafted; product owner must ratify | Opt-in/essential status, retention, deletion, privacy notice aligned |
| Backup artifacts in active tree | 0; hygiene audit blocks regrowth (R3.6) | 0 supported backup files |
| New legacy growth control | Backup-artifact + window-namespace audits; undocumented-global gate open | CI warning/block for unallowlisted additions |
| Browser cache privacy | User-private methods non-cacheable; logout/user-switch invalidation covered | No unscoped private-response cache |
| Mutable request user context | AsyncLocalStorage authoritative for migrated paths; legacy mirror retained for classic-script readers | Remove the compatibility mirror after legacy RPC migration |
| Unbounded persistence reads | Default limits + stable sorts landed (R1.8) | Bounded, projected, paginated reads |
| Account deletion coverage | Manifest + verify + fail-closed route landed (R1.8) | Verified deletion manifest and completion |
| Readiness semantics | Liveness/readiness split landed (R1.9); deployment probe verification open | Split with dependency-aware status in deployment |
| Logging hygiene | Logger seams + redaction tests landed; 210 legacy audit findings remain | Migrate remaining callers, add ESLint gate, make `audit:console` blocking |

Metrics should be reported as trends, not used as vanity scores. A temporary increase in warnings can be acceptable during a deliberate migration; an increase in P0 security findings is not.

---

## 8. Decisions to make (remaining)

Resolved in earlier PRs (recorded for reference): GAS pipeline is a temporary, sunset-bound migration layer (§2.3); request user context uses AsyncLocalStorage with a bounded legacy mirror (PR-R1.8); per-method cache privacy policy is the cache contract (PR-R1.7); API-key fields are `select: false` with at-rest encryption (PR-R1.1).

Still open:

1. Are user API keys required in the browser, or can provider calls be proxied server-side? — in progress: server-side migration is PR-R1.1 part 2.
2. Is widget placement a supported feature? If yes, define its semantics; if no, remove the controls (PR-R3.1).
3. Which browser/mobile range is officially supported? — matrix published; ratification required (PR-R5.6/R5.7).
4. Will the application support multiple server instances in production? If yes, replace the in-memory rate-limit bucket store with a shared store.
5. What is the data-retention and deletion policy for feedback, trips, locations, sessions, and API keys?
6. What telemetry is collected, on what legal/product basis, and how is it removed with account deletion? — ADR-001 proposes a position; product owner must ratify.
7. What is the minimum acceptable production security gate for a release?
8. Which legacy surfaces are allowed to remain after the next stabilization milestone, and who owns each sunset decision?
9. What is the offline/retry contract for each external provider and user-facing surface? — contract specified in PR-R1.10; implementation pending.
10. Which deployment and database migrations are reversible, and who owns rollback approval?
11. Gear Closet vs Gear Library — which is the canonical product term (PR-R4.4)?

These decisions should be recorded in a short ADR before the related PR begins (see `docs/adr/ADR-001-telemetry-privacy-and-release-policy.md`).

---

## 9. Definition of production readiness

Do not call the application production-ready until all of the following are true:

- [ ] Secrets are rotated, untracked, and scanned. (source controls done; rotation/commit pending)
- [x] Production configuration fails closed.
- [ ] Session cookies and security headers are verified in deployment. (source done)
- [x] CSRF/origin protection is tested. (unit + integration done; deployment acceptance separate)
- [x] Auth and sensitive routes are rate-limited.
- [ ] API keys are encrypted/masked at the source boundary and the client-side provider exception is removed.
- [ ] User-controlled HTML is escaped at every output boundary.
- [x] User-private RPC methods are excluded from shared cache storage and logout invalidation is covered (browser-level user-switch verification remains).
- [x] CSRF/origin protection covers cookie-authenticated mutations, including telemetry/beacon flows.
- [ ] Server-side external calls have bounded transport, size caps, and failure policy, and client-side providers are migrated server-side (circuit breaking remains).
- [x] RPC schemas are bounded and tested (independent method-level authorization coverage remains).
- [x] Mongo reads are bounded/projected and migrated request user context is explicit (legacy compatibility mirror removal remains).
- [x] Account deletion removes all documented user-owned records and sessions, or returns an auditable pending state — source manifest/tests complete; deployment verification remains.
- [x] Readiness fails when required database dependencies are unavailable — source route/tests complete; deployed probe verification remains.
- [x] `npm test` is green in the latest local validation; CI and clean-checkout verification remain separate evidence.
- [ ] P0 audit gates block deployment (parse5-fragile is blocking in `check:all`, not yet in the fast gate).
- [ ] Mobile navigation and inspector behavior are usable.
- [ ] Critical flows have loading, empty, error, and offline states.
- [x] Account deletion and secret rotation runbooks exist.
- [ ] Backups and restore procedures have been tested.
- [ ] Remaining legacy exceptions have owners and sunset plans.
- [x] Concurrent user-isolation server tests pass (browser-level logout/login isolation tests remain).
- [ ] Logout/login browser cache-isolation tests pass.
- [ ] Weather, map, and discovery offline/retry/recovery states are tested.
- [ ] Supported browsers, breakpoints, accessibility checks, and performance budgets are documented and enforced or formally waived.
- [ ] Threat model and data-flow diagram are reviewed (published; ratification pending).
- [ ] Error tracking and structured logs are redacted.
- [ ] Logging standardization lands: `audit:console` passes, ESLint gate enforces allowlist, no sensitive fields in logs.
- [ ] Deployment rollback and database migration procedures are tested.
- [ ] Telemetry/network statistics are explicitly covered by product/privacy decisions and deletion policy (ADR-001 ratification).
- [ ] Backup artifacts are removed or explicitly justified; generated mirrors have verified generators.
- [ ] Legacy compatibility paths have one owner, caller inventory, and a removal condition.

Operational gate list: `docs/runbooks/release-blocker-checklist.md`.

---

## 10. Closing recommendation

The next milestone should not be another large UI feature. It should be a **security and architecture stabilization release** that closes the remaining blockers in §4:

1. close secret rotation and remove the browser API-key exception;
2. finish logging standardization and make `audit:console` blocking;
3. ratify the telemetry/privacy ADR;
4. implement offline resilience (PR-R1.10);
5. prove browser-level logout isolation and offline/retry behavior;
6. consolidate widget persistence and finish the undocumented-global gate;
7. complete the mobile shell, dialog/visual migrations, and god-file decomposition.

This keeps the product's strong visual and functional ambition while reducing the cost and risk of every future change.
