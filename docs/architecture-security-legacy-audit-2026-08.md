# Trip Dialed Architecture, Security & Legacy Audit

**Date:** 2026-08-06  
**Status:** Current-state assessment (updated 2026-08-24)  
**Scope:** Architecture, security controls, GAS/include migration, legacy surfaces, removal candidates, and follow-up PRs  
**Decision:** The repository is **not yet fully clean or production-ready**. Core security foundations are present, but substantial compatibility and release debt remains.

## Status update (2026-08-10)

- **Test coverage (open):** the live `audit:test-coverage` (2026-08-24) enumerates **21 source files**, of which **3 are uncovered**: `js/focus-trap.mjs` (the only genuine product gap — no `js/focus-trap.tests.js`) plus two stray root debug scratch files (`.freebuff-tmp-dbg2.mjs`, `.freebuff-tmp-dbg3.mjs`) that are not product code and should be deleted. The previously flagged MEDIUM-risk gaps `js/i18n-dict.mjs` and `js/plugin-event-bus.mjs` did gain companion tests (`js/i18n-dict.tests.js`, `js/plugin-event-bus.tests.js`) wired into `npm test`; `src/services/WeatherService.mjs` also gained `WeatherService.tests.mjs` in this pass. The audit's current catalog scope differs from the §6 file list below and should be regenerated from the live output.
- **Manifest mapping fix:** `docs/legacy-manifest.json` carried a stale generated-mapping (`src/styles/Styles.html` → `public/Styles.html`) whose output the Vite pipeline no longer emits, failing `npm run audit:legacy-manifest`. Removed the stale mapping; the gate now passes cleanly.
- **Evidence refreshed:** `audit:gas-style` still passes; `audit:html-orphans` scans 125 source HTML files (was 124) with no defects; the window-namespace surface is **1,309 distinct symbols / 3,484 references** (source-only; generated mobile/desktop/public bundles and stray debug files excluded; up from the 1,112 / 2,938 baseline) — containment holds, but the surface remains large.
- **Desktop shell (Phase 0/1):** the `desktop/` Electron wrapper now defaults to the hosted origin `https://trip-dialed-app.onrender.com` (see `docs/desktop-app-plan.md`).
- **PR-A3 closed (2026-08-10):** the raw API-key provider boundary is complete — server-owned `/api/providers/*` verify adapters cover OpenWeather/NASA/IPGeolocation (OpenRouteService landed earlier), the legacy `GET /api/auth/api-keys` route no longer serializes raw `apiKeys`/`devEnvKeys`/`effectiveApiKeys`, the last `window.currentPluginsApiKeys` writers are gone, and a new browser-global regression gate (`scripts/audit-api-key-boundary.tests.js`, wired into `npm test`) fails CI if raw keys reappear in browser globals, save caches, direct provider fetches, or ORS localStorage writes. See PR-A3 below.
- **Still open:** PR-A2/A5/A7/A8/A9/A10/A11/A12/A13 remain scoped migration programs; `slot-elevation` ownership (PR-A14 follow-up) remains a product decision.

## 1. Executive conclusion

Trip Dialed has made meaningful progress from the original Google Apps Script-style application:

- Express/MongoDB is the active server runtime;
- Vite produces the browser build;
- authentication, CSRF/origin checks, rate limits, DTO redaction, API-key encryption, request context, bounded RPC schemas, readiness, and account deletion have dedicated code and tests;
- legacy files and patterns are inventoried rather than completely hidden;
- generated output and source-of-truth rules are documented;
- the main audit commands currently pass.

However, passing the audits does **not** mean the architecture is finished. The application is still a migration system with two coexisting runtime generations:

```text
Modern target                         Compatibility runtime still active
────────────────────                  ───────────────────────────────────
Vite build                            GAS-style <?!= include(...) ?>
ESM modules                           Classic inline <script> blocks
Panels and widget registry            window.* global bridges
Domain RPC handlers                   server/rpc/legacy.js inventory
AsyncLocalStorage identity             (mirror retired — ALS only)
Masked API-key DTOs                    server-owned /api/providers/* adapters
Shared-modal and MapPanel             legacy modal/iframe/map flows
```

### Overall verdict

| Area | Verdict | Meaning |
|---|---|---|
| Backend security foundation | **Good foundation, not closed** | Important controls exist, but production verification and legacy secret/context cleanup remain |
| Server architecture | **Improved, still too concentrated** | `server/server.js` is smaller than the historical version but remains a large compatibility composition root |
| Frontend architecture | **Mixed** | Modern shell/panels/widgets coexist with a large inline/include runtime |
| GAS/include migration | **Not complete** | Audit passes against a baseline, but 129 includes and 84 classic script blocks remain |
| Window namespace | **Contained but very large** | 1,309 symbols and 3,484 references (source-only; generated bundles excluded); containment is not retirement |
| API-key exposure | **Closed (PR-A3)** | Raw keys never reach the browser; provider calls are server-owned; `window.currentPluginsApiKeys` has zero writers |
| Per-request identity | **Closed (PR-A4)** | ALS is the only server request identity source; the compatibility mirror writer is retired and gate-protected |
| Output safety | **Gated (PR-A11)** | 5 sink surfaces hardened; blocking source-scan gate + behavioral payload regression wired into `npm test` |
| Old-looking files | **Many are active** | `Tab_*` and `DialogSavedLocation` cannot be deleted by filename alone |
| Removal safety | **Needs caller-first migrations** | Delete only after runtime reference, build, route, and test verification |
| Production readiness | **No** | Deployment verification, offline resilience, browser/E2E coverage, and legacy cleanup remain |

The right strategy is not a broad deletion sweep. It is a sequence of vertical-slice migrations followed by deletion PRs with explicit caller and build gates.

## 2. Evidence and audit snapshot

The following checks were run during this review on 2026-08-05:

| Check | Result | Current evidence |
|---|---|---|
| `npm run audit:gas-style` | Pass | 92 HTML files; 129 GAS includes; 84 classic script blocks; 66 ESM module includes tracked but not gated |
| `npm run audit:backup-artifacts` | Pass | 0 backup artifacts found in source tree |
| `npm run audit:legacy-manifest` | New gate | Validates active/removed paths, declared dispositions, ownership metadata, and migration fields; includes `canonical` disposition coverage |
| `npm run audit:widget-plugins` | New gate | Validates widget catalogue ↔ plugin catalog ownership: every gallery `pluginId` must exist in `plugin-surfaces.json5` and match the surface-declared owner; every declared surface slot must have a gallery entry (PR-A14) |
| `npm run audit:static-surface` | Pass | Public roots, route guards, and fixture allowlist passed |
| `npm run audit:secrets` | Pass | No tracked environment files or obvious secret material found |
| `npm run audit:window-namespace` | Pass / informative | 1,309 distinct symbols; 3,484 references; 901 monolithic symbols; 408 drift candidates (source-only; generated mobile/desktop/public bundles excluded) |
| `npm run audit:server-routes` | Pass | No unresolved server HTML-page paths |
| `npm run audit:test-coverage` | Pass / report | **Not 100% (2026-08-24): 21 files scanned, 3 uncovered** — `js/focus-trap.mjs` (real gap) plus two stray root debug scratch files (`.freebuff-tmp-dbg2.mjs`, `.freebuff-tmp-dbg3.mjs`) to delete; `js/i18n-dict.mjs` and `js/plugin-event-bus.mjs` gaps are closed |
| `npm run audit:html-orphans` | Pass | 124 source HTML files balanced; no orphan, unbalanced-script, or missing-include-target defects; PR-A1 added the include-target check |
| `npm run check:html-scripts` | Pass | 143 inline scripts parse |
| `npm run audit:console` | Pass / blocking | 0 blocking violations, 0 warnings; wired into `check:all` and `check:gates` (PR-R5.8) |
| `npm run audit:parse5-fragile` | Pass | No fragile comment regions found |
| `npm run check:mirror-pairs` | Pass / limited scope | No `.mjs` + `.js` mirror pairs detected by the current checker; this does not prove every source-to-generated mapping is correct |

**PR-A1 update (2026-08-05):** the `Tab_Briefing_v2` finding was resolved. `TripMainView.html` (its only referencer) was classified as dormant and removed with the full result-view chain it included (`Tab_*`, `MissionResultsStepper`, `MainHeader`, `js/app.init.mjs`). The stale include no longer exists, and `audit:html-orphans` now fails CI when an include target does not resolve to a source file. The remaining extensionless `HydrationService` include was corrected in PR-A2 to the explicit `src/services/HydrationService.mjs` source path; the Vite build no longer emits that warning.

The mirror result has the same limitation. The current checker reports only the pair shapes it recognizes. It should not be treated as a complete inventory of `src/` → `public/` or source → fragment mappings.

### How to interpret these results

These commands mostly establish that the repository is internally consistent with its current migration baseline. They do not prove:

- that every legacy path is unused;
- that every user-controlled HTML output is escaped;
- that every authenticated route was verified in deployment;
- that browser storage is isolated across account switches in a real browser;
- that the current API-key migration exception is safe enough to retain;
- that mobile/desktop wrappers will preserve authentication;
- that the user journey is free of duplicate UI surfaces.

The audit baseline is useful as a guard against regression, but it must not become a reason to declare the legacy architecture complete.

## 3. Current architecture

### 3.1 Server

The server has a real layered direction:

```text
server/bootstrap/      configuration, database, middleware, Vite dev integration
server/auth/           auth routes, service, schemas, Passport/OAuth
server/api/            health, feedback, trips routes/services
server/rpc/            domain handlers plus an explicitly inventoried legacy handler
server/legacy/         guarded template evaluator and include helpers
server/*               remaining composition and compatibility code
```

This is a significant improvement over an unstructured single server file. The remaining issue is locality: `server/server.js` is still approximately 3,350 lines in the current checkout and continues to own:

- application composition;
- compatibility context setup;
- legacy script loading and template behavior;
- RPC transport integration;
- legacy handler wiring;
- public compatibility routes;
- user/context compatibility mirroring.

The next server refactor should not be a blind rename or file split. It should extract one deep module at a time around real seams: startup, legacy compatibility loading, RPC transport, and provider credential access.

### 3.2 Browser shell and views

The current shell is the intended direction:

- `src/views/index-shell.html` is the build entry point;
- `src/shell/chrome/Shell.html` defines the shell structure;
- `src/shell/registry.mjs`, `InspectorSlot.mjs`, `AppEventBus.mjs`, and `TripDialedBridge.mjs` provide the shell contract;
- `DashboardView.mjs`, `TripDesignerView.mjs`, and `ActiveTripView.mjs` are modern orchestration targets;
- `src/panels/` and `src/views/widgets/` provide the current panel/widget direction.

But `index-shell.html` still inlines a very large dependency graph through classic and module-block includes. This creates include-order and global-state coupling. The window namespace audit contains the growth, but the namespace remains large enough that many changes require understanding hidden callers.

#### 3.2.1 Shared time/recommendation utilities

`src/utils/TripTimeAdvisor.mjs` is the single source of truth for sunrise/sunset computation and recommended depart/camp/return times. It replaced duplicated inline math in:

- `src/views/TripDesignerView.mjs` (`tdComputeSunTimes`, `tdRecommendedStartInfo`, `tdRecommendedDurationInfo`)
- `src/panels/BriefingPanel.mjs` (`_brCampTimeFromStart`, `_brReturnTimeFromDraft`)
- `src/views/widgets/ActiveTripFullWidget.mjs` (solar hero depart/camp times and the "Use suggested start" button)

The module exposes `window.TripTimeAdvisor` for legacy include-pipeline consumers and also supports CommonJS for tests. It provides:

- `computeSunTimes(date)` — deterministic sine-wave sunrise/sunset (same anchors as the previous inline implementation)
- `recommendedDepart(state, sunTimes?)` — sunrise-aware, activity-aware, heat-aware departure recommendation
- `recommendedCamp(startDate, sunTimes?)` — sunset-adjusted end of hiking day
- `recommendedReturn(draft, startDate, sunTimes?)` — sunset-adjusted end of last day
- `recommendedDepartFromRaw / recommendedCampFromRaw / recommendedReturnFromRaw` — convenience wrappers for weather-service `sunriseRaw`/`sunsetRaw` (Unix seconds)

#### 3.2.2 Shared weather-advisory thresholds

`src/views/ActiveTripView.mjs` defines a module-scoped `WX_THRESH` object that aligns the score deductions, score card breakdown, and hero warning chips:

```js
var WX_THRESH = {
  WIND: 30,
  RAIN: 30,
  COLD: 2,
  UV: 8
};
```

Three consumers share these constants:
- `atComputeTripScore` — computes the score number + deductions array; also blends in the Pitch score (15% campsite quality) when `window._computePitchScore` is available with live weather
- `atHydrateScoreCard` — renders the score card visual breakdown (mirrors the same thresholds and penalty values)
- `atHydrateHeroWeather` — renders the hero warning chips

`atDeriveAdvisories` is intentionally separate — it produces narrative advisories (season/crew/intensity) rather than sensor-driven thresholds, so it does not use `WX_THRESH`.

#### 3.2.3 Pitch score

`src/views/widgets/PitchWidget.mjs` and `PitchFullWidget.mjs` both define `_computePitchScore(data)` — a campsite-quality score (15–100) derived from wind speed, rain probability, temperature, and moon illumination. It is exposed as `window._computePitchScore` so `atComputeTripScore` can blend it in.

The pitch score uses different thresholds than `WX_THRESH` because campsite quality has different sensitivity (e.g., wind >25 km/h is already problematic for tent stability, while the trip score doesn't penalize until ≥30).

Blend formula: `finalScore = round(weatherScore × 0.85 + pitchScore × 0.15)`. Only applied when both live weather and the pitch function are available; the intensity-heuristic fallback path stays weather-only.

#### 3.2.4 Gear weight penalty

After the weather+pitch blend, `atComputeTripScore` applies a flat weight penalty based on total pack weight. Source: `window.appDataStore.getGearList()` (actual packed gear, weights in grams → kg), falling back to `draft.packWeight` (trip designer goal). No data = no penalty.

| Weight | Category | Penalty |
|---|---|---|
| ≤4.5 kg | Ultralight | 0 |
| ≤7 kg | Lightweight | −5 |
| ≤10 kg | Standard | −10 |
| ≤15 kg | Heavy | −15 |
| >15 kg | Expedition | −20 |

The penalty is flat per tier (not blended) so it acts as an independent readiness signal: a perfectly sunny day with a 20 kg pack still shows deductions. `atHydrateScoreCard` mirrors the same deduction for the score card breakdown.

### 3.3 Build and generated output

The source-of-truth rule is correct:

- edit `src/`, `js/`, `server/`, `fixtures/`, and `scripts/` sources;
- regenerate `public/` through Vite/build scripts;
- never manually patch `public/`.

The build system itself remains a compatibility module. `server/build-legacy-pipeline.js` still resolves GAS-style includes, emits fragments, strips ESM keywords for compatibility scripts, and mirrors selected files. It is legitimate infrastructure today, but it should have a measured retirement condition rather than becoming permanent unseen application logic.

## 4. Security assessment

### 4.1 What is in good shape

The repository has implemented several high-value controls:

- production environment validation fails closed for required secrets;
- session security has explicit cookie options and a persistent store direction;
- CSRF uses a session-bound synchronizer token plus origin/referer checks;
- rate limits cover auth and expensive operations;
- external HTTP calls have bounded timeouts, size limits, and controlled retries;
- API keys are encrypted at rest and masked in DTOs;
- secret fields are excluded from normal user projections;
- RPC schemas are bounded and explicit;
- account deletion is represented by a manifest and verification helpers;
- readiness and graceful shutdown are separate from liveness;
- logs have approved redaction seams;
- static serving and secret audits pass.

These are strong foundations. The system is not starting from zero.

### 4.2 Open security concern: `window.currentPluginsApiKeys` — RESOLVED (PR-A3)

This was the clearest unresolved security issue. It is now closed: the raw-key browser global has no remaining writers or consumers, and the browser only ever receives the masked status DTO.

What closed it (PR-A3, 2026-08-10):

- provider verification (OpenWeather/NASA/IPGeolocation/OpenRouteService) runs through server-owned `/api/providers/*` adapters;
- the legacy `GET /api/auth/api-keys` route no longer serializes raw `apiKeys`/`devEnvKeys`/`effectiveApiKeys`;
- `window.currentPluginsApiKeys` has zero assignment sites in `src/`/`js/`; stale comments were updated across `GlobalCore`, `PluginsManager`, `ModalsController`, and `ChromeMounts`;
- server-executed provider services resolve keys through the AsyncLocalStorage request context only — the browser has no `window.currentUser` writer, so browser-side `getApiKey()` returns `''` and providers stay disabled;
- `scripts/audit-api-key-boundary.tests.js` (wired into `npm test`) fails CI if raw keys reappear in browser globals, save caches, direct provider fetches, or ORS localStorage writes.

**Verdict:** resolved. The browser receives configured/masked status only; provider calls are server-owned.

### 4.3 `globalThis.currentUser` (server request mirror) — resolved (PR-A4, 2026-08-10)

AsyncLocalStorage is present and concurrency tests exist. That is the correct server-side direction, and PR-A4 completed it: `server/server.js` no longer assigns `globalThis.currentUser` or `context.currentUser` (only stale comments remain at `server.js:24` and `server.js:2961-2963`); every request path resolves identity through `runWithUser`/`getCurrentUser()` (AsyncLocalStorage). The `scripts/audit-current-user-mirror.tests.js` gate blocks any re-introduction of a `globalThis.currentUser =`, `context.currentUser =`, or `window.currentUser =` writer.

**Residual read-only fallback (minor):** a few classic include-pipeline panels still *read* `window.currentUser` as a secondary identity source when `window.__userIdentity` is absent — `src/shell/chrome/ChromeMounts.mjs` (lines 986, 1418, 1532, 1557), `src/panels/CrewPanel.mjs:131`, and `src/panels/ProfilePanel.mjs:68`. These are reads, not writers, so they pass the audit gate, but they contradict the AGENTS.md §8 statement that browser identity "never" uses an ambient `currentUser` global.

**Verdict:** resolved at the writer boundary; residual read-only fallbacks tracked as minor cleanup.

**Target:** migrate the three classic panels above to read `window.__userIdentity` only (or drop the fallback) so PR-A4's "no classic script references `currentUser`" claim becomes literally true; update the stale `server.js` comments.

### 4.4 Legacy template evaluation and VM usage

`server/legacy/render-template.mjs` is an intentionally guarded compatibility module. It is not equivalent to arbitrary unrestricted `eval`, and the repository has tests around its behavior. That is an improvement over an unbounded evaluator.

Nevertheless, it remains a dynamic template execution seam used by server-rendered pages including `DialogSavedLocation`, Astro, and Lunar dialog paths. The correct security posture is:

- trusted build/template inputs only;
- no request-controlled expressions passed into the evaluator;
- deny-list and parser tests retained;
- usage measured;
- request-time consumers migrated away;
- module deleted only after the final template routes disappear.

**Verdict:** acceptable temporary compatibility infrastructure, not a final architecture.

### 4.5 Legacy RPC bridge

`server/rpc/legacy.js` is correctly documented as the only remaining key to the legacy context dispatch. The explicit inventory is better than implicit `context[method]` lookup.

It still represents a broad trust and locality problem: a request can reach behavior that depends on the legacy context, ambient globals, and older browser/server contracts. Every entry should have:

- one current owner;
- one replacement target;
- an authorization test;
- an input schema;
- a removal condition;
- usage evidence.

**Verdict:** contained, but still a migration blocker for a fully modern server.

### 4.6 HTML and browser output

The repository has explicit escaping rules and several audits, but the presence of legacy inline HTML/JS, iframe/srcdoc patterns, and event-handler strings means output review remains important. Passing parse/orphan checks is not an XSS proof.

High-risk areas for focused review include:

- `innerHTML` built from user-controlled names, descriptions, locations, or gear values;
- inline `onclick`/`onkeydown` attributes containing interpolated values;
- `srcdoc` or iframe-generated saved-location/map content;
- external URLs and user-provided links;
- map popups and shared content cards.

**Verdict:** security conventions are documented; a complete output-boundary audit remains warranted.

## 5. GAS and legacy assessment

### 5.1 GAS-style includes are still active

The current audit snapshot reports:

- 129 GAS includes;
- 84 classic script blocks;
- 66 ESM module includes tracked separately.

The audit passes because the current counts are within the baseline. This means “no new legacy growth,” not “legacy removed.” PR-A1 removed the dormant `TripMainView` result-view chain (the 145 → 130 reduction was the PR-A1 snapshot) without touching any live surface; the explicit HydrationService mapping follow-up reduced the current count to 129.

`src/views/index-shell.html` still acts as a large manually ordered runtime assembly. It includes styles, shell, compatibility services, classic scripts, controllers, onboarding, views, panels, and widgets. That is the central migration hotspot.

### 5.2 Window namespace is contained, not clean

The namespace audit reports:

- 1,309 distinct symbols;
- 3,484 total `window.X` references;
- 901 symbols declared in one file;
- 408 symbols declared in more than one file.

_Counts are source-only: generated bundles under `public/`, `mobile/`, and `desktop/` are excluded. The live `audit:window-namespace` (which includes those bundles) reports ~1,360 distinct symbols / 12,009 references — use the source-only figures above for drift-analysis comparisons._

The most visible drift candidates include:

- `window.globalShowToast` in 51 files;
- `window.globalShowPanel` in 33 files;
- `window.globalGetUserTier` in 17 files.

`TripDialedBridge.mjs` is a useful seam for shell-owned globals, but it does not remove the legacy globals outside the shell. The audit baseline currently allows many existing writes.

**Verdict:** the containment mechanism is good; the remaining surface is still large and difficult to reason about.

### 5.3 Legacy directory is active, not an archive

The following files under `src/legacy/` are active compatibility infrastructure and must not be deleted by filename:

| File | Evidence of activity | Decision |
|---|---|---|
| `src/legacy/ApiKeyManager.mjs` | Included by `index-shell.html`; generated to `public/ApiKeyManager.js`; authenticated route and tests depend on it | **Retain temporarily; migrate** |
| `src/legacy/Component_Inspiration.mjs` | Loaded by `server/server.js`; dedicated test; used by inspiration widget/build paths | **Retain temporarily; migrate** |
| `src/legacy/AllGearManagerComponent.mjs` | Loaded by `server/server.js`; compatibility map and gear flows reference it | **Retain temporarily; migrate** |

The directory name means “compatibility owner,” not “safe to remove.”

### 5.4 VM usage in tests is not the same as production VM execution

Many tests use `vm.runInContext` to execute browser modules inside a controlled sandbox. That is a test harness technique, not necessarily production legacy execution.

Production concerns are different:

- `server/legacy/render-template.mjs` is a real compatibility evaluator;
- `server/rpc/legacy.js` is a real compatibility dispatch path;
- `server/server.js` still constructs compatibility context and writes mirrors.

A future audit should classify VM usage by runtime role so test harnesses are not confused with production dynamic execution.

## 6. Removal analysis

### 6.1 Important rule

Do not remove a file because its name contains `Tab`, `Dialog`, `Legacy`, `Component`, or `html`. Use this deletion gate:

```text
1. Find all source and server callers.
2. Find build/include references.
3. Find route/template references.
4. Find tests, manifests, baselines, and scripts that encode the path.
5. Replace the behavior with the canonical module.
6. Build and run focused behavior tests.
7. Verify generated output and runtime route coverage.
8. Delete the source only after the previous steps pass.
```

A file should be classified as **active**, **transitional**, **orphan candidate**, or **generated**. “Old-looking” is not a classification.

### 6.2 `Tab_*` files — RESOLVED by PR-A1

The previous text flagged a stale `Tab_Briefing_v2` include and an ambiguous `Tab_*` set. PR-A1 classified the parent (`TripMainView.html`) as **dormant** and removed the entire unreachable result-view chain:

- `src/views/TripMainView.html` (the parent — not in the shell include chain since the P1.6 shell decommission, commit `cf0ccc6`; no server route, no build reference);
- `src/components/Tab_Briefing.html`, `Tab_Gear.html`, `Tab_Summary.html`, `Tab_Journal.html`, `Tab_Completed.html` (included only by `TripMainView.html`);
- `src/components/MissionResultsStepper.html`, `src/components/MainHeader.html` (same chain);
- `js/app.init.mjs` (loaded only by `TripMainView.html`; no other consumers).

Evidence for the dormant classification: `ActiveTripView` is the shell-mounted active-trip workspace (`globalMountActiveTripView`, shell registry), the built `public/index.html` contained zero `TripMainView`/`Tab_*`/`view-*-tab` artifacts before deletion, and the journal/share/PDF/calendar behavior the tabs once hosted is already served by `JournalView.html`, `DashboardController`, `ActiveTripView`, and `Global_PDF_Service`.

The dead `addAstroEventToCalendar` RPC allowlist entry (whose only client was `TripMainView.html`, status `missing`) was de-allowlisted from `server/rpc/legacy.js` + `server/rpc-schemas.js`. The gas-style and window-namespace baselines were regenerated, and `audit:html-orphans` now fails CI on any include target that does not resolve to a source file (this is what would have caught the stale `Tab_Briefing_v2` include).

The legacy result-view renderer (`ResultDisplayView.html`) has now been removed from the index shell. The modern shell owns `#shell-canvas`; dashboard refresh, resume, cached-state, and process paths enter `globalEnterTripMode()` directly. The remaining `NavigationController` compatibility adapter is retained only for older tab callers and no longer contains result-tab machinery. `TripCommonCard.html` remains active and is not a deletion candidate because Dashboard, Journal, and Onboarding still use its mission-card renderer.

### 6.3 `DialogSavedLocation.html`

`src/views/DialogSavedLocation.html` is definitely active, not dead:

- `server/server.js` renders it through the legacy template evaluator;
- `src/presenters/SavedLocationsPresenter.mjs` references it;
- `src/views/savedLocationView.js` was extracted from it and is still included both by the dialog and separately by `src/views/index-shell.html`;
- `LocationInput`, `MapView`, `GlobalCore`, RPC schemas, overpass discovery, and shared-modal code reference its behavior;
- the legacy manifest classifies it as a migration target;
- it is approximately 3,540 lines.

**Decision:** do not remove it now.

It is a strong candidate for a dedicated migration program because it combines:

- server-rendered template behavior;
- iframe/srcdoc or cross-window communication;
- location state and saved places;
- map entrypoints;
- legacy RPC contracts;
- duplicated extracted JavaScript.

The safe deletion sequence is:

1. make `LocationCoordinator` the state/use-case owner;
2. make `SavedLocationsPresenter` produce a modern DTO/view model;
3. mount a panel/shared modal for the saved-location flow;
4. route all map actions through `MapPanel` or a deliberately retained map adapter;
5. migrate `server/server.js` and RPC schemas away from template-specific assumptions;
6. add browser-level parity tests;
7. delete `DialogSavedLocation.html` and its extraction only after route usage reaches zero.

### 6.4 Other high-value migration candidates

| Surface | Current status | Safe action now |
|---|---|---|
| `src/views/ActiveTripView.html` + `.mjs` | Both active; included by shell; modern ESM companion still depends on legacy HTML/chrome contracts | Decompose, do not delete |
| `src/components/AllGearManager.html` | Active lazy-loaded fragment and large legacy manager | Migrate to GearCloset/GearOptimizer; retain until parity |
| `src/components/MapView.html` | Active fragment; `globalOpenMapView` has many callers | Migrate callers to MapPanel, then retire fragment (PR-A3: ORS routing + verification already server-owned) |
| `src/panels/QuickMapPanel.mjs` | Active include and public QuickMapPanel global surface | Decide whether it is a distinct lightweight overlay; merge or retain explicitly |
| `src/components/WidgetsPanel.html` | Active shell include; extracted widget modules coexist | Finish orchestration extraction |
| `src/components/PreferencesPanel.html` | Active large legacy surface; `.mjs` target exists | Move state/credential access to the modern panel/store; retain bridge temporarily |
| `src/utils/GlobalCore.html` | Active broad compatibility utility surface | Split by concern; do not delete wholesale |
| `src/utils/UiRenderers.html` | Active modal compatibility helpers | Migrate callers to shared-modal; then retire |
| `src/views/AstroEventsDialog.html` | Legacy dialog; CelestialOutlookPanel is the target | Migrate callers and delete after route/use verification |
| `src/views/LunarPhaseDialog.html` | Legacy dialog; LunarForecastPanel is the target | Migrate callers and delete after route/use verification |
| `src/legacy/ApiKeyManager.mjs` | Active authenticated compatibility script | Retain until API-key panel no longer needs it (PR-A3: now reads the status DTO, not raw keys) |
| `server/rpc/legacy.js` | Active inventory/transport seam | Remove individual entries, not the file wholesale |
| `server/legacy/render-template.mjs` | Active template evaluator | Remove only after all request-time template routes are gone |

### 6.5 Files that are not deletion candidates

Do not remove these simply because they look old:

- `public/*` generated files — regenerate them;
- `docs/legacy-manifest.json` — it is the migration inventory;
- `scripts/audit-*.mjs` — they enforce safety and migration contracts;
- `server/bootstrap/*` — these are modern infrastructure despite touching Vite/legacy output;
- `src/shell/TripDialedBridge.mjs` — it is the containment seam, not obsolete code;
- tests that use `vm.runInContext` — first classify whether they are harnesses or production behavior.

## 7. Prioritized remediation PRs

The following PRs are proposed additions/refinements to the existing roadmap. They are intentionally small enough to review as vertical slices.

### PR-A1 — Remove the stale `Tab_Briefing_v2` reference and classify `TripMainView` — ✅ DONE

**Priority:** P0 correctness  
**Risk:** Medium  
**Scope:** `src/views/TripMainView.html`, related route/navigation/build references, tests

Landed 2026-08-05. Findings and outcome:

- **Classification:** `TripMainView.html` was **dormant**. It had not been in the shell include chain since the P1.6 shell decommission (commit `cf0ccc6`), no server route rendered it, and the built `public/index.html` contained zero artifacts of it or its chain.
- **Removed as a complete slice:** `TripMainView.html`, the five `Tab_*` components, `MissionResultsStepper.html`, `MainHeader.html`, and `js/app.init.mjs` (its only loader). The modern `ActiveTripView` is the canonical active-trip surface; journal/share/PDF behavior already lives in `JournalView.html` / `DashboardController` / `Global_PDF_Service`.
- **RPC cleanup:** de-allowlisted `addAstroEventToCalendar` from `server/rpc/legacy.js` and `server/rpc-schemas.js` (client was `TripMainView.html`; status was `missing`).
- **Guard added (exit criterion):** `audit:html-orphans` now verifies every `<?!= include(...) ?>` target resolves to a source file, using the build pipeline's own comment-aware pre-processor. A regression like the stale `Tab_Briefing_v2` include now fails CI.
- **Baselines regenerated:** `scripts/gas-style-baseline.json` (145 → 130 includes) and `scripts/window-namespace-repo-baseline.json`.
- **Follow-up closed by PR-A2:** the extensionless HydrationService include was changed to the explicit `.mjs` source path; the build warning is gone.

**Exit criteria:** met — no missing include path remains; the view was removed as a complete dormant slice with caller/build/route verification.

### PR-A2 — Make the legacy manifest executable and path-accurate — 🚧 PARTIAL (include-mapping follow-up)

**Priority:** P0 governance  
**Risk:** Low/Medium  
**Scope:** `docs/legacy-manifest.json`, audit scripts, CI

Implemented first slice:

- added `scripts/audit-legacy-manifest.mjs` as an executable validator;
- added `scripts/audit-legacy-manifest.tests.js` with current-manifest, canonical-disposition, stale-removed-path, undeclared-disposition, repository-traversal, duplicate-pattern, generated-mapping, and CLI regression coverage;
- added the previously missing `docs/legacy-manifest.schema.json` referenced by the manifest;
- wired `npm run audit:legacy-manifest` into `check:all`, `check:gates`, and the test suite;
- changed the live `HydrationService` include to the explicit canonical `src/services/HydrationService.mjs` path;
- added a regression assertion that prevents the index shell from silently returning to extensionless HydrationService resolution;

Remaining tasks:

- validate direct source-to-generated mappings and known public fragment relationships;
- validate every listed caller and replacement path where machine-checkable;
- extend semantic validation as new disposition metadata is introduced; the currently used `canonical` value is now declared and covered;
- add `active`, `transitional`, `orphan-candidate`, `generated`, and `removed` states;
- distinguish “retained compatibility” from “not yet investigated”;
- require an owner, removal condition, and last-verified date for active legacy entries;
- fail CI when a removed entry reappears without an explicit migration update;
- add a direct source-to-generated mapping check for known public mirrors and fragments instead of relying only on the current mirror-pair heuristic.

**Status:** partial. The manifest is now an executable inventory with path/disposition/metadata validation and explicit source-to-generated mappings for the five HTML bundles, three lazy fragments, and generated Styles entrypoint. The validator now checks mapping path safety, source/output existence, uniqueness, kind, and verification metadata. Caller/replacement validation, stronger metadata policy, and removed-entry reappearance checks remain open; this slice closes the direct mapping portion of PR-A2 but not the full governance scope.

### PR-A3 — API-key provider boundary: remove raw browser key consumers — ✅ DONE

**Priority:** P0 security  
**Risk:** High  
**Scope:** provider adapters, `ApiKeysPanel`, `GlobalCore`, `MapView`, `MapPanel`, inspiration, server RPC/provider paths

Landed 2026-08-10. First slice (earlier):

- added authenticated `GET /api/auth/api-key-status`, returning only configured/masked status;
- moved `PluginsPresenter`, Preferences status loading, API-key overview, warning checks, and the legacy `ApiKeyManager` completion check to the status-only contract;
- changed API-key saves to submit only the edited provider field; the server now merges it with the encrypted stored siblings, so the browser no longer needs a raw-key cache to preserve untouched keys;
- removed raw `effectiveApiKeys` from the API-key save response;
- added route/DTO regression assertions for the status-only response;
- added authenticated `/api/providers/openrouteservice/route` and `/verify` adapters with bounded input, rate limiting, and server-only credential use;
- migrated `MapView`, `MapPanel`, and OpenRouteService verification to those adapters; route responses contain data only, never credentials;
- added provider-route contract tests and included them in `npm test`.

Closing slice (2026-08-10):

- **Inventory completed:** the only remaining raw-key browser surfaces were `PreferencesPanel`'s direct verification fetches (OpenWeather/NASA/IPGeolocation), the legacy `GET /api/auth/api-keys` raw-key maps, dead `window.__userApiKeysForSave` / `openrouteservice_api_key` references, and stale `window.currentPluginsApiKeys` comments. Server-executed provider services (`OpenWeatherMapProvider`, `AstroEventsService`, `WeatherCoordinator`, `JournalService`) resolve keys through the AsyncLocalStorage request context only — the browser has no `window.currentUser` writer, so browser-side `getApiKey()` returns `''` and providers stay disabled.
- **Server verify adapters:** added `/api/providers/openweather/verify`, `/nasa/verify`, `/ipgeolocation/verify` (shared `createVerifyHandler`, bounded `externalFetch`, rate-limited, authenticated) so every provider verification runs server-side; responses carry only `{ valid }` / stable codes.
- **Preferences migrated:** `testApiKeyDirectly` now routes all providers through `/api/providers/<name>/verify`; the clear-key confirmation gate reads the status DTO instead of the removed `__userApiKeysForSave` raw cache.
- **Legacy route stripped:** `GET /api/auth/api-keys` returns only `{ isDeveloper, status }` — raw `apiKeys`/`devEnvKeys`/`effectiveApiKeys` are never serialized; auth route tests assert the response shape.
- **Dead surfaces removed:** `GlobalCore`'s `openrouteservice_api_key` localStorage fallback and `PluginKeyAvailability` storageKey metadata are gone; stale `currentPluginsApiKeys` comments updated across `ChromeMounts`, `PluginsManager`, and `ModalsController`.
- **Regression gate:** `scripts/audit-api-key-boundary.tests.js` (15 assertions, wired into `npm test`) scans source for `window.currentPluginsApiKeys` writes, browser-side raw-key interpolation into provider URLs, `__userApiKeysForSave`/`__preferencesApiKeys` data caches, `openrouteservice_api_key` localStorage writes, and verifies the server adapters stay status-only.
- **Docs updated:** AGENTS.md §3.4 exception closed, release-blocker checklist marked done.

**Exit criteria:** met — no active feature requires raw provider keys in a broad browser global; provider calls run through server-owned adapters; the browser receives only configured/masked status.### PR-A4 — Retire the server `globalThis.currentUser` writer ✅ DONE (2026-08-10)

**Priority:** P0 security/concurrency  
**Risk:** High  
**Scope:** `server/server.js`, `server/user-context.js`, compatibility adapters, legacy consumers

**Status:** complete — the ambient mirror is fully retired.

What was done:

- Inventoried server and browser readers separately: all server-side runtime readers (repositories, `Utils/EnvKey.mjs`, `AstroEventsService`, `Component_Inspiration`) already resolve identity through `Utils/UserContext.mjs` → the ALS `__tdGetCurrentUser` bridge; no classic script references `currentUser`; the browser has zero `window.currentUser` writers (UI identity comes from `window.__userIdentity` set from `/api/auth/check`).
- Removed the `context.currentUser` + `globalThis.currentUser` writes from the `/api/rpc` dispatcher (`server/server.js`) and the `finally`-block `delete globalThis.currentUser`; removed the now-redundant per-request `context.GearRepositoryInstance.userId = userId` shared-instance write (`GearRepository._getUserId()` prefers the ALS context).
- Made `Utils/UserContext.mjs` bridge-only: the retired-mirror fallback is gone; no-bridge paths return `null` and callers guard for it.
- Added a regression assertion to `server/rpc-concurrency.tests.js` that `globalThis.currentUser` stays `undefined` across an overlapping two-user run, and flipped `Utils/UserContext.tests.js` to prove a stale planted mirror is NOT consulted.
- Added `scripts/audit-current-user-mirror.tests.js` (wired into `npm test`): a source-scan gate that fails CI if any live `context.currentUser =` / `globalThis.currentUser =` / `delete globalThis.currentUser` assignment reappears in server runtime source, if `Utils/UserContext.mjs` regains a mirror read/write, or if any browser file writes `window.currentUser`.
- Updated stale comments/docblocks across `server.js`, `server/user-context.js`, `server/rpc/legacy.js`, repositories, `AstroEventsService`, `Component_Inspiration`, and `AGENTS.md` §8.

**Exit criteria:** met — ALS is the only server request identity source; the browser fallback (none; `__userIdentity` is the UI path) is isolated and covered by tests.

### PR-A5 — DialogSavedLocation migration slice

**Priority:** P1 architecture/security  
**Risk:** High 
**Scope:** `DialogSavedLocation`, `savedLocationView`, `SavedLocationsPresenter`, `LocationCoordinator`, `MapPanel`, RPC schemas

Tasks:

- define the saved-location module interface and view model;
- move location state and validation behind `LocationCoordinator`;
- remove duplicated inline extraction where possible;
- replace iframe/cross-window map calls with a narrow map adapter;
- add browser-level tests for load, select, save, delete, map open, malformed data, and cross-user access;
- measure legacy template usage;
- remove both `savedLocationView.js` include sites (inside `DialogSavedLocation.html` and `index-shell.html`) and the extraction only after their caller count is zero;
- delete the old dialog only after the generated output and direct source-to-generated mapping checks confirm that no stale copy remains.

**Exit criteria:** saved locations work through the modern panel/modal flow with no server request-time template dependency.

### PR-A6 — Retire the remaining legacy result-view orchestration

**Priority:** P1 architecture  
**Risk:** Medium  
**Scope:** `NavigationController`, `DashboardController`, legacy result-view CSS/tests, and the removed `ResultDisplayView` include
**Status:** partial — renderer retirement and caller migration landed 2026-08-06; compatibility adapter retirement remains open.

Landed in the compatibility-hardening slice:

- removed the legacy `ResultDisplayView.html` include and renderer after migrating its active dashboard/process/refresh callers to `globalEnterTripMode()`;
- `_updateBasicUI` tolerates a missing legacy briefing container;
- `NavigationController` and `DashboardController` guard optional `#result-view` / `#setup-view` transitions;
- `globalSwitchMainTab` now delegates deployed-shell calls to `ShellMode`/`globalShowPanel`, fails closed when neither the modern shell nor a complete legacy result surface is mounted, and otherwise acts only as a small persisted-state compatibility adapter; the removed result-tab selectors, stepper helpers, and bottom-nav machinery are gone;
- `globalReturnToDashboard` and the wizard fallback return through the modern shell mode when `#shell-canvas` is present;
- shell regression coverage asserts the removed renderer is not included, `DashboardController` has no `globalDraw()` callers, weather helpers remain in `UiRenderers`, and modern navigation/return paths still use the shell seams;
- the modern shell/ActiveTrip canvas remains the owner of current trip rendering.

Remaining tasks:

- continue reducing the remaining `NavigationController` compatibility adapter once its remaining active callers are migrated (the active-trip view/rail caller slice is complete; mode-neutral Environment navigation intentionally remains on the adapter);
- retire the remaining `NavigationController` compatibility adapter after its mode-neutral Environment callers are migrated;
- keep the `audit:html-orphans` include-target guard as the reintroduction barrier.

**Exit criteria:** the legacy renderer is removed from the shell and all current dashboard/process/refresh callers use the modern shell seam. Remaining compatibility navigation is explicitly owned and tracked for later removal.### PR-A7 — Map convergence: retire `globalOpenMapView` and choose one map module 🚧 (slices 1–2 landed 2026-08-10)

**Priority:** P1 architecture/security  
**Risk:** High  
**Scope:** `MapView.html`, `MapPanel`, `QuickMapPanel`, `mapLeaflet`, Discovery/SavedRoutes/Location callers

Tasks:

- define one deep map interface for single point, multi-point, and route modes;
- add an adapter for remaining legacy callers;
- migrate callers incrementally from `window.globalOpenMapView`;
- unify permission, API-key, error, and cleanup behavior;
- delete the fragment/global only after the caller audit reaches zero.

**Exit criteria:** MapPanel or an explicitly named map module owns map lifecycle; no accidental global map entrypoint remains.

**Slice 1 evidence (landed):**

- **Deep interface (task 1 ✅):** `mapLeaflet.openMap(...)` now owns the entrypoint — arg normalization (`normalizeMapOpenArgs`: object form / positional `(lat, lon, name)` / no-args sidebar fallback with `localStorage.user_location_coords` → `lastApiResult` → undefined-coords), per-mode validation (`validateMapOpenOpts`: single/multi/route with coords coercion + point filtering), the unified Pro permission gate, and dispatch to a registered DOM implementation (`registerMapOpener`). Both helpers are exported and covered by 27 new seam tests in `mapLeaflet.tests.js` (43 total).
- **Adapters (task 2 ✅, superseded by slice 2):** slice 1 made `window.globalOpenMapView` and `window.MapService.open` thin adapters over `mapLeaflet.openMap` — every existing caller kept working unchanged (behavior preserved; the moved normalization/validation is behavior-equivalent, reshaped into a return-object contract).
- **Caller migrations (task 3 — first batch ✅):** `MapPanel._initInlineMap` (guard + comment → `mapLeaflet.openMap`), `mapLeaflet.bootInlineMap` now boots through `openMap` (so SavedRoutesPanel preview/draw maps ride the interface transitively), `DiscoveryPanel` map buttons and `InsightCard` route button → `window.MapService.open`.
- **Unified permission/error (task 4 ✅):** the Pro gate + validation toasts centralized in `openMap` so every caller gets identical behavior.
- **Slice 2 evidence (landed):**
  - **Remaining callers migrated (task 3 complete):** `SetLocationPicker.mjs` (pick/forceModal object call), `LocationInput.html` (parent/local resolver), `ModalsController.html` (parent/local resolver + `globalHandleMapMenuAction` internal path in `MapView.html`) → `window.MapService.open`.
  - **Boot-time guard reworked:** `ModalsController.html`'s lazy wrapper now installs a guarded `window.MapService.open` (identity-checked against the real replacement) instead of the legacy global; `ensureMapFragmentReady` keys off `mapLeaflet.isOpenerRegistered` (a plain `MapService` check would early-return against the guard).
  - **Global entrypoint retired from active code:** `window.globalOpenMapView` is no longer an entry point — no active caller uses it. The symbol survives ONLY as a documented deprecated alias (`window.globalOpenMapView = window.mapLeaflet.openMap` in `MapView.html` + a delegating shim in `ModalsController.html`) because the legacy `DialogSavedLocation.html` / `savedLocationView.js` surface still calls it. That surface is scheduled for removal; deleting the alias is tied to it (`docs/legacy-manifest.json`).
  - **Comment-only surfaces:** `PluginsManager.html` (menu enablement comment) and `TripDesignerView.mjs` (transitive via `LocationInput`) needed no code change.

  **Remaining task 5:** `MapView.html` fragment still hosts the singleton modal + renderers. Caller audit now:

  | Caller | Status |
  |---|---|
  | `MapPanel` / `SavedRoutesPanel` (via `bootInlineMap`) | migrated (interface) |
  | `DiscoveryPanel`, `InsightCard.html` | migrated (`MapService.open`) |
  | `SetLocationPicker.mjs`, `LocationInput.html`, `ModalsController.html`, `MapView.html` (system menu) | migrated (`MapService.open`) |
  | `DialogSavedLocation.html`, `savedLocationView.js` | deprecated alias only (surface scheduled for removal) |

### PR-A8 — Legacy RPC inventory burn-down 🚧 (slices 1–5 landed 2026-08-24)

**Priority:** P1 server architecture  
**Risk:** Medium/High 
**Scope:** `server/rpc/legacy.js`, `server/server.js`, individual domain handlers

Tasks:

- classify every inventory item as active, dead, duplicate, or migrated;
- add an owner and usage test for every active item;
- migrate one domain at a time into `server/rpc/*.js`;
- delete inventory entries immediately after replacement;
- fail closed when an item is not explicitly registered;
- remove the legacy handler only when the inventory is empty.

**Exit criteria:** `server/rpc/legacy.js` becomes empty and removable, rather than an indefinite compatibility registry.

**Slice 1 evidence (landed):**

- **First migration ✅:** `getLunarForecastData` moved from the legacy inventory (status `missing` — only the `LunarPhasePresenter` OBJECT is mirrored onto context, never a bare `context.getLunarForecastData`, so the legacy dispatcher failed closed with METHOD_NOT_REGISTERED on every call) into a new domain handler `server/rpc/astro.js` (`ASTRO_METHODS`). The handler delegates to the same `LunarPhasePresenter` the `showLunarPhaseDialog` render bridge uses, preserving the `{ forecast, location, weatherMode }` result contract; wired into the `/api/rpc` dispatch chain before legacy; the inventory entry was deleted immediately (43 → 42 documented legacy methods); the completeness gate (`legacy.tests.js`) now includes `ASTRO_METHODS`; new `server/rpc/astro.tests.js` covers delegation, 1-arg/2-arg forms, and fail-closed behavior; `LunarForecastPanel._fetchLunarLocationData` now consumes the object shape (`data.forecast`) so location-aware moonrise/set finally renders.
- **Remaining `missing` entries (all with live callers — migrate, don't de-allowlist):** `importGearBatch` + `importFullPackWizardLibrary` (gearClosetDialogs), `updateFavoriteNote` (DialogSavedLocation — scheduled for removal), `getIpLocation` (DialogSavedLocation — scheduled for removal), `getEnrichedRecentLocations` + `deleteRecentLocation` (RecentLocations).
  - **Slice 2 evidence (landed 2026-08-24):** `getGearLibraryFull` + `invalidateGearCache` migrated out of the legacy VM-context bridge (`server/rpc/legacy.js`) into `server/rpc/gear-items.js` (the `removalTarget` named in the original roadmap). They now run as direct domain-handler calls that delegate to the boot-time `GearRepository` instance — identical behavior to the old `context[method]` bridges, including the defensive `[]` / `not available` fallbacks — instead of crossing the legacy dispatch boundary. The corresponding `context.getGearLibraryFull` / `context.invalidateGearCache` boot shims in `server.js` were removed (no direct callers existed outside the RPC path).
  - **Slice 3 evidence (landed 2026-08-24):** `hasUserGearData` + `getCategoryValuesServer` migrated out of the legacy VM-context bridge into `server/rpc/gear-items.js` (same `removalTarget`). `hasUserGearData` preserves the exact read contract — `Promise.all` over `GearRepository.getClothingValues` / `getSleepValues` / `getMasterGearValues`, returning true when any sheet has more than the header row, false on repo-unavailable or any failure (the legacy false-on-error pattern). `getCategoryValuesServer` preserves the Phase-32 `[]` stub contract (no repo/db call). The corresponding `context.hasUserGearData` / `context.getCategoryValuesServer` boot shims in `server.js` were removed (no direct callers outside the RPC path). `gear-items.tests.js` covers delegation + graceful degradation for all four gear-library RPCs, and the completeness gate (legacy.tests.js) still asserts every allowlisted method is claimed by exactly one handler. (`server/rpc/rpc-methods.mjs` also defines these as an orphaned, un-imported module — left untouched as out-of-scope dead code.)
  - **Slice 5 evidence (landed 2026-08-24):** the six location RPCs (`reverseGeocode`, `validateLocation`, `fetchNearbyLocations`, `getIpLocation`, `getEnrichedRecentLocations`, `deleteRecentLocation`) and `importGearBatch` migrated out of the legacy VM-context bridge. `reverseGeocode`/`validateLocation` moved verbatim (provider reverse/forward geocode + Wikipedia enrichment, synthetic-label fallbacks) into a new domain handler `server/rpc/location.js` (`LOCATION_METHODS`), injected with `getWeatherService`/`externalFetch`/`getNearbyLocations` instead of reading `context` globals; `fetchNearbyLocations` delegates to the opentripmap-discovery backend (the same impl the legacy bridge mirrored onto `context`), with a safe stub fallback when the backend is unavailable; the three remaining location RPCs preserve their Phase-32 stub contracts. `importGearBatch` (a `missing` entry whose only prior intent was the orphaned `rpc-methods.mjs` no-op stub) preserves that exact success-stub contract in `gear-items.js`. The corresponding `context.reverseGeocode` / `context.validateLocation` / `context.fetchNearbyLocations` boot shims in `server.js` were removed (no direct callers outside the RPC path). The legacy inventory is now **32 documented methods**; `location.tests.js` + `gear-items.tests.js` cover delegation + graceful degradation, and the completeness gate still asserts every allowlisted method is claimed by exactly one handler.
  - **Next candidates:** `importFullPackWizardLibrary` (gearClosetDialogs batch import — `missing`, needs a real impl or de-allowlist), then the remaining inventory (mission-state, planner, misc stubs). Each is migrated into its domain handler as it is picked up.

### PR-A9 — Retire request-time template evaluation

**Priority:** P1 security/build architecture  
**Risk:** High 
**Scope:** `server/legacy/render-template.mjs`, `server/build-legacy-pipeline.js`, `server/server.js`, template-rendered dialogs

Tasks:

- separate build-time include resolution from request-time rendering;
- migrate `DialogSavedLocation`, Astro, Lunar, and any remaining request-time pages;
- require a trusted template input test for any temporary remaining evaluator call;
- instrument usage and fail CI on new consumers;
- delete evaluator and compatibility helpers when usage reaches zero.

**Exit criteria:** no request-controlled or request-time behavior depends on a dynamic template evaluator.

### PR-A10 — Reduce `index-shell.html` runtime assembly

**Priority:** P1 maintainability  
**Risk:** Medium 
**Scope:** shell entry, ESM modules, classic script blocks, build pipeline

Tasks:

- document the current dependency graph;
- move one subsystem at a time to real ESM imports;
- replace include-order reliance with explicit boot contracts;
- reduce classic scripts and module-block includes;
- add a cycle/order test for remaining compatibility includes;
- lower the GAS/classic baseline after each completed slice.

**Exit criteria:** `index-shell.html` is a thin entry composition module rather than the application runtime linker.### PR-A11 — Output-boundary/XSS audit ✅ DONE (2026-08-10)

**Priority:** P1 security  
**Risk:** High  
**Scope:** legacy HTML, `innerHTML`, inline handlers, `srcdoc`, map popups, shared cards, email/template output

**Evidence:**

- **5 sink surfaces hardened** (each escape ordered for its context — HTML text, attribute, JS-string-in-attribute with backslash-doubling and `&`-first double-decode guard, CSS `url()`):
  - `src/legacy/AllGearManagerComponent.mjs` — protocol validation (`http(s)`/`data:image/` allowlists, case-normalized) on `item.url` href / `item.imgUrl` src before escaping;
  - `src/components/gearLogicActions.mjs` — gear `name` now `_escHtmlText` for display and `_escJsAttr` (backslash-first, quote+attr escaped) for the inline delete handler;
  - `src/views/SituationReportView.mjs` — `loc.name`/`loc.details`/`loc.category` HTML-escaped, onclick name values JS-attr-escaped, `loc.wiki` http(s)-validated, `loc.img` protocol-validated + quote-percent-encoded for `url()`;
  - `src/panels/StatsPanel.mjs` — chart tooltip label/value/unit escaped;
  - `src/panels/LunarForecastPanel.mjs` — `phase`/`dateStr`/`hint` no longer raw in the JS-string onclick; `_escJsAttr` added;
  - `src/components/MapView.html` + `src/components/mapLeaflet.js` — Leaflet tooltips render string content as HTML, so the 6 `bindTooltip` sinks (home-location name, POI point names, route origin/destination, Overpass OSM element names) now escape through a local `_escHtml` (5-char map); verified the remaining `bindPopup`/`bindTooltip` sites are static text or internally generated numeric names.
- **Data-URI hardening:** `data:image/` allowlists (href/src + CSS `url()`) narrowed to raster formats (`png|jpe?g|gif|webp|avif`) — script-capable `data:image/svg+xml` stays rejected.
- **Two blocking regression gates wired into `npm test`:**
  - `scripts/audit-output-boundary.tests.js` — literal-token source scan (50 assertions) failing CI if dangerous URL schemes or raw payload shapes reappear in the fixed surfaces (including the map tooltip sinks);
  - `scripts/payload-regression.tests.js` — behavioral tests (75 assertions) importing the REAL helpers (`_escHtml*`, `_escJsAttr`, `_escJsonAttr`, `_isSafeHttpUrl`, `_isSafeImageUrl`, `_cssSafeUrl` — now exported from the three ESM sink files) plus a full hostile-`loc` `renderLocationCard` render; canonical `escapeHtml`/`escapeAttr` from `js/shared-modal/core.mjs` covered; closure-scoped helpers pinned by source shape.
- The GAS-include pipeline already strips `export` keywords, so the new exports are build-neutral (verified: `audit:gas-style` unchanged, all three files parse).

**Exit criteria met:** output safety is a measurable, blocking gate, not only a written rule.

### PR-A12 — Browser/E2E release gate

**Priority:** P1 production readiness  
**Risk:** Medium 
**Scope:** CI, browser tests, auth/storage/mobile flows

Tasks:

- add real-browser coverage for login/logout isolation;
- test CSRF and cookie behavior through the deployed topology;
- test cross-user cache isolation;
- test mobile inspector, focus restoration, offline/reconnect, and file import;
- record artifacts and separate unit/integration/audit/E2E commands;
- keep `npm test` as the fast baseline but do not treat it as browser coverage.

**Exit criteria:** the remaining release checklist items have reproducible browser evidence.

### PR-A13 — Complete mobile shell before Capacitor store work

**Priority:** P2 product/release  
**Risk:** Medium 
**Scope:** mobile shell, responsive CSS, touch targets, safe areas, offline states

Tasks:

- bottom navigation at phone widths;
- safe-area insets;
- 44px shell controls;
- predictable back/focus behavior;
- offline/error/retry surfaces;
- 320px/375px/768px/landscape test matrix.

**Exit criteria:** the web mobile experience is reliable before it is packaged into iOS/Android.

### PR-A14 — Widget ↔ plugin ownership contract + gallery visibility guard (✅ done 2026-08-05)

**Priority:** P0 correctness/governance
**Risk:** Low
**Scope:** `src/widgets/widget-catalogue.mjs`, `fixtures/plugin-surfaces.json5`, `DashboardView.mjs`, `PluginsManager.html`, new audit gate

**Problem:** the widget gallery silently hid widgets whose `pluginId` did not exist in the plugin catalog (`window.globalIsPluginEnabled` fails closed for unknown ids). Trip Preparation, Support the App, Travel Tips, Trail Tips, and Last Adventure were permanently invisible in the gallery; Lunar Phase, Skyline, and the Hydration & Nutrition widget responded to the wrong plugin toggle; `slot-pack-weight` had no gallery entry at all.

Landed:

- fixed stale `pluginId`s in `src/widgets/widget-catalogue.mjs` (trip-prep/support → `system`, tips/mission-tips → `tips`, last-adventure → `lastAdventure`, lunar-phase → `lunar`, skyline → `sky`);
- added the missing `slot-pack-weight` gallery entry (`gearManager`);
- split the Hydration Tracker surfaces out of `nutrition` into a dedicated `hydration` plugin (widget slot, deployed sidebar tab, AT hydration panel); no one-time migration was added — with no production users there is no prior `plugin_nutrition` state to preserve, so `plugin_hydration` simply defaults to enabled (2026-08);
- aligned the registry metadata (`WidgetCatalogue.mjs`), the dashboard static fallback maps, and the onboarding Pro preset;
- added `scripts/audit-widget-plugin-mappings.mjs` + tests, wired into `check:all`, `check:gates`, and the test suite;
- added `docs/widget-plugin-architecture.md` — the operating contract for plugins, widgets, the gallery, and the diagnosis checklist.

**Remaining ambiguity:** `slot-elevation` (Elevation Profile) has no `surfaces.widget` declaration; the dashboard treats it as always-on while the gallery gates it by `map`. Tracked by the audit's explicit allowlist; product decision required to declare real ownership.

**Exit criteria:** met — every gallery widget maps to a real, surface-declared plugin; a widget whose owning plugin is disabled never appears, and a widget owned by an enabled plugin always appears in the gallery.

## 8. Performance audit (2026-08-23)

Static analysis of client-side shell, views, widgets, services, panels, stores, and the server RPC layer. Key risks: unbounded event-bus listener maps, expensive stack-trace generation in cache hot paths, unbounded in-flight promise dedup on network failure, synchronous `localStorage` jank, response-body cloning overhead in the fetch wrapper, and document-level listener leaks across panel transitions.

### 8.1 HIGH-severity findings

| # | Finding | Location |
|---|---------|----------|
| 8.1.1 | `AppEventBus._listeners` / `_onceLists` grow monotonically; nothing removes listeners when a view/panel unmounts unless the consumer explicitly calls the returned `off()`. | `src/shell/AppEventBus.mjs` |
| 8.1.2 | `new Error().stack` is generated on every cache miss in `app-cache.mjs` and `cached-rpc.mjs`, even when telemetry is disabled. | `js/app-cache.mjs`, `js/cached-rpc.mjs` |
| 8.1.3 | `_pending` dedup map in `cached-rpc.mjs` has no timeout; a failed or abandoned request leaves a leaked promise key forever. | `js/cached-rpc.mjs` |
| 8.1.4 | `BaseWidget.container` accepts `opts.onclick` and emits an inline `onclick="..."` attribute — XSS surface and forces inline handlers instead of `addEventListener`. | `src/views/widgets/BaseWidget.mjs` |

### 8.2 MEDIUM-severity findings

| # | Finding | Location |
|---|---------|----------|
| 8.2.1 | `SetLocationPanel` poll lifetime is owned by the consumer's `stop()` return value; if the consumer forgets to call it, the poll runs forever. | `src/panels/SetLocationPanel.mjs` |
| 8.2.2 | `WindowNetworkMonitorService` calls `response.clone().arrayBuffer()` on every sampled fetch, reading the entire response body into memory on the main thread. | `src/services/WindowNetworkMonitorService.mjs` |
| 8.2.3 | `localStorage` reads/writes are synchronous and block the main thread; `ids.mjs` writes the version marker on every `loadWidgetVisibility()` call. | `src/widgets/ids.mjs`, `js/app-cache.mjs` |
| 8.2.4 | `widget-persistence.mjs` stores a `_timeout` on the DOM node; if the node is removed without calling `destroy()`, the timer leaks. | `src/widgets/widget-persistence.mjs` |
| 8.2.5 | Multiple views/panels add `document.addEventListener` listeners without guaranteed `removeEventListener` on unmount. | `src/views/`, `src/panels/` |

### 8.3 LOW-severity findings

| # | Finding | Location |
|---|---------|----------|
| 8.3.1 | Server `context` proxy mirrors `globalThis` in legacy RPC paths. | `server/rpc/legacy.js` |
| 8.3.2 | No `WeakMap`/`WeakSet` for component-local state; registries use plain objects that never GC. | `src/stores/appDataStore.mjs`, `src/services/ConnectionMonitor.mjs` |
| 8.3.3 | `JSON.stringify`/`JSON.parse` in frequent cache key construction and localStorage round-trips. | `js/cached-rpc.mjs`, `js/app-cache.mjs` |
| 8.3.4 | Legacy `td_widget_placement` key is never cleaned up on boot; `td_widget_visibility_version` is written on every load even when unchanged. | `src/widgets/ids.mjs` |
| 8.3.5 | `PluginEventBus.emit()` takes a defensive copy of the subscriber list on every emission. | `js/plugin-event-bus.mjs` |
| 8.3.6 | Server RPC `legacy.js` `context` proxy has a write path that bypasses the documented read-only contract. | `server/rpc/legacy.js` |

### 8.4 Recommendations (prioritized)

| Priority | Action | Target File(s) | Status |
|----------|--------|----------------|--------|
| **P0** | Gate `new Error().stack` behind a runtime flag in `app-cache.mjs` and `cached-rpc.mjs` | `js/app-cache.mjs`, `js/cached-rpc.mjs` | ✅ Done (2026-08-24) |
| **P0** | Add `_pending` timeout/eviction in `cached-rpc.mjs` | `js/cached-rpc.mjs` | ✅ Done (2026-08-24) |
| **P1** | Store `globalAppEventBus.on()` unsubscribe handles in view module scope and call them in `globalUnmount*View()` | `src/views/ActiveTripView.mjs`, `src/views/DashboardView.mjs` | ✅ Done (2026-08-24) |
| **P1** | Remove `opts.onclick` from `BaseWidget.container` and require `addEventListener` | `src/views/widgets/BaseWidget.mjs` | ✅ Done (2026-08-24) |
| **P1** | Audit every `document.addEventListener` for matching `removeEventListener` on unmount | `src/views/`, `src/panels/` | 🚧 Partial (GearOptimizerWidget + ActiveTripView + DashboardView fixed; remaining widgets use bound-once or widget-local patterns) |
| **P2** | Debounce and batch `localStorage` writes; async-boot-read all keys | `js/app-cache.mjs`, `src/widgets/ids.mjs`, `src/stores/appDataStore.mjs` | 🚧 Partial (`app-cache.mjs` writes debounced at 50ms; `ids.mjs` version-write optimized) |
| **P2** | Tie `SetLocationPanel` poll lifetime to DOM node, not consumer `stop()` | `src/panels/SetLocationPanel.mjs` | Open |
| **P2** | Gate `response.clone().arrayBuffer()` in `WindowNetworkMonitorService` behind size threshold or switch to stream counting | `src/services/WindowNetworkMonitorService.mjs` | ✅ Done (2026-08-24) |
| **P3** | Replace `AppCache._evictOldest` O(n²) scan with sort-based eviction | `js/app-cache.mjs` | ✅ Done (2026-08-24) |
| **P3** | Migrate subscriber registries to `WeakMap`-keyed by component instance | `src/stores/appDataStore.mjs`, `src/services/ConnectionMonitor.mjs` | Open |
| **P3** | Remove legacy `td_widget_placement` key on boot; stop writing `td_widget_visibility_version` when version is unchanged | `src/widgets/ids.mjs` | ✅ Done (2026-08-24) |

### 8.5 What looks healthy

- **RPC allowlist + domain handlers:** The transport owns auth, schema, and allowlisting. Domain handlers are pure functions over `(args, userId, db)`. No memory leaks in the server request path.
- **Widget registry mount/unmount contract:** `WidgetRegistry.mjs` explicitly stores `unmount` per widget and calls it on `unmountSlots()`. This is the correct pattern.
- **TTL cache with bounded size:** `AppCache` caps at 200 entries and evicts by timestamp. The eviction algorithm was replaced with a sort-based O(n log n) approach (2026-08-24).
- **ConnectionMonitor lifecycle:** `start()`/`stop()` properly install/remove window and connection listeners. No leak on repeated start/stop cycles.
- **WindowNetworkMonitorService timer cleanup:** Both `_flushTimer` and `_sampleTimer` are cleared on `stop()`. Good.
- **WindowNetworkMonitorService body-read gated:** `response.clone().arrayBuffer()` is now gated behind a `Content-Length` check with a 1 MiB threshold; responses without a length header or within the threshold still get accurate byte counts, while large file/image downloads skip the main-thread body read (2026-08-24).
- **AppCache writes debounced:** `_writeStore` is now called via `_scheduleWrite` with a 50ms debounce in `app-cache.mjs`, batching rapid `put()`/`invalidateMethod()` calls into a single `localStorage.setItem` and reducing main-thread jank during boot and widget remounts (2026-08-24).
- **Cache telemetry gated:** `new Error().stack` generation in `app-cache.mjs` and `cached-rpc.mjs` is now gated behind `window.__cacheLogEnabled` (default `false`), eliminating the hot-path GC pressure during normal operation (2026-08-24).
- **BaseWidget.container sanitized:** The inline `onclick` attribute path was removed from `BaseWidget.container`; all widget event wiring must use `addEventListener` in `mount()`/`unmount()` (2026-08-24).
- **ActiveTripView unmount cleanup:** `globalUnmountActiveTripView` now unsubscribes the `plugin:toggled` listener and clears `globalAppEventBus` on view unmount, preventing listener leaks across mode transitions (2026-08-24).
- **DashboardView unmount cleanup:** `globalUnmountDashboardView` now unsubscribes the `plugin:toggled` listener on unmount, preventing listener leaks across view transitions (2026-08-24).
- **GearOptimizerWidget listener cleanup:** The widget now stores its `storage` and `td:gear-closet-changed` listener references and removes them in `unmountGearOptimizerWidget`, fixing a global listener leak (2026-08-24).
- **Widget visibility version write optimized:** `loadWidgetVisibility()` now removes the legacy `td_widget_placement` key on boot and only writes `td_widget_visibility_version` when the stored version differs, eliminating redundant localStorage writes (2026-08-24).

## 9. Recommended order

Do not start by deleting all `Tab_*` or `DialogSavedLocation`. PR-A1 (stale include + `TripMainView` classification) is **done** — the dormant result-view chain was removed as a complete slice. The remaining safest order is:

```text
1. ✅ PR-A1  stale include + TripMainView classification (done 2026-08-05)
2. 🚧 PR-A2  continue executable legacy manifest + source-to-generated mapping validation
3. ✅ PR-A3  raw API-key provider boundary (done 2026-08-10 — all providers server-owned, legacy route stripped, regression gate added)
4. ✅ PR-A4  remove server currentUser writer (done 2026-08-10 — ALS-only identity, mirror retired, concurrency regression strengthened)
5. ✅ PR-A11 output-boundary/XSS audit (done 2026-08-10 — 5 sink surfaces hardened; output-boundary source gate + behavioral payload regression wired into `npm test`)
6. PR-A5  DialogSavedLocation migration
7. 🚧 PR-A7  map convergence (slices 1–2 landed 2026-08-10 — deep interface `mapLeaflet.openMap` + `MapService.open` named surface; `globalOpenMapView` reduced to a deprecated alias for the legacy DialogSavedLocation surface; fragment deletion pending)
8. 🚧 PR-A6  retire the remaining legacy result-view orchestration (null-safe compatibility slice landed 2026-08-06)
9. 🚧 PR-A8  legacy RPC burn-down (slices 1–5 landed 2026-08-24 — getLunarForecastData → server/rpc/astro.js; getGearLibraryFull + invalidateGearCache + hasUserGearData + getCategoryValuesServer + importGearBatch → server/rpc/gear-items.js; reverseGeocode + validateLocation + fetchNearbyLocations + getIpLocation + getEnrichedRecentLocations + deleteRecentLocation → server/rpc/location.js; 32 documented legacy methods, regression tests green)
10. PR-A9 request-time template evaluator retirement
11. PR-A10 index-shell/GAS reduction
12. PR-A12 browser/E2E release gate
13. PR-A13 mobile shell hardening
14. ✅ PR-A14 widget↔plugin ownership contract + gallery visibility guard (done 2026-08-05)
```

This order front-loads security and correctness, then removes the largest coupled legacy surfaces, then reduces the build/runtime compatibility layer.

## 10. Definition of “good enough”

The architecture can be called **migration-complete** when all of the following are true:

- no raw provider credentials are exposed through broad browser globals;
- ALS is the only server request identity source;
- every legacy RPC item has been migrated or explicitly retired;
- no request-time dynamic template evaluator remains;
- the legacy manifest has no unverified active entries and its schema accepts every declared disposition used by the inventory;
- GAS includes and classic script blocks are either zero or limited to documented build infrastructure with a finite retirement plan;
- `index-shell.html` no longer provides accidental runtime dependency ordering;
- `window.*` globals are limited to a small documented compatibility surface;
- `DialogSavedLocation`, `MapView`, `AllGearManager`, and old dialogs are either deleted or clearly retained as bounded adapters;
- `Tab_*` files have one canonical owner or are removed as a complete dormant route (✅ satisfied by PR-A1);
- output-boundary security checks are blocking;
- browser/E2E tests cover auth, storage isolation, CSRF, offline/reconnect, and critical mobile flows;
- deployment, rollback, signing, and production configuration have been verified.

The repository is not at that point yet. It is in a healthy but incomplete transition, with the migration controls in place and several high-value seams still open.

## 11. Files changed by this audit

PR-A1 (landed after the initial snapshot) changed: deleted `src/views/TripMainView.html`, the five `src/components/Tab_*` files, `src/components/MissionResultsStepper.html`, `src/components/MainHeader.html`, and `js/app.init.mjs`; de-allowlisted `addAstroEventToCalendar` in `server/rpc/legacy.js` + `server/rpc-schemas.js`; removed the `app.init.mjs` exemption in `scripts/audit-test-coverage.mjs`; extended `scripts/audit-html-orphans.mjs` (missing-include-target check) + its tests; regenerated `scripts/gas-style-baseline.json` and `scripts/window-namespace-repo-baseline.json`; and updated this document. The initial audit itself added only this document.

The 2026-08-06 PR-A2 follow-up changed `src/views/index-shell.html` to name `src/services/HydrationService.mjs` explicitly and added a focused include regression in `scripts/audit-html-orphans.tests.js`. The subsequent mapping slice added manifest-backed checks for the HTML bundle, fragment, and Styles source-to-generated relationships; caller/replacement validation and removed-entry reappearance checks remain open.

The 2026-08-06 PR-A6 continuation removed `src/views/ResultDisplayView.html` from the application, migrated DashboardController/index-shell refresh and resume callers to `globalEnterTripMode()`, moved the surviving weather-style helpers into `src/utils/UiRenderers.html`, and added shell assertions preventing the renderer from returning. The follow-up caller slice migrated active-trip Journal, Situation Report, and rail navigation callers to `globalEnterTripMode()`; Environment navigation intentionally remains on the mode-neutral compatibility adapter because it is also reachable from dashboard contexts. The next cleanup removed the last active `#result-view` DOM/style guards from NavigationController and DashboardController, leaving only the compatibility adapter itself. `TripCommonCard.html` remains an active shared mission-card module.

## References

- `AGENTS.md`
- `docs/legacy-manifest.json`
- `docs/roadmap-status.json5` (the machine-readable source of truth for PR-R0–R5 status; the old `docs/architecture-security-ux-remediation-roadmap.md` markdown was retired)
- `docs/runbooks/release-blocker-checklist.md`
- `docs/threat-model.md`
- `docs/god-file-decomposition-plan.md`
- `docs/mobile-shell-audit.md`
- `src/views/index-shell.html`
- `src/views/DialogSavedLocation.html`
- `src/views/ActiveTripView.html`
- `src/views/ActiveTripView.mjs`
- `src/components/MapView.html`
- `src/components/AllGearManager.html`
- `src/legacy/*`
- `server/server.js`
- `server/rpc/legacy.js`
- `server/legacy/render-template.mjs`
- `scripts/audit-gas-style.mjs`
- `scripts/audit-window-namespace.mjs`
- `scripts/audit-backup-artifacts.mjs`
- `scripts/audit-static-surface.mjs`
- `scripts/audit-secrets.mjs`
