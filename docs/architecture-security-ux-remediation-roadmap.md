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
| `server/template-strip-helpers.mjs` | Shared by the legacy build pipeline and comment/include safety checks. | **Retain as infrastructure.** Keep parser fixes depth-aware and security-reviewed; do not use it as a general-purpose request-time template evaluator. |
| `server/render-template.mjs` and `server/config-loader.mjs` | Preserve legacy template/config behavior and are used by server/build compatibility paths. | **Retain behind `server/legacy/` adapters.** Separate trusted build-time config from request data, remove dynamic evaluation, and track consumers. |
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

Tasks:

- Check Git history for `.env` and credential-like values.
- Rotate any credential that has ever been committed or exposed.
- Remove `.env` from tracking; keep `.env.example` only.
- Add a startup configuration validator.
- Require `SESSION_SECRET` and database URI in production; require OAuth/email settings only when those deployment features are enabled.
- Document local, test, staging, and production configuration separately, including which integrations are optional per environment.
- Add CI secret scanning.

Likely files:

- `.gitignore`
- `.env.example`
- `server/server.js` or new `server/bootstrap/config.mjs`
- `README.md`
- `server/README.md`
- `.github/workflows/*`

Acceptance criteria:

- No secret file is tracked.
- Production boot fails with a clear message when required secrets are absent; optional integrations are validated only when enabled.
- Test boot can use explicit test-only values.
- Secret scanning runs in CI.
- No credential values appear in logs or error responses.

#### PR-R0.2 — Session, cookie, and security-header baseline

**Priority:** P0  
**Scope:** Express middleware

Tasks:

- Remove the hardcoded session-secret fallback in production.
- Configure `httpOnly`, `secure`, `sameSite`, `maxAge`, and appropriate proxy trust.
- Add standard security headers, either with a vetted middleware or a small explicit policy.
- Confirm static assets do not accidentally expose source/config files.
- Add route-level cache policy for authenticated responses.

Acceptance criteria:

- Production cookies are `HttpOnly`, `Secure`, and `SameSite=Lax` or stricter where compatible.
- `/api/auth/check` and authenticated data routes are not publicly cacheable.
- Security headers are asserted in integration tests.
- The application fails closed when session configuration is invalid.

#### PR-R0.3 — Request limits, rate limiting, and abuse controls

**Priority:** P0  
**Scope:** API middleware and auth routes

Tasks:

- Reduce the global JSON body limit from `15mb` to a conservative value.
- Add route-specific limits for import endpoints if needed.
- Add rate limits for login, registration, forgot-password, resend-verification, password reset, API-key verification, feedback, and RPC.
- Normalize authentication failures without account enumeration.
- Add request IDs and safe structured logging.

Acceptance criteria:

- Oversized bodies are rejected before business logic executes.
- Auth endpoints throttle repeated failures.
- Rate-limit responses do not reveal sensitive account state.
- Limits and exemptions are documented.

#### PR-R0.4 — CSRF and origin protection

**Priority:** P0  
**Scope:** Cookie-authenticated mutation routes

Tasks:

- Choose a CSRF strategy: synchronizer token or signed double-submit token.
- Require CSRF protection for browser mutation routes.
- Validate `Origin`/`Referer` for sensitive operations as defense in depth.
- Confirm iframe/modal behavior remains compatible.
- Add tests for missing, invalid, and valid tokens.

Acceptance criteria:

- Cross-site POST requests cannot mutate user data.
- Login and OAuth callback flows remain functional.
- API clients have a documented token/header contract.

---

### Phase R1 — Data protection and API boundary

#### PR-R1.1 — API-key redaction and server-side provider boundary

**Priority:** P0/P1  
**Scope:** API-key routes, frontend cache, provider services

Tasks:

- Stop returning `devEnvKeys` to the browser.
- Stop returning raw keys when the UI only needs configured/masked status.
- Mark API-key fields `select: false` and explicitly select them only inside provider services.
- Prefer server-side proxying for providers where practical.
- Encrypt user-supplied keys at rest using an application key managed outside MongoDB.
- Remove raw keys from `window.currentPluginsApiKeys` where a provider can be called server-side.
- Ensure copy-to-clipboard is an explicit, audited user action.

Acceptance criteria:

- Normal profile/auth responses never include raw provider keys.
- Developer environment keys never reach non-developer or browser responses.
- API-key route responses use a documented DTO.
- Tests assert redaction and per-user isolation.

#### PR-R1.2 — Safe DTOs and user-data projections

**Priority:** P0/P1  
**Scope:** Server response boundary

Tasks:

- Introduce explicit response DTOs for user, preferences, API-key status, trips, gear, and RPC results.
- Prohibit `res.json(req.user)` and broad document serialization.
- Centralize redaction for passwords, tokens, API keys, internal IDs, and diagnostics.
- Add tests that fail if sensitive fields appear in responses.

Acceptance criteria:

- Every authenticated response has an intentional projection.
- Reset tokens, password hashes, and secret values are never serialized.
- The DTO layer is used by new routes.

#### PR-R1.3 — RPC schema tightening

**Priority:** P1  
**Scope:** `server/rpc-schemas.js` and dispatcher

Tasks:

- Inventory every registered method and its call sites.
- Replace `z.array(z.any())` with precise tuples/objects.
- Add max lengths for strings, arrays, imports, notes, and free text.
- Validate coordinates, dates, category IDs, file rows, and gear object shapes.
- Separate read, write, export, and admin/developer RPC permissions.
- Return stable public error codes without internal exception messages.

Acceptance criteria:

- No production RPC method uses `z.any()` without a documented exception.
- Malformed payloads receive 400 with safe structured errors.
- RPC authorization is tested independently of authentication.
- Each method has an owner and schema test.

#### PR-R1.4 — Safe template/config parsing

**Priority:** P1  
**Scope:** config and template runtime

Tasks:

- Replace `new Function` JSON5 parsing with a real parser or strictly constrained parser.
- Isolate the legacy template evaluator under `server/legacy/`.
- Add tests proving user-controlled values cannot become executable template code.
- Document which template values are trusted build-time data versus request-time data.

Acceptance criteria:

- No request-controlled value reaches dynamic code evaluation.
- Configuration parsing accepts the supported JSON5 subset without executing arbitrary JavaScript.
- Legacy evaluator usage is measurable and documented.

#### PR-R1.5 — Safe email rendering

**Priority:** P1  
**Scope:** email service and feedback/password flows

Tasks:

- Create a single email service with explicit recipient behavior.
- Escape user names, emails, feedback text, and other interpolated values.
- Use plain-text alternatives for transactional mail.
- Ensure development email simulation cannot accidentally send to production recipients.
- Add tests for HTML injection and recipient routing.

Acceptance criteria:

- User content is escaped in HTML mail.
- Requested recipients are honored in production.
- Development mode is explicit and visible in logs.
- Password reset links use a validated configured base URL.

#### PR-R1.6 — Unified API and external-provider transport

**Priority:** P0/P1  
**Scope:** browser fetch/RPC, server provider clients, network telemetry

Tasks:

- Make API-origin resolution explicit and fail closed in production.
- Consolidate browser requests around one transport with same-origin credentials, abort timeouts, safe JSON/content-type handling, request IDs, and stable public errors.
- Replace synchronous `execFileSync('curl')` request paths with async provider clients where request handling is involved.
- Standardize timeout, response-size, retry/backoff, circuit-breaker, and redacted logging policies for weather, Overpass, NASA, IPGeolocation, Wikipedia, Unsplash, and map providers.
- Keep API keys out of query strings and browser bundles wherever provider contracts allow.
- Add contract tests for offline, timeout, malformed, 429, 5xx, and non-JSON responses.

Acceptance criteria:

- No production request path blocks the Node event loop on external I/O.
- Every external call has a bounded timeout and response-size limit.
- Retries are limited to safe/idempotent operations and include jitter.
- Browser and server errors expose stable codes without upstream secrets or stack traces.

#### PR-R1.7 — Private-data cache and storage contract

**Priority:** P0/P1  
**Scope:** `js/app-cache.mjs`, `js/cached-rpc.mjs`, `src/utils/Storage.html`, direct storage consumers

Tasks:

- Classify RPC responses by privacy and remove user-private responses from the shared localStorage cache by default.
- Add logout/user-switch cache clearing and a regression test proving no user A data appears for user B.
- Introduce a versioned `TripDialedStorage` namespace adapter and migrate direct keys incrementally.
- Replace `localStorage.clear()` with an app-owned namespace reset.
- Add bounded cache size/eviction, deterministic mutation invalidation, and storage migration tests.

Acceptance criteria:

- No credentials, tokens, raw API keys, or user-private API responses are stored in unscoped localStorage.
- Cache policy is declared per method: TTL, privacy, owner, and invalidation event.
- Account reset cannot erase unrelated application data on the same origin.
- Existing preference/location/widget migrations remain backward compatible.

#### PR-R1.8 — Mongo data boundary, query bounds, and deletion policy

**Priority:** P0/P1  
**Scope:** repositories, RPC persistence branches, account lifecycle

Tasks:

- Replace ambient `globalThis.currentUser` access with explicit request context passed to handlers/services/repositories.
- Add repository-level projections, pagination/default limits, maximum batch sizes, and stable sort contracts.
- Move index creation to startup/migrations; document and test compound indexes for `(userId, sort/filter fields)`.
- Enforce database uniqueness where application logic currently relies on preflight checks; use transactions for operations that must be atomic.
- Create an account-deletion manifest covering users, sessions, gear, rules, drafts, trips, logs, favourites, feedback, and other user-owned collections.
- Make deletion idempotent and verify that no owned records remain after completion.

Acceptance criteria:

- Concurrent requests cannot change or observe another request’s user context.
- No user-facing collection read is unbounded by default.
- Index/bootstrap failures are visible at startup rather than silently deferred to first use.
- Account deletion removes all documented user-owned data and sessions, or reports an explicit, auditable pending state.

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

Tasks:

- Fix the failing plugin-toggle test in `js/api.service.tests.js`.
- Ensure `npm test` exits non-zero on any failure.
- Print a stable summary suitable for CI.
- Separate unit, integration, audit, and browser/E2E commands.

Acceptance criteria:

- `npm test` is green on a clean checkout.
- The failure is fixed in implementation or the test contract is intentionally updated with explanation.
- CI records test artifacts.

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

- syntax/parse errors
- test failures
- secret detection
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
2. PR-R0.1 — secret hygiene
3. PR-R5.1 — green tests
4. PR-R0.2 — session/security headers
5. PR-R0.3 — body limits and rate limiting
6. PR-R0.4 — CSRF/origin protection
7. PR-R1.5 — safe email rendering

### Weeks three to six: protect data and establish boundaries

7. PR-R1.1 — API-key redaction
8. PR-R1.2 — DTOs and projections
9. PR-R1.3 — RPC schema tightening
10. PR-R1.6 — unified API/provider transport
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
- [ ] CSRF/origin protection is tested.
- [ ] Auth and sensitive routes are rate-limited.
- [ ] API keys are redacted or intentionally proxied.
- [ ] User-controlled HTML is escaped at every output boundary.
- [ ] Browser cache policy prevents cross-user private-data exposure.
- [ ] CSRF/origin protection covers cookie-authenticated mutations, including telemetry/beacon flows.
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
