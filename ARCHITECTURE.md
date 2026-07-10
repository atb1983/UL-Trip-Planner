# Architecture — Data, Theming, Fonts, i18n & Accessibility

> **Status:** Planning document. Not implemented. Tracks the work needed to make the
> app correct, efficient, and future-ready for themes / locales / fonts / a11y.
> Last updated: Phase 24 / PR 5 (final GAS-shim retirement — all 8 GAS emulation-layer globals plus `server/gas-shim.js` itself are now gone). See `server/migration-plans/renderTemplate-scriptlet-VM.md` for the migration history.

---

## 0. TL;DR

The app has three layers of data that flow into the UI, and right now each layer
has independent loading and caching logic that doesn't talk to the others. The
theme, fonts, locale, and accessibility story is also ad-hoc — the pieces exist
but they aren't first-class. This doc captures the concrete refactors that
would tighten all of it.

**Highest-leverage changes (do these first):**

1. ✅ **Centralize JSON5 fixture loading** behind one `config-loader.mjs` that
   validates + caches per-build. ~1 day of work originally; the file rename to
   `config-loader.mjs` (plus `server/build-html.js` → `server/build-legacy-pipeline.js`)
   SHIPPED (see §10 row 8k). Validation (`ajv`) and the
   `APP_CONSTANTS.SCORE_THRESHOLDS` mirror removal from `Config.mjs` are still pending.
2. **Add a `theme.css` token layer** that maps `THEME.PALETTE` to CSS custom
   properties, then rip the `rgba(...)` literals out of every HTML inline
   style. Required for dark mode and for theming to be tractable.
3. **Wrap localStorage access in a `storage.mjs` adapter** with TTLs and a
   single API surface. Prevents the 20+ files that all do their own
   `localStorage.getItem('trip_dialed_xyz')` from drifting.
4. **Add a real `i18n` module** with message catalogs. Even with one
   locale, the API surface makes the second locale a 1-day add instead of
   a 1-month audit.
5. **Audit a11y**: focus trap in modals, ARIA live regions for toasts,
   skip-to-content link, reduced-motion support. The HTML already has
   decent `aria-*` coverage but the interactive widgets are uneven.

---

## 1. Current State — What We Have

### 1.1 Data sources

| Source        | Where                                  | Loaded by                                | Cached how                       |
| ------------- | -------------------------------------- | ---------------------------------------- | -------------------------------- |
| MongoDB Atlas | `mongodb://.../trip-planner`           | `GearRepository.mjs`, `server.js`        | None (per-request)               |
| JSON5 SOTs    | `fixtures/*.json5`                     | `server/config-loader.mjs` (Node), build-time inline (browser) | None (re-read each import) |
| `process.env` | `.env`                                 | `Config.mjs` (`readEnv`)                 | n/a (immutable per boot)         |
| `localStorage` (client) | Browser storage               | 20+ files in HTML views + GearLogic/AllGear/... | None (per-call read)    |
| `sessionStorage` / `req.session` | Express session + browser | `server.js` (express-session)            | Built-in (mongo store)           |

> **Phase 24 / PR 5 status:** All 8 GAS emulation-layer globals (`PropertiesService` / `CacheService` / `UrlFetchApp` / `Session` / `Utilities` / `DriveApp` / `SpreadsheetApp` / `HtmlService`) have been retired. The 3 holdout `.mjs` consumers that previously reached for `PropertiesService` / `UrlFetchApp` (WeatherService, WeatherCoordinator, JournalService) ported to direct imports of `Utils/EnvKey.mjs#getApiKey` and `Utils/Net.mjs#httpFetch`. The template execution surface (marker resolution + recursive include + cycle detection + auto-escape) is owned entirely by `server/render-template-string.js`. See the closing cross-reference at the end of this doc + `server/migration-plans/renderTemplate-scriptlet-VM.md` for the full migration history.

### 1.2 Pain points (today)

- ✅ `Cache is just an in-process Map` — **ADDRESSED Phase 25** (`Utils/Cache.mjs`
  `createTtlCache()` exists as canonical helper; 3 presenters
  — AstroEventsService / LunarPhasePresenter / WeatherService — already
  migrated post-Phase 7. Remaining raw `Map()` usages in
  GearRepository.mjs (`alternatives`) and MissionWindowService.mjs
  (`nightMinsByDay`) are session state for transient per-request
  analysis, NOT caches — the docstring of `Utils/Cache.mjs` now has
  a `Cache vs session-state taxonomy` block to prevent future
  contributors from over-applying `createTtlCache()` to non-cache Maps).
- ✅ `JSON5 fixtures` — **CENTRALIZED** Phase 24. The
  former `server/json5-loader.js` is now `server/config-loader.mjs` (canonical,
  ESM-form; the `.js`→`.mjs` extension flip landed together with the CJS→ESM
  conversion); the former `server/build-html.js` is now `server/build-legacy-pipeline.js`.
  Browser-side `<script>`-tag injection still happens through the legacy pipeline.
  Validation (`ajv`) and removal of the `APP_CONSTANTS.SCORE_THRESHOLDS` mirror from
  `Config.mjs` are still pending; full plan in `server/migration-plans/pain-points-1-7.md`.
- 📋 `localStorage central API` — **DEFERRED-MULTI-TURN** Phase 25
  PR-B/C. 993 occurrences across 20+ files. Multi-PR effort scoped
  in the same migration plan.
- ⏭️ `i18n` — **SKIPPED per user direction this turn.**
- 📋 `No theme tokens as CSS variables` — **DEFERRED-MULTI-TURN**
  Phase 25 PR-D. HTML-heavy, ~1-2 days.
- 📋 `Self-host fonts` — **DEFERRED-PLAN** Phase 25 PR-E. Small
  isolated refactor across 5 HTML files once font files are procured
  (Inter + Outfit are SIL OFL — plan doc has download path).
- 📋 `a11y polish` — **DEFERRED-PLAN** Phase 25 PR-F. Focus-trap
  utility + live-region + skip-link, applied to 17 modal files.
  Tractable as 2-3 PRs.
- 📋 `No service worker` — **DEFERRED-MULTI-TURN** Phase 26+.
  Out of scope for the Phase-25 sweep — weeks of work for
  offline-first support.

---

## 2. Target Data Loading Hierarchy

```
                  ┌──────────────────────────────────────────────┐
                  │   Client (browser)                          │
                  │                                              │
   cold load ────►│  service worker cache ──► localStorage ──►  │  ◄── hot reload
                  │  (HTML/CSS/JS bundles)  (user data)         │
                  │                                              │
                  │           ▲                                 │
                  │           │ fetch                           │
                  └───────────┼─────────────────────────────────┘
                              │
                              │  HTTPS
                              ▼
                  ┌──────────────────────────────────────────────┐
                  │   Edge (Cloudflare / Vercel CDN)            │
                  │   - static assets (immutable, 1y)           │
                  │   - /api/* dynamic (no cache, or stale-     │
                  │     while-revalidate for read-only RPCs)    │
                  └──────────────┬───────────────────────────────┘
                                 │
                                 ▼
                  ┌──────────────────────────────────────────────┐
                  │   Server (Express on Node)                  │
                  │                                              │
                  │   server-side cache  ◄── in-process LRU      │
                  │   (Redis-ready)        (30s-10min TTL)       │
                  │           ▲                                 │
                  │           │                                 │
                  │   config-loader.mjs  (JSON5 SOT, validated) │
                  │           ▲                                 │
                  └───────────┼─────────────────────────────────┘
                              │
                              ▼
                  ┌──────────────────────────────────────────────┐
                  │   MongoDB Atlas                             │
                  │   collections: trips, trip_logs,            │
                  │   favorite_places, gear_logic_rules,        │
                  │   feedbacks, users                          │
                  └──────────────────────────────────────────────┘
```

### 2.1 Per-resource-type rules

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

### 2.2 The "single API per layer" rule

Every cache layer exposes ONE function per resource type — no "fast path"
that bypasses the cache, no "direct DB read" for emergencies. This means
invalidation works (one place to bust) and the storage strategy can
change underneath without rewriting call sites.

```js
// server-side: src/server/storage/trips.mjs (future)
export async function getTripsForUser(userId) {
  return cache.getOrLoad(`trips:${userId}`, 60_000, () =>
    db.collection('trips').find({ userId }).toArray()
  );
}

// client-side: src/client/storage/trips.mjs (future)
export async function getTripsForUser(userId) {
  return localFirst(`trips:${userId}`, 86_400_000, () =>
    fetch(`/api/trips?userId=${userId}`).then(r => r.json())
  );
}
```

---

## 3. JSON5 Configuration — Centralize

### 3.1 Today

```
fixtures/
├── score-thresholds.json5         (173L, advisory / safety thresholds)
├── advice-content.json5           (129L, recommendation copy)
├── weather-gear-config.json5      (338L, weather → gear rule engine)
├── gear-weight-estimates.json5    (166L, per-item kg lookup)
└── nutrition-config.json5         (133L, kcal / hydration rates)
```

Each is loaded by:
- **Server (Node):** `server/config-loader.mjs` dynamic-imports on first
  read. `Config.mjs` does `await loadJson5()` at module top-level (the loader
  is pure ESM after PR-2's CJS→ESM conversion; sync CJS callers reach it via
  `require(esm)` interop, stable in Node 22.12+).
- **Browser:** `server/build-legacy-pipeline.js` inlines as
  `<script>window.SCORE_THRESHOLDS = {...};</script>`. Vite handles
  re-inlining in dev via `inlineJSON5Config` plugin.

**The drift risk:** the comment in `score-thresholds.json5` says "this
file is the source of truth; Config.js will be regenerated from it on
the next refactor pass — do NOT edit both sides." That refactor hasn't
happened, and `APP_CONSTANTS.SCORE_THRESHOLDS` is still in `Config.mjs`
as a hard-coded mirror. Two sources of truth is a bug waiting to
happen.

### 3.2 Target: One loader, one path, one mirror

✅ Phase 24 delivered the file rename (precursor to all 5 steps below): `server/json5-loader.js` is now
`server/config-loader.mjs` (with `.js` → `.mjs` extension flip and a full
CJS → ESM conversion).Validation (`ajv`), frozen-object exposure, and `globalThis.X` mirroring are still pending for the full §3.2 ambition:

1. Reads each fixture once at boot.
2. Validates against a JSON Schema (use `ajv` — already in npm
   ecosystem, ~50KB).
3. Exposes a `getConfig(name)` function that returns the frozen object.
4. Mirrors the validated config to `globalThis.X` AND `context.X` for
   classic-script consumers (existing pattern from server.js's Phase 2
   block).
5. Drops the `APP_CONSTANTS.SCORE_THRESHOLDS` mirror from `Config.mjs`.
   The fixtures become the only SOT; `APP_CONSTANTS` retains everything
   else.

### 3.3 Validation schema

`fixtures/score-thresholds.json5` already has a `_meta` block with
`schemaVersion`, `consumedBy`, and `units`. Promote this to a real JSON
Schema file:

```json5
// fixtures/score-thresholds.schema.json
{
  "type": "object",
  "required": ["WIND_ADVISORY", "WIND_CRITICAL", "RAIN_ADVISORY",
               "THERMAL_CRITICAL_HIGH", "PACK_WEIGHT_LIMIT"],
  "properties": {
    "WIND_ADVISORY":   { "type": "number", "minimum": 0, "maximum": 200 },
    "WIND_CRITICAL":   { "type": "number", "minimum": 0, "maximum": 200 },
    "RAIN_ADVISORY":   { "type": "number", "minimum": 0, "maximum": 100 },
    "RAIN_CRITICAL":   { "type": "number", "minimum": 0, "maximum": 100 },
    "THERMAL_CRITICAL_HIGH": { "type": "number", "minimum": -50, "maximum": 60 },
    "PACK_WEIGHT_LIMIT":     { "type": "number", "minimum": 0, "maximum": 50 },
    "UL_TARGET_WEIGHT":      { "type": "number", "minimum": 0, "maximum": 50 }
  }
}
```

If a fixture fails validation at boot, the server should fail loudly
(not silently fall back to defaults — the existing code's
`console.warn('[Config.mjs] JSON5 SOT load failed (non-fatal)')` is a
footgun).

### 3.4 Action items

- [ ] Add `ajv` to dependencies.
- [ ] Create `fixtures/*.schema.json` for each fixture.
- [x] ✅ Rename `server/json5-loader.mjs` → `server/config-loader.mjs` and
      add validation. (SHIPPED — `git log --follow -- server/config-loader.mjs`
      is the migration-history path. Validation still pending.)
- [ ] Remove `APP_CONSTANTS.SCORE_THRESHOLDS` + `APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES`
      from `Config.mjs` (the JSON5 loader now owns them).
- [ ] Add a `npm run validate-config` script that runs the loader in
      `--validate-only` mode (no server start) — useful in CI.

---

## 4. Theme System — Tokens, Not Literals

### 4.1 Today

`Theme.mjs` exports a JS object with PALETTE, SEMANTIC, GEAR_CATEGORIES,
ATMOSPHERE, VISUALIZATION. The HTML inline styles use `rgba(...)` literals
that don't reference the palette. Switching to a dark theme would mean
re-rendering every component.

### 4.2 Target: CSS custom properties as the SOT

Keep `THEME` in `Theme.mjs` for JS-side reads (the gear-category color
picker needs the JS object), but ALSO emit a `theme.css` at build time
that defines CSS custom properties:

```css
/* public/styles/theme.css (generated from Theme.mjs at build time) */
:root {
  --color-palette-white: #ffffff;
  --color-palette-blue-main: #3498db;
  --color-palette-orange: #e67e22;
  /* ... one var per PALETTE entry ... */

  --color-semantic-text-main: var(--color-palette-white);
  --color-semantic-success: var(--color-palette-green);
  --color-semantic-warning: var(--color-palette-orange);
  --color-semantic-critical: var(--color-palette-red);
  /* ... one var per SEMANTIC entry ... */

  --color-gear-strategy: #f1c40f;
  --color-gear-logistics: #e67e22;
  --color-gear-environment: #1abc9c;
  /* ... one var per GEAR_CATEGORIES entry ... */
}

@media (prefers-color-scheme: dark) {
  :root {
    /* same vars, different values */
  }
}
```

Then `client.js` (or whichever component renders the inline style) does:

```js
// Before (today):
style="background: rgba(46, 204, 113, 0.15); border: rgba(46, 204, 113, 0.4); color: #2ecc71;"

// After (target):
style="background: var(--color-gear-environment-15); border: var(--color-gear-environment-40); color: var(--color-gear-environment);"
```

The `THEME.GEAR_CATEGORIES['environment'].color` already exists in JS;
the `theme.css` is the same data in a form CSS can use. A future
`color-mix(in srgb, var(--color-gear-environment) 15%, transparent)`
would let the alpha be parameterised without pre-baking `--15` / `--40`
variants.

### 4.3 Dark mode

Two options:
- **Respect OS preference** via `prefers-color-scheme`. Zero JS, zero
  user config, just works for most users. Recommended for v1.
- **Manual toggle** in the user preferences. Requires persisting the
  choice in `users.preferences.theme = 'light' | 'dark' | 'auto'`.

Recommendation: ship the `prefers-color-scheme` variant first, add the
manual toggle in a follow-up.

### 4.4 Action items

- [ ] Add a `build-theme-css.mjs` script that reads `Theme.mjs` and
      writes `public/styles/theme.css`. Wire it into `npm run build`
      and Vite's dev plugin.
- [ ] Add a `theme-tokens.mjs` that exposes a tiny helper:
      `const style = tokens('gear-environment', { alpha: 0.15 })`
      that returns `background: var(--color-gear-environment); opacity: 0.15;`
      or `color-mix(...)`.
- [ ] Sweep the HTML inline styles (20+ files) to replace `rgba(46, 204, 113, 0.15)`
      with the token form. Use `code_searcher` to find all literal uses.
- [ ] Add `prefers-color-scheme: dark` overrides in `theme.css`.
- [ ] Add a theme toggle in `UserProfile` (follow-up — ship dark-mode
      auto first).

---

## 5. Font System — Self-Hosted, FOUT-Controlled

### 5.1 Today

`public/landing.html` (and others) have:
```html
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Outfit:wght@500;700;800;900&display=swap" rel="stylesheet">
```

External dependency. CLS during load. No preload, no fallbacks tuned
for the actual metrics of the web fonts.

### 5.2 Target: Self-host the variable fonts

Inter and Outfit are both open-source variable fonts. Self-hosting:

1. Download the variable woff2 (Inter: ~180KB, Outfit: ~120KB).
2. Drop in `public/assets/fonts/Inter-Variable.woff2` and
   `public/assets/fonts/Outfit-Variable.woff2`.
3. Declare in `theme.css` with `font-display: swap` + a metric-adjusted
   fallback (`size-adjust`, `ascent-override`, `descent-override`).
4. Preload the critical font (Inter) in the `<head>` of every page.

```css
/* theme.css */
@font-face {
  font-family: 'Inter';
  src: url('/assets/fonts/Inter-Variable.woff2') format('woff2-variations');
  font-weight: 100 900;
  font-style: normal;
  font-display: swap;
}

@font-face {
  font-family: 'Outfit';
  src: url('/assets/fonts/Outfit-Variable.woff2') format('woff2-variations');
  font-weight: 100 900;
  font-style: normal;
  font-display: swap;
}
```

```html
<link rel="preload" href="/assets/fonts/Inter-Variable.woff2" as="font" type="font/woff2" crossorigin>
```

### 5.3 Why not just keep the Google Fonts link?

- **External dependency** — fonts.googleapis.com can be slow / blocked
  in some regions. The app's brand promise is "works offline-ish".
- **Privacy** — Google sees every page load.
- **Variable fonts** — Inter Variable is one file for all weights;
  Google Fonts serves a separate file per weight, which is wasteful.

### 5.4 Action items

- [ ] Download Inter + Outfit variable woff2 files into
      `public/assets/fonts/`.
- [ ] Replace `<link rel="stylesheet" href="https://fonts.googleapis.com/...">`
      with the local `@font-face` in `theme.css`.
- [ ] Add the preload link in `index.html` and `landing.html`.
- [ ] Drop the Google Fonts link from `landing.html`'s `<head>`.

---

## 6. Localization (i18n) — Plan, Don't Pain Later

### 6.1 Why plan now, even with one locale

Adding i18n to an app that hard-codes English strings in 50+ HTML
files is a multi-week audit. Adding i18n BEFORE the strings are
duplicated is a 1-day setup. The cost asymmetry is huge.

### 6.2 Target: `i18n` module + message catalogs

```js
// src/i18n/index.mjs (future)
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

```json
// src/i18n/locales/en.json
{
  "briefing.title": "Mission Briefing",
  "briefing.subtitle": "Plan for {location} on {date}",
  "gear.added": "{item} added to your pack",
  "weather.alert.wind": "High winds expected ({wind} km/h) — pack a shell"
}
```

### 6.3 Where the strings live

Today: 50+ HTML files with hard-coded English. Target: every user-facing
string goes through `t('key')`. Server-rendered strings (the briefing
PDF, the email templates) go through the same catalog on the Node side.

The audit to find every English string is mechanical:
```bash
grep -rE '>[A-Z][a-zA-Z ]{4,}<' public/*.html | head -50
```

A pragmatic 80/20 plan:
1. Ship `i18n` module with `en` catalog only. Strings stay hard-coded
   for now, but the API surface exists.
2. Sweep the 20 most-trafficked strings (briefing titles, gear alerts,
   error messages) into the catalog.
3. Add `es` as the second locale to prove the system works.
4. Sweep the remaining strings over time.

### 6.4 Locale detection

Three signals, in priority order:
1. User preference (`users.preferences.locale` in MongoDB).
2. `localStorage.trip_dialed_locale` (anonymous visitor).
3. `navigator.language` (browser default, e.g. `en-US` → `en`).

```js
function detectLocale(user) {
  if (user?.preferences?.locale) return user.preferences.locale;
  const stored = localStorage.getItem('trip_dialed_locale');
  if (stored) return stored;
  const nav = navigator.language.split('-')[0]; // 'en-US' → 'en'
  return catalogs[nav] ? nav : 'en';
}
```

### 6.5 Action items

- [ ] Create `src/i18n/` with `index.mjs`, `locales/en.json`.
- [ ] Sweep the top-20 strings into `en.json` and replace inline with
      `t('key')`.
- [ ] Add `users.preferences.locale` to the MongoDB schema.
- [ ] Add a locale switcher in `UserProfile` (UI).
- [ ] Add `es` as the second locale (proof the system works).

---

## 7. Accessibility — Make It First-Class

### 7.1 Current state (audit checklist)

- [x] `aria-label` on icon-only buttons (mostly).
- [x] `role="button"` on clickable non-button elements (mostly).
- [x] `tabindex` on focusable elements (mostly).
- [ ] Focus trap in modals — NOT IMPLEMENTED. Tab key currently
      escapes the modal and goes to the page behind.
- [ ] ARIA live region for toasts — NOT IMPLEMENTED. Toasts are
      visually announced but screen readers don't see them.
- [ ] Skip-to-content link — NOT IMPLEMENTED. Keyboard users have to
      Tab through the entire nav.
- [ ] Reduced-motion support — NOT IMPLEMENTED. The `pulse-border`
      animation runs even when the user has `prefers-reduced-motion: reduce`.
- [ ] Color contrast audit — PARTIAL. The amber/blue palette is OK
      for AA on dark backgrounds but the gray-on-gray "dim" text
      fails AA in some places.
- [ ] Form labels — INCONSISTENT. Some inputs have `<label>`, others
      have only `placeholder`.

### 7.2 Focus trap in modals

Every modal currently in the app (saved-locations, lunar-phase, astro-
events, settings, etc.) needs:

```js
// pseudocode
function trapFocus(modalEl) {
  const focusable = modalEl.querySelectorAll(
    'a, button, input, select, textarea, [tabindex]:not([tabindex="-1"])'
  );
  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  modalEl.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      if (e.shiftKey && document.activeElement === first) {
        last.focus();
        e.preventDefault();
      } else if (!e.shiftKey && document.activeElement === last) {
        first.focus();
        e.preventDefault();
      }
    }
    if (e.key === 'Escape') {
      closeModal();
    }
  });

  first.focus(); // move focus into the modal on open
}
```

Wrap the existing modal-render path with this and every modal gets
focus trap for free.

### 7.3 ARIA live region for toasts

Add to every page:
```html
<div id="aria-live-polite" aria-live="polite" aria-atomic="true"
     style="position: absolute; left: -9999px; width: 1px; height: 1px; overflow: hidden;">
</div>
<div id="aria-live-assertive" aria-live="assertive" aria-atomic="true"
     style="position: absolute; left: -9999px; width: 1px; height: 1px; overflow: hidden;">
</div>
```

Then the toast helper:
```js
function toast(message, severity = 'info') {
  // visual toast
  showVisualToast(message, severity);
  // a11y toast
  const region = severity === 'error' ? 'aria-live-assertive' : 'aria-live-polite';
  document.getElementById(region).textContent = message;
}
```

### 7.4 Skip-to-content link

In every `<body>`:
```html
<a href="#main-content" class="skip-link">Skip to main content</a>
```
With CSS:
```css
.skip-link {
  position: absolute;
  left: -9999px;
  top: 0;
  z-index: 9999;
  padding: 12px 16px;
  background: var(--color-semantic-info);
  color: white;
  font-weight: bold;
}
.skip-link:focus {
  left: 0;
}
```

And mark the main content region: `<main id="main-content" tabindex="-1">`.

### 7.5 Reduced motion

In `theme.css`:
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

The existing `pulse-border` animation on the stale-data-notice will
honor this automatically.

### 7.6 Action items

- [ ] Audit + add focus trap to every modal (5 modals).
- [ ] Add the two ARIA live regions to every page; wire the toast
      helper to populate them.
- [ ] Add the skip-to-content link in every page; mark the main region.
- [ ] Add the `prefers-reduced-motion` block in `theme.css`.
- [ ] Run a color-contrast audit with `axe-core` (or similar) — fix
      the failing combinations.
- [ ] Add `axe-core` to a Playwright test that fails CI on new
      a11y regressions.

---

## 8. Service Worker (PWA / Offline)

### 8.1 Why

- **Cold load speed** — second visit is instant.
- **Offline drafts** — the user can start a mission in the backcountry
  with no signal, and it'll sync when they reconnect.
- **Brand** — "Trip Dialed" implies a backcountry tool. PWA is the
  right shape.

### 8.2 Scope

Phase 1 (ship after theme + i18n foundation):
- Cache the HTML shell + JS bundles.
- Network-first for `/api/*` (with offline fallback to a "you're
  offline" page).
- No background sync yet.

Phase 2 (later):
- Background sync for trip drafts.
- Push notifications for weather alerts.

### 8.3 Tooling

- `vite-plugin-pwa` for build-time SW generation.
- Workbox for the runtime caching strategies.
- Or hand-rolled if the build is small enough — `service-worker.js` is
  ~100 LOC.

### 8.4 Action items

- [ ] Decide: `vite-plugin-pwa` or hand-rolled.
- [ ] Add a manifest.json with the brand colors + icons.
- [ ] Add the SW registration in `index.html` and `landing.html`.
- [ ] Test offline behavior with Chrome DevTools "Offline" toggle.

---

## 9. Code Organization — SOLID Refactor Inventory

> **Status:** 📋 DEFERRED-PLAN. Tracks the breakdown of monolithic "god files" into testable, single-responsibility modules. See also `server/migration-plans/pain-points-1-7.md` for related legacy cleanup.

The application has accumulated files that violate **Single Responsibility** (SRP — multiple unrelated domains in one file) and **Interface Segregation** (ISP — too many `window.*` globals leaking out). The goal is to map each top offender to concrete extract targets before any module is split, so the refactor stays scoped and test-driven.

### 9.1 The Top God-File Inventory

A file is flagged "god-tier" when it has both **≥2,000 lines AND ≥20 distinct top-level callable symbols** (`window.X = fn` + function declarations). The "Mostly HTML" row is flagged for a different reason — script + inline-style sprawl, not JS class size.

| God File | Lines | Symbol mix | Status | Extract targets (SRP) |
|---|---:|---|---|---|
| `Component_AllGearManager.html` | **4,107** | 55 globals (52 `window.*` + 3 fn) | god-tier | `gearLibraryStore.js` · `gearValidator.js` · `gearImporter.js` · `filterEngine.js` |
| `Component_LogicTuner.html` | **3,221** | 63 globals (47 `window.*` + 16 fn) | god-tier | `logicRuleStore.js` · `tuningRuleEditor.js` · `bulkOpsEngine.js` |
| `Dialog_SavedLocation.html` | 3,200 | 2 fn + mostly inline markup | HTML god | Lift UI state out of markup into `savedLocationView.js` |
| `server/server.js` | 2,854 | ~43 prod RPC + 20 Phase-32 stubs ≈ 63 `context.X` attachments · 40 Express routes | god-tier | `routes/` · `rpc/dispatcher.js` · `rpc/migrationStubs.js` · `rpc/handlers/<domain>/` |
| `GearLogicManagerComponent.mjs` + `.js` | 2,706 × 2 | **mirror pair (DRY violation)** | dup | Deduplicate to one SOT (`.mjs`); retire the `.js` mirror |
| `Client_Journal.html` | 2,482 | 31 globals | god-tier | `journalWizard.js` · `journalDraft.js` · `journalShare.js` · `journalHistory.js` |
| `Component_Preferences.html` | 1,955 | many globals | god-tier | `userPreferencesStore.js` · `themeToggle.js` |
| `SituationReportView.mjs` | 1,945 | view layered | mixed | Split SIT-REP rendering from scoring math |
| `Client_Modals.html` | 1,834 | 20 globals | god-tier | Keep modal-opener orchestration; extract duplicated body concerns (auth/profile/share) |
| `Styles.html` | 2,915 | pure CSS | out-of-scope | *(tracked under Section 4 — Theme System)* |

> **Heuristic for the next sweep:** `grep -cE '^\s*window\.[A-Z]\w+\s*=\s*function'` per file. If the count is ≥ 20, the file is a god-tier candidate and SRP is almost certainly violated. Run against the whole tree before each Phase-8 refactor.

### 9.2 Drift Prevention

To prevent reconcentration after extraction:

1. **Line ceilings** — enforce `eslint max-lines` per file (≈600 for HTML component files; ≈400 for `.mjs` modules). Add an `npm run lint:size` script that fails CI on violation.
2. **Globals ceiling** — CI grep script flags any file that adds a new `window.X` outside an explicit allowlist in `eslint.config.mjs`. Allowlist excludes `Client_*` orchestration files; counts of accidental `window.X` in `Component_*` files drive the table above.
3. **Mirror-pair detection** — fail CI if any `.mjs` and `.js` for the same component diverge beyond a tolerance of `0` lines (harness in `scripts/check-mirror-pairs.mjs`; the post-Phase-22 migration has been a recurring offender).

### 9.3 Test Coverage Strategy

Each extraction changes the test surface. As logic exits `.html` scriptlets into pure `.js` / `.mjs`:

- **Unit-test on extraction day.** New pure domain functions (e.g., `gearValidator`, `filterEngine`) ship with corresponding `.tests.js` next to them, run via `node --test`.
- **Reduce E2E burden.** Move validation logic out of Playwright E2E (slow, brittle) into fast local Node assertions on the decoupled module.
- **Mirror-pair fixation = test consolidation.** When `GearLogicManagerComponent.{js,mjs}` collapses to one, the duplicate test files also collapse.

### 9.4 Recommended First Extraction & Audit Infrastructure

Three concrete steps in leverage order. **Do A first** to prove the SRP-extraction pattern works on a benign leaf node; **then codify** the guards in B so the next extractions inherit working CI rails; **then automate** §9.1 with C so the inventory never goes stale.

#### A. First concrete extraction (proof-of-pattern)

Pick **one** extract target from §9.1 and ship it as a paired `.mjs` + `.tests.js`:

- `gearValidator.js` + `gearValidator.tests.js` — pure domain function over gear library data
- `filterEngine.js` + `filterEngine.tests.js` — pure domain function over gear library + user filters

Both extractions are **lowest risk**: the source data flows are local (no RPC), the function signatures are pure (no side effects), and the existing call sites can be migrated in one symbol-level rename once the test suite is green.

Why these two first: they are **leaf-node SRP extractions** (no mutual dependencies, no dependencies on anything else inside `Component_AllGearManager.html` beyond their input args). This proves the §9.3 test strategy works before tackling anything that touches `window.*` or server calls.

**Pre-extraction checklist** (per function unit) before moving a `Component_*.html` body into a standalone `.mjs`:

- [ ] No `window.*` READS beyond a small allowlist (e.g. `window.GEAR_DATA` for read-only fixtures) — any other read is an implicit coupling that breaks in tests.
- [ ] No DOM access (`document.querySelector`, `document.addEventListener`, etc.) — parametrize via injected refs.
- [ ] No mutation of closer-captured top-level state.
- [ ] PURE: body has no observable side effects beyond its return value.
- [ ] After the extraction, verify via `npm run audit:god-files` that the source file's line count and globals count both drop below the §9.1 thresholds, and the new `.mjs` is well under 400 lines.

#### B. Drift prevention infrastructure (codify the rules from §9.2)

Wire the three §9.2 mechanisms as actual CI gates:

1. **`scripts/check-mirror-pairs.mjs`** — fail CI if any pair of `.mjs` + `.js` for the same logical component diverges beyond 0 lines (or beyond a documented tolerance). Reusable for ALL existing mirror pairs: `GearLogicManagerComponent`, `Component_Inspiration.{js,mjs}`, etc. Drop this script into the same `npm run check:all` script that runs lint + tests.
2. **`eslint.config.mjs` `max-lines` rule** — per file-class ceilings: ≈600 for HTML component files, ≈400 for `.mjs` modules. The current `eslint.config.mjs` has empty `rules: {}` per file-block (intentionally so lint doesn't fail-loud on the 1000+ pre-existing issues) — this is the natural extension point once the god-file extraction work begins producing measurable shrink.
3. **CI grep guard for new `window.X` declarations** outside an explicit allowlist. Lives in `eslint.config.mjs` as a `no-restricted-globals`-style rule with file-targeted overrides: `Client_*` orchestration files are allowlisted; accidental additions inside `Component_*` files block merge with a "you added a new global symbol" PR-comment hook.

Once all three guards land, any new accidental god-file growth fails CI at PR time.

#### C. Periodic re-audit (keep §9.1 honest)

Add `npm run audit:god-files` so the §9.1 inventory never goes stale:

```js
// scripts/audit-god-files.mjs (future)
import { execSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';

const ROOTS = ['Component_', 'Client_', 'Dialog_', 'server/server.js', 'GearLogicManagerComponent'];
const rows = [];
for (const entry of readdirSync('.')) {
  if (!ROOTS.some(r => entry.startsWith(r) || entry === r)) continue;
  if (!statSync(entry).isFile()) continue;
  const lines   = +execSync(`wc -l < ${entry}`).toString().trim();
  const globals = +execSync(`grep -cE '^\\s*window\\.[A-Z]\\w+\\s*=\\s*function' ${entry}`).toString().trim() || 0;
  if (lines >= 2000 || globals >= 20) rows.push({ file: entry, lines, globals });
}
console.table(rows.sort((a, b) => b.lines - a.lines));
```

Wire into `package.json` alongside the existing `lint` / `build` scripts. Run weekly in CI; pipe output into the §9.1 table on every doc-build so the human-readable doc stays automatically consistent with the source of truth.

### 9.5 Adjacent Code-Organization Concerns ("Similar" Smells)

God files are the headline SRP violation, but the same diagnostic lens applies to four smaller categories. Each is a multi-PR effort; flag with new Phase-8 rows (8g–8j below) when prioritising — but they don't block the §9.4 work above.

- **Test coverage gaps.** Several utils (`localStorage` adapter, `globalShowToast`, `globalShowErrorOverlay`) are referenced from 20+ files (§1.2 deferred plan) but never directly tested; failure modes surface only via Playwright E2E (slow, brittle). Apply the §9.3 "unit-test on extraction day" rule project-wide, not just for god-file extractions. **Phase 8j realization:** `scripts/audit-test-coverage.mjs` + `npm run audit:test-coverage` codify the test-coverage-gap signal as a CI-friendly reporter (mirrors Phase 8f / 8h / 8i pattern). First scan reveal (post-vite-mirror-skip): **50 source files in scope, 3 covered (6.0%), 47 missing `.tests.js` companions — 16 HIGH risk (Repositories / Services / Utils), 30 MEDIUM (root + `js/`), 1 LOW (`app.init.mjs`)**. Vite-external mirrors (`Config.mjs`, `Theme.mjs`, `PluginsPresenter.js` at root — canonical at runtime per `vite.config.mjs external:`) + same-dir `.js` / `.mjs` sibling mirrors (Phase 22 / 23 retroactive-cleanup artifacts) auto-skipped via basename walk; without the skip the count would inflate to 53 (4 spurious mirrors) and the % stat would drop ≈1pp.
- **Error handling consistency.** `globalHandleGlobalError`, `globalShowErrorOverlay`, `globalShowReportBugDialog`, `globalSubmitBugReport` appear to be redefined across `Global_Core.html` AND `Client_System.html` (DRY violation). One canonical error pipeline (server side: `server/server.js` error envelope at line 2721; client side: `Global_Core.html` toast + overlay) + clear re-export semantics would prevent future divergence.
- **Storage hygiene.** Beyond the §1.2 / Phase 25 PR-B/C `localStorage` adapter plan, the `localStorage.getItem('...')`/`setItem('...')` calls sprinkled across 20+ files imply an implicit key-namespace contract. Codifying the namespace map (e.g., `trip_dialed_*` prefix for user-scoped data, `insp_*` for inspiration cache, `journal_*` for draft state) inside the adapter is SRP-friendly follow-up. **Phase 8h realization:** `scripts/audit-localstorage-namespace.mjs` + `npm run audit:localstorage-namespace` codify the namespace map as a CI-friendly reporter (mirrors the `audit-god-files.mjs` + `check:mirror-pairs.mjs` pattern). First scan rewrote the §10 row 8h baseline: ~942 call sites, 140 distinct keys, **50 namespace-contract violators** (bare keys like `agm-filter-*`, `glm-filter-*`, `lastAdventureDismissed`, `sampleDataImported` that don't follow any of the 6 dominant prefixes — `plugin_*`, `journal_*`, `insp_*`, `gear_*`, `last_*`, `user_*`). The audit script does not block CI (exits 0 always); the namespace contract becomes enforceable once the §1.2 PR-B/C adapter consolidates storage behind one surface.
- **Window namespace surface (meta-ISP).** The ~150+ `window.X` declarations across all `Component_*.html` files form an implicit public API surface. Grouping them into a single signature document (or a typed `.d.ts`-like index) would apply Interface Segregation at the meta-level — future devs know exactly which `window.X` symbols are public-API vs. accidental leaks. Combined with §9.4.B rule 3, this becomes enforceable. **Phase 8i realization:** `scripts/audit-window-namespace.mjs` + `npm run audit:window-namespace` codify the public-API surface + drift signals as a CI-friendly reporter. First scan reveal (post-bundle-skip): **556 distinct `window.X` symbols, 1144 total refs across the project, with 221 drift candidates** (symbols declared in > 1 source file — `globalShowToast` is one example, declared in many HTML pages because it's a top-level helper). Includes a TypeScript-style `interface Window { ... }` declaration block as the meta-ISP discovery surface; downstream refactors can pin the surface and surface any "accidental leak" additions via the `# files` column (>1 = under split ownership).

---

## 10. Implementation Roadmap

| Phase | Deliverable                                                              | Effort | Blocker for        |
| ----- | ------------------------------------------------------------------------ | ------ | ------------------ |
| 6a    | Centralize JSON5 config loader + validation                              | 1 day  | i18n, theme tokens |
| 6b    | CSS custom-property theme layer + `theme-tokens.mjs`                     | 2 days | Dark mode, i18n    |
| 6c    | Sweep HTML inline styles to use tokens                                    | 2 days | Brand consistency  |
| 6d    | Self-host Inter + Outfit variable fonts                                   | 0.5 d  | CLS, offline       |
| 6e    | `i18n` module + `en.json` + top-20 string sweep                          | 2 days | Second locale      |
| 6f    | A11y audit + focus trap + live regions + skip link + reduced motion      | 2 days | WCAG AA            |
| 6g    | `localStorage` adapter (`storage.mjs`) with TTLs                         | 1 day  | PWA, offline       |
| 6h    | PWA shell (SW + manifest)                                                | 1 day  | Offline            |
| 7a    | Dark mode (auto via `prefers-color-scheme`)                              | 0.5 d  | User pref toggle   |
| 7b    | Second locale (`es.json`) to prove i18n works                            | 1 day  | More locales       |
| 7c    | Background sync for trip drafts                                          | 2 days | True offline UX    |
| 8a    | Decompose `Component_AllGearManager.html` → 4 modules (+ drop 55-globals leak) | 3 days | unit-testability   |
| 8b ✅ | Retire 5 legacy `.js` mirror files (Phase 22 retroactive cleanup) — `GearLogicManagerComponent.js` (2,706L), `AdviceEngine.js` (890L), `Component_Inspiration.js` (290L), `WeatherProcessingService.js` (664L), `server/render-template-string.js` (197L); migrated `JournalService.mjs:34` import from `.js` to `.mjs`; removed ~4,747 duplicate lines; `node scripts/check-mirror-pairs.mjs --strict` now exits 0 with only `PluginsPresenter.{js,mjs}` remaining (the `.js` variant is Vite-canonical per `vite.config.mjs` `staticFilesPlugin`); **PR 8 freebies** (follow-up) retired `PluginsPresenter.mjs` (the actual mirror) + renamed `server/render-template-string.mjs` → `server/render-template.mjs` after Phase 8b's `renderTemplateString` → `renderTemplate` function rename landed; `check-mirror-pairs.mjs --strict` now exits 0 with **ZERO** mirror pairs remaining; decompose GearLogicManagerComponent.mjs itself moves to Phase 8a god-file extraction row | **SHIPPED** | DRY + SRP materialized for 5 of 6 historical mirror pairs; `PluginsPresenter.mjs` retired by PR 8 freebies; `audit-window-namespace` drift count drops from 229 → lower (the `--exclude-dir=public/fragments` basename bug in §10 audit-bug fix is a separate Phase 8k follow-up) |
| 8c    | Decompose `server/server.js` → routes + RPC dispatcher + RPC handlers     | 2 days | SRP + handler tests|
| 8d ✅ | `scripts/check-mirror-pairs.mjs` — fail CI on `.mjs`/`.js` mirror divergence | **SHIPPED** | §9.2 rule #3 materialized |
| 8e ✅ | `eslint.config.mjs` `max-lines` per file-class (server: 800 · ESM Node: 1000 · GAS/browser: 2000) + `window.X` allowlist guard | **SHIPPED** | §9.2 rules #1 + #2 materialized |
| 8f ✅ | `npm run audit:god-files` script that regenerates §9.1 table from grep   | **SHIPPED** | keeps §9.1 inventory honest |
| 8g ✅ | Audit error-handler DRY (`globalHandleGlobalError` etc. duplicated across `Global_Core.html` + `Client_System.html`) | **SHIPPED** | within-file duplicate in `Global_Core.html` removed; `Client_System.html` keeps its own copy behind an inline `// Phase 8g` comment that names the separate-realm justification (cross-origin `window.parent` lookup is fragile across the iframe boundary); future unification is gated on the same-realm migration deferred to post-csrf-cleanup |
| 8h ✅ | File-namespace map for `localStorage` keys — `scripts/audit-localstorage-namespace.mjs` + `npm run audit:localstorage-namespace` + appended to `check:all` | **SHIPPED** | §9.5 category #3: first scan found 942 call sites, 140 distinct keys, 50 namespace-contract violators (`agm-*`, `glm-*`, bare form-state keys) |
| 8i ✅ | Single-window-API signature doc — `scripts/audit-window-namespace.mjs` + `npm run audit:window-namespace` + appended to `check:all`; emits markdown catalog + TypeScript-style `interface Window { ... }` block | **SHIPPED** | meta-ISP enforceability: first scan found 556 distinct symbols, 1144 refs, 221 drift candidates (post-bundle-skip) |
| 8j ✅ | File-coverage audit — `scripts/audit-test-coverage.mjs` + `npm run audit:test-coverage` + appended to `check:all`; emits markdown catalog with HIGH / MEDIUM / LOW risk ranks + pairing-convention drift section | **SHIPPED** | §9.5 category #1: first scan reveal: **50 source files in scope, 3 covered (6.0%), 47 missing `.tests.js` companions — 16 HIGH risk (Repos / Services / Utils), 30 MEDIUM (root + js/), 1 LOW (`app.init.mjs`)**. Vite-external mirrors (`Config.mjs`, `Theme.mjs`, `PluginsPresenter.js` at root) + same-dir `.js` / `.mjs` sibling mirrors auto-skipped via basename walk; without the skip the count would inflate to 53 and the % stat would drop ≈1pp. |
| 8k ✅ | **PR-2 backend rewires** (Phase 24 follow-up, see PR 8 freebies predecessor in row 8b). Renamed `server/render-template-string.mjs` → `server/render-template.mjs`; `AdviceEngine.mjs` → `WarningService.mjs` (basename now leads with the dominant exported surface); `server/build-html.js` → `server/build-legacy-pipeline.js`; `server/json5-loader.js` → `server/config-loader.mjs` (full CJS→ESM conversion with `.js`→`.mjs` extension flip in the same PR). Cascade coordinated atomically across `server.js` MIGRATED_FILES array, `vite.config.mjs` require path, `package.json` build:legacy script, and 4 affected test files, plus 6 docblock narrative updates across the cascaded `.mjs` / `.tests.js` files. | **SHIPPED** | 4 file renames + 1 CJS→ESM content conversion landed in 1 atomic PR. `node scripts/check-mirror-pairs.mjs --strict` continues to exit 0 with zero pairs. |

**Total phase 6: ~10 days of focused work. The wins are large:**
  mirror").
- Themes are tractable (add a palette, regenerate `theme.css`, done).
- A11y is no longer a fire drill before each release.
- i18n is a 1-day add per locale from here on.

---

## 11. Open Questions for the User

1. **Is dark mode auto + manual toggle the right priority**, or do you
   want the user-pref toggle from day one (and skip `prefers-color-scheme`)?
2. **Which second locale** would prove i18n end-to-end — Spanish
   (largest non-English UL/backpacking community) or something else?
3. **PWA scope** — full offline trip drafts is a 2-day effort after
   the i18n + theme foundation; do you want it in the same milestone?
4. **Font hosting** — do you want to drop the Google Fonts link
   entirely (privacy + offline) or keep it as a fallback for users who
   have a slow first paint?
5. **Config validation strictness** — fail-loud at boot (recommended
   for production) or warn-loud and fall back to defaults (current
   behavior, easier for dev iteration)?

---

## 12. Cross-References

- `PROJECT_GUIDELINES.md` — project's coding style + testing rules.
- `Config.mjs` — currently houses the JSON5 mirror that this doc says
  to remove.
- `Theme.mjs` / `Typography.mjs` — the JS SOT for design tokens.
- `fixtures/*.json5` — the JSON5 SOTs.
- `server/config-loader.mjs` ✅ RENAMED. The previous name `server/json5-loader.mjs`
  no longer exists; migration history: `git log --follow -- server/config-loader.mjs`.
- *(deleted in Phase 24 / PR 5)* `server/gas-shim.js` previously
  hosted a GAS emulation layer (8 globals: `PropertiesService`,
  `CacheService`, `UrlFetchApp`, `Session`, `Utilities`, `DriveApp`,
  `SpreadsheetApp`, `HtmlService`). The file is gone: the 3 holdout
  `.mjs` consumers (WeatherService / WeatherCoordinator / JournalService)
  were ported to direct imports of `Utils/EnvKey.mjs#getApiKey` and
  `Utils/Net.mjs#httpFetch`; the template execution surface (marker
  resolution + recursive include + cycle detection + auto-escape) is
  owned entirely by `server/render-template-string.js`. Server.js's
  `context` identifier survives as a `Proxy({}, {get, set,
  deleteProperty, has})` that forwards both reads and writes to
  `globalThis`, so the ~58 `context.X = Y` / `context.X` reads scattered
  through the boot sequence + safety-net stubs + `/api/rpc` dispatcher
  keep working unchanged.
