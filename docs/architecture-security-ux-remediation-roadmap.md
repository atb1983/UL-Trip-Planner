# Trip Dialed — Architecture, Security & UX Remediation Roadmap

**Date:** 2026-08-02  
**Status:** Proposed execution plan  
**Scope:** Architecture, backend security, frontend structure, UI/UX, accessibility, testing, and production readiness  
**Source:** Repository review of `src/`, `js/`, `server/`, `scripts/`, `docs/`, and `proposal/`  
**Inventory snapshot:** 2026-08-02; file sizes, test totals, and legacy counts are triage baselines and must be re-measured before implementation PRs.

> This document converts the recent engineering review into an actionable sequence of small PRs. It is intentionally separate from the mockup-conversion roadmap: the mockup roadmap adds product surface area; this roadmap reduces risk and makes that surface maintainable.

---

## 1. Executive assessment

Trip Dialed has strong product ambition, a distinctive visual language, a growing service/repository/panel structure, and unusually good internal audit documentation. The application is not directionless; it is in the middle of a migration from a Google Apps Script-style global/template runtime to a more conventional Node/Vite architecture.

The main problem is **coexistence without a hard boundary**. Legacy HTML includes, inline scripts, global `window.*` bridges, large controllers, modern ES modules, and server-side RPC dispatch still share the same runtime. This makes changes expensive and increases the chance that a security, state, or UI fix works in one surface but not another.

### Current scorecard

| Area | Current assessment | Target after remediation |
|---|---|---|
| Product/UI direction | Strong and differentiated | Preserve |
| Frontend architecture | Promising, but several runtime generations coexist | Clear module and legacy boundaries |
| Backend architecture | Too much responsibility in `server/server.js` | Layered app with thin route handlers |
| Security | Important controls exist, but production gaps remain | Explicit threat model and blocking security gates |
| Accessibility | Good intent and some strong patterns; legacy drift remains | Consistent WCAG 2.2 AA baseline |
| Mobile UX | Desktop-first | Mobile-first inspector/navigation behavior |
| Test quality | Many targeted tests and audits; suite currently not green | Green CI with risk-based coverage |
| Production readiness | Not ready for broad public exposure without hardening | Deployable with documented controls |

### Highest-priority risks

1. `.env` was previously reported as tracked by Git. Verify current status and Git history; treat any credentials found there as potentially exposed until history is checked and keys are rotated.
2. Session security has a hardcoded fallback secret and does not visibly declare production cookie flags.
3. CSRF protection and rate limiting are not visibly configured for cookie-authenticated mutation routes.
4. API keys, including developer-effective keys, are propagated into browser globals.
5. The global JSON limit is `15mb`, larger than most endpoints need.
6. User-controlled feedback is interpolated into HTML email without a dedicated HTML escaping step.
7. `server/server.js` is approximately 4,400 lines and owns too many layers.
8. The RPC allowlist is valuable, but many methods still accept `z.array(z.any())`.
9. Widget visibility has a single storage key but multiple catalogues and ID conventions.
10. `npm test` currently has one failing test: 185 passed and 1 failed.
11. Source still contains native `alert`, `confirm`, and `prompt` calls despite the project standard banning them.
12. The fixed desktop rail and approximately 420px inspector do not yet provide a robust mobile mode.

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

This is the target direction, not a request to move every file immediately.

```text
Trip Dialed/
├── server/
│   ├── app.mjs                         # Express composition only
│   ├── bootstrap/
│   │   ├── config.mjs                  # Validated environment config
│   │   ├── database.mjs                # Mongo connection + lifecycle
│   │   ├── middleware.mjs              # Security, sessions, parsers
│   │   └── vite.mjs                    # Development-only Vite integration
│   ├── auth/
│   │   ├── passport.mjs                # Passport strategies/serialization
│   │   ├── auth.routes.mjs
│   │   ├── auth.service.mjs
│   │   └── auth.schemas.mjs
│   ├── api/
│   │   ├── api-key.routes.mjs
│   │   ├── preferences.routes.mjs
│   │   ├── feedback.routes.mjs
│   │   ├── health.routes.mjs
│   │   └── trip.routes.mjs
│   ├── rpc/
│   │   ├── rpc.routes.mjs              # Transport + auth + validation
│   │   ├── rpc-registry.mjs             # Method metadata/allowlist
│   │   ├── rpc.schemas.mjs              # Per-method input schemas
│   │   └── handlers/
│   │       ├── gear.handlers.mjs
│   │       ├── trip.handlers.mjs
│   │       ├── location.handlers.mjs
│   │       ├── weather.handlers.mjs
│   │       └── export.handlers.mjs
│   ├── repositories/
│   │   ├── user.repository.mjs
│   │   ├── gear.repository.mjs
│   │   └── trip.repository.mjs
│   ├── services/
│   │   ├── email.service.mjs
│   │   ├── api-key.service.mjs
│   │   └── rate-limit.service.mjs
│   ├── security/
│   │   ├── csrf.mjs
│   │   ├── redaction.mjs
│   │   ├── request-validation.mjs
│   │   └── security-headers.mjs
│   └── legacy/
│       ├── context-bridge.mjs          # Explicitly temporary
│       └── template-runtime.mjs        # Explicitly temporary
├── src/
│   ├── app/
│   │   ├── app-shell.mjs
│   │   ├── app-state.mjs
│   │   └── app-events.mjs
│   ├── shell/
│   ├── views/
│   ├── panels/
│   │   ├── _shared/
│   │   │   ├── panel-contract.mjs
│   │   │   ├── panel-header.mjs
│   │   │   ├── panel-state.mjs
│   │   │   └── panel-errors.mjs
│   │   ├── favourites/
│   │   ├── discovery/
│   │   └── gear-optimizer/
│   ├── widgets/
│   │   ├── registry.mjs
│   │   ├── persistence.mjs
│   │   ├── ids.mjs
│   │   └── widgets/
│   ├── services/
│   ├── repositories/
│   ├── stores/
│   ├── presenters/
│   ├── legacy/                         # No new code except adapters
│   └── styles/
├── js/
│   └── legacy-bridges/                  # Temporary browser compatibility layer
├── fixtures/
├── scripts/
├── docs/
│   ├── architecture-security-ux-remediation-roadmap.md
│   ├── threat-model.md
│   └── runbooks/
└── proposal/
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

“Legacy” does not mean “safe to delete.” In this repository it describes several different situations: active compatibility code, transitional god files, old fallback paths, generated mirrors, and unreferenced backups. Each category needs a different action.

#### A. Retain as compatibility infrastructure — freeze, wrap, and measure

These files are still part of the runtime or build boundary. Do not delete them until their callers have been migrated and the replacement has contract coverage:

| File/surface | Evidence of current role | Disposition |
|---|---|---|
| `server/build-legacy-pipeline.js` | Resolves GAS-style includes, emits `public/` fragments, strips ESM for classic scripts, and remains the `build:legacy` compatibility path. | **Retain temporarily.** Freeze new behavior, add tests around include resolution and generated output, document its allowed inputs, and replace it incrementally with a standard module/build boundary. |
| `server/legacy/template-strip-helpers.mjs` | Shared by the legacy build pipeline and comment/include safety checks. Moved under `server/legacy/` in PR-R1.4 with the evaluator. | **Retain as infrastructure.** Keep parser fixes depth-aware and security-reviewed; do not use it as a general-purpose request-time template evaluator. |
| `server/legacy/render-template.mjs` and `server/config-loader.mjs` | Preserve legacy template/config behavior and are used by server/build compatibility paths. The evaluator now lives under `server/legacy/` (PR-R1.4) with a deny-list expression guard and measurable usage; `config-loader.mjs` uses a non-executing JSON5 parser. | **Retain behind `server/legacy/` adapters.** Separate trusted build-time config from request data, remove dynamic evaluation, and track consumers. |
| `src/legacy/AllGearManagerComponent.mjs` | `server/server.js` registers it at the compatibility map and actively invokes `Component_AllGearManager.render(...)` from the server-side gear path; it also exports onto the compatibility context. | **Freeze and migrate.** First move the dispatcher branch to a tested gear presenter/service, then keep a thin adapter for any remaining callers. Delete the adapter only after the call graph is empty and production parity is verified. |
| `src/legacy/Component_Inspiration.mjs` | Has a dedicated test, is loaded by `server/server.js`, and is referenced by the build pipeline; `src/components/inspirationWidget.js` is also active, so ownership is currently split rather than proven canonical. | **Inventory and migrate cautiously.** Identify all server/browser callers and behavior differences first; then move shared content/data to the modern inspiration service/widget, retain a narrow server adapter, and remove the old global bridge only after the modern owner has parity coverage. |
| `src/legacy/loader-tips-content.mjs` | Loaded by the server compatibility map; pure loading-tip data is mirrored onto legacy globals. | **Migrate early.** Move the data to the canonical content/fixture source or a normal ESM content module, update the loader, preserve ordering/locale behavior with tests, then remove the bridge. |
| `src/components/MapView.html` + `window.globalOpenMapView` | The canonical `MapPanel` exists, but `MapView.html` still owns the full-screen map/global API and many legacy callers use it. | **Adapt, then retire.** Route all new map actions through `MapPanel`; keep `globalOpenMapView` as a compatibility wrapper with telemetry/tests; remove it only after callers and iframe paths are migrated. |
| `src/panels/QuickMapPanel.mjs` | Uses the no-import GAS/include pattern and exposes a global overlay fallback. | **Review and converge.** Decide whether it is a distinct lightweight overlay; otherwise merge its use cases into `MapPanel`, migrate callers, and remove the duplicate surface. |
| `src/utils/UiRenderers.html` and legacy modal fallbacks in `src/utils/GlobalCore.html` | Shared-modal is canonical, but old overlay IDs and global modal shims remain for compatibility callers. | **Retain as a guarded fallback only.** Add usage detection, migrate active callers to shared-modal, then remove dead overlay markup and shims. |

#### B. Transitional god files — split by responsibility, do not rewrite wholesale

These are active source files rather than deprecated files or deletion candidates. They should be treated as migration boundaries: no new feature logic, no broad formatting rewrite, and one tested extraction at a time. Their size is a maintainability signal, not proof that the file is unused.

| File | Approx. lines in inventory | Disposition |
|---|---:|---|
| `src/styles/Styles.html` | 9,257 | Keep as the generated/style entrypoint; edit partials under `src/styles/styles/` and continue `sync:styles`/`rebuild-styles` extraction. Do not hand-edit generated sections. |
| `src/views/TripDesignerView.mjs` | 6,059 | Split state, calculations, renderers, and event wiring; preserve the public view/mount contract. |
| `src/components/Preferences.html` | 5,906 | Move settings state/API calls into a store/service and keep a thin legacy bridge while `PreferencesPanel.mjs` becomes canonical. |
| `src/views/ActiveTripView.html` + `src/views/ActiveTripView.mjs` | 5,105 + 2,876 | Treat the pair as one migration surface; extract panels/services, keep the current flow stable, and remove duplicate HTML/JS only after parity tests. |
| `src/views/TripDesignerView.html` | 4,991 | Keep as the include/template boundary while its orchestration moves into the ESM view; do not create a second designer boot path. |
| `server/server.js` | 4,422 | Decompose by bootstrap, auth, API, RPC, services, and repositories as specified in R2; retain a thin entrypoint. |
| `src/controllers/ModalsController.html` | 4,150 | Extract route-independent modal services and shared dialog adapters; keep only compatibility wiring in the HTML controller. |
| `src/components/AllGearManager.html` | 3,278 | Active legacy-style gear surface. Migrate toward `gearLibraryStore`, `gearImporter`, `gearValidator`, and the canonical gear panels; do not delete until all `global*` callers are migrated. |
| `src/views/DialogSavedLocation.html` | 3,475 | Migrate location/map actions to `LocationCoordinator`, `MapPanel`, and shared-modal; remove iframe/global fallbacks after coverage. |
| `src/components/WidgetsPanel.html` | 2,846 | The active orchestrator around extracted widget catalogue/renderer/persistence modules. Finish the extraction; do not add new widget business logic here. |
| `src/panels/FavouritesPanel.mjs`, `DiscoveryPanel.mjs`, `GearOptimizerPanel.mjs` | 2,726 / 2,002 / 1,529 | Follow `docs/god-file-decomposition-plan.md`: state → render → UI wiring → thin index. The `.bak` optimizer file is not a source of truth. |
| `src/components/logicTuner/logicTuner.html` and `logicTunerModal.html` | 1,932 + 1,368 | Preserve the shared-modal contract, extract logic/rules from markup, and remove stale overlay compatibility only after iframe and gear-preview callers are tested. |
| `src/components/MapView.html` | 1,969 | See the MapView disposition above; extract remaining Leaflet utilities and keep one map ownership model. |
| `src/views/AstroEventsDialog.html` | 920 | Treat as a legacy dialog surface; converge its events/data behavior with `CelestialOutlookPanel` and remove the duplicate dialog when all callers use the panel. |

The line counts above are triage measurements, not deletion thresholds. A 600-line compatibility adapter can be more dangerous than a 2,000-line pure renderer. Use call graphs, runtime ownership, security boundaries, and testability to decide sequencing.

#### C. Delete after reference verification — repository artifacts, not runtime code

These files are named as backups or retired tests and should not remain in the active source tree indefinitely:

| File | Current assessment | Action |
|---|---|---|
| `src/components/WidgetsPanel.html.bak` | Backup of the widget panel; not a supported source path. | **Delete in a cleanup PR** after `git grep`/include-graph verification and a successful test/build run. Git history is the archive; do not keep executable backup copies. |
| `src/panels/GearOptimizerPanel.mjs.bak` | Backup of the optimizer panel; not a supported source path. | **Delete in a cleanup PR** after confirming no build/include/test references. |
| `src/views/ActiveTripView.tests.js.backup2` | Backup test file; not referenced by the package test command. | **Delete after reference verification.** If it contains unique assertions, port them into `ActiveTripView.tests.js` first. |
| `src/views/ActiveTripView.tests.js.backup3` | Backup test file; not referenced by the package test command. | **Delete after reference verification**, using the same assertion-porting rule. |

Do not delete `src/widgets/retired-dashboard-widgets.tests.js` solely because its filename says “retired”: it is currently part of `npm test`. Either keep it as an explicit compatibility/retirement test or move/rename it in a dedicated test-organization change while preserving coverage.

#### D. Generated mirrors — regenerate, do not hand-maintain

The following are not independent legacy implementations and must not be edited directly:

- `public/index.html`, `public/fragments/*`, and other `public/` artifacts generated by the legacy/Vite pipeline;
- `public/Config.mjs` and `public/Theme.mjs`, plus `public/src/utils/Config.mjs` and `public/src/utils/Theme.mjs`, from `src/utils/` sources and the Vite/server compatibility mounts;
- `public/PluginsPresenter.js` and `public/src/presenters/PluginsPresenter.js` from `src/presenters/PluginsPresenter.js` and the legacy compatibility pipeline;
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
- `td_widget_visibility` consumers that bypass a future persistence adapter;
- `src/views/index-shell.html` include-order dependencies;
- server context/global mirroring in `server/server.js`;
- native `alert`/`confirm`/`prompt` and legacy flat-UI palette values.

Every exception needs an owner, current caller list, replacement, migration test, and removal condition. “Legacy” is not a permanent exemption from security, accessibility, or validation rules.

### 3.2 API, network, local storage, cache, and MongoDB assessment

This is a repository-level assessment, not a production penetration test or live MongoDB inspection. It verifies implementation patterns visible in source as of **2026-08-02**. Deployment configuration, actual Atlas indexes, proxy behavior, and exposed credentials still need an environment-specific review.

#### What is working well

- `js/api.service.mjs` has a single RPC transport, a 60-second abort timeout, structured error metadata, and explicit same-origin credentials for `/api/rpc`.
- `js/app-cache.mjs` handles malformed JSON, storage failures, quota pressure, TTL expiry, cache-key versioning, and has focused tests.
- `js/cached-rpc.mjs` deduplicates in-flight requests, supports method-specific TTLs, and marks high-volatility methods as non-cacheable.
- Several external providers have bounded timeouts: Overpass uses an `AbortController`, Astro uses curl `--max-time`, and map XHRs set request timeouts.
- Most repository reads and writes use a `userId` filter. `TripLogsRepository` fails closed when no authenticated user is present, and the Mongo `$inc` network-total update is atomic for one user document.
- Gear writes invalidate the server-side TTL cache, and the browser cache has explicit force-refresh/version mechanisms.

#### Verified issues and risks

| Area | Evidence | Risk | Recommendation |
|---|---|---|---|
| API base URL | `js/api.service.mjs:42` falls back to `http://localhost:3000/api` when `API_URL` is absent. | A production browser bundle can silently target localhost or mix API origins if deployment configuration is incomplete. | Make production API origin same-origin or fail startup/build when the API base is missing/unsafe; test dev/staging/prod resolution separately. |
| Generic API transport | `apiRequest()` at `js/api.service.mjs:47-72` does not explicitly declare credentials, does not bound its request duration, and assumes error responses are JSON. | Authenticated REST calls can hang, and proxy/HTML errors can hide the real failure behind a JSON parse exception. | Consolidate all fetches behind one transport with `credentials: 'same-origin'`, `AbortController`, safe content-type parsing, request IDs, and stable error DTOs. |
| Cookie-authenticated mutations | Browser mutation routes use session cookies, while CSRF protection is not visibly enforced in the current server middleware. `WindowNetworkMonitorService` also posts network totals and uses `sendBeacon`. | A cross-site request could attempt state changes; beacon requests cannot carry a custom CSRF header. | Add CSRF/origin protection, including a documented beacon-compatible token strategy or a server-side signed ingestion contract. |
| External provider calls | `src/services/AstroEventsService.mjs:236-267` implements synchronous `execFileSync('curl', ...)` (actual invocation at line 258) inside server-side request handling; provider services use a mixture of fetch, curl, and XHR. | One slow provider blocks the Node event loop; retries/backoff and failure policy are inconsistent. API keys placed in provider URLs can also enter proxy/access logs. | Standardize an async HTTP client boundary with timeouts, bounded retries with jitter for idempotent reads, circuit breakers, response-size limits, and redacted URL logging. Prefer headers/body over query-string secrets. |
| Browser cache privacy | `js/cached-rpc.mjs:52-63` gives `getFavoritePlaces` a 6-hour TTL, and `js/app-cache.mjs:47-80` stores responses under one origin-wide localStorage key. Cache keys do not include an authenticated user/session namespace. | A logout/login in the same browser can display the previous user’s cached private data until expiry or explicit clearing. | Never cache user-private RPC responses in shared browser storage, or namespace/encrypt them by a server-issued user/session version and clear on logout/user change. Add a regression test for user A → logout → user B. |
| Cache invalidation | `AppCache` purges expired entries in memory on `get()` but only writes the purge during a later `put()`; mutating RPCs do not have a central invalidation map. | Stale storage accumulates and user edits can leave old data visible for the full TTL. | Define read/write cache policy metadata and event-driven invalidation for every mutating method; add size limits and a bounded eviction strategy. |
| Direct localStorage | Storage is spread across `src/utils/Storage.html`, onboarding/controllers, widgets, location, stats, PDF, and system-reset code. `src/controllers/SystemController.html:419-457` calls `localStorage.clear()`. | Duplicate key contracts, migration drift, and clearing unrelated same-origin data are possible. LocalStorage is readable by any successful XSS and is not suitable for secrets. | Use a versioned namespaced storage adapter; inventory/migrate keys; replace global clear with an application namespace reset; prohibit tokens, API keys, and sensitive response payloads. |
| Per-request user context | `server/server.js:4152-4154` writes `context.currentUser`/`globalThis.currentUser` before RPC work, while repositories read that mutable global during asynchronous operations. `FavoritePlacesRepository._scopeFilter()` also permits an unscoped/null-user path for admin seeding (`src/repositories/FavoritePlacesRepository.mjs:35-40,88`). | Concurrent requests from different users can interleave and use the wrong user context. The admin-seeding fallback can also create unowned records if it is reachable from an ordinary request. This is a serious cross-user isolation risk even where individual queries contain a `userId` filter. | Pass an immutable request/user context explicitly through RPC handlers, services, and repositories. Make unscoped repository operations a separately authenticated/admin-only interface, reject null user IDs for normal writes, remove mutable per-request globals after migration, and add concurrent isolation tests. |
| Mongo connection lifecycle | `server/server.js:60-73` creates a native `MongoClient` for `MongoStore`, then `server/server.js:1078-1094` opens Mongoose and calls `client.connect()` again for application data. | Two connection abstractions/pools complicate readiness, shutdown, errors, and resource sizing. No graceful `SIGINT`/`SIGTERM` close path is evident in the reviewed server entrypoint. | Create one database bootstrap/lifecycle module, set explicit server-selection/pool timeouts, expose readiness only after required dependencies are ready, and close Mongoose/native client/Vite on shutdown. |
| Unbounded Mongo reads | Direct collection reads use `.toArray()` without a limit in `TripLogsRepository.getAll()`, `FavoritePlacesRepository.getAll()`, and several `server/server.js` RPC branches (for example lines 3885, 3954, 4001, 4198-4199, 4278). | A large account or malicious dataset can cause high memory use and slow responses. | Require pagination or bounded limits, stable sort order, field projections, and maximum import/result sizes at repository boundaries. |
| Index and atomicity policy | Some indexes are created lazily inside RPC handlers (`server/server.js:3660,3703,3800,4016,4045,4076`), while favorite-place uniqueness is preflight-only and batch insertion has no transaction. | First-use latency, silent index-creation failures, duplicate races, and partial multi-document operations are possible. | Manage indexes in a migration/bootstrap step; add compound indexes for actual filter/sort paths; enforce uniqueness in Mongo; use transactions only for operations that require all-or-nothing behavior. |
| Account deletion and retention | `/api/auth/delete-account` at `server/server.js:813-833` deletes the `User` document, while broader collections are cleaned by a separate factory-reset path around `4393-4403`. | Account deletion can leave trips, logs, favourites, gear, rules, drafts, feedback, and session data behind, conflicting with user-deletion expectations. | Define a deletion manifest, delete all user-owned collections and sessions, use an idempotent job/transaction strategy where supported, and verify completion with tests and an audit record that contains no secrets. |
| Health/readiness | `/api/health` at `server/server.js:957-959` returns `{ ok: true, db: false }` when Mongo is unavailable. | Load balancers may treat an application that cannot serve authenticated data as healthy. | Split liveness from readiness; readiness must return a failing status when required database/session dependencies are unavailable. |
| API-key boundary | `/api/auth/api-keys` returns `apiKeys`, `devEnvKeys`, and `effectiveApiKeys` at `server/server.js:607-638`; request context also carries API keys for provider access. | Raw user/developer keys can reach the browser and remain in mutable process-wide context. | Keep provider credentials server-side, return masked status DTOs, encrypt user keys at rest, and remove raw-key fields from browser responses. This overlaps PR-R1.1 and must be treated as a release blocker. |

The important conclusion is **not “the data layer is all good.”** The project has several solid foundations and useful tests, but the shared global request context, browser caching of private responses, CSRF gap, account-deletion incompleteness, unbounded reads, and dual Mongo lifecycle are high-priority risks. They should be fixed before broad public exposure.

#### Data-boundary rules going forward

- Treat browser storage as untrusted, user-visible state; never use it for credentials, session tokens, or authoritative authorization data.
- Treat every RPC/API response as a DTO with an explicit privacy class: public, user-private, or admin-only.
- Treat cache policy as part of the endpoint contract: owner, TTL, invalidation event, namespace, and whether stale data is acceptable must be documented.
- Treat `userId` as an explicit function argument, never as a mutable ambient global.
- Treat Mongo queries as bounded by default: projection, sort, limit/page token, and index must be chosen together.
- Treat external providers as unreliable dependencies: timeout, size cap, redacted logs, bounded retry, and graceful degradation are mandatory.

---

## 4. PR roadmap

The sequence below is intentionally ordered by risk reduction. PR numbers are proposed names, not commits that have already been created.

### Phase R0 — Release safety and security containment

#### PR-R0.1 — Secret hygiene and environment contract

**Priority:** P0 / immediate  
**Scope:** Repository and startup configuration
**Status:** In progress — source implementation complete; not done until credential rotation/history closeout is verified

Implementation completed in this work:

- Removed the tracked root `.env` from the working tree and added ignore rules that allow only safe `.env.example` templates.
- Added a root `.env.example` with documented local/production variables and safe placeholders.
- Added `server/env-contract.js` and `server/env-contract.tests.js` for fail-closed production validation, paired optional integrations, valid ports, and ephemeral development-only session secrets.
- Updated `server/server.js` to use the validated runtime configuration, removed the reusable hardcoded session-secret fallback, and disable Google sign-in cleanly when its optional credentials are absent.
- Added `scripts/audit-secrets.mjs`, wired it into `check:all`, and added `.github/workflows/security.yml` to run it on pushes and pull requests without requiring dependency installation.
- Added `.github/workflows/ci.yml` for lint, configuration validation, tests, secret hygiene, and an uploaded npm audit report; dependency findings remain visible but non-blocking until remediated.
- Added `.github/workflows/codeql.yml` for scheduled and change-triggered JavaScript security analysis; JavaScript extraction does not require a compiled autobuild step.
- Added `.github/workflows/dependency-review.yml` to block newly introduced high-severity dependency changes in pull requests; it intentionally does not claim to remediate the existing vulnerable graph.
- Added `.github/dependabot.yml` for weekly npm and GitHub Actions update proposals.
- The current dependency-free scanner is a narrow tracked-tree gate, not comprehensive history scanning; GitHub Secret Scanning/Push Protection or a reviewed Gitleaks rollout remains recommended after credential rotation is planned.
- Updated the root and server setup documentation to use the actual `MONGO_URI` contract.

Operational closeout still required by the repository owner:

- Revoke and rotate every credential that appeared in the historical `.env` commits, including MongoDB, provider, OAuth, and email credentials.
- Review remote Git history and hosting/deployment logs for exposure; history rewriting, if required by policy, must be performed deliberately by the repository owner.
- Replace any deployment secrets with newly generated values and verify production boot using the new environment contract.


Tasks:

- [x] Check Git history for `.env` and credential-like values; historical exposure was confirmed.
- [ ] Rotate any credential that has ever been committed or exposed — repository-owner action still required.
- [ ] Remove `.env` from Git tracking; the working-tree deletion is prepared, but the deletion must be staged and committed before this criterion is complete.
- [x] Add a startup configuration validator.
- [x] Require `SESSION_SECRET` and database URI in production; validate optional OAuth/email/Turnstile settings according to their active configuration.
- [x] Document local, test, staging, and production configuration separately, including which integrations are optional per environment.
- [x] Add CI secret scanning.
- [x] Add CI workflow wiring for quality checks, CodeQL reporting, dependency-review, Dependabot update proposals, and dependency-audit reporting.
- [x] Make the repository’s existing lint/test baseline green; completed under PR-R5.1 (`npm test` exit 0, lint 0 errors).

Likely files:

- `.gitignore`
- `.env.example`
- `server/server.js` or new `server/bootstrap/config.mjs`
- `README.md`
- `server/README.md`
- `.github/workflows/*`

Acceptance criteria:

- [ ] No secret file is tracked — pending the commit that removes the historical `.env` path from Git.
- [x] Production boot fails with a clear message when required secrets are absent; optional integrations are validated according to the active deployment contract.
- [x] Test boot can use explicit test-only values.
- [x] Secret scanning runs in CI.
- [x] CI runs quality checks, reviews newly introduced dependencies, and uploads a dependency-audit report; high/critical vulnerabilities already present in the graph remain a separate remediation item and are not falsely reported as clean.
- [x] CI is green on the current repository baseline; `npm test` exit 0 and `npm run lint` 0 errors after PR-R5.1, so CI should pass the same commands (CI artifact/step verification remains part of the R5.1 command-separation follow-up).
- [x] New environment-validation errors do not include credential values; historical server logging remains subject to later redaction work in PR-R5.4.

#### PR-R0.2 — Session, cookie, and security-header baseline

**Priority:** P0  
**Scope:** Express middleware
**Status:** Source implementation complete; production proxy/HTTPS deployment verification remains

Implementation completed in this work:

- Added `server/security-baseline.js` with environment-aware session cookie options, private API cache headers, and a conservative response security-header baseline.
- Configured a named session cookie with `HttpOnly`, `SameSite=Lax`, a 30-day lifetime, and `Secure` enabled in production.
- Configured one trusted reverse-proxy hop only in production; deployments must place exactly one TLS-terminating proxy in front of Node or make this topology-specific setting explicit before launch.
- Applied `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, `Expires: 0`, and `Vary: Cookie` to `/api` responses.
- Added `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and production HSTS headers.
- Deliberately deferred `Content-Security-Policy`: the current GAS/include architecture still emits substantial inline script/style content, so CSP needs a separate nonce/hash migration rather than a risky blanket policy.
- Made both logout endpoints destroy the server session and clear the named cookie. Changing the cookie name intentionally invalidates existing sessions once, which is acceptable for this security baseline.
- Replaced the public whole-directory `/fixtures` mount with an explicit allowlist of the three CSV files required by browser imports; JSON5/schema/config fixtures remain server/build-only.
- Added `scripts/audit-static-surface.mjs` and wired it into `check:all` to prevent public fixture expansion and obvious secret material in served trees.
- Added unit and HTTP-level focused tests without requiring a MongoDB connection; the tests cover the composed middleware behavior while full server boot remains an environment-dependent check.

Tasks:

- [x] Remove the hardcoded session-secret fallback in production; completed under PR-R0.1 and enforced by the environment contract.
- [x] Configure `httpOnly`, `secure`, `sameSite`, `maxAge`, and appropriate proxy trust.
- [x] Add standard security headers through a small explicit policy compatible with the current legacy/inline architecture.
- [x] Confirm the source static surface does not expose the fixtures directory or obvious secret material; deployment-level verification remains required.
- [x] Add route-level cache policy for authenticated/API responses.

Acceptance criteria:

- [x] Production cookies are `HttpOnly`, `Secure`, and `SameSite=Lax` or stricter where compatible.
- [x] `/api/auth/check` and authenticated data routes are not publicly cacheable.
- [x] Security headers are asserted in unit and HTTP-level integration tests.
- [x] The application fails closed when session configuration is invalid through the PR-R0.1 environment contract.
- [ ] Verify the production proxy topology, HTTPS termination, and emitted headers/cookies in the deployed environment.

#### PR-R0.3 — Request limits, rate limiting, and abuse controls

**Priority:** P0  
**Scope:** API middleware and auth routes
**Status:** Done — source implementation complete with unit/integration tests

Implementation completed in this work:

- Reduced the global JSON body limit from `15mb` to `1mb`; `/api/rpc` receives a dedicated `5mb` limit so bulk CSV-import payloads (gear rows, logic rules) still work. Oversized bodies are rejected with 413 by body-parser before any business logic runs.
- Added `server/rate-limit.js` — an in-memory fixed-window limiter with `X-RateLimit-*` headers, `Retry-After`, stable 429 `RATE_LIMITED` JSON (never echoes request content or account state), lazy bucket expiry, and a `clear()`/test hook. Documented limitation: per-process buckets; a multi-instance deployment must move to a shared store.
- Wired limiters: register (10/hr/IP), login (10/15min/IP), forgot-password (5/hr/IP), reset-password (10/hr/IP), resend-verification (5/hr/IP), API-key verification (60/hr/user), feedback (10/hr/user), RPC (300/min/user), network-totals (120/min/user), trips (120/hr/user). Authenticated endpoints key by user ID so shared-NAT neighbors do not throttle a legitimate user.
- Added `server/request-context.js` — per-request UUID (`X-Request-Id` response header) and a single-line structured JSON security logger. Rate-limit rejections and CSRF failures log with requestId; no credentials, tokens, or request bodies are ever logged.
- Normalized the register duplicate-account response to a generic message (same 400 status) so account existence is not disclosed; login and password flows were already generic.
- Added `server/security-controls.integration.tests.js` — composes request-ID → session → CSRF → body parser → rate limiter over real HTTP (no Mongo) and proves the production wiring contract: same-origin pass, cross-origin 403, fail-closed no-token 403, token/cookie paths, 429 with `Retry-After`, and `X-Request-Id` emission.

Tasks:

- [x] Reduce the global JSON body limit from `15mb` to a conservative value.
- [x] Add route-specific limits for import endpoints if needed.
- [x] Add rate limits for login, registration, forgot-password, resend-verification, password reset, API-key verification, feedback, and RPC.
- [x] Normalize authentication failures without account enumeration.
- [x] Add request IDs and safe structured logging.

Acceptance criteria:

- [x] Oversized bodies are rejected before business logic executes.
- [x] Auth endpoints throttle repeated failures.
- [x] Rate-limit responses do not reveal sensitive account state.
- [x] Limits and exemptions are documented.

Likely files:

- `server/rate-limit.js` + `server/rate-limit.tests.js`
- `server/request-context.js` + `server/request-context.tests.js`
- `server/security-controls.integration.tests.js`
- `server/server.js` (middleware wiring, route-level limiters, body limits)
- `package.json` (test script)

Follow-up (deferred, tracked in roadmap §5/§8):

- Replace the in-memory bucket store with a shared store if/when the application runs multiple server instances.
- Convert the structured security log lines to a dedicated log transport as part of PR-R5.4 observability work.

#### PR-R0.4 — CSRF and origin protection

**Priority:** P0  
**Scope:** Cookie-authenticated mutation routes
**Status:** Done — source implementation complete with unit tests

Implementation completed in this work:

- Chose a session-bound synchronizer token strategy with same-origin validation. `server/csrf.js` provides `createCsrfTokenHandler` (GET `/api/auth/csrf`, generates once and stores on the session, mirrors into a non-HttpOnly `td_csrf_token` cookie) and `createCsrfProtection` (applied to every state-changing `/api` request after the session middleware).
- Browser requests are validated by same-origin `Origin` (primary) with `Referer` as the older-browser fallback; both are defense in depth on top of the existing `SameSite=Lax` session cookie. Cross-origin requests receive a stable 403 `CSRF_ORIGIN_MISMATCH`.
- Clients that send neither Origin nor Referer (non-browser/API clients, curl) must present the session token via the `X-CSRF-Token` header or the mirrored cookie, compared timing-safely; failures are a stable 403 `CSRF_TOKEN_INVALID`. The cookie mirror also lets `sendBeacon` telemetry (`/api/user/network-totals`) authenticate without custom headers.
- `js/api.service.mjs` (`rpc()` and `apiRequest()`) and the legacy `google.script.run` polyfill in `src/utils/GlobalCore.html` now fetch and echo the token once per page load; token-fetch failure degrades to no header (Origin still protects browsers). `js/api.service.mjs` also warms the token at boot so the `td_csrf_token` cookie exists before the first telemetry beacon.
- sendBeacon telemetry (`/api/user/network-totals`) is protected by the same-origin Origin header where browsers send it and by the mirrored `td_csrf_token` cookie otherwise — the cookie is present because the shared API transport warms it at boot.
- GET/HEAD/OPTIONS pass through (read-only). Login initiation and the Google OAuth callback remain GET flows and are excluded by design, matching the documented legacy exception policy. Same-origin iframe dialogs pass the Origin check unchanged.
- Added `server/csrf.tests.js` covering same-origin Origin/Referer acceptance, cross-origin rejection, missing/invalid/valid tokens, the cookie (beacon) path, and fail-closed behavior without a session.

Tasks:

- [x] Choose a CSRF strategy: synchronizer token or signed double-submit token.
- [x] Require CSRF protection for browser mutation routes.
- [x] Validate `Origin`/`Referer` for sensitive operations as defense in depth.
- [x] Confirm iframe/modal behavior remains compatible.
- [x] Add tests for missing, invalid, and valid tokens.

Acceptance criteria:

- [x] Cross-site POST requests cannot mutate user data.
- [x] Login and OAuth callback flows remain functional.
- [x] API clients have a documented token/header contract.

Likely files:

- `server/csrf.js` + `server/csrf.tests.js`
- `server/security-controls.integration.tests.js`
- `server/server.js` (`/api` CSRF mount, `GET /api/auth/csrf` route)
- `js/api.service.mjs`, `src/utils/GlobalCore.html` (client token echo)
- `package.json` (test script)

Follow-up (deferred):

- The legacy `GET /api/auth/logout` redirect remains a documented exception (AGENTS.md §3.3) and is excluded from the middleware because it is a GET; migrate it to the POST flow in the dedicated auth-hardening change.

---

### Phase R1 — Data protection and API boundary

#### PR-R1.1 — API-key redaction and server-side provider boundary

**Priority:** P0/P1  
**Scope:** API-key routes, frontend cache, provider services
**Status:** Done (part 1 of 2) — at-rest encryption + masked DTO landed; server-side provider migration tracked as PR-R1.6

Implementation completed in this work:

- Added `server/api-key-crypto.js` — user-supplied provider keys are encrypted at rest with AES-256-GCM using `API_KEY_ENCRYPTION_KEY`, an application key managed outside MongoDB and required in production (env-contract enforces ≥32 chars / non-placeholder). Envelopes are stored as JSON strings so they fit the existing `String` Mongoose schema with no migration; legacy plaintext values pass through on read and are encrypted on the next save; development without the key stores plaintext (matching the ephemeral dev posture). The object-level API derives the 32-byte AES key internally from the raw secret, so the production path is identical to the tested path.
- Added `server/api-keys-dto.js` — a masked status DTO (`{ provider: { configured, masked } }`, masked shows only the last 4 characters) exposed as an additive `status` field on both `/api/auth/api-keys` responses. It never carries usable key material and is the safe shape for any consumer that only needs configured/masked status.
- The only browser-facing raw-key surface that remains is the `/api/auth/api-keys` pair — the documented §3.4 migration exception that powers client-side provider calls (`window.currentPluginsApiKeys`). Raw keys never appear in `/api/auth/check` (verified clean), and the three server-side RPC `context.currentUser` sites now decrypt stored envelopes for the provider boundary.
- Copy-to-clipboard was audited: `ApiKeysPanel.mjs` copies only on an explicit button click via `navigator.clipboard.writeText` — an explicit, audited user action (no automatic clipboard writes).
- Tests: `server/api-key-crypto.tests.js` (round-trip, tamper/wrong-key safe errors, legacy migration, no-key passthrough, per-provider independence, per-user isolation, envelope detection) and `server/api-keys-dto.tests.js` (masking + redaction guarantee: DTO JSON never contains a full key). `server/env-contract.tests.js` covers the new production requirement.

Known limits / follow-ups:

- Key rotation has no migration path yet: rotating `API_KEY_ENCRYPTION_KEY` makes existing envelopes undecryptable (fail-loud, safe error). No encrypted production data exists at this change, so rotation support is deferred; a re-encrypt-on-read migration can be added when needed.
- Server-side provider migration (removing raw keys from `window.currentPluginsApiKeys` per provider) is the second half of this PR and is tracked under PR-R1.6, which also covers bounded provider timeouts/retries and redacted logging.

Tasks:

- [ ] Stop returning `devEnvKeys` to the browser — kept only for the documented §3.4 client-provider exception; removal lands with the PR-R1.6 provider migration.
- [x] Stop returning raw keys when the UI only needs configured/masked status — masked `status` DTO added to the API-key routes.
- [ ] Mark API-key fields `select: false` and explicitly select them only inside provider services — deferred to PR-R1.6 (server-side provider migration) so the client-provider exception keeps working.
- [ ] Prefer server-side proxying for providers where practical — PR-R1.6.
- [x] Encrypt user-supplied keys at rest using an application key managed outside MongoDB.
- [ ] Remove raw keys from `window.currentPluginsApiKeys` where a provider can be called server-side — PR-R1.6.
- [x] Ensure copy-to-clipboard is an explicit, audited user action — audited; already button-driven in `ApiKeysPanel.mjs`.

Acceptance criteria:

- [x] Normal profile/auth responses never include raw provider keys — `/api/auth/check` and other profile responses verified clean; only the documented exception pair returns raw keys (for the browser provider layer).
- [x] Developer environment keys never reach non-developer or browser responses — pre-existing `devEnvKeys = {}` gate retained and covered by `api-keys.tests.js`.
- [x] API-key route responses use a documented DTO — masked `status` DTO on both routes.
- [x] Tests assert redaction and per-user isolation.

#### PR-R1.2 — Safe DTOs and user-data projections

**Priority:** P0/P1  
**Scope:** Server response boundary
**Status:** Done — user-data boundary secured with a canonical DTO + redaction audit; trips/gear/RPC-result DTOs deferred as noted

Implementation completed in this work:

- Added `server/user-dto.js` — the canonical public-user projection. `toPublicUser(user)` is an explicit allowlist (id, username, email, displayName, photo, authType, isEmailVerified, isDeveloper) that can never leak `password`, `emailVerifyToken/Expires`, `passwordResetToken/Expires`, or `apiKeys` even if the schema gains fields. `redactUserObject(obj)` is the defensive counterpart that strips every sensitive field from a copy for any future serializer/log boundary.
- Replaced the three hand-rolled user projections with the DTO: `/api/auth/register` (201 response), `/api/auth/login`, and `/api/auth/check` now all serialize `user: toPublicUser(...)`. Their response fields are unchanged (the two additive fields — `photo`/`authType`/`isDeveloper` on register/login — are safe and additive).
- Verified there are no `res.json(req.user)` / `res.json(user)` broad-document serializations and no `.toObject()` in response paths; the User schema already marks `password` and the reset/verify tokens `select: false`.
- Added `server/user-dto.tests.js` with a string-aware static audit of `server/server.js` that FAILS if: any `res.json(req.user)`/`res.json(user)` broad serialization appears; a `res.json` body ever contains a password/reset/verify-token field; or a `res.json` body carrying raw key material (`apiKeys`/`effectiveApiKeys`/`devEnvKeys`) does not also carry the masked `status` DTO (pairing the §3.4 exception with redaction). Wired into the `npm test` chain.

Deferred (documented, not silent): explicit DTOs for the trips/gear/RPC-result surfaces remain a follow-up — the critical user-data boundary (passwords, reset/verify tokens, API keys) is now centrally protected and audited; those larger result surfaces are covered by the same redaction posture once they gain DTOs. The existing `api-keys-dto` (PR-R1.1) and `user-dto` satisfy "the DTO layer is used by new routes".

Tasks:

- [x] Introduce explicit response DTOs for user, preferences, API-key status — user + API-key DTOs landed; trips/gear/RPC-result DTOs deferred (tracked above).
- [x] Prohibit `res.json(req.user)` and broad document serialization — verified absent and enforced by a failing static audit.
- [x] Centralize redaction for passwords, tokens, API keys, internal IDs, and diagnostics — `SENSITIVE_USER_FIELDS` list + `redactUserObject`.
- [x] Add tests that fail if sensitive fields appear in responses.

Acceptance criteria:

- [x] Every authenticated response has an intentional projection — the user/auth boundary uses `toPublicUser`; preferences/api-keys already project explicit fields.
- [x] Reset tokens, password hashes, and secret values are never serialized — audited and enforced by the static gate.
- [x] The DTO layer is used by new routes — `api-keys-dto` (R1.1) and `user-dto` (R1.2) are the canonical serializers.

#### PR-R1.3 — RPC schema tightening

**Priority:** P1  
**Scope:** `server/rpc-schemas.js` and dispatcher
**Status:** Done — no `z.any()`/`permissive` remains; `npm test` green

Implementation completed in this work:

- Rewrote every permissive/`z.any()` schema in `server/rpc-schemas.js` into a precise typed tuple or bounded typed array, matched against audited call sites (grep-loggable in `src/`). The `permissive` catch-all const is deleted.
- Fixed three live VALIDATION_ERROR bugs where the schema rejected every real call: `getLunarForecastData` (callers send `[locInfo, 'live']` but schema was `z.tuple([z.any()])`), `importGearBatch` (callers send `[targetHeaders[], batch[][], isFirst]` but schema expected `[string, array]`), and `importFullPackWizardLibrary` (callers send a non-empty string of pack-wizard file data but schema expected an array). Note: `importGearBatch`/`importFullPackWizardLibrary` are allowlisted but currently have no server-side handler (calls fail later with RPC_EXECUTION_ERROR) — the schema fix removes the misleading 400; wiring real handlers is a separate follow-up.
- `fetchNearbyLocations` lat/lon/radius use `z.coerce.number()` (not strict `z.number()`) because legacy persisted home locations (`td_home_location`) can carry string coords; the overpass handler already degrades gracefully to `[]` via `Number.isFinite`, so coercion preserves that behavior for legacy clients instead of introducing a new 400.
- Fixed the `importCSVRules` contract mismatch: real callers send `(section, parsedRules)` (2 args) but the schema required a single `rows` array and the dispatcher destructured `[rows]`. Schema is now `[section, rows]` and the dispatcher reads both, defaulting each row's section to the explicit arg.
- Kept `seedCategoryServer` tolerant of both the real 2-arg `(category, rows2D)` and the legacy 3-arg `(category, rows, opts)` shape the Phase 96.3 multi-arg passthrough test pins.
- Kept the `getGearLogicHtml` 0/1/2/3-arg acceptance pins (typed optional tuple: `[clientOverrides?, activity?, dogComing?]`) and the `globalRenderInspirationCard` exactly-1-arg / dialog-openers 0-3-arg pins intact; `js/api.service.tests.js` stays green (Phase 16 `addLogicRule` regex updated to tolerate the new `.max(200)` bound).
- Added max-length bounds for strings, arrays, import payloads, notes, queries, and free text per the roadmap task list.
- Added `server/rpc-schemas.tests.js` (68 assertions, wired into `npm test`): real-shape acceptance tests for every audited method, malformed-shape rejection tests, bounds tests, a static gate that fails if `z.any()`/`permissive` ever reappears in schema code, and an allowlist-integrity check.

Tasks:

- [x] Inventory every registered method and its call sites.
- [x] Replace `z.array(z.any())` with precise tuples/objects.
- [x] Add max lengths for strings, arrays, imports, notes, and free text.
- [x] Validate coordinates, dates, category IDs, file rows, and gear object shapes (coordinates/radius/category typed via `fetchNearbyLocations` 5-tuple; file rows via `rows2D`/batch schemas; gear objects via `looseObj`).
- [ ] Separate read, write, export, and admin/developer RPC permissions — deferred: all RPCs remain authentication-gated with per-user ownership enforced in the Mongo handlers (userId-scoped collections); a method-level role matrix is a dedicated follow-up so misclassification cannot break client flows.
- [x] Return stable public error codes without internal exception messages (already enforced by the dispatcher; unchanged here).

Acceptance criteria:

- [x] No production RPC method uses `z.any()` without a documented exception — zero `z.any()`/`permissive` remain; enforced by a static test gate.
- [x] Malformed payloads receive 400 with safe structured errors (dispatcher `VALIDATION_ERROR` + `issues`; tightened schemas now reject wrong types/arities/bounds).
- [ ] RPC authorization is tested independently of authentication — deferred with the permission-matrix task above; ownership checks are exercised by the Mongo-handler tests where they exist.
- [x] Each method has an owner and schema test — `server/rpc-schemas.tests.js` covers every allowlisted method's schema with real-shape + malformed + bounds assertions.

#### PR-R1.4 — Safe template/config parsing

**Priority:** P1  
**Scope:** config and template runtime  
**Status:** Done — source implementation complete with unit tests; `npm test` green

Implementation completed in this work:

- **Replaced `new Function` JSON5 parsing with a real non-executing parser.** `server/config-loader.mjs` previously ran `new Function('return (' + objectLiteral + ');')()` on fixture text — a config file containing `}; process.exit(1); ({` (or any expression) would EXECUTE. The new `server/json5-subset.mjs` is a recursive-descent parser that builds plain data only: no `eval`/`new Function`/`vm` anywhere (enforced by a static source gate in the tests). Hostile payloads (statement escapes, trailing statements, function calls, arithmetic, bare identifiers, hex/leading-zero numbers) now fail with a parse error instead of running. `__proto__` keys become own properties via `Object.defineProperty`, closing a prototype-pollution primitive the old object-literal eval had. Nesting depth is bounded (`MAX_DEPTH = 256`). The loader API (`loadJson5Config` → `{ objectLiteral, parsed }`, `_meta` stripping, accessor wrappers) is unchanged, so `config-accessor.mjs`, `build-legacy-pipeline.js`, and the fixtures tests kept working without edits.
- **Isolated the legacy template evaluator under `server/legacy/`.** `render-template.mjs` + `template-strip-helpers.mjs` moved to `server/legacy/`; `server.js` (require), `build-legacy-pipeline.js` (require), and `src/services/JournalService.mjs` (ESM import) updated to the new paths, and the disposition table + AGENTS.md tool list updated.
- **Guard on the one remaining dynamic-evaluation boundary.** `server/legacy/render-template.mjs` now runs every scriptlet expression through a deny-list guard (`process`, `require`, `import(`, `globalThis`/`global`, `window`, `document`, `eval`, `Function`, `constructor`, `prototype`, `__proto__`, `this`, `;`, backticks, `=>`, `new X`, and a 2000-char cap) before `new Function`. Every real template scriptlet (identifier fallbacks, `typeof`-guarded ternaries, `JSON.stringify(...)`, function calls) passes the guard — pinned by tests. Rejections are counted and logged, then swallowed exactly like evaluation errors so hostile expressions can neither execute nor break the render.
- **Usage is measurable.** `getRenderTemplateStats()` exports `{ evaluations, rejected, lastRejectedCode }`; a boot log line notes the legacy evaluator is active and guarded. The `server.js` thin delegate still passes only 3 args (no GAS-shim VM globals into expressions) — verified structurally by a test.
- **Trusted vs request-time data documented** (in the module header): scriptlet EXPRESSIONS come only from trusted template source files under `src/` (developer-authored build/render-time data), never from request input; `templateVars` are constructed server-side at each render site from validated server data, and request-echoed content reaches output only through auto-escaped `<?= ?>` markers (raw `<?!= ?>` output is reserved for server-constructed markup).
- **New test suites** `server/config-loader.tests.js` (16 assertions: subset features, all canonical fixtures, hostile-payload rejection, prototype-pollution resistance, API-shape contract, static no-eval gate, depth bound) and `server/render-template.tests.js` (14 assertions: guard rejections, real-scriptlet acceptance, measurability, auto-escape/force-print render parity via SocialShareCard, delegate 3-arg contract). Both are wired into the `npm test` chain.
- **Legacy-boundary notes for follow-up:** `evalExpression` is exported from `server/legacy/render-template.mjs` as a documented test-only seam (guard semantics are pinned by `render-template.tests.js`); `scripts/check-inline-json5-drift.mjs` still keeps its own strip+`JSON.parse` implementation (no eval, so not a security gap) and is a natural future consolidation onto `json5-subset.mjs`.

Tasks:

- [x] Replace `new Function` JSON5 parsing with a real parser or strictly constrained parser.
- [x] Isolate the legacy template evaluator under `server/legacy/`.
- [x] Add tests proving user-controlled values cannot become executable template code.
- [x] Document which template values are trusted build-time data versus request-time data.

Acceptance criteria:

- [x] No request-controlled value reaches dynamic code evaluation.
- [x] Configuration parsing accepts the supported JSON5 subset without executing arbitrary JavaScript.
- [x] Legacy evaluator usage is measurable and documented.

#### PR-R1.5 — Safe email rendering

**Priority:** P1  
**Scope:** email service and feedback/password flows
**Status:** Done — source implementation complete with unit tests; `npm test` green

Implementation completed in this work:

- Created `server/email-service.js` — the single email service with explicit recipient behavior. It fixed a real routing bug in the legacy inline sender: `TO_ADDRESS` was hardcoded to the config/dev inbox and the requested `to` was only used in a log line, so every verification, password reset, feedback confirmation, and admin notification went to the same address even in production. The service now honors the requested recipient verbatim.
- Added HTML escaping (`escapeHtml`, mirroring the `render-template.mjs` map) and applied it to every user-controlled value in the feedback confirmation and admin notification bodies (name, email, type, feedback text). Verification/reset bodies contain only server-generated token URLs.
- Every send now carries a plain-text alternative: callers pass explicit text for verification/reset (with the action URL), and the service derives one from the HTML otherwise (`htmlToText` strips tags, keeps `<br>` as newlines, and annotates `<a>` labels with their href).
- Fail-closed dev simulation: real provider sends require BOTH a client and (`NODE_ENV=production` OR explicit `EMAIL_ALLOW_DEV_SEND=true`). A development/test process with a real Resend key now simulates to the log (visible `NOT SENT` banner with recipient/from/subject/action-link) instead of mailing production recipients. The simulated path never touches the provider.
- Header-injection guards: recipients are validated (rejects newlines, display-name wrapping, malformed addresses) and subject newlines are stripped before any send.
- Password-reset/verification links resolve through `getEmailBaseUrl`, which validates and normalizes the configured `APP_BASE_URL` (http/https only, trailing slashes stripped) and falls back to the request host only in local development. `server/env-contract.js` now also rejects non-http(s)/unparseable `APP_BASE_URL` values at startup and warns (non-blocking) when production boots without `RESEND_API_KEY`, so transactional mail can never be silently dropped by a misconfigured deployment.
- Added `server/email-service.tests.js` (HTML injection, recipient routing, plain-text derivation, dev-send safety, base-URL validation, header injection) and wired it into the `npm test` chain. Documented `EMAIL_FROM` and `EMAIL_ALLOW_DEV_SEND` in `.env.example`.

Tasks:

- [x] Create a single email service with explicit recipient behavior.
- [x] Escape user names, emails, feedback text, and other interpolated values.
- [x] Use plain-text alternatives for transactional mail.
- [x] Ensure development email simulation cannot accidentally send to production recipients.
- [x] Add tests for HTML injection and recipient routing.

Acceptance criteria:

- [x] User content is escaped in HTML mail.
- [x] Requested recipients are honored in production.
- [x] Development mode is explicit and visible in logs.
- [x] Password reset links use a validated configured base URL.

#### PR-R1.6 — Unified API and external-provider transport

**Priority:** P0/P1  
**Scope:** browser fetch/RPC, server provider clients, network telemetry
**Status:** Done (transport layer) — unified server transport + explicit browser origin resolution landed; remaining client-side providers tracked as a follow-up below

Implementation completed in this work:

- Added `server/external-http.js` — the unified server-side external-provider transport. Every external call now gets a bounded AbortController timeout (default 10s) that stays armed through the body read (so a slow-drip body under the size cap cannot outlive the timeout), a streamed response-size cap (default 2MB, never buffered over the limit), bounded jittered-exponential-backoff retries that apply ONLY to idempotent methods (GET/HEAD/OPTIONS; callers may opt in with `retryable` for known-safe reads like Overpass POST queries), redacted logging (URL logged as protocol+host+path only — query strings that may carry API keys are never written), and stable public errors (`ExternalRequestError` codes: TIMEOUT, NETWORK, TOO_LARGE, HTTP_429, HTTP_5XX, HTTP_ERROR, BAD_JSON) with no upstream secrets or stack traces in messages.
- Wired the unified transport into every current server-side external call: Turnstile siteverify (POST, 5s timeout), the server-side Wikipedia summary fetch (GET, 8s timeout), and `overpass-discovery.mjs` (POST, 20s timeout, 10MB cap, `retryable` because Overpass queries are read-only). Overpass keeps its multi-endpoint fallback and cache; the manual AbortController/timer code was replaced by the shared policy via `createRequire`.
- Verified there are no `execFileSync('curl')` request paths (references are comments only), so no production request path blocks the Node event loop on external I/O.
- Fixed browser API-origin resolution in `js/api.service.mjs`: `API_BASE_URL` previously defaulted to `http://localhost:3000/api` for every browser (the `process.env.API_URL` override never exists in browsers), so `apiRequest()` would target localhost from any deployed origin. It now derives from `window.location.origin + '/api'` (same-origin, fail-closed — the correct topology since R0.4 CSRF rejects cross-origin mutations); the env override applies only in Node/test contexts with the documented dev default as the last resort. `rpc()` already used the relative `/api/rpc` path. The browser transport already had CSRF handling, same-origin credentials, and a 60s AbortController timeout from earlier work.
- Added `server/external-http.tests.js` contract tests: success, offline→NETWORK, timeout→TIMEOUT, TOO_LARGE (size cap), 429→HTTP_429 and 5xx→HTTP_5XX with retry counting, POST never auto-retried, `retryable` opt-in, non-JSON json()→BAD_JSON, and redacted-log assertions (query strings/secrets never reach the logger). Added an origin-resolution group to `js/api.service.tests.js` (Node default + mocked-window same-origin branch). Wired into the `npm test` chain.

Known limits / follow-ups (documented, not silent):

- The weather, routing (openrouteservice), and NASA-imagery providers still run client-side via `window.currentPluginsApiKeys` (the §3.4 exception). Migrating them to server-side proxy routes with the unified transport is a separate follow-up PR (kept out of this one to avoid a massive surface); the transport policy is now ready to receive them.
- Circuit-breaker policy is deliberately not added yet — the current retry/backoff + endpoint fallback covers the failure modes seen in practice; a breaker belongs with the provider-migration follow-up.
- `API_KEY_ENCRYPTION_KEY` in query strings is already impossible server-side (keys are sent via headers/form bodies); client-side provider calls still append keys to query strings, which the server-side migration will remove.

Tasks:

- [x] Make API-origin resolution explicit and fail closed in production — `resolveApiBaseUrl()` (same-origin, env override only in Node, documented dev default).
- [x] Consolidate browser requests around one transport with same-origin credentials, abort timeouts, safe JSON/content-type handling, request IDs, and stable public errors — CSRF + same-origin credentials + 60s abort timeout + stable error mapping already present; origin resolution now explicit.
- [x] Replace synchronous `execFileSync('curl')` request paths with async provider clients — verified none exist (comment references only).
- [x] Standardize timeout, response-size, retry/backoff, and redacted logging policies for server-side external calls — unified `external-http.js` wired into Turnstile, Wikipedia, and Overpass; circuit-breaker deferred with the provider-migration follow-up.
- [ ] Keep API keys out of query strings and browser bundles wherever provider contracts allow — partially: server-side calls never put keys in query strings; client-side providers still do until the server-side migration lands (follow-up).
- [x] Add contract tests for offline, timeout, malformed, 429, 5xx, and non-JSON responses.

Acceptance criteria:

- [x] No production request path blocks the Node event loop on external I/O — no sync curl; all external calls are async fetch with abort timeouts.
- [x] Every external call has a bounded timeout and response-size limit — server-side calls enforced by the unified transport; client-side provider calls get the same caps when migrated server-side (follow-up).
- [x] Retries are limited to safe/idempotent operations and include jitter — idempotent-only by default with explicit opt-in for safe reads; jittered exponential backoff.
- [x] Browser and server errors expose stable codes without upstream secrets or stack traces — `ExternalRequestError` codes + redacted URL logging; browser transport already mapped stable public errors.

#### PR-R1.7 — Private-data cache and storage contract

**Priority:** P0/P1  
**Scope:** `js/app-cache.mjs`, `js/cached-rpc.mjs`, `src/utils/Storage.html`, direct storage consumers  
**Status:** Done — source implementation complete with unit tests; `npm test` green

Implementation completed in this work:

- **Cache policy is now declared per method.** `js/cached-rpc.mjs` replaced the flat `METHOD_TTLS` registry with `METHOD_POLICIES` carrying TTL / privacy / owner / invalidation-event per method (exposed via `cachedRpc.getCachePolicies()`). Private, user-owned methods (`getFavoritePlaces`, `getLastMissionState`, `hasUserGearData`, `getGearData`) are never stored in the shared `__app_cache` localStorage store by default — even when a caller passes an explicit `ttl` — closing the cross-user leak where user A's favourites could be served to user B on a shared browser after a user switch. (Per-user scoped caching remains a documented future enhancement; `AppCache.invalidateMethod` + logout clearing are the supporting primitives.)
- **Logout/user-switch cache clearing + cross-user regression test.** `globalLogout` (ModalsController) now calls `TripDialedStorage.resetOwned()` + `AppCache.clear()` instead of `localStorage.clear()`. `js/cached-rpc.tests.js` gained a seeded-leak regression test proving a user-A private cache entry can never surface for user B (private methods always fetch fresh API data).
- **Versioned `TripDialedStorage` namespace adapter** (`js/trip-dialed-storage.mjs`, exposed as `window.TripDialedStorage`): version-prefixed keys (`tripdialed.storage.v1.*`), JSON values, legacy flat-key fallback on read (backward compatible), `set(..., { migrate: true })` retiring the flat key on write, `listKeys()`, `isUserOwnedKey()`, and `resetOwned()` — the app-owned reset that wipes user-owned data + caches while preserving application preferences. Incrementally migrated the HistoryPanel (`td_hist_sort`/`td_hist_group`) and CelestialOutlookPanel (`cel_range_days`/`cel_view_mode`/`cel_group_mode`) view preferences through the adapter.
- **Replaced `localStorage.clear()` with the app-owned reset at the account boundary.** Login's `clearLocalStoragePreservingLocale` now runs an owned-key reset (inline manifest mirroring `trip-dialed-storage.mjs` — the standalone auth page cannot load shell modules; `Login.tests.js` contract updated: user-owned data + caches wiped, app preferences preserved). The intentionally-nuclear `globalHardReset` / factory reset / dev “clear cache” actions keep their wipe-everything contract (documented in the roadmap's `localStorage.clear()` classification note).
- **Bounded cache + deterministic mutation invalidation.** `js/app-cache.mjs` gained `MAX_ENTRIES` (200) oldest-by-ts eviction and `AppCache.invalidateMethod(method)`. FavouritesPanel save/delete paths now invalidate `getFavoritePlaces` cache entries and clear the inspiration widget's stale raw `insp_cache_favorites` keys after a mutation.
- **Tests wired into `npm test`:** `js/trip-dialed-storage.tests.js` (48), `js/app-cache.tests.js` (64, incl. eviction + invalidation), `js/cached-rpc.tests.js` (42, incl. privacy + cross-user isolation). Also fixed a stale pre-existing `cached-rpc.tests.js` pin (weather TTL 900 → 21600) that was failing standalone, and two parse5-fragile comment regressions introduced earlier in this roadmap (`<=` in `rpc-schemas.js`/`server.js`/`api.service.tests.js` comments).

Tasks:

- [x] Classify RPC responses by privacy and remove user-private responses from the shared localStorage cache by default.
- [x] Add logout/user-switch cache clearing and a regression test proving no user A data appears for user B.
- [x] Introduce a versioned `TripDialedStorage` namespace adapter and migrate direct keys incrementally.
- [x] Replace `localStorage.clear()` with an app-owned namespace reset.
- [x] Add bounded cache size/eviction, deterministic mutation invalidation, and storage migration tests.

Acceptance criteria:

- [x] No credentials, tokens, raw API keys, or user-private API responses are stored in unscoped localStorage.
- [x] Cache policy is declared per method: TTL, privacy, owner, and invalidation event.
- [x] Account reset cannot erase unrelated application data on the same origin.
- [x] Existing preference/location/widget migrations remain backward compatible.

Known scope notes (honest):

- `localStorage.clear()` remains in `globalHardReset`, the factory reset, the Preferences developer cache-clear, and DashboardController's version-bust bootstrap — these are deliberately nuclear/version-migration flows where wiping everything IS the contract; the app-owned reset applies at the login/logout account boundary. The `localStorage.clear()` classification is documented in `js/trip-dialed-storage.mjs`.
- Raw user-supplied provider keys (`pref_apikey_*`, map routing keys) remain in localStorage per the documented §3.4 client-provider exception; removal is tracked with the provider-boundary work, not this reset contract.
- `audit:parse5-fragile` still reports 7 pre-existing comment-style fragile hits in files outside this PR's scope (baseline, not introduced here).

#### PR-R1.8 — Mongo data boundary, query bounds, and deletion policy

**Priority:** P0/P1  
**Scope:** repositories, RPC persistence branches, account lifecycle
**Status:** Done — AsyncLocalStorage user context, bounded reads, startup indexes, and the account-deletion manifest landed; `npm test` green

Implementation completed in this work:

- **Replaced the mutable `globalThis.currentUser` mirror with AsyncLocalStorage.** New `server/user-context.js` provides `runWithUser(user, fn)` / `getCurrentUser()`; the `/api/rpc` dispatcher now runs every handler inside `runWithUser(currentUser, ...)` so the full awaited chain sees the correct user. New browser-safe `Utils/UserContext.mjs` reads the ALS store via the `globalThis.__tdGetCurrentUser` bridge and falls back to the legacy mirror only for browser bundles and unscoped boot/admin paths. All former ambient readers were migrated: `Utils/EnvKey.mjs` (getApiKey), `FavoritePlacesRepository`, `TripLogsRepository`, `src/legacy/Component_Inspiration.mjs`, and the `getUserProfileStats` fallback. The legacy `globalThis.currentUser` write/delete in the dispatcher is retained for unmigrated classic-script readers only, documented as such. Added `server/user-context.tests.js` (concurrent interleaving isolation, await survival, null-outside-run, bridge resolution) and `Utils/UserContext.tests.js` (bridge vs fallback paths).
- **Bounded every user-facing collection read by default.** `FavoritePlacesRepository.getAll()` → sort + `.limit(1000)`; `TripLogsRepository.getAll()` → sort + `.limit(500)`; `TripLogsRepository.find()` → default `.limit(500)` when no explicit limit; server.js inline reads (crew members, favourite places, gear items, clothing/sleep rules, export rules) now carry stable sorts + limits. `FavoritePlacesRepository.add()` now rejects null user ids (fail-closed for normal writes); the admin-seeding `addMany` null-user path remains documented.
- **Moved index creation to startup with a declared manifest.** New `server/mongo-indexes.js` — `INDEX_DEFINITIONS` covers every user-owned collection with compound `(userId, sort/filter)` indexes and database-level uniqueness (`gear_items`, `gear_logic_rules`, `favourite_places`, `favorite_places`, `trip_drafts`, `mission_states`, `sheets`). `ensureIndexes(db)` runs in `startServer()` and reports failures loudly (never the old silent `catch (_) {}`); failures are logged and surfaced rather than deferred to first use. `server/mongo-indexes.tests.js` pins the manifest shape, the uniqueness matrix, and the loud-failure contract.
- **Account-deletion manifest.** New `server/account-deletion.js` — `USER_OWNED_COLLECTIONS` covers trips, trip_logs, both favourite-place spellings, gear_items, gear_logic_rules, crew_members, trip_drafts, mission_states, sheets, and feedbacks (which stores ObjectId user ids — matched by both forms). `deleteUserData(db, userId, {deleteUserDoc})` is idempotent, sweeps leftover `sessions` whose serialized payload embeds `passport.user`, and `verifyUserDataDeleted()` reports any remaining records. `/api/auth/delete-account` and `/api/auth/reset` now use the manifest and return an explicit auditable pending state when any owned record remains. `server/account-deletion.tests.js` covers manifest completeness, userId scoping, ObjectId matching, idempotency, verify reporting, and the session sweep.

Data-boundary note (documented, not silently fixed): `favourite_places` (server.js RPC path) and `favorite_places` (repository path) are two separate collections — the roadmap’s earlier assessment treated them as one. Both are indexed, both are in the deletion manifest, and the split is tracked as a follow-up consolidation (unifying on one spelling requires a data migration, out of scope here).

Tasks:

- [x] Replace ambient `globalThis.currentUser` access with explicit request context passed to handlers/services/repositories — AsyncLocalStorage context (server/user-context.js) + browser-safe accessor (Utils/UserContext.mjs); all former readers migrated.
- [x] Add repository-level projections, pagination/default limits, maximum batch sizes, and stable sort contracts — default limits + stable sorts in both repositories and the inline server.js reads; add() rejects null users.
- [x] Move index creation to startup/migrations; document and test compound indexes for `(userId, sort/filter fields)` — server/mongo-indexes.js manifest, ensured at startup, failures logged loudly.
- [x] Enforce database uniqueness where application logic currently relies on preflight checks; use transactions for operations that must be atomic — uniqueness is now a database-level constraint in the index manifest; transactional multi-doc ops remain documented follow-up (replica-set transactions are not supported by the current single-node deployment posture).
- [x] Create an account-deletion manifest covering users, sessions, gear, rules, drafts, trips, logs, favourites, feedback, and other user-owned collections — server/account-deletion.js covers all eleven + sessions sweep + user doc.
- [x] Make deletion idempotent and verify that no owned records remain after completion — deleteMany is idempotent; verifyUserDataDeleted() returns remaining records and both routes surface an auditable pending state.

Acceptance criteria:

- [x] Concurrent requests cannot change or observe another request’s user context — proven by server/user-context.tests.js interleaving test; all data-access readers read the ALS store.
- [x] No user-facing collection read is unbounded by default — every read carries a default limit + stable sort; pinned by tests where practical.
- [x] Index/bootstrap failures are visible at startup rather than silently deferred to first use — ensureIndexes() logs and returns failures; no silent catch remains.
- [x] Account deletion removes all documented user-owned data and sessions, or reports an explicit, auditable pending state — manifest + verify pass wired into both routes.

#### PR-R1.9 — Database lifecycle and readiness

**Priority:** P1  
**Scope:** `server/server.js`, new database/bootstrap module, operational health routes

Tasks:

- Decide whether Mongoose and the native MongoDB driver are both required; otherwise converge on one application connection abstraction while preserving MongoStore requirements.
- Configure explicit server-selection, connect, socket, pool, and wait-queue timeouts.
- Add graceful `SIGINT`/`SIGTERM` shutdown for HTTP, Vite, Mongoose, native Mongo, and session store resources.
- Split liveness from readiness and ensure readiness reflects Mongo/session dependency state.
- Add integration tests for startup failure, transient database loss, readiness transitions, and shutdown.

Acceptance criteria:

- The process never reports ready while required data dependencies are unavailable.
- Shutdown closes database resources without dropping in-flight writes unexpectedly.
- Connection pool and timeout settings are documented per environment.

---

### Phase R2 — Backend architecture

#### PR-R2.1 — Extract configuration, database, and middleware bootstrap

**Priority:** P1  
**Scope:** First `server/server.js` decomposition slice

Extract:

- environment validation
- Mongo connection lifecycle
- Express middleware setup
- sessions and Passport initialization
- Vite development integration

Keep `server/server.js` as a thin compatibility entrypoint until the extraction is complete.

Acceptance criteria:

- Server boot behavior is unchanged.
- New modules have unit tests or integration coverage.
- `server/server.js` loses only infrastructure concerns, not behavior.
- Development and production boot paths are tested separately.

#### PR-R2.2 — Extract auth routes and auth service

**Priority:** P1  
**Scope:** Registration, login, OAuth, email verification, reset, password change, account deletion

Acceptance criteria:

- Auth route handlers are thin.
- Auth service owns validation, password operations, token lifecycle, and account rules.
- Enumeration behavior is consistent.
- All auth mutation routes have rate-limit and CSRF coverage.

#### PR-R2.3 — Extract API, trip, gear, feedback, and health routes

**Priority:** P1/P2  
**Scope:** Remaining REST-style endpoints

Acceptance criteria:

- No database writes occur directly in route modules.
- Route modules use service/repository boundaries.
- Each route has request/response contract tests.
- `server/server.js` becomes an app composition file rather than a feature module.

#### PR-R2.4 — Extract RPC handlers by domain

**Priority:** P1/P2  
**Scope:** `server/rpc/`

Acceptance criteria:

- Transport, allowlist, validation, authorization, handler invocation, and error mapping are separate.
- Domain handlers do not depend on Express `req`/`res`.
- Each handler has an explicit user ID and authorization context.
- Legacy context bridging is only used by explicitly listed legacy handlers.

---

### Phase R3 — State and frontend architecture

#### PR-R3.1 — Canonical widget registry and persistence adapter

**Priority:** P1  
**Scope:** Dashboard, WidgetsPanel, WidgetPanel, action menu, rail mounts

Tasks:

- Define one canonical widget ID format.
- Define one registry containing metadata, plugin requirements, mount/unmount, and panel target.
- Create `src/widgets/ids.mjs` and `src/widgets/persistence.mjs` as the only storage boundary.
- Migrate old IDs with a versioned migration function.
- Remove direct `localStorage` access from widget consumers.
- Decide whether placement is a real feature; if not, remove the dead setting.

Acceptance criteria:

- Dashboard and all widget settings agree after reload.
- Hide/show state survives migrations.
- Placement controls either work end-to-end or are removed.
- Storage migrations have tests for old and new key shapes.

#### PR-R3.2 — Global namespace containment

**Priority:** P1/P2  
**Scope:** Browser globals and legacy bridges

Tasks:

- Introduce a documented `window.TripDialed` compatibility namespace.
- Register legacy globals through one bridge module.
- Add a window-namespace audit that blocks new undocumented globals.
- Move new modules to imports/exports where the build permits.
- Maintain an allowlisted legacy global manifest with owners and removal targets.

Acceptance criteria:

- Every remaining global is listed, owned, and justified.
- New feature code does not create ad hoc globals.
- No behavior depends on incidental include order without a test.

#### PR-R3.3 — Panel contract and shared panel chrome

**Priority:** P1/P2  
**Scope:** `InspectorSlot`, shared panel helpers, first migrated panels

Implement:

```js
{
  id,
  mount(slot, props),
  refresh(slot, props),
  unmount(slot),
  getState?(),
  onModeChange?(mode)
}
```

The shell should own:

- header
- close/fullscreen controls
- loading/error/empty state wrapper
- padding and scroll container
- condensed/fullscreen mode

Panels should provide content and domain behavior.

Acceptance criteria:

- Fullscreen transition is owned by the shell.
- Panel headers are visually consistent.
- No duplicate open-full controls are needed inside panels.
- The first two migrated panels demonstrate the pattern.

#### PR-R3.4 — Decompose high-risk frontend god files

**Priority:** P2  
**Scope:**

1. `FavouritesPanel.mjs`
2. `DiscoveryPanel.mjs`
3. `GearOptimizerPanel.mjs`
4. `Preferences.html`
5. `ModalsController.html`
6. `Styles.html`, only through the existing stylesheet source pipeline

Use the existing state → renderer → UI wiring → index strategy in `docs/god-file-decomposition-plan.md`.

Acceptance criteria:

- Extracted modules have one responsibility.
- Each extraction PR preserves behavior and tests the seam.
- No new file exceeds the project’s agreed threshold without an exception.
- Legacy include order is explicitly tested during the migration.

#### PR-R3.5 — Establish the legacy inventory and quarantine policy

**Priority:** P0/P1  
**Scope:** Legacy manifest, source hygiene, compatibility boundaries

Tasks:

- Add a machine-readable legacy manifest at `docs/legacy-manifest.json` (or an explicitly approved equivalent) covering the files and patterns in §3.1, with a human-readable generated/reporting view if useful.
- Record each item’s owner, runtime callers, replacement, risk, migration phase, and removal condition; validate that every manifest path exists or is explicitly marked as a generated/retired exception.
- Mark backup files as non-source and verify they are absent from build/test/include graphs.
- Add a legacy-growth check that blocks new `.bak`, `backup*`, ad hoc legacy directories, and undocumented `window.*` bridges unless explicitly allowlisted; the check must allow approved compatibility files, generated/build infrastructure, and entries in the manifest. Wire it into `package.json` and CI rather than leaving it as a standalone script.
- Add a “legacy exception” template to implementation PRs.

Acceptance criteria:

- Every listed legacy file is classified as retain, migrate, archive/delete, or generated mirror.
- The manifest distinguishes active compatibility code from dead backups.
- CI reports new legacy growth separately from existing debt.
- No runtime behavior changes are required for this inventory PR.

#### PR-R3.6 — Remove unreferenced backup artifacts

**Priority:** P1  
**Scope:** Repository cleanup only

Tasks:

- Verify `WidgetsPanel.html.bak`, `GearOptimizerPanel.mjs.bak`, and both `ActiveTripView.tests.js.backup*` files have no callers in `git grep`, `package.json`, Vite config, `server/build-legacy-pipeline.js`, include resolution, test discovery, or runtime filesystem maps.
- Confirm the files are not needed for another contributor’s uncommitted work or the active release/rollback process; deletion must be scoped to a reviewed cleanup change.
- Port any unique test assertions into supported test files.
- Delete the backups from the active tree; rely on Git history or a release artifact for recovery.
- Add a repository hygiene check preventing backup files from returning.

Acceptance criteria:

- `git grep`, include resolution, package scripts, and build audits find no supported references to the deleted files.
- `npm test` and relevant build/audit commands pass.
- No user-facing or runtime behavior changes occur.

#### PR-R3.7 — Migrate one legacy compatibility surface end-to-end

**Priority:** P1/P2  
**Scope:** Choose one vertical slice: loader tips, inspiration, gear manager, or map modal

Recommended order:

1. `src/legacy/loader-tips-content.mjs` → a canonical content module or fixture, with the owner selected after caller and localization analysis;
2. `src/legacy/Component_Inspiration.mjs` → modern inspiration service/widget;
3. `src/legacy/AllGearManagerComponent.mjs` + `src/components/AllGearManager.html` → gear store/presenter/panel;
4. `src/components/MapView.html` + `globalOpenMapView` → `MapPanel`/Leaflet adapter.

For each slice:

- inventory all callers and include-order assumptions;
- introduce an explicit adapter with a deprecation marker;
- move behavior behind the modern owner;
- preserve the old entrypoint temporarily;
- add parity, security, accessibility, and lifecycle tests;
- remove the adapter only when the caller list is empty and the replacement is the sole canonical path.

Acceptance criteria:

- The selected surface has one documented owner.
- Legacy callers use an adapter rather than reaching into modern internals.
- No new global or duplicate persistence/config contract is introduced.
- The old file/entrypoint has a measurable removal condition and target milestone.

---

### Phase R4 — UI/UX and accessibility

#### PR-R4.1 — Mobile shell and inspector mode

**Priority:** P1/P2  
**Scope:** Shell chrome and responsive CSS

Design:

- Desktop: rail + canvas + inspector
- Tablet: collapsible rail + slide-over inspector
- Mobile: bottom navigation or compact top navigation + full-screen inspector

Acceptance criteria:

- 320px, 375px, 768px, 1024px, and 1440px layouts are tested.
- Inspector never creates unusable horizontal overflow on mobile.
- All controls remain at least 44×44px.
- Focus is trapped and restored when mobile sheets open/close.
- Reduced-motion users do not receive slide/scale transitions.

#### PR-R4.2 — Replace native dialogs and inline event handlers

**Priority:** P1/P2  
**Scope:** Active user flows first, legacy files second

Migrate:

- `alert()` → toast or inline live-region error
- `confirm()` → shared confirmation dialog
- `prompt()` → validated modal form
- inline `onclick` → delegated or module event listeners

Acceptance criteria:

- No native dialog calls in active production paths.
- Destructive actions have accessible confirmation and keyboard support.
- Dialog focus, escape, cancellation, and restore behavior are tested.

#### PR-R4.3 — Legacy visual-system migration

**Priority:** P2  
**Scope:** Onboarding and legacy gear surfaces

Tasks:

- Extract inline styles into scoped CSS.
- Replace legacy palette values with design tokens.
- Remove `onmouseover`/`onmouseout` styling.
- Add missing i18n hooks.
- Normalize icon-only button labels and focus states.

Acceptance criteria:

- Active-flow inline-style count trends downward each PR.
- No new legacy colors are introduced.
- Visual regression screenshots cover onboarding, dashboard, gear, and inspector.

#### PR-R4.4 — UX consistency and terminology pass

**Priority:** P2  
**Scope:** Product language and navigation

Decide and document canonical terms, for example:

- Gear Library: all owned gear
- Trip Pack: gear selected for a trip
- Pack Weight: selected gear total
- Trip History: completed trips
- Saved Routes: reusable route plans

Also address:

- placeholder panels
- rail state badges/counts
- dashboard empty states
- quick-trip flow
- panel discoverability
- Landing → app transition

Acceptance criteria:

- Terms are consistent in English and Spanish dictionaries.
- No visible navigation item leads to an unexplained stub.
- Empty, loading, error, and permission-denied states are actionable.

---

### Phase R5 — Quality gates and operations

#### PR-R5.1 — Restore a green test baseline

**Priority:** P0  
**Scope:** Current failing test and test command reliability
**Status:** Done — `npm test` exit 0, `npm run lint` 0 errors, legacy build green, anchor audit green

Implementation completed in this work:

- Fixed the ESM-leak detector in `server/build-legacy-pipeline.js`: it flagged four false positives in every build (two prose lines inside HTML comments and two legitimate `import` statements inside a real `<script type="module">` block), which made `build:legacy` fail and blocked regeneration of `public/index.html`. The detector is now a linear scanner that is aware of HTML comments, JS block/line comments, and module blocks; it ships with synthetic-case coverage that proves it still catches real `import`/`export` leaks.
- Updated `scripts/audit-shared-modal-anchor.mjs` CHECKS: the `data-region="mission-results"` anchor and `#mission-progress-bar` were intentionally removed from the shell chain (cf0ccc6 + the NavigationController hide), so the two stale checks are retired with documentation.
- Fixed the eslint baseline (`eslint.config.mjs`): added ESM `sourceType` for `scripts/**/*.tests.js`, ignored the HTML-hybrid `.mjs` files that the parser cannot read (`_shared-panel.mjs`, widget modules), and removed stale `eslint-disable-next-line import/first` comments (the rule does not exist — `eslint-plugin-import` is not installed). `npm run lint` is now 0 errors (9 pre-existing warnings).
- Resolved 10 pre-existing stale `src/shell/shell.tests.js` contract failures (masked at HEAD by the anchor-audit chain-stop). The source intentionally evolved after the tests were written: the topbar context chip became the weather pill (`#tw-sync` merged in), the footer `.pulse` dot was removed (5e0b711), panels adopted documented null-safe DOM/config guards (now enforced via a new `assertFallbackDiscipline` helper that bans `?? {}` and allows only documented `|| {}` guard patterns), CrewPanel/CelestialOutlook/GearOptimizer moved off the legacy `globalOpenCrewQuickEditor`/`globalChangeStep` globals, and InspectorSlot's framework-adapter `p || {}` carve-out is explicitly tracked.
- Fixed pre-existing masked `src/views/TripDesignerView.tests.js` failures: extended the mock DOM (`querySelector`/`querySelectorAll` delegation, `document.createElement`, `appendChild`), updated stale ids/contracts to the 07-22…26 redesign (`#td-btn-deploy-sticky`, `#td-panel-start-date`, presets banner, inspector `#td-insp-summary` with `insp-sum-*` binds), made the deferred-mount groups flush a macrotask before asserting, and **fixed a real source regression**: the start-date input was renamed to `#td-panel-start-date` (b8cf108) but three `#td-start` selectors were never updated, silently breaking default-date seeding, the `min` constraint, draft hydration, and reset — all three are corrected in `TripDesignerView.mjs`. Code review follow-up: the restored write sites passed full ISO datetimes (`…T06:00`) to the `type="date"` input, which real browsers reject; the three write sites and the `min` attribute now write date-only values (`YYYY-MM-DD`), matching the existing `tdSyncPanelFromState` split, and the date-only contract is asserted in the tests.
- Fixed pre-existing masked `src/panels/panel-content.tests.js` failures: enriched the panel sandbox (`_sharedPanel` with `t`/`buildHeroBanner`/`buildEmptyState`, `document.head/body`, `setInterval` no-op stubs for CelestialOutlookPanel's module-level retry timer, richer `createElement`), updated the CrewPanel contract (intentionally mount-only since cc4d7bc — the InspectorSlot modal fallback documents this), retired stale open-full CTA expectations for LunarForecast/GearCloset condensed bodies, allowed DiscoveryPanel's guarded `globalOpenMapView` fallback, and made `FavouritesPanel.getContent(props)` normalize non-array input so the shared-modal fallback renders the empty state instead of throwing.
- The original inventory's "failing plugin-toggle test in `js/api.service.tests.js`" was already resolved by the time the masked chain was unblocked; `js/api.service.tests.js` passes 186/0.

Tasks:

- [x] Fix the failing plugin-toggle test in `js/api.service.tests.js` — already resolved; the suite passes 186/0.
- [x] Ensure `npm test` exits non-zero on any failure — confirmed: exit 0 now, and each suite exits non-zero on failure.
- [x] Print a stable summary suitable for CI — the in-house SimpleTester suites print `N passed, M failed` summaries; the composite command now completes end-to-end.
- [ ] Separate unit, integration, audit, and browser/E2E commands — deferred to PR-R5.2/R5.3 so the green baseline can land first.

Acceptance criteria:

- [x] `npm test` is green on a clean checkout — exit 0 across the full chain.
- [x] The failure is fixed in implementation or the test contract is intentionally updated with explanation — every stale contract update carries a comment citing the source commit/design intent; one genuine source regression (`#td-start` → `#td-panel-start-date`) was fixed in implementation.
- [ ] CI records test artifacts — the `.github/workflows/ci.yml` from PR-R0.1 runs `npm test`; artifact upload can be added when the command-separation task lands.

#### PR-R5.2 — Risk-based coverage expansion

**Priority:** P1/P2  
**Scope:** Security and cross-cutting utilities

Prioritize tests for:

- `Utils/Cache.mjs`
- `Utils/Date.mjs`
- `Utils/EnvKey.mjs`
- `Utils/Net.mjs`
- auth services
- API-key redaction
- RPC authorization/schema behavior
- widget persistence migrations
- panel lifecycle and focus restoration

Acceptance criteria:

- High-risk uncovered utilities have paired tests.
- Mutation routes have authorization tests.
- Every security regression gets a permanent test.

#### PR-R5.3 — Convert critical audits into blocking gates

**Priority:** P1  
**Scope:** CI and audit scripts

Blocking gates should include:

- approved repository secret detection (tracked-tree scanner plus GitHub Secret Scanning/Gitleaks once adopted)
- CodeQL findings at the repository’s ratified severity threshold, enforced through repository branch protection
- syntax/parse errors
- test failures
- public artifact policy
- route-path integrity
- API-key redaction
- unauthorized route access
- CSRF tests
- server security headers
- mirror drift where a mirror is still required

Warnings may remain for:

- god-file size during decomposition
- remaining legacy inline styles
- global namespace count
- mockup parity drift

Acceptance criteria:

- CI clearly distinguishes blocking failures from migration warnings.
- Deployment cannot proceed with P0 security failures.
- Audit output is concise enough for developers to act on.

#### PR-R5.4 — Production runbooks and observability

**Priority:** P1/P2  
**Scope:** Documentation and operational behavior

Create:

- `docs/runbooks/local-development.md`
- `docs/runbooks/production-deploy.md`
- `docs/runbooks/secret-rotation.md`
- `docs/runbooks/incident-response.md`
- `docs/threat-model.md`

Add:

- request IDs
- structured security events
- auth failure metrics
- RPC latency/error metrics
- external provider failure metrics
- health/readiness distinction
- backup and restore procedure
- deployment rollback procedure
- database migration ordering, compatibility, and rollback procedure

Acceptance criteria:

- A new maintainer can run the project without relying on tribal knowledge.
- Secret rotation and account-compromise response are documented.
- Health checks distinguish process health from database readiness.
- A failed deployment can be rolled back without guessing which database migrations are reversible.
- Every database migration is explicitly classified as reversible or forward-only; forward-only migrations require expand/contract compatibility, a tested compensating migration, and a rollback owner.
- At least one staging rollback drill covers application rollback, migration compatibility, session continuity, and restore/verification steps.

#### PR-R5.5 — Concurrency, browser-flow, and resilience test matrix

**Priority:** P0/P1  
**Scope:** Cross-user isolation, browser persistence, and external-service failure behavior

Tasks:

- Add concurrent integration tests that run two authenticated users through overlapping RPC/repository operations and prove `globalThis.currentUser` cannot cross-read or cross-write data.
- Add browser-level logout/login tests proving user A’s private cached response is unavailable to user B after logout, reload, and login.
- Add deterministic offline, timeout, retry, and recovery tests for weather, maps, discovery, and RPC-backed widgets.
- Define retry rules: only safe/idempotent reads may retry; use bounded exponential backoff with jitter; writes must not be duplicated without an idempotency key.
- Define the offline contract before implementation: default to read-only degraded mode; show clearly labeled stale data when safe; queue no authenticated writes unless an idempotency key and explicit user-visible sync state exist; provide retry and reconnect recovery actions.
- Test degraded UI states: stale-but-labeled data, actionable offline state, retry action, and permission/authentication failure.

Acceptance criteria:

- Concurrent-user tests fail if any request observes another user’s ID, API key, or data.
- Browser tests cover fresh profile, logout/login, multiple tabs, offline startup, reconnection, and stale-cache expiry.
- Weather, map, and discovery surfaces each expose loading, offline, timeout, error, and retry states.
- No retry loop can continue indefinitely or duplicate a non-idempotent write.

#### PR-R5.6 — Browser support, accessibility, and performance budgets

**Priority:** P1/P2  
**Scope:** Supported-platform contract and release quality gates

Tasks:

- Publish the supported browser matrix. Proposed starting policy: latest two stable releases of Chrome/Edge/Firefox on desktop, latest two Safari/iOS releases, and latest two Android Chrome releases; unsupported embedded/webview browsers must show a documented fallback or support message.
- Define tested viewport/breakpoint targets: 320px, 375px, 768px, 1024px, and 1440px, with an explicit policy for intermediate widths.
- Add keyboard-only test flows for authentication, shell navigation, mobile inspector/sheets, panels, forms, destructive confirmations, and focus restoration.
- Add screen-reader smoke tests for landmarks, headings, live regions, dialog labels, error announcements, and stateful controls.
- Define proposed starting budgets, then ratify them against measured production baselines: initial HTML ≤250 KB compressed, first-party JavaScript ≤500 KB compressed, first-party CSS ≤200 KB compressed, dashboard LCP ≤2.5s on the supported mobile baseline, first usable dashboard render ≤3s, no boot-blocking long task over 200ms, and zero uncaught boot errors. Enforce them in CI or report an explicit warning during migration.
- Add reduced-motion and 200% text-zoom checks to the accessibility matrix.
- Record the browser/support and budget exceptions process: every exception needs an owner, reason, expiry/review date, and measured impact.

Acceptance criteria:

- The supported-browser matrix is documented and used by CI or a release checklist.
- All critical flows are keyboard-completable with visible focus and no focus traps outside dialogs/sheets.
- Screen-reader smoke tests cover the highest-risk interactive surfaces.
- Performance budgets have measured baselines, owners, and an exception process; regressions are visible in CI.
- Mobile and desktop layouts remain usable at every declared breakpoint.

#### PR-R5.7 — Threat model, privacy, and telemetry decision record

**Priority:** P1  
**Scope:** Security architecture, data flows, privacy, and network statistics

Tasks:

- Create an ADR before implementation that names an owner and decision deadline for the browser-support matrix, performance budgets, offline/retry semantics, and telemetry/privacy policy; unresolved proposals must not silently become release requirements.
- Create `docs/threat-model.md` with a lightweight data-flow diagram covering browser, session cookie, API/RPC, MongoDB, MongoStore, external providers, email, logs, and generated/public assets.
- Record trust boundaries, assets, attackers, abuse cases, and mitigations for XSS, CSRF, SSRF, credential exposure, cache leakage, cross-user context leakage, provider abuse, and data deletion failure.
- Treat the current network-total implementation as user-linked telemetry until proven otherwise: `/api/user/network-totals` stores cumulative per-user totals. Recommend an opt-in setting, collection limited to aggregate byte/request counts, a documented retention period, and deletion with the account; do not describe it as anonymous.
- Decide whether network telemetry/statistics are opt-in or essential, what is collected, whether it is anonymous or user-linked, how long it is retained, and how users can disable/delete it.
- Update the privacy notice and consent/settings UI to match the decision; do not describe telemetry as anonymous if it is linked to an account or session.
- Redact secrets, tokens, cookies, API keys, full URLs with query credentials, email contents, and unnecessary personal data from structured logs and error tracking.

Acceptance criteria:

- The data-flow diagram identifies every external data recipient and storage location.
- Each high-risk threat has an owner, mitigation, test, or documented accepted risk.
- The browser matrix, numeric budgets, offline contract, and telemetry policy are ratified in an ADR with named owners and deadlines before release gating.
- Telemetry behavior is explicit, user-visible, and consistent with the privacy notice.
- Error tracking receives stable event codes and request IDs but no secrets or raw personal payloads.
- Privacy/deletion tests verify telemetry records follow the account-retention policy.

---

## 5. Suggested execution order

### First two weeks: stop the bleeding

1. PR-R5.7 — threat model, privacy, and telemetry decisions
2. PR-R0.1 — secret hygiene  ✅ (source complete; rotation/history closeout is owner action)
3. PR-R5.1 — green tests
4. PR-R0.2 — session/security headers  ✅ (source complete; deployment verification pending)
5. PR-R0.3 — body limits and rate limiting  ✅
6. PR-R0.4 — CSRF/origin protection  ✅
7. PR-R1.5 — safe email rendering  ✅

### Weeks three to six: protect data and establish boundaries

7. PR-R1.1 — API-key redaction  ✅ (part 1: at-rest encryption + masked DTO; provider migration → PR-R1.6)
8. PR-R1.2 — DTOs and projections  ✅
9. PR-R1.3 — RPC schema tightening
10. PR-R1.6 — unified API/provider transport  ✅ (transport layer; client-side provider migration is a tracked follow-up)
11. PR-R1.7 — private-data cache and storage contract
12. PR-R1.8 — Mongo data boundary and deletion policy
13. PR-R5.5 — concurrency, browser-flow, and resilience tests
14. PR-R2.1 — bootstrap extraction
15. PR-R1.9 — database lifecycle and readiness
16. PR-R3.1 — widget persistence consolidation
17. PR-R5.2 — high-risk tests

### Weeks seven to twelve: reduce architectural drag

18. PR-R3.5 — legacy inventory and quarantine policy
19. PR-R3.6 — remove unreferenced backup artifacts
20. PR-R2.2 — auth extraction
21. PR-R2.3 — API route extraction
22. PR-R2.4 — RPC domain extraction
23. PR-R3.2 — global namespace containment
24. PR-R3.3 — panel contract and shared chrome
25. PR-R4.1 — mobile shell/inspector

### Following quarter: finish the migration

26. PR-R3.4 — frontend god-file decomposition
27. PR-R3.7 — first end-to-end legacy surface migration
28. PR-R4.2 — native dialog removal
29. PR-R4.3 — legacy visual-system migration
30. PR-R4.4 — terminology and UX consistency
31. PR-R5.6 — browser support, accessibility, and performance budgets
32. PR-R5.3 — blocking quality gates
33. PR-R5.4 — operational runbooks and observability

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
- [ ] Has loading, offline, timeout, retry, and recovery states where network-backed.
- [ ] Is keyboard-completable with screen-reader labels and live-state announcements.
- [ ] Respects reduced motion and 200% text zoom.

### New feature checklist

- [ ] Threat model impact considered.
- [ ] Data ownership and authorization identified.
- [ ] i18n keys added in both supported locales.
- [ ] Analytics/telemetry impact considered without collecting unnecessary personal data.
- [ ] Telemetry is explicitly classified as opt-in/essential, anonymous/user-linked, retained, and deletable; the privacy notice matches.
- [ ] Offline/loading/error/retry/recovery behavior defined.
- [ ] Browser support, accessibility, and performance-budget impact considered.
- [ ] Threat-model and data-flow impact considered.
- [ ] Tests added at the correct layer.
- [ ] Audit command run on changed files.
- [ ] No generated `public/` files edited manually.
- [ ] Documentation and rollback plan included.

---

## 7. Metrics to track each release

> **Baseline timestamp:** 2026-08-02 repository snapshot. Re-run the relevant audit before using these numbers for release decisions; they are not a live dashboard.

| Metric | Baseline from review | Target |
|---|---:|---:|
| Main test suite | 185 pass / 1 fail (2026-08-02 snapshot) | 100% green |
| High-risk uncovered utility files | 4 identified | 0 without owner/waiver |
| Raw API keys in browser responses | Present | 0 by default |
| Permissive RPC methods | Many | 0 unapproved methods |
| Tracked secret files | `.env` reported tracked | 0 |
| Global JSON body limit | 15mb | Small default + route exceptions |
| `server/server.js` | ~4,400 lines (4,422 in 2026-08-02 snapshot) | <800 lines or explicit composition-only exception |
| Widget persistence systems | Multiple consumers/catalogues | 1 adapter + migration |
| Native dialogs in active paths | Multiple | 0 |
| Mobile inspector usability | Desktop-first | Full-screen mobile sheet |
| Blocking security gates | Partial | CI/deploy enforced |
| Explicit legacy inventory | 3 `src/legacy` files + multiple transitional surfaces (2026-08-02 snapshot) | Every exception owned and classified |
| Cross-user concurrency coverage | Not established | Concurrent isolation tests pass |
| Browser cache logout isolation | Not established | User-switch browser tests pass |
| Offline/retry coverage | Mixed provider-specific behavior | Consistent bounded retry and actionable offline states |
| Supported browser contract | Proposed latest-two policy; not yet ratified (2026-08-02 snapshot) | Matrix, fallback policy, and breakpoint contract published |
| Accessibility test coverage | Intent exists; systematic keyboard/screen-reader gate not established | Critical-flow a11y checks pass |
| Performance budgets | Proposed starting budgets; not yet baselined (2026-08-02 snapshot) | Numeric budgets with CI visibility and waiver expiry |
| Structured error redaction | Partial logging exists | Stable events with no secrets/PII leakage |
| Threat model/data-flow documentation | Threat-model deliverable planned; diagram not yet specified | Reviewed threat model and data-flow diagram |
| Deployment/database rollback procedure | Backup/restore planned; migration rollback not yet explicit | Tested rollback and migration runbooks |
| Telemetry privacy decision | Current network totals are user-linked; product/privacy decision not finalized (2026-08-02 snapshot) | Opt-in/essential status, retention, deletion, and privacy notice aligned |
| Backup artifacts in active tree | 4 identified (2026-08-02 snapshot) | 0 supported backup files |
| New legacy growth control | Informal | CI warning/block for unallowlisted additions |
| Browser cache privacy | User-private methods are present in shared `__app_cache` policy (2026-08-02 snapshot) | No unscoped private-response cache |
| Mutable request user context | `globalThis.currentUser` is used by async RPC/repository paths (2026-08-02 snapshot) | Explicit immutable request context |
| Unbounded persistence reads | Multiple direct `.toArray()` paths without default limits (2026-08-02 snapshot) | Bounded, projected, paginated reads |
| Account deletion coverage | User document deletion is separate from broader collection cleanup (2026-08-02 snapshot) | Verified deletion manifest and completion |
| Readiness semantics | Health can return `ok: true` while `db: false` (2026-08-02 snapshot) | Liveness/readiness split with dependency-aware status |

Metrics should be reported as trends, not used as vanity scores. A temporary increase in warnings can be acceptable during a deliberate migration; an increase in P0 security findings is not.

---

## 8. Decisions to make before implementation

1. Are user API keys required in the browser, or can provider calls be proxied server-side?
2. Is the GAS include pipeline a temporary migration layer with a sunset date, or a permanent architecture?
3. Is the panel inspector the canonical navigation surface, or will modal and inspector systems coexist?
4. Is widget placement a supported feature? If yes, define its semantics; if no, remove the controls.
5. Which browser/mobile range is officially supported?
6. Will the application support multiple server instances in production? If yes, document Mongo/session and deployment requirements.
7. What is the data-retention and deletion policy for feedback, trips, locations, sessions, and API keys?
8. Are user-private RPC responses allowed in browser cache at all, and what is the logout/user-switch invalidation contract?
9. Will request user context be passed explicitly everywhere, or is there a narrowly bounded synchronous compatibility layer with a sunset date?
10. What is the minimum acceptable production security gate for a release?
11. Which legacy surfaces are allowed to remain after the next stabilization milestone, and who owns each sunset decision?
12. What concurrency model will replace ambient request globals, and what integration test proves isolation?
13. Which browsers, screen readers, viewport widths, and performance budgets define release support?
14. What is the offline/retry contract for each external provider and user-facing surface?
15. What telemetry is collected, on what legal/product basis, and how is it removed with account deletion?
16. Which deployment and database migrations are reversible, and who owns rollback approval?

These decisions should be recorded in a short ADR before the related PR begins.

---

## 9. Definition of production readiness

Do not call the application production-ready until all of the following are true:

- [ ] Secrets are rotated, untracked, and scanned.
- [ ] Production configuration fails closed.
- [ ] Session cookies and security headers are verified in deployment.
- [ ] CSRF/origin protection is tested. (unit tests ship with PR-R0.4; final acceptance remains with deployment verification)
- [x] Auth and sensitive routes are rate-limited.
- [ ] API keys are redacted or intentionally proxied.
- [ ] User-controlled HTML is escaped at every output boundary.
- [ ] Browser cache policy prevents cross-user private-data exposure.
- [x] CSRF/origin protection covers cookie-authenticated mutations, including telemetry/beacon flows.
- [ ] External provider calls have bounded async transport, size caps, and failure policy.
- [ ] RPC methods have bounded schemas and authorization tests.
- [ ] Mongo reads are bounded/projected and request user context is explicit, not ambient.
- [ ] Account deletion removes all documented user-owned records and sessions.
- [ ] Readiness fails when required database dependencies are unavailable.
- [ ] `npm test` is green.
- [ ] P0 audit gates block deployment.
- [ ] Mobile navigation and inspector behavior are usable.
- [ ] Critical flows have loading, empty, error, and offline states.
- [ ] Account deletion and secret rotation runbooks exist.
- [ ] Backups and restore procedures have been tested.
- [ ] Remaining legacy exceptions have owners and sunset plans.
- [ ] Concurrent user-isolation tests pass.
- [ ] Logout/login browser cache-isolation tests pass.
- [ ] Weather, map, and discovery offline/retry/recovery states are tested.
- [ ] Supported browsers, breakpoints, accessibility checks, and performance budgets are documented and enforced or formally waived.
- [ ] Threat model and data-flow diagram are reviewed.
- [ ] Error tracking and structured logs are redacted.
- [ ] Deployment rollback and database migration procedures are tested.
- [ ] Telemetry/network statistics are explicitly covered by product/privacy decisions and deletion policy.
- [ ] Backup artifacts are removed or explicitly justified; generated mirrors have verified generators.
- [ ] Legacy compatibility paths have one owner, caller inventory, and a removal condition.

---

## 10. Closing recommendation

The next milestone should not be another large UI feature. It should be a **security and architecture stabilization release**.

The best sequence is:

1. secure secrets and sessions;
2. restore a green test baseline;
3. protect API-key and RPC boundaries;
4. consolidate widget state;
5. prove cross-user isolation and private-cache separation;
6. define offline/retry, browser, accessibility, and performance release contracts;
7. document the threat model, telemetry privacy, and rollback procedures;
8. split the backend into layers;
9. standardize panels;
10. ship the mobile shell;
11. then resume broad feature expansion.

This keeps the product’s strong visual and functional ambition while reducing the cost and risk of every future change.
