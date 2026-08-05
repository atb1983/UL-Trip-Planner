# Trip Dialed Architecture, Security & Legacy Audit

**Date:** 2026-08-05  
**Status:** Current-state assessment  
**Scope:** Architecture, security controls, GAS/include migration, legacy surfaces, removal candidates, and follow-up PRs  
**Decision:** The repository is **not yet fully clean or production-ready**. Core security foundations are present, but substantial compatibility and release debt remains.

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
AsyncLocalStorage identity             globalThis.currentUser mirror
Masked API-key DTOs                    window.currentPluginsApiKeys exception
Shared-modal and MapPanel             legacy modal/iframe/map flows
```

### Overall verdict

| Area | Verdict | Meaning |
|---|---|---|
| Backend security foundation | **Good foundation, not closed** | Important controls exist, but production verification and legacy secret/context cleanup remain |
| Server architecture | **Improved, still too concentrated** | `server/server.js` is smaller than the historical version but remains a large compatibility composition root |
| Frontend architecture | **Mixed** | Modern shell/panels/widgets coexist with a large inline/include runtime |
| GAS/include migration | **Not complete** | Audit passes against a baseline, but 145 includes and 86 classic script blocks remain |
| Window namespace | **Contained but very large** | 1,103 symbols and 2,878 references; containment is not retirement |
| API-key exposure | **Open security migration** | `window.currentPluginsApiKeys` is still consumed by many active surfaces |
| Per-request identity | **Partially migrated** | ALS is authoritative for migrated paths, but the server still writes the compatibility global mirror |
| Old-looking files | **Many are active** | `Tab_*` and `DialogSavedLocation` cannot be deleted by filename alone |
| Removal safety | **Needs caller-first migrations** | Delete only after runtime reference, build, route, and test verification |
| Production readiness | **No** | Deployment verification, offline resilience, browser/E2E coverage, and legacy cleanup remain |

The right strategy is not a broad deletion sweep. It is a sequence of vertical-slice migrations followed by deletion PRs with explicit caller and build gates.

## 2. Evidence and audit snapshot

The following checks were run during this review on 2026-08-05:

| Check | Result | Current evidence |
|---|---|---|
| `npm run audit:gas-style` | Pass | 100 HTML files; 145 GAS includes; 86 classic script blocks; 66 ESM module includes tracked but not gated |
| `npm run audit:backup-artifacts` | Pass | 0 backup artifacts found in source tree |
| `npm run audit:static-surface` | Pass | Public roots, route guards, and fixture allowlist passed |
| `npm run audit:secrets` | Pass | No tracked environment files or obvious secret material found |
| `npm run audit:window-namespace` | Pass / informative | 1,103 distinct symbols; 2,878 references; 546 monolithic symbols; 557 drift candidates |
| `npm run audit:server-routes` | Pass | No unresolved server HTML-page paths |
| `npm run audit:test-coverage` | Pass / report | 15 of 18 source files covered: 83.3%; 0 high-risk uncovered files |
| `npm run audit:html-orphans` | Pass | 130 source HTML files balanced; no orphan or unbalanced script defects |
| `npm run check:html-scripts` | Pass | 144 inline scripts parse |
| `npm run audit:parse5-fragile` | Pass | No fragile comment regions found |
| `npm run check:mirror-pairs` | Pass / limited scope | No `.mjs` + `.js` mirror pairs detected by the current checker; this does not prove every source-to-generated mapping is correct |

**Important limitation:** `audit:html-orphans` checks HTML/script structure and orphan-style conditions; it does not prove that every GAS include target exists. The missing `Tab_Briefing_v2` path therefore remains a separate correctness finding despite the passing audit.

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

### 4.2 Open security concern: `window.currentPluginsApiKeys`

This is the clearest unresolved security issue.

Active consumers include:

- `src/utils/GlobalCore.html`;
- `src/components/PreferencesPanel.html`;
- `src/components/ApiKeyWarning.html`;
- `src/components/PluginsManager.html`;
- `src/panels/ApiKeysPanel.mjs`;
- `src/panels/MapPanel.mjs`;
- `src/components/MapView.html`;
- `src/components/inspirationWidget.js`;
- `src/legacy/ApiKeyManager.mjs`;
- `src/shell/chrome/ChromeMounts.mjs`.

The repository policy explicitly calls this a temporary migration exception. The concern is not only whether the key is encrypted at rest. Once a raw provider key is placed into a broad browser global, any script in that page can potentially read it. The global also spreads credential knowledge across unrelated panels and legacy code.

**Verdict:** security foundation exists, but this item is not closed.

**Target:** provider calls should be server-owned wherever feasible. The browser should receive only configured/masked status, not raw credentials.

### 4.3 Open identity concern: `globalThis.currentUser`

AsyncLocalStorage is present and concurrency tests exist. That is the correct server-side direction. However, `server/server.js` still writes both:

- `context.currentUser`;
- `globalThis.currentUser`.

Browser and compatibility consumers still read `window.currentUser`, including shell chrome, profile/crew panels, system/modals controllers, sponsor logic, and legacy services.

This means the architecture has an authoritative identity path and a compatibility mirror at the same time. The compatibility mirror remains a risk because it increases ambient state and makes it harder to prove that every path is request-safe.

**Verdict:** improved, but not fully migrated.

**Target:** pass explicit user identity or a narrow user-context interface into migrated modules; remove the server global writer after final callers are migrated; retain only a documented browser compatibility adapter until then.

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

The latest audit reports:

- 145 GAS includes;
- 86 classic script blocks;
- 66 ESM module includes tracked separately.

The audit passes because the current counts are within the baseline. This means “no new legacy growth,” not “legacy removed.”

`src/views/index-shell.html` still acts as a large manually ordered runtime assembly. It includes styles, shell, compatibility services, classic scripts, controllers, onboarding, views, panels, and widgets. That is the central migration hotspot.

### 5.2 Window namespace is contained, not clean

The namespace audit reports:

- 1,103 distinct symbols;
- 2,878 total `window.X` references;
- 546 symbols declared in one file;
- 557 symbols declared in more than one file.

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

### 6.2 `Tab_*` files

The current source tree contains:

- `src/components/Tab_Briefing.html`;
- `src/components/Tab_Gear.html`;
- `src/components/Tab_Summary.html`;
- `src/components/Tab_Journal.html`;
- `src/components/Tab_Completed.html`.

The legacy-looking `TripMainView.html` includes:

```html
<?!= include('src/components/Tab_Briefing_v2'); ?>
<?!= include('src/components/Tab_Gear'); ?>
<?!= include('src/components/Tab_Summary'); ?>
<?!= include('src/components/Tab_Journal'); ?>
<?!= include('src/components/Tab_Completed'); ?>
```

But `Tab_Briefing_v2.html` does not exist in the current source tree. This is a concrete stale reference that deserves its own cleanup investigation. It may be in a dormant/legacy view, but it should not remain ambiguous.

The other four existing tabs are not safe to delete yet because:

- they are included by `TripMainView.html`;
- `NavigationController.html` switches `#view-*-tab` elements;
- `MissionResultsStepper.html` targets the same tab IDs;
- other views and cards reference completed/gear/tab behavior;
- tests and generated output preserve the legacy result-view contract.

**Recommended decision:**

- Do not delete `Tab_Gear`, `Tab_Summary`, `Tab_Journal`, or `Tab_Completed` in a cleanup-only PR.
- First determine whether `TripMainView.html` is still a reachable production route or only a dormant compatibility surface.
- If dormant, add a stale-entry PR that removes the entire unreachable result-view chain together: `TripMainView`, its tab includes, tab-specific CSS, related navigation handlers, and path references. Do not delete individual tabs while retaining the parent.
- If active, migrate the complete result-view surface to the shell/panel architecture and delete the tabs only after parity tests.
- Resolve or remove the nonexistent `Tab_Briefing_v2` include as part of that same decision.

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
| `src/components/MapView.html` | Active fragment; `globalOpenMapView` has many callers | Migrate callers to MapPanel, then retire fragment |
| `src/panels/QuickMapPanel.mjs` | Active include and public QuickMapPanel global surface | Decide whether it is a distinct lightweight overlay; merge or retain explicitly |
| `src/components/WidgetsPanel.html` | Active shell include; extracted widget modules coexist | Finish orchestration extraction |
| `src/components/PreferencesPanel.html` | Active large legacy surface; `.mjs` target exists | Move state/credential access to the modern panel/store; retain bridge temporarily |
| `src/utils/GlobalCore.html` | Active broad compatibility utility surface | Split by concern; do not delete wholesale |
| `src/utils/UiRenderers.html` | Active modal compatibility helpers | Migrate callers to shared-modal; then retire |
| `src/views/AstroEventsDialog.html` | Legacy dialog; CelestialOutlookPanel is the target | Migrate callers and delete after route/use verification |
| `src/views/LunarPhaseDialog.html` | Legacy dialog; LunarForecastPanel is the target | Migrate callers and delete after route/use verification |
| `src/legacy/ApiKeyManager.mjs` | Active authenticated compatibility script | Retain until API-key panel no longer needs it |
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

### PR-A1 — Remove the stale `Tab_Briefing_v2` reference and classify `TripMainView`

**Priority:** P0 correctness  
**Risk:** Medium  
**Scope:** `src/views/TripMainView.html`, related route/navigation/build references, tests

Tasks:

- determine whether `TripMainView.html` is reachable from the current server/shell;
- if it is active, replace the missing include with the canonical briefing surface and add a build test;
- if it is dormant, quarantine or remove the entire parent result-view chain, not just individual tabs;
- remove dead navigation/storage contracts only after caller verification;
- add a test that no source include points to a missing file.

**Exit criteria:** no missing include path remains; the view is either active with a tested owner or removed as a complete slice.

### PR-A2 — Make the legacy manifest executable and path-accurate

**Priority:** P0 governance  
**Risk:** Low/Medium  
**Scope:** `docs/legacy-manifest.json`, audit scripts, CI

Tasks:

- validate every `entries[].path` exists or appears in `removed[]`;
- validate every listed caller and replacement path where machine-checkable;
- extend the manifest schema so every declared disposition is valid, including the currently used `canonical` value, or rename that value to an approved disposition;
- add `active`, `transitional`, `orphan-candidate`, `generated`, and `removed` states;
- distinguish “retained compatibility” from “not yet investigated”;
- require an owner, removal condition, and last-verified date for active legacy entries;
- fail CI when a removed entry reappears without an explicit migration update;
- add a direct source-to-generated mapping check for known public mirrors and fragments instead of relying only on the current mirror-pair heuristic.

**Exit criteria:** the manifest is an executable inventory rather than documentation that can drift.

### PR-A3 — API-key provider boundary: remove raw browser key consumers

**Priority:** P0 security  
**Risk:** High  
**Scope:** provider adapters, `ApiKeysPanel`, `GlobalCore`, `MapView`, `MapPanel`, inspiration, server RPC/provider paths

Tasks:

- inventory every raw-key consumer;
- migrate one provider vertical slice to a server-owned call;
- change the browser contract to masked/configured status only;
- remove raw key fields from `window.currentPluginsApiKeys` incrementally;
- add response, log, and browser-global regression tests proving raw keys do not escape;
- update the legacy manifest and release checklist.

**Exit criteria:** no active feature requires raw provider keys in a broad browser global.

### PR-A4 — Retire the server `globalThis.currentUser` writer

**Priority:** P0 security/concurrency  
**Risk:** High 
**Scope:** `server/server.js`, `server/user-context.js`, compatibility adapters, legacy consumers

Tasks:

- inventory all server readers and browser readers separately;
- pass explicit user identity into remaining service/repository seams;
- keep a narrow compatibility adapter only for unmigrated browser consumers;
- add a runtime assertion/metric that identifies any remaining server reader before changing the writer contract;
- remove `context.currentUser` and `globalThis.currentUser` writes from server request handling only after the reader inventory is empty or every reader is behind the approved adapter;
- retain and expand overlapping two-user concurrency tests;
- update `Utils/UserContext.mjs`/browser compatibility access only at the documented seam.

**Exit criteria:** ALS is the only server request identity source; browser fallback is isolated and measurable.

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

### PR-A6 — TripMainView and Tab surface decision

**Priority:** P1 architecture  
**Risk:** Medium 
**Scope:** `TripMainView`, `Tab_*`, `NavigationController`, `MissionResultsStepper`, legacy result-view CSS/tests

Tasks:

- establish whether the result-view is a live route, dormant compatibility page, or dead source;
- if live, migrate it as one vertical slice to shell/panels;
- if dormant, remove the complete chain and its stale storage/handlers;
- do not delete individual tabs while parent and navigation contracts remain;
- add a route/build guard against reintroduction.

**Exit criteria:** one canonical trip-result architecture exists; the `Tab_*` set is either retired or explicitly owned.

### PR-A7 — Map convergence: retire `globalOpenMapView` and choose one map module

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

### PR-A8 — Legacy RPC inventory burn-down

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

**Exit criteria:** `index-shell.html` is a thin entry composition module rather than the application runtime linker.

### PR-A11 — Output-boundary/XSS audit

**Priority:** P1 security  
**Risk:** High 
**Scope:** legacy HTML, `innerHTML`, inline handlers, `srcdoc`, map popups, shared cards, email/template output

Tasks:

- inventory every user-controlled interpolation by output context;
- replace with `textContent`/DOM construction where possible;
- use reviewed escaping helpers where markup is required;
- add protocol validation for URLs;
- add regression tests for names, notes, locations, gear descriptions, and imported data containing HTML/script payloads;
- make the audit blocking for new findings.

**Exit criteria:** output safety is a measurable gate, not only a written rule.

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

## 8. Recommended order

Do not start by deleting all `Tab_*` or `DialogSavedLocation`. The safest order is:

```text
1. PR-A1  stale include + TripMainView classification
2. PR-A2  executable legacy manifest
3. PR-A3  raw API-key provider boundary
4. PR-A4  remove server currentUser writer
5. PR-A11 output-boundary/XSS audit
6. PR-A5  DialogSavedLocation migration
7. PR-A7  map convergence
8. PR-A6  TripMainView/Tab surface decision
9. PR-A8  legacy RPC burn-down
10. PR-A9 request-time template evaluator retirement
11. PR-A10 index-shell/GAS reduction
12. PR-A12 browser/E2E release gate
13. PR-A13 mobile shell hardening
```

This order front-loads security and correctness, then removes the largest coupled legacy surfaces, then reduces the build/runtime compatibility layer.

## 9. Definition of “good enough”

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
- `Tab_*` files have one canonical owner or are removed as a complete dormant route;
- output-boundary security checks are blocking;
- browser/E2E tests cover auth, storage isolation, CSRF, offline/reconnect, and critical mobile flows;
- deployment, rollback, signing, and production configuration have been verified.

The repository is not at that point yet. It is in a healthy but incomplete transition, with the migration controls in place and several high-value seams still open.

## 10. Files changed by this audit

This audit adds only this document. No application source, generated output, user data, or pre-existing work was changed.

## References

- `AGENTS.md`
- `docs/legacy-manifest.json`
- `docs/architecture-security-ux-remediation-roadmap.md`
- `docs/runbooks/release-blocker-checklist.md`
- `docs/threat-model.md`
- `docs/god-file-decomposition-plan.md`
- `docs/mobile-shell-audit.md`
- `src/views/index-shell.html`
- `src/views/TripMainView.html`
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
