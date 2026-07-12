# Architecture + UX — UL Trip Planner Master Plan

> **Status:** Single source of truth. Architecture + UX in one doc. Updated per-PR; see §15 (Maintenance Protocol).
>
> **Last updated:** Phase 51 / PR-N11 v1 SHIPPED + **§1.0 P-storage ✅ RESOLVED 2026-Q3** (Phase 6a §10.5 + `scripts/migrate-violators.mjs`: 50 → 4 namespace violators; central `Storage.mjs` abstraction + `eslint.config.mjs:49-153` no-restricted-globals ban on bare `localStorage.foo`; UX flows verified; §10.2 audit-localstorage-namespace numbers refreshed to current 713/98/4) + welcome extraction (`Component_FirstRunWelcome.html` carved out of `FirstRunHandler.html`; 4-step wizard + welcome-back now on `globalShowSharedModal` w/ `smc-onboarding-welcome` + `smc-onboarding-welcome-back`) + `.smc-header` polish (position:relative + z-index:2 + defensive border-radius; 4 review rounds caught 3 prior no-op fixes) + **Phase 45 45a SHIPPED** (rename-impact matrix landed in §8.5.1) + **Phase 45 45b SHIPPED** (4 `Global_*.html` suffix drops: `Global_PDF_Utils`→`Global_PDF`, `Global_Preference_Manager`→`Global_Preferences`, `Global_Journal_Utils`→`Global_Journal`, `Global_Roster_Service`→`Global_Roster`; build-propagation idempotency verified) + **Phase 45 45c SHIPPED** (`Component_LogicTuner/` folder consolidation: `Component_LogicTuner.html` + `Component_LogicTunerModal.html` → `Component_LogicTuner/` siblings; `server/build-legacy-pipeline.js:302` FRAGMENTS source string updated; `Dialog.html` L216/L219 includes path updated; 3 `js/api.service.tests.js` fileRead paths updated; build-propagation succeeded) + **Phase 45 45d SHIPPED** (`Onboarding/` folder reorganization: 5 files moved — `Wizard_TripSetup`→`Onboarding_Shell`, `Step_Dashboard`→`Onboarding_Home`, `FirstRunHandler`→`Onboarding_Handler`, `Component_FirstRunWelcome`→`Onboarding_Welcome`, `Component_OnboardingSpotlight`→`Onboarding_Spotlight`; `Dialog.html` L71/L224/L238/L239 includes updated; nested include chain `Onboarding_Shell:L101 → Onboarding_Home` preserved; perl-based cosmetic sweep landed — 32 stale comment refs across 11 files replaced [Dialog, Client_Tooltips, Styles, public/Styles, Component_PluginsManager, Component_LastAdventure, Component_ImportDialog, server/build-legacy-pipeline.js, server/server.js, Onboarding/*]; ZERO remaining stale refs; `npm test` + `npm run build:legacy` PASS; public/ rebuild idempotent). **Phase 45 CLOSED — all 4 sub-passes shipped (24 tracked changes: 11 renames + 13 file mods).** + **Phase 46 9.3.A/B/D/E partial SHIPPED** (Dialog.html `<head>` warms Inter + Outfit variable-font caches [Inter-Variable.woff2 + Outfit-Variable.woff2]; 3 × `<link rel="preload" as="fetch" crossorigin="anonymous">` warm-cache directives for the 3 heavy fragments [/fragments/logic-tuner.html + all-gear-manager.html + map-view.html ≈ 330KB pre-cached (post-build: 137.1 + 143.5 + 48.3 = 328.9 KB before first user interact]; inline loader CSS at top of `<head>` prevents FOUC during Styles.html parse race; `requestIdleCallback(handleFirstRun, { timeout: 2000 })` defers the first-run RPC from synchronous DOMContentLoaded to idle slot). 4 of 6 §9.3 sub-passes landed (9.3.A + 9.3.B + 9.3.D + 9.3.E); 9.3.C (cold/warm/conditional split) + 9.3.F (service worker) ⏳ deferred. Reviewer-flagged 5s → 2s `requestIdleCallback` timeout fix applied; ship signal ✅. PR-N12 deferred. + **Phase 6a §2.3 SHIPPED** (drop the `Config.mjs#APP_CONSTANTS{SCORE_THRESHOLDS, GEAR_WEIGHT_ESTIMATES}` hand-maintained mirror — solves the P-data drift risk in §1.0 by routing every read through a new dual-mode accessor `config-accessor.mjs` exporting `getThresholds()` + `getGearEstimates()`; top-level-await dual-mode (browser: `window.X`, Node: `server/config-loader.mjs`); 18 read sites updated across 5 .mjs consumers [WeatherProcessingService 6 · WarningService 4 · LogisticsEvaluator 1 · MissionPlanner 3 · SituationReportView 4]; `Config.mjs` shed the dual-mode loader + final TLA call + stale JSDoc paragraphs + `public/Config.mjs` mirror byte-identical; both `score-thresholds.tests.js` + `gear-weight-estimates.tests.js` rewritten — drop 3 Config.js-overlay vm tests, add accessor source-pin + Node-runtime tests + build-pipeline wiring pins; `server/build-legacy-pipeline.js` doc comments + both fixtures JSON5 `_meta` blocks updated; `npm test` + `npm run build:legacy` PASS; ship signal ✅). + **Phase 6a §2.3 6a.2 SHIPPED** (`ajv ^8.17.1` added to production deps per §2.2 fail-loud-at-server-boot target; 5 strict `fixtures/*.schema.json` with `additionalProperties: false` at every level + `required` enumerating every present-day fixture key + numeric ranges where the source docstring defines units (WIND km/h 0-200, RAIN % 0-100, THERMAL °C -50 to 60, UVI 0-15, PENALTY 0-100, WEIGHT 0-50); new fixture keys fail CI loud unless the matching schema is updated in the same PR; `scripts/validate-config.mjs` thin CLI emits a green/red summary table by default + `--validate-only` one-line CI summary; exit codes 0 OK / 1 invalid / 2 missing-fixture-or-schema mirror `scripts/check-inline-json5-drift.mjs` precedent; wired into `npm run check:all` so a stale fixture shape blocks CI + `prebuild:legacy` so `npm run build:legacy` blocks on the same; `scripts/validate-config.tests.js` lib + CLI integration test sweep; ship signal ✅) + **Phase 51 PR-N13 Rounds 1+2 SHIPPED** (5 fullscreen chart overlays migrated to `mountFullscreenChart` [smc-sky-timeline-fullscreen + smc-trends-fullscreen + smc-graph-{temperature|rain|wind}-fullscreen] + 3 sites migrated to `globalShowSharedModal` w/ canonical mounts — `smc-gear-loadout` / `smc-mission-deployed` / `smc-import-progress` — plus modal-openers extracted from `Global_Animation_Effects.html` to `Global_UI_Renderers.html` as `globalShowGearLoadoutModal()` + `globalShowMissionDeployedModal()` so the file is now ~70 LOC of pure animations vs the prior ~140 LOC mixing modals + animation; `npm test` + `npm run build:legacy` PASS; ship signal ✅). Round 1 also landed the missing `globalToggleIndividualGraphFullScreen` definition (was referenced by 6 inline-onclick strings in `SituationReportView.mjs` / `Dialog.html` / `public/index.html` but NEVER DEFINED — temperature / rain / wind fullscreen buttons were silently dead). Round 2 also caught a 320ms "ghost tick" window in `Dialog.html#globalStartImportFlow` where the polling `setInterval` kept firing after user-explicit close — fixed via a `MutationObserver({attributes: true, attributeFilter: ['data-open']})` cleanup pattern matching the proven `mountFullscreenChart` template. Cross-frame PR-N12 deferred behind browser smoke-test gate. + **Phase 24 PR-N13 §16 ADDED** (build-pipeline future direction; 16.4.a-e TODOs queued; §11.1 + §14 + §15.1 trigger list + top-of-doc stamp updated; §15.1 protocol followed). Update footnote at the bottom of this header on every PR that touches this doc.
>
> **Reading order:** Read top-to-bottom. Sections map left-to-right with later sections being the work-in-progress and roadmap.

---

## 0. TL;DR — what's shipping next

The single doc splits into **6 current-state sections** + **5 roadmap sections**. The roadmap updates on every PR (§15).

**Next PRs to ship (in priority order):**

| PR | Phase | Effort | What's in it |
|---|---|---|---|
| **41a-41h** | §7.5 (Phase 41 foundation) | ~1-2 days | 8 quick wins: reduce first-run to 2 steps + Live/Mock explainer + PRO badges + tier switcher + breadcrumbs + tighten lock messages + API what-is-this link + hold-to-confirm sign out |
| **46a, 46d, 46e** (small PR, safe) | §9 (Phase 46 boot) | ~2 days total | Dynamic `import()` for the 3 heavy fragments + preload critical font + defer `handleFirstRun()` to idle |
| **42c-42k** | §7.6 (Phase 42) | ~4-5 days | 11 items including the modal stack indicator + User Profile tab consolidation + lock-tab hover hints |
| **47a-g** | §10 (Phase 47 SRP) | ~8-10 days interleaved | Single-function SRP extractions one PR at a time (47a) per §10.4 pre-extraction checklist |

---

## 1. Current State — Data Loading + Pain Points

### 1.0 Current SYSTEM-LEVEL pain points

| # | Pain | Where it bites |
|---|---|---|
| ~~**P-data**~~ | ~~JSON5 SOTs had a hand-maintained mirror in `Config.mjs#APP_CONSTANTS.SCORE_THRESHOLDS`~~ → ✅ RESOLVED 2025-Q4 via Phase 6a §2.3 (`config-accessor.mjs` introduced; mirror retired across 5 .mjs consumers + 2 test surfaces) | §2 — ~~drift risk; both sides can be edited independently~~ — JSON5 now canonical, accessor is the read path |
| **P-theme** | ~400 inline `rgba(...)` literals across HTML files; no CSS-variable layer | §3 — theming is un-tractable; dark mode would mean a full re-render |
| ~~**P-storage**~~ | ~~20+ files each do their own `localStorage.getItem('trip_dialed_xyz')`; 50 namespace-violator keys found by the §10.5 audit~~ → ✅ RESOLVED 2026-Q3 via Phase 6a §10.5 (`Storage.mjs` central abstraction + `eslint.config.mjs:49-153` enforcement + `scripts/migrate-violators.mjs` bulk run); 50 → 4 violators remaining (`lastAdventureDismissed`, `lastApiResult`, `sampleDataImported`, `smc-fs-*`) | §10.5 — ~~implicit key-namespace contract, no central TTL~~ → node-level enforcement done (eslint ban on bare `localStorage.foo`); per-key TTL contract remains Phase 6g DEFERRED-PLAN. UX impact: filter forms + gear closet + import flow now routed through `Storage.glm` / `Storage.agm` / `Storage.importState` namespaces — refresh-resilience verified for the affected flows. |
| **P-offline** | No service worker; second visit identical to first | §6 — backcountry users can't draft trips offline |

§1.0 lists SYSTEM-LEVEL pain (code/config drift). §7.4 lists USER-FACING pain (what confuses the live user).

### 1.1 Data sources

| Source        | Where                                  | Loaded by                                | Cached how                       |
| ------------- | -------------------------------------- | ---------------------------------------- | -------------------------------- |
| MongoDB Atlas | `mongodb://.../trip-planner`           | `GearRepository.mjs`, `JournalService.mjs`, `server.js` | None (per-request)               |
| JSON5 SOTs    | `fixtures/*.json5`                     | `server/config-loader.mjs` (Node), build-time inline (browser) | None (re-read each import) |
| `process.env` | `.env`                                 | `Config.mjs` (`readEnv`)                 | n/a (immutable per boot)         |
| `localStorage` (client) | Browser storage               | 20+ files in HTML views | None (per-call read)    |
| `sessionStorage` / `req.session` | Express session + browser | `server.js` (express-session)            | Built-in (mongo store)           |

### 1.2 Data-loading topology

```
  Client (browser)
    │ service worker cache  ◄─── 2nd visit: ~300ms paint (after §9 lands)
    │ localStorage          ◄─── per-user state (TTL per resource)
    │ fetch
    ▼
  Edge (Cloudflare / Vercel CDN)
    │ static assets: immutable 1y
    │ /api/*        : no cache, or stale-while-revalidate
    ▼
  Server (Express on Node)
    │ server-side cache    ◄─── in-process LRU (30s-10min TTL)
    │ config-loader.mjs    ◄─── JSON5 SOT, validated at boot
    ▼
  MongoDB Atlas
    collections: trips · trip_logs · favorite_places · gear_logic_rules · feedbacks · users
```

### 1.3 Per-resource-type cache rules

| Resource                  | Cache layer             | TTL      | Invalidation                |
| ------------------------- | ----------------------- | -------- | --------------------------- |
| User's saved trips        | localStorage (per-user) | 1 day    | on write                    |
| User's favorites          | localStorage (per-user) | 1 day    | on write                    |
| User's API keys           | req.session (server)    | session  | on write                    |
| Weather forecast          | server cache + browser  | 15 min   | TTL + manual refresh button |
| Astronomy events          | server cache            | 12 h     | TTL                         |
| Lunar 60-day forecast     | server cache            | 10 min   | TTL                         |
| Score thresholds          | build-time (frozen)     | infinite | on `npm run build`          |
| Weather-gear config       | build-time (frozen)     | infinite | on `npm run build`          |
| THEME tokens              | build-time CSS vars     | infinite | on `npm run build`          |
| i18n message catalogs     | browser cache + SW      | 1 day    | on locale change            |

### 1.4 The single-API-per-layer rule

Every cache layer exposes ONE function per resource type — no "fast path" that bypasses the cache. Invalidation works (one place to bust) and the storage strategy can change underneath without rewriting call sites.

---

## 2. JSON5 Configuration — Centralize

### 2.1 Current state

```
fixtures/
├── score-thresholds.json5         (advisory / safety thresholds)
├── advice-content.json5           (recommendation copy)
├── weather-gear-config.json5      (weather → gear rule engine)
├── gear-weight-estimates.json5    (per-item kg lookup)
└── nutrition-config.json5         (kcal / hydration rates)
```

Each is loaded by:
- **Server (Node):** `server/config-loader.mjs` dynamic-imports on first read. `Config.mjs` does `await loadJson5()` at module top-level (the loader is pure ESM after the CJS→ESM conversion; sync CJS callers reach it via `require(esm)` interop, stable in Node 22+).
- **Browser:** `server/build-legacy-pipeline.js` inlines as `<script>window.SCORE_THRESHOLDS = {...};</script>`. Vite handles re-inlining in dev via the `htmlEmitPlugin` + `fragmentsEmitPlugin` (see `vite.config.mjs`). Both `window.SCORE_THRESHOLDS` + `window.GEAR_WEIGHT_ESTIMATES` are read by `config-accessor.mjs` at module-load (browser branch).

**Drift status (Phase 6a §2.3 closeout):** the prior `APP_CONSTANTS.SCORE_THRESHOLDS` + `APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES` mirror in `Config.mjs` is RETIRED. All 5 `.mjs` consumers (`WeatherProcessingService`, `WarningService`, `LogisticsEvaluator`, `MissionPlanner`, `SituationReportView`) now route through `config-accessor.mjs` which exports `getThresholds()` + `getGearEstimates()`. The JSON5 fixtures are the single source of truth.

### 2.2 Schema sketch (the shape `ajv` should validate)

```json5
// fixtures/score-thresholds.schema.json (target after Phase 6a)
{
  "type": "object",
  "required": ["WIND_ADVISORY", "WIND_CRITICAL", "RAIN_ADVISORY",
               "THERMAL_CRITICAL_HIGH", "PACK_WEIGHT_LIMIT"],
  "properties": {
    "WIND_ADVISORY":   { "type": "number", "minimum": 0, "maximum": 200 },
    "WIND_CRITICAL":   { "type": "number", "minimum": 0, "maximum": 200 },
    "RAIN_ADVISORY":   { "type": "number", "minimum": 0, "maximum": 100 },
    "THERMAL_CRITICAL_HIGH": { "type": "number", "minimum": -50, "maximum": 60 },
    "PACK_WEIGHT_LIMIT":     { "type": "number", "minimum": 0, "maximum": 50 }
  }
}
```

If a fixture fails validation at boot, server fails loud. No silent fallback.

### 2.3 Phase 6a — JSON5 SOT validation + dedup

- [x] ~~Remove `APP_CONSTANTS.SCORE_THRESHOLDS` + `APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES` from `Config.mjs`~~ ✅ SHIPPED (Phase 6a §2.3 closeout — accessor `config-accessor.mjs` introduced; the mirror fields are gone; 18 read sites + 2 test files updated)
- [x] Add `ajv` to dependencies ✅ SHIPPED — `ajv ^8.17.1` in `dependencies` (production dep, not dev — §2.2 fail-loud-at-server-boot target future-wires ajv into the server boot path; no `ajv-formats` needed since no schema requires semantic string formats like `uri`/`email`)
- [x] Create `fixtures/*.schema.json` for each fixture ✅ SHIPPED — 5 strict JSONSchemas (one per fixture) with `additionalProperties:false` at every level + `required` enumerating every present-day key + numeric ranges where the source docstring defines units (WIND km/h 0-200, RAIN % 0-100, THERMAL °C -50 to 60, UVI 0-15, PENALTY 0-100, WEIGHT 0-50). New keys fail CI loud unless the schema is updated in the same PR. Schemas live alongside the fixtures at `fixtures/<basename>.schema.json`
- [x] Add `npm run validate-config` script (CI-friendly --validate-only mode) ✅ SHIPPED — `scripts/validate-config.mjs` thin CLI; default mode emits a green/red sigil per fixture (5 rows: fixture / schema / status / key-counts / first error); `--validate-only` emits a single-line CI summary (`[validate-config] OK <basename>:ok` per row) for grep integration. Exit codes mirror `scripts/check-inline-json5-drift.mjs`: 0 OK / 1 invalid / 2 missing-fixture-or-schema. Wired into `npm run check:all` (the CI sweep includes `validate-config -- --validate-only`) + `prebuild:legacy` (so `npm run build:legacy` blocks on a stale fixture shape) + directly runnable via `node scripts/validate-config.mjs` for development. Test file `scripts/validate-config.tests.js` exercises the lib + every CLI exit-code surface.

---

## 3. Theme + Fonts

### 3.1 Theme tokens — current state

`Theme.mjs` exports a JS object with PALETTE, SEMANTIC, GEAR_CATEGORIES, ATMOSPHERE, VISUALIZATION. HTML inline styles use `rgba(...)` literals that don't reference the palette → theming is un-tractable until those literals are tokenized.

### 3.2 Target (Phase 6b-6c)

Emit a build-time `public/styles/theme.css` that defines `:root --color-*` custom properties, then sweep HTML inline styles to swap literals for `color-mix(in srgb, var(--color-gear-environment) 15%, transparent)`.

**Dark mode:** `prefers-color-scheme: dark` first (zero JS), manual toggle in follow-up.

### 3.3 Fonts — current state

`public/landing.html` (and others) reference `https://fonts.googleapis.com/css2?family=Inter:...`. External dep, CLS during load, no preload.

Inter + Outfit variable fonts are both SIL OFL and the Inter file is already in `public/assets/fonts/Inter-Variable.woff2`. Outfit also bundled there.

### 3.4 Target (Phase 6c-6d)

- [ ] Add `build-theme-css.mjs` that reads `Theme.mjs` → writes `public/styles/theme.css`; wire into npm run build
- [ ] Add `theme-tokens.mjs` helper: `const style = tokens('gear-environment', { alpha: 0.15 })`
- [ ] Sweep HTML inline styles to replace `rgba(46, 204, 113, 0.15)` → `color-mix(...)`
- [ ] Add `prefers-color-scheme: dark` overrides in `theme.css`
- [ ] Replace Google Fonts `<link>` in `Login.html`, `ForgotPassword.html`, `ResetPassword.html`, `Landing.html`, `public/landing.html` with local `@font-face`

---

## 4. Localization (i18n) — Plan, Don't Pain Later

### 4.1 Why plan now, even with one locale

Adding i18n AFTER strings are duplicated is a multi-week audit. Adding i18n BEFORE is a 1-day setup. Cost asymmetry is huge.

### 4.2 Target: `i18n` module + message catalogs

```js
// src/i18n/index.mjs (target after Phase 6e)
const catalogs = {
  en: await import('./locales/en.json', { with: { type: 'json' } }),
  es: await import('./locales/es.json', { with: { type: 'json' } }),
};
let currentLocale = 'en';

export function setLocale(loc) {
  if (!catalogs[loc]) throw new Error(`Unknown locale: ${loc}`);
  currentLocale = loc;
  document.documentElement.lang = loc;
  localStorage.setItem('trip_dialed_locale', loc);
}

export function t(key, vars = {}) {
  const catalog = catalogs[currentLocale] || catalogs.en;
  let str = catalog[key] || catalogs.en[key] || key;
  return Object.entries(vars).reduce(
    (s, [k, v]) => s.replaceAll(`{${k}}`, v),
    str
  );
}
```

### 4.3 Locale detection priority

1. `users.preferences.locale` (MongoDB)
2. `localStorage.trip_dialed_locale` (anonymous)
3. `navigator.language.split('-')[0]`

### 4.4 Phase 6e — i18n module + second locale

- [ ] Create `src/i18n/` with `index.mjs`, `locales/en.json`
- [ ] Sweep top-20 strings into `en.json`; replace inline with `t('key')`
- [ ] Add `es` second locale (proof)
- [ ] Add locale switcher in `UserProfile`

---

## 5. Accessibility — Make It First-Class

### 5.1 Current state

| Concern | Status |
|---|---|
| `aria-label` on icon-only buttons | ✅ in place |
| `role="button"` on clickable non-button elements | ✅ in place |
| `tabindex` on focusable elements | ✅ in place |
| Focus trap in modals | ⚠️ partial — shared-modal core `js/shared-modal/core.mjs` calls `_activateSharedModalFocusTrap()` / `_releaseSharedModalFocusTrap()` for the 17+ shared modals; the 20+ legacy `#webapp-modal-overlay` modals lack it until §12 ships |
| ARIA live region for toasts | ❌ not implemented |
| Skip-to-content link | ❌ not implemented |
| Reduced-motion support | ❌ not implemented. `pulse-border` runs even when `prefers-reduced-motion: reduce` |
| Color contrast audit | ⚠️ partial. Gray-on-gray "dim" text fails AA in some places |
| Form labels | ⚠️ inconsistent |

### 5.2 Focus trap recipe

The shared-modal core already implements this for the 17+ shared modals. PR-N11 §12 extends it to the legacy `#webapp-modal-overlay` modals.

### 5.3 ARIA live region + skip link + reduced motion snippets

```html
<a href="#main-content" class="skip-link">Skip to main content</a>
...
<div id="aria-live-polite" aria-live="polite" aria-atomic="true"
     style="position: absolute; left: -9999px; width: 1px; height: 1px; overflow: hidden;"></div>
```

Plus the `prefers-reduced-motion` block in `theme.css`:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

### 5.4 Phase 6f — a11y polish

- [ ] Add focus trap to every legacy modal (PR-N11 §12)
- [ ] Add the two ARIA live regions to every page
- [ ] Add skip-to-content link in every page
- [ ] Add `prefers-reduced-motion` block in `theme.css`
- [ ] Color-contrast audit with `axe-core`
- [ ] Add `axe-core` to a Playwright test

---

### 5.7 Reduced Motion (WCAG 2.3.3 — Animation from Interactions)

Non-essential animations + transitions + smooth-scroll MUST be disabled when the user system-preference `prefers-reduced-motion: reduce`. Vestibular-disorder accessibility is a hard requirement on every page. The standard pattern:
```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
    scroll-behavior: auto !important;
  }
}
```
(NOTE: §5.5 and §5.6 are intentionally reserved for future A11y sub-sections; not yet required.)

**Per-page enumeration guidance:** Each page's `prefers-reduced-motion` rule must cover ALL `@keyframes` defined in its `<style>` block. Authors should enumerate the affected keyframes in an inline comment (e.g. "covers: sponsor-shimmer, bmc-wobble, sponsor-cta-bounce, float-blob, spin-slow, fadeInUp, float") so future maintainers don't add an un-guarded keyframe. See `Landing.html` source for the canonical example.

### 5.8 Noscript Fallback

Every page MUST ship a `<noscript>` fallback block above `</body>` explaining the JS-required state when scripts are disabled. The fallback prevents silent ghost UI for features that depend on JS (locale switcher, interactive optimizations, etc.). The banner MUST use a CSS class (`.noscript-banner` is the standard name) so it stays consistent with the page's theme-token discipline; no inline hex colors. Pattern:
```html
<noscript>
  <div class="noscript-banner">JS is required for the locale switcher + interactive features. Page renders in default locale without it.</div>
</noscript>
```

## 6. Service Worker (PWA / Offline)

### 6.1 Current state

No service worker shipped. Second visit is identical to the first. No offline drafts.

### 6.2 Phase 6h — PWA shell

Tooling: `vite-plugin-pwa` or hand-rolled SW (~100 LOC).

**Phase 1 scope:**
- Cache HTML shell + JS bundles
- Network-first for `/api/*` (offline fallback to a "you're offline" page)
- No background sync yet

**Phase 2 (later):** Background sync + push notifications.

### 6.3 Action items

- [ ] Decide: `vite-plugin-pwa` or hand-rolled
- [ ] Add `manifest.json` with brand colors + icons
- [ ] Add SW registration in `index.html` + `landing.html`
- [ ] Chrome DevTools "Offline" test

---

## 7. User Experience — Current State

### 7.1 Top-level navigation

```
┌────────────────────────────────────────────────────────────────────┐
│ App (Dialog.html entry → public/index.html)                       │
│                                                                    │
│  ┌─ Auth pages ─┐  ┌─ Setup wizard (4 steps) ─┐  ┌─ Result view ─┐│
│  │ login.html   │  │ step 0: Dashboard         │  │ briefing      ││
│  │ forgot.html  │  │ step 1: Environment      │  │ gear          ││
│  │ reset.html   │  │ step 2: Trip Profile     │  │ summary       ││
│  │ landing.html │  │ step 3: Duration         │  │ journal       ││
│  └──────────────┘  └──────────────────────────┘  │ completed     ││
│                                                   └───────────────┘│
└────────────────────────────────────────────────────────────────────┘
```

The 4 setup steps are a form wizard (env → profile → duration → start). The 5 result tabs are a gated workspace (briefing → gear → summary → journal → completed).

### 7.2 Modal inventory — current state

**17+ shared-modal modals** on `globalShowSharedModal` (have the §12 back affordance + stack badge since PR-N10):
Favourite Locations · Celestial Outlook · Lunar Forecast · Pack Optimizer / Logic Tuner · Gear Inventory / All Gear Manager · Map View · User Profile · Sign Out · Crew Quick Editor · Preferences · Sync / Import · Trends · Insights · Pitch Assistant · Notification Center · Calendar Auth · Preset info popover · Missing API key · Confirm dialog · Onboarding tour banners.

**~14 legacy `#webapp-modal-overlay` modals remaining (as of PR-N11 v1 shipped)**: `Client_QuickEditors` (4) + `Component_StartDateSelection` + `Component_CrewQuickEditor` migrated via PR-N11 v1; `Component_Preferences` wrong-id lookups also fixed (the underlying modal `smc-preferences` was already shared-modal, just targetted the wrong DOM nodes); `Global_Animation_Effects` GEAR LOADOUT + MISSION DEPLOYED stub-marked deferring to PR-N13; `Dialog_SavedLocation` cross-frame iframe deferred to PR-N12; the remaining ~6 inventoried in §12.

**Total: ~40 modals.**

### 7.3 Tier-aware design — current state

**Basic user (default):** menu shows full layout but Pro-only items render locked/grayed-out (with `PRO` pill — Phase 41c adds this to the menu items specifically). Plugins section in Preferences shows the yellow "Basic User Mode" banner. Tier switcher in Preferences header lets them try Pro mode (persists to `user_tier='pro'` in localStorage + server).

**Pro user:** all menu items functional. Pro-only Preferences sections visible. All plugin tiles enabled (subject to key configuration).

**Developer user (server-flagged):** 🛠️ DEVELOPER section visible (`display:none` on `#menu-admin-section` for non-devs). Developer Tools modal with masked env-key list + dev cache controls.

This is intentional. The "wall of options" for Pro users is their own choice (12 plugins enabled → 12 plugin-related menu items). The audit focus is affordance (badges), not removal.

### 7.4 Open USER-FACING pain points (P1-P30)

The audit surfaced 30 pain points. Some were satisfied by code that was already shipping (Preferences left-rail, menu grouping) and have been removed from this list. The remaining active pain points:

#### 🔴 High-impact (P1-P10 excluding resolved)

| # | Pain point | Evidence |
|---|---|---|
| **P1** | First-run has 4 sub-steps; user can't go back | `FirstRunHandler.html:530-650` |
| **P2** | 4 setup + 5 result = 9 distinct screens; the 5 result tabs read as one workspace but the structure is implicit | `Wizard_TripSetup.html`, `Client_Navigation.html` |
| **P3** | Pro-only menu items lack `PRO` badge (basic users see "Pack Optimizer" with no visual cue) | `Component_SystemOptions.html:32-90` |
| **P4** | Live vs Mock toggle hidden in Step-1 with no explainer | `Step_Environment.html:7-13` |
| **P5** | API key missing shows as banner but no "What is this?" link | `Component_ApiKeyWarning.html` |
| **P6** | User Profile nests 3 sub-dialogs (password / feedback / delete) | `Client_Modals.html:globalOpenProfileModal` |
| **P7** | Tab progression uses 🔒 toasts; no "what unlocks this?" hint | `Client_Navigation.html:globalSwitchMainTab` |
| **P8** | ~20 legacy modals lacked the central "where am I?" indicator (17+ shared have it) | ✅ SHIPPED for v1 (6 modals migrated via PR-N11 v1, affordance count rose 17+ → 23); PR-N12 + PR-N13 cover the remaining ~14 legacy sites |
| **P10** | Sign Out has 2-step confirm (button → confirm modal) | `Client_Modals.html:globalLogout` |

#### 🟡 Medium-impact (P11-P20)

| # | Pain point | Evidence |
|---|---|---|
| **P11** | Inspired-by modal has no history of "what trips did I generate" | `Component_Inspiration.html` |
| **P12** | Mock scenarios (clear/bad/extreme/heat/night) have no preview | `Step_Environment.html:35-46` |
| **P13** | No way to rename a saved trip from the dashboard | `globalShowPastLogs` |
| **P14** | "Pack Optimizer" and "Pack Wizard" both exist with overlapping scope; users don't know the difference | `Client_Modals.html` actions |
| **P15** | Recent locations stack can grow unbounded | `Step_Environment.html:#recent-locations` |
| **P16** | First-run "Welcome Back" dialog asks for preset even when user has data | `FirstRunHandler.html:showWelcomeBackDialog` |
| **P17** | No "what changed" notification when a plugin toggle affects a flow | `Component_PluginsManager.html` |
| **P18** | Forecast cache TTL not surfaced; users hit "stale data" without understanding why | `Step_Dashboard.html:#stale-data-notice` |
| **P19** | Tier switcher is buried in Preferences header; should be in system options menu | `Component_Preferences.html:386-402` |
| **P20** | Map, Favourites, Crew all require location to be useful; no "set home base" prompt | various |

#### 🟢 Low-impact (P21-P30)

| # | Pain point |
|---|---|
| **P21** | Mix of inline `onclick` and `addEventListener` (50/50) makes hover states inconsistent |
| **P22** | No "back" button in modals; ESC/backdrop click is the only escape |
| **P23** | Toast position is sometimes bottom-right, sometimes inline |
| **P24** | Empty states are inconsistent |
| **P25** | Loading states are inconsistent (spinner + text vs. skeleton) |
| **P26** | Tooltips overlap each other on the dashboard |
| **P27** | "Buy me a coffee" link is in dashboard bottom-right; no centralized help/support entry |
| **P28** | No "dark mode / light mode" toggle (always dark) |
| **P29** | `prefers-reduced-motion` not universally honored |
| **P30** | Hard-coded English in 50+ files; no i18n layer (see §4) |

### 7.5 Phase 41 — Foundation (Quick Wins) | ~1-2 days

- [ ] **41a** Reduce first-run to 2 sub-steps (Preset+Gear Closet → single step; Importing+Success stay). Moves CSV import to Settings. (P1)
- [ ] **41b** Add Live/Mock explainer tooltip on Step-1 ("🧪 Mock = sample data for testing"). (P4)
- [ ] **41c** Add `PRO` badges to Pro-only menu items in system options menu. (P3)
- [ ] **41d** Add tier switcher to system options menu (Personal section). (P19)
- [ ] **41e** Add "where am I" breadcrumb to all modals — extends PR-N10's affordance to every modal context. (P8)
- [ ] **41f** Tighten tab progression lock messages: "🔒 Mark 3 more items to unlock Summary" instead of just "🔒 Complete gear checklist". (P7)
- [ ] **41g** Add "What is this?" link to API key warning. (P5)
- [ ] **41h** Replace Sign Out 2-step with hold-to-confirm (300ms press). (P10)

**Phase 41 acceptance:** new user completes first-run in 2 sub-steps · system options menu shows PRO badges on Pro-only items · tier switcher visible in system options menu · every modal has a breadcrumb at the top · lock messages tell users what to do to unlock.

### 7.6 Phase 42 — Onboarding & Modal Flattening | ~4-5 days

- [ ] **42a** Convert 5-tab result view to wizard-with-sticky-nav: add "Step 1/5" labels + sticky side-nav. (P2)
- [ ] **42b** Add "what unlocks this tab" hover hint to the 🔒 lock icons in the Mission Stepper. (P7)
- [ ] **42c** Add preview thumbnails to Mock scenarios (clear/bad/extreme/heat/night). (P12)
- [ ] **42d** Add "Rename trip" affordance in Past Trip Logs modal. (P13)
- [ ] **42e** Reduce Crew Quick Editor nesting — open directly from User Profile's "ADVENTURE TEAM" button (no double-modal). (P6)
- [ ] **42f** Add "History of generated trips" list to Inspiration section. (P11)
- [ ] **42g** Disambiguate "Pack Optimizer" vs "Pack Wizard". (P14)
- [ ] **42h** Add "Set home base" prompt when location has never been set. (P20)
- [ ] **42i** Consolidate User Profile sub-dialogs into a single modal with tabs (Profile / Password / Feedback / Account). (P6)
- [ ] **42j** Add modal stack indicator with "← Back to ..." affordance — extends PR-N10's affordance visually. (P8)
- [ ] **42k** Add empty-state for fresh-install dashboard (no trips, no favourites). (completeness)

**Phase 42 acceptance:** 5 result tabs show "Step 1/5" labels with sticky side-nav · locked tabs have hover tooltip explaining the unlock condition · deepest modal stack is 2 levels instead of 3 · every modal has breadcrumb + back affordance · fresh-install dashboard shows a welcoming empty-state.

### 7.7 Phase 43 — Architecture & Tier Polish (Large) | ~4-5 days

- [ ] **43c** Build Help / Documentation page in global menu (keyboard shortcuts + FAQ + contact). (P19, P27)
- [ ] **43d** Promote Lifetime Metrics to a first-class dashboard card with click-through to details. (completeness)
- [ ] **43e** Add "tier explainer" first-time banner in system options menu (Personal section). (tier-aware)
- [ ] **43f** Add bulk-action soft-cap warning when enabling >10 Pro plugins at once. (tier-aware)

**Phase 43 acceptance:** Help page lives in system options menu · Lifetime Metrics is first-class dashboard card · first-time Basic user sees tier explainer banner before exploring · enabling >10 Pro plugins surfaces a soft-cap warning.

### 7.8 Phase 44 — Polish (Final pass) | ~2-3 days

- [ ] **44a** Standardize toast position to bottom-right globally. (P23)
- [ ] **44b** Standardize empty states (every list/grid has friendly empty + CTA). (P24)
- [ ] **44c** Standardize loading states (content-shaped skeletons). (P25)
- [ ] **44d** Add reduced-motion CSS globally. (P29)
- [ ] **44e** Audit tooltip z-stacking to prevent overlap on dashboard. (P26)
- [ ] **44f** Migrate remaining inline `onclick` → `addEventListener` for consistency. (P21)

**Phase 44 acceptance:** all toasts in the same position globally · all async fetches show content-shaped skeletons · no `prefers-reduced-motion` user sees animations they didn't opt into.

### 7.9 Backlog (post-Phases 41-44)

- [ ] **B1** Light mode toggle (currently always dark — Phase 7a after Phase 6c lands)
- [ ] **B2** i18n layer with 1-2 locales (en + es) — Phase 6e
- [ ] **B3** PWA / offline support — Phase 6h
- [ ] **B4** Service-worker for offline trip drafts
- [ ] **B5** Push notifications for weather alerts

### 7.10 UX Architecture Reference (current-state diagrams)

The audit established several factual diagrams that are still operative. Keep these as current-state references — they explain WHY specific Phase 41-44 TODOs exist.

#### 7.10.1 4-step welcome flow (currently mounted from `FirstRunHandler.html:showImportSampleDataDialog`; implementation lives in `Component_FirstRunWelcome.html`)

```
┌─ first-run-step-1: Preset ────────────────────┐
│  🟢 Basic Version  |  🚀 Pro Version          │
│  [continue]                                   │
└────────────────────┬──────────────────────────┘
                     │ applySelectedPreset
                     ▼
┌─ first-run-step-2: Importing systems ─────────┐
│  [progress bar: 10% → 80%]                    │
│  (auto-advances when importSampleData done)   │
└────────────────────┬──────────────────────────┘
                     │
                     ▼
┌─ first-run-step-3: Gear Closet ───────────────┐
│  📥 Use Sample Data (RECOMMENDED)             │
│  📄 Import from Pack Wizard / CSV             │
│  ✨ Start Empty                               │
└────────────────────┬──────────────────────────┘
                     │ globalHandleGearClosetChoice
                     ▼
┌─ first-run-step-4: Success ───────────────────┐
│  "Setup Complete!"                            │
│  [OK, Let's Go!]                              │
└───────────────────────────────────────────────┘
```

Current 4-step structure. Phase 41a collapses step 1+3 into a single sub-step and moves CSV import to Settings → Import.

#### 7.10.2 Modal deep nesting (current state — 8 examples at 3 levels max)

| Level 1 | Level 2 | Level 3 | What it does |
|---|---|---|---|
| Global menu | User Profile | Change Password | Update password |
| Global menu | User Profile | Feedback | Send feedback |
| Global menu | User Profile | Delete Account | Delete account |
| User Profile | Crew Quick Editor | (re-opens) | Edit team |
| Global menu | Pack Optimizer | Logic Tuner | Edit rule |
| Setup Step 1 | Favourite Locations | Add/Edit location | Save favourite |
| Welcome dialog | Preset info popover | (no further) | View plugin list |
| Global menu | Import Dialog | Onboarding import | Drop CSV |

The User Profile → sub-dialog stack is the worst offender (P6). Phase 42i consolidates the 3 sub-dialogs into a single modal with tabs.

#### 7.10.3 4+5 architecture decision record (current decision = light improvement)

Current: 4 setup steps (Dashboard → Env → Profile → Duration) + 5 result tabs (Briefing → Gear → Summary → Journal → Completed) = 9 distinct screens.

Alternatives considered and the reason current state stays:

| Alternative | Why not adopted (factual record) |
|---|---|
| Single-page mission (all 5 sections stacked, scroll to navigate) | Requires scrolling past Briefing to reach Gear; loses the gantt-chart staging of the current tab structure |
| Wizard-style mission (Step 4/9, 5/9 with Back/Next) | Tabs already allow non-linear switching between Briefing + Gear + Summary — wizard would force a linear sequence |
| Dashboard-as-home-base (return to Dashboard with "Mission in Progress" card) | Requires redesigning the Dashboard component |
| Kanban-style columns side-by-side, drag to advance | Requires drag-to-advance UX + Kanban concept training for returning users |
| Notion-style blocks (one page, collapsible sections) | Reveals all 5 sections at once; conflicts with the staged summary model |

Phase 42a applies the **light improvement** ("Step 1/5" labels + sticky side-nav) without refactoring the underlying 4+5 architecture.

#### 7.10.4 Welcome vs tour — two distinct onboarding flows

- **Welcome dialog** (`FirstRunHandler.html:showImportSampleDataDialog`): account setup, mandatory, once per browser (`localStorage.has_seen_welcome_message`). Initializes workspace (basic vs pro), imports rule systems, populates the gear closet.
- **Tour banners** (`Component_OnboardingSpotlight.html`): feature discovery, opt-out (auto-dismiss 12-30s), once per browser per banner (`localStorage.pref_tour_dismissed`, `localStorage.agm_tour_dismissed`). Surfaces new features the user might not have noticed.

Both ship. They serve different onboarding moments (account setup vs feature discovery). A new user sees both. A returning user sees the tour only if a new feature ships.

#### 7.10.5 System options menu structure (current state — 6 grouped sections)

```
┌─ 🛠️ SYSTEM OPTIONS ────────────────────────┐
│  👤 [user pill, clickable → profile]        │
│                                              │
│  📋 PLANNER DATA   🌟 Favourite Locations · 🗺️ Map
│  📦 INVENTORY      ⚙️ Pack Optimizer · 📦 Gear Inventory
│  🔭 ASTRONOMY      🔭 Celestial Outlook · 🌙 Lunar Forecast
│  💖 COMMUNITY      ☕ Buy Me a Coffee
│  ⚙️ PERSONAL       ⚙️ Preferences
│  🛠️ DEVELOPER (dev-only, hidden by default)
│                    🛠️ Developer Tools · 🗑️ Factory Reset
└──────────────────────────────────────────────┘
```

Phase 41c adds `PRO` pills to Pro-only entries; currently the menu shows full layout for both Basic and Pro users with Pro items rendering as functional.

---

### 7.11 SEO + Meta Tags (Marketing Landing Pages)

Marketing landing pages (e.g. `/landing.html`) MUST ship with:
- `<meta name="description">` (≤160 chars — Google typically truncates at 155–160; one-sentence value-prop focused).
- **OpenGraph set**: `og:title` + `og:description` + `og:type` (typically `website`) + `og:url` + **`og:image`** (1200×630 recommended; falls back to generic site icon if absent).
- **Twitter Card**: `twitter:card` (typically `summary_large_image`) + `twitter:title` + `twitter:description`.
- Tag ordering convention: `<title>` → `description` → OpenGraph → Twitter Card.
- A side-banner `<noscript>` (see §5.8) explaining JS-required state.
- **`<link rel="canonical">`** pointing at the canonical absolute URL of the page.
- **`<link rel="alternate" hreflang="x-default">`** as the ONLY `<link rel="alternate">` if the page handles locale client-side WITHOUT URL differentiation.

**Hreflang caveat (important):** Per the hreflang spec, `<link rel="alternate" hreflang="...">` MUST point at DIFFERENT variant URLs. Pages that switch locale client-side (e.g. via `localStorage` like `Landing.html`) cannot publish `en` + `es` hreflang tags pointing at the SAME URL — Google treats this as duplicate content. Pattern: ship canonical + x-default only; for real SEO multilingual support, future PR adds URL-level locale differentiation (e.g. `?lang=es`, `/es/landing.html`, or a route-mapped `/es/`). Deferred to **post-Phase-51** SEO PR, NOT PR-N14 polish.

`og:image` asset generation is OUT of scope for any single PR; ship the meta tag referencing a future `/og-image.png` path with an inline `<!-- TODO PR-NEXT: -->` comment. The PR that adds the asset uncomments + updates the path.

## 8. File Structure & Naming — Phase 45

### 8.1 Current top-level inventory

| Prefix | Count | Convention / concern |
|---|---:|---|
| `Step_*.html` | 3 | Setup wizard steps. `Step_Dashboard.html` is NOT a step — moved to `Onboarding/Onboarding_Home.html` (45d). Remaining: `Step_Environment`, `Step_TripProfile`, `Step_Duration`. |
| `Tab_*.html` | 5 | Result view tabs. Clear. |
| `Component_*.html` | 31 | Generic UI components. `Component_LogicTuner.html` + `Component_LogicTunerModal.html` moved to `Component_LogicTuner/` subfolder (45c). |
| `Client_*.html` | 12 | Client-side orchestration. `Client_Journal.html` is a 2663-line god file. |
| `Global_*.html` | 7 | Global cross-cutting helpers. After 45b: 4 have consistent `<Feature>` suffix (`Global_PDF`, `Global_Preferences`, `Global_Journal`, `Global_Roster`); 3 keep descriptive suffixes (`Global_Core`, `Global_Animation_Effects`, `Global_UI_Renderers`). |
| `Dialog*.html` | 10 | Dialog definitions. Two naming patterns (`Component_GearEditDialog.html` vs `Dialog_SavedLocation.html`). |
| `Styles*`.html | 3 | `Styles.html` (3344L) + `StylesBriefing.html` + `StylesEnvTactics.html`. Split rationale not documented. |
| `Onboarding_*.html` (in `Onboarding/` subfolder) | 5 | New bucket (45d): `Onboarding_Shell`, `Onboarding_Home`, `Onboarding_Handler`, `Onboarding_Welcome`, `Onboarding_Spotlight`. |
| `Component_LogicTuner/*.html` (in `Component_LogicTuner/` subfolder) | 2 | New bucket (45c). |
| Auth/marketing | 5 | Login / Forgot / Reset / Landing / Terms. `Wizard_TripSetup.html` moved to `Onboarding/Onboarding_Shell.html` (45d). |

### 8.2 Outdated filenames with proposed renames

| Old | New | PR risk + status |
|---|---|---|
| `Step_Dashboard.html` | `Onboarding/Onboarding_Home.html` | ✅ SHIPPED (45d) |
| `FirstRunHandler.html` (147 LOC thin orchestrator) + `Component_FirstRunWelcome.html` (welcome UI, from PR-N11 v1) | `Onboarding/Onboarding_Handler.html` (orchestrator) + `Onboarding/Onboarding_Welcome.html` (welcome UI); `Onboarding_Wizard.html` future | ✅ PARTIAL (45d shipped both; Onboarding_Wizard.html deferred) |
| `Trip_MainView.html` | `Result_Chrome.html` | Low — 📋 DEFERRED |
| `Wizard_TripSetup.html` | `Onboarding/Onboarding_Shell.html` | ✅ SHIPPED (45d) |
| `Component_LogicTuner.html` + `Component_LogicTunerModal.html` (logic-tuner dialog intentionally omitted — never existed as a separate file) | folder `Component_LogicTuner/` with `Component_LogicTuner.html` + `Component_LogicTunerModal.html` (kept original basenames, not the proposed `main.html`/`modal.html`/`dialog.html`) | ✅ SHIPPED (45c) — note: `LogicTunerDialog` row in §8.2 was a phantom reference; no separate dialog file exists; dialog rendering lives inside `Component_LogicTunerModal.html` |
| `Global_*.html` | consistent suffix (recommend `Global_<Feature>.html`, drop the role-discriminator suffix) | ⏳ PARTIAL (45b shipped 4: `Global_PDF`, `Global_Preferences`, `Global_Journal`, `Global_Roster`; 3 still carry descriptive suffixes: `Global_Core`, `Global_Animation_Effects`, `Global_UI_Renderers`) |
| `Component_DurationSelection.html` vs `Step_Duration.html` | audit + deprecate one | 📋 DEFERRED (45e audit pending) |
| `Component_StartDateSelection.html` vs `Step_Duration.html` | audit + deprecate one | 📋 DEFERRED (45e audit pending) |

### 8.3 Mirror pair inventory

`scripts/check-mirror-pairs.mjs --strict` exits 0 with **ZERO** pairs.

Canonical source: every `.mjs` file at project root or under `js/` is the canonical source. `public/js/<same-path>` is the Vite-built mirror. `staticFilesPlugin` in `vite.config.mjs:188-220` handles the recursive copy.

### 8.4 God files at root level

| File | Lines | Status | Extract targets (§10.4 / §10.6) |
|---|---:|---|---|
| `Component_AllGearManager.html` | 4,107 | god-tier | `gearLibraryStore.js` · `gearValidator.js` · `gearImporter.js` · `filterEngine.js` |
| `Dialog_SavedLocation.html` | 3,365 | HTML god | `savedLocationView.js` |
| `Component_LogicTuner/Component_LogicTuner.html` | 3,303 | god-tier (now lives in `Component_LogicTuner/` subfolder; 45c) | `logicRuleStore.js` · `tuningRuleEditor.js` · `bulkOpsEngine.js` |
| `Styles.html` | 3,344 | pure CSS | (see §3) |
| `GearLogicManagerComponent.mjs` | 2,726 | god-tier | `gearRuleEngine.js` · `gearRuleContext.js` · `gearRuleIO.js` |
| `Client_Journal.html` | 2,663 | god-tier | `journalWizard.js` · `journalDraft.js` · `journalShare.js` · `journalHistory.js` |
| `Client_Modals.html` | 2,079 | god-tier | extract modal-opener sub-concerns |
| `Component_Preferences.html` | 1,974 | god-tier | `userPreferencesStore.js` · `themeToggle.js` |
| `SituationReportView.mjs` | 1,945 | mixed | Split SIT-REP rendering from scoring math |
| `Component_GearEditDialog.html` | 1,624 | god-tier | `gearEditForm.js` · `gearEditValidator.js` |
| `Component_Inspiration.html` | 1,555 | god-tier | `inspirationCatalog.js` · `inspirationFilters.js` |
| `Component_LogicTuner/Component_LogicTunerModal.html` | ~1,265 | (merged into `Component_LogicTuner/` folder; 45c; LOC may have drifted ±2 lines — re-audit next PR) | (consolidated under `Component_LogicTuner/` god-file concern) |
| `Component_MapView.html` | 1,179 | god-tier | `mapLeaflet.js` · `mapLayers.js` · `mapControls.js` |

### 8.5 Phase 45 action items

- [x] **45a** git grep survey on every proposed rename to find every reference (SHIPPED — matrix in flight for §8.5.1)
- [x] **45b** Ship naming-normalization pass as 1 PR (4 file renames + pick `Global_*` suffix) (SHIPPED — basics landed; further `Global_*` candidates deferred)
- [x] **45c** Ship `Component_LogicTuner/` folder consolidation as 1 PR (SHIPPED — 2 files moved into folder; FRAGMENTS-array + Dialog include + 3 test fileReads + git mv completed; cosmetic comment sweep **landed in the 45d closeout sweep** alongside the Onboarding/ rename)
- [x] **45d** Ship `Onboarding_*/` folder reorganization as 1 PR (SHIPPED — 5 files moved into `Onboarding/` folder; `Dialog.html` includes + `Wizard_TripSetup` nested-include chain + `js/api.service.tests.js` test pin updated; perl batch sweep replaced 32 stale comment refs across 11 files; `npm test` + `npm run build:legacy` PASS; public/ rebuild zero-drift)

#### 8.5.1 Phase 45 45a rename-impact matrix landing summary

The 45a survey mapped 10 candidate renames (5 `Global_*.html`, 3 `Component_LogicTuner*`, 5 Onboarding cluster files) with per-row dimensions (Dialog include, secondary include root, nested children, internal doc-refs, FRAGMENTS array coupling, public/ hand-edit refs, test pinning, server-side runtime refs). Three appendices: (i) ARCHITECTURE.md doc anchors affected by the naming decision; (ii) known secondary include roots beyond Dialog.html (`Dialog_SavedLocation.html` L968, `Wizard_TripSetup.html` L101); (iii) source files with self-mentions (Component_FirstRunWelcome.html × 6, FirstRunHandler.html × 5, Component_LogicTuner.html × 8). Test-file impact dimension surfaces 8+ `fs.readFileSync` asserts in `js/api.service.tests.js` (L1188, L1234, L1757, etc.) plus the config-table entry at L1409. Server-side runtime refs dimension enumerates `server.js` L1329/1377/1610/1688/1764/2111 cross-refs (comment-only, no runtime impact). §15.1 auto-update list entry added for the matrix itself. **Ship status**: 45a survey ✅, 45b 4 `Global_*.html` suffix drops ✅ (`Global_PDF_Utils→Global_PDF`, `Global_Preference_Manager→Global_Preferences`, `Global_Journal_Utils→Global_Journal`, `Global_Roster_Service→Global_Roster`), 45c `Component_LogicTuner/` folder consolidation ✅, 45d `Onboarding/` folder reorganization ✅ (5 files in `Onboarding/` folder; perl cosmetic sweep landed 32 stale ref replacements; **Phase 45 closed — all 4 sub-passes shipped**).
- [ ] **45e** Audit `Styles*` 3-file split + decide consolidate-or-document
- [ ] **45f** Update §8.1 + §8.4 tables to reflect new names after each PR ships (per §15 Maintenance Protocol)

---

## 9. Loading & Boot Performance — Phase 46

### 9.1 Current boot path

```
User opens https://tripdialed.app/
  ↓
Express serves Dialog.html → server/render-template.mjs resolves all `<?!= include('X') ?>` markers
  ↓
public/index.html (the built output) — 32,406 lines, ~1.4MB
  ↓
Browser parses 80+ inline `<script>` blocks + 80+ `<style>` blocks
  (every JS function and CSS rule ships in the initial HTML payload)
  ↓
DOMContentLoaded fires → globalApplyPlugins() + handleFirstRun() run synchronously
  ↓
First paint at ~1,200-1,800ms on 4G mobile
```

### 9.2 Where the bytes go

| Source | Lines | Approx size |
|---|---:|---:|
| `public/index.html` | 32,406 | ~1.4 MB |
| `Styles.html` | 3,344 | ~80 KB |
| `Dialog.html` includes | ~80 files | ~500 KB |
| First-run + auth pages | ~5 files | ~100 KB |
| Server JSON5 SOTs (inlined as `<script>`) | 5 files | ~30 KB |

### 9.3 Six concrete boot improvements

- **9.3.A — Dynamic `import()` for the 3 heavy fragments** (Logic Tuner, All Gear Manager, Map View) — they're already in `public/fragments/` via `fragmentsEmitPlugin`; wire them through lazy `import()` instead of always-loaded `<script>` injection. **1 day, low risk.**
- **9.3.B — Inline ONLY critical CSS in `<head>`** (theme tokens + layout primitives + the loader bar); defer the rest via `media="print"` + `onload="this.media='all'"` pattern. **1 day, medium risk** (needs CSS critical-path audit).
- **9.3.C — Split cold/warm/conditional includes.** Cold (always needed): `Component_SetupStepper`, `Wizard_TripSetup`, `Global_Core`, `Client_Modals`, `Client_Navigation`, setup view, result view, footer. Warm (lazily fetched on first focus): `Component_LogicTuner`, `Component_AllGearManager`, `Component_MapView`, `Dialog_SavedLocation`. Conditional (fetched on route activate): `SettingsDialog`, `SyncDialog`, `LunarPhaseDialog`, `AstroEventsDialog`, `SocialShareCard`, `Component_GearEditDialog`. **2-3 days, medium risk.**
- **9.3.D — Preload critical font + inline loader CSS.** `<link rel="preload" as="font">` for `Inter-Variable.woff2`; inline loader bar at top of `<head>`. **0.5 day, low risk.**
- **9.3.E — Defer `handleFirstRun()` to idle.** `requestIdleCallback` (or `setTimeout(50)` fallback). **0.5 day, low risk.**
- **9.3.F — Service worker** (see §6 Phase 6h).

### 9.4 Phase 46 acceptance

- First paint on 4G drops below **800ms** (from ~1500ms)
- `public/index.html` resolved output drops from 32,406 lines to **<22,000 lines**
- Cold-load HTML payload drops from **~1.4MB to ~900KB**
- Second visit (warm SW cache) drops first paint to **<300ms**
- TTI drops by **~40%**

---

## 10. Code Organization + Component Decoupling — Phase 47

### 10.1 Pre-extraction checklist (per function unit, before moving a `Component_*.html` body into a standalone `.mjs`)

- [ ] No `window.*` READS beyond a small allowlist (e.g. `window.GEAR_DATA` for read-only fixtures)
- [ ] No DOM access (`document.querySelector`, `document.addEventListener`) — parametrize via injected refs
- [ ] No mutation of closer-captured top-level state
- [ ] PURE: no observable side effects beyond return value
- [ ] After extraction: source file line + globals count drop below §8.4 thresholds; the new `.mjs` is well under 400 lines

### 10.2 Drift prevention (all SHIPPED, enforced going forward)

| Mechanism | Status | Where |
|---|---|---|
| `eslint max-lines` per file-class (server: 800 · ESM Node: 1000 · GAS/browser: 2000) | ✅ Phase 8e | `eslint.config.mjs` |
| `no-restricted-globals`-style rule fails CI on new `window.X` outside explicit allowlist | ✅ Phase 8e | `eslint.config.mjs` |
| `scripts/check-mirror-pairs.mjs --strict` exits 0 with ZERO pairs | ✅ Phase 8d + 8k | `scripts/check-mirror-pairs.mjs` |
| `scripts/audit-god-files.mjs` regenerates §8.4 inventory | ✅ Phase 8f | `scripts/audit-god-files.mjs` |
| `scripts/audit-test-coverage.mjs` — 50 files, 3 covered (6.0%) | ✅ Phase 8j | `scripts/audit-test-coverage.mjs` |
| `scripts/audit-localstorage-namespace.mjs` — 713 sites, 98 distinct keys, 4 remaining violators (down from 50; see `migrate-violators.mjs` for the bulk run + P-storage resolution in §1.0) | ✅ Phase 8h (re-audited 2026-Q3; numbers refreshed post-migration) | `scripts/audit-localstorage-namespace.mjs` |
| `scripts/audit-window-namespace.mjs` — 556 distinct symbols, 1144 refs, 221 drift candidates | ✅ Phase 8i | `scripts/audit-window-namespace.mjs` |

### 10.3 SRP extraction targets (consolidated from §8.4)

See §8.4 for the full God-File Inventory. Each Phase 47 extraction pulls one of the target domains into its own `.mjs` per §10.1 checklist.

### 10.4 Phase 47 action items

- [ ] **47a** First leaf-node extraction: `gearValidator.js` + `filterEngine.js` from `Component_AllGearManager.html` (proof-of-pattern)
- [ ] **47b** Bulk-extract `Client_Journal.html` → 4 modules (3-4 PRs)
- [ ] **47c** Bulk-extract `Component_AllGearManager.html` → 4 modules (3-4 PRs)
- [ ] **47d** Bulk-extract `Component_LogicTuner.html` (in `Component_LogicTuner/`) → 3 modules (3-4 PRs)
- [ ] **47e** Decompose `Dialog_SavedLocation.html` (after PR-N12)
- [x] **47h** Extract modal-openers from `Global_Animation_Effects.html` (~140 → ~70 LOC) into `Global_UI_Renderers.html` as `globalShowGearLoadoutModal()` + `globalShowMissionDeployedModal()`. Confetti + result-view shake animation stayed in `Global_Animation_Effects.html` (animation territory). Shrim symptom: `globalGoToGearMessage()` is now a 3-line opener, `globalFireMissionCommitSequence()` is reduced to ~30 lines of celebration choreography calling the extracted modal opener mid-sequence. Load-order contract: `Global_UI_Renderers.html` is loaded BEFORE `Global_Animation_Effects.html` in `Dialog.html`, so the modal helpers are guaranteed registered on `window` before either wrapper runs. (Phase 51 PR-N13 ✱ raised the prominence of this shrim symptom — the modal vs animation venn diagram had crossed.)
- [ ] **47f** Every extraction ships with a `.tests.js` companion
- [ ] **47g** Weekly re-run of `npm run audit:god-files`; pipe output into §8.4

---

## 11. Consolidated Roadmap

### 11.1 Status board — Architecture phases

| Phase | Deliverable | Effort | Status |
|---|---|---|---|
| **6a** | Centralize JSON5 config loader + ajv validation + drop `App_Constants` mirror | 1 day | ✅ SHIPPED (§2) — 6a.1 (mirror retirement via `config-accessor.mjs`) + 6a.2 (`ajv ^8.17.1` + 5 `fixtures/*.schema.json` with strict `additionalProperties:false` + `scripts/validate-config.mjs` + `--validate-only` CI mode + exit codes 0/1/2 mirroring `check-inline-json5-drift.mjs`) all landed; wired into `npm run check:all` so a stale fixture shape blocks CI. Server-boot `fail loud on validation fail` is the canonical followup (§2.2 audit row) |
| **6b** | CSS custom-property theme layer + `theme-tokens.mjs` | 2 days | 📋 DEFERRED-PLAN (§3) |
| **6c** | Sweep HTML inline styles to use tokens | 2 days | 📋 DEFERRED-PLAN (§3) |
| **6d** | Self-host Inter + Outfit variable fonts | 0.5 day | 📋 DEFERRED-PLAN (§3) |
| **6e** | `i18n` module + second locale | 2 days | 📋 DEFERRED-PLAN (§4) |
| **6f** | A11y polish (live regions, skip link, reduced motion) | 2 days | 📋 DEFERRED-PLAN (§5) |
| **6g** | `localStorage` adapter with TTLs | 1 day | 📋 DEFERRED-PLAN (§10.2) |
| **6h** | PWA shell (SW + manifest) | 1-2 days | 📋 DEFERRED-PLAN (§6) |
| **7a** | Dark mode (auto via `prefers-color-scheme`) | 0.5 day | 📋 DEFERRED-PLAN (§3) |
| **7b** | More locales (after 6e proves i18n works) | ongoing | 📋 DEFERRED-PLAN (§4) |
| **7c** | Background sync for trip drafts | 2 days | 📋 DEFERRED-PLAN (§6) |
| **45** | File naming + folder reorganization | 4-5 days | ✅ SHIPPED (§8) — 45a matrix + 45b 4 suffix drops + 45c `Component_LogicTuner/` folder + 45d `Onboarding/` folder (all 4 sub-passes landed; 11 renames staged, 13 file mods, perl cosmetic sweep landed, build-propagation idempotent, ZERO remaining stale refs) |
| **46** | Loading + boot performance | 5-7 days | ⏳ PARTIAL (§9) — 9.3.A fragment warm-cache + 9.3.B critical-CSS inline block + 9.3.D font preload + inline loader CSS + 9.3.E handleFirstRun idle-defer SHIPPED (single Dialog.html batch; 5 × <link rel="preload"> + 9.3.B critical-CSS inline block + inline loader CSS + requestIdleCallback wrap; reviewer-flagged 5s → 2s `requestIdleCallback` timeout fix applied); 9.3.C cold/warm/conditional split + 9.3.F service worker 📋 DEFERRED |
| **6a** | JSON5 SOT validation + dedup + drop Config mirror | 1 day | ✅ SHIPPED (§2) — 6a.1 accessor landing (drop Config mirror + introduce `config-accessor.mjs` + 18 read sites + 2 test rewrites) + 6a.2 (`ajv ^8.17.1` + 5 strict `fixtures/*.schema.json` + `scripts/validate-config.mjs` with `--validate-only` + tests + wired into `npm run check:all` and `prebuild:legacy`) |
| **47** | Component decoupling + SRP extraction | 8-10 days | 📋 DEFERRED-PLAN (§10) |
| **48** | Build-pipeline future (consolidate to Vite-native + add parameterization) | 1-2 weeks | 📋 DEFERRED-PLAN (§16) |

### 11.2 Status board — UX phases

| Phase | Items | Status |
|---|---|---|
| **41** — Foundation | 8 quick wins (41a-41h) | 📋 DEFERRED-PLAN (§7.5) |
| **42** — Onboarding & Modal Flattening | 11 items (42a-42k) | 📋 DEFERRED-PLAN (§7.6) |
| **43** — Architecture & Tier Polish | 4 items (43c-43f) | 📋 DEFERRED-PLAN (§7.7) |
| **44** — Polish | 6 items (44a-44f) | 📋 DEFERRED-PLAN (§7.8) |

### 11.3 Status board — Phase 8 series (audit infrastructure)

| Phase | Deliverable | Status |
|---|---|---|
| **8b** | Retire 5 legacy `.js` mirror files (GearLogicManagerComponent.js, AdviceEngine.js, Component_Inspiration.js, WeatherProcessingService.js, server/render-template-string.js) | ✅ SHIPPED — ~4,747 duplicate lines removed; PluginsPresenter.mjs + server/render-template.mjs renamed |
| **8d** | `scripts/check-mirror-pairs.mjs` fails CI on `.mjs`/`.js` divergence | ✅ SHIPPED |
| **8e** | `eslint.config.mjs` `max-lines` + `window.X` allowlist | ✅ SHIPPED |
| **8f** | `scripts/audit-god-files.mjs` regenerates §8.4 inventory | ✅ SHIPPED |
| **8g** | Audit error-handler DRY (`globalHandleGlobalError`) | ✅ SHIPPED |
| **8h** | `scripts/audit-localstorage-namespace.mjs` | ✅ SHIPPED (942 sites / 140 keys / 50 violators) |
| **8i** | `scripts/audit-window-namespace.mjs` | ✅ SHIPPED (556 symbols / 1144 refs / 221 drift candidates) |
| **8j** | `scripts/audit-test-coverage.mjs` | ✅ SHIPPED (50 files / 3 covered / 6.0%) |
| **8k** | Backend rewires (config-loader.mjs, WarningService.mjs, build-legacy-pipeline.js, render-template.mjs) | ✅ SHIPPED |
| **45** | File naming + folder reorganization (45a survey + 45b 4 `Global_*.html` suffix drops + 45c `Component_LogicTuner/` folder + 45d `Onboarding/` folder) | ✅ SHIPPED — all 4 sub-passes landed; 24 tracked changes (11 renames + 13 file mods); perl batch cosmetic sweep landed 32 stale comment-ref replacements across 11 files; `npm test` + `npm run build:legacy` PASS; ZERO remaining stale refs in source files or `public/` build output |
| 46** | Loading + boot performance (9.3.A fragment warm-cache + 9.3.B critical-CSS inline block + 9.3.D font preload + inline loader CSS + 9.3.E handleFirstRun idle-defer; 9.3.C cold/warm/conditional split + 9.3.F service worker deferred) | ⏳ PARTIAL — 4 sub-passes landed in 1 Dialog.html batch (9.3.A + 9.3.B + 9.3.D + 9.3.E; 5 × <link rel="preload"> + 9.3.B critical-CSS inline block + inline loader CSS + requestIdleCallback wrap); `npm test` + `npm run build:legacy` PASS; reviewer-flagged 5s → 2s `requestIdleCallback` timeout fix applied; ship signal ✅ |
| **51/N10** | Stack-derived z-index + back affordance + z-index registry | ✅ SHIPPED — P8 half-shipped (17+ shared modals have the affordance) |
| **51/N11 v1** | Legacy `#webapp-modal-overlay` → `globalShowSharedModal` migration (6 source files + 2 per-modal CSS overrides + re-mount wrapper for crew setter reflection) + welcome extraction (NEW `Component_FirstRunWelcome.html`) + `.smc-header` polish | ✅ SHIPPED — affordance count 17+ → 23; `Component_CrewQuickEditor` setter reflection patched round 2 (stack pre-splice + post-swap scroll restore); **welcome extraction (this PR-cycle)**: `Component_FirstRunWelcome.html` NEW owns 4-step wizard + welcome-back + preset pickers + CSV sample importers; `FirstRunHandler.html` reduced from ~600 LOC god file to 147 LOC thin orchestrator (`handleFirstRun` + 5s safety net only); **`.smc-header` polish**: position:relative + z-index:2 + defensive border-radius; 4 reviewer rounds caught 3 prior no-op fixes (sticky, backdrop-filter, missing position). PR-N12 deferred for `Dialog_SavedLocation` cross-frame |
| **51/N13 r1+g** | 5 static fullscreen chart overlays (sky-timeline, trends, temperature, rain, wind) migrated via the new `mountFullscreenChart(cfg, wrapper)` helper in `Client_Environment_UI.html` + per-modal CSS overrides (Styles.html ~L2452 + public/Styles.html same) + MutationObserver rescue pattern to move the chart DOM back to its resting home on `data-open="false"`. The static `<div id="*-fullscreen-overlay">` blocks deleted from Dialog.html wholesale | ✅ SHIPPED — 5 chart modals (`smc-sky-timeline-fullscreen` / `smc-trends-fullscreen` / `smc-graph-{temperature|rain|wind}-fullscreen`) now on `globalShowSharedModal` w/ `fullscreen:true` + `initialFullscreen:true`. The `globalToggleIndividualGraphFullScreen(event, type)` function that was referenced by 6 inline-onclick strings in `SituationReportView.mjs` / `Dialog.html` / `public/index.html` but NEVER DEFINED — temperature / rain / wind fullscreen buttons were silently dead — is now landed (also fixed: the dead-button bug as part of the same PR) |
| **51/N13 r2+g** | 3 more legacy sites migrated + cross-frame path staged. Site A: `Global_Animation_Effects.html`'s modal mounting portions extracted (pure openers) to `Global_UI_Renderers.html` as `globalShowGearLoadoutModal()` + `globalShowMissionDeployedModal()`; the confetti + result-view shake stays in `Global_Animation_Effects.html` (animation territory). Site B: `Dialog.html`'s `globalStartImportFlow()` rewritten to mount `smc-import-progress` via `globalShowSharedModal` with a 320ms-ghost-tick `MutationObserver` cleanup pattern matching `mountFullscreenChart` (the import-progress static overlay div deleted). Site C: `Global_Core.html` L808 string-embedded `w.globalCloseWebAppModal()` retained with documented PR-N12 dependency — a `globalCloseTopmostModal()` swap would pop just-opened `smc-preferences` in both parent-resident AND iframe-resident badge contexts; the post-PR-N12 swap is `w.globalCloseSharedModal('smc-saved-location-picker')` on the parent realm | ✅ SHIPPED — 3 sites migrated (`smc-gear-loadout` / `smc-mission-deployed` / `smc-import-progress`); cross-frame PR-N12 staged; `Global_Animation_Effects.html` LOC dropped from ~140 to ~70 (extraction; see §10.4 47h for the SRP trail) |
| **51/N13 LP** | Marketing landing page (`Landing.html`) redesign shipped: 5 new sections (Plugin Showcase — 6 tiles w/ tier badges, Basic-vs-Pro Tier cards — both FREE w/ `globalGetUserTier()`/`globalSetUserTierPersist()` user-toggle, Buy Me a Coffee strip — `bmc-wobble` animated emoji + yellow-gradient CTA, Screenshots placeholder — 6 override-able SVG mockup tiles w/ `role="img"` + `aria-label`, Sponsor placeholder — 4-slot shimmer-marquee + `mailto:sponsors@tripdialed.com` w/ pre-filled subject + body + click-to-open mail-client toast) + cross-page polish (`<header role="banner">` + `<main role="main">` + `<footer role="contentinfo">` landmarks; universal `:focus-visible` ring; ARIA `aria-labelledby` per section; hero normalized from `aria-label="Introduction"` to `aria-labelledby="h-hero"`) + i18n infrastructure (`en` + `es` flat-key dict, 70 wrapped attrs, localStorage `td_locale` persistence, `<html lang>` swap, locale switcher in footer, sync walker preserves `<strong>` markup for `tiers.footer`) + always-visible `.bmc-badge` yellow pill in header `nav-actions` (with new `bmc.badge` key in both locales — `Support Us` / `Apóyanos`) + always-visible `.sponsor-badge` blue pill in nav-actions (in-page anchor to `#h-sponsors`; new `sponsors.badge` key in both locales — `Sponsor Us` / `Patrocínanos`). **Amendment #2:** sponsor-badge added via the same always-visible-affordance pattern as BMC. BMC pill = direct mailto (micro-action); sponsor pill = in-page anchor (context-before-action — visitors can read the mid-page sponsor section with 4-slot shimmer + animated marquee + dedicated B2B details before being asked for a partnership email). See **§17 Page Standards** for the full standardized contract this row satisfies. + extracted `.sponsor-cta-btn` CSS class (drops inline-styled copy of sponsor-CTA inner span) + XSS-safety comment above `i18n.apply()` innerHTML branch. Mobile-ready: viewport meta + 968px/768px/600px/500px/440px breakpoints + burger menu + auto-fit minmax grids + `min-width:0` + `overflow-wrap:anywhere` on bmc body. Live `mailto:mailto:sponsors@tripdialed.com?subject=Sponsorship%20Inquiry...` uses HTML-entity `&amp;` correctly between params. 3 code-reviewer rounds + 1 final-ship reviewer all returned ship-ready. **Amendment #1 (same PR):** `i18n.t()` was using NESTED lookup (`split('.').forEach`) on a FLAT-key dict (literal dotted names like `'tiers.title'`), so every lookup returned the raw key — page rendered literal `"tiers.title"` / `"plugins.sky.name"` etc. Fixed to direct `dict[key]` lookup with per-locale first / EN fallback / raw-key-on-miss for debug visibility. Inline FLAT-key comment in source now pins the contract so a future maintainer doesn't rewrite t() back to nested. **Backlog (i18n-PR-2):** extend `data-i18n` to legacy sections (Hero / Features / How It Works / About / FAQ / CTA / Stats strip / Mockup card / Footer nav links); localize locale-switcher `aria-label`; extract `--sponsor-accent` CSS variable (currently hardcoded `#60a5fa` + `rgba(59,130,246,0.35)` border, duplicated between `.sponsor-cta-btn` and `.sponsor-cta-pill`); consider Option C (extract the 1,449 LOC `<style>` block into sibling `landing.css` to ease editor navigability — pure ergonomics, no runtime cost since gzipped payload stays ~18.6 KB). | ✅ SHIPPED — `Landing.html` ~92 KB on disk / 18.6 KB gzipped (single round-trip, 1 cache key, 1 etag); `npm run build:legacy` propagated to `public/landing.html`; `npm test` baseline 213 pass + 24 pre-existing `Component_GearPreviewOverlay` failures; i18n Node-sandbox eval (EN lookup / ES lookup / unknown-locale → EN fallback / missing-key → raw key / `<strong>` markup preserved) all pass; flat-key bug caught + fixed in same PR. Architecturally done. |
| **51/N12** | Cross-frame modal migration — `Dialog_SavedLocation.html` (srcdoc iframe via parent realm) + `AstroEventsDialog.html` mount via `globalShowSharedModal`; co-update the `getBadgeClickHandler` string swap from `w.globalCloseWebAppModal()` to `w.globalCloseSharedModal('smc-saved-location-picker')` once both realms are on the shared-modal stack | 📋 DEFERRED — browser smoke-test gate (no manual verify possible) |

### 11.4 Sequenced priority recommendation

See §0 TL;DR "Next PRs to ship (in priority order)" table for the canonical sequencing.

---

## 12. PR-N11 Migration Plan — Cross-Reference

Full plan: **`server/migration-plans/phase-51-pr-n11-migration.md`**.

| Metric | Before PR-N11 | After PR-N11 v1 (current) | After PR-N12 (target) |
|---|---|---|---|
| Modals on `#webapp-modal-overlay` (legacy) | ~20 sites / 7 files | -6 migrated = ~14 sites (incl. 1 stub + 1 cross-frame resumable) | -1 (cross-frame) = ~13 sites |
| Modals on `globalShowSharedModal` | 17+ | 17+ + 6 = 23 | 17+ + 7 = 24 |
| Modals with "where am I?" affordance | 17+ | 17+ + 6 = 23 | 17+ + 7 = 24 |
| Modals with focus-trap | 17+ | 17+ + 6 = 23 | 17+ + 7 = 24 |
| Modals with ESC LIFO + live-prune stack | 17+ | 17+ + 6 = 23 | 17+ + 7 = 24 |

**PR-N11 v1 scope (6 files + CSS) — ✅ SHIPPED:**
- `Client_QuickEditors.html` (4 modal triggers at L9/L64/L95/L126)
- `Component_StartDateSelection.html` (1 trigger at L13)
- `Component_CrewQuickEditor.html` (show + reset + helper `_syncCrewBodyToSharedModal` for setter reflection — patched round 2 with stack pre-splice + post-swap scroll restore)
- `Component_Preferences.html` (3 wrong-id lookups — Preferences IS already `smc-preferences`)
- `Global_UI_Renderers.html` (rewrote `globalCloseWebAppModal` to delegate to `topmost`)
- `Global_Animation_Effects.html` (stub-only — full migration deferred to PR-N13)
- `Styles.html` (+ `public/Styles.html`) — per-modal overrides for `smc-crew-quick-editor` + `smc-saved-location-picker`

**PR-N12 deferred scope (cross-frame):**
- `Dialog_SavedLocation.html` (5+ cross-frame sites; requires browser smoke-test)

**PR-N13 (deferred behind browser smoke-test gate):**
 PR-N13 rounds 1+2 migrated **11 sites total** (5 chart overlays + 3 close-call migrations + 1 import progress + 2 gear/mission openers extracted). Of the original ~20 legacy `#webapp-modal-overlay` sites, **~5 remain**: Mainly the cross-frame sites in `Dialog_SavedLocation.html` (5+ cross-realm uses) and `AstroEventsDialog.html` (srcdoc modal mount path). These are deferred to PR-N12 pending the browser smoke-test gate. Once PR-N12 lands and Dialog_SavedLocation → `smc-saved-location-picker`, Global_Core.html L808 will flip the `w.globalCloseWebAppModal()` string to `w.globalCloseSharedModal('smc-saved-location-picker')` (id-specific, no stack traversal — see §10.4 47h for the SRP trail). Until PR-N12, the §12 table "Modals with where-am-I affordance" row sits at **"23 shared-modal stack-based + 11 PR-N13 migrated = 34 of ~40"**.

---

## 13. Open Decisions for the User

Five decisions remain open where the user's call shapes the work:

1. **Font hosting (§3.4)** — drop Google Fonts `<link>` entirely (privacy + offline), OR keep as a fallback for slow first paint?
2. **Phase 45 PR granularity (§8.5)** — ship all sub-passes (45b-45d) as 4 small PRs (each diff <30 min to review), OR as 1 big rename PR?
3. **Phase 46 PR split (§9.3)** — ship 9.3.A + 9.3.D + 9.3.E (safe, mechanical, ~2 days) as 1 small PR, then 9.3.B + 9.3.C (CSS critical + include classification, ~3 days) as a separate PR?
4. **`Component_LogicTuner/` folder vs file rename (§8.2)** — folder consolidation is cleaner but touches more imports; should we delay until after §10 Phase 47 SRP extractions so the folder contains already-decoupled modules?
5. **§8/§9/§10 interleaving vs §7 UX phases** — should the structural phases (§45-47) interleave with the UX phases (41-44), OR sequence (finish UX first)?

---

## 14. Cross-References

| Reference | Concern |
|---|---|
| `server/migration-plans/phase-51-pr-n11-migration.md` | PR-N11 detailed plan (modal migration §12) |
| `server/migration-plans/pain-points-1-7.md` | Legacy cleanup sweep (Phase 25 PR-A-F) |
| `server/migration-plans/renderTemplate-scriptlet-VM.md` | Boot pipeline (§9) + GAS retirement history |
| `UX_AUDIT.md` | **DEPRECATED — pointer file only.** Edit ARCHITECTURE.md §7 instead. |
| `Config.mjs` | Houses the JSON5 mirror that §2 says to remove |
| `Theme.mjs` / `Typography.mjs` | The JS SOT for design tokens (§3) |
| `fixtures/*.json5` / `fixtures/*.schema.json` | The JSON5 SOTs (§2) — 5 schemas use `additionalProperties:false` at every level; new keys fail CI loud |
| `scripts/validate-config.mjs` + `scripts/validate-config.tests.js` | ajv-backed fixture validator (§2.3); exit-code 0/1/2 mirrors `check-inline-json5-drift.mjs`; `--validate-only` emits a one-line CI summary per fixture |
| `ajv ^8.17.1` (dep) | JSON Schema validator; v8 ships dual CJS/ESM so the server-boot followup (§2.2 fail-loud-at-boot) lands with no extra dep on Vite's resolution |
| `server/config-loader.mjs` ✅ RENAMED | The previous `server/json5-loader.mjs` no longer exists |
| `vite.config.mjs` | Build pipeline; `staticFilesPlugin` mirrors source-of-truth into `public/` (§8.3, §9); the Vite-native plugin that should eventually replace the legacy `build-legacy-pipeline.js` entry (see §16.4.a, §16.4.d) |
| `server/build-legacy-pipeline.js` | Legacy GAS-directive resolver (`resolveIncludes` + the 7 `inlineXxxConfig` helpers); superseded by `vite.config.mjs` (see §16) |
| `server/template-strip-helpers.mjs` | Comment-aware pre-processor for the include regex; the one used by the build is `escapeIncludeDirectivesInComments` (see §16.2) |
| `eslint.config.mjs` | `max-lines` + `window.X` allowlist (§10.2) |
| `scripts/check-mirror-pairs.mjs` | Fail CI on `.mjs`/`.js` mirror divergence (§8.3, §10.2) |
| `scripts/audit-god-files.mjs` | Regenerate §8.4 inventory (§10) |
| `scripts/audit-test-coverage.mjs` | Regenerate test-coverage table (§10.2) |
| `scripts/audit-localstorage-namespace.mjs` | Regenerate storage-namespace table (§10.2) |
| `scripts/audit-window-namespace.mjs` | Regenerate window-namespace table (§10.2) |
| `js/shared-modal/core.mjs` | Shared-modal API (`globalRenderSharedModal` · `globalShowSharedModal` · `globalCloseSharedModal` · `globalCloseTopmostModal` · `globalSetModalSaveState`) (§7.2, §12) |
| `Styles.html` | `.smc-*` class names + `--z-*` registry (§12) |
| `Component_Preferences.html` | 2-column layout with left rail (§7.3 P3 corrected since it already ships) |
| `Client_Modals.html` | Modal opener registry (§7.2, §12 PR-N11) |
| `Onboarding/Onboarding_Handler.html` (handleFirstRun + 5s safety net only; 147 LOC thin orchestrator after polish cycle) + `Onboarding/Onboarding_Welcome.html` (4-step welcome + welcome-back + preset pickers + CSV sample importers, on `smc-onboarding-welcome` / `smc-onboarding-welcome-back`) | 4-step welcome (refactor for 41a) + welcome-extracted-as-component |
| `Onboarding/Onboarding_Home.html` | Step 0 dashboard (formerly `Step_Dashboard.html`; moved into `Onboarding/` per §8 §45d) |
| `Trip_MainView.html` (→ `Result_Chrome.html` per §8) | Result-view chrome |

---

## 15. Maintenance Protocol

This doc is the single source of truth for both architecture and UX. It updates on every PR that ships.

### 15.1 How PRs interact with this doc

When a PR ships, the PR description MUST update this doc. Specifically:

**When a Phase 41-44 TODO ships:** change `- [ ] **41x**` → `- [x] **41x**` in the matching subsection.

**When a phase status flips from 📋 to ✅ in the roadmap:** update the corresponding row in §11.

**When a file is renamed (Phase 45):** update:
- the row in §8.1 "Current top-level inventory"
- the row in §8.4 "God files at root level"
- the corresponding Cross-Reference in §14
- the `git grep` survey results in the PR description

**When a god-file is extracted (Phase 47):** update §8.4 + §11.1 (Status board — Architecture phases) + add a new `.tests.js` entry in §10.4.

**When a new pain point is identified:** add a row to §7.4 with the next available P-number. If a previously-listed pain point is resolved by the PR, change `❌ P8 17+ shared have affordance` to `✅ P8 [all modals unblocked / shipped]`.

**When the migration plan or any external companion changes:** update the corresponding Cross-Reference row in §14.

**Stamp updates:** every PR that touches a file in the auto-update list below must update the `Last updated:` line at the top of this doc + bump the PR's row in the §11.1-§11.3 status boards.

**Auto-update trigger list (a PR touching ANY of these paths requires a doc edit):**
- Any `fixtures/*.schema.json` file → update `fixtures/*.json5` mirror comment-block if range values or required keys changed; the strict `additionalProperties:false` means a new fixture key MUST require a matching schema PR
- Any `scripts/validate-config.mjs` or `scripts/validate-config.tests.js` → update §11.1 row if exit-code semantics changed
- Any `.html` file under root level → update §8.1 inventory + §8.4 god-file list + any related cross-reference
- Any `.mjs` file under root level → update §8.4 if line count crosses 2000 (god-tier threshold)
- `js/shared-modal/core.mjs` → update §7.2 modal inventory if any new `global*` function lands
- `scripts/audit-*.mjs` → update §10.2 row with the new finding, regenerate the relevant line counts
- `vite.config.mjs` (any of the `HTML_BUNDLES` or `staticFilesPlugin` paths) → update §8.1 + §14 cross-reference
- `server/build-legacy-pipeline.js` (any change to `resolveIncludes` or the `inlineXxxConfig` chain) → update §16.4 + §14
- `server/template-strip-helpers.mjs` (any change to `escapeIncludeDirectivesInComments`) → update §16.2
- `server/migration-plans/*.md` → update §14 cross-reference for the touched plan
- `package.json` (any `npm run *` script change) → update §11.1 architecture status if it's the routing for a Phase row

**Fallthrough rule** (for PRs touching files NOT in the auto-trigger list above, e.g. `.tests.js`, `.json5` fixtures, or new top-level dirs): the PR author bumps the `Last updated:` line, runs `npm run check:all`, and reviews whether §8.4 (god-file line counts) or §10.2 (namespace audit results) numbers have drifted. If they have, update them.

**Maintenance frequency:** the doc is touched on every PR, not on a schedule. The `Last updated:` line is the audit-history; the per-phase status boards are the live state.

### 15.2 What this doc is NOT

This doc is NOT:
- A reproduction of the source code (good docs explain intent; the code is the source of truth for behavior).
- An audit debate document (`Audit said X. User countered. I would have...` belongs in the PR description, not in the patch).
- A speculation document (if a phase is DEFERRED, list the items without arguing the alternatives — decisions go in §13).

If a section gets narrative-heavy, it gets trimmed in the next maintenance PR.

### 15.3 Single-doc invariant

This file (`ARCHITECTURE.md`) is the only architecture/UX doc.
Other docs that referenced the old two-doc split:
- `UX_AUDIT.md` — now a thin pointer (44 lines, mapping table only). Do not edit content there; edit here.

---

## 16. Build Pipeline — GAS `<?!= include ?>` Directives

> **Status:** Question raised in Phase 24 chat — "why `<?!= include ?>`,
> is it good, should we change?" Answer + sequenced TODOs below.
> Source of truth: `vite.config.mjs:htmlEmitPlugin` +
> `server/build-legacy-pipeline.js:resolveIncludes` +
> `server/template-strip-helpers.mjs`.

### 16.1 Why this syntax (history)

The project was originally a Google Apps Script (GAS) HtmlService
app. GAS uses `<?!= include('X'); ?>` as its native template
directive for HTML partial inclusion. When the project migrated to
Node (see `README.md`), the 80+ source-of-truth HTML files kept the
same directive syntax verbatim — rewriting every source file to a
different syntax was deferred to "later," and "later" is now.

The Node build script (`server/build-legacy-pipeline.js`) reimplements
GAS's resolution in JS, and `vite.config.mjs` reuses the same
helpers via `resolveBundleFromString` (Phase 1A, in progress per
`vite.config.mjs:1-30` Tier 1 toolchain migration comment).

### 16.2 Current state

Two parallel build paths exist:

- `vite.config.mjs` `htmlEmitPlugin` + `fragmentsEmitPlugin` —
  the modern path. Reads the 5 entry HTMLs, runs each through
  `resolveBundleFromString`, emits to `public/`.
- `server/build-legacy-pipeline.js` `build()` — the legacy path.
  Same helpers, same resolution, invoked via
  `node server/build-legacy-pipeline.js` (`npm run build:legacy`).
  Redundant with Vite; kept for belt-and-suspenders while Phase 1A
  matures.

The directive resolution (`resolveIncludes`) needs the comment-aware
pre-processor in `server/template-strip-helpers.mjs` to prevent
documented include-literal examples in code comments from being
interpreted as real directives. The current pre-processor is a
single linear state-machine walker (`escapeIncludeDirectivesInComments`,
~60 LOC) that escapes `<` to `&lt;` inside any comment region; the
two sibling helpers (`stripJsLineComments`, `stripHtmlBlockComments`)
are preserved from older inline versions but no longer used by the
build.

### 16.3 Tradeoffs (current state)

**Pros:**
- Zero rewrite of 80+ source files; migration was cheap.
- Build system is just a string-replace loop; `resolveIncludes` is
  <50 LOC.
- Directives don't collide with HTML or JS syntax (XML
  processing-instruction-style).

**Cons / friction:**
- Error reporting is weak — "Warning: Include file not found" tells
  you nothing about WHERE the bad directive was. No line/column, no
  source path.
- No parameterization: every directive is a static include. The
  80+ files have many "same-but-slightly-different" boilerplates
  (e.g. shared-modal opener) that could be collapsed if includes
  accepted data.
- Dual pipeline (`vite build` + `npm run build:legacy`) duplicates
  the entry point; helpers are shared but the wiring is not.
- Opaque to anyone who hasn't seen GAS HtmlService.

### 16.4 Future direction (sequenced TODOs)

- [ ] **16.4.a** Phase out the legacy `node
      server/build-legacy-pipeline.js` CLI entry. **Keep the file**
      as the helper library that `vite.config.mjs:32-36` `require()`s
      (`resolveBundleFromString`, `resolveIncludes`, `FRAGMENTS`,
      etc.). Only the `if (require.main === module) { build(); }`
      branch and the `build:legacy` npm script are removed. (⏳
      In progress per `vite.config.mjs` Phase 1A comment — Vite is
      the default build; legacy script still runs for
      belt-and-suspenders.)
- [ ] **16.4.b** Add position-aware error reporting to
      `resolveIncludes`. When a directive fails to resolve,
      surface the source file path + line + column, not just the
      directive path. Requires tracking byte offsets in the
      pre-processor.
- [ ] **16.4.c** Add parameterized includes. Extend the syntax to
      `<?!= include('X', { y: 1 }); ?>` and pass the data object
      into a child template scope. The 80+ source files have many
      repeated "same-but-slightly-different" boilerplates that
      parameterized includes would collapse. The biggest win.
- [ ] **16.4.d** Migrate to Vite-native `transformIndexHtml` /
      `transformInclude`. Vite already has first-class hook surface
      for transforming entry HTML. The existing `ul-html-emit`
      plugin reimplements this in custom code; migrating means the
      build becomes "Vite-standard" and any future Vite tooling
      works without modification. Long-term, blocks **16.4.e**.
- [ ] **16.4.e** (Optional, out-of-scope) Switch to a real
      templating engine (EJS / Nunjucks) for files that need
      conditionals, loops, or layout inheritance. The current
      `<?!= include ?>` syntax handles static includes only.
      Only worth doing if **16.4.c** proves insufficient.

---

## 17. Page Standards — Compliance Checklist (Every Page)

The standards below are **mandatory for every HTML surface in this codebase** — both the SPA runtime surfaces (`/index.html`, `/login.html`, `/landing.html`, etc.) and the legacy/auth surfaces (`/terms.html`, `/onboarding/`, `/reset-password.html`, etc.). The marketing landing page (`Landing.html`, Phase 51 PR-N13 LP SHIPPED, mirrored to `public/landing.html` via `npm run build:legacy`) is the **canonical reference implementation**; diff any new page against it. Detail + rationale for each standard lives in the relevant depth-section (§3 theme, §4 i18n, §5 a11y, §7 UX, §9 perf). This section enumerates the contract.

### 17.1 Compliance Table

| # | Standard | Cross-ref | Landing.html audit (PR-N13 LP SHIPPED) |
|---|---|---|---|
| 1 | `<meta name="viewport" content="width=device-width, initial-scale=1.0">` in `<head>` | §7.1, §9.1 | ✅ |
| 2 | `<html lang="en">` initial; mutated to active locale by `i18n.apply()` | §4.1 | ✅ |
| 3 | `<header role="banner">` + `<main role="main">` + `<footer role="contentinfo">` landmarks | §5.3 | ✅ |
| 4 | All regions use `aria-labelledby="h-..."` OR `aria-label="..."` (label required for landmark-without-heading, e.g. stats strip) | §5.3 | ✅ Hero + 5 new sections + stats + how + about + faq + cta all conform |
| 5 | Universal `:focus-visible` ring on all interactives (`a / button / summary / [tabindex] / [role="button"] / [role="switch"] / [role="region"]`) | §5.4 | ✅ Single rule covering all interactives |
| 6 | ≥3 responsive breakpoints; ≤968 px → burger nav; ≤768 px → multi-col grids → single-col | §7.4 | ✅ 968/768/600/500/440 px + burger + tier/sponsor/bmc collapses |
| 7 | Tap-target button padding ≥8 px vertical, ≥12 px horizontal | §5.5 | ✅ 8–14 px on btn-* + .bmc-badge + .sponsor-badge |
| 8 | All new string copy wrapped with `data-i18n="key"` referencing i18n dict | §4.2 | ✅ 72 attrs; 36+ en/es string pairs populated |
| 9 | i18n at minimum: en + es dict; localStorage persistence (e.g. `td_locale`); locale switcher with both halves independently `data-i18n`-wrapped | §4 | ✅ `td_locale` key; both halves `data-i18n="locale.current\|target"` |
| 10 | i18n helper MUST use FLAT-key lookup (`dict[key]`) when the dict shape is FLAT keys. Inline comment MUST pin the contract (NESTED `split('.')`-forEach silently fails — see PR-N13 LP Amendment #1) | §4.5 | ✅ FLAT-key comment in source pins the contract |
| 11 | i18n key carrying `<` markup MUST be applied via `innerHTML` (preserves `<strong>`). XSS-safety comment REQUIRED above the innerHTML branch | §4.6 | ✅ `tiers.footer` carries `<strong>free forever</strong>`; helper detects `<` and routes to innerHTML; XSS-safety comment present |
| 12 | Every external CTA link opens in new tab: `target="_blank" rel="noopener noreferrer"` | §7.7 | ✅ BMC badge, BMC strip, footer Support link all conform |
| 13 | `mailto:` href uses HTML-entity `&amp;` between params (subject + body percent-encoded for newlines `%0A` + non-ASCII). Click should also trigger `globalShowToast` (if available) to confirm the mail client was opened | §7.8 | ✅ Sponsor section uses `mailto:sponsors@tripdialed.com?subject=...&amp;body=...` w/ inline `globalShowToast` confirmation |
| 14 | Long copy in narrow grids: `min-width: 0` on the middle flex/grid child + `overflow-wrap: anywhere` on the text node (prevents 320 px overflow) | §7.4 | ✅ BMC strip body has both; BMC heading wraps on tiny phones |
| 15 | Marketing pages add always-visible support affordances for B2C fund-me (BMC) AND B2B partner-me (Sponsor). BMC = direct mailto (micro-action). Sponsor = anchor to mid-page section (context-before-action) | §7.7 | ✅ `.bmc-badge` mailto pill + `.sponsor-badge` anchor pill + mid-page sponsor section |
| 16 | Theme CSS custom properties on `:root` (`--bg`, `--accent`, etc.) — NO inline hex colors in body classes. (Sponsor-blue accent token is PR-N14 polish; current code shares `#60a5fa` + `rgba(59,130,246,0.35)` across 3 pill/badge/card sites) | §3.2 | ✅ 11+ tokens defined on `:root`; minor extraction debt noted |
| 17 | `@media (prefers-reduced-motion: reduce)` guard on `*, *::before, *::after` disables non-essential animations + transitions + smooth-scroll (WCAG 2.3.3 — Animation from Interactions) | §5.7 | ✅ `prefers-reduced-motion` media query added this PR-cycle |
| 18 | `<noscript>` fallback notice above `</body>` explaining JS-required state, NOT silent ghost UI for locale switcher + interactive features | §5.8 | ✅ Yellow-ribbon noscript block added this PR-cycle |
| 19 | `<meta name="description">` (≤160 chars) + OpenGraph (`og:title` / `og:description` / `og:type` / `og:url` / **`og:image`**) + Twitter Card (`twitter:card` / `twitter:title` / `twitter:description`) meta tags set on marketing landing pages (SEO + social-share previews) | §7.11 | ✅ Shortened meta description + 11 OG/Twitter tags added this PR-cycle (incl. `og:image` w/ TODO PR-NEXT comment for the asset) |

### 17.2 Compliance Audit Procedure

For any new HTML page in PR-N+1:
1. Open the page (or read it for static surfaces like `/terms.html`).
2. Walk the compliance table above; FAIL any row missing.
3. Fix any failure before merging.
4. Diff against `Landing.html` PR-N13 LP SHIPPED for canonical patterns.

For existing pages, the §10 audit scripts + future PR-N14 i18n runtime test stub surface regressions automatically.

### 17.3 Known Compliance Debt (this codebase)

- ~~`--sponsor-accent` CSS variable extraction~~ — DONE in PR-N14 polish round (token added to `:root`; 3 sponsor sites now reference `var(--sponsor-accent)` + `var(--sponsor-accent-border)`). Future light-mode swap is `:root` override only.
- Legacy sections of `Landing.html` (Hero h1 / Features 6 cards / How It Works 3 steps / About / FAQ / CTA / Stats strip / Mockup card / Footer nav links) not yet i18n-wrapped. **`i18n-PR-2.`**
- Locale-switcher's `aria-label` not localized yet (constant `"Switch interface language"` English). **`i18n-PR-2.`**
- No automated compliance test stub; manual audit only. **PR-N14 polish** to wire `scripts/audit-i18n-helper.tests.mjs` + page-level compliance checker into `npm test`.
- ~~`--warning-yellow` CSS variable extraction~~ — DONE in PR-N14 polish round (token added to `:root`; `.noscript-banner` background now uses `var(--warning-yellow)`).
- **URL-level locale differentiation for proper hreflang support** — current `Landing.html` switches locale client-side via `localStorage.td_locale` (single URL across `en` + `es`), so hreflang alternates can't point at different variant URLs (Google treats this as duplicate content). Real SEO multilingual support requires URL-level locale differentiation (`?lang=es`, `/es/landing.html`, or route-mapped `/es/`).  See §7.11 Hreflang caveat. **Deferred to post-Phase-51 SEO PR, NOT PR-N14 polish (structural change).**

### 17.4 Landed-and-marked-done (this PR-cycle)

- **`/landing.html` (marketing, public-facing)** — Phase 51 PR-N13 LP ✅ SHIPPED + 2 amendments (flat-key helper fix Amendment #1; sponsor-badge pill Amendment #2). Audit: **19 of 19 standards met** (rows above all ✅). Standards added this PR-cycle (closes 3 reviewer-identified gaps): row 17 reduced-motion guard, row 18 noscript fallback, row 19 meta description + OpenGraph + Twitter Card set. **Marked DONE** in §11.3 row 51/N13 LP + §17.4 here. Last verified: **2026-07-12** (commit `17d60f4`, pre-PR-N14 polish). Re-audit gate: any PR that touches `Landing.html` must re-run the §17.1 row-by-row audit against this canonical reference. **FINAL: marked DONE — locked.**
- **`/login.html` (auth-shell, sign-in + register + Google OAuth)** — Phase 51 PR-N14 auth-shell pass ✅ SHIPPED. Auth-page subset of §17.1 (rows 15 BMC/Sponsor pills + 19 meta description/OpenGraph cards are NOT required for auth, marked N/A): **14 of 14 applicable standards met**, plus 5 marketing-only rows marked N/A. New structural additions this pass: `<html lang="en">` initial + i18n swap, universal `:focus-visible` ring covering tabs/forms/toggles, `<header role="banner">` + `<footer role="contentinfo">` landmarks wrapping brand-top + brand-bottom, `aria-labelledby="brand-title"` + `aria-labelledby="form-title"` wiring brand-panel + form-card, `<noscript>` fallback banner + `noscript .form-card { opacity:0.5; pointer-events:none }` defensive rule (auth pages: fetch POST requires JS), i18n flat-key en/es dict (`auth.*` namespace) + DOM walker, locale switcher button (English | Español), mailto support link with `?subject=Trip%20Dialed%20Support`, switchTab dynamic-title localization (sets `data-i18n` attr + calls `i18n.apply()`). Last verified: **2026-07-12** (commit TBD, post-PR-N14 polish). **Marked DONE.**
- **`/forgot-password.html` (auth-shell, password-reset request)** — Phase 51 PR-N14 auth-shell pass ✅ SHIPPED. Same auth-page subset audit as `/login.html`: **14 of 14 applicable standards met**, plus 5 marketing-only rows marked N/A. Same structural additions. Last verified: **2026-07-12**. **Marked DONE.**
- **`/reset-password.html` (auth-shell, password-reset confirm; URL ?token=)** — Phase 51 PR-N14 auth-shell pass ✅ SHIPPED. Same auth-page subset audit as `/login.html`: **14 of 14 applicable standards met**, plus 5 marketing-only rows marked N/A. Same structural additions. Last verified: **2026-07-12**. **Marked DONE.**
- **`/Onboarding/*` GAS-injected fragments (5 files: Shell/Home/Welcome/Spotlight/Handler rendered inside the SPA shell)** — Phase 51 PR-N14 onboarding-bundle pass ✅ SHIPPED. These are NOT standalone HTTP pages — they're `<?!= include(); ?>` snippets injected into the index.html SPA template. Standards marked ALREADY-PROVIDED-BY-PARENT (no per-fragment work needed): rows 1 viewport, 2 html lang, 3 page-level landmarks, 5 universal :focus-visible, 6 breakpoints, 14 long-copy wrapping, 16 theme tokens at `:root` of host page. Fragment-applicable audit: **11 of 11 applicable standards met** (rows 4 aria-labelledby on `#step-0`, 7 tap-targets on `.db-btn-*`, 8 data-i18n hooks on every static + injected user-visible string, 9 i18n key annotations on loader strings, 10 i18n attr-key contract wired across Welcome + Spotlight, 11 XSS-safety preserved (data-i18n attrs are inert on innerHTML until SPA walker fills them), 12 `rel="noopener noreferrer"` added to `#bmc-corner-btn`, 13 no mailto in onboarding, 15 BMC already on every page). New structural additions: `role="button" tabindex="0" onkeydown` (Enter/Space) wired onto 7 interactive divs in Onboarding_Home (`#user-info-display`, `#status-badge-location`, `#status-badge-connection`, `#active-mission-summary-card`, `#dashboard-saved-locations-card`, `#dashboard-plugins-card`, `#mgmt-stats-card`) + 5 dynamically-injected preset/gear-closet cards in Onboarding_Welcome, plus `role="status" aria-live="polite"` on the 2 spotlight tour banners for screen-reader announcement. Last verified: **2026-07-12**. **Marked DONE.**

### 17.5 i18n attr-bridge + shared-modal injection invariant (Phase 24 PR-N14d)

✅ SHIPPED.

- **i18n attr-bridge**: `i18n.apply()` resolves 4 attribute hooks (`title`/`aria-label`/`placeholder`/`alt`) alongside `[data-i18n]`, via `i18n.t()` + `el.setAttribute()` with a missing-key guard that skips the assignment.
- **Cross-host activation**: `Dialog.html` activates the same walker for its GAS-injected `Onboarding/*` fragments via `js/i18n-bridge.mjs` on `DOMContentLoaded`, sharing `localStorage.td_locale`.
- **shared-modal injection invariant**: every `innerHTML =` site in `js/shared-modal/` + `public/js/shared-modal/` must use an escape helper — no static-literal exceptions, auditable via a one-liner grep.

Last verified: **2026-07-12**. **Marked DONE.**

### 17.6 i18n expansion + auth-page banner row (Phase 24 PR-N14e)

✅ SHIPPED. ~100 new i18n keys across 4 i18n-capable pages; auth-banner with BMC + Sponsor + locale pills on Login/Forgot/Reset. Session notes: `migration-plans/PR-N14E-i18n-expansion.md`.

Last verified: **2026-07-12**. **Marked DONE.**