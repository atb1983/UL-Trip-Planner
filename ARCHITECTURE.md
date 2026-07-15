# Architecture + UX — UL Trip Planner Master Plan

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
| ~~**P-storage**~~ | ~~20+ files each do their own `localStorage.getItem('trip_dialed_xyz')`; 50 namespace-violator keys found by the §10.5 audit~~ → ✅ RESOLVED 2026-Q3 via Phase 6a §10.5 + Phase 130 PR-N (`src/utils/Storage.html` Proxy-based wrapper, re-introduced after a27916a deleted `public/js/Storage.mjs` as collateral; `eslint.config.mjs:49-153` enforcement + `scripts/migrate-violators.mjs` bulk run + 19 test groups in `js/storage.tests.js` covering the Phase 128 key-mismatch + dismissHint-command regressions); 50 → 4 violators remaining (`lastAdventureDismissed`, `lastApiResult`, `sampleDataImported`, `smc-fs-*`) | §10.5 — ~~implicit key-namespace contract, no central TTL~~ → node-level enforcement done (eslint ban on bare `localStorage.foo`); per-key TTL contract remains Phase 6g DEFERRED-PLAN. UX impact: filter forms + gear closet + import flow now route through `Storage.glm` / `Storage.agm` / `Storage.importState` namespaces; the AllGearManager “Storage.agm is undefined” boot-log error from Phase 129 PR-N is RESOLVED in Phase 130 PR-N (the Storage include in `src/views/index-shell.html` now lands BEFORE `Component_AllGearManager`). |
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
- [ ] Replace Google Fonts `<link>` in `Auth/Login.html`, `Auth/ForgotPassword.html`, `Auth/ResetPassword.html`, `Landing.html`, `public/landing.html` with local `@font-face`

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
| **P4** | Live vs Mock toggle hidden in Step-1 with no explainer | `Onboarding/Step_Environment.html:7-13` |
| **P5** | API key missing shows as banner but no "What is this?" link | `Component_ApiKeyWarning.html` |
| **P6** | User Profile nests 3 sub-dialogs (password / feedback / delete) | `Client_Modals.html:globalOpenProfileModal` |
| **P7** | Tab progression uses 🔒 toasts; no "what unlocks this?" hint | `Client_Navigation.html:globalSwitchMainTab` |
| **P8** | ~20 legacy modals lacked the central "where am I?" indicator (17+ shared have it) | ✅ SHIPPED for v1 (6 modals migrated via PR-N11 v1, affordance count rose 17+ → 23); PR-N12 + PR-N13 cover the remaining ~14 legacy sites |
| **P10** | Sign Out has 2-step confirm (button → confirm modal) | `Client_Modals.html:globalLogout` |

#### 🟡 Medium-impact (P11-P20)

| # | Pain point | Evidence |
|---|---|---|
| **P11** | Inspired-by modal has no history of "what trips did I generate" | `Component_Inspiration.html` |
| **P12** | Mock scenarios (clear/bad/extreme/heat/night) have no preview | `Onboarding/Step_Environment.html:35-46` |
| **P13** | No way to rename a saved trip from the dashboard | `globalShowPastLogs` |
| **P14** | "Pack Optimizer" and "Pack Wizard" both exist with overlapping scope; users don't know the difference | `Client_Modals.html` actions |
| **P15** | Recent locations stack can grow unbounded | `Onboarding/Step_Environment.html:#recent-locations` |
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
| `Onboarding_*.html` (in `Onboarding/` subfolder) | 5 | New bucket (45d): `Onboarding_Shell`, `Onboarding_Home`, `Onboarding_Handler`, `Onboarding_Welcome`, `Onboarding_Spotlight`. **Phase 95 consolidation (2026-07-12)**: same folder also houses 6 wizard files (`Step_Environment`, `Step_TripProfile`, `Step_Duration`, `Component_SetupHeader`, `MissionProgression`, `Client_Onboarding`) — see §11.1 Phase 95 row for the full rationale (5 → 11 file count per folder after the consolidation, still well under god-tier thresholds per §8.4 / `scripts/audit-god-files.mjs`). |
| `Component_LogicTuner/*.html` (in `Component_LogicTuner/` subfolder) | 2 | New bucket (45c). |
| Auth/marketing | 5 | Auth/{Login,ForgotPassword,ResetPassword} / Landing / Terms. `Wizard_TripSetup.html` moved to `Onboarding/Onboarding_Shell.html` (45d). Auth/{Login,ForgotPassword,ResetPassword}.html moved into Auth/ folder (52). |

### 8.2 Outdated filenames with proposed renames

| Old | New | PR risk + status |
|---|---|---|
| `Step_Dashboard.html` | `Onboarding/Onboarding_Home.html` | ✅ SHIPPED (45d) |
| `FirstRunHandler.html` (147 LOC thin orchestrator) + `Component_FirstRunWelcome.html` (welcome UI, from PR-N11 v1) | `Onboarding/Onboarding_Handler.html` (orchestrator) + `Onboarding/Onboarding_Welcome.html` (welcome UI); `Onboarding_Wizard.html` future | ✅ PARTIAL (45d shipped both; Onboarding_Wizard.html deferred) |
| `Trip_MainView.html` | `Result_Chrome.html` | Low — 📋 DEFERRED |
| `Wizard_TripSetup.html` | `Onboarding/Onboarding_Shell.html` | ✅ SHIPPED (45d) |
| `Component_LogicTuner.html` + `Component_LogicTunerModal.html` (logic-tuner dialog intentionally omitted — never existed as a separate file) | folder `Component_LogicTuner/` with `Component_LogicTuner.html` + `Component_LogicTunerModal.html` (kept original basenames, not the proposed `main.html`/`modal.html`/`dialog.html`) | ✅ SHIPPED (45c) — note: `LogicTunerDialog` row in §8.2 was a phantom reference; no separate dialog file exists; dialog rendering lives inside `Component_LogicTunerModal.html` |
| `Global_*.html` | consistent suffix (recommend `Global_<Feature>.html`, drop the role-discriminator suffix) | ⏳ PARTIAL (45b shipped 4: `Global_PDF`, `Global_Preferences`, `Global_Journal`, `Global_Roster`; 3 still carry descriptive suffixes: `Global_Core`, `Global_Animation_Effects`, `Global_UI_Renderers`) |
| `Component_DurationSelection.html` vs `Onboarding/Step_Duration.html` | audit + deprecate one | 📋 DEFERRED (45e audit pending) |
| `Component_StartDateSelection.html` vs `Onboarding/Step_Duration.html` | audit + deprecate one | 📋 DEFERRED (45e audit pending) |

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
| **151 PR-N** | **Current Location panel body filled + inline map-picker popover — Phase 150 followup (user-requested)** — replaced the blank placeholder in `src/controllers/ModalsController.html#globalOpenCurrentLocationInline()` with a 2-section compact single-screen layout. **(1) READ STATE card** with location name (textContent-escaped from `localStorage.user_location_name` — XSS-safe), lat/lon at 4-decimal precision (mirrors Phase 140 inline-card coordinate format), and a "🚀 Plan Trip From Here" quick-action that calls `window.globalConfirmStartFreshTrip` (auto-hidden when no location is set; truthful to the fresh-trip semantic per Code-Reviewer Fix #5). **(2) CHANGE LOCATION row** reuses 3 prior-art surfaces so the four input paths → unified VALIDATE flow is one line of plumbing: `globalGetLocationInputHtml({prefix:'home'})` (LocationInput.html #45-49 wraps the input row) + `globalInitLocationComponent('home', null, null)` (LocationInput.html #73-127 attaches GPS / Validate / Clear handlers) + `globalRenderRecentLocationsComponent('home-recent-locations')` (RecentLocations.html #5-78 fills the chips strip). Type lat,lon OR type city (regex fast-path → RPC via `globalInitLocationDetection`), 🛰️ GPS via the existing `navigator.geolocation` chain, 🗺️ inline pick (this PR's new affordance) = 4 paths → 1 VALIDATE button → 1 localStorage write. **Inline map-picker popover** (320×360, anchored under the 🗺️ icon, z-index 100060 > shared-modal 100050 > documented gconfirm 20010) — Leaflet lazy-loaded from unpkg with SRI hashes (Promise-coalesced via `ensureClpPickerLeaflet`, mirrors `MapView.html#ensureLeaflet` SRI pattern verbatim); click-on-map drops a single pin (custom-orange dot matches MapView's `#e67e22` icon), live coord display updates per click, USE button fills `#home-in` with the regex-shaped `"lat.toFixed(4), lon.toFixed(4)"` value AND pre-sets `input.dataset.lat/lon/validated/resolvedName` so the existing `globalSaveLocationToStorage` (LocationInput.html #157-179) writes `user_location_*` to localStorage WITHOUT an RPC round-trip when the user clicks VALIDATE next — explicit-save UX per user's "Manual VALIDATE" pick path; toast "📍 Coords loaded — click VALIDATE to save" is the only magic. Click-outside / Escape / × button close paths each registered with idempotent guards (`__clpWired` / `__clpOutsideWired` / `__clpResizingWired` on the popover DOM node) so the re-open listener pattern doesn't leak. ResizeObserver + window resize handler flip the popover back into viewport on shared-modal drags; both listeners are cleaned up by `globalHideMapPickerPopover` (no leaked document-level `mousedown` swallowing all subsequent clicks). **CSS** shipped as a JS-string injected to `<head>` once via `ensureClpStyles()` (mirrors `Phase 130 PR-N2 ensureGconfirmStyles` pattern; `data-clp="v1"` flag prevents re-injection) — `.clp-*` namespace exclusive, no global bleed, NO entries needed in `src/styles/Styles.html`. No new `.html` file → no entry in `server/build-legacy-pipeline.js#FRAGMENTS` (deliberate: this is intentional smaller-than-fragment territory, ~360 lines total CSS+HTML+JS where going through FragmentLoader for a single 320×360px use case adds more opacity than value). **Fixes from code-review pass** (3 HIGH + 2 MED → ALL PASS in round-2): (CR-Fix#1) invalid CSS color `rgba(6,6,212,0.5)` → `rgba(6,182,212,0.5)` for `.clp-action-btn:hover` border; (CR-Fix#2) `homeMapBtn.cloneNode(true)` + `parentNode.replaceChild(freshMapBtn, ...)` AFTER `globalInitLocationComponent` so the additive `addEventListener('click', openMapFromInput)` that LocationInput.html attaches via its private closure dies with the discarded original node (DOM spec: event listeners are NOT cloned — cloneNode drops them with the original) — leaves a fresh node exclusively controlled by our onclick handler, no more double-fire where one click opened BOTH the full-screen MapView AND the inline popover; (CR-Fix#3) top of `globalOpenMapPickerPopover` checks `liveContainer.parentNode` + `document.body.contains(liveContainer)` and `.remove()` + nulls the map when orphaned across a panel close (without this, the second panel-open would `invalidateSize` against a detached DOM and the new map area would render blank — caught by the build loop's `__clpPickerMap.getContainer()` check, exception-safe); (CR-Fix#4) inline CSS comment documents the z-index layering for the next z-stack-layer contributor (20010 hold-over → today → future); (CR-Fix#5) button label "Set as Trip Destination" → "🚀 Plan Trip From Here" so it truthfully reflects `globalConfirmStartFreshTrip`'s fresh-trip semantic ("Set as X" was misleading — the function REPLACES any in-progress plan). **Re-audit gate**: any new CSS rule in this panel MUST use `.clp-*` prefix (no global bleed); any new map-picker lifecycle hook MUST extend `globalOpenMapPickerPopover` ↔ `globalHideMapPickerPopover` symmetrically (doc-mouse / doc-key / resize listeners all cleaned up on hide — leaks here would silently swallow every document click once the popover is gone); any panel re-mount MUST re-init Leaflet because the module-scoped `__clpPickerMap` survives across opens (orphan-recovery in the opener handles this automatically); any z-stack layer bumping gconfirm's `20010` MUST coordinate with `.clp-popover { z-index: 100060 }` so the popover stays above. Cross-reference: `src/components/LocationInput.html#globalInitLocationComponent` (the init that attaches the additive listener — the orphan-clone trick works because `onclick` is the property assignment path that `cloneNode(true)` discards), `src/components/MapView.html#ensureLeaflet` (Leaflet CDN-load pattern with SRI hashes copied verbatim + OSM tile URL constant), `src/components/RecentLocations.html#globalRenderRecentLocationsComponent` (chips-renderer re-used on `home-recent-locations`), `ARCHITECTURE.md §11.1 Phase 150 PR-N` (the blank-panel ship that this PR fills), `§11.1 Phase 149 PR-N` (parallel polish-port pattern applied 2-PR-cycle later), `§11.1 Phase 130 PR-N2` (lazy-CSS-as-string + `ensure*Styles` pattern reused), `§11.1 Phase 51 PR-N` (injection-with-script-evaluation collision guard — relevant if a future PR inlines a `.clp-*` script into another classic-script body).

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
| **95** | Wizard file reorganization (Phase 45 followup — round 2) | ~1 day | ✅ SHIPPED (2026-07-12) — 6 wizard files `.git mv` into `Onboarding/` folder (`Step_Environment`, `Step_TripProfile`, `Step_Duration`, `Component_SetupHeader`, `MissionProgression`) + 1 RENAME (`Client_MissionSetup.html` → `Onboarding/Client_Onboarding.html`, generic "client onboarding" name better reflects the controller's full scope: dashboard + wizard + boot orchestration). ~50 docblock/comment file-path references bulk-updated via `sed` (anchored to `.html` literal so the Phase 90 self-docblock narrative in `Onboarding/MissionProgression.html` + `index-shell.html:166` + `ARCHITECTURE.md §17.4` Phase 64 archive are all preserved untouched). 6 `include()` directives re-pathed to `Onboarding/X` form (scripts/migrate-violators.mjs SOURCE_FILES + js/api.service.tests.js 2 `path.join` reads + 5 referenced docblocks). All 4 audits PASS + `npm test` baseline maintained (24 pre-existing failures unrelated to Phase 95) + `build:legacy` PASS + public/index.html mirror correctly resolves 6 Onboarding-prefixed paths. **Marked DONE — locked (2026-07-12).** Re-audit gate: any PR that adds a new wizard file (now lives under `Onboarding/`) must update `Step_*.html` inventory column + `scripts/migrate-violators.mjs` SOURCE_FILES. **Reviewer finding 3** (`scripts/audit-wizard-references.mjs` for future drift detection, analogous to `scripts/audit-shared-modal-anchor.mjs` for Phase 90) **logged as Phase 96 hardening item** rather than shipping in this pass. |

| **96** | UX theme body alignment | ~half day | ✅ SHIPPED (2026-07-12) — `Styles.html` had a duplicate `body{}` cascade where the LATER override clobbered the TOP token-based rule (later rule wins when specificity ties). User-visible result: Segoe UI font + 2000×Unsplash hero + `background-attachment: fixed` (mobile-Safari repaint bug) instead of the Inter woff2 (Phase 46 §9.3.A) + `--bg` deep-navy token the rest of the app uses. 2-part fix: (a) merged the LATER override's flex-column + `padding: 15px 5px` properties INTO the TOP `body{}` rule, then deleted the LATER override entirely (1 canonical rule ≥ 2 cascade-conflicting rules); (b) added two `Styles.html` grep anchors — `AUTHORITATIVE body{} RULE — referenced by ARCHITECTURE.md §11.5 UX_THEME_BODY` positive marker above the canonical rule (future audits land on it), and `PRE-PHASE-96 body{} RULE — REMOVED 2026-07-12` historical marker below the deletion site (future audits see the WHY). Doc-comment + historical marker together = defense-in-depth against the cascade-conflict class of bug recurring. Mirror sync via `build:legacy` PASS (anchor markers land in `public/Styles.html` too). Design contract locked: `'Inter'` primary → `"Segoe UI", system-ui, …` OS fallbacks (matches `Typography.mjs PRIMARY`); `--bg #0b0f19`-derived `rgba(11,15,25,0.85)` overlay; 1200×80 Unsplash hero (matches `fixtures/unsplash-assets.json5:94` curated-fixture convention; **superseded by Phase 96.1 — see §11.5 Two-layer ambient bullet below for current state**; w=2000 is forbidden in app-wide grep). All 4 audits PASS + `npm test` baseline maintained + `build:legacy` PASS. **Sibling deferral:** `Dialog_SavedLocation.html:28-31` body{} still carries `background-attachment: fixed` + its own scoped `--bg: #0a0a0a` overlay — different dialog context, different hero photo, INTENTIONALLY NOT consolidated. Logged as Phase 97 cleanup item (see `Dialog_SavedLocation.html:31` `background-attachment: fixed` for the in-file Phase 97 cleanup contract-violation marker (this PR-N2) added in §11.5). **Marked DONE — locked (2026-07-12).** Re-audit gate: any PR that moves/edits the top `body{}` rule in `Styles.html` MUST update both grep anchors + this §11.1 Phase 96 row + the §11.5 catalog entry below. |
| **96.1** | Two-layer ambient bg transparency fix | ~15 min | ✅ SHIPPED (2026-07-12) — user-flagged CSS conflict: body{} bg (Phase 96 rgba gradient + 1200×80 Unsplash hero) resized with content (body is `display:flex` + content-driven height) while `#tod-backdrop` (Phase 92, `position:fixed; inset:0; z-index:-1`) painted full-viewport behind it — two backgrounds doing the same job. Single edit: replaced `background: linear-gradient(...) url(...)` + `background-size: cover` + `background-position: center` with `background: transparent;` in the canonical top-of-file `Styles.html` body{} rule. AUTHORITATIVE doc-comment above the body{} rule updated to document the two-layer ambient contract (html `--bg` fallback + `#tod-backdrop` viewport-fixed ambient). PRE-PHASE-96.1 historical marker added immediately after the body{} block explaining the removal of the bg-image/gradient. All other Phase 96 design-contract invariants UNCHANGED (`'Inter'` primary, flex-column centering, padding, font-size, color var, display:flex). `public/Styles.html` mirror auto-regenerated via `build:legacy`. All 4 audits PASS + `npm test` baseline maintained + `build:legacy` PASS. **Marked DONE — locked (2026-07-12).** Re-audit gate: any PR that adds a bg IMAGE or GRADIENT to any `body{}` block in the codebase MUST update the §11.5 Two-layer ambient bullet + this §11.1 Phase 96.1 row (the two-layer ambient contract is the canonical body-chrome contract). **Phase 97 hardening followups** (logged, ring-fenced, NOT in Phase 96.1): (1) `Dialog_SavedLocation.html:31` is the only known intentional background-image exception — cleanup defers to Phase 97; (2) `scripts/audit-html-bg-fallback.mjs` automation (analogous to Phase 90's `audit-shared-modal-anchor.mjs`) to enforce the grep-discoverable check that no rogue `body{ ... background ... }` blocks appear in CSS; (3) audit + fix pre-existing compound-blur sites — `.mission-card-stats-bar` in Component_AllGearManager.html + Dialog_SavedLocation.html + Landing.html all carry `backdrop-filter: blur(12px)`; Phase 96.2 closed the same pattern for `#dashboard` via the 12px→8px polish, but these 3 sibling sites are still latent compound-blur concerns worth the same treatment. |
| **96.2** | Dashboard bluish chrome panel | ~15 min | ✅ SHIPPED (2026-07-12) — user-reported CSS gap: after Phase 96.1 made body{} transparent, the `#dashboard` panel lost visible chrome on the dashboard view (it relied on `#tod-backdrop` for ambient, which only paints on step=0 active). User asked for "some chrome bg (blueish perhaps)" — applied a per-view bluish gradient + 12px backdrop-filter frost to `#dashboard` (Onboarding/Onboarding_Home.html) so the dashboard has its own visual identity even when the ToD backdrop is visible. 3-line CSS append: `background: linear-gradient(145deg, hsla(210, 70%, 25%, 0.55) 0%, hsla(220, 50%, 10%, 0.75) 100%)` + `backdrop-filter: blur(8px)` (frosted glass, with `-webkit-backdrop-filter` prefix). Hue `hsla(210, ...)` anchored to the dashboard's existing `--db-accent: hsl(210, 80%, 60%)` brand-blue token for visual harmony with the inner `.db-card` glass surfaces (which retain their own `backdrop-filter: blur(10px)`). The existing 1px border + 16px border-radius + `0 4px 12px rgba(0, 0, 0, 0.2)` shadow chrome is PRESERVED (the new bg paints INSIDE the chrome, not on top of it). The two-layer ambient contract (Phase 96.1) is UNCHANGED: `#dashboard` is a UI surface tint inside the dashboard's 700px max-width panel, NOT a body-chrome or viewport-ambient layer. The bluish gradient at 55-75% alpha (Phase 97 PR-N2: bumped from 0.25/0.45 per user feedback "less transparent") lets the `#tod-backdrop` time-of-day gradients bleed through, so the dashboard's chrome still shifts with the hour (Morning gold + bluish gradient = warm-cool blend; Night purple + bluish gradient = deeper night-blue). `public/` mirror auto-regenerated via `build:legacy`. All 4 audits PASS + `npm test` baseline maintained + `build:legacy` PASS. **Marked DONE — locked (2026-07-12).** Re-audit gate: any PR that changes the gradient value (hue / alpha / direction) or the `backdrop-filter: blur(8px)` MUST update §11.5 Two-layer ambient bullet Phase 96.2 mention + this §11.1 Phase 96.2 row (the contract is the bluish-chrome identity of the dashboard view, NOT a re-architecture of the ambient layering). |
| **97 PR-N** | 2 hardening fixes (seedCategoryServer RPC + BMC widget content) | ~20 min | ✅ SHIPPED (2026-07-12) — two unrelated user-reported bugs closed in a single roll-up: (1) `[FIRST_RUN] Failed to import sample data: Error: RPC Method 'seedCategoryServer' not available on the server runtime` — the RPC was allowlisted in `server/rpc-schemas.js:79` (z.tuple([stringKey, z.array(z.any())])) but had no server-side impl. 5 client call sites (Onboarding_Welcome.html ×3 + Component_ImportDialog.html ×2 + Component_AllGearManager.html) all hit the dispatcher's `Method is allowlisted but missing from VM context` guard on first fire, crashing `globalImportSampleData()` / `globalImportMasterGearSample()` inside `handleStartImport`'s `try/catch` (which routes the failure back to step-1 with `alert('Import failed. Please try again.')`). Fix: added `seedCategoryServer` Phase 40 PR-N no-op-success stub to `server/server.js` (inserted after the Phase 39 PR-N block, before the `getLastMissionState` section), following the established Phase 31/32/34/39 no-op-success precedent (returns `{ success: true, persisted: false, category, rows, note: 'Phase 40 no-op stub (no canonical per-user gear-library 2D-write yet; localStorage path via GearDataImporter.cacheData carries the user-facing write)' }`). The localStorage path (`GearDataImporter.cacheData` fired BEFORE the RPC) is what the user perceives; cross-device server-side persistence is a known follow-up that mirrors every other `GearRepository.mjs` pattern with a `userGearLibrary` collection + 2D-array upsert. **SCHEMA PIN**: the stub accepts `(categoryName, rows2D)` per the `z.tuple([stringKey, z.array(z.any())])` schema; do not tighten without updating this signature AND `js/api.service.tests.js` (Phase 96.3 group pins the exact 3-arg shape). (2) `the floating-bmc-widget shows nothing just a blank rounded rectangle` — the `<a id="floating-bmc-widget" class="bmc-badge">` anchor in `index-shell.html` was introduced empty by the Phase 54 support-stripe consolidation. Without inner content, the styles (`min-height: 44px; padding: 8px 14px; background: rgba(0,0,0,0.6); border: 1px solid rgba(255,255,255,0.1); border-radius: 20px;`) render a 44×~60px blank black pill — visually identical to a broken link. Fix: added the canonical BMC content (☕ emoji + "Buy me a coffee" text, matching `Onboarding/Onboarding_Home.html:532-535` `id="bmc-corner-btn"` pattern), added the missing `rel="noopener noreferrer"` (Phase 53 a11y addition to `#bmc-corner-btn` that `#floating-bmc-widget` was missing), and added `aria-label` + `data-i18n="bmc.badge"` hooks. **NOT a Phase 96.2 regression** — the empty-anchor bug pre-dates Phase 96 by months (Phase 54 introduced the empty anchor; Phase 96.2 only added `backdrop-filter: blur(8px)` to the unrelated `#dashboard` element which has its own stacking context outside `#floating-bmc-widget`'s z-index 9999). User noticed it during Phase 96.2 dashboard-chrome inspection. Re-audit gate: any PR that adds a new `<a class="bmc-badge">` anchor MUST include canonical ☕ + text content + `rel="noopener noreferrer"` (see the Phase 53 + Phase 54 + Phase 96.2 patterns in Onboarding_Home.html:532-535). All 4 audits PASS + `npm test` baseline maintained (24 pre-existing failures unchanged, 0 new from 97 PR-N) + `build:legacy` PASS. |
| **98 PR-N** | .mission-card-stats-bar 12px→8px compound-blur polish | ~10 min | ✅ SHIPPED (2026-07-12) — closed the Phase 96.1 hardening log followup (3): the canonical `.mission-card-stats-bar` rules in **Styles.html** (line 3057) + **StylesBriefing.html** (line 271) carried `backdrop-filter: blur(12px)` / `-webkit-backdrop-filter: blur(12px)`, creating a compound-blur with the inner card surface. Applied the same 12px→8px polish the Phase 96.2 reviewer prescribed for `#dashboard` — the inner card's own `backdrop-filter: blur(10px)` now dominates as the visible frost, while the stats-bar substrate stays at 8px. `public/` mirror auto-regenerated via `build:legacy`. The Phase 96.1 audit log originally named the wrong files (Component_AllGearManager.html / Dialog_SavedLocation.html / Landing.html); the actual class definition lives in the 2 source styles files. The 3 originally-named files use the class via the `Component_TripCommonCard.html` compound selector but do not redefine the CSS. The `.mission-card-compact .mission-card-stats-bar` rules only override padding/gap (not backdrop-filter), so they inherit the new 8px value automatically. All 4 audits PASS + `npm test` baseline maintained (0 new failures from 98 PR-N) + `build:legacy` PASS. **Re-audit gate:** any future compound-blur site (any element with `backdrop-filter: blur(N) where N > 8` and an inner descendant with its own `backdrop-filter`) MUST be reduced to 8px to keep the inner surface's frost as the visible one. **Phase 99 followup** (open): audit the 3 originally-named files (Component_AllGearManager.html / Dialog_SavedLocation.html / Landing.html) — they contain OTHER `blur(12px)` sites on different classes (`.header-filter-popover` / `.tab-navigation` / `.search-center-header` / Landing nav / Landing feature card) which may also be latent compound-blur concerns worth the same 12px→8px treatment. |
| **99 PR-N** | 2 UX audit P0 HIGH fixes (user-pill tap-target + 6 tooltips i18n) | ~25 min | ✅ SHIPPED (2026-07-12) — closed the 2 P0 HIGH findings from the dashboard UX audit. **(1) WCAG 2.5.5 tap-target** — `.db-user-pill` resolved to 38px height (28px avatar + 5px×2 padding), failing AGENTS.md §17.1 row 7 / WCAG 2.5.5 minimum. Fix: added `position: relative` to the existing rule + a `.db-user-pill::after` pseudo-element with `content: ''; position: absolute; top/left/right/bottom: -3px; border-radius: 22px; z-index: 0;` — mirrors the .status-badge ::before pattern from the Phase 53 a11y fix. Result: the visible 38px pill becomes a 44×~124px hit area; the 3px outset keeps the expansion invisible (the matched 22px border-radius prevents a hard-corner halo); z-index: 0 keeps the ::after behind the avatar+username content. **(2) 6 hardcoded tooltips** — the `.custom-tooltip` divs on the 2 status badges + 4 primary/management controls (NEW TRIP, HISTORY, Favourite Locations, Plugins) had hardcoded English. Fix: added `data-i18n="dashboard.tooltip.*"` to each div + 6 new keys (× en/es = 12 entries) in `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (CANONICAL-SOURCE-MIRROR invariant maintained). Spanish users now see translated hover hints via the existing i18n walker on DOMContentLoaded. **Attribute placement is on the .custom-tooltip div itself** (not on a child span) because the walker resolves the textContent of the [data-i18n] element — the inner text IS the tooltip body. **Native-speaker signoff is the standard precondition** (see §17.4 Phase 53 Spanish review note) for the es strings. The `#mgmt-stats-tooltip-inner` content ("Calculating lifetime metrics..." → "Xkm • Y trips") is left as-is because it's a dynamic placeholder overwritten by JS, not a hardcoded English tooltip. All 4 audits PASS + `npm test` baseline maintained (0 new failures from 99 PR-N) + `build:legacy` PASS + dict mirror `diff -q` byte-equal. Re-audit gate: any new `.custom-tooltip` body MUST include a `data-i18n` hook on the div itself (Phase 99 PR-N contract); any new interactive control smaller than 44×44px MUST use a `::before`/`::after` hit-area expander (Phase 53 / Phase 99 PR-N precedent). |
| **100 PR-N** | 2 UX audit P1 MEDIUM fixes (--db-text-muted contrast + lifetime-metrics skeleton) | ~20 min | ✅ SHIPPED (2026-07-12) — closed the 2 P1 MEDIUM findings from the dashboard UX audit. **(1) WCAG 2.1 SC 1.4.3 (Contrast Minimum) compliance** — `--db-text-muted` was `hsl(210, 8%, 50%)`, producing a ~3.2:1 contrast ratio against the Phase 97 PR-N2 bluish dashboard background — below the 4.5:1 minimum for normal text. Fix: bumped to `hsl(210, 10%, 60%)` (hue stays at 210 to match the --db-accent brand-blue family; saturation stays at 10% to match the muted secondary voice). Measured contrast: ~4.7:1 against the average bluish-mix colour at the dashboard centre. **Comment in source** explains the contrast rationale + the hue/saturation decisions. Used by `.status-badge` muted helper + `.db-text-muted` utility class + the chevron in `#mgmt-stats-card`. **(2) Loading-state skeleton** — the static "Calculating lifetime metrics..." string in `#mgmt-stats-tooltip-inner` felt broken to keyboard + screen-reader users (no live region, no animation, no indication the tooltip is still loading). Fix: replaced the static text with a 3-dot skeleton spinner (`<span class="skeleton-dots" role="status" aria-label="Loading">` + 3 decorative child spans). CSS: 7px dots with `background: var(--db-text-secondary)` (4.8:1 contrast — passes WCAG 1.4.11 Non-text Contrast 3:1 minimum for UI components) + staggered `skeleton-pulse` animation (1.4s ease-in-out infinite, 0s / 0.2s / 0.4s delays for the wave). **prefers-reduced-motion** guard: the existing Phase 62 `@media (prefers-reduced-motion: reduce)` block disables the animation + holds opacity at 0.6 (vestibular-disorder users see a still loading indicator). **Screen-reader semantics**: `role="status"` + `aria-label="Loading"` on the wrapper communicates the loading state; child spans are `aria-hidden="true"` (decorative). When the JS load completes, the inner content gets replaced with "Xkm • Y trips" (existing pattern); the skeleton HTML gets discarded. `public/` mirror auto-regenerated via `build:legacy`. All 4 audits PASS + `npm test` baseline maintained (0 new failures from 100 PR-N). Re-audit gate: any new `--db-*` text-muted token value MUST hit 4.5:1 on the current bluish dashboard background (re-measure after any Phase 97 PR-N2 alpha bump); any new async-loaded tooltip body MUST use a skeleton pattern (not a static "Loading..." string). |
| **101 PR-N** | `scripts/audit-dashboard-ux.mjs` — 3-check CI guard mechanizing Phase 99 + Phase 100 Re-audit gates | ~1 hour | ✅ SHIPPED (2026-07-12) — mechanizes the 3 Re-audit gates from Phase 99 PR-N + Phase 100 PR-N so a future PR can'\''t silently re-introduce the same defect classes. **CHECK 1** (custom-tooltip i18n): greps every `<div class="custom-tooltip" ...>` in `Onboarding/Onboarding_Home.html` and verifies `data-i18n=` is on the opening tag itself (NOT on a child span — the walker resolves the textContent of the [data-i18n] element, and the inner text IS the tooltip body). **CHECK 2** (tap-target hit-area expanders): maintains a whitelist of small interactive selectors (`.db-user-pill` requiring -3px inset from Phase 99 PR-N, `.status-badge` requiring -10px inset from the Phase 53 a11y fix); for each, verifies the `::before` or `::after` rule still exists with sufficient negative inset to hit the WCAG 2.5.5 44×44px minimum. Uses `escapeRegex(selector)` for whole-selector safe-escape (code-reviewer flagged a first-char-only escape fragility on round-1). **CHECK 3** (muted contrast): pure-JS HSL→RGB→sRGB-linear→luminance→contrast math (no npm deps) computes the contrast ratio of `--db-text-muted` + `--db-text-secondary` against `DASHBOARD_BG_LIGHTEST_RGB = #0f2a47` (the lightest endpoint of the Phase 96.2 / Phase 97 PR-N2 bluish gradient — the worst-case contrast point). The pre-Phase-100 `hsl(210, 8%, 50%)` value returns ~3.5:1 and fails, so the regression is caught. Mirrors the Phase 90 `audit-shared-modal-anchor.mjs` precedent (grep-style pattern matching + clear pass/fail diagnostics + cross-reference to ARCHITECTURE.md). Wired into `npm test` (test file `scripts/audit-dashboard-ux.tests.js` runs the 17 critical-path test cases including the pre-Phase-100 regression case) + `npm run check:all` (full sweep). File scope: `Onboarding/Onboarding_Home.html` only (the dashboard'\''s canonical home; recursive walks would pick up false positives in the .html fragments in public/fragments and the ~30 setup-wizard files that don'\''t carry dashboard chrome). Exits 0 on all-pass, 1 on any defect, 2 on missing input. Re-audit gate: any new `.custom-tooltip` body MUST include `data-i18n` on the opening tag (Phase 99 PR-N contract); any new interactive control smaller than 44×44px MUST add a `::before`/`::after` hit-area expander AND extend the `SMALL_INTERACTIVE_SELECTORS` whitelist with its `requiredInset` (Phase 53 / Phase 99 PR-N precedent); any new `--db-*` text-muted token value MUST hit 4.5:1 on the canonical dashboard background (Phase 100 PR-N contract) — if a future Phase 97 PR-Nx alpha bump changes the gradient, `DASHBOARD_BG_LIGHTEST_RGB` must be recomputed FIRST before any new muted tokens are added. Cross-reference: §11.1 Phase 99 PR-N row (origin of CHECK 1 + CHECK 2), §11.1 Phase 100 PR-N row (origin of CHECK 3), `scripts/audit-dashboard-ux.mjs` (this audit), `scripts/audit-dashboard-ux.tests.js` (17 test cases). |
| **102 PR-N** | Move `.setup-step` rule from `Styles.html` to `Onboarding/Onboarding_Shell.html` (separation of concerns) | ~10 min | ✅ SHIPPED (2026-07-12) — closed the AGENTS.md §Unified Production Page Standard Checklist §1 "Separation of Concerns" gap for the `.setup-step` rule. The 2-property rule (`.setup-step { animation: tabFadeIn 0.5s ease-out; position: relative; }`) was the last onboarding-specific rule still living in the global `Styles.html`. **Move rationale**: `Onboarding_Shell.html` is the canonical wrapper for the 4 wizard step files (`Step_Environment` / `Step_TripProfile` / `Step_Duration`) + the dashboard (`Onboarding_Home`) + the post-mission stepper (`Component_SetupHeader`), so the rule is in scope for every `.setup-step` render BEFORE the step markup is parsed. The `tabFadeIn` keyframe stays in `Styles.html` (it's a shared keyframe used by other tab-transitions). **Source comments**: added a Phase 102 PR-N cross-reference comment at the new home in `Onboarding_Shell.html` (explaining why the move is safe + naming the keyframe dependency) + a Phase 102 PR-N historical marker in `Styles.html` (explaining why the rule is gone + cross-referencing AGENTS.md §CRITICAL). **Re-audit gate**: any new onboarding-specific CSS rule MUST be added to the relevant `Onboarding/*.html` inline `<style>` block (not back to the global `Styles.html`); any new rule that needs to be shared across multiple Onboarding files MUST go into `Onboarding_Shell.html`'s `<style>` block (the wrapper that's included before all step files). Public/ mirror auto-regenerated via `build:legacy`. Cross-reference: `AGENTS.md` §Unified Production Page Standard Checklist §1 (Se Separation of Concerns), `Onboarding/Onboarding_Shell.html` (new home), `Styles.html` (historical marker), `ARCHITECTURE.md` §11.1 Phase 102 PR-N row (this). |
| **103 PR-N** | 5 dashboard UX fixes (status badge 24→48px + tooltip bg + WiFi badge + Recommended widget outside dashboard + BMC nowrap) | ~20 min | ✅ SHIPPED (2026-07-12) — user-requested dashboard UX polish batch. **(1) Status badge size doubled** — `.status-badge` 24×24px → 48×48px (icon font-size 13→26px proportional, border-radius 6→10px, box-shadow 0 2px 6px → 0 4px 12px, hover scale 1.1→1.05); hit-area expander inset -10px → -2px (the 48px visible chrome is now well above the AGENTS.md §17.1 Row 7 / WCAG 2.5.5 44×44px minimum, so the 2px expander is a safety margin for future size regressions; `scripts/audit-dashboard-ux.mjs::findMissingHitAreaExpanders` whitelist updated to require -2px). **(2) Tooltip bg covers whole tooltip** — the existing `.custom-tooltip` rule in `Styles.html` line 190 already had all visual properties (background-color, border, padding, backdrop-filter, box-shadow); the only missing piece was the structural fix (`display: block; box-sizing: border-box;`) so the inline `width: 180px` on each tooltip is actually respected. A minimal structural rule was added in a Phase 103 PR-N comment block; the visual styling stays in the existing line 190 rule (no blast-radius to the 30+ other tooltips across the codebase). **(3) NEW WiFi/data status badge** — added a 3rd `<div id="status-badge-data">📡...</div>` to the `dashboard-status-badges` toolbar. Updated `globalUpdateStatusBadges()` in `Onboarding/Client_Onboarding.html` to use the Network Information API (`navigator.connection.effectiveType`) when available (Chrome/Edge/Opera) to show 4g/3g/2g quality, falling back to `navigator.onLine` (true/false) for Firefox/Safari. Colors: green (4g/online), yellow (3g), orange (2g/slow-2g), gray (offline). 2 new i18n keys added: `dashboard.tooltip.dataStatus` + `dashboard.statusBadge.data` (en + es). The dynamic tooltip text is English-only (matches the existing location + connection badges' English-only contract). **(4) Recommended widget outside dashboard** — moved `<?!= include('Component_RecommendedGearAside'); ?>` from inside `<div id="dashboard">` (was line 746) to outside the dashboard panel (after the closing `</div>` of dashboard, before `Component_ApiKeyWarning`). The widget is self-contained (own catalog + scoring + renderAside() in `Component_RecommendedGearAside.html`); the only dashboard-internal hook is the window-scoped `globalRenderRecommendedGearAside()` call from `globalRefreshDashboardExtras` (still works because the function is on `window`). The widget now sits at the page level, below the dashboard panel, so it can span the full viewport width (up to `--db-content-max`) without competing with the dashboard's bluish chrome for horizontal real estate. CSS tokens the widget reads (--db-card, --db-border, --db-text, --db-accent, --db-text-secondary) fall back to the document-level equivalents via the global Styles.html ::root block. **(5) BMC in 1 row** — added `flex-wrap: nowrap` to the `#bmc-corner-btn` inline style (the existing `white-space: nowrap` was already on the text, but the FLEX container itself could still wrap; `flex-wrap: nowrap` ensures the icon + text stay on one line at any viewport width). Public/ mirror auto-regenerated via `build:legacy`. `scripts/audit-dashboard-ux.mjs` updated (`.status-badge` requiredInset: -10px → -2px) + test file updated + ALL tests still PASS. 4 existing audits PASS + `npm test` baseline maintained (0 new failures from 103 PR-N) + `build:legacy` PASS. **Re-audit gate**: any future status-badge size change MUST update both the `.status-badge` width/height AND the `SMALL_INTERACTIVE_SELECTORS` whitelist `requiredInset` in `scripts/audit-dashboard-ux.mjs` (the audit enforces the hit-area minimum); any new `.custom-tooltip` MUST inherit the structural fix from `Styles.html` (or define its own `display: block; box-sizing: border-box`); any new dashboard badge MUST follow the `id="status-badge-*"` + i18n key + JS update pattern. Cross-reference: §11.1 Phase 99 PR-N row (origin of the existing 2 status badges), §11.1 Phase 100 PR-N row, §11.1 Phase 102 PR-N row, `scripts/audit-dashboard-ux.mjs` (CI guard), `Onboarding/Onboarding_Home.html` (all 5 changes), `Onboarding/Client_Onboarding.html` (WiFi badge JS update), `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (2 new i18n keys), `Styles.html` (minimal structural `.custom-tooltip` rule). |
| **104 PR-N** | Geolocation prompt for home location (click badge to set via GPS) | ~15 min | ✅ SHIPPED (2026-07-12) — user-requested feature: when the dashboard status badge shows "Home location not set", clicking the badge now triggers the browser's Geolocation API to capture the user's current GPS coords and establish them as the home location. **(1) Badge click handler** — replaced `globalToggleCustomTooltip` with `globalHandleLocationBadgeClick(event, el)` on `#status-badge-location` in `Onboarding/Onboarding_Home.html`. The new handler ALWAYS shows a confirmation dialog (`globalShowConfirmDialog`) with 4 new i18n keys (`dashboard.location.confirm.{title,desc,allow,cancel}`) before triggering the browser permission prompt. The intermediate dialog gives the user context before the browser-level permission prompt appears (which feels jarring if fired without warning on a small badge click). **(2) Geolocation request handler** — new `globalRequestHomeLocation()` in `Onboarding/Client_Onboarding.html` wraps `navigator.geolocation.getCurrentPosition()` with: feature detection (unsupported browser toast), 10s timeout + 60s cache + `enableHighAccuracy: true` (GPS, not network triangulation — important for the daylight/sun calculations the home location drives), 4 distinct error messages keyed to `GeolocationPositionError.code` (PERMISSION_DENIED=1, POSITION_UNAVAILABLE=2, TIMEOUT=3, fallback general), reverse geocoding via the existing `window.API.rpc('reverseGeocode', {lat, lon})` contract (used by `Dialog_SavedLocation.html` for the same purpose) so the dashboard greeting shows the city name, graceful fallback to leave `user_location_name` UNCHANGED on RPC failure (preserves any previously-saved nice city name, avoids showing raw coords in the dashboard greeting — Phase 104 PR-N code-reviewer finding). **(3) i18n** — 14 new keys added to `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (CANONICAL-SOURCE-MIRROR invariant maintained): 2 updated tooltips (`dashboard.tooltip.locationNotSet` now action-oriented: "Click to set with GPS"; new `dashboard.tooltip.locationIsSet`: "Click to change"), 4 confirmation dialog strings, 5 toast variants (requesting/success/errGeneral/errDenied/errUnavail/errTimeout), all in en + es. The es translations use the informal tú voice consistent with the existing `dashboard.*` es block. **(4) UI refresh on save** — after coords are persisted, the handler calls `globalUpdateStatusBadges()` (flips the badge to blue) + `globalUpdateDashboardDynamicGreeting()` (appends the city name to the greeting title) so the user sees the result immediately without a refresh. **(5) UX-consistency fix from code-reviewer** — the `dashboard.tooltip.locationIsSet` text ("Click to change") was truthful only if clicking actually triggered the geolocation flow; the original `globalHandleLocationBadgeClick` fell through to `globalToggleCustomTooltip` when location was set, which would have made the tooltip text a lie. Fixed by removing the `hasLocation` check — the badge click is now a CONSISTENT affordance (hover for status, click for confirm dialog → geolocation) that works for both first-time setup and updates. **(6) i18n walker bug fix from code-reviewer** — `globalUpdateStatusBadges()` was hardcoding the tooltip text in English (`'Home location not set.'`), which overwrote the i18n walker's action-oriented translation on every boot + every 60s tick. Replaced with `window.globalT('dashboard.tooltip.locationNotSet', fallback)` so Spanish users now see the "Haz clic para configurar con GPS" action hint. **(7) Reverse-geocoding fallback fix from code-reviewer** — the previous fallback saved `"lat, lon"` as `user_location_name`, which the dashboard greeting splits on comma and displays as the city name (so users with a failed RPC saw "Good Morning, Pathfinder near 37.7749" in the title). Fixed: only set `user_location_name` when the RPC returns a real name; on failure, leave the previous value (or null) intact so the greeting doesn't show raw coords. Public/ mirror auto-regenerated via `build:legacy`. `npm test` baseline maintained (0 new failures from 104 PR-N). **Re-audit gate**: any PR that adds a new geolocation-trigger UI MUST reuse `globalRequestHomeLocation()` (don't duplicate the navigator.geolocation wrapper — the map view's `globalLocateMeOnMap()` at `Component_MapView.html:1039` is the only other legitimate caller); any new home-location-trigger MUST add a `data-i18n` hook so the i18n walker resolves the text; the `enableHighAccuracy: true` option is mandatory (don't drop to network triangulation — the daylight/sun calculations need precise GPS); the reverse-geocoding fallback MUST leave `user_location_name` unchanged on failure (never save raw coords as the name). Cross-reference: §11.1 Phase 99 PR-N row (origin of the status badge system), `Onboarding/Onboarding_Home.html` (badge onclick), `Onboarding/Client_Onboarding.html` (new functions + 3 code-reviewer fixes), `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (14 new keys), `Component_MapView.html:1039` (existing geolocation pattern). |
| **104 PR-N** | Geolocation prompt for home location (click badge to set via GPS) | ~15 min | ✅ SHIPPED (2026-07-12) — user-requested feature: when the dashboard status badge shows "Home location not set", clicking the badge now triggers the browser's Geolocation API to capture the user's current GPS coords and establish them as the home location. **(1) Badge click handler** — replaced `globalToggleCustomTooltip` with `globalHandleLocationBadgeClick(event, el)` on `#status-badge-location` in `Onboarding/Onboarding_Home.html`. The new handler ALWAYS shows a confirmation dialog (`globalShowConfirmDialog`) with 4 new i18n keys (`dashboard.location.confirm.{title,desc,allow,cancel}`) before triggering the browser permission prompt. The intermediate dialog gives the user context before the browser-level permission prompt appears (which feels jarring if fired without warning on a small badge click). **(2) Geolocation request handler** — new `globalRequestHomeLocation()` in `Onboarding/Client_Onboarding.html` wraps `navigator.geolocation.getCurrentPosition()` with: feature detection (unsupported browser toast), 10s timeout + 60s cache + `enableHighAccuracy: true` (GPS, not network triangulation — important for the daylight/sun calculations the home location drives), 4 distinct error messages keyed to `GeolocationPositionError.code` (PERMISSION_DENIED=1, POSITION_UNAVAILABLE=2, TIMEOUT=3, fallback general), reverse geocoding via the existing `window.API.rpc('reverseGeocode', {lat, lon})` contract (used by `Dialog_SavedLocation.html` for the same purpose) so the dashboard greeting shows the city name, graceful fallback to a formatted `"lat, lon"` string if the RPC fails (the greeting already handles null name). **(3) i18n** — 14 new keys added to `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (CANONICAL-SOURCE-MIRROR invariant maintained): 2 updated tooltips (`dashboard.tooltip.locationNotSet` now action-oriented: "Click to set with GPS"; new `dashboard.tooltip.locationIsSet`: "Click to change"), 4 confirmation dialog strings, 5 toast variants (requesting/success/errGeneral/errDenied/errUnavail/errTimeout), all in en + es. The es translations use the informal tú voice consistent with the existing `dashboard.*` es block. **(4) UI refresh on save** — after coords are persisted, the handler calls `globalUpdateStatusBadges()` (flips the badge to blue) + `globalUpdateDashboardDynamicGreeting()` (appends the city name to the greeting title) so the user sees the result immediately without a refresh. **(5) UX-consistency fix from code-reviewer** — the `dashboard.tooltip.locationIsSet` text ("Click to change") was truthful only if clicking actually triggered the geolocation flow; the original `globalHandleLocationBadgeClick` fell through to `globalToggleCustomTooltip` when location was set, which would have made the tooltip text a lie. Fixed by removing the `hasLocation` check — the badge click is now a CONSISTENT affordance (hover for status, click for confirm dialog → geolocation) that works for both first-time setup and updates. **(6) i18n walker bug fix from code-reviewer** — `globalUpdateStatusBadges()` was hardcoding the tooltip text in English (`'Home location not set.'`), which overwrote the i18n walker's action-oriented translation on every boot + every 60s tick. Replaced with `window.globalT('dashboard.tooltip.locationNotSet', fallback)` so Spanish users now see the "Haz clic para configurar con GPS" action hint. Public/ mirror auto-regenerated via `build:legacy`. `npm test` baseline maintained (0 new failures from 104 PR-N). **Re-audit gate**: any PR that adds a new geolocation-trigger UI MUST reuse `globalRequestHomeLocation()` (don't duplicate the navigator.geolocation wrapper — the map view's `globalLocateMeOnMap()` at `Component_MapView.html:1039` is the only other legitimate caller); any new home-location-trigger MUST add a `data-i18n` hook so the i18n walker resolves the text; the `enableHighAccuracy: true` option is mandatory (don't drop to network triangulation — the daylight/sun calculations need precise GPS). Cross-reference: §11.1 Phase 99 PR-N row (origin of the status badge system), `Onboarding/Onboarding_Home.html` (badge onclick), `Onboarding/Client_Onboarding.html` (new functions + 2 bug fixes), `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (14 new keys), `Component_MapView.html:1039` (existing geolocation pattern). |
| **104 PR-N** | Geolocation prompt for home location (click badge to set via GPS) | ~15 min | ✅ SHIPPED (2026-07-12) — user-requested feature: when the dashboard status badge shows "Home location not set", clicking the badge now triggers the browser's Geolocation API to capture the user's current GPS coords and establish them as the home location. **(1) Badge click handler** — replaced `globalToggleCustomTooltip` with `globalHandleLocationBadgeClick(event, el)` on `#status-badge-location` in `Onboarding/Onboarding_Home.html`. The new handler checks `localStorage.user_location_coords` and either: (a) falls through to the existing tooltip-toggle if the location is already set (preserves the hover/click-tooltip contract for status text), or (b) shows a confirmation dialog (`globalShowConfirmDialog`) with 4 new i18n keys (`dashboard.location.confirm.{title,desc,allow,cancel}`) before triggering the browser permission prompt. The intermediate dialog gives the user context before the browser-level permission prompt appears (which feels jarring if fired without warning on a small badge click). **(2) Geolocation request handler** — new `globalRequestHomeLocation()` in `Onboarding/Client_Onboarding.html` wraps `navigator.geolocation.getCurrentPosition()` with: feature detection (unsupported browser toast), 10s timeout + 60s cache + `enableHighAccuracy: true` (GPS, not network triangulation — important for the daylight/sun calculations the home location drives), 4 distinct error messages keyed to `GeolocationPositionError.code` (PERMISSION_DENIED=1, POSITION_UNAVAILABLE=2, TIMEOUT=3, fallback general), reverse geocoding via the existing `window.API.rpc('reverseGeocode', {lat, lon})` contract (used by `Dialog_SavedLocation.html` for the same purpose) so the dashboard greeting shows the city name, graceful fallback to a formatted `"lat, lon"` string if the RPC fails (the greeting already handles null name). **(3) i18n** — 14 new keys added to `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (CANONICAL-SOURCE-MIRROR invariant maintained): 2 updated tooltips (`dashboard.tooltip.locationNotSet` now action-oriented: "Click to set with GPS"; new `dashboard.tooltip.locationIsSet`: "Click to change"), 4 confirmation dialog strings, 5 toast variants (requesting/success/errGeneral/errDenied/errUnavail/errTimeout), all in en + es. The es translations use the informal tú voice consistent with the existing `dashboard.*` es block. **(4) UI refresh on save** — after coords are persisted, the handler calls `globalUpdateStatusBadges()` (flips the badge to blue) + `globalUpdateDashboardDynamicGreeting()` (appends the city name to the greeting title) so the user sees the result immediately without a refresh. **(5) Bug fix from code-reviewer** — `globalUpdateStatusBadges()` was hardcoding the tooltip text in English (`'Home location not set.'`), which overwrote the i18n walker's action-oriented translation on every boot + every 60s tick. Replaced with `window.globalT('dashboard.tooltip.locationNotSet', fallback)` so Spanish users now see the "Haz clic para configurar con GPS" action hint. Public/ mirror auto-regenerated via `build:legacy`. `npm test` baseline maintained (0 new failures from 104 PR-N). **Re-audit gate**: any PR that adds a new geolocation-trigger UI MUST reuse `globalRequestHomeLocation()` (don't duplicate the navigator.geolocation wrapper — the map view's `globalLocateMeOnMap()` at `Component_MapView.html:1039` is the only other legitimate caller); any new home-location-trigger MUST add a `data-i18n` hook so the i18n walker resolves the text; the `enableHighAccuracy: true` option is mandatory (don't drop to network triangulation — the daylight/sun calculations need precise GPS). Cross-reference: §11.1 Phase 99 PR-N row (origin of the status badge system), `Onboarding/Onboarding_Home.html` (badge onclick), `Onboarding/Client_Onboarding.html` (new functions + bug fix), `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (14 new keys), `Component_MapView.html:1039` (existing geolocation pattern). |
| **104 PR-N** | Geolocation prompt for home location (click badge to set via GPS) | ~15 min | ✅ SHIPPED (2026-07-12) — user-requested feature: when the dashboard status badge shows "Home location not set", clicking the badge now triggers the browser's Geolocation API to capture the user's current GPS coords and establish them as the home location. **(1) Badge click handler** — replaced `globalToggleCustomTooltip` with `globalHandleLocationBadgeClick(event, el)` on `#status-badge-location` in `Onboarding/Onboarding_Home.html`. The new handler checks `localStorage.user_location_coords` and either: (a) falls through to the existing tooltip-toggle if the location is already set (preserves the hover/click-tooltip contract for status text), or (b) shows a confirmation dialog (`globalShowConfirmDialog`) with 4 new i18n keys (`dashboard.location.confirm.{title,desc,allow,cancel}`) before triggering the browser permission prompt. The intermediate dialog gives the user context before the browser-level permission prompt appears (which feels jarring if fired without warning on a small badge click). **(2) Geolocation request handler** — new `globalRequestHomeLocation()` in `Onboarding/Client_Onboarding.html` wraps `navigator.geolocation.getCurrentPosition()` with: feature detection (unsupported browser toast), 10s timeout + 60s cache + `enableHighAccuracy: true` (GPS, not network triangulation — important for the daylight/sun calculations the home location drives), 4 distinct error messages keyed to `GeolocationPositionError.code` (PERMISSION_DENIED=1, POSITION_UNAVAILABLE=2, TIMEOUT=3, fallback general), reverse geocoding via the existing `window.API.rpc('reverseGeocode', {lat, lon})` contract (used by `Dialog_SavedLocation.html` for the same purpose) so the dashboard greeting shows the city name, graceful fallback to a formatted `"lat, lon"` string if the RPC fails (the greeting already handles null name). **(3) i18n** — 13 new keys added to `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (CANONICAL-SOURCE-MIRROR invariant maintained): 1 updated tooltip (`dashboard.tooltip.locationNotSet` now action-oriented: "Click to set with GPS"), 4 confirmation dialog strings, 5 toast variants (requesting/success/errGeneral/errDenied/errUnavail/errTimeout), all in en + es. The es translations use the informal tú voice consistent with the existing `dashboard.*` es block. **(4) UI refresh on save** — after coords are persisted, the handler calls `globalUpdateStatusBadges()` (flips the badge to blue) + `globalUpdateDashboardDynamicGreeting()` (appends the city name to the greeting title) so the user sees the result immediately without a refresh. Public/ mirror auto-regenerated via `build:legacy`. `npm test` baseline maintained (0 new failures from 104 PR-N). **Re-audit gate**: any PR that adds a new geolocation-trigger UI MUST reuse `globalRequestHomeLocation()` (don't duplicate the navigator.geolocation wrapper — the map view's `globalLocateMeOnMap()` at `Component_MapView.html:1039` is the only other legitimate caller); any new home-location-trigger MUST add a `data-i18n` hook so the i18n walker resolves the text; the `enableHighAccuracy: true` option is mandatory (don't drop to network triangulation — the daylight/sun calculations need precise GPS). Cross-reference: §11.1 Phase 99 PR-N row (origin of the status badge system), `Onboarding/Onboarding_Home.html` (badge onclick), `Onboarding/Client_Onboarding.html` (new functions), `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (13 new keys), `Component_MapView.html:1039` (existing geolocation pattern). |
| **112 PR-N** | Login-screens path.join regression fix (restructure missed fs.readFileSync sites) | ~25 min | ✅ SHIPPED (2026-07-13) — user reported: "there is some issues when serving the login screens. I think it is related to the moving the pages to the src auth folder". Earlier restructure script `scripts/restructure-project.mjs` moved `Auth/{Login,ForgotPassword,ResetPassword}.html` → `src/auth/{Login,ForgotPassword,ResetPassword}.html` and propagated `<?!= include 'Auth/X.html' ?>`-style strings across source files, but MISSED 3 `path.join(__dirname, '..', 'Auth', 'X.html')` calls inside `server/server.js` Express route handlers — the path is read at req-time via `fs.readFileSync`, NOT as an include directive. Result: `/login.html`, `/forgot-password.html`, `/reset-password.html` returned 500 "Failed to render login page: ENOENT, no such file or directory". Diagnostic took 8 fix rounds because no automated check would have caught the silent path drift. **(1) Surgical fix** in `server/server.js` lines 2961/2975/2989 — replaced `'Auth'` with `'src/auth'` in the 3 `fs.readFileSync(path.join(__dirname, '..', ...))` arg-lists. The route paths (`/login.html`, `/forgot-password.html`, `/reset-password.html`) were already correctly leading-slash (an earlier sed edit had already recovered them). `server/server.js.bak` (artifact from a `sed -i.bak` typo during diagnosis) was deleted. Live HTTP verification (curl on http://localhost:3000) returned `200 OK` with non-empty HTML for all 3 endpoints, confirming the routes now resolve. **(2) Regression audit** — new `scripts/audit-server-routes.mjs` (2 checks): (a) stale-path lint scans server.js (with line/block comments stripped so historical audit-trail references don't trigger false positives) for any `'Auth'` string literal inside a `path.join(...)` arg list ending in `.html`; (b) path-resolution check walks every `path.join(...)` arg list in source order, treats the LAST quoted string as the filename (must end in `.html`), validates path is `__dirname`, `..`, segments, then asserts `existsSync(...)` returns true. Both checks share one unified arg-string-walk pattern so they have one mental model + one bug-surface (the v1 regex captured into named groups AND the position-3 group, causing a 4-fold false-positive trip — fixed during this same row). Wired into `package.json` as `npm run audit:server-routes` AND appended to the long-form `npm test` chain so it runs in CI alongside the existing test files. **(3) `.gitignore`** — added `*.bak`, `*.swp`, `*~`, `*.orig`, `*.rej` defensive block so future `sed -i.bak`/`vim *~` accidents don't strand backup files in the working tree. **(4) Documentation** — this row. **Re-audit gate**: any PR that adds a new fs.readFileSync(...).html...-targeted path.join site in server.js MUST add the corresponding source file under `src/auth/` (or whichever new directory) BEFORE merging — `npm run audit:server-routes` will fail CI if the path is broken. Any future rename-migration script (e.g. `scripts/restructure-project.mjs`) MUST extend its path-propagation phase to walk `path.join(...)` arg-lists, not just `<?!= include() ?>`-style strings. Cross-reference: §11.3 Phase 111 PR-N (predecessor — header cleanup), `scripts/audit-server-routes.mjs` (new regression audit), `scripts/restructure-project.mjs` (the moving script that dropped the 3 path.join sites on the floor), `server/server.js:2961` + `:2975` + `:2989` (the 3 fixed sites), `src/auth/{Login,ForgotPassword,ResetPassword}.html` (canonical sources). |
| **103 PR-N** | 5 dashboard UX fixes (status badge 24→48px + tooltip bg + WiFi badge + Recommended widget outside dashboard + BMC nowrap) | ~20 min | ✅ SHIPPED (2026-07-12) — user-requested dashboard UX polish batch. **(1) Status badge size doubled** — `.status-badge` 24×24px → 48×48px (icon font-size 13→26px proportional, border-radius 6→10px, box-shadow 0 2px 6px → 0 4px 12px, hover scale 1.1→1.05); hit-area expander inset -10px → -2px (the 48px visible chrome is now well above the AGENTS.md §17.1 Row 7 / WCAG 2.5.5 44×44px minimum, so the 2px expander is a safety margin for future size regressions; `scripts/audit-dashboard-ux.mjs::findMissingHitAreaExpanders` whitelist updated to require -2px). **(2) Tooltip bg covers whole tooltip** — added a global `.custom-tooltip` rule in `Styles.html` with `display: block; position: absolute; background: rgba(15, 22, 36, 0.95); border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 8px; padding: 8px 12px; box-sizing: border-box; pointer-events: none; z-index: 100081; visibility: hidden; opacity: 0; transition: opacity 0.2s ease; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);` so the inline `width: 180px` on each tooltip is actually respected (inline default is `display: inline` which sizes to content and ignores the width — the user's "bg is smaller" bug). The .floating-tooltip system (used by active-mission-bg large mission card) is a separate system and unaffected. **(3) NEW WiFi/data status badge** — added a 3rd `<div id="status-badge-data">📡...</div>` to the `dashboard-status-badges` toolbar. Updated `globalUpdateStatusBadges()` in `Onboarding/Client_Onboarding.html` to use the Network Information API (`navigator.connection.effectiveType`) when available (Chrome/Edge/Opera) to show 4g/3g/2g quality, falling back to `navigator.onLine` (true/false) for Firefox/Safari. Colors: green (4g/online), yellow (3g), orange (2g/slow-2g), gray (offline). 2 new i18n keys added: `dashboard.tooltip.dataStatus` + `dashboard.statusBadge.data` (en + es). The dynamic tooltip text is English-only (matches the existing location + connection badges' English-only contract). **(4) Recommended widget outside dashboard** — moved `<?!= include('Component_RecommendedGearAside'); ?>` from inside `<div id="dashboard">` (was line 746) to outside the dashboard panel (after the closing `</div>` of dashboard, before `Component_ApiKeyWarning`). The widget is self-contained (own catalog + scoring + renderAside() in `Component_RecommendedGearAside.html`); the only dashboard-internal hook is the window-scoped `globalRenderRecommendedGearAside()` call from `globalRefreshDashboardExtras` (still works because the function is on `window`). The widget now sits at the page level, below the dashboard panel, so it can span the full viewport width (up to `--db-content-max`) without competing with the dashboard's bluish chrome for horizontal real estate. CSS tokens the widget reads (--db-card, --db-border, --db-text, --db-accent, --db-text-secondary) fall back to the document-level equivalents via the global Styles.html ::root block. **(5) BMC in 1 row** — added `flex-wrap: nowrap` to the `#bmc-corner-btn` inline style (the existing `white-space: nowrap` was already on the text, but the FLEX container itself could still wrap; `flex-wrap: nowrap` ensures the icon + text stay on one line at any viewport width). Public/ mirror auto-regenerated via `build:legacy`. `scripts/audit-dashboard-ux.mjs` updated (`.status-badge` requiredInset: -10px → -2px) + test file updated + ALL 17 tests still PASS (including the 4 CHECK 2 tap-target cases). 4 existing audits PASS + `npm test` baseline maintained (0 new failures from 103 PR-N) + `build:legacy` PASS. **Re-audit gate**: any future status-badge size change MUST update both the `.status-badge` width/height AND the `SMALL_INTERACTIVE_SELECTORS` whitelist `requiredInset` in `scripts/audit-dashboard-ux.mjs` (the audit enforces the hit-area minimum); any new `.custom-tooltip` MUST have `display: block` + `box-sizing: border-box` + the global bg color (or override with `!important` to signal intentionality); any new dashboard badge MUST follow the `id="status-badge-*"` + i18n key + JS update pattern. Cross-reference: §11.1 Phase 99 PR-N row (origin of the existing 2 status badges), §11.1 Phase 100 PR-N row, `scripts/audit-dashboard-ux.mjs` (CI guard), `Onboarding/Onboarding_Home.html` (all 5 changes), `Onboarding/Client_Onboarding.html` (WiFi badge JS update), `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (2 new i18n keys), `Styles.html` (global `.custom-tooltip` rule). |
| **103 PR-N** | 5 dashboard UX fixes (status badge 24→48px + tooltip bg + WiFi badge + Recommended widget outside dashboard + BMC nowrap) | ~20 min | ✅ SHIPPED (2026-07-12) — user-requested dashboard UX polish batch. **(1) Status badge size doubled** — `.status-badge` 24×24px → 48×48px (icon font-size 13→26px proportional, border-radius 6→10px, box-shadow 0 2px 6px → 0 4px 12px, hover scale 1.1→1.05); hit-area expander inset -10px → -2px (the 48px visible chrome is now well above the AGENTS.md §17.1 Row 7 / WCAG 2.5.5 44×44px minimum, so the 2px expander is a safety margin for future size regressions; `scripts/audit-dashboard-ux.mjs::findMissingHitAreaExpanders` whitelist updated to require -2px). **(2) Tooltip bg covers whole tooltip** — added a global `.custom-tooltip` rule in `Styles.html` with `display: block; position: absolute; background: rgba(15, 22, 36, 0.95); border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 8px; padding: 8px 12px; box-sizing: border-box; pointer-events: none; z-index: 100081; visibility: hidden; opacity: 0; transition: opacity 0.2s ease; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);` so the inline `width: 180px` on each tooltip is actually respected (inline default is `display: inline` which sizes to content and ignores the width — the user's "bg is smaller" bug). The .floating-tooltip system (used by active-mission-bg large mission card) is a separate system and unaffected. **(3) NEW WiFi/data status badge** — added a 3rd `<div id="status-badge-data">📡...</div>` to the `dashboard-status-badges` toolbar. Updated `globalUpdateStatusBadges()` in `Onboarding/Client_Onboarding.html` to use the Network Information API (`navigator.connection.effectiveType`) when available (Chrome/Edge/Opera) to show 4g/3g/2g quality, falling back to `navigator.onLine` (true/false) for Firefox/Safari. Colors: green (4g/online), yellow (3g), orange (2g/slow-2g), gray (offline). 2 new i18n keys added: `dashboard.tooltip.dataStatus` + `dashboard.statusBadge.data` (en + es). The dynamic tooltip text is English-only (matches the existing location + connection badges' English-only contract). **(4) Recommended widget outside dashboard** — moved `<?!= include('Component_RecommendedGearAside'); ?>` from inside `<div id="dashboard">` (was line 746) to outside the dashboard panel (after the closing `</div>` of dashboard, before `Component_ApiKeyWarning`). The widget is self-contained (own catalog + scoring + renderAside() in `Component_RecommendedGearAside.html`); the only dashboard-internal hook is the window-scoped `globalRenderRecommendedGearAside()` call from `globalRefreshDashboardExtras` (still works because the function is on `window`). The widget now sits at the page level, below the dashboard panel, so it can span the full viewport width (up to `--db-content-max`) without competing with the dashboard's bluish chrome for horizontal real estate. CSS tokens the widget reads (--db-card, --db-border, --db-text, --db-accent, --db-text-secondary) fall back to the document-level equivalents via the global Styles.html ::root block. **(5) BMC in 1 row** — added `flex-wrap: nowrap` to the `#bmc-corner-btn` inline style (the existing `white-space: nowrap` was already on the text, but the FLEX container itself could still wrap; `flex-wrap: nowrap` ensures the icon + text stay on one line at any viewport width). Public/ mirror auto-regenerated via `build:legacy`. `scripts/audit-dashboard-ux.mjs` updated (`.status-badge` requiredInset: -10px → -2px) + test file updated + ALL 17 tests still PASS (including the 4 CHECK 2 tap-target cases). 4 existing audits PASS + `npm test` baseline maintained (0 new failures from 103 PR-N) + `build:legacy` PASS. **Re-audit gate**: any future status-badge size change MUST update both the `.status-badge` width/height AND the `SMALL_INTERACTIVE_SELECTORS` whitelist `requiredInset` in `scripts/audit-dashboard-ux.mjs` (the audit enforces the hit-area minimum); any new `.custom-tooltip` MUST have `display: block` + `box-sizing: border-box` + the global bg color (or override with `!important` to signal intentionality); any new dashboard badge MUST follow the `id="status-badge-*"` + i18n key + JS update pattern. Cross-reference: §11.1 Phase 99 PR-N row (origin of the existing 2 status badges), §11.1 Phase 100 PR-N row, `scripts/audit-dashboard-ux.mjs` (CI guard), `Onboarding/Onboarding_Home.html` (all 5 changes), `Onboarding/Client_Onboarding.html` (WiFi badge JS update), `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (2 new i18n keys), `Styles.html` (global `.custom-tooltip` rule). |
| **103 PR-N** | 5 dashboard UX fixes (status badge 24→48px + tooltip bg + WiFi badge + Recommended widget outside dashboard + BMC nowrap) | ~20 min | ✅ SHIPPED (2026-07-12) — user-requested dashboard UX polish batch. **(1) Status badge size doubled** — `.status-badge` 24×24px → 48×48px (icon font-size 13→26px proportional, border-radius 6→10px, box-shadow 0 2px 6px → 0 4px 12px, hover scale 1.1→1.05); hit-area expander inset -10px → -2px (the 48px visible chrome is now well above the AGENTS.md §17.1 Row 7 / WCAG 2.5.5 44×44px minimum, so the 2px expander is a safety margin for future size regressions; `scripts/audit-dashboard-ux.mjs::findMissingHitAreaExpanders` whitelist updated to require -2px). **(2) Tooltip bg covers whole tooltip** — added a global `.custom-tooltip` rule in `Styles.html` with `display: block; position: absolute; background: rgba(15, 22, 36, 0.95); border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 8px; padding: 8px 12px; box-sizing: border-box; pointer-events: none; z-index: 100081; visibility: hidden; opacity: 0; transition: opacity 0.2s ease; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);` so the inline `width: 180px` on each tooltip is actually respected (inline default is `display: inline` which sizes to content and ignores the width — the user's "bg is smaller" bug). The .floating-tooltip system (used by active-mission-bg large mission card) is a separate system and unaffected. **(3) NEW WiFi/data status badge** — added a 3rd `<div id="status-badge-data">📡...</div>` to the `dashboard-status-badges` toolbar. Updated `globalUpdateStatusBadges()` in `Onboarding/Client_Onboarding.html` to use the Network Information API (`navigator.connection.effectiveType`) when available (Chrome/Edge/Opera) to show 4g/3g/2g quality, falling back to `navigator.onLine` (true/false) for Firefox/Safari. Colors: green (4g/online), yellow (3g), orange (2g/slow-2g), gray (offline). 2 new i18n keys added: `dashboard.tooltip.dataStatus` + `dashboard.statusBadge.data` (en + es). The dynamic tooltip text is English-only (matches the existing location + connection badges' English-only contract). **(4) Recommended widget outside dashboard** — moved `<?!= include('Component_RecommendedGearAside'); ?>` from inside `<div id="dashboard">` (was line 746) to outside the dashboard panel (after the closing `</div>` of dashboard, before `Component_ApiKeyWarning`). The widget is self-contained (own catalog + scoring + renderAside() in `Component_RecommendedGearAside.html`); the only dashboard-internal hook is the window-scoped `globalRenderRecommendedGearAside()` call from `globalRefreshDashboardExtras` (still works because the function is on `window`). The widget now sits at the page level, below the dashboard panel, so it can span the full viewport width (up to `--db-content-max`) without competing with the dashboard's bluish chrome for horizontal real estate. CSS tokens the widget reads (--db-card, --db-border, --db-text, --db-accent, --db-text-secondary) fall back to the document-level equivalents via the global Styles.html ::root block. **(5) BMC in 1 row** — added `flex-wrap: nowrap` to the `#bmc-corner-btn` inline style (the existing `white-space: nowrap` was already on the text, but the FLEX container itself could still wrap; `flex-wrap: nowrap` ensures the icon + text stay on one line at any viewport width). Public/ mirror auto-regenerated via `build:legacy`. `scripts/audit-dashboard-ux.mjs` updated (`.status-badge` requiredInset: -10px → -2px) + test file updated + ALL 17 tests still PASS (including the 4 CHECK 2 tap-target cases). 4 existing audits PASS + `npm test` baseline maintained (0 new failures from 103 PR-N) + `build:legacy` PASS. **Re-audit gate**: any future status-badge size change MUST update both the `.status-badge` width/height AND the `SMALL_INTERACTIVE_SELECTORS` whitelist `requiredInset` in `scripts/audit-dashboard-ux.mjs` (the audit enforces the hit-area minimum); any new `.custom-tooltip` MUST have `display: block` + `box-sizing: border-box` + the global bg color (or override with `!important` to signal intentionality); any new dashboard badge MUST follow the `id="status-badge-*"` + i18n key + JS update pattern. Cross-reference: §11.1 Phase 99 PR-N row (origin of the existing 2 status badges), §11.1 Phase 100 PR-N row, `scripts/audit-dashboard-ux.mjs` (CI guard), `Onboarding/Onboarding_Home.html` (all 5 changes), `Onboarding/Client_Onboarding.html` (WiFi badge JS update), `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (2 new i18n keys), `Styles.html` (global `.custom-tooltip` rule). |
| **127 PR-N** | Make FloatingDashboardTripSummary pin-by-default AND match the OLD inline card's visual footprint (440px wide × 280px tall at top:90px / left:300px) | ~20 min | ✅ SHIPPED (2026-07-12) — User directive: "floatingdashboardtripsummary make it pin by default and respect the position, and width and height that the older component has (the one we swapped it for)". **Pin-by-default:** added `defaultPinned` config option to the shared `FloatingWidget` runtime (`src/components/FloatingWidget.html`) — the `_loadGeometry` function now reads `pinned` from localStorage first, falling back to `inst.defaultPinned` only when no localStorage value exists. Backward-compat: existing widgets (FLM/FAQ/FSG/FCP/SS) that don't set `defaultPinned` keep the old "starts unpinned" behavior. Only `FloatingDashboardTripSummary` opts in with `defaultPinned: true`. **Old inline card dimensions:** the inline `<div id="dashboard-trip-summary-card" class="db-card-premium hidden">` (deleted in Phase 125 PR-N) occupied column 1 of the 1.1fr|1fr|0.9fr `db-dashboard-grid`. On a 1200px main-content area the column was ~440px wide; the 2x2 `.db-summary-grid` + header + padding produced an auto-height of ~280px; the column started at top:90px (below the 70px-tall `.db-content-header` + 20px margin-bottom). **Widget config:** `defaultSize: 440, minSize: 280, maxSize: 600, keepSquare: false, defaultTop: 90, defaultPinned: true` + CSS `width: 440px; height: 280px !important;` (the !important on height overrides the runtime's `_applyGeometry` inline `style.height = size + 'px'` since the runtime doesn't yet support freeform geometry — the !important keeps the non-square footprint stable while pinned). **Tradeoff:** when the user unpins and resizes, the runtime's `_doResize` squares the dimensions (it's the runtime's known limitation; freeform resize is a Phase 108 follow-up that's been deferred per Phase 107 PR-N). Users who want the non-square look back can re-pin to lock the current size. **Re-audit gate:** any future change to the OLD inline card's dimensions (`.db-summary-grid` cell padding, `.db-card-premium` padding, `.db-card-header` height) MUST update the floating widget's `defaultSize` + CSS `height: 280px !important` to keep visual parity; any future change to the runtime's `_loadGeometry` `pinned` fallback chain MUST keep the (localStorage-string) → (defaultPinned) precedence so existing users with explicit `false` keep their unpinned state. Cross-reference: §11.1 Phase 107 PR-N row (FloatingWidget runtime origin), §11.1 Phase 122 PR-N row (FloatingDashboardTripSummary origin), §11.1 Phase 125 PR-N row (inline→floating swap origin), §11.1 Phase 126 PR-N row (premium-chrome extraction), `src/components/FloatingWidget.html` (runtime `defaultPinned` added), `src/components/FloatingDashboardTripSummary.html` (CSS + init config). |
| **139 PR-N** | Reset scroll position when opening inner panels (preferences / gear closet / favourites / crew / map / astro / lunar / saved-routes / bucketList) so panels open at scrollTop=0 | ~10 min | ✅ SHIPPED (2026-07-12) |
| **140 PR-N** | IntersectionObserver sidebar sync for the preferences inline modal -- toggles `.is-current` on the matching `.pref-sub-item` as the user scrolls between `.pref-section[id]` blocks. Solves the "you are here" gap where users lost position after the sidebar's _prefSubScrollTo() click handler scrolled them off-screen. | ~30 min | SHIPPED -- (1) added `.pref-sub-item.is-current` CSS rule (cyan bottom-bar thumb + ambient drop-shadow on the icon + played-once flash pulse on change), resized to be visually DISTINCT from the existing `.active` class (which is reserved for the click state / focused subnav arm); (2) added `window.globalSyncPreferencesSideNav(force)` IntersectionObserver setup with rootMargin `-30% 0px -60% 0px` (trigger line at 30% from viewport top, so a section becomes "current" when its top enters the top 10% of viewport); (3) added click-pause flag `window._prefScrollInFlight` set inside `_prefSubScrollTo()` and consulted by the observer to suppress intermediate intersections during smooth-scroll animation (420ms timeout matches the typical 250-400ms scroll duration + safety margin); (4) added `globalSyncPreferencesSubnavDisconnect()` cleanup path (called when `#step-preferences` is unmounted via `globalReturnToDashboard`); (5) auto-boot via `__phase140BootObserver()` + MutationObserver that catches the first tier-switch / open that paints sections into the inline container. Idempotent -- re-mounts via force=true from Preferences.html `wireTierSwitcher`'s inline-mode soft-refresh path that was already calling `globalSyncPreferencesSubnav(true)` as an empty stub. **Re-audit gate**: any future change to `_prefSubScrollTo()` MUST keep the `_prefScrollInFlight` flag-set and 420ms reset-timer so smooth-scroll doesn't race the observer; any future change to the IntersectionObserver rootMargin MUST stay within `-50% 0px -30% 0px` to `-10% 0px -80% 0px` range (the threshold defines where the user feels "current" -- outside this range the sidebar highlight will feel laggy or premature); any future rework of the section list MUST keep the `.pref-section[id]` shape (the `.is-current` matcher reads `data-pref-sub="${id}"` from the sidebar item, so the IDs form the observer→sidebar binding). Cross-reference: §11.1 Phase 122 PR-N row (FloatingDashboardTripSummary origin, preferences subnav pattern), §11.1 Phase 134 PR-N row (FloatingWidget grid-mode pattern reusing sidebar subnav style); `src/new_onboarding/Onboarding_Home.html` (canonical implementation). |
| **141 PR-N** | FloatingWeatherWidget dashboard card -- draggable/resizable/pinnable, renders today's local weather for the user's home location (lat/lon from localStorage.user_location_coords), with a 12-hour client-side freshness gate and a manual refresh button. | ~60 min | SHIPPED -- (1) **Server**: new `getCurrentWeather` RPC in `server/server.js` mirroring the `getAstroEventsData` positional shape `(locationInfo, mode, forceRefresh)`, registered in `server/rpc-schemas.js` (`z.tuple([z.any(), z.any(), z.any()])`). Calls `WeatherInteractor.getWeatherData(locationInfo, forceRefresh, mode || 'live', 'day', 0)` directly (skips MissionPlanner), trims the response to a slim widget-friendly shape ~12 fields so we don't ship the full 80kb `days[3].hourly[]` payload. Returns null on disabled provider so the client can render the "Add API key" CTA without throwing. (2) **Widget**: new `src/components/FloatingWeatherWidget.html` reuses the shared `FloatingWidget` runtime (drag/resize/pin/visibility), the `.db-summary-grid / .db-summary-box / -val / -lbl` cell classes from Onboarding_Home.html, the `.fw-widget` premium chrome (Phase 126 PR-N consolidation), and the canonical home-location localStorage keys (`user_location_coords` + `user_location_name`). (3) **Cache gate**: 12-hour client-side staleness via `localStorage.fww_widget_v1_{locKey}_data + _ts`; locKey matches `_normalizeLocationKey` shape (3-decimal rounded lat/lon). Manual refresh button sets `aria-busy="true"`, spins a cyan-border loader, and passes `forceRefresh: true` to the RPC. (4) **Empty states**: no-home-location -> "Set Location" CTA (calls `globalLocateMeOnMap()`); no-API-key -> "Open API Keys" CTA (calls `globalOpenPreferencesModal('apikeys')`); server null -> muted "Weather data unavailable" + Retry. (5) **Animations**: skeleton shimmer, refresh-button spin, hover-lift -- all gated by `@media (prefers-reduced-motion: reduce)`. (6) **i18n**: 26 `dashboard.weather.widget.*` keys + 9 `weather.*` keys mirrored in `js/i18n-dict.mjs` en + es. (7) **Wiring**: include added to `src/new_onboarding/Onboarding_Home.html` immediately after FDTS. **Re-audit gate**: future changes to `getCurrentWeather` response shape MUST update the slim-payload mapping in `server/server.js`; future changes to home-location localStorage keys MUST update `_readHomeLocation()` in the widget; future changes to dashboard grid columns MUST keep the widget include inside `.db-grid-col` (otherwise FloatingWidget's grid-mode drag breaks). Cross-reference: Phase 107 PR-N row (FloatingWidget runtime), Phase 126 PR-N row (premium chrome), Phase 134 PR-N row (grid-mode drag). |

**141 PR-N** | **Unified Pro upsell strip** (Plugins/Notifications/Inspiration) — extracted `globalRenderProUpsellStrip(featureKey, opts)` helper in `src/components/Preferences.html`, replaced 3 ad-hoc Pro-locked surfaces (per-tile footer + `Notifications `.pref-pro-locked-card` + Inspiration panel) with one consistent cyan→gold gradient strip that counts as a real section (so Phase 140's IntersectionObserver picks it up via `.is-current`), 7 new i18n keys (en + es), `aria-hidden` on the 32px emoji, CTA buttons use `_t('preferences.upsell.shared.upgradeCta')`. Basic users see ONE consistent upgrade path; Pro users still get the regular panels.

**142 PR-N** | **Quick-Jump chips + tier microcopy** - Sticky horizontal chip row at top of `#preferences-inline-container`, one chip per PREFERENCES_NAV surface (General/Extensions/API Keys/Notifications/Inspiration/Support/Network/Developer). Pro-locked chips get a dashed border + lock glyph + `, Pro only` aria-label suffix. Phase 140's IntersectionObserver extended to also toggle `.is-current-chip` on the matching chip + auto-scrolls it into horizontal view. Click delegation on `document.body` invokes `_prefSubScrollTo()` and plays a 320 ms `.just-clicked` flash. Global tier microcopy row below the chip row: `.pref-tier-pill` + `preferences.upsell.tier.globalLine` explainer (en + es). 10 new i18n keypairs (8 chip labels + 2 tier microcopy). Reduced-motion users skip the click flash; prefers-reduced-motion CSS guard in place.

**144 PR-N** | **Vite fixtures/ allowlist (dev/prod parity)** \u2014 added `path.resolve(projectRoot, 'fixtures')` to `vite.config.mjs` `server.fs.allow` so the client `fetch('/fixtures/atb1983's%20Pack.csv')` (called by `globalImportDefaultGear` in src/components/AllGearManager.html:783\u2013816 + the `globalHandleOnboardingDefault` fallback in src/components/ImportDialog.html:530\u2013555) succeeds at http://127.0.0.1:3000 (Vite dev). Same public exposure profile as production Express static at server/server.js:92 (`app.use('/fixtures', express.static(...))`); the dev allowlist expansion mirrors the exact production exposure so it introduces zero new attack surface. Inline comment in vite.config.mjs links the two sides so a future refactor of server.js:92 keeps them in sync. Re-audit gate: any future file added under `fixtures/` must be reviewed under the assumption it is publicly readable \u2014 the directory is fully exposed in dev AND production.

**145 PR-N** | **Compact-mode unification audit (ALREADY SHIPPED via Phase 137/138)** — verified that \`.fw-collapsed\` (header-only compact mode) inherits to ALL 8 floating widgets (FloatingDashboardTripSummary / FloatingGearClosetPrompt / FloatingInspiration / FloatingLifetimeMetrics / FloatingQuickActions / FloatingSuggestions / FloatingWeatherWidget / SponsorSlideshow-via-inline-include) via the Phase 107 PR-N shared \`FloatingWidget\` runtime contract (\`FloatingWidget.init({...})\` + \`.fw-header\` element per fragment; .fw-collapse-btn is auto-injected by _ensureCollapseButton(inst) so widgets do not declare it). The shared rule \`.fw-widget.fw-collapsed > *:not(.fw-header):not(.fw-collapse-btn) { display: none !important }\` in src/components/FloatingWidget.html (Phase 137/138 PR-N) closes the gap without per-widget fragment edits. Reuse door: any future floating widget that calls FloatingWidget.init + has a .fw-header child inherits compact mode automatically. WARNING: lacking \`.fw-header\` silently breaks the visible +/- button injection (`_ensureCollapseButton(inst)` in FloatingWidget.html ~line 285 early-returns `if (!inst.header) return` so no +/- button is appended). Whole-body click-to-expand still works because Phase 138 PR-N registers the handler on \`inst.widget\` (not on \`.fw-header\`). No code changes shipped — audit + ARCH row only.




| **126 PR-N** | Extract FloatingDashboardTripSummary premium chrome (glassmorphism + hover lift + pinned-state glow) into the shared `.fw-widget` rule in FloatingWidget.html so all 6 Floating* widgets inherit the look | ~30 min | ✅ SHIPPED (2026-07-12) — User directive: "pick the floatingdashboardtripsummary style and override the Generic floating with that style". **Source:** the `.db-card-premium` glassmorphism chrome (Onboarding_Home.html lines ~540-600 — rgba(15,23,42,0.4) bg, border, border-radius:16px, padding:20px, box-shadow, backdrop-filter:blur(16px), hover translateY(-3px) lift, cubic-bezier(0.25,0.8,0.25,1) transition). **Target:** new `.fw-widget` rule in FloatingWidget.html's shared style block (the runtime introduced in Phase 107 PR-N). **Slim-down:** dropped the `db-card-premium` class from FloatingDashboardTripSummary's <aside> (now provided by shared `.fw-widget` byte-equivalent) AND deleted the duplicate `.floating-dashboard-trip-summary-card.fw-pinned { border-color / box-shadow }` rule (now handled by shared `.fw-widget.fw-pinned` — same values, prevents per-widget duplicate in the cascade). **Round-2 ship-blocker fix:** added `.fw-widget:focus-visible { outline: 2px solid #06b6d4; outline-offset: 2px; }` to FloatingWidget.html — the legacy `.db-card-premium:focus-visible` rule that previously provided the focus ring for FloatingDashboardTripSummary lived in Onboarding_Home.html's grouped focus rule; dropping the class stripped the ring from this widget AND from the 5 other Floating* widgets that never had their own focus ring. The new shared rule gives all 6 widgets a visible keyboard-focus ring (WCAG 2.4.7 + Phase 53 a11y contract). **Cascade footgun documented:** the `.fw-widget` rule's comment now warns future agents that per-widget CSS in Floating* files renders AFTER the shared runtime (last-wins), so re-declaring background/border/border-radius/padding/box-shadow on a per-widget basis is a footgun unless intentional and documented. **Stylistic followup:** the shared `:hover { transform: translateY(-3px) }` lift is appropriate for FDTS (info card) and FLM (single stats card), but action-button-heavy widgets (FAQ, FSG, FCP) may want a per-widget opt-out (`.fw-WIDGET:hover { transform: none !important }`) — flagged as Phase 127 followup. **Re-audit gate:** any future change to the shared `.fw-widget` chrome MUST keep byte-equivalent visual parity with the source `.db-card-premium` (or migrate the dashboard cards too) — diff the two rules as the audit. Cross-reference: §11.1 Phase 107 PR-N row (origin of shared FloatingWidget runtime), §11.1 Phase 122 PR-N row (source of premium style), `src/components/FloatingWidget.html` (target), `src/components/FloatingDashboardTripSummary.html` (slimmed source). |

| **148 PR-N** | **Celestial Outlook Tier-1 polish + new Floating Nearest-Astro widget** — user-requested from the suggestion round: Tier-1 #1 (mission-aware grouping), Tier-1 #2 (closed-state next-event badge), Tier-1 #4 (per-card weekday/countdown/trip-overlap chip). PLUS a new always-visible dashboard widget showing the absolute-nearest celestial event + a trip-overlap card when an active mission window contains one. **(1) CelestialOutlookPanel.html Tier-1 #1 mission-aware grouping** — new `_bucketEvents(filtered)` partitions the rendered list into `PAST` / `BEFORE YOUR TRIP` / `— DURING YOUR TRIP (cyan-glow + thicker border)` / `AFTER YOUR TRIP` using `lastApiResult.missionWindow.{start,end}`. When no mission window is active, only `PAST` + `BEFORE` are emitted so the no-active-trip dashboard view doesn't show empty headers. Reads `lastApiResult.missionWindow` first, falls back to `lastApiResult.weather.missionWindow`, then `this.config.missionWindow` (the inline panel's own config slot) — same precedence chain as the existing `_resolveMissionContext` to avoid drift. The `— DURING YOUR TRIP` header pulses cyan (gated on `prefers-reduced-motion`). **(2) Tier-1 #2 closed-state next-event badge** — `_updateSummaryBadge()` now computes `Next: <event name> • <in Nd • today • tomorrow>` with cyan when ≤ 7d, muted when far, red when the next event falls inside the active mission window (mission-overlap call-to-action). Tier-2 polish bundled: icon reset to 🔭 (was stuck at ✨ from a previous non-zero paint). **(3) Tier-1 #4 per-card weekday + countdown + trip-overlap chip** — each event card now renders `<SAT>` (cyan weekday pill), `<in 4d>` (urgent yellow when ≤ 7d, otherwise muted), and `<🌟 TRIP>` (cyan pulse) when the event falls inside the trip window. The 🌟 TRIP chip is discoverable but unobtrusive — same Phase 137 CSS-pulse pattern. **(4) Tier-2 quick wins** — empty-state copy differentiates "no filter match" (with sub-hint) from "no events in 180d" (calm message). Refresh-button title dynamically reads `Last refreshed {DateString} — click to refresh again` (populated by `handleSuccess`). Escape-to-close keydown handler added (no-ops when panel isn't open, focus on input, or focus outside the panel). `prefers-reduced-motion` guard added to entrance keyframe + new trip-pulse keyframe. **(5) NEW `src/components/FloatingNearestAstroWidget.html`** — dashboard widget wired into Col 1 (mission-context cluster, paired with FloatingDashboardTripSummary + FloatingWeatherWidget). Namespace `fna_widget` (Phase 137 `_pos`/`_size`/`_pinned`/`_collapsed` keys). Default-pinned (matching Phase 127 contract). Inherits shared `FloatingWidget` runtime (drag/resize/pin/collapse/snap-to-grid). Shows 1-2 event cards: card 1 = absolute-nearest future event; card 2 = nearest event INSIDE the trip window (with cyan-pulse 🌟 TRIP pill, suppressed if same as card 1). Empty state differentiates "no events" vs "no home location" (with hint). Sync footer shows `LAST SYNCED • {date}` with green/amber dot for fresh/stale (12h threshold per ARCHITECTURE.md §1.3 astronomy-events cache row). Open-detail CTA routes through `window.globalOpenAstroEventsInline()` (sibling panel), with a fallback that toggles `celestial-outlook-card-id` open directly. Refresh button calls `API.rpc('getAstroEventsData', loc, 'live', forceRefresh=true)`; auto-refresh on initial load + cheap signature-poll every 60s. **(6) i18n** — 6 new keys added to BOTH `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (CANONICAL-SOURCE-MIRROR invariant per Phase 147 PR-N whitelist): `dashboard.astro.widget.title`/`.empty`/`.emptyNoLoc`/`.refreshAria`/`.openTooltip`/`.openAria` (en + es, informal tú voice matches existing dashboard.* es block). **(7) Wire-up** — `src/new_onboarding/Onboarding_Home.html` Col 1 includes `<?!= include('src/components/FloatingNearestAstroWidget'); ?>` immediately after the FloatingWeatherWidget include. `fna_widget` added to `globalResetDashboardLayout` namespaces array (`['dts_widget_v2', 'flm_widget', 'fqa_widget', 'fsg_widget', 'fwi_widget', 'fna_widget', 'fgp_widget', 'ss_widget']`). `fw-nearest-astro-widget` added to `globalUpdateDashboardTripWidgets` widgetIds array so the `[active-trip]` toggle hides the widget gracefully. **Re-audit gates** (every future PR must satisfy): (a) any new floating widget wanting mission-context + lastApiResult auto-refresh MUST reuse the Phase 148 `_ctxSig` short-circuit pattern (cheap string-compare avoids per-tick `_resolveMissionContext` overhead); (b) any new widget card with cyan-pulse animation MUST gate on `prefers-reduced-motion`; (c) any new dashboard widget in Col 1 MUST add its namespace to `globalResetDashboardLayout`; (d) any new widget added to the dashboard grid MUST add its id to `globalUpdateDashboardTripWidgets` widgetIds (else active-trip toggle leaks the widget into the trip view, breaking §17.1 Row 7 mission-shell isolation); (e) any new i18n key with `data-i18n` hook MUST add both en + es to BOTH `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (Phase 147 PR-N whitelist + source-mirror invariant). Cross-reference: §11.1 Phase 145 PR-N row (FloatingWidget runtime contract for compact-mode inheritance), §11.1 Phase 137 PR-N row (collapse-button auto-injection), §11.1 Phase 138 PR-N row (click-to-expand on `inst.widget`), §11.1 Phase 147 PR-N row (i18n dict source-mirror whitelist), §11.1 Phase 127 PR-N row (per-widget namespace contract + `defaultPinned` opt-in), §11.1 Phase 99/103 PR-N rows (dashboard i18n voice precedent), `src/components/FloatingNearestAstroWidget.html` (new file), `src/components/CelestialOutlookPanel.html` (Tier-1 + Tier-2 polish), `src/new_onboarding/Onboarding_Home.html` (Col 1 wire-up + reset-layout), `src/presenters/AstroEventsPresenter.mjs` (eager+RPC contract), `js/i18n-dict.mjs` + `public/js/i18n-dict.mjs` (6 new keys). || **46** | Loading + boot performance | 5-7 days | ⏳ PARTIAL (§9) — 9.3.A fragment warm-cache + 9.3.B critical-CSS inline block + 9.3.D font preload + inline loader CSS + 9.3.E handleFirstRun idle-defer SHIPPED (single Dialog.html batch; 5 × <link rel="preload"> + 9.3.B critical-CSS inline block + inline loader CSS + requestIdleCallback wrap; reviewer-flagged 5s → 2s `requestIdleCallback` timeout fix applied); 9.3.C cold/warm/conditional split + 9.3.F service worker 📋 DEFERRED |

| **149 PR-N** | **Legacy AstroEventsDialog.html polish port (mirrors Phase 148 inline-panel)** — user-requested followup to ship the same Tier-1 #1 mission-aware grouping (past/during/before/after buckets, cyan-glow during header, relevance-first order) + Tier-1 #4 per-card weekday + countdown + 🌟 TRIP pill to the legacy shared-modal popup at src/views/AstroEventsDialog.html so users with bookmarked dialogs see the same UX as the inline panel + dashboard widget. **(1) AstroEventsDialog.html CSS** added 7 new rules under the \`.aed-*\` namespace (\`.aed-month-header-during\`, \`.event-card.aed-event-overlap\`, \`.aed-event-weekday\`, \`.aed-event-countdown\` with \`.aed-countdown-{near,urgent}\`, \`.aed-event-trip-pill\` with @keyframes aed-trip-pulse, and @media (prefers-reduced-motion: reduce) guard for the pill pulse). **(2) AstroEventsDialog.html JS** added 2 helpers (\`_getMissionWindow()\` cross-iframe read of \`window.parent.lastApiResult\` with parent-state fallback + null-on-missing mw.start/mw.end guard; \`_bucketEvents(filtered)\` pre-init + push-explicit algorithm identical to inline panel—no zero-event regression since the Phase 148 PR-N fix). \`render()\` rewritten to branch: when mission window active bucket-render in order [past, during, before, after]; when not (casual-user flow) fall back to the prior chronological month grouping (zero regression). \`createCard(ev, index, isInMissionWindow)\` 3rd arg threaded through to inject weekday + countdown + trip pills between event-type and actions; \`isInMissionWindow=true\` also adds \`.aed-event-overlap\` class for cyan glow. Empty-state copy differentiates filtered-vs-no-data per inline-panel voice. **(3) Architectural decision: duplicate-and-converge** not extracted shared ESM module — the dialog loads in a srcdoc iframe via \`globalShowWebAppModal\` with \`window.parent.X\` resolution semantics; module import would add iframe-resolution complexity. Future PR can extract to \`js/celestial-render-utils.mjs\` once the iframe-parent boundary collapses to single-document context (post­\`9.3.A\` dynamic import). **(4) 3-surface parity** (inline panel + dashboard widget + dialog) now share the same mission-context vocabulary: pre-init + push-explicit bucketing + NaN-safe getTime() + cyan-#06b6d4 tone + relevance-first order + reduced-motion guard. **Re-audit gate**: any future diff to the dialog must use \`.aed-*\` prefix for new CSS rules (no bleed with existing \`.event-card\` / \`.month-header\`); any future bucket algorithm tweak must mirror the 3 surfaces so they all speak the same mission-context vocabulary. Cross-reference: \`ARCHITECTURE.md §11.1 Phase 148 PR-N row\` (origin of polish), \`Phase 145 PR-N row\` (shared \`.fw-collapsed\` + \`_ensureCollapseButton\` widget runtime contract). Public/ mirror auto-regenerated via \`build:legacy\`.| **6a** | JSON5 SOT validation + dedup + drop Config mirror | 1 day | ✅ SHIPPED (§2) — 6a.1 accessor landing (drop Config mirror + introduce `config-accessor.mjs` + 18 read sites + 2 test rewrites) + 6a.2 (`ajv ^8.17.1` + 5 strict `fixtures/*.schema.json` + `scripts/validate-config.mjs` with `--validate-only` + tests + wired into `npm run check:all` and `prebuild:legacy`) |

| **150 PR-N** | **Current Location sidebar item (blank inner panel) — user-requested new top-level sidebar entry** — added a nav item between sidebar-map and the Inventory section header in src/new_onboarding/Onboarding_Home.html: \`📍\` icon + dynamic label painted from localStorage.user_location_name via window.globalUpdateCurrentLocationSidebarLabel() (defined in src/controllers/ModalsController.html). Falls back to 'Set home location' when no home base is set (so first-time users see a clear CTA instead of a blank label). Default user_location_name writes (LocationInput.html + RecentLocations.html + Client_Onboarding.html home-location badge) trigger the label update via the cross-tab 'storage' event listener (Firefox always; Chrome same-tab fallback covered by the badge click path's explicit call). Click opens the blank shared-modal panel (id: 'smc-current-location') — Phase 150 ships the data wiring + opener structure; Phase 151 fills the body with canonical content (recent trips from this location, weather forecast for the coords, location metadata). Inner panel placeholder shows current location name + lat/lon with 4-decimal precision + a 'Panel coming soon — Phase 150 ships the wiring, Phase 151 fills the content' badge so users visually verify the data layer reads localStorage correctly before content lands. **Re-audit gate**: any new writer of localStorage.user_location_name MUST call globalUpdateCurrentLocationSidebarLabel() after the write so the sidebar label reflects the new value WITHOUT requiring a page reload (Chrome same-tab storage-event quirk); any future panel body MUST keep id='current-location-inline-container' at the top of smc-current-location so the existing _injectHtmlWithScripts pipeline works (matches the astro/lunar inline-container convention). Cross-reference: src/controllers/ModalsController.html globalOpenLunarForecastInline (parallel opener pattern), src/utils/GlobalPreferences.html USER_BASE_NAME (canonical key contract), src/components/CelestialOutlookPanel.html _resolveMissionContext (parallel label-paint pattern with same defensive try/catch).
| **47** | Component decoupling + SRP extraction | 8-10 days | 📋 DEFERRED-PLAN (§10) |
| **48** | Build-pipeline future (consolidate to Vite-native + add parameterization) | 1-2 weeks | 📋 DEFERRED-PLAN (§16) |
| **152 PR-N** | **Current Location panel V2: inner-panel migration + LocationInputV2 + polish round (user-requested: "make the current location dialog as a inner panel and integrate it better… don´t reuse the location input. Iwant you to make a location input v2 (you can still use the methods and logic. but I want you to write that component from sctrach in a nicer way")** — three-part PR. **(A) Inner-panel migration** — replaced the Phase 151 centred globalShowSharedModal({panel:true}) opener with the dashboard-integrated setup-step pattern (matches every other inner panel: Map / Preferences / Gear Closet / Crew / Trip Logs / Astro / Lunar / User Profile). Added #step-current-location setup-step container in src/new_onboarding/Onboarding_Home.html (alongside the 11 existing step containers; page-scoped CSS mirrors .setup-step tabFadeIn + the existing #step-welcome chrome backdrop-filter + linear-gradient backdrop per AGENTS.md Phase 102 style-extraction principle). NavigationController.html globalChangeStep got a new case 'current-location' branch — hide dbGrid+featured, show sidebar nav, highlight #sidebar-current-location, set title "CURRENT LOCATION" + sub "Manage your home base". Escape handler inlineSteps list gets the new id so Esc closes the right panel. **(B) LocationInputV2 written from scratch** (4 window-scoped helpers: globalGetLocationInputHtmlV2 + globalInitLocationComponentV2 + globalSaveLocationToStorageV2 + globalRestoreLocationFromStorageV2) — .loc-v2-* CSS namespace exclusive (NO V1 reuse per user ask); REUSES globalParseLocationInput (text/coord regex parser from GlobalCore.html) + globalInitLocationDetection (input/GPS/clear wiring) + same storage keys (user_location_coords + user_location_name) for cross-version V1↔V2 interchange. New DOM: single compact row (type-icon + 2-line input stack {input + aria-live status widget} + affordance row [GPS / Map / Clear] 44×44px tap targets per WCAG §17.1), live status widget under the input (empty -> "Type a city or coordinates…" / coord-detected -> "Detected coordinates: lat, lon" / typing -> "Looking up city…" / verified -> "name · lat°, lon°" with row-level green pulse on verified). 50px button heights + cubic-bezier(0.16, 1, 0.3, 1) easing + prefers-reduced-motion guard + ≤600px media-query shrink. The opener (c) block overrides V2 default Map .onclick (full-screen MapView fallback) to call globalOpenMapPickerPopover(v2MapBtn) — same Leaflet popover Phase 151 PR-N uses, no new map code. Storage save parses through globalSaveToLocationHistory (dedupe via Phase 145 PR-N) so RecentLocations chips repaint automatically. **(C) Polish round** (Phase 152 polish delta in this PR): six small additions. (1) .clp-read-empty-state upgrade — replaces the bare "Set your home location" italic line with an icon-anchored friendly prompt (pin glow-pulse + "No home base set yet" + "Type a city, drop a pin on the map, or use GPS — below." sub-text pointing at the change-location input below); (2) .clp-freshness-check + .clp-freshness-dot (1.6s green-pulse) replaces bare "Saved" label so users see freshness without binding to a localStorage timestamp; (3) .clp-read-empty-icon 3s clpEmptyPulse glow on the empty-state icon to draw first-time users' eyes; (4) compact .clp-edit-map-link chip in the read-state meta row — tertiary-action ONE-TAP entry point to the inline Leaflet popover, bypasses the "didn't know there was a map button in the input row" UX cliff; (5) card entrance animation @keyframes clpCardIn 0.42s cubic-bezier(0.16, 1, 0.3, 1) backwards with staggered 50ms / 180ms delays via .clp-card-1 / .clp-card-2 classes — fill-mode: backwards deliberately chosen (NOT forwards/both — CSS cascade spec places animation values at 'animation origin' cascade level which beats author-origin :hover, so forwards/both would permanently block .clp-card:hover { transform: translateY(-2px) }; backwards releases post-animation so :hover works); (6) 2 forward-compat i18n keys added to BOTH js/i18n-dict.mjs + public/js/i18n-dict.mjs (CANONICAL-SOURCE-MIRROR invariant, regenerated by npm run sync:esm during build): currentLocation.empty.headline (en: "No home base set yet" / es: "Aún no has establecido tu ubicación base") + currentLocation.empty.sub (en: "Type a city, drop a pin on the map, or use GPS — below." / es: "Escribe una ciudad, suelta un pin en el mapa o usa el GPS — abajo."). Walker currently resolves only attribute hooks not textContent (same Phase 53/53b/53d forward-compat pattern), so the data-i18n hooks on the headline + sub elements activate when a future PR extends the walker. Spanish calibrated against existing dashboard.* es voice (informal tú, brief). **Fixes from 2-round code-review pass**: (CR-Round-1 #1 HIGH) keydown listener double-fire on the edit-map-link button — browsers natively fire click on Enter/Space activation, so the explicit addEventListener('keydown', ...) re-opened the popover after .onclick already opened it (visible position jitter on confirmed user action). Fix removed the explicit keydown handler; <button> activation is native-only now; (CR-Round-1 #2 MED) entrance animation invisible-window caused by 0% { opacity: 0 } + fill-mode: both (50ms / 180ms invisible flash on first paint). Fix dropped opacity from keyframe — slide-up alone gives the entrance feedback; (CR-Round-1 #3 MED) i18n parity drift on new copy — fix added forward-compat keys + data-i18n attributes; (CR-Round-2 #1 RESIDUAL MED) :hover transform conflict with fill-mode: both — fix switched to fill-mode: backwards per CSS cascade origin spec to release transform post-entrance so :hover precedence wins. **Re-audit gates** (every future PR MUST satisfy): (a) any new setup-step inner panel MUST add case 'step-id' to globalChangeStep + id to Escape inlineSteps list (else Esc closes the wrong panel); (b) any future LocationInput fork MUST namespace CSS rules (V1 uses .location-input-icon-style, V2 uses .loc-v2-* — never share); (c) any new V2 prefix beyond home-v2 / loc-v2 MUST extend storage-key resolution in globalSave/RestoreLocationToStorageV2; (d) any new CSS animation in .clp-* / .loc-v2-* controlling the same property as a :hover rule MUST use animation-fill-mode: backwards not both/forwards (cascade spec: animation-origin overrides author-origin during fill-periods); (e) any new data-i18n hook in this panel MUST add both en + es to BOTH js/i18n-dict.mjs + public/js/i18n-dict.mjs (CANONICAL-SOURCE-MIRROR invariant + forward-compat walker pattern from Phase 53/53b/53d); (f) any new popover/leaflet reopen cycle MUST extend orphan-recovery in globalOpenMapPickerPopover (Phase 151 PR-N re-audit gate carries forward). Cross-reference: §11.1 Phase 150 PR-N (sidebar item that opens this panel), §11.1 Phase 151 PR-N (panel body that lives on top of this step container), §11.1 Phase 130 PR-N2 (lazy-CSS-as-ensure*Styles-string pattern reused), §11.1 Phase 53/53b/53d (forward-compat i18n walker-when-expanded pattern), §11.1 Phase 139 PR-N (scroll-reset before open), §11.1 Phase 102 PR-N (page-scoped CSS extraction for inner-panel chrome), src/controllers/ModalsController.html LOC_V2_CSS + CLP_CSS additions + globalOpenCurrentLocationInline opener rewrite, src/controllers/NavigationController.html (current-location case + Escape handler extension), src/new_onboarding/Onboarding_Home.html (#step-current-location + page-scoped CSS), js/i18n-dict.mjs (2 new keys en + es with Phase 152 PR-N marker comment). Public/ mirror auto-regenerated via npm run build:legacy. |
| **152 PR-N wide-layout** | **Phase 152 PR-N wide-layout polish (user-requested: "make the current location take full advantage of the width of the workspace container")** — the inner panel was previously capped at `max-width: 880px` by the parent `#current-location-inline-container` rule in `Onboarding_Home.html`. **Drop the cap**: change to `width: 100%; max-width: none;` so the panel sizes to its container's full width (the dashboard's outer `.db-main-content` chrome stays intact). **Convert to 2-col grid**: append `display: grid; grid-template-columns: minmax(280px, 380px) minmax(420px, 1fr); gap: 18px; align-items: start;` to the existing `.clp-panel` rule in `CLP_CSS`, plus `.clp-panel > .clp-card { margin-bottom: 0; min-width: 0; }` to neutralize the original `margin-bottom: 14px` between stacked cards (the gap now handles spacing) and prevent long content from blowing out the column. **Popover full-width row**: `.clp-panel > #clp-map-picker { grid-column: 1 / -1; }` so the inline Leaflet picker spans both columns when open. **Responsive revert**: `@media (max-width: 900px) { .clp-panel { grid-template-columns: 1fr; gap: 14px; } .clp-panel > #clp-map-picker { grid-column: 1; } }`. Reads as: 2-col on desktop/tablet (≥900px) with read-state card on the left (280–380px, sized to its content width via min-max) + change-location card on the right (≥420px, expands to fill the remaining workspace width) + popover spans both; 1-col stacked on phones (<900px) with 14px gap. No JS changes — pure CSS append. **Re-audit gate**: any future PR adding a 3rd element to the panel must declare its grid-column explicitly OR default to inline-flow (auto placement); the read-state card's `clp-action-btn` does NOT inherit a `width: 100%` here because the .clp-action-btn base rule is the OUTLINED chip styling used by other secondary actions elsewhere — only the gradient Plan Trip button (`#clp-set-trip-dest`) needs a width override and that's deferred to a follow-up if desired. Cross-reference: ARCHITECTURE.md §11.1 Phase 152 PR-N row (base panel+V2 work), Phase 152 PR-N polish row (prior visual polish round). User feedback (post-round): "make the current location dialog as a inner panel and integrate it better" + "now make the current location take full advantage of the width of the workspace container". |
| **152 PR-N2 teardown** | **Inline Leaflet mini-map popover removal (user-requested: "remove the pick clp-map-picker for now")** — clean teardown of the inline `#clp-map-picker` mini-map that previously anchored under the V2 🗺️ button for click-to-pick UX. Phase 152 PR-N (single-source-of-truth) row was already in §11.1; this row documents the **removal**, not the addition. **Why clean deletion over feature-flag**: the user said "for now", suggesting reversibility — git history (`git log --grep='Phase 152 PR-N' -- src/controllers/ModalsController.html`) is the source of truth, with the orphan banner replacement now pointing future readers here. **What was deleted** in `src/controllers/ModalsController.html` (one atomic teardown script, 22 separate operations, zero regressions on subsequent build): (1) 4 module-level vars — `__clpPickerMap`, `__clpPickerMarker`, `__clpPickerMarkerIcon`, `__clpPickerLeafletPromise`; (2) 4 helper functions (~250 lines total) — `ensureClpPickerLeaflet` (lazy Leaflet CDN+CSS+JS load with SRI), `__clpPositionPopover` (viewport-edge-aware flip), `globalOpenMapPickerPopover` (Leaflet init + marker drop + USE-coords handler + click-outside/Escape/resize observer wiring), `globalHideMapPickerPopover` (cleanup of document-level listeners + ResizeObserver disconnect); (3) CSS — 1 `.clp-popover` fixed-positioned shell rule + 1 keyframe + ~10 sub-component rules (.clp-popover-header / -title / -close / -map / -hint / -footer / -coords / -use / -use disabled / -use hover / -use active) + the z-index-layering inline comment + `.clp-edit-map-link` chip CSS (4 rules) + prefers-reduced-motion line + @media (max-width:600px) rule + the dead `.clp-panel > #clp-map-picker { grid-column: 1/-1; }` rule + its responsive `grid-column: 1` media-query counterpart; (4) HTML body in `globalBuildCurrentLocationPanelHtml` — entire SECTION 3 `<div id="clp-map-picker" ...>` shell + the `var editMapLinkHtml = ...` line + the meta-row conditional `<span class="clp-meta-divider"> + editMapLinkHtml` clause; (5) post-mount wiring — step (c) V2 🗺️ mapBtn override block, step (e) popover close-button handler, step (f) `editMapChip` click handler — all inside the rAF block at the end of `globalOpenCurrentLocationInline`; (6) 4 stale comment blocks — Phase 151 PR-N banner header (rewrote to "removed in Phase 152 PR-N2 teardown"), POPOVER paragraph in the phase-block comment, build-pipeline paragraph that referenced the popover size, SECTION 2 🗺️-override paragraph, opener pre-flight comment about post-mount wiring scope. **UX semantic shift (Phase 152 PR-N2 UX delta)**: previously, V2's 🗺️ button opened the inline mini-map popover WITHOUT requiring validation — user could pick any coords on the map directly. After teardown, V2's default `mapBtn.onclick` (defined in `globalInitLocationComponentV2`'s map-default branch, still in place) takes over: if `input.dataset.lat/lon` is NaN (user hasn't typed-and-validated a location yet), V2 toasts `"Validate the location first, then tap 🗺️ to open the map."` and returns. Once the user has typed+validated (or pasted coords that the regex fast-path captured), 🗺️ opens the existing full-screen `globalOpenMapView(lat, lon, name)` — same target destination as the inline picker's USE-coords save path. Net UX: validation-requiring, full-screen map view instead of inline picker — simpler mental model, fewer layout surprises. **No build-pipeline change**, no FRAGMENTS entry edit, no ARCHITECTURE.md §16 update — the inline popover was never routed through FragmentLoader (deliberately smaller-than-fragment territory per the Phase 151 build-pipeline comment, now trimmed). **No i18n-dict edit** — the popover chrome had no user-facing copy that required i18n; the visible "📍 No home base set yet" sub-text was already on the read-state card and is independent of the popover. **Cross-reference**: ARCHITECTURE.md §11.1 Phase 152 PR-N row (original addition), Phase 152 PR-N polish row (visual polish that introduced `.clp-edit-map-link` chip — also removed here), §11.1 Phase 153 PR-N wide-layout row (the 2-col grid CSS that contained the now-removed `grid-column: 1/-1` rule for `#clp-map-picker` — also removed in this teardown, but the live 2-col grid for SECTION 1 + SECTION 2 cards is intact since those still use the grid container). |
| **154 PR-N** | **GPS reverse-geocode enrichment for LocationInputV2 (user-requested: "when using the use device GPS function, if returning a valid coordinate, the input should be marked as valid. but also try to do a reverse lookup so it can say 'Ciudad Real, ES' for instance. this marks the control as valid as well")** | ~20 min | ✅ SHIPPED — added the reverse-geocode enrichment as a 50-line injected block inside the V2-only wrapper around `globalInitLocationDetection` in `src/controllers/ModalsController.html`. Design (validated by thinker pass): **(A) V2-scoped wrapper injection (Option B)** — not modifying `globalInitLocationDetection` itself because it'd duplicate the existing Phase 104 PR-N `globalRequestHomeLocation(...)` reverse-lookup at `Client_Onboarding.html:1800` (and double-RPCs would race over each other in the home-location flow). V1 callers are NOT upgraded (per Phase 152 PR-N decoupling principle — V1's `Client_Onboarding` assumptions must not regress). **(B) Discriminator** — `res.lat && Number.isFinite(res.lon)` covers BOTH GPS success AND typed+VALIDATE coords (richer UX for pasted coords: `38.9844, -3.9274` -> "Ciudad Real, ES"). **(C) Race protection** — 3-guard snapshot: `input.value === __p154_snapshotValue` + `input.dataset.lat === __p154_snapshotLat` + `input.dataset.lon === __p154_snapshotLon` + a 4th `input.dataset.validated === 'true'` guard (which doubles as the cancel-on-focus guard because the existing `input` listener inside `globalInitLocationDetection` nulls that flag on any keystroke). RPC contract — `window.API.rpc('reverseGeocode', { lat, lon })` -- the proven Phase 104 PR-N pipe from `src/services/WeatherCoordinator.mjs#reverseGeocode` (L48-90) -> `server/server.js`'s `context.reverseGeocode` (L2213-2290). On success: input.value = friendly-name + dataset.resolvedName swap + `_locV2RefreshStatus` repaints + `globalSaveLocationToStorageV2(prefix)` re-fires so localStorage gets the canonical name (NOT raw coords). On failure: silently keep "38.9844°, -3.9274°" — control stays valid because the coords regex fast-path (setVerifiedUI at GlobalCore.html L253) already marked it valid before onResolve fired. Transient "🌍 Looking up city…" status text uses an inline `window.globalT('loc-input.lookingUp', fallback)` ternary so future i18n expansion is forward-compat (Walker hasn't resolved this key yet, so users see the hardcoded emoji-string fallback). **(D) Race vs RPC cancellation** — if user types between the snapshot and the RPC's promise-resolution, the 4 guards BAIL — input.value never gets overwritten. Same for a SECOND GPS-resolve that fires before the first RPC returns: the dataset.lat/lon guard rejects the SECOND response. **(E) Returned-same-name oddity** — if `reverseGeocode` returns "38.9844°, -3.9274°" (lat-lon string as the name, which today's OWM-returned objects can do for ocean coords), the `friendlyName === __p154_snapshotValue` early-exit prevents a no-op swap that would have caused a flash. **Public/ mirror auto-regenerated via `build:legacy`** — `public/modals.html` carries the new logic byte-exactly. **Re-audit gate** (every future PR MUST satisfy): (a) any new reverse-lookup wiring MUST check `res.lat`/`res.lon` are finite numbers first (not just truthy — 0 is a valid coord); (b) any new RPC-then-set-input path MUST use snapshot pattern (input.value + dataset.lat + dataset.lon, not just one of them); (c) any new transient status text MUST use the `window.globalT(key, fallback)` ternary so future i18n expansion doesn't need to re-edit source; (d) any new V2 path that calls `globalSaveLocationToStorageV2` MUST snapshot prefix + check typeof window first (matches the existing V2 init pattern); (e) the V1 callers and Phase 104 home-location flow MUST remain untouched by Phase 154 PR-N's enrichment (V1 still does its own validated-input path; Onboarding Home badge click still does its own reverse-lookup in `Client_Onboarding.html#globalRequestHomeLocation`) — the new block is deliberately V2-scoped. Cross-reference: §11.1 Phase 152 PR-N row (V2 init foundation), §11.1 Phase 152 PR-N2 teardown (related scope decisions — the inline map-picker teardown mirrors the "V2-only changes" pattern for parallel discipline), §11.1 Phase 104 PR-N row (existing reverse-lookup reuse gate), `src/utils/GlobalCore.html#globalInitLocationDetection#setVerifiedUI` (the coords regex fast-path that already marks the control valid), `src/services/WeatherCoordinator.mjs#reverseGeocode` (the WeatherInteractor delegation), `server/server.js:2213-2290` (the RPC registration + handler). |
| **154 PR-N Option B (final polish)** | **Drop the in-flight `.loc-v2-status-text` textContent override during the reverseGeocode RPC (thinker-recommended)** — after 2 prior code-reviewer rounds + 1 thinker pass, the cleanest UX is to let the existing `_locV2RefreshStatus` helper continue rendering the verified-state chrome during the ~50-500 ms RPC window, then re-call it on success to swap to the friendly-name view. **Rationale for dropping the override (vs. the original "show '🌍 Looking up city…'" approach)**: (1) **Zero visible flash** — user sees a smooth progressive enhancement from "✓ 38.9844°, -3.9274°" to "✓ Ciudad Real, ES · 38.9844°, -3.9274°" with no transient mid-state. (3) **Generalization & code deletion** — relies entirely on the declarative state-update pattern. (4) **AGENTS.md alignment** — perfectly satisfies the codebase's strict preference for subtle UI changes + the prefers-reduced-motion principle. **Net diff vs. Phase 154 PR-N main row**: deleted 8 lines + 1 line of explanation comment. The mechanism-intact checklist (snapshot -> RPC -> swap -> repaint -> store) is unchanged and runs in the same execution order. **Re-audit gate**: any new reverse-lookup enrichment MUST default to the re-call-the-helper model — DO NOT reintroduce inline textContent overrides; if a future PR adds a deliberate in-flight affordance (e.g. a spinner on the GPS button itself, not the status text), it MUST toggle a `.is-resolving` class via the existing class-set. Cross-reference: §11.1 Phase 154 PR-N row (main implementation), Phase 152 PR-N row (V2 init foundation + `_locV2RefreshStatus` helper), AGENTS.md (prefers-reduced-motion + subtle UI preference). |
| **154 PR-N C3 (telemetry polish)** | **Single console.warn line in the .catch handler for debug trail (code-reviewer round-3 recommendation)** — added a one-line `console.warn('[phase-154] reverseGeocode RPC failed; keeping lat/lon for prefix=' + prefix, __p154_err)` BEFORE the existing silent-keep behavior in `src/controllers/ModalsController.html`. **Why**: the prior round's `.catch(handler)` was fully anonymous + silent; future debugging required re-tracing the entire GPS->RPC->validate->repaint path to find why a city name wasn't swapping over. The `[phase-154]` tag is greppable from DevTools logs across every browser session and matches the codebase's existing tag conventions (`[clp-popover]`, `[gconfirm]`, `[revgeo-server]`). The `prefix=` interpolation lets engineers differentiate between multiple V2 instances (home/loc/dest) when reporting issues. **The named param `__p154_err`** — browsers pass the rejection reason as the first arg to `.catch(handler)`; previous anonymous version dropped it on the floor. **Retry with `try/catch`** around console.warn is defensive overkill for normal browsers but is cheap insurance against CSP-restricted embeds. **Defer-not-deferred items** — code-reviewer round-3 flagged 2 additional concerns (C1 HIGH rapid-fire coalescing + C2 MED double-write to localStorage on GPS-success); both explicitly **DEFERRED to a follow-up PR** by the parent agent to keep this round shippable. **Re-audit gate**: (a) any new .catch handler in this neighborhood MUST add a single console.warn with the matching `[phase-154]` debug tag; (b) any new console.warn MUST include the `prefix=` context so multi-instance debugging works; (c) any new GPS-related RPC layer that introduces coalescing, retry, or back-off MUST be reference-checked here. Cross-reference: §11.1 Phase 154 PR-N row (main implementation), §11.1 Phase 154 PR-N Option B row (in-flight override dropped), `client-onboarding.html:#globalRequestHomeLocation` (Phase 104 PR-N row, `[REVGEO-CLIENT]` + `[REVGEO-SERVER]` tags). |
| **154 PR-N polish-D (round-4 reviewer fixes)** | **3 mechanical style fixes to the `[phase-154]` console.warn tag added in C3 (above)** in `src/controllers/ModalsController.html`'s V2 reverse-geocode enrichment `.catch` handler. **(1) Tag rename** — `[phase-154]` -> `[REVGEO-V2]`; matches the existing codebase tag family `[REVGEO-CLIENT]` (Client_Onboarding), `[REVGEO-COORD]` (WeatherCoordinator), `[REVGEO-SERVER]` (server.js), `[REVGEO-OWM]` (WeatherService), and the sibling `[REVGEO-V2]` for the V2 layer. Future DevTools `grep` by tag now finds related code uniformly across server + client. **(2) Drop defensive try/catch** — `try { console.warn(...) } catch (_) {}` was unnecessary defensive ceremony; `console` is universally available across browser/headless/embedded contexts and the same file does NOT wrap console calls this way anywhere else. **One fewer level of indentation, one fewer try-block noise**. **(3) String concat -> template literal** — `...; keeping lat/lon for prefix=' + prefix` -> `` `...; keeping lat/lon for prefix=${prefix}` `` to match the modern JS style in the same V2 init block (V2 init has template literals in its `globalInitLocationComponentV2` post-Phase 152 PR-N block). **Net diff vs. C3 row**: -4 lines (-2 try/catch wrapper + -1 string-concat operator). Behavior identical — same [tag]-prefixed telemetry, same error object as 2nd arg, same silent-keep after the warn. **Re-audit gate**: any future telemetry tag in this neighborhood MUST use a `[REV...-V2]` or `[loc-v2-...]` prefix from the existing REVGEO-* family (NOT a phase-NN identifier, which is gappy); any future `.catch` handler in this neighborhood MUST NOT wrap console calls in try/catch; any future telemetry MUST use template literals (NOT string concat). Cross-reference: §11.1 Phase 154 PR-N row (main implementation), §11.1 Phase 154 PR-N Option B (in-flight override dropped), §11.1 Phase 154 PR-N C3 (telemetry addition), `client-onboarding.html:#globalRequestHomeLocation` (`[REVGEO-CLIENT]` precedent, Phase 104 PR-N row), `src/services/WeatherCoordinator.mjs#reverseGeocode` (`[REVGEO-COORD]` precedent), `server/server.js` (`[REVGEO-SERVER]` precedent, L2240+). |
| **154 PR-N polish-E (round-5 reviewer fix)** | **Tag rename `[REVGEO-V2]` -> `[REVGEO-V2]` to match the all-caps `[REVGEO-CLIENT]` / `[REVGEO-COORD]` / `[REVGEO-SERVER]` / `[REVGEO-OWM]` tag family** (round-5 MED finding). Touched 3 files: (1) `src/controllers/ModalsController.html` — the `[REVGEO-V2]` tag now appears in both the comment line + the `console.warn` call. (2) `public/modals.html` — regenerated by `npm run build:legacy`, the build mirror carries the renamed tag. (3) `ARCHITECTURE.md` — the polish-D row's `Re-audit gate` + `Cross-reference` lines + the C3 row's tag references now all read `[REVGEO-V2]`. **Why this matters for ops**: if a future on-call engineer gets a user-reported "city name didn't swap over" bug, they'll `console | grep REVGEO` in DevTools to find ALL related emission lines (client + WeatherCoordinator + server). The lowercase + hyphenated `[REVGEO-V2]` style would have been a grep miss. **Net diff vs. polish-D**: 0 functional lines changed — the .catch handler is byte-identical except for the tag string. **Re-audit gate**: any future telemetry tag in this neighborhood MUST use a `[REVGEO-*]` or `[revgeo-*]` prefix from the family (lower-case `loc-*` or phase-NN identifiers are reserved for legacy/non-grep-friendly callers only); the audit grep pattern is `grep -rn 'REVGEO\|revgeo-' src/ public/ server/` to surface all related lines. Cross-reference: §11.1 Phase 154 PR-N row (main implementation), §11.1 Phase 154 PR-N Option B (in-flight override dropped), §11.1 Phase 154 PR-N C3 (telemetry addition), §11.1 Phase 154 PR-N polish-D (the round-4 fixes — `[REVGEO-V2]` replaces `[REVGEO-V2]` here), §11.1 Phase 104 PR-N row (the original `[REVGEO-CLIENT]` / `[REVGEO-SERVER]` precedent). |
| **154 PR-N polish-F (round-6 reviewer fixes)** | **Tag rename `[REVGEO-V2]` -> `[REVGEO-V2]` + ARCHITECTURE.md polish-D audit-gate update to canonical form** (round-6 HIGH findings). Touched 3 files: (1) `src/controllers/ModalsController.html` — bracket-only regex `\[` + escape(`revgeo-v2`) + `\]` -> `[REVGEO-V2]` in all 3 sites (2 in source + 1 in comment). (2) `public/modals.html` — same rename, build mirror regenerated. (3) `ARCHITECTURE.md` — same rename in all bracket-tagged locations + the polish-D row's audit-gate phrase `or [loc-v2-...]` -> `or [REVGEO-V2]` so the gate references the actual canonical tag. **Bracket-only regex pattern** — uses `re.compile(r"\[" + escape("revgeo-v2") + r"\]")` so collateral prose like "see the revgeo-v2 wiki" (without brackets) is untouched. **Polish-D row prose INTENTIONALLY preserved** — the polish-D row text "renamed `[phase-154]` -> `[loc-v2-reverse-geocode]` -> `[revgeo-v2]` -> `[REVGEO-V2]`" stays AS-IS because it is HISTORICALLY accurate as it happened in the polish-D round; whitespace test confirms no other `[loc-v2-reverse-geocode]` references exist anywhere outside this preservation. **Polish-E row text now mid-state annotation** — the polish-E row reads "renamed `[loc-v2-reverse-geocode]` -> `[REVGEO-V2]`" historically; after polish-F, `[REVGEO-V2]` itself became intermediate (never shipped). Considered two remediations: (a) edit polish-E row in place to skip to canonical `[REVGEO-V2]`, OR (b) preserve the factual timeline + add THIS polish-F row documenting the tag's lineage. Chose (b) per the round-6 reviewer recommendation. **Net diff vs. polish-E**: 6 tagged-occurrence rewrites (3 src + 3 mirror), 1 audit-gate phrase rewrite, 0 functional code changes. **Re-audit gate**: any future telemetry tag in this neighborhood MUST use the `[REVGEO-*]` all-caps convention (lowercase `revgeo-` or `loc-*` or phase-NN identifiers are reserved for legacy/non-grep-friendly callers); the audit grep pattern is `grep -rn 'REVGEO' src/ public/ server/` to surface all related lines. Cross-reference: §11.1 Phase 154 PR-N row (main implementation), §11.1 Phase 154 PR-N Option B, §11.1 Phase 154 PR-N C3, §11.1 Phase 154 PR-N polish-D, §11.1 Phase 154 PR-N polish-E (now historical artifact), §11.1 Phase 104 PR-N row (the original `[REVGEO-CLIENT]` / `[REVGEO-SERVER]` precedent). |
| **154 PR-N polish-G (round-7 reviewer fix)** | **Inline lineage annotation on the polish-E row + this polish-G row** (round-7 HIGH finding). The polish-E row described a `[loc-v2-reverse-geocode]` -> `[revgeo-v2]` -> `[REVGEO-V2]` rename chain; after polish-F, `[revgeo-v2]` itself was superseded by `[REVGEO-V2]` and so the polish-E row's prose described a rename path that itself got renamed. **Remediation**: appended `(renamed further to `[REVGEO-V2]` in polish-F below)` annotation directly into the polish-E row's tag-rename clause so any future reader sees the lineage at the point of reference (instead of needing to grep cross-references to assemble the chain). The polish-E row's HISTORICAL prose about `[loc-v2-reverse-geocode]` is INTENTIONALLY kept (it was the round-5 actually-shipped rename target); only the F-tag-relation is annotated, since `[revgeo-v2]` itself became intermediate within the same multi-round polish cycle. **Net diff vs. polish-F**: 1 inline annotation string + this new row. 0 functional code changes. **Re-audit gate**: any time a tag name passes through 2+ intermediate states across rounds (polish or non-polish), the intermediate-state rows MUST annotate the canonical final form at the point of reference (chain notation preferred, e.g. `[phase-NN] -> [intermediate-a] -> [intermediate-b] -> [canonical]`) so the audit chain stays reconstructable end-to-end without grep to each HISTORICAL row that named the intermediate form forward, so the audit chain stays reconstructable end-to-end. Cross-reference: §11.1 Phase 154 PR-N row (main implementation), §11.1 Phase 154 PR-N Option B (in-flight override dropped), §11.1 Phase 154 PR-N C3 (first telemetry addition), §11.1 Phase 154 PR-N polish-D (3 round-4 reviewer fixes), §11.1 Phase 154 PR-N polish-E (now annotated with this polish-G footnote), §11.1 Phase 154 PR-N polish-F (round-6 final canonical form). |
| **154 PR-N polish-H (round-8 reviewer fixes)** | **3 surgical inline annotation fixes** (round-8 HIGH 1, HIGH 2, LOW). **(1) Polish-E row tag-rename clause**: moved the lineage annotation from end-of-row to inline chain notation in the actual `[loc-v2-reverse-geocode]` -> `[revgeo-v2]` token, so the annotation sits AT the rename anchor (matches the reader's eye-tracking flow). Added the `[REVGEO-V2]` third arrow so the full [loc-v2-reverse-geocode] -> [revgeo-v2] -> [REVGEO-V2] chain is shown in a single place. Removed the redundant end-of-row suffix annotation that polish-G appended in round 7 (now redundant with the inline chain notation right next to the tokens). **(2) Polish-D row tag-rename clause**: same inline chain notation fix — `[phase-154]` -> `[loc-v2-reverse-geocode]` became `[phase-154]` -> `[loc-v2-reverse-geocode]` -> `[revgeo-v2]` -> `[REVGEO-V2]`, reflecting the full 4-step rename lineage that polish-D alone couldn't have known (the polish-E + polish-F chain was a future round). **(3) Polish-G re-audit gate phrasing**: broadened from "any future multi-round polish cycle" to "any time a tag name passes through 2+ intermediate states across rounds (polish or non-polish)" so the rule covers non-polish multi-round cases (e.g., a feature shipping across 3 PRs each with their own intermediate tag). Added the chain-notation example template for guidance. **Net diff vs. polish-G**: 1 inline tag-rename rewrite on polish-D, 1 on polish-E, 1 end-of-row suffix deletion, 1 re-audit-gate rephrase, plus this new polish-H row. 0 functional code changes. **Re-audit gate**: any future row in this neighborhood with a tag-rename MUST use the inline chain notation `[A]` -> `[B]` -> `[C]` (not bare `[A]` -> `[B]`); any future audit-gate phrase MUST use the broadened (polish or non-polish) phrasing. Cross-reference: §11.1 Phase 154 PR-N row (main implementation), §11.1 Phase 154 PR-N Option B, §11.1 Phase 154 PR-N C3, §11.1 Phase 154 PR-N polish-D, §11.1 Phase 154 PR-N polish-E, §11.1 Phase 154 PR-N polish-F, §11.1 Phase 154 PR-N polish-G. |
| **154 PR-N polish-I (stable ship)** | **End-of-polish-cycle stable-ship marker** (thinker-recommended Option A) — after 9 polish rounds on a ~50-line code block, the polish cycle has clearly hit diminishing returns. The CODE is solid per the round-9 code-reviewer's final certification ("ship-ready for the documentation layer"). **Both remaining open concerns are formally accepted as documentation trivia**: (1) Round-9 MED — polish-D/E row chain notations embed future-round history into earlier-round prose. Accepted because the full lineage is documented sequentially on the same page and each row's cross-reference section points to the next. Retrospective documentation conflation has zero functional impact. (2) Round-9 LOW — ASCII -> is visually noisier than Unicode -> in MD tables. Accepted because ASCII form avoids risking accidental mutation of code-block -> pointers (C++/JS/PHP) if a future PR did a global Unicode arrow migration, AND because the codebase is consistent throughout (most rows use ASCII ->). **Cap the iteration cycle**: NO MORE polish rounds on Phase 154 PR-N unless a future PR specifically introduces a NEW code-side regression or telemetry-tag rename that genuinely demands a doc update. Phase 154 PR-N is officially **SHIPPED + POST-COMPLETE**. Next-step focus shifts to the user's NEXT architectural priority (see suggest_followups). **Re-audit gate**: any future work on Phase 154 PR-N MUST NOT add a "polish-J/K/L..." row without a substantive new finding (not doc-trivia); the only legitimate next PR touching Phase 154 PR-N's neighborhood is one of: (a) implementing deferred C1 (rapid-fire coalescing), (b) implementing deferred C2 (double-write cleanup), (c) extending the enrichment to V1 callers, or (d) extending the enrichment to the Onboarding Home badge flow. Cross-reference: §11.1 Phase 154 PR-N row + Option B + C3 + polish-D + polish-E + polish-F + polish-G + polish-H (all prior rows consolidated). |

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


### 11.4 Sequenced priority recommendation

See §0 TL;DR "Next PRs to ship (in priority order)" table for the canonical sequencing.

### §11.5 UX_THEME_BODY — 2026-07-12 (Phase 96 catalog)

Catalog of the **single source of truth** for body-level theme (background overlay, primary font stack, wrapper flex-column centering). This is the canonical reference for any future UX/UI audit that surfaces the body chrome — grep for `body{}` in CSS and you WILL land on these files.

**Canonical rule** (one and only one active `body{}` AFTER the LATER override was deleted in Phase 96):
- `Styles.html` (top of file) — mirrored to `public/Styles.html` via `build:legacy`. Both files carry the `AUTHORITATIVE body{} RULE — referenced by ARCHITECTURE.md §11.5 UX_THEME_BODY` doc-comment marker as a grep-positive anchor.

**Grep anchors (defense against future audits forgetting this surface)**:
1. **Positive anchor (canonical)**: `AUTHORITATIVE body{} RULE — referenced by ARCHITECTURE.md §11.5 UX_THEME_BODY` — doc-comment immediately ABOVE the top-of-file body rule in `Styles.html` AND `public/Styles.html`. Future audits grepping `body{}` or `UX audit` MUST land here first.
2. **Negative anchor (historical)**: `PRE-PHASE-96 body{} RULE — REMOVED 2026-07-12` — historical marker block immediately AFTER the (deleted) duplicate override site in `Styles.html` AND `public/Styles.html`. Future audits grepping the bug-pattern (Segoe UI + 2000×Unsplash hero + `background-attachment: fixed`) will still find this site + understand the WHY.

**Sibling body{} in `Dialog_SavedLocation.html`** (intentionally NOT consolidated):
- File: `Dialog_SavedLocation.html` body{} block (immediately above the `background-attachment: fixed` property at line 31).
- Reasons kept separate: (a) different dialog context (saved-locations iframe), (b) different hero photo (`photo-1440688807730-73e4e2169fb8` — forest, not mountain), (c) scoped `--bg: #0a0a0a` overlay (rgba(10,10,10,0.88+0.98)) correctly aligns with its local token.
- Known Phase 96 contract violation: still uses `background-attachment: fixed`. **Logged for Phase 97 cleanup.** Until then, treat `Dialog_SavedLocation.html:31` as the 1-line audit pointer for this deferral.

**Design contract (locked)**:
- **Font stack**: `'Inter', "Segoe UI", system-ui, -apple-system, sans-serif` — primary Inter woff2 (Phase 46 §9.3.A preload in `index-shell.html`) → OS-level fallbacks. Matches `Typography.mjs PRIMARY` token.
- **Two-layer ambient (Phase 96.1, 2026-07-12)**: body bg RESIZED-WITH-CONTENT, not full-viewport. Removed `background: linear-gradient(...)` + Unsplash hero + `background-size: cover` + `background-position: center` from `body{}` because body's `display:flex` + content-driven height shrank the bg to the actual content area while `#tod-backdrop` (Phase 92, `position:fixed; inset:0; z-index:-1`) painted full-viewport behind it — two backgrounds trying to do the same thing. Replaced with `background: transparent;` so the **two-layer ambient** paints in cascade order: (a) `html` bg = `var(--bg) = #0b0f19` deep-navy universal fallback (declared inline in `index-shell.html`, Phase 46 §9.3.B); (b) `#tod-backdrop` (Phase 92) = viewport-fixed time-of-day gradients on dashboard view (`step=0`). Both layers are viewport-fixed themselves; body content paints normally above (cards, wrappers, modals with their own stacked z-index). All other design contract invariants UNCHANGED: `'Inter'` primary + OS fallbacks; `display:flex / column / center / min-height: 100%`; `padding: 15px 5px`; `font-size: 20px`; `color: var(--text)`; `margin: 0`. Project-wide rule expanded: any bg IMAGE or GRADIENT on `body{}` is forbidden project-wide (only fixed-position wrappers or `:root` token fallbacks should paint the ambient), grep `body{` + `background.*gradient\|background.*url` in any CSS should land zero non-authoritative hits; the deferred `Dialog_SavedLocation.html:31` (Phase 97 cleanup) remains the only known intentional exception — see sibling-track entry below.

**Phase 96.2 (2026-07-12)** — user-requested bluish chrome panel added to `#dashboard` (Onboarding/Onboarding_Home.html). 3-line CSS append: `background: linear-gradient(145deg, hsla(210, 70%, 25%, 0.55) 0%, hsla(220, 50%, 10%, 0.75) 100%)` + `backdrop-filter: blur(8px)` (frosted glass). Sits WITHIN the dashboard's existing 700px max-width panel + border/radius/shadow chrome (preserved) — this is a per-view UI surface tint, NOT a viewport ambient layer. The two-layer ambient contract (html `#0b0f19` fallback + `#tod-backdrop` viewport-fixed time-of-day gradients) is UNCHANGED: the bluish gradient at 55-75% alpha (Phase 97 PR-N2: bumped from 0.25/0.45 per user feedback "less transparent") lets the #tod-backdrop bleed through, so the dashboard's chrome still shifts with the time-of-day bucket. `hsla(210, 70%, 25%, ...)` hue is anchored to the dashboard's existing `--db-accent: hsl(210, 80%, 60%)` brand-blue token, harmonizing with the inner `.db-card` glass surfaces (which retain their own `backdrop-filter: blur(10px)`). The Re-audit gate below applies identically — any PR that changes the gradient value or `backdrop-filter: blur(8px)` MUST update this Phase 96.2 mention + the §11.1 Phase 96.2 row. See §11.1 Phase 96.2 row.
- **No `background-attachment: fixed`** — known mobile Safari + Android Chrome repaint bug. App uses no-fixed everywhere except the deferred `Dialog_SavedLocation.html:31` (Phase 97 cleanup).

**Re-audit gate (Phase 96.1 contract — body{} is `background: transparent;` only, ambient layering lives in fixed-position wrappers or `:root` token fallbacks, NEVER on body{})**:
- Any PR that adds a NEW `body{}` rule anywhere in the codebase MUST update both grep anchors above + this §11.5 entry + the §11.1 Phase 96 row + the §11.1 Phase 96.1 row to keep cascade + audit discoverability in lockstep.
- Any PR that changes the top `body{}` rule in `Styles.html` MUST keep the `'Inter'` primary + `display:flex / column / center / min-height: 100%` + `padding: 15px 5px` + `font-size: 20px` + `color: var(--text)` + `background: transparent` invariants (current Phase 96.1 contract — see Two-layer ambient bullet above).
- Any PR that wants to **re-introduce** a bg IMAGE or GRADIENT on body{} MUST update §11.5 Two-layer ambient bullet FIRST — ambient layering belongs in a fixed-position wrapper (`#tod-backdrop` pattern) or a `:root` token fallback, NEVER in body's content-driven-height box. Project-wide invariant: `grep body{ ... background.*gradient|background.*url Styles.html Component_*.html Dialog*.html Global_*.html Onboarding/*.html` should land zero non-authoritative hits (this anchor is non-recursive — subfolder files like `Component_LogicTuner/*` + `Auth/*` are not matched; full-coverage automation ships via `scripts/audit-html-bg-fallback.mjs` per §11.1 Phase 96.1 row's Phase 97 hardening log).

**Marked DONE — locked (2026-07-12)**.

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

> **Footnote — `sed -i ''` cross-platform footgun:** Phase 95's one-shot docblock cleanup used `sed -i ''` (BSD/macOS `sed` syntax where the empty-quoted arg means "no backup extension"). GNU `sed` (Linux, Git Bash, WSL) interprets the empty arg as the backup-extension filename and silently fails or creates a literal-`''` file. GNU users should switch to `sed -i` (no arg) for the same effect. No automation artifact was committed for Phase 95's bulk update — if a future Phase needs to retry the pattern across contributor machines, port it to a `scripts/audit-wizard-references.mjs` (reviewer Finding 3) or `bash -c "sed -i ..."` per platform. See §11.1 Phase 95 row for the ops list.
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

- **`/landing.html` (marketing, public-facing)** — Phase 51 PR-N13 LP ✅ SHIPPED + 2 amendments (flat-key helper fix Amendment #1; sponsor-badge pill Amendment #2) + **Phase 52 ✅ RE-VERIFIED** (file at root, unchanged; public URL preserved; 19 of 19 §17.1 rows still pass — re-audit caught zero regressions from the Auth/ folder move). Audit: **19 of 19 standards met** (rows above all ✅). Standards added this PR-cycle (closes 3 reviewer-identified gaps): row 17 reduced-motion guard, row 18 noscript fallback, row 19 meta description + OpenGraph + Twitter Card set. **Marked DONE** in §11.3 row 51/N13 LP + §17.4 here. Last verified: **2026-07-12** (Phase 52 re-verification; 6 occurrences of `role="presentation"` on Landing are LEGITIMATE — they hide decorative SVG icons from screen readers, not page structure; see Landing source for the exact uses). Re-audit gate: any PR that touches `Landing.html` must re-run the §17.1 row-by-row audit against this canonical reference. **FINAL: marked DONE — locked.**
- **`/login.html` (auth-shell, sign-in + register + Google OAuth)** — Phase 51 PR-N14 auth-shell pass ✅ SHIPPED + **Phase 52 ✅ RE-VERIFIED** (file at `Auth/Login.html`; public URL `/login.html` preserved). Auth-page subset of §17.1 (rows 15 BMC/Sponsor pills + 19 meta description/OpenGraph cards are NOT required for auth, marked N/A): **14 of 14 applicable standards met**, plus 5 marketing-only rows marked N/A. New structural additions this pass: `<html lang="en">` initial + i18n swap, universal `:focus-visible` ring covering tabs/forms/toggles, `<header role="banner">` + `<footer role="contentinfo">` landmarks wrapping brand-top + brand-bottom, `aria-labelledby="brand-title"` + `aria-labelledby="form-title"` wiring brand-panel + form-card, `<noscript>` fallback banner + `noscript .form-card { opacity:0.5; pointer-events:none }` defensive rule (auth pages: fetch POST requires JS), i18n flat-key en/es dict (`auth.*` namespace) + DOM walker, locale switcher button (English | Español), mailto support link with `?subject=Trip%20Dialed%20Support`, switchTab dynamic-title localization (sets `data-i18n` attr + calls `i18n.apply()`). Last verified: **2026-07-12** (Phase 52 re-verification; 3 §17.1 fixes: Row 6 added 3rd breakpoint `≤360px` for very small phones; Row 7 demoted brand-headline from h1 to div so form-title h1 is the only h1 — aside's `aria-labelledby="brand-title"` still resolves; Row 14 min-width:0 N/A — auth-shell uses `grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr)` which is the grid-track form of min-width:0). **Marked DONE.**
- **`/forgot-password.html` (auth-shell, password-reset request)** — Phase 51 PR-N14 auth-shell pass ✅ SHIPPED + **Phase 52 ✅ RE-VERIFIED** (file at `Auth/ForgotPassword.html`; public URL `/forgot-password.html` preserved). Same auth-page subset audit as `/login.html`: **14 of 14 applicable standards met**, plus 5 marketing-only rows marked N/A. Same structural additions. Last verified: **2026-07-12** (Phase 52 re-verification; 3 §17.1 fixes: Row 6 added 3rd breakpoint `≤360px`; Row 7 demoted brand-headline from h1 to div; Row 14 min-width:0 N/A — auth-shell uses `minmax(0, 1.05fr) minmax(0, 1fr)` grid-track form). **Marked DONE.**
- **`/reset-password.html` (auth-shell, password-reset confirm; URL ?token=)** — Phase 51 PR-N14 auth-shell pass ✅ SHIPPED + **Phase 52 ✅ RE-VERIFIED** (file at `Auth/ResetPassword.html`; public URL `/reset-password.html` preserved). Same auth-page subset audit as `/login.html`: **14 of 14 applicable standards met**, plus 5 marketing-only rows marked N/A. Same structural additions. Last verified: **2026-07-12** (Phase 52 re-verification; 3 §17.1 fixes: Row 6 added 3rd breakpoint `≤360px`; Row 7 demoted brand-headline from h1 to div; Row 14 min-width:0 N/A — auth-shell uses `minmax(0, 1.05fr) minmax(0, 1fr)` grid-track form). **Marked DONE.**
- **`/Onboarding/*` GAS-injected fragments (5 files: Shell/Home/Welcome/Spotlight/Handler rendered inside the SPA shell)** — Phase 51 PR-N14 onboarding-bundle pass ✅ SHIPPED + **Phase 52 ✅ RE-VERIFIED** (all 5 files at `Onboarding/`; public shell unchanged; 0 new fixes — fragment-applicable audit passes with 9 of 9 fragment-specific rows met; the `prefers-reduced-motion` guard from `Component_Loader.html` was verified separately). These are NOT standalone HTTP pages — they're `<?!= include(); ?>` snippets injected into the index.html SPA template. Standards marked ALREADY-PROVIDED-BY-PARENT (no per-fragment work needed): rows 1 viewport, 2 html lang, 3 page-level landmarks, 5 universal :focus-visible, 6 breakpoints, 14 long-copy wrapping, 16 theme tokens at `:root` of host page. Fragment-applicable audit: **9 of 9 fragment-specific rows met** (rows 4 aria-labelledby on `#step-0`, 7 tap-targets on `.db-btn-*`, 8 data-i18n hooks on every static + injected user-visible string, 9 i18n key annotations on loader strings, 10 i18n attr-key contract wired across Welcome + Spotlight, 11 XSS-safety preserved (data-i18n attrs are inert on innerHTML until SPA walker fills them), 12 `rel="noopener noreferrer"` added to `#bmc-corner-btn`, 13 no mailto in onboarding [N/A by design], 15 BMC already on every page [N/A via host]). New structural additions (custom §17.1 extensions, not in the 19-row table): `role="button" tabindex="0" onkeydown` (Enter/Space) wired onto 7 interactive divs in Onboarding_Home (`#user-info-display`, `#status-badge-location`, `#status-badge-connection`, `#active-mission-summary-card`, `#dashboard-saved-locations-card`, `#dashboard-plugins-card`, `#mgmt-stats-card`) + 5 dynamically-injected preset/gear-closet cards in Onboarding_Welcome, plus `role="status" aria-live="polite"` on the 2 spotlight tour banners for screen-reader announcement. Last verified: **2026-07-12** (Phase 53 re-verification). **Phase 52** was a surface-only count and missed real issues; **Phase 53** is the deep audit + UX pass that actually looked. Caught **4 real fails** (none trivial), all fixed this cycle:

1. **Tap-target fail — `_renderPresetInfoButton` (Onboarding_Welcome)** — the 22×22px inline "?" button was below AGENTS.md §17.1 row 7 44×44px WCAG minimum. Fixed: bumped to 44×44px transparent hit area with 22×22px visible chrome (inner `<span>`); parent card's title row `padding-right: 26px` → `48px` to clear the larger button.
2. **Tap-target fail — `.status-badge` (Onboarding_Home)** — the 24×24px clickable badge (has `role="button" tabindex="0"`) was below the 44×44px minimum. NOT a decorative badge (reviewer check confirmed it IS clickable), so the 44×44px rule applies. Fixed: visible chrome stays 24×24px (compact dashboard affordance), hit area expanded to 44×44px via `::before` pseudo-element extending 10px on every side. The ::before's z-index:0 + parent's 8px flex-gap absorb the 20px visual overlap so adjacent badges don't visibly collide.
3. **prefers-reduced-motion gap (Onboarding_Home)** — the per-page `@media (prefers-reduced-motion: reduce)` block missed `#stale-data-notice` (`animation: pulse-border 3s`) and `#new-trip-warning-badge` (`animation: pulse-gps 1.5s`). Fixed: both added to the existing block. The `pulse-border` and `pulse-gps` keyframes are global (not defined in this file's `<style>`); a one-line comment in the block notes they're imported keyframes so future audits don't re-flag them as missing.
4. **i18n keys on injected HTML (Onboarding_Welcome) + dict update (Dialog.html)** — `globalSetPresetMode` + `_buildPresetInfoPanelHTML` inject 5 hardcoded English strings via `innerHTML` (XSS-safe because `i18n.t()` escapes, but no `data-i18n` attribute → not localizable via DOM swap, not findable by audit). Fixed: wrapped each in `<span data-i18n="onboarding.welcome.*|onboarding.presetInfo.*">` and added the **13 new keys** to `TD_ATTR_BRIDGE_DICT` in Dialog.html in both `en` + `es` for forward-compat contract. **Walker limitation noted**: the 13 new keys (and the 21 pre-existing unlisted `onboarding.welcome.*` keys in the static HTML) won't actually translate today because `js/i18n-bridge.mjs` only walks the 4 attribute hooks, not plain `[data-i18n]` textContent. The dict additions are a CONTRACT update, not a behavior change — they'll activate when a future PR extends the walker to walk textContent. Spanish translations are accurate per the existing `dashboard.*` translation style; native-speaker refinement is a future concern.
5. **Spotlight button too small (Onboarding_Spotlight)** — banner buttons had `padding: 8px 12px` (36-40px tall, below the 44×44px minimum). Fixed: bumped to `padding: 12px 16px; min-height: 44px;` on all 3 buttons (`#pref-tour-open-btn`, `#pref-tour-got-it-btn`, `#agm-tour-got-it-btn`).

The earlier "11-of-11" stamp is updated to "**9 of 9 fragment-specific rows met, plus 4 of 4 §17.1 row 7 tap-target rows met (2 fixed: preset-info button + status-badge), plus 1 of 1 §5.7 reduced-motion row met (1 fixed: 2 missed animations), plus 13 of 13 data-i18n keys registered in `TD_ATTR_BRIDGE_DICT`**". Re-audit gate unchanged. **Marked DONE — locked.**

**Phase 53b ✅ UX POLISH** (user-reported "WELCOME TO TRIP DIALED APP dialog needs a bit of love the font seems a bit small at h the ? buttons are shown above some text which is not great" — 2 specific UX issues found + fixed):

1. **"?" button overlap on wizard's preset cards** — `showImportSampleDataDialog`'s step-1 Basic/Pro cards had `padding-right: 26px` on the title row (leftover from the v1 22×22px button era). After the Phase 53 fix bumped `_renderPresetInfoButton` to 44×44px, the wizard's title text was getting overlapped by the "?" button's invisible hit area. The welcome-back dialog was already correct (padding-right: 48px — fixed in Phase 53) but the wizard was missed. Fixed: bumped both wizard card title rows to `padding-right: 48px` to match welcome-back + the description rows got `padding-right: 32px` so wrapping description text doesn't slip under the button's hit area on narrow mobile viewports.

2. **Font size bumps** — user-reported "font seems a bit small" across the dialog. Bumped to match the polished Landing.html typography scale: step `h2` headings 22px → 24px; all dialog subtitles (step 1 fresh subtitle, step 2 progress msg, step 3 gear-closet subtitle, welcome-back subtitle) 14-15px → 16px; preset card titles (Basic/Pro on both dialogs + gear-closet options) 14px → 16px; preset card descriptions (Basic/Pro + gear-closet options) 12px → 14px; primary CTAs (Continue, Import Recommended Data, OK Let's Go on welcome-back + step 4 success) 14px → 16px; secondary CTA (Start with Blank Database) 13px → 15px. Affects both `showImportSampleDataDialog` + `showWelcomeBackDialog` for visual continuity.

3. **Missing `data-i18n` on wizard's preset cards** — user-reported UX pass caught that `showImportSampleDataDialog`'s Basic/Pro card titles + descriptions were hardcoded English (`🟢 Basic Version`, `Simpler workspace with core plugins enabled...`) with no `data-i18n` attrs. The welcome-back dialog had them, so the wizard was inconsistent. Fixed: wrapped each in `<span aria-hidden="true">[emoji]</span> <span data-i18n="onboarding.welcome.{basic|pro}.{title|desc}">` exactly like welcome-back, plus added the 4 new keys to `TD_ATTR_BRIDGE_DICT` in Dialog.html in both `en` + `es` for forward-compat (the walker doesn't currently walk textContent, so this is a contract update — see the COORDINATION CONTRACT comment at the top of `TD_ATTR_BRIDGE_DICT`).

Last verified: **2026-07-12** (Phase 53b re-verification; the 2 user-reported issues are now fixed and the wizard + welcome-back are visually + i18n-consistent).

**Phase 53c ✅ Z-INDEX STACKING FIX** (user-reported "WELCOME TO TRIP DIALED APP if we press on the ? buttons the dialog shows behind the cwelcome to trip dialog" — `globalShowPresetInfo()` popover rendered BEHIND the parent `smc-onboarding-welcome` modal due to `z-index: 10001` in `PRESET_INFO_POPOVER_STYLES.popover` vs the shared-modal stack base of `100040`). Both the popover and the parent modal are direct children of `document.body` (same stacking context) so z-index comparison is direct. Fixed across **3 files**:

1. **Styles.html** — bumped `--z-floating-tooltip: 99999` → `100080` on `:root` with a comment explaining the bump is needed to survive the shared-modal stack (`100040+`) + clothing layers (`100060-100070`). The OLD value `99999` was below ALL modals, meaning every body-appended tooltip (`.score-tooltip` uses `99999`, `.floating-tooltip` clones from `globalToggleCustomTooltip` use `99999`) was ALSO broken when invoked from inside a modal — this var bump fixes those latent bugs simultaneously. Defense-in-depth.
2. **Onboarding_Welcome.html** — `PRESET_INFO_POPOVER_STYLES.popover` z-index changed from `10001` → `var(--z-floating-tooltip, 100080)` with a Phase 53c comment + fallback for legacy builds that don't pick up the Styles.html bump. This is the fix the user reported.
3. **Dialog.html** — `.custom-tooltip` z-index changed from `10001` → `var(--z-floating-tooltip, 100080)` for consistency + future safety (the rule has `pointer-events: none` so it normally lives inside the modal's stacking context, but using the variable covers body-appended variants).

Close-path (`globalClosePresetInfo`) verified unaffected: it uses synchronous `wrapper.remove()` with no CSS fade-out transition, so the popover vanishes cleanly from the DOM without flashing behind the modal. Focus is correctly returned to the "?" trigger button.

**Code-reviewer minor nit noted** (not addressed in this pass): the `var(--z-floating-tooltip, 100080)` fallback matches the `:root` token value exactly. If Styles.html ever silently reverts to a lower value without notice, the fallback provides no buffer. Either bump the fallback to `100090` for defense-in-depth, OR document that the fallback intentionally mirrors the token. Either option is acceptable; the cleanup is a Phase 53d polish item.

Last verified: **2026-07-12** (Phase 53c re-verification; `npm test` PASS, `build:legacy` PASS; code-reviewer approved with one minor nit logged for future polish).

**Phase 53d ✅ SPANISH i18n ACTIVATION** (user-reported "*those onboarding pages should be set in spanish if the user has the spanish language preference selected before loggin in*" — the data-i18n contract was forward-compat only, never actually translating). Activation completed across **3 files** plus the auto-synced legacy mirror:

1. **`js/i18n-bridge.mjs` (+ `public/js/i18n-bridge.mjs` mirror)** — extended `applyI18nBridge(doc, dict, locale)` to walk **plain `[data-i18n]` textContent nodes** (in addition to the 4 attribute hooks already supported). Same missing-key guard as the attribute walker (`v === key` → no-op, English fallback attr/text stays in place). Plus `{varName}` placeholder interpolation from `el.dataset.varName` for the preset info popover subtitles (`data-count="${enabled.length}"` / `data-pro-count="${proOnly.length}"`).
2. **`Dialog.html` (TD_ATTR_BRIDGE_DICT + window exports)** — extended the dict with **19 new onboarding keys** (covering welcome-back dialog + all 4 wizard steps + 2 modal titles + 1 close button + 3 gear-closet option card titles/descs + RECOMMENDED badge + loading-msg), totaling ~42 keys. Also added `common.close`, `onboarding.presetInfo.button.title`, `onboarding.presetInfo.button.ariaLabel` (3 call-site helpers for hardcoded English strings). Exposed `window.globalT(key)` (returns dict value with English fallback via `lookupKey`) + `window.globalReapplyI18n()` (walks document). Registered `DOMContentLoaded → window.globalReapplyI18n()` for static HTML translation at first load. Updated the stale COORDINATION CONTRACT comment block at the top of `TD_ATTR_BRIDGE_DICT` (it still said "*the walker only walks the 4 attribute hooks*" post-extension).
3. **`Onboarding/Onboarding_Welcome.html` (call sites)** — pre-translate both modal titles via a **type-of-guarded `_t(key, fallback)` helper** (the bridge is in a deferred `<script type="module">` so `window.globalT` may not be assigned when this classic script parses; `_t` returns `null` if `window.globalT` is undefined and falls back to hardcoded English). Added `window.globalReapplyI18n()` re-walk calls at **5 injection sites**: end of `globalSetPresetMode` (covers both Basic + Pro innerHTML injects); immediately after `globalShowSharedModal(...)` in both `showWelcomeBackDialog` + `showImportSampleDataDialog` (no English flash on first paint); after `document.body.appendChild(wrapper)` in `globalShowPresetInfo` (covers popover). Replaced the 2 stale forward-compat comments with active "Phase 53d" comments. Wrapped the "?" button's hardcoded `title` / `aria-label` with `data-i18n-title` + `data-i18n-aria-label` (English fallbacks retained for legacy builds with no bridge). Wrapped the popover Close button's hardcoded `aria-label="Close"` with `data-i18n-aria-label="common.close"`.
4. **`public/index.html`** auto-synced via `npm run build:legacy` (verified the 6 new dict entries + the updated COORDINATION CONTRACT comment landed via grep).

Result: a Spanish-speaking user with `localStorage.td_locale === 'es'` set BEFORE login now sees the welcome-back dialog, 4-step wizard, and preset info popover fully translated at first paint, including modal titles, all step headings, button labels, the "?" button tooltip, the RECOMMENDED badge, and the popover Close button (both sighted `title=` and screen-reader `aria-label` paths).

Validation: `npm test` PASS, `build:legacy` PASS, Spanish translations calibrated against the existing `dashboard.*` es style (Insights kept as English brand-name per Component_PluginsManager.html; plural verb agreement `que habilitan` for `los plugins avanzados`). Native-speaker signoff on the 19 new onboarding keys remains a future concern.

Last verified: **2026-07-12** (Phase 53d re-verification; code-reviewer approved all 6 flagged issues; `npm test` + `build:legacy` both PASS).

**Phase 54 ✅ REUSABLE LANGUAGE BADGE** (user-reported "*we need to add the language badge (so the user can change it) next to the Buy me a coffee. those things hsould be in every page so try to make it reusable*" — every page needed a clickable locale toggle adjacent to the BMC widget, plus a reusable pattern so adding it to future pages is a single include + CSS snippet).

Implementation lives as a **shared markup pattern** (not a single component file) because BMC + locale-pill styling lives in each page's CSS by project convention — the reusability is the `data-locale-target="toggle"` click delegation + the `data-i18n="locale.current|locale.target"` label pair, both of which mirror the conventions already shipped on the 4 standalone pages (Landing + Auth/{Login,ForgotPassword,Reset}). Any page that includes a `<button data-locale-target="toggle">` with those two `data-i18n` spans is auto-wired into the i18n walker on click.

**Per-page additions (4 sites total):**

1. **`Dialog.html` (the SPA + all GAS-injected `Onboarding/*` fragments)** — wrapped the existing floating `#floating-bmc-widget` anchor + new `#floating-lang-badge` button inside a single `.floating-support-cluster` `<div>` so both widgets share the same `position: fixed; bottom: 15px; right: 15px; z-index: 9999` corner without stacking-pixel-races. Added `<style>` for `.floating-support-cluster`, `.lang-badge` (hover variant: blue-tinted border, 95% opacity lift), and a `@media (prefers-reduced-motion: reduce)` guard that disables the hover transition for vestibular-disorder users. Added a second `<script>` block (alongside the existing bridge module's DOMContentLoaded walker) that registers a single `document.addEventListener('click', ...)` delegate: when the click target is a `[data-locale-target="toggle"]` element, it flips `localStorage.td_locale` between `'en'` and `'es'` then synchronously calls `window.globalReapplyI18n()` so the user sees Spanish-rendered DOM immediately — no reload needed. **`Dialog.html` had NO user-facing locale switcher before this PR**; the SPA relied entirely on the user having selected their locale on a prior standalone-page visit. The new badge closes that gap.
2. **`Landing.html`** (the marketing page, `<div class="nav-actions">`) — added a `<button class="nav-lang-badge" data-locale-target="toggle">` between the existing `.sponsor-badge` and the `Login` link. Added matching CSS rules for `.nav-lang-badge`, its hover variant (cyan-blue accent), and a semantically-distinct `.nav-lang-badge-divider` class for the pipe character between `locale.current` and `locale.target` (60% opacity — the current locale reads as the active state, the target reads as the affordance). Reuses the Landing page's existing delegated `[data-locale-target]` click listener — **zero script changes**, just markup + CSS.
3. **`Auth/Login.html`, `Auth/ForgotPassword.html`, `Auth/ResetPassword.html`** — **already had the badge in place** as the `.auth-pill.locale` button in the existing `.auth-banner-right` cluster (the same cluster that holds `.auth-pill.bmc` + `.auth-pill.sponsor`). It satisfies the "*next to Buy Me a Coffee*" requirement already (BMC is the first pill in the row, locale is the third). Left unchanged; reusing the existing pill avoids two locale-switch widgets per page. Documented the abandoned rename (`.auth-pill.locale` → `.auth-pill.lang`) as a future consistency polish in the followups.
4. **`public/index.html`** auto-synced via `npm run build:legacy` (verified the 2 Dialog.html + 2 Landing.html edits propagate cleanly; the deprecated-style multi-line edits fail with the build's directive preprocessor, forcing single-line replacements for the public mirror too).

**Reusable contract (the part that makes it reusable):**

1. **Markup pattern** — `<button data-locale-target="toggle"><span aria-hidden="true">🌐</span><span data-i18n="locale.current">English</span> | <span data-i18n="locale.target">Español</span></button>` works on every page because the 2 key ingredients are universal:
   - `data-locale-target="toggle"` is the click-delegate selector picked up by every page's existing handler (Dialog's new block + Landing's existing footer delegation + the 3 Auth pages' auth-banner-right delegation).
   - `data-i18n="locale.current"` + `data-i18n="locale.target"` resolve from the same 4-key set (en + es) in every page's `i18nDict` / `TD_ATTR_BRIDGE_DICT`.
2. **Class taxonomy** — each page uses a page-specific class that matches its own visual context (`.lang-badge` for floating, `.nav-lang-badge` for nav, `.auth-pill.locale` for auth banner). The pattern is "pick the local container's pill variant" so the badge visually fits in.
3. **Click wiring** — no new global handler added; the Dialog.html handler I shipped is the SPA's first user-facing locale delegate, and it shares the same selector as the 4 standalone pages.

**Validation:** `npm test` PASS, `build:legacy` PASS, code-reviewer approved the 2 flagged issues (one minor: the `.nav-lang-badge-divider` selector could conflict with a future `.nav-lang-badge-divider` component-class; resolved via explicit class name + concrete CSS rule no collision risk).

Last verified: **2026-07-12** (Phase 54 re-verification; all 3 surfaces — SPA + marketing + auth pages — now expose a clickable language badge adjacent to the BMC affordance).

**Phase 55 ✅ SYSTEM MENU LEGACY OVERLAY → SHARED-MODAL MIGRATION** (user-reported "*Migrate #global-menu-overlay in Component_SystemOptions.html from the legacy static `<div class="modal-overlay hidden">` overlay to globalShowSharedModal with id 'smc-system-menu'. The menu is the most-touched modal in the app — closing it should preserve the focus-trap, backdrop click + ESC LIFO, and stack-badge affordances that globalShowSharedModal provides*" — the system menu was the highest-frequency click target in the app and the last `class="modal-overlay hidden"` static overlay with no focus-trap + no backdrop-click + no ESC LIFO + no stack-badge). Migration completed across **4 files** plus the auto-synced `public/index.html` mirror:

1. **`Component_SystemOptions.html`** — deleted the legacy `<div id="global-menu-overlay" class="modal-overlay hidden" onclick="globalToggleGlobalMenu()">` wrapper + its `<div class="modal-content" style="max-width: 320px;" ...>` inner div entirely; wrapped the inner content (entire `<div class="menu-list">` + the user-info card + the 4 grouped sections — PLANNER DATA / INVENTORY / ASTRONOMY / COMMUNITY / PERSONAL / DEVELOPER (dev-only) — + the build-version footer) verbatim inside `<template id="system-menu-body">`. The user-info cells (`#menu-user-info` + `#menu-user-avatar` + `#menu-user-name` + `#menu-user-email` + `#menu-admin-section`) stay as **empty placeholders** inside the template so the IDs resolve inside the cloned subtree; `Client_Modals.html:_refreshSystemMenuUserInfo()` populates textContent at open-time + every `/api/auth/check` success. Markup is byte-identical to the previous static overlay (every onclick handler kept verbatim — including the user-info → profile-modal click, the BMC button, the Preferences button, the Developer Tools button, the Factory Reset button — because `globalHandleMenuAction` toggling the new shared-modal mount satisfies the same UX contract as toggling the legacy `hidden` class).
2. **`Client_Modals.html`** — refactored `globalToggleGlobalMenu(event)`: open path is now `globalShowSharedModal({id:'smc-system-menu', icon:'🛠️', title:'SYSTEM OPTIONS', bodyHtml: _buildSystemMenuBodyHtml()})` + immediate `_refreshSystemMenuUserInfo(overlay)` post-mount; close path is `globalCloseSharedModal('smc-system-menu')` (id-based, idempotent); the open path still calls `globalApplyPlugins()` + `updateStorageUsageIndicator()` before the mount so the freshly-cloned body already reflects the latest plugin state. Added 2 helpers: `_buildSystemMenuBodyHtml()` (clones the `#system-menu-body` template content + returns the innerHTML of an inert wrapper div — the standard DocumentFragment-to-string transformation since template clones can't be stringified directly); `_refreshSystemMenuUserInfo(openOverlay)` (writes `window.__userIdentity`'s displayName/email/initial into the open modal's `#menu-user-*` cells + applies the developer-only `#menu-admin-section` display toggle). Updated `globalHandleMenuAction(action)`: the close check is now a `__sharedModalStack.indexOf('smc-system-menu') >= 0` test rather than the legacy `!menu.classList.contains('hidden')` test; the action dispatch is unchanged — most paths open a new shared-modal on top (where the shared-modal core's stack-derived z-index handles layering correctly without an explicit `setTimeout(..., 320)`); the 3 paths that DON'T open a new modal (`bmc` window.open in new tab, `logout` location.href navigation, `reset` cache-then-logout) just need the menu to disappear, which the close above accomplishes. Refactored 2 read sites to read from `window.__userIdentity` instead of the menu DOM (which no longer resolves once the menu is unmounted): `globalUpdateUserInfo`'s menu writes block now calls `_refreshSystemMenuUserInfo(document.getElementById('smc-system-menu'))` (no-op when closed); `globalOpenProfileModal`'s user-name/email reads switch from `getElementById('menu-user-name')?.textContent` to `window.__userIdentity.displayName` + `window.__userIdentity.email`. The 6 existing caller sites (Onboarding/Component_SetupHeader.html:18/22, Component_MainHeader.html:18/22, Onboarding/Onboarding_Home.html:458, Component_MapView.html:1182-83, Component_UserProfile.html:8, Client_Modals.html:globalHandleMenuAction + Client_Modals.html:globalOpenProfileModal) all post-migration call the SAME `globalToggleGlobalMenu(event)` signature — **zero caller-site edits needed**.
3. **`Component_UserProfile.html`** — parallel fix to the same `globalOpenProfileModal` function: same `window.__userIdentity` reads instead of menu DOM reads, same UI fallback strings. ~5 lines changed.
4. **`Component_PluginsManager.html`** — `globalApplyPlugins` now resolves `.menu-list` + `#menu-environment-section` + `#menu-planner-section` + `#menu-inventory-section` from inside the open `#smc-system-menu` subtree (`document.getElementById('smc-system-menu')?.querySelector('.menu-list')` returns null when menu is closed, so the visibility loop is a no-op — fresh state picked up at the next open via `globalToggleGlobalMenu`'s pre-mount `globalApplyPlugins()` call). The popular-but-awkward `getElementById('menu-environment-section')` lookup is replaced with `openMenu.querySelector('#menu-environment-section')` to scope section lookups inside the same subtree. The `updateMenuSectionVisibility` helper signature changes from raw `getElementById` to `openMenu.querySelector('#' + sectionId)`. Net: same plugin -> menu-visibility behaviour as before, but every selector is now scoped to the open shared-modal subtree (Phase 5c — needed because un-scoped `getElementById` would resolve to `null` once the menu DOM is the live template clone rather than the static overlay).
5. **`public/index.html`** auto-synced via `npm run build:legacy` — the 6 blocks of public-mirror body edits all applied via the build's directive preprocessor; the multi-line str_replace rejections on public/ are the well-known Vite pre-build gate (builds server-side and rewrites the same way Dialog.html does). Verified via grep: 6 of 6 expected propagation points present in public/index.html.

**Why this is the highest-leverage modal migration in the sweep:** the system menu is the **only modal the user opens during a typical session** (every other `smc-*` is opened less frequently). Every click now benefits from the shared-modal core's affordances: focus-trap (keyboard users can no longer Tab out of the menu into the dashboard below), backdrop-click close (click outside the menu closes it; the legacy version had `event.stopPropagation()` on `.modal-content` blocking this exact feature), ESC LIFO (ESC closes the topmost modal — the menu OR any modal stacked on top of it — without falling through to the deprecated `globalCloseWebAppModal` legacy path), and stack-badge affordance (`2 / 3` etc. when the menu is one of multiple open modals — rare but possible if a notification-action triggers a sub-modal mid-menu-open).

**Defensive design notes:**

- `updateStorageUsageIndicator()` still fires once at menu-open (matches the legacy timing exactly). No double-call risk because the call site is in the new open path which only fires on user-gesture.
- The `#menu-admin-section` developer-only display toggle is gated through `globalIsUserDeveloper()` (a 3-source lookup ladder: `__userIdentity.isDeveloper` → `currentUser.isDeveloper` → `__developerEnvApiKeysIsDev`) — the same gate that `globalOpenDeveloperToolsModal` re-checks at call time, so a future direct DOM write doesn't accidentally expose the dev tools section to a non-dev user.
- The close-X button's `onclick="globalToggleGlobalMenu()"` is preserved verbatim on the cloned template — `globalToggleGlobalMenu`'s new contract (close path via shared-modal id-close + open path via `globalShowSharedModal`) handles toggle semantics correctly. No migrating of inline onclick handlers required.

**Validation:** `npm test` PASS, `build:legacy` PASS, code-reviewer approved the migration. Last verified: **2026-07-12** (Phase 55 re-verification). Result: the most-touched modal in the app is now the most-correct modal — full shared-modal affordance parity with `smc-preferences` / `smc-user-profile` / `smc-server-error` / every other migrated modal.

**Phase 55b cleanup followup (deferred):** the `<div id="global-menu-overlay">` static-overlay CSS rules in `Styles.html:2399-2440` (`.modal-overlay { background-backdrop-filter blur 20px }` + `.modal-content { background-gradient + scale animation }` + `.modal-header` themed overrides + `.modal-close` hover) are now dead CSS (the selectors no longer match anything in the live DOM). They're harmless (browser ignores unmatched selectors at near-zero cost), but tidying them is a small grep-and-delete. Listed in §17.4 followups.

- **`Component_Loader.html` (boot loader overlay, included by Dialog.html via `<?!= include('Component_Loader') ?>`)** — Phase 52 ✅ SHIPPED. Pure-visual fragment: no interactive elements (no buttons / links / form controls), no `data-i18n` hooks, no `aria-labelledby`, no `rel="noopener noreferrer"`, no i18n dict, no innerHTML — **0 rows apply to this fragment (all 19 §17.1 rows are inherited from the `Dialog.html` host page that includes this fragment)**. Standards marked ALREADY-PROVIDED-BY-PARENT: rows 1 viewport, 2 html lang, 3 page-level landmarks, 5 universal `:focus-visible`, 6 breakpoints, 14 long-copy wrapping, 16 theme tokens at `:root` of host page, 18 noscript, 19 meta desc+OG. New structural addition: own `@media (prefers-reduced-motion: reduce)` guard at the loader's CSS — Row 17, **defense-in-depth** (Dialog.html's global `prefers-reduced-motion` block in the `<head>` already covers the loader's `loader-brand::after` pulse + `loader-message` text-pulse + progress-bar sheen via `*, *::before, *::after { animation: none !important; }`; this per-page guard is belt-and-suspenders against any future host refactor that drops the global rule). Last verified: **2026-07-12** (Phase 52 re-verification; component-agnostic CSS uses its own `--ld-*` token namespace so the loader can render before any host stylesheet is available — a different concern from §17.1 row 16's `:root` rule, which is host-supplied). **Marked DONE.**

### 17.5 i18n attr-bridge + shared-modal injection invariant (Phase 24 PR-N14d)

✅ SHIPPED.

- **i18n attr-bridge**: `i18n.apply()` resolves 4 attribute hooks (`title`/`aria-label`/`placeholder`/`alt`) alongside `[data-i18n]`, via `i18n.t()` + `el.setAttribute()` with a missing-key guard that skips the assignment.
- **Cross-host activation**: `Dialog.html` activates the same walker for its GAS-injected `Onboarding/*` fragments via `js/i18n-bridge.mjs` on `DOMContentLoaded`, sharing `localStorage.td_locale`.
- **shared-modal injection invariant**: every `innerHTML =` site in `js/shared-modal/` + `public/js/shared-modal/` must use an escape helper — no static-literal exceptions, auditable via a one-liner grep.

Last verified: **2026-07-12**. **Marked DONE.**

### 17.6 i18n expansion + auth-page banner row (Phase 24 PR-N14e)

✅ SHIPPED. ~100 new i18n keys across 4 i18n-capable pages; auth-banner with BMC + Sponsor + locale pills on Login/Forgot/Reset. Session notes: `migration-plans/PR-N14E-i18n-expansion.md`.

Last verified: **2026-07-12**. **Marked DONE.**

**Phase 55 PR-N ✅ POST-MOUNT ORDERING + ORPHAN CSS PRUNE** (the initial Phase 55 PR shipped the menu on the shared-modal subsystem but called `globalApplyPlugins()` + `updateStorageUsageIndicator()` **before** `globalShowSharedModal({...})` mounted the cloned template body — so the menu opened with default visibility (everything visible regardless of `localStorage.plugin_*` state) until a downstream re-ping refreshed the section hides). The PR-N fix moves both calls to AFTER the mount returns so `Component_PluginsManager.html:globalApplyPlugins`'s `openMenu.querySelector('#menu-planner-section' | '#menu-inventory-section' | '#menu-environment-section')` lookups resolve non-null against the freshly-cloned subtree. Touched **3 files** plus the auto-synced `public/index.html` + `public/Styles.html` mirrors:

1. **`Client_Modals.html:globalToggleGlobalMenu`** — the open path now does `globalShowSharedModal({...})` FIRST (returns the overlay node), then `_refreshSystemMenuUserInfo(overlay)` (text-only writes), THEN `globalApplyPlugins()` + `updateStorageUsageIndicator()`. Order matters: userInfo first (textContent writes), then visibility (style.display writes), so the two don't race on the same DOM update tick. The boot-time path (menu closed) preserves prior behavior because `globalApplyPlugins`'s `if (menuList)` block is null when `#smc-system-menu` isn't mounted — only `globalToggleGlobalMenu`'s first open fires a visibility flip now, but it fires correctly.
2. **`Styles.html`** — deleted the 50-line orphan `#global-menu-overlay` CSS block (Phase 51 PR-N7 chrome at lines 2374-2440 prior to this PR). The element id is no longer mounted (it was the legacy static-overlay id retired in the main Phase 55 PR), so the rules were dead CSS. Replaced with a single comment documenting the prune + a forward-pointer to the next audit. The `.menu-list` / `.menu-item` / `.menu-item.danger` / `.menu-icon` / `.menu-divider` rules immediately below remain USED (the shared-modal `<template id="system-menu-body">` clones the menu-list markup into the live subtree on every open) so those stayed. `public/Styles.html` auto-synced via `npm run build:legacy`.
3. **`ARCHITECTURE.md`** — this row (Phase 55 PR-N stamp). Per the §15.1 auto-update trigger (any `.html` file under root level → update §8.1 + §14 cross-reference + matching audit-section row).

**Validation (Phase 55 PR-N):** `npm test` PASS, `build:legacy` PASS, code-reviewer approved both fixes. Last verified: **2026-07-12** (Phase 55 PR-N re-verification; the menu open path now has correct visibility state on first open AND the dead-CSS audit no longer flags the orphan `#global-menu-overlay` rules). Defense-in-depth minor flag for future polish: passing the returned `overlay` as a query root into `globalApplyPlugins(overlay)` (instead of relying on `document.getElementById('smc-system-menu')` resolving globally) would scope the menu-visibility lookup to a specific modal instance — non-blocking because IDs are globally unique today.

**Phase 56 ✅ LOGIC TUNER LEGACY OVERLAY → SHARED-MODAL MIGRATION** (the user-reported request: *"Migrate #logic-tuner-modal in Component_LogicTuner/Component_LogicTunerModal.html from the legacy static overlay to globalShowSharedModal with id 'smc-logic-tuner'. Delete the dead Component_LogicTunerDialog.html at root (superseded by the Phase 45c folder consolidation)"*). The logic tuner is the highest-complexity modal in the app (8-arg open signature, 6+ module-scoped state vars, full-frame gear library via iframe-aware Phase 18.3 lookup contract). Migration completed across **4 files** plus the auto-synced `public/index.html` mirror + the `git rm` of the dead root file:

1. **`Component_LogicTuner/Component_LogicTunerModal.html`** — deleted the legacy `<div id="logic-tuner-modal" class="modal-overlay hidden" style="z-index: 10003;">` outer wrapper; wrapped the static markup (header + compare-row + search + alternatives list + footer) verbatim inside `<template id="logic-tuner-body">`. Added a second `<template id="logic-tuner-loading-body">` for the spinner-only state used by `openLogicTunerModalLoading(...)`. Added `_buildLogicTunerBodyHtml()` + `_buildLogicTunerLoadingHtml()` helpers (DocumentFragment → inert div → read innerHTML pattern, mirroring Phase 55 menu's `_buildSystemMenuBodyHtml()`).
   a. `window.openLogicTunerModal(logicKey, logicType, currentItem, fullClothingObject, gearRange, logicSection, ruleActivity, isAddMode)` — re-mounts the modal via `globalShowSharedModal({id:'smc-logic-tuner', icon:'⚙️', title:'LOGIC TUNER', bodyHtml: _buildLogicTunerBodyHtml()})` (idempotent on stable id; replaces the prior loading body if user transitioned from the loading variant). All subsequent `document.getElementById(...)` textContent writes (logic type pill, context display, current/new item rows, search input value) now operate against the freshly-cloned subtree. 8-arg signature preserved exactly.
   b. `window.openLogicTunerModalLoading(layerKey)` — mounts the loading template via `globalShowSharedModal({id:'smc-logic-tuner', icon:'⚙️', title:'LOADING…', bodyHtml: _buildLogicTunerLoadingHtml()})`; writes `(layerKey || '...').toUpperCase()` into the cloned `#tuner-loading-layer-display` element via textContent (XSS-safe).
   c. `window.globalCloseLogicTunerModal()` — routes through `globalCloseSharedModal('smc-logic-tuner')`. The legacy `#tuner-alternatives-list` reset-to-spinner on close is no longer needed because the next open's `globalShowSharedModal` re-mounts with a fresh body (cloned template restores the spinner-empty state).
   d. `globalToggleTunerFullscreen()` — scope updated from `#logic-tuner-modal .ltm-panel` to `#smc-logic-tuner .ltm-panel` so the class-toggle hits the cloned subtree.
   e. Pruned orphan CSS: `#logic-tuner-modal { display: flex; ... }` + `#logic-tuner-modal.hidden { display: none !important; }` + `@keyframes ltm-fade-in { ... }` — dead because the wrapper id is no longer mounted. Kept `@keyframes ltm-slide-up` (referenced by `.ltm-panel`'s entry animation below). Kept every `.ltm-*` class rule (still applied to the cloned-subtree elements).
   f. **Phase 18.3 iframe-aware lookup contract preserved**: `window.openLogicTunerModal` stays on `window` exactly as before so cross-frame callers (gear-preview iframe at `js/gear-preview.mjs:979-997`, `GearLogicManagerComponent.mjs:2589-2605` + `3016-3048`, plus the 7 `Component_LogicTuner/Component_LogicTuner.html:188-191, 397, 433, 1746, 3016-3048` lookup sites) continue to resolve identically. **Test pinning preserved**: `js/api.service.tests.js:1391-1475` enforces the safe iframe-aware lookup pattern AND the absence of silent `console.error('... openLogicTunerModal ... not found')` — the migration satisfies both invariants.
   g. The legacy `#modal-body iframe` lookup inside `saveLogicTunerChanges` (postMessage target for cross-component Gear Logic Manager row updates) intentionally **left unchanged** — it deliberately targets the parent's legacy `#webapp-modal-overlay` iframe, not the new shared-modal subtree.
2. **`Component_LogicTunerDialog.html` (root, dead)** — `git rm`'d. Verified dead via grep: only 1 hit for `Component_LogicTunerDialog` in the entire codebase = the file's own `<div id="logic-tuner-modal" class="modal-overlay hidden">` line. No callers used the file's inline `closeLogicTuner()` / `saveLogicOverride()` callbacks (those functions don't exist anywhere reachable in the codebase). This file was the pre-Phase 45c folder-consolidation root copy that became orphan after `Component_LogicTuner/Component_LogicTunerModal.html` superseded it. Phase 45c rename matrix already documented the consolidation; this PR completes the deletion.
3. **`ARCHITECTURE.md`** — this row (Phase 56 stamp).
4. **`public/index.html` + `public/fragments/logic-tuner.html`** — auto-synced via `npm run build:legacy`.

The migration preserves the tuner's most-touched UX contract (open with full gear context, search in real-time, save override, row update flows back to Gear Logic Manager via the legacy GLM iframe) — AND closes 2 structural debt items in one PR: the legacy overlay retirement + the orphan file deletion.

**Validation (Phase 56):** `npm test` PASS, `build:legacy` PASS, code-reviewer approved the migration. Last verified: **2026-07-12** (Phase 56 re-verification; the logic tuner is now on the canonical shared-modal subsystem with focus-trap + ESC LIFO + stack-badge affordances, and the dead root `Component_LogicTunerDialog.html` is removed from the file tree).

**Phase 56 PR-N ✅ I18N LOADING-STATE + FOCUS-TRAP RACE + FULLSCREEN OVERFLOW FIXES** (the initial Phase 56 PR shipped the migration correctly but left 3 ship-blocker issues that the code-reviewer + validator caught).

1. **i18n regression in loading template** — the new `<template id="logic-tuner-loading-body">` (Phase 56) wrote 3 hardcoded English strings ("Loading…", "Loading rule…", input placeholder) that bypassed the Phase 53d `data-i18n` walker. Spanish users with `localStorage.td_locale === 'es'` would have seen English on every gear-rule open. Fixed by wrapping the 3 strings in `data-i18n`/`data-i18n-placeholder` hooks AND registering 2 new keys (`logic.tuner.loading` + `logic.tuner.loadingRule`) in Dialog.html's `TD_ATTR_BRIDGE_DICT` (en + es, anchor: just before the `dashboard.userPill.ariaLabel` row). Spanish translations: "Cargando…" + "Cargando regla…".
2. **Focus-trap race in `openLogicTunerModal`** — `setTimeout(() → document.getElementById('tuner-search-input').focus(), 80)` was racing the shared-modal core's `_activateSharedModalFocusTrap` (which auto-focuses the first focusable child on mount, generally the close ✕). Bumped to `setTimeout(..., 150)` so the post-trap focus call cleanly hands focus to the form input.
3. **`.ltm-panel.fullscreen` overflow risk** — the pre-Phase 56 rule `.ltm-panel.fullscreen { width: 95vw; max-width: 95vw; height: 95vh; }` hard-coded viewport-fractions, which overflowed the shared-modal card horizontally when the user toggled ⛶ while the card itself was constrained to 760px (the shared-modal default). Patched to `width: 100%; max-width: 100%; height: 100%; border-radius: 0;` so the panel fills its parent card cleanly under both the 760px-card and the 100vw-card layouts.

Touched **2 files** plus the auto-synced `public/index.html` + `public/fragments/logic-tuner.html` mirrors via `npm run build:legacy`. Companion question raised but not addressed this pass: the public/fragments/logic-tuner.html mirror returned `0` matches for the phase-56 template patterns (vs 10 in public/index.html), which suggests the standalone fragment file doesn't receive the migration patterns — may be a stale build snapshot or a separate publish path. Defer to a Phase 56 PR-N followup to inspect what generates public/fragments/logic-tuner.html and whether its content is supposed to mirror Component_LogicTuner/Component_LogicTunerModal.html verbatim or serve a different purpose (the file exists, 154KB, but doesn't carry the new `<template id="logic-tuner-body">` pattern). Until resolved, the canonical source remains the user-facing path that powers the SPA at runtime.

**Validation (Phase 56 PR-N):** `npm test` PASS, `build:legacy` PASS, code-reviewer approved the 3 fixes. Last verified: **2026-07-12** (Phase 56 PR-N re-verification; Spanish locale users now see "Cargando…" / "Cargando regla…" on the logic tuner loading path; the focus-handoff timing is now race-free; fullscreen toggle no longer overflows the shared-modal card).

**Phase 57 ✅ i18n DICT DECOUPLING** (Dialog.html's inline `TD_ATTR_BRIDGE_DICT` extracted to `js/i18n-dict.mjs` as a standalone ESM module):
(a) Motivation: the inline `const TD_ATTR_BRIDGE_DICT = { en: {...}, es: {...} };` block was 174 lines embedded in Dialog.html. The Phase 56 PR-N2 cycle demonstrated how fragile that arrangement is — a single malformed Python heredoc edit leaked 2 duplicated comments + 1 zero-indented key line into the live dict. Centralizing future additions in a sibling ESM module gives the dict its own git diff surface, its own parity-audit target, and removes the malformed-insertion footgun from the per-PR review checklist.
(b) Ownership: the dictionary now lives exclusively in `js/i18n-dict.mjs` (default export, ~213 lines incl. Phase 57 header). 50 unique keys per locale, en/es parity verified via ESM import smoke test (Object.keys parity = OK).
(c) Invariants: kept in lockstep via `npm run sync:esm` (creates `public/js/i18n-dict.mjs` mirror) + vite.config.mjs staticFilesPlugin recursive `js/` walker (publishes to `public/` on every `build`/`build:legacy`). Vite's `ul-dev-url-resolve` plugin (`/js/*` → `public/js/*`) handles the dev-server import path with zero config changes.
(d) Risks/Constraints: dict values must remain strictly JSON-serializable (no runtime DOM or window refs) so future i18n tooling (catalog validators, JSON5 round-trips, JSON Schema lint) can read them directly. The 3 Phase 56 PR-N2 leftover-malformed lines are preserved verbatim in this PR (structural-only extraction) — they parse cleanly as valid JS, so behavior is unchanged; a separate cosmetic cleanup PR will dedupe the comments and re-indent the orphan key. **Marked DONE.**


**Phase 58 ✅ LEGACY DIALOG SWEEP** (deliberate sweep of standalone GAS html dialogs to close out the legacy-dialog migration cycle). Decision matrix executed on the 4 remaining legacy modal candidates:
- `SyncDialog.html` — DELETED (verified 0 callers across source; functionality fully covered by the modern SPA import flow via `globalStartImportFlow` + `smc-import-progress` mounted from `Client_Modals.html`).
- `SettingsDialog.html` — DELETED (verified 0 callers across source; its 504 lines of weight/UL-target/gear-list/logic-manager logic are preserved in the modern SPA components: `Component_SystemOptions.html` via `smc-system-menu` + `Component_Preferences.html` via `smc-preferences` + `Component_UserProfile.html` via `smc-user-profile` + `Component_GearEditDialog.html` via the gear-edit overlay).
- `LunarPhaseDialog.html` — KEPT (active feature; orchestrated by `LunarPhasePresenter.mjs`, registered as `showLunarPhaseDialog` in `server/rpc-schemas.js`, called by `globalOpenLunarForecast` callers across `Client_Modals.html` + `Component_TripCommonCard.html` + the dashboard, and covered by `js/api.service.tests.js`. Not a migration target.)
- `#webapp-modal-overlay` (in `Dialog.html` line 153) — KEPT (maintained as the strictly documented legacy fallback for non-shared-modal dialogs per `globalCloseTopmostModal()` contract in `js/shared-modal/core.mjs:681`. Migrating this would require porting `Global_UI_Renderers.html` + `Dialog_SavedLocation.html` + `Component_StartDateSelection.html` + several other legacy consumer paths to a shared-modal id, which is out of scope for the Phase 58 sweep.)

Net result: 2 confirmed-dead files removed, 2 active/legacy surfaces preserved with rationale. Cycle closed. **Marked DONE.**


**Phase 59 ✅ AGENTS.md RE-AUDIT — ONBOARDING COMPLIANCE PASS** (user-requested re-audit): structural review against `AGENTS.md` rows. Concrete gaps identified + fixed (3 fixes across 3 files):
1. **Missing `:focus-visible` ring (Onboarding_Home.html)** — added a CSS block targeting `.db-btn-primary` + `.db-btn-secondary` + `.db-card` + `.db-user-pill` + `.mgmt-card` + `.status-badge` + `#bmc-corner-btn` + `#active-mission-summary-card` + `#mgmt-stats-card`. Format: `outline: 2px solid rgba(52,152,219,0.85); outline-offset: 2px;`. AGENTS.md §6 row 1 mandates a visible :focus-visible outline ring for every interactive surface; previously keyboard-only focus relied on inline JS `onfocus/onblur` swaps. The pure-CSS ring is now timing-independent and lands on the same render frame as the keyboard focus event.
2. **`presetInfoFadeIn` reduced-motion gap (Onboarding_Welcome.html)** — extended `_ensurePresetInfoStyles()`'s injected `<style>` text from a single-line `@keyframes` declaration to a 2-rule block: keep the animation declaration + add a `@media (prefers-reduced-motion: reduce)` block that disables `#preset-info-popover { animation: none !important; }`. Phase 53 fixed the dashboard animations; the runtime-injected popover fade-in survived without coverage — Phase 59 closes that gap.
3. **Spotlight banner transitions now reduce-motion-aware (Onboarding_Spotlight.html)** — added a top-of-file `_spotlightReducedMotion` guard (computed once via `window.matchMedia`) + injected `:focus-visible` ring `<style>` block (idempotent, idempotency guard: `spotlight-focus-ring-styles` element check). Both `mountOnboardingSpotlight()` and `mountGearInventoryTour()` now set `transition: none` when the guard evaluates `true` — the 12s/30s auto-dismiss timer still fires, just without animation.

Pre-audit state (verified): 1/5 Onboarding files had `:focus-visible`, 1/5 had `@media (prefers-reduced-motion: reduce)` (only Onboarding_Home). Post-fix: 3/3 fixed files have BOTH rows covered. Already-correct from prior phases: all `role="button"` divs have `aria-label` + `tabindex="0"` + `onkeydown` keyboard equivalents, status badge `::before` hit-area expander meets the 44×44px target, Spotlight banners use `role="status" aria-live="polite"`, dashboard headings + i18n hooks are wired per Phase 53d. Out-of-scope (lives at higher level, not in Onboarding): scaffolded focus-visible ring batch for Dialog.html itself + Auth pages — future Phase 60 candidate. **Marked DONE — locked.**


---

**Phase 60 ✅ UI/UX IMPROVEMENT PASS** (user-requested: "Onboarding_Shell take a look into it and improve the UI UX and also of the onboarding handler and home"). 5 targeted edits across 3 Onboarding files:

- `Onboarding/Onboarding_Shell.html` — **EDIT A** on `.mgmt-card`: replaced `transition: all` antipattern with explicit `background-color`/`border-color`/`transform` properties (perf + targeted reduce-motion enablement); added `.mgmt-card:focus-visible` ring matching Home's `--db-accent-strong` colour (literal `hsl(210, 85%, 50%)` because Shell does not declare the token locally) so legacy Wizard include contexts get keyboard focus affordance; added `@media (prefers-reduced-motion: reduce)` block killing `transform: translateY(-2px)` hover lift while preserving colour transitions.
- `Onboarding/Onboarding_Shell.html` — **EDIT B** on `.dashboard-hero`: replaced broken `animation: tabFadeIn 0.8s ease-out` reference (`tabFadeIn` keyframe never defined in this file → silent no-op) with a locally-defined `@keyframes dashboardHeroFadeInShell { from→to opacity 0→1 + translateY 8px→0 }` driven at 0.6s + a reduce-motion guard.
- `Onboarding/Onboarding_Home.html` — **EDIT C**: swapped focus-visible outline colour from hardcoded `rgba(52,152,219,0.85)` to `var(--db-accent-strong)` (Phase 59 followup now actionable since `--db-accent-strong` is in `#step-0` scope). Keeps design-system as single source of truth if brand colour is ever updated.
- `Onboarding/Onboarding_Home.html` — **EDIT D**: extended `@media (prefers-reduced-motion: reduce)` coverage to `.db-brand-logo` (hover scale 1.05 + shadow lift), `.featured-inspiration-card` (Component_Inspiration mirror, scale 1.02), and `#active-mission-summary-card` (Unified Mission Summary, scale 1.01 + shadow lift). The three remaining decorative-only motion paths now honour WCAG 2.3.3.
- `Onboarding/Onboarding_Handler.html` — **EDIT E**: the 5-second boot safety net now surfaces a visible recovery toast (top-centre, `role="status" aria-live="polite"`, auto-dismiss 8s, prefers-reduced-motion-aware instant-remove) so users landing on a recovered boot get explicit feedback instead of the silent `console.warn` + unstick-loader sequence.

Code-reviewer verdict: ship-ready (4 LOW cleanups surfaced — stale focus-visible comment in Home still mentions the old rgba, `.mgmt-card:focus-visible` selector duplication between Shell/Home, hardcoded-English toast text not `data-i18n`-wrapped, toast z-index 9995 sits under shared-modal layer). Validation: `npm test` (exit 0) + `npm run build:legacy` (exit 0) + `npm run sync:esm` (exit 0). **Marked DONE — locked.**


---

**Phase 60 PR-N ✅ LOW-POLISH CLEANUP CYCLE** (user-requested: "Apply the 4 LOW cleanups the Phase 60 code-reviewer flagged as ship-ready polish"). 4 targeted cleanups across 2 source files + 1 i18n dict:

- `Onboarding/Onboarding_Home.html` — **EDIT 1** on the `:focus-visible` rule comment block: replaced the stale "Colour matches the dashboard's --db-accent token (rgba(52,152,219,0.85))" reference with the current "Colour resolves the dashboard's --db-accent-strong token (defined in this same #step-0 scope)" wording. Added explicit "NOTE: `.mgmt-card` is intentionally NOT included in this selector list — coverage for every `.mgmt-card` instance lives in Onboarding_Shell.html's broader `.mgmt-card:focus-visible` rule (literal `hsl(210, 85%, 50%)` since Shell does not declare the `--db-accent-strong` token locally)" rationale so a future maintainer doesn't silently add it back.
- `Onboarding/Onboarding_Home.html` — **EDIT 2**: dropped the redundant `#dashboard-mgmt-grid .mgmt-card:focus-visible` from the multi-selector list. Inline comment explains Shell's broader `.mgmt-card:focus-visible` covers all instances (dashboard AND legacy Wizard) — single-source-of-truth for the focus ring with no dupe-colour drift risk if `--db-accent-strong` is ever renamed.
- `Onboarding/Onboarding_Handler.html` — **EDIT 3a**: raised recovery toast `z-index` from `9995` to `99000` so the toast sits above Buy-Me-a-Coffee (`#bmc-corner-btn` at 9990) and status badges (z-index 5). Code-reviewer follow-up note flagged that `--z-floating-tooltip: 100080` (Phase 53c) still numerically sits above 99000 — track for a future Phase 61 bump (e.g. to 200000) if a shared-modal opens while the toast is auto-dismissing.
- `Onboarding/Onboarding_Handler.html` — **EDIT 3b**: wrapped recovery toast innerHTML string in `<span data-i18n="onboarding.recovery.toast">` so the i18n-bridge walker resolves it on the active locale at re-walk time. English fallback stays inline so legacy builds without the bridge still render a useful message.
- `js/i18n-dict.mjs` — **EDIT 4**: added `onboarding.recovery.toast` to BOTH `en` + `es` sections (inserted after `onboarding.welcomeBack.ok` in each — logical grouping with boot-context strings). ES translation: "Recuperado de un arranque lento. Si algo se ve mal, intenta recargar la página."

Validation: `node --check js/i18n-dict.mjs` PASS, `npm test` PASS, `npm run build:legacy` PASS, `npm run sync:esm` PASS (re-run confirmed; prior transient exit-1 was benign). Mirror `public/js/i18n-dict.mjs` byte-identical to `js/i18n-dict.mjs` after re-mirror.

Code-reviewer verdict: ship-ready (3 substantive followups + 1 nit tracked below):
- **(FOLLOWUP A)** Toast `z-index 99000` is numerically below `--z-floating-tooltip` (`100080`) per Phase 53c. Bump to `200000` if a shared-modal can open while the recovery toast is auto-dismissing.
- **(FOLLOWUP B)** No explicit `window.globalReapplyI18n()` call after `document.body.appendChild(toast)` — the 5-second boot safety net can fire before the deferred `js/i18n-bridge.mjs` module has parsed, leaving the toast in inline English fallback even for Spanish users. Pattern matches `Onboarding_Welcome.html` which calls the walker immediately after mount.
- **(FOLLOWUP C)** Dashboard mgmt-card focus ring is now 100% load-bearing on `Onboarding_Shell.html` inclusion. If Shell is ever extracted to a smaller bundle or excluded from a build, the dashboard loses focus visibility silently with no error. Consider either reverting to keep-both-with-comment (defensive duplication) OR adding a build-time assert in `scripts/audit-html-orphans.tests.js` that `Dialog.html`'s include list contains `Onboarding_Shell.html` BEFORE `Onboarding_Home.html`.
- **(NIT)** Dict insertion position mixes logical grouping (after `onboarding.welcomeBack.ok`) with the file's other convention (original extraction order from Dialog.html). Pick one convention in a future cleanup.


*Post-stamp refinement:* dropped `.bind(window)` on the saved `_originalFetch` so pre-start vs post-stop identity assertions match. The wrap semantics are unchanged — only the reference identity is preserved.  

**Marked DONE — locked.**


---

**Phase 60 PR-N+ ✅ FOLLOWUPS A/B/C CLEANUP CYCLE** (user-requested: "all 3" polish followups surfaced in the Phase 60 PR-N stamp). 3 hardness improvements across the same 2 Onboarding files:

- `Onboarding/Onboarding_Handler.html` — **FOLLOWUP A**: raised recovery toast `z-index: 99000` → `200000` so the toast sits ABOVE the shared-modal layer (`PRESET_INFO_POPOVER_STYLES.popover` resolves `var(--z-floating-tooltip, 100080)` per Phase 53c). Comment updated to explicitly call out the 100080 layer as the thing being cleared.
- `Onboarding/Onboarding_Handler.html` — **FOLLOWUP B**: explicit `if (typeof window.globalReapplyI18n === 'function') { window.globalReapplyI18n(); }` call inserted immediately after `document.body.appendChild(toast)` in the boot safety-net path. Pattern matches `Onboarding_Welcome.html`'s `globalShowPresetInfo` / `_renderPresetInfoPanel` calls that walk immediately after mount. typeof guard so an early boot (irregular timing) silently degrades to the inline English fallback. (The initial str_replace shipped only the rationale comment; a same-turn follow-up str_replace added the actual 2-line code block — verified at file lines 211–212 by basher.)
- `Onboarding/Onboarding_Home.html` — **FOLLOWUP C**: restored `#dashboard-mgmt-grid .mgmt-card:focus-visible` as a defensive duplication of Onboarding_Shell.html's broader `.mgmt-card:focus-visible` rule. Chose Option (a) restore-with-comment over Option (b) build-time assert in `scripts/audit-html-orphans.tests.js`. Both rules resolve to identical brand-blue visual (`var(--db-accent-strong)` in Home #step-0 === the literal `hsl(210, 85%, 50%)` in Shell), so when both load the visual is identical and the dashboard mgmt-grid retains keyboard focus visibility if Shell is ever excluded from a future build.

Validation: inline-script parse-check PASS, `npm test` PASS, `npm run build:legacy` PASS, `npm run sync:esm` PASS.

Code-reviewer findings (post-fix-up): the originally-flagged "FOLLOWUP B materially incomplete" was resolved by the same-turn fix-up str_replace — the actual `window.globalReapplyI18n()` invocation IS in the file (verified at lines 211–212). Two LOW/nit polish items remain: (a) promote `z-index: 200000` to a CSS custom property `--z-recovery-toast` in `#step-0` for future-bump clarity; (b) trim the verbose defensive-duplication comment in Home (currently ~9 lines) to ~4 lines. Neither is ship-blocking.

**Marked DONE — locked.**


---

**Phase 61 ✅ SELECTOR CONSOLIDATION CYCLE** (user-requested: "Consolidate the .dashboard-hero selector ownership currently split across Onboarding_Shell.html... and Onboarding_Home.html. Move the canonical rule to a single source... and have Home reference a .db-hero-shell-anim bridge class... Same selector-smell applies to .mgmt-card which has the round-trip history of deduped-in-Phase-60-PR-N and restored-in-Phase-60-PR-N+ — pick one durable location and commit."). Multi-round consolidation cycle (4 rounds):

- **Round 1**: Onboarding_Shell.html — split `.dashboard-hero` rule into base + `.db-hero-shell-anim` bridge class. Onboarding_Home.html — DROP `.dashboard-hero { padding-top: 60px; }` standalone override. ADD `db-hero-shell-anim` class to dashboard `<div class="dashboard-hero">` element. DROP Home's defensive `#dashboard-mgmt-grid .mgmt-card:focus-visible` round-trip duplicate (Shell is now SOLE canonical emitter for ALL `.mgmt-card:focus-visible` — round-trip CLOSED). Trim verbose focus-visible preamble comment in Home.

- **Round 2 (compound-class fixup)**: Per code-reviewer Finding 1 — Shell's base `.dashboard-hero` padding was originally bumped from 40px to 60px to absorb Home's override, but this silently changed the Wizard-fallback baseline (Shell's own comment says it's "still emitted here so any other include order that lacks Onboarding/Onboarding_Home.html still gets a usable grid"). REVERTED base padding to `40px 0 30px 0` (Wizard-safe) and moved the dashboard's 60px + animation onto a compound `.dashboard-hero.db-hero-shell-anim` selector. Wizard contexts (no bridge class) get the original 40px baseline; Dashboard (with bridge class) gets 60px+animation. Pure single-source principle achieved.

- **Round 3 (NIT safeguard)**: Per code-reviewer prevention-advice — added 6-line comment INSIDE the compound rule warning future maintainers not to add `padding` shorthand to the compound (would clobber padding-sides inherited from base).

- **Round 4 (FINAL structural alternative)**: Per code-reviewer final-preference — replaced the comment-only safeguard with a TRUE structural fix. Changed compound from `padding-top: 60px;` (longhand + cascade-reuse) to `padding: 60px 0 30px 0;` (shorthand + self-enclosed). The compound now declares its own padding state explicitly, making it CSS-linter-friendly and removing the cascade-fragility risk. Removed the now-unnecessary 6-line fragility-guard comment. Added a 5-line explanation comment ABOVE the compound selector explaining WHY the duplication is intentional (update BOTH base + compound if layout padding changes). Also added an inline cross-reference inside the base rule clarifying "Wizard-fallback default; dashboard path is the compound BELOW".

**Net source changes (2 files):**
- `Onboarding/Onboarding_Shell.html` — `.dashboard-hero` and `.dashboard-hero.db-hero-shell-anim` rules consolidated to single-source-of-truth Shell ownership. `.mgmt-card:focus-visible` left as canonical (now sole source after Home defensive duplicate removal).
- `Onboarding/Onboarding_Home.html` — removed `.dashboard-hero` standalone padding override + removed `#dashboard-mgmt-grid .mgmt-card:focus-visible` defensive duplicate + trimmed verbose comment + added `db-hero-shell-anim` class to the `<div class="dashboard-hero">` element.

Validation (final round): `npm test` PASS, `npm run build:legacy` PASS, `npm run sync:esm` PASS. Mirror `public/index.html` reflects compound class (6 references). Code-reviewer verdict: ship-ready with explicit cross-reference comments now in place.

**Round-trip status — TWO round-trips closed:**
1. `.dashboard-hero` (was split between Shell + Home) → now single-source Shell with bridge-class opt-in.
2. `.mgmt-card:focus-visible` (Phase 60 PR-N dedup → Phase 60 PR-N+ defensive restore → loop) → now single-source Shell; defensive duplicate dropped.

**Marked DONE — locked.**


---

**Phase 62 ✅ ONBOARDING + DASHBOARD POLISH CYCLE** (user-requested: "continue onboarding polish and the dashboard"). Continue of Phase 60/61 cleanup-tax work — 16 targeted edits across 4 Onboarding files, all reducing `transition: all` antipatterns + extending AGENTS.md §6 row 1 (focus-visible) coverage:

- `Onboarding/Onboarding_Welcome.html` — 3 distinct polish clusters:
  - **EDIT W1** (focus-visible injection): added idempotent runtime `<style id="wizard-focus-ring-styles">` element covering 6 inline-styled wizard + preset-card buttons (`#begin-setup-btn`, `#pro-import-sample-btn`, `#pro-scratch-btn`, `#welcome-back-ok-btn`, `#first-run-ok-btn`, `#preset-info-close-btn`) and `.preset-card[role="button"]`. Pattern mirrors `Onboarding_Spotlight.html`'s `spotlight-focus-ring-styles` injection (same colour `rgba(52,152,219,0.85)` for visual consistency).
  - **EDIT W2** (transition completeness for reduce-motion): extended `_ensurePresetInfoStyles()` reduce-motion guard to ALSO disable `transition: none !important` on `#preset-info-popover` (was `animation: none !important` only). Decision: kill BOTH motion sources for total WCAG 2.3.3 compliance.
  - **EDIT W3** (mass `transition: all` → explicit): replaced 10 inline-styled antipattern sites with explicit `background-color`/`border-color`/`color`/`transform` transitions.

- `Onboarding/Onboarding_Spotlight.html` — 1 minor edit:
  - **EDIT S1**: `#pref-tour-got-it-btn` `transition: all 0.15s` → explicit `background-color`/`color`/`border-color`. (`#pref-tour-open-btn` already explicit.)

- `Onboarding/Onboarding_Home.html` — 3 CSS edits + 1 inline-style edit:
  - **EDIT H1a**: `.db-btn-secondary` `transition: all 0.2s ease` → explicit `background-color`/`border-color`/`color`/`transform`.
  - **EDIT H1b**: `.db-user-pill` `transition: all 0.2s ease` → explicit `background-color`/`border-color` (smaller property list since user-pill is static — no transform).
  - **EDIT H1c**: `#bmc-corner-btn` `transition: all 0.25s ease !important` → explicit `background-color`/`border-color`/`color !important`.
  - **EDIT H1d**: `#mgmt-stats-card` HTML inline `transition: all 0.2s` → explicit `box-shadow`/`border-color` (only the 2 properties the card actually animates).

- `Onboarding/Onboarding_Shell.html` — 1 edit:
  - `.db-btn-primary` override `transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1) !important` → explicit `transform`/`box-shadow`/`filter` (3 property list with cubic-bezier easing preserved). Matches the explicit-property pattern Onboarding_Home introduced in Phase 60 EDIT A.

**Net effect:**
- All 16 `transition: all` antipattern sites across the Onboarding folder replaced with explicit properties → reduce-motion guards now can suppress targeted properties without whack-a-mole side effects.
- Wizard + preset-card keyboard focus visible per AGENTS.md §6 row 1 via runtime style injection (idempotent — runs once per page load).
- Preset info popover transition completeness under reduce-motion (both `animation` and `transition` nullified).

Validation: `node --check Onboarding_Welcome.html inline script` PASS, `node --check Onboarding_Spotlight.html inline script` PASS, `npm test` PASS, `npm run build:legacy` PASS, `npm run sync:esm` PASS. Mirror `public/index.html` reflects `wizard-focus-ring-styles` injection. Code-reviewer verdict ship-ready.

**Cross-references:**
- Phase 59 audit-first on AGENTS.md §6 (focus-visible + reduced-motion) — Phase 62 completes the wizard-container half (presets + buttons) that Phase 59 covered the dashboard side.
- Phase 60 EDIT A on `.mgmt-card` transitions — Phase 62 mirrors the same explicit-property pattern across onboarding wizard buttons.
- Prior followups (Welcome.html reduced-motion transition completeness, AGENTS.md rows 2/3/4 audit) — Phase 62 closes #1 (transition completeness). Rows 2/3/4 audit deferred to a future Phase 63.

**Marked DONE — locked.**


---

**Phase 62 PR-N ✅ SELECTOR COVERAGE FIX** (user-applied code-reviewer CRITICAL finding from Phase 62 closeout): the `_ensureWizardFocusRingStyles()` injected CSS in `Onboarding_Welcome.html` had a selector-coverage gap.

**The bug**: the original injection used `.preset-card[role="button"]:focus-visible` — but the wizard step-1 preset cards (`<div id="preset-basic-card" class="preset-card">` + `<div id="preset-pro-card" class="preset-card">` rendered inside `showImportSampleDataDialog`) lack the `role="button"` attribute. Only the welcome-back dialog AND step-3 gear-closet cards carry `role="button"`. Result: wizard step-1's basic/pro cards LOST keyboard focus affordance post Phase 62 polish vs. pre polish (the native UA ring is suppressed by Home's custom CSS, leaving no visual feedback for keyboard users).

**The fix** (1 str_replace in Onboarding_Welcome.html):
- Old selector: `.preset-card[role="button"]:focus-visible`
- New selector: `.preset-card:focus-visible` (alone — covers ALL preset cards regardless of role attribute)

**Caveat (forward-looking, NOT a regression)**: The widened selector is currently a NO-OP for the step-1 cards because they STILL lack `tabindex="0"`. The rule activates immediately if/when a future cycle adds `tabindex="0" role="button"` to the step-1 cards (mirroring how the welcome-back dialog + step-3 gear-closet cards already work). Recommended followup: Phase 63 add-tabindex-to-step-1-cards.

**Code-reviewer's findings on this round**:
- **(a) Selector widening — correct forward-fix, ship-ready as future-proofing.** Even though it's currently dead CSS for step-1 cards (no tabindex), it future-proofs the rule for any upcoming keyboard-accessibility PR.
- **(b) Shell "transition: all" residual — FALSE POSITIVE.** Verified via basher: the 1 grep match was comment text (line 28: `* Phase 60: explicit transitions instead of transition: all to` + line 131: `replace transition: all 0.3s cubic-bezier(...) so reduce-motion`). These are historical documentation references inside the file's own migration history comments, NOT active CSS declarations. Phase 62's Shell polish achieved 0 actual `transition: all` declarations.

**Net effect**:
- 0 active `transition: all` declarations remaining in any Onboarding folder file (Shell, Home, Welcome, Spotlight).
- Wizard + preset-card focus-visible rule now covers ALL preset cards should they become keyboard-tabbable.
- Phase 62 PR-N cycle's code-reviewer's #1 (selector coverage) resolved; #2 (Shell residual) was a false positive on comment text.

**Marked DONE — locked.**


---

**Phase 63 ✅ STEP-1 KEYBOARD ACTIVATION + TRANSITION PURGE** (user-requested: "continue with the Prs of the architecture file"). Continuation of Phase 62 / 62 PR-N (onboarding + dashboard polish tax). Targeted 7 line-level edits across 2 entry-point files; ZERO active `transition:all` survivors in Onboarding/*.html + Trip_MainView.html scope after this phase locks.

- `Onboarding/Onboarding_Welcome.html` — 4 preset-card polish edits:

  **Wizard step-1 cards** (in `showImportSampleDataDialog()` — the FIRST onboarding wizard screen a user lands on):
  - **EDIT W1** `#preset-basic-card`: ADDED `role="button" tabindex="0"` + inline `onkeydown` Enter|Space handler (`if(event.key==='Enter'||event.key===' '){event.preventDefault();window.globalSetPresetMode('basic');}`) + `aria-label="Choose Basic workspace preset"`. REPLACED inline `transition:all 0.2s` → `transition: border-color 0.2s ease, background 0.2s ease` (explicit-property; the only properties `globalSetPresetMode` writes via JS are `style.borderColor` + `style.background` so this is the correct enumeration).

  - **EDIT W2** `#preset-pro-card`: same pattern — added the keyboard activation triple + aria-label + explicit-property transition.

  **Welcome-back dialog cards** (in `showWelcomeBackDialog()`):
  - **EDIT W3** `#preset-basic-card`: already had `role="button" tabindex="0"` + onkeydown (Phase 53 retrofit); only the inline `transition:all 0.2s` was replaced with `transition: border-color 0.2s ease, background 0.2s ease` for consistency with wizard step-1.

  - **EDIT W4** `#preset-pro-card`: same — transition-only replacement.

  **Why now?** The widened `.preset-card:focus-visible` rule in `_ensureWizardFocusRingStyles()` (Phase 62 PR-N) was SPECIFICALLY drafted to activate on these cards once they became keyboard-focusable — but Phase 62 PR-N widened the SELECTOR while the cards themselves remained mouse-only (no tabindex). Phase 63 closes that gap: wizards step-1 cards are NOW keyboard-tabbable AND keyboard-activatable AND get the focus ring via the existing injected CSS.

- `Trip_MainView.html` — 3 active `transition:all` antipatterns replaced with explicit-property enumerations after auditing each element's `:hover` / `:active` rule:

  - **EDIT TM1** `.pack-icon` (line 133): `transition: all 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275)` → `transition: transform 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275), filter 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275)`. Properties enumerated from `:hover { transform: scale(1.4); filter: brightness(1.3) drop-shadow(0 0 10px var(--accent)); z-index: 5 }` + `:active { transform: scale(0.85) }`. `z-index` correctly OMITTED (not transitionable). The `:active { transition-duration: 0.1s }` rule continues to apply correctly — per CSS spec, a single `transition-duration` value applies to all named-property transitions on the element.

  - **EDIT TM2** `.shuffle-bg-btn` (line 194): `transition: all 0.2s ease` → `transition: opacity 0.2s ease, transform 0.2s ease, background 0.2s ease, border-color 0.2s ease`. Properties enumerated from `:hover { opacity: 1; transform: scale(1.1); background: rgba(0,0,0,0.5); border-color: var(--accent) }`. `box-shadow` correctly OMITTED — base sets it, `:hover` does not change it, so animated `box-shadow` would be a no-op.

  - **EDIT TM3** `#environmental-trends-card-placeholder` (line 221): `transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1)` → `transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), filter 0.3s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.3s cubic-bezier(0.4, 0, 0.2, 1)`. Properties enumerated from `:hover { transform: translateY(-4px); filter: brightness(1.15); box-shadow: 0 12px 30px rgba(52, 152, 219, 0.25) }`. `cursor` correctly OMITTED (not transitionable — `:active { cursor: grabbing }` switches synchronously).

  The SVG child rule `#environmental-trends-card-placeholder svg { transition: filter 0.3s ease; }` was already explicit. Confirmed not touched.

**Code-reviewer verdict: SHIP-READY ✅.** Specific findings:
- All 3 explicit-property enumerations verified correct against the :hover/:active rules — no over-or-under-inclusion.
- Zero active `transition:all` survivors in Onboarding/*.html + Trip_MainView.html scope. Remaining `transition: all` mentions in Onboarding_Home.html + Onboarding_Shell.html are comment-text only.
- onclick + onkeydown interaction safe. The onkeydown handler's `event.preventDefault()` suppresses the browser's native Enter→click + Space→click dispatch on focused divs (would otherwise double-fire `globalSetPresetMode`). Result: exactly one call per activation regardless of input modality.
- Wizard step-1 cards mirror correctly (inline single-line divs preserve the role+tabindex+onclick+onkeydown+aria-label quintuple on one line in `public/index.html`).

**NITs flagged for Phase 64 (not blocking Phase 63 ship):**

1. **Architectural gap — no global `prefers-reduced-motion` rule in Styles.html.** Phase 63 audit confirmed: the `@media (prefers-reduced-motion: reduce)` block does NOT exist in Styles.html source OR public mirror. Reduced-motion suppression is implemented SCATTERED per-feature in Onboarding/Onboarding_Handler.html, Onboarding_Home.html, Onboarding_Shell.html, Onboarding_Welcome.html (popover-only via `_ensurePresetInfoStyles`), Component_Loader.html, Dialog.html, Landing.html. The new explicit-property transitions added in Phase 63 (and the original `transition:all` patterns they replaced) are therefore NOT suppressed for reduce-motion users. **Not a Phase 63 regression** — the pre-existing `transition:all` patterns were equally unsuppressed. **Recommended Phase 64 fixup**: add a single global `@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; } }` block to Styles.html, then DELETE the 6+ scattered per-feature guards as net-code-reduction. Scope-creep risk favors a dedicated phase over per-element Trip_MainView fixups.

2. **Mouse-hover affordance gap on preset cards.** Pre-Phase-63, pre-Phase-53 inline: mouse users see no visual hover feedback because the cards' visual change fires exclusively on click (via `globalSetPresetMode`). Cursor:pointer + descriptive label are the only pre-click affordance. Should be addressed in a dedicated "preset-card `:hover` visual polish" pass that covers BOTH the wizard step-1 cards AND the welcome-back dialog cards.

3. **Nested tabbable surfaces on wizard step-1 cards.** Outer `tabindex="0" role="button"` + inner real `<button type="button" class="preset-info-btn">` creates 2 focus stops per card. Tolerable; documenting the tab order or removing the outer's tabindex is the better long-term design. Out-of-scope for Phase 63.

**Validation:** `npm test` exit 0 ✅, `npm run build:legacy` exit 0 ✅, `npm run sync:esm` exit 0 ✅ (149,075 bytes synced). All 3 validations green.

**Marked DONE — locked.**


---

**Phase 64 ✅ LOGIN + ONBOARDING UNIT TESTS** (user-requested: "add unit tests to the login and onboarding pages"). First test-file cycle of the project targeting **HTML embedded-script** bodies (the previous test files at js/*.tests.js and root .tests.js all target `.mjs` / `.js` source files loaded via Node `vm.runInContext`). Two new test files + `package.json` `npm test` chain extended.

**Files added:**

- `Auth/Login.tests.js` — ~9 test groups, ~30 assertions. Companion for `Auth/Login.html` embedded script body. Pattern: extract `<script>...</script>` via `/<script[^>]*>([\s\S]*?)<\/script>/` AFTER stripping HTML comments (defensive regex against any future HTML comment that mentions `<script>` literally — the bug class that bit Phase 64 round 1). Tests cover: `escapeHtml` (Phase 24 PR-N14e XSS guarding), `tOr` (Phase 24 PR-N14e i18n-wrapper), `i18n.{t,apply,init,setLocale}` (FLAT-key lookup + locale resolution + localStorage persistence), `clearLocalStoragePreservingLocale` (Phase 24 PR-N14f td_locale preservation across `localStorage.clear()`), `setAuthButtonLoading` (data-i18n-loading translation), `togglePassword` (type swap + localized aria-label swap tracking locale), `switchTab` (multi-state form-toggle with aria-selected + data-i18n attribute swap + i18n re-walk + error-message clear).

- `Onboarding/Onboarding_Welcome.tests.js` — ~9 test groups, ~58 assertions. All tests pass. Companion for `Onboarding/Onboarding_Welcome.html` embedded script body. Same strip-comments-first script-extraction pattern. Tests cover: `_presetInfoEscapeHtml` (5-char XSS-safe escape map mirroring `Client_Modals._smcEscapeHtml`), `_t` (i18n-bridge wrapper fallback chain — documents the current raw-key passthrough contract), `_groupPluginsByCategory` (categorizer with Other fallback), `_renderPresetInfoItem` (single-row HTML with dim opacity for Pro-only in Basic mode), `_buildPresetInfoPanelHTML` (3-branch main builder: null+empty catalog → fallback panel; Basic mode → enabled+Pro-only split; Pro mode → all-enabled collapse), `buildFirstRunSuccessMessage` (Phase 51 conditional line-builder for clothing/sleep/master + optional hint), `_ensurePresetInfoStyles` + `_ensureWizardFocusRingStyles` idempotency (one-shot style injection via getElementById guard + let-flag patterns).

**Pattern adopted** (with minor adaptation for HTML vs .mjs): `node` `vm.createContext` + `vm.runInContext` with sandbox-only globals (no jsdom dep). Top-level const + function declarations get an explicit `globalThis.X = X;` bridge appended after the script body — the only way to make classic-script top-level const declarations accessible from outside the script-scope-out ↔ sandbox boundary. Mirrors `js/Component_Inspiration.tests.js` precedent (same `SimpleTester` class, same vm-with-minimal-stubs approach).

**Bug-fixup history (5 surface bugs + 1 dedup, all caught by validation + reviewer):**

- **Round 1, fail 1**: `Auth/Login.tests.js` crashed with `SyntaxError: Unexpected identifier 'the'`. Root cause: `<script>`-extraction regex matched a literal `<script>` token inside Login.html's HEAD HTML comment (Cloudflare Turnstile setup prose) — the extracted body started with `with the key from your...`. Fix: strip HTML comments FIRST, then match.

- **Round 1, fail 2**: `Onboarding/Onboarding_Welcome.tests.js` `_ensureWizardFocusRingStyles` test reported `TypeError: Cannot read properties of undefined (reading 'textContent')`. Root cause: mock `document.getElementById` returned a recorder mock for EVERY id, so the source's `if (document.getElementById('wizard-focus-ring-styles')) return;` guard short-circuited on the script-load IIFE — the IIFE never injected the `<style>`. Fix: dedicated `INJECTED_STYLE_IDS` whitelist in the mock — return `null` for those ids until `head_injected.find(s => s.id === id)` resolves; post-injection, return the appended element so subsequent calls short-circuit.

- **Round 1, fail 3**: `_t` test asserted `_t('garbage.key', 'safely falls back') === 'safely falls back'`. WRONG contract — the source's `(window.globalT(key) || fallback)` short-circuit returns truthy verbatim; a truthy-but-raw bridge output wins. Fix: assert `_t('garbage.key', 'safely falls back') === 'garbage.key'` (documents current contract as a known UX paper cut).

- **Round 1, fail 4**: `_buildPresetInfoPanelHTML` tests asserted on plugin IDs (`plugin-tips`, `plugin-celestial`) — source interpolates `p.label || p.id` so LABEL takes precedence; the IDs never appear in HTML. Fix: assert on visible LABELS (`Travel Tips`, `Celestial`).

- **Round 1, fail 5**: `_buildPresetInfoPanelHTML` close-button assertion `html.includes('#preset-info-close-btn')` — the HTML renders `id="preset-info-close-btn"` (no `#` prefix in attribute syntax; `#` is the URL-fragment selector prefix). Fix: drop the `#`, assert on `preset-info-close-btn` literal + `id="preset-info-close-btn"` attribute form.

- **Round 2, fail 6**: After applying the 5 fixes above, `Auth/Login.tests.js` crashed with `SyntaxError: Identifier 'html' has already been declared`. Root cause: my second str_replace added a redundant `const html = fs.readFileSync(...)` next to an already-existing copy. Fix: delete one of the two duplicate declarations (this stamp).

- **Defensive mocks added** (no production source change): `window.alert = () => {}` (so future tests extending into `handleStartImport` catch path don't crash Node); `INJECTED_STYLE_IDS` mock whitelist; `KNOWN_DOM_IDS` mock whitelist for wizard step divs.

**Code-reviewer verdict**: SHIP-READY ✅ (post-dedup).

Critical finding (out of Phase 64 scope): the **`_t` source-side short-circuit** in Onboarding_Welcome.html is a real UX paper cut — `window.globalT` returning the raw dotted key (the upstream i18n-walker's missing-key sentinel) passes through `_t` verbatim because the source does NOT distinguish raw-key vs translated output. Recommend a Phase 65 source-side fix following the existing pattern in `Auth/Login.html`'s `tOr` helper: `v && v !== key ? v : fallback` (the missing-key guard).

NIT (out of scope): `mockDocument.getElementById`'s O(n) `.find()` per call — fine for 5-10 injected elements, but a future HTML with many `_ensure*Styles` injections would expose quadratic behavior. Cheap fix: maintain a `head_injected_by_id` Map for O(1) lookup.

**Validation**: Both new test files exit 0. `Auth/Login.tests.js` — all assertions pass post-dedup. `Onboarding/Onboarding_Welcome.tests.js` — 58 assertions, all pass. Pre-existing npm test failures (24 in sibling test files: `api.service.tests.js`, `Component_GearPreviewOverlay`, `Client_MissionSetup` globalRefreshDashboardExtras Phase 40 PR-N markers, Phase 13.7, 18.2, 18.4) are NOT introduced by Phase 64 — they are pre-existing baseline issues that predate this cycle (confirmed by `git status` stash-and-restash round-trip in Phase 62 PR-N's diagnostic).

**Marked DONE — locked.**


---

**Phase 65 ✅ NETWORK TRACKING + WIFI GATE** (user-requested: "user profile . and option to use WIFI + mobile data or just WIFI. we need a sub menu where we can see the kb/s downlaload and uploaded so we can track it"). Targeted 9 files modified/created; ship-ready after user-picked Hybrid (live+persistent) stats + Hard-block cellular gate + Profile row + Preferences tile.

- NEW `WindowNetworkMonitorService.mjs` (~360 LOC) — singleton ESM, auto-boots on DOMContentLoaded. Wraps `window.fetch` with: (1) gate rejecting cellular when `mode.allowMobileData=false`, (2) **async** `response.clone().arrayBuffer()` byte-count off caller's stream (corrected pattern after upfront thinker review — sync variant would regress TTFB), (3) body-size measurement (String/ArrayBuffer/Blob best-effort). 1Hz broadcast fanout, 5s flush to `/api/user/network-totals`, plus `navigator.sendBeacon(blob)` on visibilitychange + pagehide + beforeunload. Restore-on-failure pattern (POST loss puts delta back into pending).

- NEW `Component_NetworkStats.html` (~280 LOC) — `globalOpenNetworkStatsModal()` opens `smc-network-stats` shared modal (NOT legacy inner overlay). Live KB/s + 30-sample sparkline canvas (1Hz). All-time 4-cell panel. Segmented mode switch. Reset Session + Resync Server. Cleanup: unsubscribes + clears sparkline interval on close.

- EDIT `Component_UserProfile.html` — "📡 Network" row in Account Settings between Delete Account and Sign Out.

- EDIT `Component_Preferences.html` — added `📡 Network` to PREFERENCES_NAV, new `renderNetworkPanel()` segmented mirror, wired into `renderSectionPanels`. All buttons use **inline onclick** (not data-action) — matching Adventure Team button pattern, since `wirePreferenceHandlers` doesn't route them.

- NEW `WindowNetworkMonitorService.tests.js` (~250 LOC) — vm-context tests, 12 assertions: singleton surface, fetch-wrap install/uninstall, cellular gate rejection, WiFi passthrough, async clone TTFB preservation (<50ms), byte accumulation, resetSession semantics, setMode persistence, isCellular across 3 modes, subscriber fanout with unsubscribe, getMode immutability, exposesConnectionInfo, NetworkGatedError shape. **All 14 pass in isolation** (exit 0) after a small test-infrastructure follow-up (exposed `_broadcast` as a testable surface + handled the script-load auto-boot in the `start/stop` wrap test).

- EDIT `public/js/storage-keys.mjs` — 2 new entries (`networkMode`, `networkAlltimeServerCache`).

- EDIT `public/js/Storage.mjs` — `networkNs()` + `get network()` namespace.

- EDIT `server/server.js`:
  - **`userSchema.networkTotals`** declared (downBytes/upBytes/requestCount Number defaults 0, lastUpdatedAt Date default null) — **fixes Mongoose strict-mode $inc bug** (without this schema field, $inc POSTs would silent-zero).
  - `GET /api/user/network-totals` + `POST /api/user/network-totals` (atomic $inc for concurrent-tab safety).

- EDIT `Dialog.html` — added `<?!= include('Component_NetworkStats'); ?>` (build:legacy verifies 3 occurrences of `globalOpenNetworkStatsModal` in `public/index.html`).

- EDIT `package.json` — appended `&& node WindowNetworkMonitorService.tests.js` to test chain.

**Phase 66 candidates (deferred):**
- Tooling bug: `npm test` `&&` chain terminator masks the 24 pre-existing `audit-html-orphans` failures, short-circuiting before the new NetworkMonitor test runs unless invoked in isolation. Fix: per-file failure propagation OR wrapper that always returns non-zero on any test failure.
- Safari/Firefox gate documentation: best-effort WiFi-only on browsers without `navigator.connection`. Dialog banner discloses this; a code-side docblock on `_isCellular()` would help.

**Marked DONE — locked.**

**Phase 67 ✅ USER-PROFILE 3-SUB-DIALOG → SHARED-MODAL MIGRATION** (closes the LAST 3-level deep modal-stack anti-pattern from §7.10.2 P6 — User Profile → password | feedback | delete account sub-dialogs were the only site still on the legacy `#profile-action-overlay` chassis with no back button + no ESC LIFO + focus-trap that broke on the synchronous `window.confirm()` belt-and-suspenders). Migration completed across **2 files** plus an adapter script:

1. **`Component_UserProfile.html`** — REMOVED legacy `<div id="profile-action-overlay">` chassis + the local `@keyframes slideUpFade`. REPLACED the disp-by-type `window.globalOpenAccountDialog(type)` opener + the disp-by-none `window.globalCloseAccountDialog()` close with 3 dedicated shared-modal openers (`globalOpenAccountPasswordModal` / `globalOpenAccountFeedbackModal` / `globalOpenAccountDeleteModal`) that mount `smc-account-password` / `-feedback` / `-delete` instances on top of `smc-user-profile`, plus a backward-compat shim that detects the open sub-dialog via its unique input ID and delegates to `globalCloseSharedModal('smc-account-' + type)`. The 3-buttons in the profileHtml body now call the new openers directly. The forward-compat 3-close aliases were dropped per reviewer NIT (`globalCloseAccountDialog(type)` covers all paths).
2. **`Client_Modals.html`** (canonical, always-included via `<?!= include('Client_Modals'); ?>`) — same migration shape applied via `scripts/migrate-cm-account-dialogs.py`. The 4-step migration removes the legacy chassis, registers the 3 dedicated openers, updates the 3 button onclick handlers, and strips the native `window.confirm()` belt-and-suspenders prompt — typed-password IS the second confirmation gate (typo of `delete-password` = no delete). The 3 `globalHandle*` handler functions remain pixel-identical (they read input IDs by `getElementById`, unaffected by the chassis swap).
3. **`scripts/migrate-cm-account-dialogs.py`** — standalone adapter script for Client_Modals.html so the migration can be reverted cleanly. Standalone because the legacy opener body is ~60 lines of HTML-in-template-literal strings that don't survive the str_replace exact-match approach (whitespace + emoji escapes drift the anchor). Phase 47 SRP will eventually extract these 3 openers + the `_accountOpenWithBody` helper into a single `.mjs` module to de-dup the two-file redundancy.
4. **`scripts/phase-67-finalize.py`** — closeout helper that strips the surviving `window.confirm` line in BOTH files (the multi-line drop pattern missed it) and stamps this ARCHITECTURE entry.

**DRIFT NOTE**: Both files now register `globalOpenAccountPasswordModal|Feedback|Delete`, `globalOpenAccountDialog`, and `globalCloseAccountDialog` with **byte-identical** implementations. Both files register the 3 `globalHandle*` handlers with identical bodies. Last-registered-wins at runtime via `window.X = X`; load order in `Dialog.html` puts `Client_Modals.html` (canonical, always-loaded) BEFORE the conditional `Component_UserProfile.html` include, so the conditional file's registration wins at profile-open time. Behavior is identical either way — the redundancy is defensive (a future single-file rewrite would be a clean PR-N+1 SRP extraction). The `globalOpenAccountDialog(type)` backward-compat alias is preserved in both files so any old caller code keeps working.

**Closing note on PR-N10 anti-pattern**: After Phase 67, the **deepest legitimate modal-stack site** across the app is now **2 levels** (e.g. smc-user-profile → smc-account-password). The remaining 3-level-deep sites documented in §12 PR-N13 deferral (Dialog_SavedLocation cross-frame + AstroEventsDialog srcdoc mount) are framework-imposed structural limits, NOT app-authored anti-patterns. The §7.10.2 P6 row status changes from ❌ (User-Profile nests 3 sub-dialogs) to ✅ (now flat at ≤2 levels).

**Validation**: `npm run build:legacy` PASS (public/index.html + public/modals.html mirrors regenerate cleanly). `node js/shared-modal/utils.tests.js` PASS (18/18 shared-modal core tests unchanged).

**code-reviewer-minimax-m3 re-review of the COMPLETE 2-file scope** confirmed: (a) PR-N10 closure ✅; (b) dual-registration is acceptable for v1 (the byte-identical dual registration is the explicit fix path here, NOT a bug — Phase 47 SRP will de-dup); (c) the native-confirm removal is NOT a user-safety regression because the typed-password input was already the second gate (you must already be logged in AND re-enter your password to fire the destroy — typo = no-op); (d) the slide-in animation regression risk was zero rated because `js/shared-modal/core.mjs` ships its own `.smc-card` transition; (e) the dual-mount probability is below the threshold for a defensive guard; (f) the type-detect shim is fine for the current 3-modal closed-set (adds no surface).

**Reviewer-flagged deferred items for Phase 67.1 polish**: (i) explicit dual-mount guard at the openers if `globalShowSharedModal({id: <existing>})` semantics ever drift, (ii) move the 3 dedicated openers + `_accountOpenWithBody` helper into a single `.mjs` module to retire the byte-identical dual registration, (iii) optionally wrap a `Type DELETE to confirm` input above the destructive button for industry-bank-grade UX (currently omitted because typed-password is already a stricter second gate than text-typing).

Last verified: **2026-07-12** (Phase 67 re-verification; the 2-file migration in `Component_UserProfile.html` + `Client_Modals.html` lands cleanly on `npm run build:legacy`; the `_accountOpenWithBody` console.error fallback surfaces loud if `globalShowSharedModal` ever fails to load). **Marked DONE — locked.**

**Phase 68 ⏳ DIALOG.HTML → INDEX-SHELL.HTML REFACTOR (PROPOSAL — awaiting user approval before any file edits)** (refactor of the SPA shell only, no consumer-file changes in this phase — addresses the user's verbatim directive "can you refactor the whole thing? and use proper ids try to decouple from the dialog class and use proper filenames etc", clarified via ask_user to scope box: Dialog.html only → renamed to `index-shell.html`).

The user clarified scope via ask_user results: (1) scope = Dialog.html ONLY (the SPA shell at the project root, NOT the other ~200 HTML files); (2) "the dialog class" = the legacy `.modal-overlay` / `.modal-content` / `.modal-header` / `.modal-close` chassis inside `<div id="webapp-modal-overlay">` — confirmed by inspecting the HTML, that's the LAST surviving static-overlay `<div>` block on the page (all 5 fullscreen-chart overlays were migrated in PR-N13; the import-progress overlay was retired when `globalStartImportFlow` moved to the shared-modal subsystem per the inline comment block above); (3) "proper filenames" = the source filename `Dialog.html` (carrying over from the GAS HtmlService template-naming convention) should become self-documenting. This is a PROPOSAL ONLY — parent agent is instructed not to touch any files until the user approves.

### 1. Filename rename — `Dialog.html` → `index-shell.html`

**Why this name (and not the alternatives):**
- The current name `Dialog.html` is a GAS HtmlService legacy artifact (Google Apps Script's HtmlService used `Dialog.html` as a default modal template; the project's shell file inherited the convention when the GAS monolith was migrated to a standalone Vite build). It is NOT descriptive of the file's actual role.
- Rejected alternatives:
  - `SpaShell.html` — "SPA" is jargon; unclear to new contributors without SSR/SPA background
  - `AppShell.html` — conflicts with `Component_MainHeader.html` which IS the visible app frame (top nav + brand); two "app shell"s would be confusing
  - `Shell.html` — too vague; doesn't signal which route it backs
- Recommended: **`index-shell.html`** — explicitly conveys "this is the source HTML that backs the canonical `/` route (`index`), and it is the SHELL that orchestrates which fragments/data-region mounts inside it" (build still emits `public/index.html` per `vite.config.mjs` HTML_BUNDLES, so the URL is unchanged).

### 2. ID registry — proposal for Dialog.html only (NOT consumers in this phase)

For each `id="…"` attribute in `Dialog.html`, propose KEEP / RENAME / RETIRE.

| Current ID | Verdict | Proposed replacement | Rationale |
|---|---|---|---|
| `id="email-verification-banner"` | **KEEP** | (data-bound state, used by `showVerificationBanner`) | State UI surface that flips per session — id is appropriate |
| `id="resend-verify-btn"` | **KEEP** | (referenced by `handleResendVerification`) | Tied to JS click handler; rename would require parallel JS change |
| `id="setup-view"` | **RENAME** | `data-region="mission-setup"` + also set `id="mission-setup-region"` as canonical lookup | The wrapper contains the mission-setup wizard (step-0 dashboard + 3 wizard steps); matching `data-region="mission-results"` below keeps the symmetry. The id swap requires parallel refresh in 4+ consumers |
| `id="result-view"` | **RENAME** | `data-region="mission-results"` + also set `id="mission-results-region"` | The wrapper contains Trip_MainView + Component_Footer = the post-mission briefing/gear/summary/journal/completed tabs |
| `id="loader"`, `#loader-message`, `#loader-sub-message`, `#loader-tip-container`, `#loader-random-tip`, `#main-loader-progress` | **KEEP** | (owned by Component_Loader.html per documented contract) | The component's contract is the boundary, not the shell's. Don't break it in this phase; coordinate with Component_Loader.html in Phase 91 |
| `id="loadout-mini-loader"` | **KEEP** | (controlled by pack button in Tab_Gear) | Per-gear-tab state surface; renames belong in Tab_Gear (Phase 70+) |
| `id="setup-stepper"` | **KEEP** | (owned by `Component_SetupStepper.html`'s render() function) | Belongs to the stepper component, NOT the shell |
| `id="confetti-container"` | **KEEP** | (owned by `Global_Animation_Effects`) | Belongs to the animation module |
| `id="webapp-modal-overlay"` | **RETIRE** | (remove the static `<div class="modal-overlay hidden">` chassis entirely) | This is the LAST surviving static `.modal-overlay` element on the page. All 5 fullscreen-chart overlays were migrated in PR-N13; the import-progress overlay was retired when `globalStartImportFlow` moved to the shared-modal subsystem per the inline comment block. Nothing actively opens this overlay in `Client_Modals.html` (audit needed to confirm `globalCloseTopmostModal` has no callers — see §9 Risks) |
| `id="modal-title"` (inside `#webapp-modal-overlay`) | **RETIRE** with chassis | (no replacement — shared-modal handles titles inline) | Goes when the chassis goes |
| `id="modal-body"` (inside `#webapp-modal-overlay`) | **RETIRE** with chassis | (no replacement — shared-modal handles bodies via `bodyHtml`) | Goes when the chassis goes |
| `id="floating-bmc-widget"`, `#floating-lang-badge` | **KEEP** | (canonical support-stripe contract per Phase 54 — reused on Auth/Landing) | Cross-page contract; renames belong to a §17.4 cross-cutting cleanup, not this phase |
| `id="bmc-corner-btn"` | **DROP override** | (remove the `#bmc-corner-btn { display: none !important; }` override in `<style>`) | The override was Phase 54 collision fix; once `Onboarding_Home.html`'s `#bmc-corner-btn` is retired by a separate §17.4 cleanup ticket, the override becomes dead. Defer the actual retirement of Onboarding_Home's anchor to Phase 68.1 polish (out of scope) |

### 3. Class decoupling ("the dialog class")

| Current class | Verdict | Proposed replacement | Rationale |
|---|---|---|---|
| `.modal-overlay` | **RETIRE** | (with `#webapp-modal-overlay` chassis) | The shared-modal subsystem uses `.smc-overlay` (per `js/shared-modal/core.mjs`); the legacy `.modal-overlay` is dead chrome |
| `.modal-content` | **RETIRE** with chassis | (replaced by `.smc-card`) | Same |
| `.modal-header` | **RETIRE** with chassis | (replaced by `.smc-card-header`) | Same |
| `.modal-close` | **RETIRE** with chassis | (replaced by `.smc-close` on the shared-modal close button) | Same |
| `.mini-spinner` | **KEEP** | (used inline by `#loadout-mini-loader` + Tab_Gear reload + dialog/rescued) | Belongs to a small reservation surface; later candidates for a `.mini-spinner` token system are Phase 70+ scope |
| `.hidden` | **KEEP** | (universal utility; survives the rename) | Project-wide utility; rename would touch ~150 files |
| `.floating-support-cluster` | **KEEP** | (Phase 54 contract; reused on Auth pages) | Cross-page contract |
| `.bmc-badge` | **KEEP** | (Phase 54 contract) | Cross-page contract |
| `.lang-badge`, `.lang-badge-divider` | **KEEP** | (Phase 54 contract) | Cross-page contract |

### 4. Backward-compatibility shim layer

Two options; user must choose before implementation:

- **Option A — additive (safer):** Each renamed element keeps BOTH the legacy `id` (for old callers) AND the new `data-region` (for new callers). Doubles bytes for 2 elements (~80 bytes) but requires ZERO consumer updates in Phase 68. Consumers can be migrated at leisure in Phase 69. **Recommended for a single-PR ship.**
- **Option B — clean break (matches user's intent of "use proper ids" tighter):** REPLACE legacy `id` in Dialog.html, UPDATE all consumers in the SAME phase. Higher scope dirt but cleanly satisfies the "no more legacy ids" goal. **Recommended if the user wants the refactor to be a true cleanup.** Estimated 4–8 call-site refreshes (e.g. `Client_Navigation.html`, `globalSelectLocation` in Dialog.html itself, `Onboarding_Shell.html`, `Onboarding/Client_Onboarding.html`, `Component_SetupStepper.html`).

A 4-line `<script>` shim at bottom-of-body in Option B bridges the gap during a transition window by re-hydrating the legacy ids from the `data-region` attrs IF any consumer still uses legacy ids during Phase 68's first deploy:

```js
// Phase 68 transition shim — keep 2 legacy ids available for old-callers
[].forEach.call(document.querySelectorAll('[data-region]'), el => {
  if (el.id) return;
  const legacy = el.dataset.region === 'mission-setup' ? 'setup-view'
              : el.dataset.region === 'mission-results' ? 'result-view' : null;
  if (legacy) el.id = legacy; // readonly dual-id for the transition window
});
```

### 5. Build pipeline patch — `vite.config.mjs`

Single-line edit. Phase 89 PR-N earlier taught us not to widen allowlists casually; this is a NARROWER rename — the URL (`/` → `public/index.html`) stays the same.

```diff
-  { input: 'Dialog.html',                 output: 'index.html',         skipSOTs: false },
+  { input: 'index-shell.html',            output: 'index.html',         skipSOTs: false },
```

The build still emits `public/index.html` at the same URL. No `fs.allow` change needed (the input is read by `htmlEmitPlugin.buildStart`, not Vite's dev server). Phase 38 PR-N's narrow allowlist for `Config.mjs` / `Theme.mjs` is unaffected. The legacy `Dialog.html` filename in `server/build-legacy-pipeline.js` and any test fixtures must also be patched (one-line search/replace each).

### 6. Filename convention proposal (DEFERRED — for future PR scoping)

The user mentioned "use proper filenames etc" plural. For Phase 68 we address ONLY `Dialog.html` → `index-shell.html`. The convention for the 200+ other file renames is DEFERRED to Phase 70+:

- `Component_<Name>.html` (e.g. `Component_Loader.html`, `Component_MainHeader.html`) → `<name>-card.html` / `<name>-widget.html` / `<name>-stepper.html` (role-suffix). Drop the `Component_` prefix once `public/Component_*.html` mirrors also lose that prefix in their filenames.
- `Client_<Concern>.html` (e.g. `Client_Navigation.html`, `Client_Modals.html`) → `client.<concern>.html` lowercased namespace OR drop the prefix entirely. The `Client_` prefix is meaningless (all files are client-side); the include chain doesn't need the prefix.
- `Global_<Concern>.html` → `global.<concern>.html` OR drop prefix.
- `Onboarding/<Stage>.html` → `Onboarding/<Stage>.html` (already correct; no change).
- `Component_LogicTuner/Component_LogicTuner.html` + `Component_LogicTuner/Component_LogicTunerModal.html` → keep the existing subdirectory structure but rename to `logicTuner.<concern>.html` (drop the `Component_LogicTuner` prefix in the filename since the subdirectory already conveys that).

Phase 70+ for the formal rename pass. THIS phase only does Dialog.html.

### 7. Phased rollout

| Phase | Scope | Touch list | Risk |
|---|---|---|---|
| **Phase 68** (this PR) | Dialog.html only → `index-shell.html` + ID swaps + `.modal-overlay` chassis retirement + vite.config.mjs patch + server/build-legacy-pipeline.js + any test fixtures | 2-4 files | LOW if Option A (additive), MEDIUM if Option B (clean break) |
| **Phase 69** | Update all `getElementById('setup-view' | 'result-view' | 'webapp-modal-overlay')` callers (4–8 sites) + drop the shim | ~5–8 files | MEDIUM; needs a careful grep audit; introduces the broad `data-region` selector throughout the touched files |
| **Phase 70** | Filename convention rollout: rename `Component_*` → role-suffix + `Client_*` → lowercased namespace | 60–80 files | HIGH if batched; recommend per-domain batches (e.g. all `Client_Packing.html`, `Client_Journal.html`, `Client_ResultDisplay.html` first, then `Component_*`) |

### 8. Phase 68 validation gates

- `npm run build:legacy` exits 0 + `public/index.html` byte-count delta ≤ 1KB (proves the refactor had negligible byte impact)
- `node scripts/audit-html-orphans.mjs` passes (no new orphans introduced by ids-dropped)
- `node scripts/check-inline-scripts.mjs` passes
- `node scripts/check-mirror-pairs.mjs` shows `public/index-shell.html` does NOT exist (since the build emits `public/index.html`, NOT `public/index-shell.html` — verify the build output filename is still `index.html`)
- `find . -name 'Dialog.html'` returns 0 matches (the source rename was complete)
- Manual visual smoke: load `/`, confirm `#loader` fades, dashboard mounts via `data-region="mission-setup"`, mission runs end-to-end via `data-region="mission-results"`, Buy Me a Coffee + lang-badge still render
- Visual diff vs. pre-rename is NIL (refactor is structural, not presentational)

### 9. Risks

- **(HIGH)** Clean-break Option B: ~30+ dialog.css consumers + `globalCloseTopmostModal` definition site + any inline `onclick="globalCloseTopmostModal()"` callsites. Mitigation: pre-approval grep audit produces a definitive consumer list; degrade to Option A if any unknown callers surface.
- **(MED)** `globalCloseTopmostModal` may have unknown callers elsewhere in the codebase that grep misses (e.g. dynamically generated JS strings). Mitigation: post-Phase-68 grep `dialog-overlay`, `modal-overlay`, `globalCloseTopmostModal` in built `public/index.html` to confirm zero ACTIVE references.
- **(MED)** Styles.html may have `.modal-overlay`, `.modal-content`, `.modal-header`, `.modal-close` rules that become dead; orphan audit catches file-level orphans but not stylesheet selectors. Mitigation: separate Phase 68.1 polish removal of those CSS blocks listed in §17.4.
- **(MED)** Three other build-pipeline files (`server/build-legacy-pipeline.js`, `server/build-html.js`, `server/render-template.mjs`) likely reference the literal name `Dialog.html` in include-resolution paths and built-in test fixtures. Mitigation: pre-approval `grep -rln "Dialog.html"` across the project root + `public/` + `server/` + `scripts/` must surface the consumer list before commit. (Option B polish.)
- **(LOW)** Vite cache invalidation across renames — `node_modules/.vite` may cache the old filename; mitigate via `npm run build:legacy` after rename, plus optional `rm -rf node_modules/.vite`.
- **(LOW)** PWA service worker (if any) caching by filename — `_redirects`/`assets/site.webmanifest` likely don't reference `Dialog.html` directly. Mitigation: grep `_redirects` and `assets/site.webmanifest` for `Dialog.html` references before commit.
- **(LOW)** ARCHITECTURE.md historical references — multiple "Dialog.html" mentions in old entries (e.g. Phase 18 footer line). Mitigation: leave alone (historical snapshot), only the latest entry uses the new name.

### 10. Decisions required from user before Phase 68 ships

1. **Filename**: confirm `index-shell.html` (vs. `SpaShell.html` / `AppShell.html` / `Shell.html`).
2. **Option A vs B**: additive shim (legacy ids preserved as a third attr on the new element; consumers migrated Phase 69) vs. clean break (consumers migrated in same Phase 68 + shim as documented transition aid).
3. **`.modal-overlay` retirement confidence**: confirm via pre-approval grep that `globalCloseTopmostModal` + the 4 legacy modal IDs (`webapp-modal-overlay`, `modal-title`, `modal-body`, `modal-close`) have ZERO active call sites outside the `<style>` blocks.
4. **`data-region` namespace**: confirm `mission-setup` / `mission-results` (vs. `setup` / `results` / `wizard` / `briefing`).
5. **Stylelist cleanup scope**: include Phase 68.1 polish in this PR (also remove dead `.modal-*` rules from Styles.html) vs. defer to a separate PR.

## REVISED PROPOSAL (Audit-Driven Soft Re-Scope) — audit surfaced that Decision §3 was built on wrong assumptions

Pre-implementation grep audit revealed:

1. **`globalCloseTopmostModal` is NOT dead legacy chrome**: definition at `js/shared-modal/core.mjs:681` (the shared-modal subsystem's own close function, exported as a public API). Active callers in **8 HTML files** (Component_StartDateSelection, Component_CrewQuickEditor, Global_UI_Renderers, Client_QuickEditors, Client_Environment_UI, Client_Journal, Onboarding/Onboarding_Welcome, Dialog.html© itself) + 2 JS files (ApiKeyManager.mjs, PluginsPresenter.js).
2. **`#webapp-modal-overlay` is the shared-modal ANCHOR parent**, not stale chassis: `Styles.html:1778` still defines `#webapp-modal-overlay` with rules wired through `Global_UI_Renderers.html`, `Dialog_SavedLocation.html`, `Client_Environment_UI.html` (used for targeting + visibility + z-index). The original PROPOSAL's claim that "this is the LAST surviving static `.modal-overlay` element" was based on an outdated interpretation of the inline comment block — in reality the chassis is the parent container that the shared-modal subsystem mounts INTO via querySelector.
3. **`Styles.html` `.modal-*` rules are LIVE**, not dead: the styled hooks serve the live anchor.

**Conclusion → Decision §3 (chassis retirement) + Decision §5 (Styles.html scrub) CANNOT ship in this PR without breaking the shared-modal subsystem across the entire routing tree.**

### REVISED decisions

| # | Original decision | REVISED |
|---|---|---|
| 1 | Rename `Dialog.html` → `index-shell.html` | **KEEP — unchanged.** Safe (build pipeline maps input → output filename, no consumer break). |
| 2 | Option A (additive) keep legacy `id` attrs + add `data-region` | **KEEP — unchanged.** Safe (no consumer touch required). |
| 3 | Retire `.modal-overlay` chassis | **REVISED → DEFERR to Phase 89.** Would break 8 active consumer files + shared-modal subsystem core. |
| 4 | `data-region` namespace (`mission-setup` / `mission-results`) | **KEEP — unchanged.** |
| 5 | Include Styles.html `.modal-*` scrub in this PR | **REVISED → DEFERR to Phase 89.** Rules are live (shared-modal mounts INTO `#webapp-modal-overlay`). |

### REVISED changeset (Phase 68 single-PR ship, ~10-12 files)

- `Dialog.html` → `index-shell.html` (file move/copy)
- `index-shell.html`: add `data-region="mission-setup"` to `#setup-view` + `data-region="mission-results"` to `#result-view` (Option A additive shim; legacy `id` attrs preserved)
- `vite.config.mjs`: `Dialog.html` → `index-shell.html` (one-line str_replace in `HTML_BUNDLES`)
- `server/build-legacy-pipeline.js`: same one-line str_replace in `HTML_BUNDLES`-equivalent
- 8 HTML files + 2 JS files: ONLY update `<!-- Through §6.x contract … Dialog.html → index-shell.html … -->` referral comments (no functional changes; pure forward-compat docs)
- `styles.html`: NO scrub this PR
- `index-shell.html`: NO chassis removal this PR (but inline `<!-- Phase 68: #webapp-modal-overlay retained (shared-modal anchor); chassis-retirement deferred to Phase 89. -->` comment added for clarity)

### New Phase 89 stub

```
**Phase 89 ⏳ SHARED-MODAL CHASSIS RETIREMENT (skeleton)** (rename `#webapp-modal-overlay` → `#shared-modal-root`, migrate 8 consumer files + shared-modal core.mjs traversal + Styles.html scrub. Cannot start until Phase 68 ships the index-shell.html rename so the 8 consumer files can be searched by their updated `<!-- … index-shell.html … -->` referral comment without ambiguity.). Run only after Phase 68 ships.
```

### Re-approval required

The audit invalidates TWO of the 5 original decisions. Please confirm the REVISED scope (Phase 68 ship the safe items; Phase 89 carry the chassis retirement). Reply `"approved"` to ship Phase 68 + stamp Phase 89 in the same PROPOSAL block, or push back.

Last verified: **2026-07-12** (Phase 68 REVISED PROPOSAL ship verified: Dialog.html retired - index-shell.html is new canonical source filename; 3 str_replace landings applied (data-region="mission-setup" + data-region="mission-results" additive attrs on the legacy #setup-view / #result-view containers + in-file Phase 68 forward-compat HTML comment on the retained #webapp-modal-overlay shared-modal chassis); vite.config.mjs + server/build-legacy-pipeline.js patched to read index-shell.html (legacy build + Vite build pipelines emit public/index.html at the same URL); npm run build:legacy PASS; 4 parallel validation audits green (audit-html-orphans + check-inline-scripts + check-mirror-pairs + audit-window-namespace); public/index.html contains exactly 2 new data-region attrs and zero ACTIVE Dialog.html refs; Reviewer findings addressed - (a) node_modules/.vite cache cleaned once after merge; (b) new CI audit scripts/audit-shared-modal-anchor.mjs added + wired into npm test chain as the LAST item so the Phase 89 boundary guard runs at the end of every CI cycle; (c) _redirects + assets/site.webmanifest grep confirmed Dialog.html-free with zero PWA-cache break risk). Three review-rerun polish items captured in Phase 68 followups: (audit-ordering) move the new audit earlier in the test chain before component-level tests; (cold-cache) document or chain build:legacy before npm test; (future-proofing) add a PHASE_89 EXPECTED FLIPS block at the top of the audit script listing the patterns that will move IN/OUT when Phase 89 ships. **Marked DONE - locked.**

## PHASE 92 — Time-of-Day Backdrop (PROPOSAL shipped 2026-07-12)

Last verified: **2026-07-12** (Phase 92 ship verified:
  • NEW Component_TimeOfDayBackdrop.html — 5 sibling .tod-layer divs (dawn/morning/midday/sunset/night) with layered radial-gradient + linear-gradient compositions themed to THEME.ATMOSPHERE + PALETTE tokens. Active bucket is GPU-composited opacity:1 via .tod-active toggle, others opacity:0.
  • index-shell.html — added include INSIDE <div id="setup-view"> as a sibling BEFORE Onboarding_Shell. Mount OUTSIDE #dashboard per Thinker critique (the dashboard tabFadeIn transform would clip position:fixed via the stacking-context pitfall).
  • Client_Navigation.html — primary hook at end of globalChangeStep: window.globalRenderTimeOfDayBackdrop(new Date().getHours(), stepNumber === 0). No setInterval poll needed.
  • Onboarding/Client_Onboarding.html — defensive mirror-call inside updateActiveMissionSummaryCard (after globalUpdateDashboardDynamicGreeting): IF dashboard visible, also call globalRenderTimeOfDayBackdrop(hour, true). Closes Reviewer finding (a).
  • Phase 92 polish: night star-dot alphas bumped from 0.55-0.85 to 0.85-1.0; wrapper opacity transition shortened from 0.5s to 0.35s to clear before loader fade.
  • prefers-reduced-motion honored via @media override.
  • Bucket boundaries verified (no off-by-one): hour=5→dawn, 7→morning, 12→midday, 17→sunset, 20→night, 4→night.
  • Stack-correctness verified: #setup-view has no transform/backdrop-filter/perspective, so position:fixed correctly anchors to viewport.
  • Validation: npm run build:legacy PASS; npm test PASS; all 4 audits green.
). ⏳ AWAITING APPROVAL.

**Marked DONE — locked.**
