# Architecture, Security & Legacy Audit

_Last updated: 2026-08-24_

## 1. Current state

The Trip Dialed codebase is in a healthy but incomplete transition. The high-value security controls are in place and several migration seams are closed:

- **DONE — PR-A2:** executable legacy manifest + source-to-generated mapping validation.
- **DONE — PR-A3:** raw API-key provider boundary (browser only ever receives masked status DTO).
- **DONE — PR-A4:** server `currentUser` mirror retired; identity flows through AsyncLocalStorage only.
- **DONE — PR-A8:** legacy RPC inventory burn-down **COMPLETE (43 → 0)**. All 43 legacy-bridged RPCs migrated to domain handlers; `server/rpc/legacy.js` (the VM-context inventory) and the orphaned `server/rpc/rpc-methods.mjs` are **deleted**. The RPC transport now dispatches exclusively through domain handlers (`logic-rules`, `gear-items`, `crew`, `favourites`, `trip-state`, `gear-logic`, `astro`, `location`, `weather`, `render`, `journal`, `user`, `misc`).
- **DONE — PR-A10 (slice 1):** `index-shell.html` include graph documented and proven acyclic (194 files / 196 edges / 0 cycles) with a regression gate.
- **DONE — PR-A11:** output-boundary/XSS audit (5 sink surfaces hardened; blocking gates in `npm test`).
- **DONE — PR-A14:** widget↔plugin ownership contract + gallery visibility guard.
- **DONE — PR-A7:** map convergence complete — `mapLeaflet.openMap` is the deep entrypoint; the `globalOpenMapView` deprecated alias is removed (task 5 done) and enforced by the `audit:map-entrypoint` regression gate (wired into `check:all`/`check:gates`).
- **DONE — PR-A6 (partial):** legacy result-view renderer retired; a small `NavigationController` mode-neutral Environment compatibility adapter remains by design (see §6).
- **IN TREE — PR-A12 slice 1:** Playwright wired, `e2e/harness.mjs` authenticated-shell contract fixture, 9 real-browser smoke specs (desktop + mobile), `npm run test:e2e`, CI job. See §6.
- **IN TREE — PR-A13 (bulk):** mobile shell hardening — rail → bottom tab bar at ≤480px, safe-area insets, 44px touch targets, 320/375px handling in `src/styles/styles/_mobile-shell.css` + `Shell.html`/`Rail.html`; verified by the new mobile E2E specs. See §6.

Remaining open work: **PR-A5, PR-A6 (finish adapter), PR-A10 (deeper), PR-A12 (deeper slices), PR-A13 (visual QA + polish)**. **PR-A12 slice 1** and **PR-A13 (bulk)** are in the tree (uncommitted, 2026-08-24). **PR-A9 (request-time template retire) is skipped** for the current scope.

## 2. Current architecture

### 2.1 Server

Layered direction is real:

```text
server/bootstrap/      configuration, database, middleware, Vite dev integration
server/auth/           auth routes, service, schemas, Passport/OAuth
server/api/            health, feedback, trips routes/services
server/rpc/            domain handlers + explicitly inventoried legacy handler
server/legacy/         guarded template evaluator and include helpers
```

`server/server.js` is still ~3,350 lines and owns composition, compatibility-context setup, legacy script loading, RPC transport integration, and legacy handler wiring. The next server refactor should extract one deep module at a time around real seams (startup, legacy compatibility loading, RPC transport, provider credential access) — not a blind file split.

RPC dispatch: `/api/rpc` owns allowlist, schema validation, auth, and error mapping. Domain handlers in `server/rpc/` (`logic-rules`, `gear-items`, `crew`, `favourites`, `trip-state`, `gear-logic`, `astro`, `location`, `weather`, `render`, `journal`, `user`, `misc`) are pure functions over `(args, userId, db)` (or injected service accessors). **The legacy `context[method]` bridge is retired** — every allowlisted method is claimed by exactly one domain handler (gate: `server/rpc/legacy.tests.js` asserts full coverage and that `server/rpc/legacy.js` stays deleted).

Per-request identity: `server/user-context.js` (`runWithUser`/`getCurrentUser`, AsyncLocalStorage) is authoritative; `Utils/UserContext.mjs` is the bridge-only browser accessor. The whole path is stated once — `req.user` (session) → `/api/rpc` builds `currentUser` → `runWithUser()` binds the store → `getCurrentUser()` → `globalThis.__tdGetCurrentUser` → `Utils/UserContext.mjs` — and `scripts/audit-current-user-mirror.tests.js` keeps it the ONLY one: no `globalThis.currentUser`/`context.currentUser`/`window.currentUser` writes anywhere; exactly ONE `AsyncLocalStorage` store, constructed and bound by its owner alone; and a CLOSED identity vocabulary — any write of an identity-shaped global (`currentUser*`, `*userIdentity*`, `__current*`, `*getCurrentUser*`) must be one of the two sanctioned seams (the ALS bridge installer, and `window.__userIdentity` from `/api/auth/check`, which is browser UI identity and NOT a request identity) or the gate fails. `window.currentUserTier` — a write-only tier mirror with no readers — was removed under that rule.

### 2.2 Browser shell and views

The current shell is the intended direction:

- `src/views/index-shell.html` is the build entry point.
- `src/shell/chrome/Shell.html` defines shell structure; `src/shell/registry.mjs`, `InspectorSlot.mjs`, `AppEventBus.mjs`, `TripDialedBridge.mjs` provide the shell contract.
 - `DashboardView.mjs`, `ActiveTripView.mjs` are modern orchestration targets. `TripDesignerView.mjs` was decomposed in Aug 2026 into `js/views/trip-designer/` ESM modules.
- `src/panels/` and `src/views/widgets/` provide the current panel/widget direction.

`index-shell.html` still inlines a large dependency graph through classic and module-block includes, creating include-order and global-state coupling. The window-namespace audit contains growth but the surface remains large.

### 2.3 Build and generated output

Source-of-truth rule: edit `src/`, `js/`, `server/`, `fixtures/`, `scripts/`; regenerate `public/` via Vite/build scripts; never manually patch `public/`. `server/build-legacy-pipeline.js` resolves GAS-style includes, emits fragments, strips ESM keywords for compatibility scripts, and mirrors files. Legitimate today, but should have a measured retirement condition rather than becoming permanent application logic.

## 3. Security assessment

### 3.1 In good shape

- Production environment validation fails closed for required secrets.
- Session security has explicit cookie options and a persistent-store direction.
- CSRF: session-bound synchronizer token + origin/referer checks.
- Rate limits cover auth and expensive operations.
- External HTTP: bounded timeouts, size limits, controlled idempotent retries.
- API keys encrypted at rest, masked in DTOs; secret fields excluded from normal projections.
- RPC schemas bounded and explicit; account deletion represented by a manifest + verification helpers.
- Logs have approved redaction seams; static serving and secret audits pass.
- Output-boundary escaping is a blocking gate (PR-A11), not only a written rule.

### 3.2 `window.currentPluginsApiKeys` — RESOLVED (PR-A3)

No remaining writers or consumers; browser receives masked status only; provider calls run through server-owned `/api/providers/*` adapters. Gate: `scripts/audit-api-key-boundary.tests.js`.

### 3.3 `globalThis.currentUser` server mirror — RESOLVED (PR-A4)

No server request path writes `currentUser`. **Minor residual:** a few classic include-pipeline panels still *read* `window.currentUser` as a fallback when `window.__userIdentity` is absent (`src/shell/chrome/ChromeMounts.mjs`, `src/panels/CrewPanel.mjs`, `src/panels/ProfilePanel.mjs`). Reads, not writers — they pass the audit gate. Target: migrate those reads to `window.__userIdentity` only.

### 3.4 Legacy template evaluation (VM)

`server/legacy/render-template.mjs` is an intentionally guarded compatibility module (not unrestricted `eval`) with tests. It remains a dynamic template execution seam used by server-rendered pages including `DialogSavedLocation`, Astro, and Lunar dialogs. Posture: trusted build/template inputs only, no request-controlled expressions, deny-list + parser tests retained, usage measured, request-time consumers migrated away, module deleted only after final template routes disappear.

### 3.5 Legacy RPC bridge — RETIRED (PR-A8 complete)

The VM-context bridge (`context[method]` dispatch) is **gone**. All 43 formerly-bridged methods now run through domain handlers with explicit `(args, userId, deps)` boundaries. `server/rpc/legacy.js` and `server/rpc/rpc-methods.mjs` are deleted; the transport's fail-closed 500 for an unclaimed allowlisted method is the only remaining path. `server/rpc/legacy.tests.js` is now a coverage gate (full allowlist ÷ domain-claim parity + a guard that the bridge file stays deleted).

### 3.6 HTML and browser output

Legacy inline HTML/JS, `srcdoc`/iframe patterns, and event-handler strings mean output review stays important. Passing parse/orphan checks is not XSS proof. High-risk areas: `innerHTML` from user-controlled names/descriptions/locations/gear; inline `onclick`/`onkeydown` with interpolated values; `srcdoc`/iframe saved-location/map content; external URLs; map popups and shared cards.

## 4. GAS-style and legacy assessment (concise)

- **GAS-style includes are still active** in `index-shell.html` and several components. `scripts/audit-gas-style.mjs` tracks counts against `scripts/gas-style-baseline.json`; the gate fails when a count grows or a new file introduces them. The include pipeline is sunset-bound — no new GAS-style code may be added.
- **Window namespace is contained.** `scripts/audit-window-namespace.mjs` + `scripts/window-namespace-repo-baseline.json` cap the growth. Sanctioned bridges: `window.ConnectionMonitor`, `window.GearTaxonomy`, `window.GearKit` (AGENTS.md §8). No new service window bridge may be added.
- **`server/legacy/` is active** (guarded compatibility), not yet removable.
- **VM usage in tests** (`server/legacy/template-strip-helpers.mjs`, `render-template.mjs`) is evaluated but not executed — acceptable for tests.

## 5. Removal analysis (rule + relevant surface)

**Rule:** never delete a legacy file/route/fragment whose callers have not reached zero and whose generated-output mapping is not verified. Migrate first, measure caller count to zero, then delete. Verify via `scripts/audit-html-orphans.mjs` (include targets) and `scripts/check-index-shell-graph.mjs` (acyclic include graph).

**`DialogSavedLocation` (blocks PR-A5):** `src/views/DialogSavedLocation.html` is still live — it renders saved/favourite locations (server-rendered via `SavedLocationsPresenter.mjs`). Its map buttons were decoupled from the legacy `globalOpenMapView` alias, which is now removed (PR-A7 task 5 done). The remaining migration is to move the dialog into the modern panel/modal flow (or explicitly retire it as a product decision). It is the single largest remaining coupled legacy surface.

## 6. Remaining PRs to tackle

### PR-A5 — DialogSavedLocation migration _(P1, high risk, open)_

Scope: `DialogSavedLocation`, `savedLocationView`, `SavedLocationsPresenter`, `LocationCoordinator`, `MapPanel`, RPC schemas.
Tasks: define saved-location module interface + view model; move location state/validation behind `LocationCoordinator`; replace iframe/cross-window map calls with a narrow map adapter; add browser tests (load/select/save/delete/map-open/malformed/cross-user); remove `savedLocationView.js` include sites only after caller count is zero; delete the dialog after generated-output mapping confirms no stale copy. **Exit:** saved locations work with no server request-time template dependency.

### PR-A6 — Retire remaining legacy result-view orchestration _(P1, medium, partial — adapter intentionally retained)_

Renderers retired and callers migrated to `globalEnterTripMode()` (landed 2026-08-06). The remaining `NavigationController` mode-neutral Environment compatibility adapter is **intentionally retained**: Environment navigation is also reachable from dashboard contexts, so deleting the fallback would break non-shell deployments. Tracked as a product decision, not a code task. `audit:html-orphans` remains the reintroduction barrier.

### PR-A7 — Map convergence _(P1, high — DONE)_

`mapLeaflet.openMap` owns the entrypoint; the `globalOpenMapView` alias is removed (task 5 done 2026-08-24); `DialogSavedLocation`/`savedLocationView` re-pointed to `MapService.open`; enforced by the `audit:map-entrypoint` gate. **Exit met:** one map module owns map lifecycle; no accidental global entrypoint remains.

### PR-A10 — Reduce `index-shell.html` runtime assembly _(P1, medium, slice 1 done; deeper deferred)_

Slice 1 done (graph doc + acyclic regression gate). Remaining: move subsystems one at a time to real ESM imports; replace include-order reliance with explicit boot contracts; reduce classic scripts and module-block includes; lower the GAS/classic baseline after each slice. **Exit:** `index-shell.html` is a thin entry composition module, not the runtime linker.

### **PR-A12 — Browser/E2E release gate _(P1, medium, slice 1 + 2 done; more open)_**

Slices 1–2 done (2026-08-24): Playwright wired (`@playwright/test` dev dep, `playwright.config.mjs`, `e2e/`), a minimal authenticated-stub harness (`e2e/harness.mjs` — serves the built `public/` with real auth/CSRF/preferences contract, no Mongo), real-browser smoke specs (`shell.spec.mjs`, `mobile.spec.mjs`), `npm run test:e2e`, and a CI job (`ci.yml` → e2e) that builds + installs Chromium + runs the suite. Slice 2 added `network.spec.mjs`: offline short-circuit (ConnectionMonitor → OFFLINE), CSRF token + non-HttpOnly cookie mirror, and `/api/auth/check` → `window.__userIdentity` (with no secrets in the DTO). 12 tests green on desktop + mobile projects. The harness is a shell-contract fixture, not a backend substitute — slices that need real RPC/database behavior must extend it deliberately (or boot the real server against a test DB). Remaining: login/logout isolation, cross-user cache isolation, file-import, real-topology CSRF/cookie assertions.

### PR-A13 — Complete mobile shell before Capacitor store work _(P2, medium, largely done — visual QA + remaining polish open)_

Landed in the tree (uncommitted): bottom-tab-bar rail at ≤480px (Shell.html grid reflow + rail neutralization of desktop sidebar states), safe-area insets (top/bottom/notch), 44px touch targets on shell chrome + rail tabs, 320/375px handling, reduced-motion. E2E now verifies the ≤480px reflow, no horizontal overflow at 375px, and the 44px tab floor in a real browser (mobile project). Remaining: tablet 768–481px behavior review, landscape, offline/error/retry surfaces, back-button/focus polish, then re-audit against `docs/mobile-app-plan.md` Phase 1 exit criteria.

### PR-A9 — Retire request-time template evaluation _(P1, high) — SKIPPED for current scope_

Deferred by explicit scope decision (chose A10 + A7). Tracked for later: separate build-time include resolution from request-time rendering; migrate `DialogSavedLocation`/Astro/Lunar pages; require trusted-template-input tests; delete evaluator at zero usage.

## 7. Performance status (current)

From the 2026-08-23 client/server static analysis. **Done (2026-08-24):** gate `new Error().stack` behind a runtime flag (P0); `_pending` timeout/eviction in `cached-rpc.mjs` (P0); store `on()` unsubscribe handles and call in `globalUnmount*View()` (P1); remove `opts.onclick` from `BaseWidget.container` (P1); gate `response.clone().arrayBuffer()` behind a 1 MiB `Content-Length` threshold (P2); sort-based `AppCache` eviction (P3); `WeakMap`/cleanup-adjacent lifecycle fixes; debounce `AppCache` writes (50ms); remove legacy `td_widget_placement` key on boot + optimize visibility version write (P3); `ActiveTripView`/`DashboardView` listener cleanup.

**Open:** finish `document.addEventListener` → `removeEventListener` audit across remaining widgets (P1, partial); tie `SetLocationPanel` poll lifetime to DOM node, not consumer `stop()` (P2); migrate subscriber registries to `WeakMap` (P3).

## 8. Recommended order

```text
✅ PR-A1   stale include + TripMainView classification (done 2026-08-05)
✅ PR-A2   legacy manifest + source-to-generated mapping (done 2026-08-24)
✅ PR-A3   raw API-key provider boundary (done)
✅ PR-A4   remove server currentUser writer (done)
✅ PR-A11  output-boundary/XSS audit (done)
→ PR-A5   DialogSavedLocation migration
✅ PR-A7   map convergence (done — alias removed, gate added)
🚧 PR-A6   retire legacy result-view orchestration (adapter intentionally retained)
✅ PR-A8   legacy RPC burn-down (COMPLETE — 43 → 0; bridge deleted, pure domain handlers)
⏸ PR-A9   request-time template retirement (skipped for scope)
🚧 PR-A10  index-shell/GAS reduction (deeper slices deferred)
🚧 PR-A12  browser/E2E release gate (slices 1–2 done: harness + 12 specs incl. offline/CSRF + CI; more open)
🚧 PR-A13  mobile shell hardening (bottom-bar/safe-area/44px landed; visual QA + tablet/landscape/offline open)
✅ PR-A14  widget↔plugin ownership + gallery guard (done)
```

Front-load security/correctness, remove the largest coupled legacy surfaces (A5), then reduce build/runtime compatibility (A10).

## 9. Definition of “good enough”

Migration-complete when:

- no raw provider credentials exposed through broad browser globals;
- AsyncLocalStorage is the only server request identity source;
- every legacy RPC item migrated or explicitly retired;
- no request-time dynamic template evaluator remains;
- the legacy manifest has no unverified active entries;
- GAS includes / classic scripts are zero or limited to documented build infra with a finite retirement plan;
- `index-shell.html` no longer provides accidental runtime dependency ordering;
- `window.*` globals limited to a small documented compatibility surface;
- `DialogSavedLocation`, `MapView`, `AllGearManager`, and old dialogs are deleted or bounded adapters;
- output-boundary security checks are blocking;
- browser/E2E tests cover auth, storage isolation, CSRF, offline/reconnect, critical mobile flows;
- deployment/rollback/signing/production config verified.

## 10. References

- `AGENTS.md`
- `e2e/harness.mjs`, `e2e/shell.spec.mjs`, `e2e/mobile.spec.mjs`, `playwright.config.mjs` (PR-A12 slice 1)
- `src/styles/styles/_mobile-shell.css`, `src/shell/chrome/Shell.html`, `src/shell/chrome/Rail.html` (PR-A13)
- `docs/legacy-manifest.json`
- `docs/runbooks/release-blocker-checklist.md`
- `docs/threat-model.md`
- `docs/god-file-decomposition-plan.md`
- `docs/mobile-shell-audit.md`
- `src/views/index-shell.html`, `src/views/DialogSavedLocation.html`, `src/components/MapView.html`, `DEPRECATED/src/legacy/*`, `DEPRECATED/README.md` (which of those legacy sources are still served)
- `server/server.js`, `server/rpc/` (13 domain handlers), `server/legacy/render-template.mjs`
- `scripts/audit-gas-style.mjs`, `scripts/audit-window-namespace.mjs`, `scripts/audit-html-orphans.mjs`, `scripts/check-index-shell-graph.mjs`, `scripts/audit-map-entrypoint.mjs`
## 11. Weather data sources — surface × seam × re-render trigger (2026-09)

**Purpose:** one map of every browser weather surface, the seam it reads,
and what makes it re-render — so a change can never silently fork a second
data path (the root cause of the 2026-09 mock-vs-live bug cluster: AT/dash
showed ~20° mock while the Forecast widget showed the real 36° heatwave).

**The one rule (user mandate):** real data from the server RPC, or an
explicit unavailable state. Demo/mock is served ONLY when the server
confirms no key (populated `__apiKeyStatus` with `configured:false`) or
the caller explicitly requests demo. An UNKNOWN key status (empty
`__apiKeyStatus` at boot) is never treated as confirmed-demo: the bridge
serves the demo fallback synchronously but kicks the real fill and swaps
in real data when it lands (Group 44-B pins this).

| Surface | Seam | Location key | Re-render trigger |
|---|---|---|---|
| AT hero capsule temp/desc/bell (AT canvas + dashboard mirror) | `atWxService()` → live bridge (`window.__tdWeatherService`, built by `atBuildWeatherBridge` → `cachedRpc('getWeatherForecast')`) | trip origin (draft coords / home match / coords-shaped origin) | `PluginEventBus` `weather / data:updated` → `atRehydrateWeatherHeroes()`; plus `weather:updated` window events (env-preview publish) |
| AT hero warning bell (chips derivation feeds bell count/tooltip/severity) | same bridge payload via `atHydrateHeroWeather` | trip origin | same re-hydration path |
| AT trip score / advisories / triggers / focus weather card | `atWxService()` bridge (`atComputeWeatherScore`, `atDeriveAdvisories`, `atHydrateWeatherFocusCard`) | trip origin | same `weather / data:updated` path |
| Trip designer env-preview / briefing Conditions card | `window.__tdLastWeatherData` + `__tdForecastOrigin` + `__tdForecastFetchTime` (bridge publishes real fills; designer fetch owns it otherwise) | trip origin (locKey `lat,lon`) | `weather:updated` / `td:weather-updated` window events + mount-time read |
| Forecast widget (compact + Detail full panel) | `cachedRpc('getWeatherForecast', home)` directly (never the bridge) | HOME location | mount, `globalLocationStore.onChange` (real coord change), ⋯ refresh (`forceRefresh`), key-status re-render |
| WeatherTimeline / Skyline / Alpine / Insights / Score / Pitch / TripDialer / GearPackCore / HydrationTracker / BriefingPanel | legacy chain `window.__tdWeatherService || window.WeatherInteractor || new WeatherService(new MockWeatherProvider())` — in practice the AT bridge installs at boot so these read the bridge; `WeatherInteractor`/`WeatherService` remain only as no-key fallbacks | origin/home per surface | mount + plugin `data:updated` (WidgetRegistry `dependsOn`) |
| Topbar weather pill | ChromeMounts `cachedRpc` home-weather read | HOME location | mount + explicit refresh |

**Known forks (deliberate, documented):** the Forecast widget + dashboard
grid always fetch the HOME forecast (trip-day highlighting only); the
hero capsule/AT surfaces fetch the TRIP origin. They agree on data source
(real RPC), not on location — so home ≠ trip origin shows different temps
by design. Surfacing trip risks from the dashboard grid is deferred (user
choice, 2026-09).

**Retirement (open):** `js/services/WeatherService.mjs` + `MockWeatherProvider`
remain for the no-key demo path and the legacy widget chains; the AT bridge
supersedes them at boot whenever a real seam exists. Retiring the chains
(route every widget through the bridge/RPC) is the structural fix for this
bug class and remains on the roadmap.


---

## Plugin domain gate (added 2026-10-04)

A plugin toggle promises that its capability stops showing up anywhere. The
surfaces that break that promise are not the plugin's own panel (a panel only
mounts when the plugin is on) but the **other** surfaces that borrow its
content. The measured instance was the Starlink pass advisory in
`src/views/widgets/InsightsWidget.mjs`: the file carries a seam for every
domain it borrows, and one call site forgot to ask — a defect no file-level
check could see, because the file *did* consult the gate.

`npm run audit:plugin-domain-gate` finds every UI surface that derives content
from a plugin's domain without consulting that plugin's enabled check, at the
level of the individual **read** rather than the file. Rule table, guard
shapes, anti-decay floors, the four mirrors of plugin ownership it reuses, and
its stated limits: **[docs/plugin-domain-gate.md](plugin-domain-gate.md)**.
