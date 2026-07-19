# Plan — Inverted data-driven build (v3)

## Goal
Stop maintaining static mockups as the "design source of truth" that real code
fails to match. Instead, **preload real app data once at component-load time**,
and have the dashboard (first screen), its panels, the trip designer, the active
trip workspace, and the (new) profile view all read from that single warmed
store. The mockups become reference snapshots / generated renders, not hand-built
fiction.

## Boot model (verified)
1. `src/views/index-shell.html` includes the shell + chrome mounts (Topbar/Footer/
   Rail) + view modules, then at `index-shell.html:1091` runs
   `fontsReady.then(() => window.globalMountShell())`.
2. `globalMountShell()` → `registry.executeAll()` → dispatches `canvas` →
   `globalMountDashboardView` (`DashboardView.mjs:1048`). **Dashboard is the first
   screen.**

The inversion hooks a data preload in **step 1.5 — before `globalMountShell()`**,
so data is warm before the dashboard paints.

## What already exists (no new repositories needed)
- Trips: `TripLogsRepository.getAll()` (`src/repositories/TripLogsRepository.mjs:94`)
- Gear: `GearRepository.getGearLibraryFull()` / `getMasterGearValues()` /
  `getAll()` (`src/repositories/GearRepository.mjs`)
- Forecast: `WeatherService` (`src/services/WeatherService.mjs`)
- User prefs / identity: `userPreferencesStore.js`, `window.__userIdentity`,
  `localStorage.td_user_profile`

## Views / panels inventory
| Mockup | Real artifact | Inversion status |
|---|---|---|
| `dashboard_mockup.html` | `DashboardView` (`.html`/`.mjs`) | ✅ bind to store |
| `trip_designer_mockup.html` | `TripDesignerView` | ✅ bind to store; demote `mock` |
| `active_trip_workspace_mockup.html` | `ActiveTripView` | ✅ bind to store; remove `mock` fallbacks |
| `panels_overview_mockup.html` | `src/panels/*` | ✅ bind to store |
| `user_profile_mockup.html` | **none** — only `src/panels/ProfilePanel.mjs` | ❌ MISSING VIEW → build `ProfileView` |

### Gear Optimizer vs Gear Closet (clarification)
- **Gear Closet** (`src/panels/GearClosetPanel.mjs`): inventory summary — pack /
  worn / consumable / total weight breakdown + category distribution. Reads
  `window.GearRepository.getAll()` (live already).
- **Gear Optimizer** (`src/panels/GearOptimizerPanel.mjs`): closet **stats** —
  item count, total weight, category breakdown + CTA. The inspector slot IS the
  full view (no separate destination). Reads the same gear source.
- Both already read live gear; the inversion just routes them through the shared
  preload store instead of each calling `GearRepository` independently (single
  warm cache, one refresh point).

## Isolation strategy (don't screw up `v3`)
- Branch: `git checkout -b feat/data-driven-inversion` off current `v3`.
- No new top-level folder. New store lives in `src/stores/` (currently only
  `userPreferencesStore.js`).
- Edits are additive + small swaps in existing modules (`index-shell.html`,
  `DashboardView.mjs`, `TripDesignerView.mjs`, `ActiveTripView.mjs`,
  `src/panels/*`). No `public/` edits (build regenerates it).

## Steps

### Step 0 — Branch + prep
- Create `feat/data-driven-inversion`.
- Audit the exact `state`/`designerState`/`draft` shapes each view expects, so the
  store exposes a compatible shape (binding = swap, not rewrite). This is the main
  prep risk.

### Step 1 — Shared preload store
- New `src/stores/appDataStore.mjs`:
  - `async preloadAppData()` — parallel: trips + gear library/master + live
    forecast (home/selected location).
  - accessors: `getTrips()`, `getGearLibrary()`, `getForecast()`, `getProfile()`.
  - `subscribe(fn)` + `refresh()` for re-render on data change.
  - Module-level singleton (one dashboard = one entry screen).

### Step 2 — Hook preload at boot (before mount)
- In `index-shell.html` bootstrap (near `:1091`, **before** `globalMountShell()`):
  kick off `preloadAppData()` in parallel with `fontsReady`; stash the promise so
  views can `await` it (or read the already-resolved store).

### Step 3 — Dashboard (first screen) reads store
- `DashboardView.mjs` `globalMountDashboardView` pulls hero stats / widgets /
  panels from `appDataStore` instead of synthesizing.

### Step 4 — Panels bind to store
- `GearClosetPanel`, `GearOptimizerPanel`, `WidgetPanel`, `ProfilePanel`, and the
  rest in `src/panels/*` read from `appDataStore` (single warm cache). Gear panels
  stop calling `GearRepository.getAll()` directly.

### Step 5 — Trip Designer binds to store
- `TripDesignerView.mjs`: replace hardcoded defaults (`:727`) + `mock` branch
  (`:1705`/`:2244`) with `appDataStore.getTrips()` / `getGearLibrary()` /
  `getForecast()`.
- `forecastSource: 'mock'` stays only as an explicit scenario-sandbox toggle, never
  the default.

### Step 6 — Active Trip binds to store
- `ActiveTripView.mjs`: route gear (`GearRepository.getAll()` at `:1336`/`:1346`)
  and `WeatherService` live calls (`:724`/`:747`/`:835`) through `appDataStore`.
  Remove `mock` fallbacks (`:871`/`:1112`/`:1128`) — live is the default; `mock`
  becomes an explicit test toggle only.

### Step 7 — Add missing Profile view
- `user_profile_mockup.html` has no real view. Add `src/views/ProfileView.html` +
  `ProfileView.mjs` that mounts into the `canvas` slot (same single-owner pattern
  as the other views), rendering from `appDataStore.getProfile()` (which resolves
  `window.__userIdentity` / `localStorage.td_user_profile`). Reuse the existing
  `ProfilePanel.mjs` markup builder so the panel and the view stay in sync.
- Wire the profile rail/nav entry to mount `ProfileView`.

### Step 8 — Retire static mockups as source of truth
- `proposal/*.html` mockups become reference snapshots / generated renders of the
  live views, not hand-maintained. No more "code vs mockup" reconciliation.
- Keep `user_profile_mockup.html` only until `ProfileView` (Step 7) is built.

## Verification (existing gates)
- `npm run build` (regen `public/`), grep for a real-data marker.
- `npm test` — extend `DashboardView.tests.js`, `TripDesignerView.tests.js`,
  `ActiveTripView.tests.js` to assert views render from the store, not
  placeholders/`mock`.
- `node scripts/audit-dashboard-ux.mjs`, `audit-html-orphans.mjs`.

## AGENTS.md guardrails
- Edit source (`src/`), never `public/`.
- Keep dashboard CSS in the view HTML (no FOUC).
- No `https://` + `<` on the same line (build-pipeline `//` trap).
- New i18n keys go in inline `i18nDict` (en + es), not externalized JSON.

## Open questions (resolve before Step 1)
1. Store scope: app-wide singleton vs per-shell-instance. Recommend singleton.
2. Refresh trigger: which handlers call `refresh()` (trip saved, gear edited,
   location changed)? Likely those three.
3. Profile view: full standalone view vs just promote `ProfilePanel` into the
   canvas slot. Recommend standalone `ProfileView` for parity with other mockups.
