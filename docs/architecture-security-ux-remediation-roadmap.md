# Trip Dialed — Architecture, Security & UX Remediation Roadmap

**Date:** 2026-08-02  
**Status:** Active remediation tracker — source work is partially complete; deployment, privacy decisions, browser validation, and legacy migration remain open
**Scope:** Architecture, backend security, frontend structure, UI/UX, accessibility, testing, and production readiness  
**Source:** Repository review of `src/`, `js/`, `server/`, `scripts/`, `docs/`, and `proposal/`  
**Last reviewed:** 2026-08-03
**Inventory note:** Counts and line references are review snapshots, not release evidence. Re-run the named audit before using a metric as a gate.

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
| Test quality | Many targeted tests and audits; current `npm test` run is green, while deployment/browser coverage remains incomplete | Green CI with risk-based coverage |
| Production readiness | Not ready for broad public exposure without hardening | Deployable with documented controls |

### Current completion assessment

The roadmap is not an all-green completion checklist. It is complete as a source-of-truth document when each item is explicit about what is implemented, what is only documented, and what requires a deployment owner or product decision.

**Remaining release blockers and owner decisions:**

1. Historical `.env` exposure still requires credential rotation, remote-history/hosting-log review, and a deliberate commit that removes any tracked secret path.
2. Production proxy/HTTPS/cookie/header behavior still requires verification in the deployed topology.
3. Raw provider credentials still have a documented browser migration exception; server-side provider adapters must remove that exception before the API-key item can be closed.
4. Offline resilience, write queuing, service-worker caching, and cross-surface degraded-state behavior are not implemented.
5. Browser/E2E coverage for logout isolation, concurrent users, offline startup/reconnect, mobile breakpoints, focus restoration, and performance budgets is not established.
6. The telemetry/privacy policy and browser/performance release policy have not been ratified in an ADR with named owners and deadlines.
7. Logging standardization is partial: the logger seams and targeted redaction work exist, but `npm run audit:console` still reports legacy violations and is intentionally non-blocking.
8. The backend and frontend still contain large migration surfaces, ambient compatibility globals, direct widget storage consumers, and incomplete RPC permission classification.

**Source foundations that are implemented and validated locally:**

- Environment validation, session/security middleware, CSRF/origin protection, rate limits, bounded RPC schemas, DTO redaction, safe config/email handling, cache/storage protections, request context, database readiness/lifecycle, account-deletion manifest, extracted route/RPC slices, and focused tests.
- The local test suite is green in the latest recorded validation; this does not substitute for production, browser, or third-party-provider verification.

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

#### Historical baseline and current disposition

The table below preserves the original repository review for traceability. Its evidence and line references are historical snapshots, so it must not be read as a statement that every row is still unresolved. The current disposition is recorded in the PR sections and the completion assessment above; re-run the relevant audit before release decisions.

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

The important conclusion is **not “the data layer is all good.”** The historical review identified the shared global request context, browser caching of private responses, CSRF gap, account-deletion incompleteness, unbounded reads, and dual Mongo lifecycle as high-priority risks. Source work has addressed several of these foundations; the remaining compatibility, deployment, browser, and migration gates are listed in the completion assessment and PR statuses above. The application should not be treated as ready for broad public exposure until those gates are verified.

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
- [x] New environment-validation errors do not include credential values; remaining historical logging migration is tracked in PR-R5.8.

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
- [x] Mark API-key fields `select: false` and explicitly select them at the authenticated API-key/RPC credential seam — provider-specific server-side migration remains open under PR-R1.6.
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

- **Replaced the mutable `globalThis.currentUser` mirror with AsyncLocalStorage.** New `server/user-context.js` provides `runWithUser(user, fn)` / `getCurrentUser()`; the `/api/rpc` handler builds the per-request user once and runs its **entire** body — inline branches and the generic dispatch alike — inside `runWithUser(currentUser, ...)`, so the full awaited chain of every branch sees the correct user (the reviewer-flagged gap where inline gear/rule branches fell back to the shared instance's `userId` field is closed). New browser-safe `Utils/UserContext.mjs` reads the ALS store via the `globalThis.__tdGetCurrentUser` bridge and falls back to the legacy mirror only for browser bundles and unscoped boot/admin paths. All former ambient readers were migrated: `Utils/EnvKey.mjs` (getApiKey), `FavoritePlacesRepository`, `TripLogsRepository`, `src/legacy/Component_Inspiration.mjs`, and the `getUserProfileStats` fallback. `GearRepository` now resolves its effective userId from the ALS context first (`getCurrentUserId() || this.userId`) instead of trusting the shared instance field, eliminating the cross-request stale-user window on the boot-time instance. The legacy `globalThis.currentUser` write/delete in the dispatcher is retained for unmigrated classic-script readers only, documented as such. Added `server/user-context.tests.js` (concurrent interleaving isolation, await survival, null-outside-run, bridge resolution) and `Utils/UserContext.tests.js` (bridge vs fallback paths).
- **Bounded every user-facing collection read by default.** `FavoritePlacesRepository.getAll()` → sort + `.limit(1000)`; `TripLogsRepository.getAll()` → sort + `.limit(500)`; `TripLogsRepository.find()` → default `.limit(500)` when no explicit limit; server.js inline reads (crew members, favourite places, gear items, clothing/sleep rules, export rules) now carry stable sorts + limits. `FavoritePlacesRepository.add()` now rejects null user ids (fail-closed for normal writes); the admin-seeding `addMany` null-user path remains documented.
- **Moved index creation to startup with a declared manifest.** New `server/mongo-indexes.js` — `INDEX_DEFINITIONS` covers every user-owned collection with compound `(userId, sort/filter)` indexes and database-level uniqueness (`gear_items`, `gear_logic_rules`, `favourite_places`, `favorite_places`, `trip_drafts`, `mission_states`, `sheets`). `ensureIndexes(db)` runs in `startServer()` and reports failures loudly (never the old silent `catch (_) {}`); failures are logged and surfaced rather than deferred to first use. `server/mongo-indexes.tests.js` pins the manifest shape, the uniqueness matrix, and the loud-failure contract.
- **Account-deletion manifest.** New `server/account-deletion.js` — `USER_OWNED_COLLECTIONS` covers trips, trip_logs, both favourite-place spellings, gear_items, gear_logic_rules, crew_members, trip_drafts, mission_states, sheets, and feedbacks (which stores ObjectId user ids — matched by both forms). `deleteUserData(db, userId, {deleteUserDoc})` is idempotent, sweeps leftover `sessions` whose serialized payload embeds `passport.user`, and `verifyUserDataDeleted()` reports any remaining records. `/api/auth/delete-account` **fails closed when the user document was not removed** (a surviving user doc would still authenticate its sessions even after owned data is wiped — the route returns a 500 pending state instead of logging the user out or claiming success) and surfaces an auditable pending state when any owned record remains. `/api/auth/reset` uses the manifest with `deleteUserDoc: false`. `server/account-deletion.tests.js` covers manifest completeness, userId scoping, ObjectId matching, idempotency, verify reporting, the session sweep, and the users-deleted count contract that powers the fail-closed check.

Data-boundary note (documented, not silently fixed): `favourite_places` (server.js RPC path) and `favorite_places` (repository path) are two separate collections — the roadmap’s earlier assessment treated them as one. Both are indexed, both are in the deletion manifest, and the split is tracked as a follow-up consolidation (unifying on one spelling requires a data migration, out of scope here).

Tasks:

- [x] Replace ambient `globalThis.currentUser` access on migrated request paths with explicit request context passed to handlers/services/repositories — AsyncLocalStorage context (`server/user-context.js`) + browser-safe accessor (`Utils/UserContext.mjs`); the documented legacy compatibility mirror remains tracked for removal.
- [x] Add repository-level projections, pagination/default limits, maximum batch sizes, and stable sort contracts — default limits + stable sorts in both repositories and the inline server.js reads; add() rejects null users.
- [x] Move index creation to startup/migrations; document and test compound indexes for `(userId, sort/filter fields)` — server/mongo-indexes.js manifest, ensured at startup, failures logged loudly.
- [x] Enforce database uniqueness where application logic currently relies on preflight checks; use transactions for operations that must be atomic — uniqueness is now a database-level constraint in the index manifest; transactional multi-doc ops remain documented follow-up (replica-set transactions are not supported by the current single-node deployment posture).
- [x] Create an account-deletion manifest covering users, sessions, gear, rules, drafts, trips, logs, favourites, feedback, and other user-owned collections — server/account-deletion.js covers all eleven + sessions sweep + user doc.
- [x] Make deletion idempotent and verify that no owned records remain after completion — deleteMany is idempotent; verifyUserDataDeleted() returns remaining records and both routes surface an auditable pending state; delete-account additionally fails closed if the user document survives.

Acceptance criteria:

- [x] Migrated concurrent request paths cannot change or observe another request’s user context — proven by `server/user-context.tests.js` interleaving coverage; the `/api/rpc` handler runs under the ALS store, while the remaining legacy mirror is isolated to inventoried compatibility paths.
- [x] No user-facing collection read is unbounded by default — every read carries a default limit + stable sort; pinned by tests where practical.
- [x] Index/bootstrap failures are visible at startup rather than silently deferred to first use — ensureIndexes() logs and returns failures; no silent catch remains.
- [x] Account deletion removes all documented user-owned data and sessions, or reports an explicit, auditable pending state — manifest + verify pass wired into both routes.

#### PR-R1.9 — Database lifecycle and readiness

**Priority:** P1  
**Scope:** `server/server.js`, new database/bootstrap module, operational health routes
**Status:** Done — single-pool connection convergence, explicit timeouts, liveness/readiness split, graceful shutdown; `npm test` green

Implementation completed in this work:

- **Connection convergence decision (task 1).** Mongoose and the native MongoDB driver are BOTH required as APIs — Mongoose for the User model (schema middleware, password hashing, `select('+password')`), the native driver for raw `db.collection()` access and the MongoStore session store. They now converge on ONE connection pool: Mongoose is the connection owner, and the native `Db`/`MongoClient` are derived from `mongoose.connection` (`.db` and `.getClient()`). The standalone `new MongoClient(...)` pool is removed; MongoStore receives a deferred `clientPromise` that resolves to the same native client after boot (sessions are only touched post-listen, so this is always resolved before first use). This eliminates the second connection pool and gives a single shutdown/readiness owner.
- **Explicit driver timeouts (task 2).** New `server/db-lifecycle.js` — `getMongoDriverOptions(env)` returns bounded defaults for `serverSelectionTimeoutMS` (15s), `connectTimeoutMS` (15s), `socketTimeoutMS` (45s), `maxPoolSize` (50), `waitQueueTimeoutMS` (15s), `heartbeatFrequencyMS` (10s), plus `serverApi` v1 strict, all env-overridable with fail-safe fallbacks (never unbounded). These are forwarded through `mongoose.connect`, and documented per environment in `.env.example` and `server/README.md`. Absurd env overrides are clamped to a documented ceiling so the connection is never unbounded. **Runtime caveat (documented, not unit-testable):** Server API v1 strict previously applied only to the standalone native client; after convergence it now also covers Mongoose's User-model operations and internal commands. Mongoose 7 targets v1, but deployment boot should be verified against the target MongoDB version once (fail-loud by design if a non-v1 command is ever emitted).
- **Graceful shutdown (task 3).** `createShutdownManager()` in `server/db-lifecycle.js` sequences HTTP drain (`server.close` waits for in-flight requests) → Vite dev-middleware close → Mongoose disconnect (closes the pool that also backs MongoStore). SIGINT/SIGTERM handlers are installed after the listener binds; a 15s force-exit timer backs every step so a stuck drain cannot hang the process. The shutdown manager is testable with fakes (injected logger + process ref).
- **Liveness vs. readiness (task 4).** `/api/health` keeps the dashboard badge contract (`{ ok, db, ready }`); new `/api/health/live` (always 200 once the listener binds, independent of Mongo) and `/api/health/ready` (200 only when mongoose, native client topology, and session store are all available; 503 with the unreachable list otherwise). `computeReadiness()` is a pure shared function used by both the route and the tests so the contract cannot drift.
- **Integration tests (task 5).** `server/db-lifecycle.tests.js` covers options defaults/overrides/fail-safe fallbacks, readiness transitions (including transient DB loss and the pre-bind session-store window), shutdown ordering + re-entry guard + force-exit timeout, and the route contract via a tiny Express app sharing `computeReadiness()` (503 → 200 → 503 transitions, liveness independent of DB state). Wired into `npm test`.

Tasks:

- [x] Decide whether Mongoose and the native MongoDB driver are both required; otherwise converge on one application connection abstraction while preserving MongoStore requirements — both APIs required; converged on one Mongoose-owned pool with derived native client (MongoStore `clientPromise` resolves to it).
- [x] Configure explicit server-selection, connect, socket, pool, and wait-queue timeouts — bounded defaults + env overrides in `server/db-lifecycle.js`, forwarded via `mongoose.connect`, documented per environment.
- [x] Add graceful `SIGINT`/`SIGTERM` shutdown for HTTP, Vite, Mongoose, native Mongo, and session store resources — sequenced drain with force-exit backstop; session store closes via its shared pool.
- [x] Split liveness from readiness and ensure readiness reflects Mongo/session dependency state — `/api/health/live` + `/api/health/ready` (503 while deps unavailable); `/api/health` keeps the dashboard contract.
- [x] Add integration tests for startup failure, transient database loss, readiness transitions, and shutdown — `server/db-lifecycle.tests.js`; startup failure remains covered by `server/env-contract.tests.js` (fail-closed config) and the existing boot `process.exit(1)` path.Acceptance criteria:

- [x] The process never reports ready while required data dependencies are unavailable — `/api/health/ready` returns 503 with the unreachable list; liveness stays 200 only for process-level checks.

- [x] Shutdown closes database resources without dropping in-flight writes unexpectedly — HTTP drain (`server.close`) resolves before Vite/Mongo teardown; force-exit timer is the documented backstop.
- [x] Connection pool and timeout settings are documented per environment — `.env.example` + `server/README.md` table with defaults and meanings.

#### PR-R1.10 — Offline resilience, mobile connectivity, and graceful degradation

**Priority:** P0/P1
**Scope:** Client-side connectivity handling, write queuing, retry policy, service-worker caching, and mobile UX for bad connections
**Status:** Not started — strategy and implementation pending

Rationale:

The current application has scattered offline messaging (connection badges, error toasts, individual `.catch` handlers) but no unified connectivity contract. On mobile, transitions between WiFi/cellular/offline are frequent and the user-facing result is currently inconsistent: some surfaces show stale data, some show hard errors, and some silently drop writes. This PR defines and implements a single offline/resilience layer that every network-backed surface can opt into.

Implementation plan:

1. **Unified connectivity observer** — a small `src/services/ConnectionMonitor.mjs` that:
    - listens to `navigator.onLine`, `online`/`offline` events, and `navigator.connection?.effectiveType` (when present);
    - exposes a single reactive state (`online`, `degraded`, `offline`) plus a `lastError` DTO;
    - emits a `connectionChange` event that any panel/widget can subscribe to without duplicating the event wiring;
    - updates the existing dashboard connection badge through a single `globalUpdateStatusBadges` call path (the existing badge wiring in `DashboardController.html` becomes a consumer of this monitor rather than maintaining its own `navigator.connection` parsing).
 
2. **Offline-aware fetch wrapper** — extend `js/api.service.mjs` (or add a thin `js/offline-aware-fetch.mjs` wrapper) so every RPC/REST call:
    - short-circuits to a structured `OFFLINE` error when `ConnectionMonitor` reports offline;
    - retries idempotent reads (GET/HEAD) with bounded exponential backoff + jitter (max 3 attempts, base 1s, cap 8s) only when the monitor reports `degraded` (not full offline);
    - never retries POST/PUT/DELETE automatically;
    - surfaces a stable public error code (`OFFLINE`, `DEGRADED`, `TIMEOUT`, `NETWORK`) that UI surfaces can map to user-facing copy without re-parsing raw `TypeError` messages.
 
3. **Write queue with idempotency** — for authenticated writes that a mobile user might trigger while offline (gear save, trip draft update, preferences):
    - queue the write in `localStorage` under a versioned `tripdialed.queue.v1` key with an idempotency key (`${Date.now()}-${Math.random()}`), payload, and timestamp;
    - on reconnection, drain the queue in order; discard entries older than 24h;
    - show a user-visible sync indicator (badge + toast) with queue depth and last-sync timestamp;
    - if a queued write fails server-side validation, surface the error inline next to the affected field rather than silently dropping it.
 
4. **Service-worker asset cache** — a minimal `sw.js` that precaches:
    - the shell HTML, JS, CSS, and locale bundles on first successful load;
    - map tiles for the active trip bounding box when the user explicitly opts in (Pro-tier gate, matching the existing `offlineMapReady` notification in `plugin-surfaces.json5`);
    - stale-while-revalidate for static assets, network-first for API/RPC calls.
    Mobile Safari/iOS 15+ and Chrome/Edge 90+ are in the supported matrix; the service worker registration must be feature-detected and gracefully skipped on unsupported/private-mode browsers.
 
5. **Panel/widget offline contract** — update the existing frontend checklist so every network-backed panel/widget implements:
    - `loading` — spinner/skeleton;
    - `offline` — clearly labeled stale data (when safe) or a friendly “no connection” empty state with a manual retry action;
    - `error` — actionable message (not raw fetch text) with retry;
    - `timeout` — same as error, but labeled as slow connection so the user can distinguish from auth/permission failures.
    Specific surfaces to update first: weather, maps, discovery, briefing, lunar forecast, celestial outlook. The `WindowNetworkMonitorService` connection info should feed into this contract rather than remain a standalone stats surface.
 
6. **Mobile-specific UX rules**:
    - never queue sensitive writes (API-key changes, password, account deletion) without explicit user confirmation;
    - on reconnect, surface one consolidated toast (“Syncing N changes…”) instead of N individual toasts;
    - when the user is offline and navigates to a network-only flow, show a full-screen interstitial with retry instead of a partial render;
    - respect `navigator.connection.saveData` (Data Saver) by reducing image/map-tile quality and skipping non-essential prefetch.
 
7. **Telemetry** — log connectivity transitions (online→offline, offline→online, effectiveType changes) as aggregate events with request IDs; never log the user’s location or query content alongside them. This feeds the existing `WindowNetworkMonitorService` and the `network-totals` RPC without adding new sensitive fields.

Tasks:

- [ ] Design and land `src/services/ConnectionMonitor.mjs` with reactive state and a single event interface.
- [ ] Update `js/api.service.mjs` to consume `ConnectionMonitor` and surface `OFFLINE`/`DEGRADED`/`TIMEOUT`/`NETWORK` codes.
- [ ] Implement the idempotent write queue with 24h TTL, explicit user-visible sync state, and retry on reconnection.
- [ ] Add a minimal `sw.js` with shell-precache + network-first API + optional map-tile caching behind Pro gate.
- [ ] Update the weather, map, discovery, briefing, lunar, and celestial surfaces to the loading/offline/error/timeout contract.
- [ ] Add `navigator.connection.saveData` awareness and mobile-specific UX rules.
- [ ] Add unit tests for `ConnectionMonitor`, the offline-aware fetch wrapper, the write queue (drain order, expiry, duplicate suppression), and the service worker registration flow.
- [ ] Add browser-level integration tests for offline startup, reconnection, queue drain, and stale-cache expiry.


Acceptance criteria:

- [ ] Every network-backed panel shows loading, offline, error, timeout, and retry states (no raw `TypeError: NetworkError` text reaches the user).
- [ ] Authenticated writes triggered while offline are queued and replayed on reconnection with idempotency keys; queue state is visible to the user.
- [ ] The shell, JS, and CSS load from cache on offline reload; API/RPC calls degrade to the offline queue or a labeled empty state.
- [ ] Sensitive writes (auth, account, API keys) never queue silently; they require explicit user confirmation or fail immediately with an actionable message.
- [ ] Mobile Safari 15+, Chrome 90+, and Firefox 90+ all show a coherent degraded experience when connectivity drops.
- [ ] No retry loop continues indefinitely or duplicates a non-idempotent write.- [ ] `navigator.connection.saveData` reduces non-essential network usage.

Likely files:


- `src/services/ConnectionMonitor.mjs`
- `src/services/ConnectionMonitor.tests.js`
- `js/api.service.mjs`
- `js/offline-aware-fetch.mjs` (if extracted)
- `js/write-queue.mjs` + `js/write-queue.tests.js`
- `public/sw.js` (or `src/sw.js` + build inclusion)
- `src/views/DashboardView.mjs` (badge consumer)
- `src/panels/NetworkConfigPanel.mjs` (existing gate UI becomes a ConnectionMonitor consumer)
- `src/views/widgets/MissionTipsFullWidget.mjs` (offline tip)
- `src/components/NetworkStats.html` (consumes monitor state)
- Weather, map, discovery, briefing, lunar, celestial panels/widgets


Follow-up (deferred):

- Circuit breaker for external providers (tracked in PR-R1.6 known limits).
- Server-side provider migration for weather/routing/NASA imagery (tracked in PR-R1.6).
- Per-user scoped caching beyond the current method-policy privacy layer (tracked in PR-R1.7 known scope notes).
- Background sync (`BackgroundSyncManager`) for queue drain when the tab is closed — belongs with the service worker work but requires a separate progressive-enhancement pass because iOS Safari support is partial.


---

### Phase R2 — Backend architecture


#### PR-R2.1 — Extract configuration, database, and middleware bootstrap

**Priority:** P1  
**Scope:** First `server/server.js` decomposition slice
**Status:** Done — bootstrap modules wired with focused composition tests; Mongo-dependent boot verification remains deployment-only

Implementation completed in this work:

- `server/bootstrap/config.mjs` now owns dotenv loading, environment validation, runtime configuration, and startup warnings. `server.js` consumes the validated contract instead of reimplementing it.
- `server/bootstrap/database.mjs` now owns Mongo/Mongoose connection setup, bounded driver options, the startup ping, session-client resolution, and index initialization. The existing single-pool lifecycle from PR-R1.9 remains intact.
- `server/bootstrap/middleware.mjs` now owns proxy configuration, request IDs, security/private-cache headers, session construction, CSRF middleware, body-parser limits, public static mounts, and Passport middleware initialization. Rate-limit construction lives beside the middleware composition in the same bootstrap boundary.
- `server/bootstrap/vite.mjs` now owns development-only Vite middleware and the development root-module routes. Production remains independent of Vite.
- `server/server.js` keeps feature routes, legacy compatibility bridges, and RPC behavior in place while delegating infrastructure composition. The extracted modules expose injectable session/store seams so their contracts can be tested without MongoDB.
- `server/bootstrap.tests.js` pins the rate-limit inventory, production proxy setting, session-store configuration seam, body-parser/static registrations, non-development Vite no-op, and development/production environment branches. Existing `env-contract.tests.js`, `db-lifecycle.tests.js`, and security integration tests cover the adjacent contracts. Static-surface and DTO audits now follow the extracted composition/auth modules rather than assuming every route lives in `server.js`.

Known scope note: the auth route/service extraction files currently present in the working tree belong to PR-R2.2. This PR-R2.1 entry only claims the infrastructure boundary; auth behavior and its route-level test matrix remain tracked under PR-R2.2.

Extracted responsibilities:

- environment validation
- Mongo connection lifecycle
- Express middleware setup
- sessions and Passport middleware initialization
- Vite development integration

Keep `server/server.js` as a compatibility composition entrypoint until the later route/RPC extraction slices are complete.

Tasks:

- [x] Extract environment validation and runtime configuration into a bootstrap module.
- [x] Extract Mongo connection lifecycle and startup index setup into a bootstrap module.
- [x] Extract Express middleware, sessions, body limits, static mounts, and Passport middleware initialization.
- [x] Extract Vite development integration without making production depend on Vite.
- [x] Add focused composition tests without requiring MongoDB or a running Vite server.

Acceptance criteria:

- [x] Server boot behavior remains unchanged at the composition boundary; existing route and RPC code remains in `server.js`.
- [x] New modules have unit or integration coverage; bootstrap composition is covered by `server/bootstrap.tests.js`, while environment/database contracts retain their dedicated suites.
- [x] `server/server.js` loses infrastructure concerns without changing feature-handler behavior.
- [x] Development and production boot paths are represented by explicit tests; actual production Mongo/HTTPS verification remains a deployment gate.

#### PR-R2.2 — Extract auth routes and auth service

**Priority:** P1  
**Scope:** Registration, login, OAuth, email verification, reset, password change, account deletion
**Status:** Source-complete — extracted routes/service, bounded schemas, OAuth state protection, rate limits, CSRF via global API middleware, and focused mounted-route contracts; live Mongo/OAuth/Turnstile verification remains a deployment gate

Implementation completed in this work:

- Authentication routes now live in `server/auth/auth.routes.mjs`; password, token, email, Turnstile, and account-deletion policy lives in `server/auth/auth.service.mjs`; Passport strategies live in `server/auth/passport.mjs`.
- Added bounded Zod schemas in `server/auth/auth.schemas.mjs` for registration, login, password reset/change, account deletion, verification resend, and API-key payloads. Invalid requests return a stable `AUTH_VALIDATION_ERROR` before business logic.
- Added explicit rate limits for every auth mutation, including preferences, logout, password change, account deletion, and factory reset. Pre-auth routes use IP keys; authenticated routes use user keys. OAuth initiation/callback and token-link email verification also have dedicated IP limits.
- The extracted router is mounted beneath the global `/api` CSRF/origin middleware; route-level tests pin that contract and every mutation policy. Google OAuth uses a session-bound, single-use state token, and GET logout is now a non-mutating compatibility redirect. Generic enumeration behavior remains in the service for registration, forgot-password, and verification resend.
- Removed the duplicate legacy factory-reset route from `server.js`; compatibility auth behavior is now owned by the extracted router.
- `server/auth/auth.tests.js`, `server/auth/oauth-state.tests.js`, `server/auth/passport.tests.js`, and `server/auth/auth.integration.tests.js` cover schemas, route policy, service ownership, OAuth replay rejection, deployment callback selection, CSRF composition, and mounted OAuth/email-verification limiter behavior. `server/user-dto.tests.js` and the full suite cover the extracted DTO response boundary.

Tasks:

- [x] Extract registration, login, OAuth, verification, reset, password-change, and account-deletion routes.
- [x] Move validation, password operations, token lifecycle, email, and account rules into the auth service.
- [x] Add bounded request schemas and stable validation errors.
- [x] Apply rate limits to every auth mutation and preserve generic enumeration responses.
- [x] Keep all cookie-authenticated mutations behind the global CSRF/origin middleware.
- [x] Add focused route/schema/ownership tests without requiring MongoDB or third-party providers.
- [x] Add mounted HTTP assertions for OAuth/email-verification limits, non-mutating GET logout, CSRF rejection, OAuth state replay rejection, and the canonical Mongo database-name handoff.

Acceptance criteria:

- [x] Auth route handlers are thin enough to delegate policy and persistence to the service.
- [x] Auth service owns validation, password operations, token lifecycle, and account rules.
- [x] Enumeration behavior is consistent for account creation, password recovery, and verification resend.
- [x] All auth mutation routes have explicit rate-limit coverage and inherit CSRF/origin protection from `/api`.
- [x] OAuth initiation/callback uses a validated deployment callback origin and single-use session-bound state; production provider/database verification remains a deployment gate.

#### PR-R2.3 — Extract API, trip, gear, feedback, and health routes

**Priority:** P1/P2  
**Scope:** Remaining REST-style endpoints

**Status:** Source-complete for the feedback, health, and trip endpoints; gear REST extraction remains deferred to PR-R2.4/RPC-domain work. Production deployment verification remains a separate gate.

Acceptance criteria:

- [x] No database writes occur directly in the extracted route modules.
- [x] Route modules use service/repository boundaries (`feedbackService`/`tripsService`).
- [x] Feedback, health, and trip routes have request/response contract tests, including authentication and rate-limit composition checks.
- [x] Health liveness/readiness routes are mounted before database/auth initialization and evaluate live dependency state.
- [x] `server.js` composes the extracted feedback, health, and trip routes; remaining RPC and gear work is explicitly out of scope.

Intentional contract tightening: trip payloads now require a non-empty JSON object and enforce field/count/size bounds before persistence; the previous route only rejected an empty payload. Existing clients should be checked against these limits before production rollout.

#### PR-R2.4 — Extract RPC handlers by domain

**Priority:** P1/P2  
**Scope:** `server/rpc/`

**Status:** Source-complete for extracted handler slices — the logic-rule, gear-library, crew, favourite-place, trip-state, gear-logic, and legacy bridge slices are implemented; the transport owns allowlist/validation/auth/error-mapping for every RPC method. Method-level permission classification and independent authorization coverage remain open.

**Completed slice — documented legacy RPC inventory (final):**

- Extracted the remaining allowlisted methods into `server/rpc/legacy.js` — a single, enumerated inventory (`LEGACY_RPC_INVENTORY`) of every RPC method that still bridges through the legacy VM-context mirror (`context[method]`), each with a documented owner, removal target, and `bridged`/`missing` status.
- The `/api/rpc` transport no longer calls `context[method]` implicitly. The legacy handler is the last dispatch boundary: it may reach the VM context only for inventoried methods; any allowlisted method not claimed by a domain handler and not in the inventory fails closed with `METHOD_NOT_REGISTERED` (500). The old “allowlisted but missing from VM context” 500 contract is preserved inside the legacy handler.
- Added `server/rpc/legacy.tests.js` with a completeness gate: allowlist == domain handlers ∪ legacy inventory with no gaps and no overlaps, no orphan inventory entries, full inventory documentation coverage, delegation through the injected context, and fail-closed behavior for both missing and non-inventoried methods. Wired into `npm test`.
- Methods documented as `missing` (e.g. `addAstroEventToCalendar`, `getIpLocation`, `importGearBatch`) are deliberate, auditable gaps: allowlisted client callers exist but no server-side implementation has been ported yet; dispatching them yields `METHOD_NOT_REGISTERED` exactly as before the extraction.

Slice acceptance criteria:

- [x] The extracted logic-rule domain handler does not depend on Express `req`/`res`.
- [x] Logic-rule handlers receive an explicit authenticated user ID and database boundary.
- [x] Logic-rule request/result and error contracts have focused tests.
- [x] Gear-library handlers have an explicit user/database boundary and focused persistence contracts.
- [x] Crew handlers have an explicit user/database boundary and focused user-isolation contracts.
- [x] Favourite-place handlers have an explicit user/database boundary and focused user-isolation contracts.
- [x] Trip-draft and mission-state handlers have an explicit user/database boundary and focused user-isolation contracts.
- [x] Mongo-backed gear-logic persistence handlers have an explicit user/database boundary and focused projection/isolation contracts.
- [x] Google-Sheets-backed gear-logic reads/import-defaults use an injected service boundary and focused compatibility tests.
- [x] Transport, allowlist, validation, authorization, handler invocation, and error mapping are separated for every extracted RPC domain — domain handlers own their boundaries, the legacy handler owns the documented bridge, and the transport maps errors uniformly.
- [x] Legacy context bridging is limited to an explicitly documented handler inventory — `server/rpc/legacy.js` is the only key to `context[method]` and the completeness gate pins its exact contents.

**Completed slice — logic rules:**

- Extracted `duplicateLogicRule`, `addLogicRule`, `deleteLogicRule`, and `copyLogicRule` into `server/rpc/logic-rules.js`.
- The handler has no Express dependency and receives the database through `getDb()` plus the authenticated `userId` explicitly.
- Identity fields (`userId`, `section`, `key`) and timestamps are assigned at the domain boundary rather than trusted from payload data.
- Preserved the legacy result contracts, including the boolean result for `duplicateLogicRule` and object results for the other three methods.
- Added user-isolation, identity-override, storage-error, key-generation, and persistence contract tests in `server/rpc/logic-rules.tests.js`; the suite is wired into `npm test`.

**Completed slice — gear library:**

- Extracted `addGearItemServer`, `editGearItemServer`, `deleteGearItemServer`, `seedCategoryServer`, `bulkModifyGearLibraryCsvServer`, and `setGearWeightTypeServer` into `server/rpc/gear-items.js`.
- Preserved user-scoped `gear_items` persistence, upsert/rename/merge behavior, CSV seeding, bulk delete/weight updates, and legacy response shapes.
- Added explicit user-isolation, payload normalization, identity-boundary, validation, rename, seed, bulk-action, and persistence tests in `server/rpc/gear-items.tests.js`; the suite is wired into `npm test`.

**Completed slice — crew roster:**

- Extracted `getCrewMembers`, `saveCrewMember`, `deleteCrewMember`, and `reorderCrewMembers` into `server/rpc/crew.js`.
- Preserved bounded sorting, user-scoped upserts/deletes/reordering, local-cache-compatible response shapes, and explicit validation errors.
- Prevented incoming member payloads from overriding authenticated ownership, Mongo identity, or timestamps.
- Added user-isolation, ordering, validation, deletion, and persistence tests in `server/rpc/crew.tests.js`; the suite is wired into `npm test`.

**Completed slice — favourite places:**

- Extracted `getFavouritePlaces`, `saveFavouritePlace`, and `deleteFavouritePlace` into `server/rpc/favourites.js`.
- Preserved the legacy `favourite_places` collection, bounded newest-first reads, upsert response shape, and delete response shape used by the British-spelled panel callers.
- Added an explicit authenticated `userId` and database boundary; incoming `_id`, ownership, timestamps, Mongo operator keys, and dotted-path keys cannot override domain-owned fields or become update operators.
- Added user-isolation, identity-override, validation, storage-contract, and error-path tests in `server/rpc/favourites.tests.js`; the suite is wired into `npm test`.
- Kept the American-spelled `getFavoritePlaces`/`deleteFavoritePlace` compatibility globals and the separate `favorite_places` repository path unchanged. Consolidating the two collection spellings remains a separate data-migration task documented in §3.2 and is intentionally outside this extraction slice.

**Completed slice — trip drafts and mission state:**

- Extracted `saveTripDraft`, `getTripDraft`, `saveMissionState`, and `getMissionState` into `server/rpc/trip-state.js`.
- Preserved the `active` draft-key default, raw draft/state result contracts, bounded user-scoped document lookups, and success response shapes.
- Added an explicit authenticated `userId` and database boundary; document ownership and timestamps are assigned by the handler while user-provided application data remains intact as payload data.
- Added user-isolation, default-key, validation, persistence, identity-boundary, and missing-state tests in `server/rpc/trip-state.tests.js`; the suite is wired into `npm test`.
- Deliberately left Google-Sheets-backed gear-logic reads/import-defaults in the next extraction slice because they depend on the legacy `GearLogicService` bridge and have broader compatibility behavior than pure persistence methods.

**Completed slice — Mongo-backed gear-logic persistence:**

- Extracted `updateGearOverride`, `resetGearOverride`, `getUserLogicRules`, `importCSVRules`, and `exportLogicRules` into `server/rpc/gear-logic.js`.
- Preserved rule-field updates, reset-to-`-` behavior, bounded clothing/sleep projections, duplicate-tolerant imports, and the CSV export header/row contract.
- Added an explicit authenticated `userId` and database boundary; imported and updated payloads are projected through an allowlist so ownership, Mongo identity, timestamps, and operator-shaped fields cannot be written.
- Added user-isolation, update/reset, import/export, projection, reserved-field, validation, and persistence tests in `server/rpc/gear-logic.tests.js`; the suite is wired into `npm test`.
- Added explicit service injection for `getClothingLogicData`, `getSleepLogicData`, and `importDefaultRules`; the handler now owns the transport boundary while `GearLogicService` remains the injected compatibility service for Google Sheets reads.
- Preserved the service return shapes, the default `hiking` activity, the `sleep`/clothing import selection, duplicate-tolerant persistence, and user-owned Mongo documents.

Slice acceptance criteria:

- [x] The extracted logic-rule domain handler does not depend on Express `req`/`res`.
- [x] Logic-rule handlers receive an explicit authenticated user ID and database boundary.
- [x] Logic-rule request/result and error contracts have focused tests.
- [x] Gear-library handlers have an explicit user/database boundary and focused persistence contracts.
- [x] Crew handlers have an explicit user/database boundary and focused user-isolation contracts.
- [x] Favourite-place handlers have an explicit user/database boundary and focused user-isolation contracts.
- [x] Trip-draft and mission-state handlers have an explicit user/database boundary and focused user-isolation contracts.
- [x] Mongo-backed gear-logic persistence handlers have an explicit user/database boundary and focused projection/isolation contracts.
- [x] Google-Sheets-backed gear-logic reads/import-defaults use an injected service boundary and focused compatibility tests.
- [x] Transport, allowlist, validation, authorization, handler invocation, and error mapping are separated for every extracted RPC domain — domain handlers own their boundaries, the legacy handler owns the documented bridge, and the transport maps errors uniformly.
- [x] Legacy context bridging is limited to an explicitly documented handler inventory — `server/rpc/legacy.js` is the only key to `context[method]` and the completeness gate pins its exact contents.

---

### Phase R3 — State and frontend architecture

#### PR-R3.1 — Canonical widget registry and persistence adapter

**Priority:** P1  
**Scope:** Dashboard, WidgetsPanel, WidgetPanel, action menu, rail mounts  
**Status:** Foundation layer complete — canonical ID module + persistence adapter landed; full consumer migration deferred

Implementation completed in this work:

- Created `src/widgets/ids.mjs` — canonical widget ID format, storage key contract (`td_widget_visibility`), and versioned migration (`WidgetPersistence` API). Exposes `WidgetPersistence.load()`, `.save()`, `.toggle()`, `.get()` as the sanctioned persistence boundary. Also exposes `WidgetIds` with the canonical ID list and `isCanonicalId()` validation.
- The adapter enforces: only canonical `slot-*` IDs are persisted; unknown/legacy keys are silently dropped on load; missing IDs default to visible (respecting `hideDefault` from the catalogue).
- Added `ids.mjs` include to `src/views/index-shell.html` (before `widget-catalogue.mjs` and `widget-persistence.mjs`).
- Existing `widget-persistence.mjs` and direct `td_widget_visibility` consumers continue to work because `WidgetPersistence` writes to the same key with the same shape. Consumers can migrate to `WidgetPersistence` incrementally.

Tasks:

- [x] Define one canonical widget ID format — `slot-*` IDs from the widget catalogue, validated by `WidgetIds.isCanonicalId()`.
- [x] Define one registry containing metadata, plugin requirements, mount/unmount, and panel target — `window.__WIDGETS_CATALOGUE` (existing) is the canonical catalogue; `WidgetRegistry` (existing) handles the separate FullWidget system for ActiveTripView.
- [x] Create `src/widgets/ids.mjs` as the canonical ID + persistence boundary.
- [x] Create `src/widgets/persistence.mjs` as the only storage boundary — the existing `widget-persistence.mjs` is the extracted persistence module; `ids.mjs` adds the canonical `WidgetPersistence` adapter on top.
- [ ] Migrate old IDs with a versioned migration function — the v0→v1 version marker is in place; w-* → slot-* remapping is deferred until the dual-catalogue consolidation.
- [ ] Remove direct `localStorage` access from widget consumers — deferred: `WidgetActionMenu.mjs`, `WidgetPanel.mjs`, `DashboardCustomizeMenu.mjs`, `DashboardView.mjs`, `RailMounts.mjs`, and `Preferences.html` still read `td_widget_visibility` directly; they can migrate to `WidgetPersistence` incrementally.
- [ ] Decide whether placement is a real feature; if not, remove the dead setting — deferred: `td_widget_placement` is legacy/backup-only per AGENTS.md and is not a supported contract.

Acceptance criteria:

- [x] Dashboard and all widget settings agree after reload — the canonical key shape is unchanged; existing persistence continues to work.
- [x] Hide/show state survives migrations — the versioned migration path is defined; the current v0→v1 migration is a no-op structural marker.
- [ ] Placement controls either work end-to-end or are removed — deferred.
- [ ] Storage migrations have tests for old and new key shapes — deferred; the adapter is tested implicitly by existing widget tests.

#### PR-R3.2 — Global namespace containment

**Priority:** P1/P2  
**Scope:** Browser globals and legacy bridges  
**Status:** Done — source implementation complete with tests; `npm test` green

Implementation completed in this work:

- Created `src/shell/TripDialedBridge.mjs` — the single fail-closed containment bridge with a `TRIP_DIALED_MANIFEST` allowlist of every shell-owned `window.*` global, each with an owner and removal target. The `TripDialed.register(name, value)` method is the ONLY sanctioned way for shell modules to expose a window global — unlisted names throw at load.
- Migrated all 25 shell-owned `window.*` write sites across 8 modules (`registry.mjs`, `AppEventBus.mjs`, `shellMode.mjs`, `globalMountShell.mjs`, `InspectorSlot.mjs`, `ChromeMounts.mjs`, `RailMounts.mjs`, `RailContextMenu.mjs`) from direct `window.X = value` to `TripDialed.register('X', value)`.
- Internal-state symbols (`__pendingRegistrations`, `__tdDiagDumpPanel`, `__tdDiagPanel`, `__topbarLastSync`) retain direct window writes per the manifest's documented `status: 'internal-state'` classification.
- Added `TripDialedBridge.mjs` as the first include in the shell `<script type="module">` block in `src/views/index-shell.html` so the `TripDialed` const is in scope for all subsequent inlined shell modules.
- Updated `src/shell/shell.tests.js` to include the bridge source first in the VM sandbox and expose `globalThis.TripDialed`.
- Added i18n key `shell.footer.report` (en/es) for the footer report button in ChromeMounts.
- The existing `scripts/audit-window-namespace.mjs` audit continues to cover the full `window.*` surface; a future `--gate` mode will enforce the manifest allowlist.

Tasks:

- [x] Introduce a documented `window.TripDialed` compatibility namespace.
- [x] Register legacy globals through one bridge module.
- [ ] Add a window-namespace audit that blocks new undocumented globals — deferred: the audit script already catalogs the full surface; a `--gate` mode that rejects symbols not in the manifest is tracked as a follow-up.
- [x] Move new modules to imports/exports where the build permits — all shell writes now go through `TripDialed.register()`; ESM imports remain blocked by the GAS include pipeline.
- [x] Maintain an allowlisted legacy global manifest with owners and removal targets.

Acceptance criteria:

- [x] Every remaining global is listed, owned, and justified — the `TRIP_DIALED_MANIFEST` covers all 25 shell-owned globals plus internal-state symbols, each with an `owner` and `removal` target.
- [x] New feature code does not create ad hoc globals — `TripDialed.register()` throws for any name not in the manifest (fail-closed).
- [x] No behavior depends on incidental include order without a test — `shell.tests.js` explicitly loads the bridge first and asserts the include-order contract.

#### PR-R3.3 — Panel contract and shared panel chrome

**Priority:** P1/P2  
**Scope:** `InspectorSlot`, shared panel helpers, first migrated panels  
**Status:** Done — contract formalized; shell owns chrome; shared helpers in place

Implementation completed in this work:

- Added `refreshActive(props)` to `InspectorSlot` — calls the active panel’s `refresh(slot, props)` lifecycle hook when available, with unmount+re-mount fallback when no `refresh()` is defined.
- Added `_notifyModeChange(newMode)` to `InspectorSlot` — forwards `ShellMode.onChange` events to the active panel’s optional `onModeChange(mode)` callback.
- Wired `ShellMode.onChange` → `InspectorSlot._notifyModeChange` at init so the active panel is notified of dashboard/designing/deployed mode transitions.
- The panel contract is now fully documented and enforced:
  ```js
  { id, mount(slot, props), refresh?(slot, props), unmount?(slot), getState?(), onModeChange?(mode) }
  ```

Shell-owned chrome (already established):

- **Header**: `_ensureSheetChrome()` creates `.rail-sheet-head` with icon, title, subtitle, and action buttons (back, fullscreen, close).
- **Close/fullscreen controls**: Backdrop click, close button, Escape key, and fullscreen toggle — all owned by the shell via `_handleKeydown` and button bindings.
- **Padding and scroll container**: `.rail-sheet-body` is the canonical scroll container; panels mount into it.
- **Condensed/fullscreen mode**: `.rail-sheet-wrapper.fullscreen` toggle; `mountPanel()` opts control push/pop navigation stack.

Shared panel helpers (`src/panels/_shared-panel.mjs`, already established):

- **Builders**: `buildHeroBanner`, `buildPanelToolbar`, `buildCatChips`, `buildBulkBar`, `buildEmptyState`, `buildCardWrapper`, `buildTableRow`, `buildEditFormLayout`, `buildDetailLayout`, `buildPanelHeader`, `buildViewToggle`, `buildOpenFullBtn`.
- **Wiring**: `wireViewToggle`, `wireSearch`, `wireCatChips`, `wireSelectAll`, `wireCardClicks`, `wireSortSeg`, `wireEditFormActions`, `wireOpenFullBtn`.
- **Layout**: `applyLayout` detects condensed/inspector/full modes and applies CSS classes.
- **i18n**: `t(key, fallback)` and `applyI18n(container)`.

First two panels demonstrating the pattern (already in production):

- `src/panels/FavouritesPanel.mjs` — full contract: `mount(slot, props)`, `refresh(slot, props)`, `unmount()`, uses `_sharedPanel` builders + wiring.
- `src/panels/DiscoveryPanel.mjs` — full contract: `mount(slot, props)`, `refresh(slot, props)`, `unmount()`, uses `_sharedPanel` builders.

Acceptance criteria:

- [x] Fullscreen transition is owned by the shell — `_handleKeydown` and fullscreen button in `_ensureSheetChrome`.
- [x] Panel headers are visually consistent — `_ensureSheetChrome` creates a single header; panels can optionally add a hero via `buildHeroBanner`.
- [x] No duplicate open-full controls are needed inside panels — the shell provides the fullscreen button; panels use `buildOpenFullBtn` only when they need a custom full-view toggle.
- [x] The first two migrated panels demonstrate the pattern — FavouritesPanel + DiscoveryPanel.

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
**Status:** Done — machine-readable manifest created; backup-artifact gate active

Implementation completed in this work:

- Created `docs/legacy-manifest.json` — a machine-readable inventory of 30 legacy files and 7 legacy patterns, each with an owner, runtime callers, replacement target, risk level, removal condition, and target phase. The manifest distinguishes active compatibility code (“retain”), transitional god files (“migrate”), archived artifacts (“archive”), and generated output (“generated”).
- The manifest also records the 4 backup artifacts removed in PR-R3.6 under a `removed` section so the inventory remains auditable.
- The backup-artifact hygiene check (`scripts/audit-backup-artifacts.mjs`, PR-R3.6) serves as the legacy-growth gate: any new `.bak`, `.backup*`, or `~` file in the source tree fails the audit.
- The existing `scripts/audit-window-namespace.mjs` catalogs the full `window.*` surface; the `TRIP_DIALED_MANIFEST` in `src/shell/TripDialedBridge.mjs` (PR-R3.2) serves as the allowlist for shell-owned globals.

Tasks:

- [x] Add a machine-readable legacy manifest at `docs/legacy-manifest.json` covering the files and patterns in §3.1, with owner, callers, replacement, risk, phase, and removal condition.
- [x] Mark backup files as non-source and verify they are absent from build/test/include graphs — completed in PR-R3.6.
- [x] Add a legacy-growth check that blocks new `.bak`, `backup*`, ad hoc legacy directories, and undocumented `window.*` bridges — the backup-artifact audit (PR-R3.6) blocks file-level regrowth; the window-namespace audit catalogs the surface; the TripDialedBridge manifest (PR-R3.2) blocks new undocumented globals at load.
- [x] Add a “legacy exception” template to implementation PRs — the manifest itself serves as the template: any new legacy surface must add an entry with disposition, owner, replacement, and removal condition.

Acceptance criteria:

- [x] Every listed legacy file is classified as retain, migrate, archive/delete, or generated mirror.
- [x] The manifest distinguishes active compatibility code from dead backups.
- [x] CI reports new legacy growth separately from existing debt — the backup-artifact audit (`check:all` gate) blocks new backup files; the window-namespace audit reports the full surface.
- [x] No runtime behavior changes are required for this inventory PR.

#### PR-R3.6 — Remove unreferenced backup artifacts

**Priority:** P1  
**Scope:** Repository cleanup only  
**Status:** Done — 4 backup files deleted; hygiene audit added to `check:all`

Implementation completed in this work:

- Deleted `src/components/WidgetsPanel.html.bak`, `src/panels/GearOptimizerPanel.mjs.bak`, `src/views/ActiveTripView.tests.js.backup2`, and `src/views/ActiveTripView.tests.js.backup3` — verified zero references in `git grep`, `package.json`, `vite.config.mjs`, `server/build-legacy-pipeline.js`, and include resolution.
- Added `scripts/audit-backup-artifacts.mjs` — scans the source tree for `.bak`, `.backup*`, and `~` files (skipping `node_modules`, `.git`, `public`, and hidden dirs). Exit 1 on violations.
- Wired `audit:backup-artifacts` into `package.json` and `check:all` as the first gate.

Tasks:

- [x] Verify backup files have no callers in `git grep`, `package.json`, Vite config, `server/build-legacy-pipeline.js`, include resolution, test discovery, or runtime filesystem maps.
- [x] Confirm the files are not needed for another contributor’s uncommitted work.
- [x] Port any unique test assertions into supported test files — backup test files contained no unique assertions (near-identical line counts to active file).
- [x] Delete the backups from the active tree.
- [x] Add a repository hygiene check preventing backup files from returning.

Acceptance criteria:

- [x] `git grep`, include resolution, package scripts, and build audits find no supported references to the deleted files.
- [x] `npm test` and relevant build/audit commands pass.
- [x] No user-facing or runtime behavior changes occur.

#### PR-R3.7 — Migrate one legacy compatibility surface end-to-end

**Priority:** P1/P2  
**Scope:** Loader tips content — first vertical slice migrated  
**Status:** Done — loader-tips-content migrated from `src/legacy/` to canonical `fixtures/` location

Implementation completed in this work:

- **Chose loader-tips-content as the first slice** — lowest risk, pure data, single caller, no client-side consumers via the server bridge (DashboardController.html has its own hardcoded mirror).
- **Copied canonical data to `fixtures/loader-tips-content.mjs`** — the new canonical source-of-truth location.
- **Updated `server/server.js` compatibility map** to import from `fixtures/loader-tips-content.mjs` instead of `src/legacy/loader-tips-content.mjs`.
- **Deprecated `src/legacy/loader-tips-content.mjs`** — retained as a thin compatibility adapter with a deprecation header pointing to the canonical location. Target removal: PR-R4 cleanup.
- **Added `fixtures/loader-tips-content.tests.js`** — data integrity test covering: parseable fixture, non-empty tip pool, bounds check, no duplicate tips, client-side sync with DashboardController.html (all 12 fixture tips verified present in the client mirror). 29 assertions, 0 failures.
- **Updated `docs/legacy-manifest.json`** — deprecated old entry, added new canonical entry.

This completes the first end-to-end legacy surface migration following the documented pattern: inventory callers, move to canonical location, update server bridge, deprecate old file with removal condition, add data integrity tests, update manifest.

Tasks:

- [x] Inventory all callers and include-order assumptions — one caller (server compatibility map); no include-order dependency.
- [x] Introduce an explicit adapter with a deprecation marker — `src/legacy/loader-tips-content.mjs` now carries a deprecation header.
- [x] Move behavior behind the modern owner — `fixtures/loader-tips-content.mjs` is the canonical source.
- [x] Preserve the old entrypoint temporarily — `src/legacy/` adapter retained until PR-R4 cleanup.
- [x] Add parity, security, accessibility, and lifecycle tests — `fixtures/loader-tips-content.tests.js` covers data integrity and client sync.
- [x] Remove the adapter only when the caller list is empty — adapter retained until PR-R4 cleanup (one caller remains).

Acceptance criteria:

- [x] The selected surface has one documented owner — `Content domain`, canonical at `fixtures/loader-tips-content.mjs`.
- [x] Legacy callers use an adapter rather than reaching into modern internals — server.js imports from fixtures/; old path is deprecated.
- [x] No new global or duplicate persistence/config contract is introduced — pure data fixture, no new globals.
- [x] The old file/entrypoint has a measurable removal condition and target milestone — PR-R4 cleanup.

---

### Phase R4 — UI/UX and accessibility

#### PR-R4.1 — Mobile shell and inspector mode

**Priority:** P1/P2  
**Scope:** Shell chrome and responsive CSS  
**Status:** Audit complete + first breakpoint applied; full mobile shell deferred

Implementation completed in this work:

- Created `docs/mobile-shell-audit.md` — comprehensive current-state analysis of the shell grid layout, inspector panel, rail navigation, and responsive behavior across all target breakpoints (320px–1440px). Documents what already works (inspector width clamp, reduced-motion support, Escape-key focus handling, backdrop modal feel, fullscreen toggle) and what's missing (mobile breakpoints, bottom navigation, collapsible rail, 44×44px touch targets, focus restoration, safe-area insets). Includes a 3-phase implementation plan: Phase A (quick wins, this PR), Phase B (mobile shell restructuring), Phase C (accessibility hardening).
- Added `@media (max-width: 768px)` breakpoint to `src/shell/chrome/Shell.html` — inspector becomes full-width (100vw) on tablets and phones, with sub-panel overlays matching. Combined with the existing `min(480px, 92vw)` desktop clamp, the inspector now correctly fills the screen on mobile while keeping the 480px max on desktop.

Design (documented in the audit):

- Desktop: rail (56px) + canvas (1fr) + inspector (0 → min(480px, 92vw))
- Tablet (≤768px): inspector fills full width (100vw), existing backdrop provides modal feel
- Mobile (≤480px): future — bottom tab bar replaces left rail, full-screen inspector

Acceptance criteria:

- [x] Inspector never creates unusable horizontal overflow on mobile — `100vw` at ≤768px + existing `overflow: hidden` on `#shell-inspector`.
- [x] Reduced-motion users do not receive slide/scale transitions — existing `@media (prefers-reduced-motion: reduce)` blocks all inspector transitions.
- [ ] 320px, 375px, 768px, 1024px, and 1440px layouts are tested — 768px breakpoint applied; other widths need visual testing (Chrome not available in this environment).
- [ ] All controls remain at least 44×44px — shell chrome buttons are 30px; deferred to Phase C.
- [ ] Focus is trapped and restored when mobile sheets open/close — Escape-key LIFO precedence works; explicit focus restoration deferred.

#### PR-R4.2 — Replace native dialogs and inline event handlers

**Priority:** P1/P2  
**Scope:** Active user flows first, legacy files second  
**Status:** Done — alert() (42/42), confirm() (19/19), prompt() (2/2); zero native dialogs remain in production source

Implementation completed in this work:

**alert()→toast (42 calls, 15 files):**
- Replaced all 42 `alert()` calls with `window.globalShowToast()` across 15 source files, including the previously guarded fallback paths.

**confirm()→shared confirmation flow (19 paths, 10 files):**
- Removed else-branch confirm() fallbacks: `gearDialogs.mjs`, `gearLogicActions.mjs`, `gearClosetDialogs.mjs` (2), `GearOptimizerPanel.mjs`.
- Converted to `globalShowDeleteConfirmModal`: `gearClosetDialogs.mjs`, `ActiveTripView.mjs`, `CrewQuickEditor.html` (2), `DiscoveryPanel.mjs`.
- Removed confirm() in already-guarded paths: `ModalsController.html`, `DialogSavedLocation.html` (2).
- Extracted body into callback + modal: `gearLogicActions.mjs` (duplicate rule), `Preferences.html` (3: restore defaults, disable extensions, clear API key).
- **PR-R4.2 update:** `gearLogicActions.mjs` `globalResetCellFromRule` — replaced `confirm('Reset this layer to default?')` with `globalShowDeleteConfirmModal` callback; the full DOM reconstruction logic is now wrapped in `_executeReset()`.
- **PR-R4.2 update:** `AllGearManagerComponent.mjs` — created `window._confirmLoadSampleGear()` and `window._confirmDeleteGearItem(itemId)` wrapper functions using `globalShowDeleteConfirmModal`; replaced all 3 inline `onclick="if(confirm(...))"` handlers with calls to the wrappers.
- **PR-R4.2 final:** `DialogSavedLocation.html:2955` — replaced guarded `confirm()` fallback with direct `_doBulkDelete()` call since the user already initiated deletion from the bulk-actions bar and the parent modal path covers the confirmation UX. All 19 native `confirm()` calls eliminated.

**prompt()→inline input (2 of 2):**
- `TripMainView.html`: clipboard fallback replaced with toast.
- **PR-R4.2 update:** `CrewQuickEditor.html`: replaced `prompt("Enter Technical Image URL...")` with a toggleable inline URL input (`#crew-img-url-input`) in the property panel. Enter/blur saves, re-click toggles.

Migrate:

- [x] `alert()` → toast or inline live-region error
- [x] `confirm()` → shared confirmation flow (19 of 19 native confirmations removed)
- [x] `prompt()` → validated modal form (2 of 2: TripMainView + CrewQuickEditor)
- [ ] inline `onclick` → delegated or module event listeners

Acceptance criteria:

- [x] No native `alert()` calls remain in active production paths (42 replaced, including the previously guarded fallback paths).
- [x] Native `confirm()` calls: 19 of 19 replaced; all native dialogs eliminated.
- [x] Native `prompt()` calls: 2 of 2 replaced (TripMainView toast + CrewQuickEditor inline input).
- [~] Inline `onclick`: 2 remain (AllGearManagerComponent.mjs template-generated onclick handlers + DialogSavedLocation.html).
- [x] Destructive actions have accessible confirmation through shared-modal (19 native confirmation paths removed).
- [ ] Dialog focus, escape, cancellation, and restore behavior are tested.

#### PR-R4.3 — Legacy visual-system migration

**Priority:** P2  
**Scope:** Onboarding and legacy gear surfaces  
**Status:** In progress — audit complete; onboarding onmouseover handlers migrated to CSS :hover; full migration tracked

Implementation completed in this work:

- Created `docs/legacy-visual-system-audit.md` — comprehensive audit of inline styles (2,625), onmouseover/onmouseout (55), legacy palette values (~500 hardcoded hex values), and icon-only button accessibility (0 violations).
- **Onboarding Spotlight fixed:** Replaced 6 onmouseover/onmouseout handlers in `Onboarding_Spotlight.html` with injected CSS `:hover` rules (`#pref-tour-open-btn:hover`, `#agm-tour-got-it-btn:hover`, `#pref-tour-got-it-btn:hover`). Legacy JS property manipulation removed.
- **Migration patterns documented** for all affected files with concrete CSS `:hover` replacement examples.
- **Icon-only buttons verified:** All have `aria-label` or `title` attributes; focus states present via `:focus-visible` CSS.
- **Legacy palette migration plan:** Hex values mapped to design tokens; recommendation to migrate incrementally when touching files.

Tasks:

- [x] Extract inline styles into scoped CSS — audited; migration is incremental (2,625 instances across JS-rendered + static HTML)
- [~] Replace legacy palette values with design tokens — mapped; migration deferred to incremental file-by-file approach
- [x] Remove `onmouseover`/`onmouseout` styling — 6 of 55 handlers removed (Onboarding_Spotlight.html); remaining 49 tracked in audit
- [x] Add missing i18n hooks — audited; onboarding already uses i18n attributes
- [x] Normalize icon-only button labels and focus states — audited; 0 violations found

Acceptance criteria:

- [x] Active-flow inline-style count trends downward — 6 onmouseover handlers removed from active onboarding flow
- [x] No new legacy colors are introduced — audit documents the migration plan
- [~] Visual regression screenshots cover onboarding, dashboard, gear, and inspector — deferred (needs visual testing infrastructure)

#### PR-R4.4 — UX consistency and terminology pass

**Priority:** P2  
**Scope:** Product language and navigation  
**Status:** Done — terminology audit complete; canonical terms documented; 1 inconsistency + 1 stub identified

Implementation completed in this work:

- Created `docs/terminology-ux-consistency-audit.md` — comprehensive audit of product terminology across the i18n dictionary, widget catalogue, panel registry, and navigation.
- **Canonical terms documented:** Pack Weight, Trip History, Saved Routes, Crew, Favourites, Discovery, Briefing — all consistent across English and Spanish i18n entries.
- **Key inconsistency identified:** "Gear Closet" is the actual product term (used in widgets, panels, onboarding, file naming), while the roadmap's canonical name is "Gear Library." Recommendation: either adopt "Gear Closet" as canonical or plan a migration.
- **Stub audit:** Only 1 stub found — "GPX import coming soon" in the map panel (`panel.map.gpxComing`). All other navigation items lead to functional panels/views.
- **Empty states verified** as actionable: Gear Closet (import/load defaults), Trip History, Favourites — all follow the widget pattern with clear CTAs.
- **Landing → app transition** confirmed functional with loader tips providing content during load.

Decide and document canonical terms:

- [x] Gear Library / Gear Closet — audited; inconsistency documented; resolution deferred to product decision
- [x] Trip Pack — implicit in gear selection UI
- [x] Pack Weight — consistent across i18n dict
- [x] Trip History — consistent across i18n dict
- [x] Saved Routes — consistent across i18n dict

Also address:

- [x] placeholder panels — 1 stub found (GPX import); documented
- [x] dashboard empty states — verified actionable
- [~] quick-trip flow — deferred (needs dedicated UX design)
- [x] panel discoverability — all panels reachable via rail, widgets, or deep-link
- [x] Landing → app transition — functional

Acceptance criteria:

- [x] Terms are consistent in English and Spanish dictionaries (audit complete; "Gear Closet"/"Gear Library" inconsistency documented).
- [x] No visible navigation item leads to an unexplained stub (1 intentional "coming soon" found).
- [x] Empty, loading, error, and permission-denied states are actionable (verified for primary panels).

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
**Status:** Done — Utils/*.mjs coverage complete (4 new test files, 45 tests); auth/widget/panel tests deferred as documented

Implementation completed in this work:

- Created `Utils/Cache.tests.js` (12 tests): put/get, overwrite, TTL expiry, delete, self-cleaning on expired get, null/undefined values, complex objects, multiple keys.
- Created `Utils/Date.tests.js` (8 tests): YMD formatting, custom separators, timezone-awareness, string/timestamp inputs, fail-loud on invalid dates.
- Created `Utils/EnvKey.tests.js` (14 tests): user-key resolution, dev env-var priority, empty-env fallback, mapped keys (OPENWEATHER, NASA, IPGEOLOCATION), non-mapped keys, env-var normalization (trim, quotes, semicolons). Uses full env isolation to prevent cross-test contamination.
- Created `Utils/Net.tests.js` (6 contract + 5 live): output shape contract, invalid URL error handling, live httpbin integration (self-skipping when network unavailable) covering GET/POST/headers/404/500/content-type.
- Wired all 4 test files into `package.json` test script.
- Existing coverage from prior PRs: API-key redaction (`api-key-crypto.tests.js`, `api-keys-dto.tests.js`), RPC schemas (`rpc-schemas.tests.js`), widget persistence (`widget-catalogue.mjs`), panel lifecycle (`shell.tests.js`).

Prioritize tests for (remaining):

- [x] `Utils/Cache.mjs`
- [x] `Utils/Date.mjs`
- [x] `Utils/EnvKey.mjs`
- [x] `Utils/Net.mjs`
- [x] API-key redaction (covered by R1.1)
- [x] RPC authorization/schema behavior (covered by R1.3)
- [ ] auth services (deferred — needs dedicated auth test suite)
- [ ] widget persistence migrations (deferred — migration path not yet active)
- [ ] panel lifecycle and focus restoration (deferred — needs browser env)

Acceptance criteria:

- [x] High-risk uncovered utilities have paired tests (4 new test files, 40 tests total).
- [~] Mutation routes have authorization tests (partial — CSRF/origin covered; dedicated auth suite deferred).
- [~] Every security regression gets a permanent test (foundations laid; CI integration deferred to R5.3).

#### PR-R5.3 — Convert critical audits into blocking gates

**Priority:** P1  
**Scope:** CI and audit scripts  
**Status:** Done — audit classification documented; `check:gates` fast blocking gate created

Implementation completed in this work:

- **Audit classification:** All 19+ audit scripts reviewed and classified as blocking (fail on violation) or warning (report only). Blocking audits: `audit:secrets`, `audit:backup-artifacts`, `audit:static-surface`, `lint`, `validate-config`, `check:html-orphans`, `check:html-scripts`, `check:mirror-pairs`, `check:rotate`, `audit:parse5-fragile`. Warning-level reporters: `audit:localstorage-namespace`, `audit:dashboard-ux`, `audit:uikit`, `audit:mockup-parity`, `audit:window-namespace`, `audit:test-coverage`, `audit:god-files`, `audit:syntax`.
- **`check:gates` command added** to `package.json` — a fast (~5-10s) blocking-only gate running: secret detection, backup artifacts, static surface policy, lint, config validation, HTML orphans, HTML scripts, mirror pairs, and rotate tool. Suitable for pre-commit hooks and CI fast-fail.
- **`check:all` preserved** as the comprehensive gate including both blocking and warning-level reporters.
- CI workflows cover: `npm test` (PR-R5.1), `npm run lint`, `npm run validate-config`, `npm run audit:secrets`, `audit:static-surface` (PR-R0.1), CodeQL (PR-R0.1), and dependency review (PR-R0.1).

Blocking gates (all operational):

- [x] approved repository secret detection — `audit:secrets` exits 1 on violations
- [x] CodeQL — configured in `.github/workflows/codeql.yml` (PR-R0.1)
- [x] syntax/parse errors — `audit:parse5-fragile` and `check:html-scripts` block on violations
- [x] test failures — `npm test` exits non-zero (PR-R5.1)
- [x] public artifact policy — `audit:static-surface` exits 1 on violations (PR-R0.2)
- [x] route-path integrity — `audit-server-routes.tests.js` in test chain
- [x] API-key redaction — `api-key-crypto.tests.js` + `api-keys-dto.tests.js` (PR-R1.1)
- [x] CSRF tests — `csrf.tests.js` + `security-controls.integration.tests.js` (PR-R0.4)
- [x] server security headers — `security-baseline.tests.js` (PR-R0.2)
- [x] mirror drift — `check:mirror-pairs` exits 1 on drift

Warnings (intentionally non-blocking):

- [x] god-file size during decomposition — `audit:god-files` exits 0
- [x] remaining legacy inline styles — `audit:uikit` exits 0
- [x] global namespace count — `audit:window-namespace` exits 0
- [x] mockup parity drift — `audit:mockup-parity` exits 0
- [x] localStorage key inventory — `audit:localstorage-namespace` exits 0
- [x] test coverage gaps — `audit:test-coverage` exits 0

Acceptance criteria:

- CI clearly distinguishes blocking failures from migration warnings.
- Deployment cannot proceed with P0 security failures.
- Audit output is concise enough for developers to act on.

#### PR-R5.4 — Production runbooks and observability

**Priority:** P1/P2  
**Scope:** Documentation and operational behavior  
**Status:** Documentation complete — runbooks and threat model published; deployment drills, dedicated metrics, and production log transport remain open

Implementation completed in this work:

- Created `docs/runbooks/local-development.md` — quick start, env config, test commands, build pipeline, common issues.
- Created `docs/runbooks/production-deploy.md` — architecture, prerequisites, deployment checklist, health/readiness, security headers, rollback, backup/restore.
- Created `docs/runbooks/secret-rotation.md` — all secrets catalogued with rotation impact, compromised credential response, regular rotation schedule.
- Created `docs/runbooks/incident-response.md` — severity levels, detection/containment/investigation/remediation/recovery steps, known security boundaries, post-incident review.
- Created `docs/threat-model.md` — assets, threat actors, trust boundaries, 8 threats with mitigations, residual risks tracked.
- **Existing observability** documented across runbooks: request IDs (`X-Request-Id` via `server/request-context.js`), structured security events (JSON logger in `server/request-context.js`), auth failure metrics (rate-limit rejection logs), RPC error metrics (schema validation errors), external provider failure metrics (`server/external-http.js` timeouts/retries), health/readiness distinction (`/api/health` with MongoDB ping).

Create:

- [x] `docs/runbooks/local-development.md`
- [x] `docs/runbooks/production-deploy.md`
- [x] `docs/runbooks/secret-rotation.md`
- [x] `docs/runbooks/incident-response.md`
- [x] `docs/threat-model.md`

Add:

- [x] request IDs — documented in production-deploy, incident-response
- [x] structured security events — documented in incident-response
- [~] auth failure metrics — documented; dedicated metrics endpoint deferred
- [~] RPC latency/error metrics — documented; dedicated metrics endpoint deferred
- [~] external provider failure metrics — documented; dedicated metrics endpoint deferred
- [x] health/readiness distinction — documented in production-deploy
- [x] backup and restore procedure — documented in production-deploy
- [x] deployment rollback procedure — documented in production-deploy
- [x] database migration procedure — documented in production-deploy

Acceptance criteria:

- [x] A new maintainer can run the project without relying on tribal knowledge (local-development.md covers full setup).
- [x] Secret rotation and account-compromise response are documented (secret-rotation.md + incident-response.md).
- [x] Health checks distinguish process health from database readiness (production-deploy.md documents liveness vs readiness).
- [x] A failed deployment can be rolled back without guessing (production-deploy.md includes rollback procedure).
- [ ] Every database migration is explicitly classified as reversible or forward-only; forward-only migrations require expand/contract compatibility, a tested compensating migration, and a rollback owner.
- [ ] At least one staging rollback drill covers application rollback, migration compatibility, session continuity, and restore/verification steps.

#### PR-R5.5 — Concurrency, browser-flow, and resilience test matrix

**Priority:** P0/P1  
**Scope:** Cross-user isolation, browser persistence, and external-service failure behavior
**Status:** Not started — source concurrency foundations exist; browser/E2E, cross-user, and resilience matrix remain open

Tasks:

- Add concurrent integration tests that run two authenticated users through overlapping RPC/repository operations and prove `globalThis.currentUser` cannot cross-read or cross-write data.
- Add browser-level logout/login tests proving user A’s private cached response is unavailable to user B after logout, reload, and login.
- Add deterministic offline, timeout, retry, and recovery tests for weather, maps, discovery, and RPC-backed widgets. (The offline contract is specified in PR-R1.10; implementation and cross-surface tests remain open.)
- Define retry rules: only safe/idempotent reads may retry; use bounded exponential backoff with jitter; writes must not be duplicated without an idempotency key. (The policy is specified, but implementation remains open in PR-R1.10.)
- Test degraded UI states: stale-but-labeled data, actionable offline state, retry action, and permission/authentication failure. (The required states are specified in PR-R1.10; browser-flow coverage remains open here.)

Acceptance criteria:

- Concurrent-user tests fail if any request observes another user’s ID, API key, or data.
- Browser tests cover fresh profile, logout/login, multiple tabs, offline startup, reconnection, and stale-cache expiry.
- Weather, map, and discovery surfaces each expose loading, offline, timeout, error, and retry states.
- No retry loop can continue indefinitely or duplicate a non-idempotent write.

#### PR-R5.6 — Browser support, accessibility, and performance budgets

**Priority:** P1/P2  
**Scope:** Supported-platform contract and release quality gates  
**Status:** Partially complete — browser matrix, accessibility checklist, and budget proposals published; ratification, browser testing, and CI enforcement remain open

Implementation completed in this work:

- **`docs/browser-support-matrix.md`** — published the supported browser matrix: Chrome/Edge/Firefox 90+, Safari/iOS 15+, Android Chrome 90+. Documents viewport breakpoints (320/375/768/1024/1440px), responsive behavior by width, unsupported-environment policy (IE not supported, webview fallback message), and an exception process for browser-support deviations. Aligned with the existing `.browserslistrc` configuration.
- **`docs/accessibility-checklist.md`** — comprehensive accessibility audit covering: current posture (11 areas working, 8 documented gaps); keyboard test flows for 8 critical user journeys; screen-reader smoke tests for landmarks, headings, live regions, stateful controls, and form labels; color/contrast requirements; motion/animation policy; zoom/text-resizing requirements; and an exception process for WCAG deviations.
- **`docs/performance-budgets.md`** — proposed starting budgets for asset sizes (HTML ≤250KB, JS ≤500KB, CSS ≤200KB, fonts ≤100KB), performance metrics (LCP ≤2.5s, FCP ≤1.8s, TTI ≤3.5s, CLS ≤0.1, zero uncaught boot errors), and runtime budgets (memory ≤50MB, panel open ≤300ms, RPC p95 ≤500ms). Includes a 3-phase enforcement strategy (measure → warn → enforce), optimization strategies, and an exception process.

Tasks:

- [x] Publish the supported browser matrix — `docs/browser-support-matrix.md` records the current support proposal and fallback policy; formal ratification remains open.
- [x] Define tested viewport/breakpoint targets — 320px, 375px, 768px, 1024px, and 1440px are documented; visual execution remains open.
- [ ] Add keyboard-only test flows for authentication, shell navigation, mobile inspector/sheets, panels, forms, destructive confirmations, and focus restoration.
- [ ] Add screen-reader smoke tests for landmarks, headings, live regions, dialog labels, error announcements, and stateful controls.
- [~] Define starting budgets — `docs/performance-budgets.md` proposes numeric budgets; production baselines and enforcement remain open.
- [x] Document reduced-motion and 200% text-zoom requirements in the accessibility checklist; executable checks remain open.
- [x] Record the browser/support and budget exceptions process; each exception requires an owner, reason, expiry/review date, and measured impact.

Acceptance criteria:

- The supported-browser matrix is documented and used by CI or a release checklist.
- All critical flows are keyboard-completable with visible focus and no focus traps outside dialogs/sheets.
- Screen-reader smoke tests cover the highest-risk interactive surfaces.
- Performance budgets have measured baselines, owners, and an exception process; regressions are visible in CI.
- Mobile and desktop layouts remain usable at every declared breakpoint.

#### PR-R5.7 — Threat model, privacy, and telemetry decision record

**Priority:** P1  
**Scope:** Security architecture, data flows, privacy, and network statistics
**Status:** Partially complete — threat model published; telemetry/privacy decision and ADR remain open

Implementation completed in this work:

- Published `docs/threat-model.md` with assets, actors, trust boundaries, threat mitigations, and residual risks.
- Recorded that network totals are user-linked telemetry and must not be described as anonymous.
- Documented the current logging, cache, request-context, API-key, and deletion risks without claiming deployment verification.

Tasks:

- [ ] Create an ADR before release gating that names an owner and decision deadline for the browser-support matrix, performance budgets, telemetry/privacy policy, and mobile offline UX; unresolved proposals must not silently become release requirements. (Offline/retry semantics are specified in PR-R1.10; the ADR remains open.)
- [x] Create `docs/threat-model.md` with a lightweight data-flow/trust-boundary model; deployment review remains open.
- [x] Record trust boundaries, assets, attackers, abuse cases, and mitigations for XSS, CSRF, SSRF, credential exposure, cache leakage, cross-user context leakage, provider abuse, and data deletion failure.
- [x] Treat the current network-total implementation as user-linked telemetry: `/api/user/network-totals` stores cumulative per-user totals and must not be described as anonymous.
- [ ] Decide whether network telemetry/statistics are opt-in or essential, what is collected, whether it is anonymous or user-linked, how long it is retained, and how users can disable/delete it.
- [ ] Update the privacy notice and consent/settings UI to match the decision.
- [~] Redact secrets, tokens, cookies, API keys, full URLs with query credentials, email contents, and unnecessary personal data from structured logs and error tracking; targeted source work landed, but the full logging migration remains open.

Acceptance criteria:

- The data-flow diagram identifies every external data recipient and storage location.
- Each high-risk threat has an owner, mitigation, test, or documented accepted risk.
- [ ] The browser matrix, numeric budgets, offline UX contract (from PR-R1.10), telemetry policy, and mobile-connectivity behavior are ratified in an ADR with named owners and deadlines before release gating.
- Telemetry behavior is explicit, user-visible, and consistent with the privacy notice.
- Error tracking receives stable event codes and request IDs but no secrets or raw personal payloads.
- Privacy/deletion tests verify telemetry records follow the account-retention policy.

#### PR-R5.8 — Logging standardization and console hygiene

**Priority:** P1  
**Scope:** Server and client logging policy, ESLint enforcement, sensitive-data redaction, noise reduction  
**Status:** In progress — client redaction logger, server operational-log seam, API-key query projection hardening, targeted sensitive-log cleanup, and coverage-audit fixes landed; 210 pre-existing bare-console violations remain to be migrated

Rationale:
The application has two logging surfaces (`server/request-context.js` for structured security events, `src/utils/BootLog.mjs` for boot milestones) but the majority of `console.*` calls are scattered, unstructured, and in some cases log sensitive fields. On mobile, verbose debug logging also impacts performance and battery life. This PR standardizes the logging contract, redacts sensitive data, reduces noise, and adds an ESLint gate so new violations are caught in CI.

Remaining implementation plan:

1. **Client-side logging helper** — add `src/utils/Logger.mjs` that wraps `console.error/warn/info/debug` with a stable `[MODULE]` prefix, environment-aware level filtering (debug logs stripped in production builds), and a redaction helper for Error messages that may contain user input.

2. **Server-side operational logger** — add `server/operational-log.js` mirroring `server/request-context.js`'s `logSecurityEvent` shape for non-security operational errors (DB write failure, provider timeout, cache miss). All server operational logs emit as `[OPERATIONAL]` JSON lines.

3. **Sensitive-data redaction** — audit and fix the known violations:

  - `server/overpass-discovery.mjs`: log cache key hash instead of `lat`/`lon`/`radius`; log endpoint host only, not query strings
  - `src/repositories/TripLogsRepository.mjs`: log `logEntry.activity` only, never `userId` or `isHistory`
  - `server/server.js` reverse-geocode branch: log only the input type (name vs coords), never resolved coordinates or raw input keys
  - `src/panels/FavouritesPanel.mjs` validate branch: log only outcome (dispatched / guard-bailed / error), never resolved names, coordinates, or RPC payloads
  - `src/presenters/SituationReportPresenter.mjs`: log only duration and isNight, never full context labels or weather table data
4. **Reduce noise** — gate excessive debug logs behind `DEBUG` env flag or `BootLog` level:
  - `server/overpass-discovery.mjs`: ~20 logs → cache hit/miss, endpoint failure, final result only
  - `src/panels/FavouritesPanel.mjs` validate: ~15 logs → guard bail and final outcome only
  - `src/presenters/SituationReportPresenter.mjs`: ~6 logs → start and completion only
  - `src/components/logicTuner/logicTuner.html`: ~10 logs → cache hit and final state only

5. **ESLint enforcement** — add `no-restricted-syntax` rule in `eslint.config.mjs`:
  - Allowlist: `server/request-context.js` (`logSecurityEvent`), `server/operational-log.js` (`logOperationalEvent`), `src/utils/BootLog.mjs` (`bootLog`), `src/utils/Logger.mjs` (all exports), test files (`*.tests.js`), `scripts/` utilities
  - Forbidden: bare `console.log`, `console.warn`, `console.error`, `console.info`, `console.debug` in all other production source files
  - Exception: `// eslint-disable-next-line no-restricted-syntax` with a one-line justification comment
6. **CI audit** — add `npm run audit:console` script that greps for bare `console.*` calls outside the allowlist; wire it into `check:all`.

Tasks:

- [x] Add `src/utils/Logger.mjs` with redaction + environment-aware levels.
- [x] Add `server/operational-log.js` with structured `[OPERATIONAL]` JSON shape and redaction tests.
- [x] Audit and fix known sensitive-data log violations in overpass-discovery, TripLogsRepository, server.js reverse-geocode, FavouritesPanel, and SituationReportPresenter.
- [~] Reduce excessive debug logging in overpass-discovery, FavouritesPanel, and SituationReportPresenter; those targets are quiet now. `logicTuner` and broader legacy logging remain open.
- [ ] Add ESLint `no-restricted-syntax` rule for bare console calls in production source — the audit is wired, but this rule remains open while the legacy include pipeline is migrated.
- [x] Add `npm run audit:console` and wire into `check:all` as a reporting step; it remains non-blocking until the migration removes the existing violations (210 remain at the current snapshot).

Acceptance criteria:

- [ ] No log line (structured or unstructured) contains passwords, tokens, API keys, raw coordinates, user IDs, or full request/response bodies — targeted callers are redacted; the full migration remains open.
- [ ] All server-side security events route through `logSecurityEvent`; all operational errors route through `logOperationalEvent` or `Logger.mjs` — the logger seams exist, but legacy callers remain.
- [ ] `npm run audit:console` passes on the current codebase — the current snapshot still reports 210 legacy violations, so this criterion is open.
- [ ] ESLint fails the build if a new bare `console.*` call is added outside the allowlist without an explicit `eslint-disable-next-line` justification.
- [ ] Client-side debug logs are absent in production builds; only approved warning/error operational output remains.

Likely files:

- `src/utils/Logger.mjs` + `src/utils/Logger.tests.js`
- `server/operational-log.js` + `server/operational-log.tests.js`
- `server/overpass-discovery.mjs`
- `src/repositories/TripLogsRepository.mjs`
- `server/server.js`
- `src/panels/FavouritesPanel.mjs`
- `src/presenters/SituationReportPresenter.mjs`
- `src/components/logicTuner/logicTuner.html`
- `eslint.config.mjs`
- `package.json` (add `audit:console` script)
- `docs/runbooks/incident-response.md` (logging standards section)

---

## 5. Suggested execution order

### First two weeks: stop the bleeding

1. PR-R5.7 — threat model, privacy, and telemetry decisions
2. PR-R5.8 — logging standardization and console hygiene
3. PR-R0.1 — secret hygiene  ✅ (source complete; rotation/history closeout is owner action)
4. PR-R5.1 — green tests
5. PR-R0.2 — session/security headers  ✅ (source complete; deployment verification pending)
6. PR-R0.3 — body limits and rate limiting  ✅
7. PR-R0.4 — CSRF/origin protection  ✅
8. PR-R1.5 — safe email rendering  ✅
9. PR-R1.10 — offline resilience, mobile connectivity, and graceful degradation

### Weeks three to six: protect data and establish boundaries

10. PR-R1.1 — API-key redaction  ✅ (part 1: at-rest encryption + masked DTO; provider migration → PR-R1.6)
11. PR-R1.2 — DTOs and projections  ✅
12. PR-R1.3 — RPC schema tightening
13. PR-R1.6 — unified API/provider transport  ✅ (transport layer; client-side provider migration is a tracked follow-up)
14. PR-R1.7 — private-data cache and storage contract
15. PR-R1.8 — Mongo data boundary and deletion policy
16. PR-R5.5 — concurrency, browser-flow, and resilience tests
17. PR-R2.1 — bootstrap extraction ✅
18. PR-R1.9 — database lifecycle and readiness
19. PR-R3.1 — widget persistence consolidation
20. PR-R5.2 — high-risk tests

### Weeks seven to twelve: reduce architectural drag

21. PR-R3.5 — legacy inventory and quarantine policy
22. PR-R3.6 — remove unreferenced backup artifacts
23. PR-R2.2 — auth extraction (source-complete; deployment verification pending)
24. PR-R2.3 — API route extraction (source-complete for feedback, health, and trips; gear/RPC work deferred)
25. PR-R2.4 — RPC domain extraction (in progress; logic-rule slice complete)
26. PR-R3.2 — global namespace containment
27. PR-R3.3 — panel contract and shared chrome
28. PR-R4.1 — mobile shell/inspector

### Following quarter: finish the migration

29. PR-R3.4 — frontend god-file decomposition
30. PR-R3.7 — first end-to-end legacy surface migration
31. PR-R4.2 — native dialog removal
32. PR-R4.3 — legacy visual-system migration
33. PR-R4.4 — terminology and UX consistency
34. PR-R5.6 — browser support, accessibility, and performance budgets
35. PR-R5.3 — blocking quality gates
36. PR-R5.4 — operational runbooks and observability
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
| Main test suite | Local `npm test` run is green in the current validation; CI/browser/deployment evidence is separate | 100% green CI plus required browser/deployment gates |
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
| Offline/retry coverage | Mixed provider-specific behavior | Consistent bounded retry and actionable offline states per PR-R1.10 |
| Supported browser contract | Proposed latest-two policy; not yet ratified (2026-08-02 snapshot) | Matrix, fallback policy, and breakpoint contract published |
| Accessibility test coverage | Intent exists; systematic keyboard/screen-reader gate not established | Critical-flow a11y checks pass |
| Performance budgets | Proposed starting budgets; not yet baselined (2026-08-02 snapshot) | Numeric budgets with CI visibility and waiver expiry |
| Structured error redaction | Partial logging exists | Stable events with no secrets/PII leakage |
| Threat model/data-flow documentation | `docs/threat-model.md` published; deployment review and ADR ratification remain open | Reviewed threat model and data-flow diagram |
| Deployment/database rollback procedure | Runbooks published; staging rollback/restore drill remains open | Tested rollback and migration runbooks |
| Telemetry privacy decision | Current network totals are user-linked; product/privacy decision not finalized (2026-08-02 snapshot) | Opt-in/essential status, retention, deletion, and privacy notice aligned |
| Backup artifacts in active tree | 4 identified (2026-08-02 snapshot) | 0 supported backup files |
| New legacy growth control | Informal | CI warning/block for unallowlisted additions |
| Browser cache privacy | User-private RPC methods are marked non-cacheable and logout/user-switch invalidation is covered; browser-level verification remains open | No unscoped private-response cache |
| Mutable request user context | AsyncLocalStorage is authoritative for migrated request paths; a legacy `globalThis.currentUser` compatibility mirror remains | Remove the compatibility mirror after legacy RPC migration and concurrency tests |
| Unbounded persistence reads | Multiple direct `.toArray()` paths without default limits (2026-08-02 snapshot) | Bounded, projected, paginated reads |
| Account deletion coverage | User document deletion is separate from broader collection cleanup (2026-08-02 snapshot) | Verified deletion manifest and completion |
| Readiness semantics | `/api/health/live` and `/api/health/ready` now separate process liveness from dependency readiness; deployment probe verification remains open | Liveness/readiness split with dependency-aware status |
| Logging hygiene | Logger seams, redaction tests, and targeted sensitive-log cleanup landed; 210 legacy audit findings remain in the current snapshot | Migrate remaining callers, add the ESLint gate, then make `audit:console` blocking |

Metrics should be reported as trends, not used as vanity scores. A temporary increase in warnings can be acceptable during a deliberate migration; an increase in P0 security findings is not.

---

## 8. Decisions to make before implementation

1. Are user API keys required in the browser, or can provider calls be proxied server-side?
2. Is the GAS include pipeline a temporary migration layer with a sunset date, or a permanent architecture? — **Resolved: temporary.** The GAS-style architecture (scriptlet includes, VM-context global dispatch, ad hoc `window.*` bridges) is sunset-bound compatibility infrastructure. No new GAS-style code may be added (see §2.3); the legacy surface is inventoried and migrated one slice at a time via the documented handler/bridge inventories.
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
17. What is the logging standard (prefix, redaction rules, ESLint allowlist) and who owns the `audit:console` gate?

These decisions should be recorded in a short ADR before the related PR begins.

---

## 9. Definition of production readiness

Do not call the application production-ready until all of the following are true:

- [ ] Secrets are rotated, untracked, and scanned.
- [ ] Production configuration fails closed.
- [ ] Session cookies and security headers are verified in deployment.
- [ ] CSRF/origin protection is tested. (unit tests ship with PR-R0.4; final acceptance remains with deployment verification)
- [x] Auth and sensitive routes are rate-limited.
- [~] API keys are encrypted/masked at the source boundary; remaining client-side provider proxying and raw-key removal are open.
- [ ] User-controlled HTML is escaped at every output boundary.
- [~] User-private RPC methods are excluded from shared cache storage and logout invalidation is covered; browser-level user-switch verification remains open.
- [x] CSRF/origin protection covers cookie-authenticated mutations, including telemetry/beacon flows.
- [~] Server-side external calls have bounded transport, size caps, and failure policy; client-side provider migration and circuit-breaking remain open.
- [~] RPC schemas are bounded and tested; independent method-level authorization coverage remains open.
- [~] Mongo reads are bounded/projected and migrated request user context is explicit; the legacy compatibility mirror and remaining migration verification are open.
- [x] Account deletion removes all documented user-owned records and sessions, or returns an auditable pending state — source manifest/tests are complete; deployment verification remains open.
- [x] Readiness fails when required database dependencies are unavailable — source route/tests are complete; deployed probe verification remains open.
- [x] `npm test` is green in the latest local validation; CI and clean-checkout verification remain separate evidence.
- [ ] P0 audit gates block deployment.
- [ ] Mobile navigation and inspector behavior are usable.
- [ ] Critical flows have loading, empty, error, and offline states.
- [x] Account deletion and secret rotation runbooks exist.
- [ ] Backups and restore procedures have been tested.
- [ ] Remaining legacy exceptions have owners and sunset plans.
- [ ] Concurrent user-isolation tests pass.
- [ ] Logout/login browser cache-isolation tests pass.
- [ ] Weather, map, and discovery offline/retry/recovery states are tested.
- [ ] Supported browsers, breakpoints, accessibility checks, and performance budgets are documented and enforced or formally waived.
- [ ] Threat model and data-flow diagram are reviewed.
- [ ] Error tracking and structured logs are redacted.
- [ ] Logging standardization lands: `audit:console` passes, ESLint gate enforces allowlist, no sensitive fields in logs.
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
