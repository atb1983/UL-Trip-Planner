# Saved Routes and Map View — Architecture & Consistency Audit

**Date:** 2026-09-12
**Branch audited:** `polishing`
**Type:** read-only consistency/feature audit (source trace + test runs)
**Environment caveat:** Windows `core.autocrlf=true` checkout. The repo stores LF; local working copies are CRLF, and `public/` is generated build output (gitignored) that can lag `src/`.
**Revision:** v3 (same date) — §1–§10 cover the panels/cards/widgets; **§11–§17 add the My Location widget key-requirement trace and the trip router audit (F18–F27)**. Issue status: F1–F17 are implemented in the stacked fix PRs #21 / #22 / #23 and F18–F27 in #24 (all unmerged at the time of writing); F12 remains open.

**Implemented in #24 (`fix/route-consistency-map`).** Every F18–F27 finding above is fixed in that PR: the `map` plugin key is now `optional` (no demo badge, no `⚠️ Configure key`, no "key required" copy for the keyless surfaces); `js/map-router.mjs` owns one key probe / coordinate cap / profile map / missing-key policy / error taxonomy / stale-response guard for both routers; the 50-coordinate cap is named in the UI and elevation requests are chunked; MapPanel stamps route requests; the Active Trip Route Map inspector reads the real `durationDays` draft + the canonical route assembler; and the My Location card's unused keyed Unsplash lookup is gone. F12 (map-panel duration precision, Low) is the only open finding.

---

## 0. Device ↔ account sync (2026-11)

Saved routes used to be device-only (`td_saved_routes`), so the library did
not follow the account: a route drawn on a laptop was invisible on a phone and
in another browser. It now follows the account **without changing the render
path** — every surface still reads the synchronous device store.

| Concern | Owner |
| --- | --- |
| Device store (every surface reads it) | `td_saved_routes` |
| Account copy | `server/rpc/saved-routes.js` → `saved_routes` collection |
| Reconciliation | `js/saved-routes-sync.mjs` (appDataStore domain `saved-routes`) |
| Delete safety | `td_saved_routes_deleted` tombstones, retried on the next hydration |
| Foreground check | `getSyncRevisions` (`server/rpc/sync-revisions.js`) — only domains whose counter moved re-hydrate |
| Write trigger | `saved-routes:save-requested` / `saved-routes:delete-requested` DOM events from the panel and action writers |

Merge rules: server fields win for the same id; local-only metadata (offline
map cache hints, transient UI state) survives; routes the account does not have
are uploaded once (first-device seed); a tombstoned id is never re-added from a
stale server read. The server stores the client-generated route id, so a
replayed save is an upsert, not a duplicate.

---

## 1. Scope & method

### Surfaces audited

| Surface | File |
| --- | --- |
| Saved Routes panel | `src/panels/SavedRoutesPanel.mjs` (2 627 ln) |
| Map panel | `src/panels/MapPanel.mjs` (4 164 ln) |
| My Location widget (registry id `DashboardMap`) | `src/views/widgets/MapWidget.mjs` |
| Trip Map Preview card (shared Designer + Active Trip) | `src/components/TripMapPreviewCard.mjs` |
| Active Trip Trip Route widget | `src/views/widgets/TripRouteWidget.mjs` |

### Shared engines traced

`js/route-importer.mjs`, `js/route-exporter.mjs`, `js/gpx.mjs`, `js/kml.mjs`, `js/elevation-profile.mjs`, `js/pace-engine.mjs`, `js/route-ui-helpers.mjs`, `js/units.mjs`, `js/route-actions.mjs`, `src/components/mapLeaflet.js`.

### Method

Source trace of each feature end-to-end (import → store → render → export → offline cache), cross-referencing the value each surface displays against its canonical source. Suites and audits were run; results are in §9.

---

## 2. Verdict

The architecture is sound: the surfaces share **one store** (`td_saved_routes`), **one importer/exporter**, **one elevation module** (`ElevationProfile`), **one stats aggregator** (`RouteUiHelpers.computeRouteStats`) and **one offline-cache engine** (`mapLeaflet`). Most surfaces honour those contracts.

However, the *feature contracts* are not fully consistent. Three issues are user-visible and one advertised capability does not exist. The unifying root cause: several surfaces **re-derive values from display strings or from fields in the wrong unit** instead of reading the canonical numbers.

- **F1** exports omit the actual route and its elevation.
- **F2** route `duration` is seconds in five surfaces and days in two.
- **F3** the Map panel persists unit-formatted display text as canonical numbers → Imperial users save miles/feet as km/m.
- **F4** KMZ import is advertised but cannot work (no unzip), while the app exports KMZ.

The offline map download/verify/delete pipeline, escaping, ownership checks, panel lifecycle cleanup and the shared stats aggregator are all in good shape (§6).

---

## 3. Demonstration: the same route across six surfaces

A route saved from the Map panel stores `{ distance: 14.2, ascent: 820, duration: 5400 }` — **km, metres, seconds** (the documented `td_saved_routes` contract; see `SavedRoutesPanel.mjs:2161` and `TripRouteWidget.mjs:149`).

| Surface | Distance | Ascent | Duration | Verdict |
| --- | --- | --- | --- | --- |
| Saved Routes detail | 14.2 km | +820 m | 1h 30m | ✅ |
| Export dialog summary | 14.2 km | +820 m | 1h30m | ✅ |
| Map panel stats | 14.2 km | +820 m | ~1h 30m | ✅ |
| AT Trip Route widget | 14.2 km | +820 m | 1h 30m | ✅ |
| Trip Designer route picker / applied chip | 14.2 km | — | **5400d** | ❌ F2 |
| Trip Map Preview card details strip | 14.2 km | 820 m | **5400d** | ❌ F2 |

And for a user whose unit preference is **Imperial**, the Map panel additionally persists `8.8` where it means km and `2,690` where it means metres (F3).

---

## 4. Feature consistency matrix

| Feature | Saved Routes | Map panel | Widgets / cards | Shared core | Verdict |
| --- | --- | --- | --- | --- | --- |
| Route store | `td_saved_routes` | same | same | one adapter, flat-first | ✅ |
| Duration unit | seconds | seconds | **designer + card: days** | `RouteUiHelpers.fmtDuration` (sec) | ❌ F2 |
| Distance/ascent persistence | numeric km/m | **re-parsed from display** | numeric | `Units.formatDistance/Elevation` | ❌ F3 |
| Export formats | GPX·KML·KMZ·PDF·JPG | same | — | one `RouteExporter` | ⚠️ F1 fidelity |
| Export content | — | — | — | waypoints only, no `<ele>`, no geometry | ❌ F1 |
| Import formats | GPX · KML · **KMZ broken** | same | — | one `RouteImporter` | ❌ F4 |
| Import cap | 1000 pts | 500 pts | — | parser `limit` | ⚠️ F6 |
| Truncation note | GPX only | GPX only | — | `KmlParser` omits `total` | ⚠️ F7 |
| Ascent | positive waypoint Δ | + ORS summary + **fabricated ramp** | `computeRouteStats` | `ascentFromCoords` | ⚠️ F5, F9 |
| Elevation profile | chart needs per-waypoint `.elev`; sparkline uses geometry z | geometry z, else waypoint | sparkline = shared module | `ElevationProfile` | ⚠️ F9 |
| Download / cache map | real SW cache + persisted hint | real SW cache, no hint | **not wired** | `mapLeaflet` warm/check/clear | ⚠️ F10, F11 |
| Map tiles | `_tileConfig` (osm / topo) | `_tileConfig` + user choice | **CartoDB / raw OSM** | `Config.tiles` | ⚠️ F11 |
| Unit preference honoured | yes | yes | **card: no** | `Units` | ⚠️ F16 |
| i18n | yes | **status/toasts hardcoded** | **location status hardcoded** | `globalT` | ⚠️ F13 |

---

## 5. Findings

### High

#### F1 — Export drops the actual route and its elevation
`js/route-exporter.mjs` contains **no reference to `routeFeature`**; every format builder uses `route.waypoints` only (`_buildGpx` :191, `_buildKmlString` :200, `_buildJpg` :320). `mapLeaflet.buildGpx` (`src/components/mapLeaflet.js:854-875`) emits no `<ele>`, and the KML builder writes altitude `0` unless `wp.elev` exists — yet the importer *reads* `<ele>` and KML altitude.

**Impact:** the exported GPX/KML/KMZ is a coarse polyline through the user's waypoints, not the route shown on the map, and elevation is lost. Export → import cannot round-trip. `route-actions.mjs:338` has the same limitation for its direct GPX path.

#### F2 — Route `duration` is seconds in five surfaces and days in two
`TripRouteWidget.mjs:149` documents the contract ("route.duration is stored in SECONDS"), and `RouteUiHelpers.fmtDuration(totalSec)`, `route-exporter._fmtDur(sec)`, `MapPanel._displayedRouteStats` and `SavedRoutesPanel._fmtDuration(totalSec)` all use seconds. But `tdFormatDuration(days)` (`js/views/trip-designer/form.mjs:37`) is applied to the route's `duration` in:

- `js/views/trip-designer/map.mjs:96` — route picker row (`tdBuildRouteRow`)
- `js/views/trip-designer/map.mjs:633` — applied-route meta chip (`tdRefreshRouteDetailsCard`)
- `src/components/TripMapPreviewCard.mjs:307` — preview card details strip (local `formatDuration(days)`)

`tdApplyRoute` stores the **raw** saved route (`map.mjs:528 canvasEl._tdRoute = route`, sourced from `tdReadSavedRoutes()` → `td_saved_routes`), so no conversion happens anywhere.

**Impact:** a 1h30m route renders as **"5400d"** in the designer route picker, the applied-route chip and the preview card. The existing tests mask this by passing `duration: 2`.

#### F3 — The Map panel persists unit-formatted display text as canonical numbers
`MapPanel._persistRoute` (`MapPanel.mjs:2780-2783`) and `_currentRouteForExport` (`:2216-2228`) take `distance/ascent/duration` from `_displayedRouteStats()` (`:2195-2210`), which does `parseFloat(distEl.textContent)` / `parseFloat(elevEl.textContent)`. Those nodes are populated by `_fmtUnitDist` / `_fmtUnitElev` (`:3587-3601`) → `Units.formatDistance` / `Units.formatElevation`, which return **miles / feet** under the Imperial preference (`js/units.mjs:66-104`).

**Impact:** an Imperial user saving a calculated route stores `8.8` as `distance` (interpreted as km) and `2,690` as `ascent` (interpreted as m) — ~1.61× and ~3.28× errors that propagate into Saved Routes, the export dialog, PDFs and the trip surfaces. Fresh draws use a raw metric string (`totalDist.toFixed(0) + ' km'`), so the *stored unit also varies by code path*.

#### F4 — KMZ import is advertised but impossible
The importer's picker accepts `.kmz` (`route-importer.mjs:205,351`; default `input.accept` at `:610`), the UI copy says "Import KML/KMZ", and `startWithFile` reads the file with `reader.readAsText(file)` (`:600`) before dispatching `.kmz` to `KmlParser.parse`. But `js/kml.mjs:35-40` states the caller must **decompress first**, and nothing in the repo unzips (no `JSZip` / `DecompressionStream` / `unzip`).

**Impact:** selecting a real `.kmz` yields "Invalid route file" / "No waypoints found". The exporter *writes* a STORE-only KMZ, so the app round-trips in one direction only. `docs/trail-features-completeness-audit.md` records the missing dependency (Route Import Beyond GPX, PR-TF.26) — but the UI still promises the format.

---

### Medium

#### F5 — The Map panel fabricates a linear elevation ramp
`MapPanel.mjs:3647-3656` writes `wps[w].elev = w * stepElev` — a perfectly straight climb — whenever an ORS result reports `elevGain > 0`. The honest path (`_attachWaypointElevation` / `_pushElevationData`, `:3192-3218`) runs afterwards and normally wins, but any later `_updateStats()` refresh (view switch, waypoint add/remove) re-runs `_updateStatsFromRoute` and re-applies the ramp with no correction.

**Impact:** fabricated per-waypoint elevation can feed the elevation readout, duration and the KML/JPG export path. This contradicts the codebase's explicit "never fabricate elevation" posture — the same file removed the fake-500 m fallback earlier.

#### F6 — Import cap and truncation skew the numbers
The same file is capped at **1000** points via Saved Routes (`SavedRoutesPanel.mjs:2153`) but at **500** via the Map panel (`MapPanel.mjs:2087 MAX_WP`). `js/route-importer.mjs:575-590` computes distance, duration and ascent over the **capped** list.

**Impact:** a long track imported through the two panels shows different — and understated — distance/ascent/duration. The cap note is shown, but the headline numbers are still the truncated ones.

#### F7 — KML truncation is silent
`GpxParser._finalize` returns `{ waypoints, truncatedTo, total }`; `KmlParser._finalize` returns `{ waypoints, truncatedTo }` with **no `total`**. `route-importer.mjs:563` derives `flow.totalWps` from `result.total`, so for KML it equals the capped length and `_capNoteHtml`'s `totalWps > wps.length` guard never fires.

**Impact:** KML files over the cap silently drop points with no "N of M" notice, unlike GPX.

#### F8 — Duration is activity-agnostic and pace constants disagree
Import duration is always `(km / 4.5) * 60` (`route-importer.mjs:579`) and imported routes are stored `transportMode: 'walk'` regardless of activity (`SavedRoutesPanel.mjs:2161`). The Map panel's pre-calc estimate is also `totalDist / 4.5` for cycle/car/bus (`MapPanel.mjs:3770`), while `PaceEngine.DEFAULT_BASE_KPH` is **5** (`js/pace-engine.mjs:41`) and the panel passes `WALK_SPEED_KPH = 4.5`.

**Impact:** a cycling import gets walking time; even walking time varies ~10% depending on which code path renders it.

#### F9 — Elevation chart and sparkline disagree
`SavedRoutesPanel._buildElevationChart` returns `''` unless **every** waypoint has `.elev` (`SavedRoutesPanel.mjs:977-985`). The route-row sparkline samples `ElevationProfile.extractPoints`, which prefers `routeFeature` geometry z-values and falls back to waypoint `.elev` (`js/elevation-profile.mjs:39-56`).

**Impact:** a route with ORS geometry but no per-waypoint elevation shows a sparkline and **no chart**; after F5, a fabricated ramp can populate the chart instead. (Also, the route's real ORS per-point elevation is available in `routeFeature` but unused by the chart.)

#### F10 — Offline-cache surface asymmetry
`routeBbox` prefers `route.waypoints` and only falls back to geometry (`mapLeaflet.js:1427-1434`), so a polyline that bows outside the waypoint bbox caches incompletely (the Map panel passes `feature`, but `routeBbox` ignores it). Separately, the Map panel warms with its **current** tile but persists no hint, while Saved Routes checks the **stored** `mapCacheTileId` (default `osm`).

**Impact:** a non-OSM map downloaded from the Map panel is reported "missing" in the routes list.

#### F11 — Preview maps bypass the shared tile config and the offline cache
- My Location widget: hardcoded CartoDB dark tiles (`MapWidget.mjs:239`).
- Trip Map Preview card: raw `tile.openstreetmap.org` (`TripMapPreviewCard.mjs:403`).
- AT Trip Route widget: raw `tile.openstreetmap.org` (`TripRouteWidget.mjs:524`).

None go through `mapLeaflet._tileConfig` / `createBaseLayer` (`mapLeaflet.js:1381-1389`, `Config.mjs:276-284`), so they ignore the user's tile choice and are outside the SW tile whitelist (`js/offline-cache.mjs:46`).

**Impact:** the preview maps go blank offline while the panels keep working; CartoDB is at least already used by the Weather map widgets, but none match the panels' tile governance.

---

### Low

#### F12 — Grade/ETA assume uniform segment spacing
`ElevationProfile.computeSegments` (`js/elevation-profile.mjs:97-107`) and `PaceEngine.timeAtDistance` (`js/pace-engine.mjs:70-100`) spread `totalKm` evenly across points by index, though GeoJSON vertex spacing is non-uniform (dense in bends and climbs). The "Next X km: N% grade" chip and the gradient ETA are therefore approximations of the geometry. The code comments acknowledge this.

#### F13 — i18n gaps
Hardcoded English, set via `textContent` (so `data-i18n` cannot rescue them):

- `MapPanel._setMapConnectivityState` / `_wireReliabilityStatus`: `'Offline — showing cached map data'`, `'Limited connection — map may load slowly'` (`:1824,1837`).
- `MapPanel._setMapLifecycleState`: `'Preparing map…'`, `'Loading map…'`, `'Map ready'`, `'Map unavailable'` (`:1844-1845`) plus the initial markup at `:634`.
- Map panel toasts: `'Search failed — check connection'` (`:1304`), `'Search timed out'` (`:1308`), `'Route cleared'` (`:4114`), `'… removed'` (`:3970`).
- My Location widget: `'Loading location info…'` (`MapWidget.mjs:280`) and `'Could not load location info.'` (`:374`) — the rest of that widget is translated.
- Trip Map Preview card: inline `aria-label='Open map fullscreen'` (`TripMapPreviewCard.mjs`).

#### F14 — Saved Routes activity picker survives unmount
`_activityPickerEl` (appended to `<body>`) is only closed on outside-click / Escape / selection; `SavedRoutesPanel.unmount()` resets the filter, overflow and actions elements but never calls `_closeActivityPicker()`. If the picker is open when the panel closes it stays on screen. (Its module-scope click/keydown listeners are attached once, so there is no listener stacking.)

#### F15 — My Location widget leaves stale a11y attributes
The populated branch sets `role="button"`, `tabindex="0"`, `aria-label` and `.dash-map-widget--clickable` on the slot (`MapWidget.mjs:_renderPopulated`). The empty branch of `mountMapWidget` rewrites `innerHTML` but never clears those attributes or `_dashMapOpenHomeWired`, so a re-mount into the empty state still announces as a button.

#### F16 — Preview card ignores the unit preference and has an asymmetric fallback
`TripMapPreviewCard.refreshRouteDetails` always formats km/m, while the panels honour `Units` (`_fmtUnitDist` / `_fmtUnitElev`). Its `descent` also has no fallback to `route.descent`, whereas `dist`/`ascent` fall back to the route fields; and it carries duplicated `formatDuration` / `waypointLabel` / `looksLikeCoords` copies of the designer's `td*` helpers (documented in the header) that must be kept in sync.

#### F17 — Assorted robustness
- `SavedRoutesPanel.getContent()` does `(r.distance || 0).toFixed(1)` — throws if a route's `distance` is a non-empty string (possible from imported data).
- Imported routes always persist `transportMode: 'walk'`.

---

## 6. What checks out

- **One store, one engine per concern.** `td_saved_routes` is canonical (flat-first with an adapter mirror and a `saved-routes:data:updated` event); the importer, exporter, elevation module, stats aggregator and offline-cache engine are each single-sourced and consumed through documented seams.
- **Escaping at every injection point.** `_esc` / `_escM` / `textContent` are used for route names, ids and waypoint names; no `alert` / `confirm` / `prompt`.
- **Offline maps are the strongest subsystem.** Real SW-cache truth (`isRouteCached` / `checkCacheCoverage` with a coverage ratio and 32-way concurrency), a two-phase fetch→verify progress, watchdog timeout, explicit `timedOut` / `cacheUnavailable` / `verifiedAll` handling, honest "Cached (partial)" states, and a real confirmed delete path — mirrored consistently across both panels.
- **Panel lifecycle cleanup** (sheet observers, timers, tracked `_docListeners`, inspector restore, `beforeunload`) is correct.
- **`RouteUiHelpers.computeRouteStats`** is a genuine single source for distance/ascent/descent in the preview card and AT widget.
- **The hand-rolled KMZ writer** (`route-exporter.mjs`) is byte-correct: local header / central directory / EOCD, STORE method, CRC-32, DOS date.

---

## 7. Recommended remediation order

1. **F2, F3** — silent data corruption / mislabelling. Fix the duration formatting wiring and stop re-parsing display strings (keep numeric stats in panel state, format only at render).
2. **F1, F4** — export the real geometry with elevation, and add a dependency-free STORE-only KMZ reader matching what the exporter writes.
3. **F5, F6, F7, F9** — remove the fabricated ramp; unify the cap and compute pre-cap stats; give `KmlParser` a `total`; let the detail chart consume geometry z.
4. **F10, F11** — cache bbox from geometry; persist the tile/zoom the Map panel warmed; route widget/card previews through `_tileConfig`.
5. **F8, F12–F17** — pace/uniform-spacing, i18n, picker close, widget a11y reset, unit-aware card, guards.

---

## 8. Test coverage gaps to add

- **Cross-surface "same route, same numbers" contract test** — duration unit, distance unit, ascent, across Saved Routes, Map panel, designer, preview card and AT widget.
- **Imperial-persist test** — assert the stored `distance` stays km and `ascent` stays metres when the unit preference is Imperial.
- **Export → import round trip** including geometry and elevation.
- **KMZ fixture round trip** against the exporter's own output.
- **KML-over-cap note** mirroring the GPX cap note.
- **No-fabrication regression** — a stats refresh must never mutate waypoint `.elev` into a linear ramp.
- **Cache-state agreement** between the panels; **tile-source assertions** for the widget/card previews.
- **My Location empty-remount a11y** test.

---

## 9. Verification commands

```bash
node src/panels/MapPanel.tests.js
node src/panels/SavedRoutesPanel.tests.js
node src/components/TripMapPreviewCard.tests.js
node src/views/widgets/MapWidget.tests.js
node src/views/widgets/TripRouteWidget.tests.js
node js/route-importer.tests.js
node js/route-exporter.tests.js
node js/units.tests.js
node js/elevation-profile.tests.js
node js/pace-engine.tests.js
node js/gpx.tests.js
node js/kml.tests.js
npm run lint
npm run audit:map-entrypoint
npm run check:mirror-pairs
```

**Baseline at audit time:** all of the above pass. The findings here are **not** covered by existing tests — notably, `TripMapPreviewCard.tests.js` passes `duration: 2`, which masks F2.

**Pre-existing, unrelated failures on this branch** (not caused by the audited surfaces): `src/panels/panel-content.tests.js` crashes with a `TypeError` and reports two DiscoveryPanel bulk-bar assertion failures; `src/shell/shell.tests.js` fails one rail `role="presentation"` assertion.

---

## 10. Out of scope for this document

- Any code fix for F1–F17 or F18–F27 (tracked as follow-up work; F1–F17 landed in the stacked fix PRs).
- The `customActivityName` / `customIntensity` legacy flat-key namespace migration (repo-wide, pre-existing).
- God-file decomposition of `MapPanel.mjs` / `SavedRoutesPanel.mjs`.
- The stale `public/` build output (regenerate with `npm run build`; never edit generated files).

---

# Addendum v3 — My Location widget & the trip router (2026-09-12)

**Trigger:** user report — *"the My Location widget is showing a map but it says that API keys required; when we show other maps (e.g. Set Location) I can see the map preview correctly."* Plus a request to audit the trip router.

**Status of v1/v2 findings at the time of writing:** F1–F4 fixed in PR #21, F5–F7/F9–F11 in PR #22, F8/F13–F17 in PR #23 (all stacked on `polishing`, not yet merged). F12 (uniform segment spacing) remains open and unchanged. The findings below are **new** and **unfixed**.

## 11. Scope

| Surface | File |
| --- | --- |
| My Location widget (registry id `DashboardMap`) | `src/views/widgets/MapWidget.mjs` |
| My Location *expanded* widget (registry id `MapFull`) | `src/views/widgets/MapFullWidget.mjs` |
| Widget ownership metadata (legacy registry) | `src/views/widgets/WidgetCatalogue.mjs` |
| Widget ownership metadata (unified gallery registry) | `src/widgets/widget-catalogue.mjs` |
| Plugin surface contract | `fixtures/plugin-surfaces.json5` |
| Dashboard slot → widget → plugin wiring | `src/views/DashboardView.mjs` |
| Key-status seam / demo badge | `src/utils/GlobalCore.html` (`PluginKeyAvailability`) |
| Missing-key banner | `src/components/ApiKeyWarning.html` |
| Trip router #1 (route builder, ORS) | `src/panels/MapPanel.mjs` — `_hasOrsKey`, `_attemptCalculate`, `_calculateRoute`, `_scheduleAutoRoute` |
| Trip router #2 (map modal, ORS) | `src/components/MapView.html` — `hasOrsKey`, `fetchRoute`, `maybeAutoFireRoute`, `drawStraightLineFallback` |
| Routing config | `src/utils/Config.mjs` (`MAP_CONFIG.routing`) |
| Server routing adapter | `server/api/providers.routes.mjs` (`/openrouteservice/route`, `/elevation`) |

## 12. Why a working map demands an API key — the trace

1. The dashboard `slot-map` slot mounts the **My Location** widget: `DashboardView.mjs:516` (`data-widget="DashboardMap"`), `:680` (`'slot-map': 'DashboardMap'`).
2. The **plugin that owns every map surface is `map`**, and it is the ORS-keyed plugin:
   - `fixtures/plugin-surfaces.json5:528-560` — `id: 'map'`, `tier: 'pro'`, `desc: '… + OpenRouteService foot-hiking routes. Free ORS key required.'`, plus the widget surface `{ slot: 'slot-map', span: 2, label: 'Map Preview' }`.
   - `DashboardView.mjs:581` (`WIDGET_PLUGIN_MAP['slot-map'] = 'map'`), `:1525` (`PANEL_MAP['DashboardMap'] = 'map'`).
   - `src/views/widgets/WidgetCatalogue.mjs:162-166` — `DashboardMap` meta carries `pluginId: 'map'`.
   - `src/utils/GlobalCore.html:614-622` — `PLUGIN_KEYS.map = { keyName: 'openrouteservice' }`; `computeStatus('map')` returns `available:false, demo:true` whenever the ORS key is not configured (`:644`).
   - `src/components/PluginsManager.html:48-50` — the same mapping, so the dashboard/lobby key surfaces report "OpenRouteService API Key".
3. **The widget itself needs no key.** `MapWidget.mjs` contains no key, demo or ORS string at all (verified: its only `key` identifiers are a localStorage cache key and event/`data-bind` keys). Its map is Leaflet over the shared tile config — `mapLeaflet.createBaseLayer(L, mapLeaflet.activeTileId())` with a raw-OSM fallback — the same keyless path the Set Location picker uses. Its Wikipedia summary goes through the keyless server proxy; its Unsplash photo through `cachedRpc('searchUnsplash')`, which the server answers with `''` when no key exists (`server/rpc/misc.js:140`).
4. **The keyed surfaces are the routing surfaces, which are separate components** but are treated as "the map":
   - `MapPanel` (opened by clicking the My Location widget, `DashboardView.mjs:1525`; by the Active Trip MAP button, `ActiveTripView.mjs:13485-13520`; and by Discovery/Favourites "Create route") renders the ORS demo badge: `MapPanel.mjs:701` `#mp-demo-badge`, title/aria *"OpenRouteService API key required for real routes — showing demo route."*, toggled visible at `:2732-2739`; `_attemptCalculate` (`:2960-2976`) blocks the calculation and opens `DemoDataDialog` (`:2940`).
   - `MapView.html` route mode (opened by `InsightCard.html:42` and `mapLeaflet.openMap` route callers) draws a dashed straight line and toasts *"Showing straight-line preview. Add an OpenRouteService key…"* (`MapView.html:1398-1406`, `:1411-1416`).

**Conclusion:** the map tiles, markers, elevation profile (Open-Meteo, keyless) and offline cache are all keyless and work; **only the route *line* needs OpenRouteService**. The app nonetheless attaches an ORS-key requirement to the *map* plugin, and therefore to the My Location widget (which is why it shows a map *and* asks for a key), while Set Location — which is not owned by that plugin — never does. That is the user-visible inconsistency, and it is structural rather than a single bad string.

## 13. Keyless vs keyed boundary

| Capability | Provider | Needs a key? | Notes |
| --- | --- | --- | --- |
| Base tiles (OSM / OpenTopo / Carto / Esri) | tile CDNs | No | `Config.mjs` `MAP_CONFIG.tiles`; SW tile whitelist |
| Wikipedia summary | `/providers/wikipedia/summary` | No | server-side proxy, proper UA |
| Local photo (Unsplash) | `searchUnsplash` RPC | Yes (server) | returns `''` when unset; the widget caches it but **never renders it** |
| Per-waypoint elevation | `/providers/elevation` (Open-Meteo) | No | also used for the auto-fill elevation step |
| Route line + real duration/ascent | `/providers/openrouteservice/route` | **Yes** | the only genuinely keyed map capability |
| Weather map tiles | `/providers/weather-map/tile` | Yes (OpenWeather) | different plugin, correctly labelled |

## 14. Findings (v3)

### High

#### F18 — The My Location widget is owned by the Pro, ORS-keyed `map` plugin even though it needs no key
Evidence: `WidgetCatalogue.mjs:162-166` + `DashboardView.mjs:581` + `fixtures/plugin-surfaces.json5:528` (Pro tier, "Free ORS key required").

**Impact:**
- A keyless location card is gated behind a **Pro** plugin: `WidgetRegistry._pluginUnavailable` (`WidgetRegistry.mjs:314-325`) clears the slot when `map` is off, and `widget-persistence._isLocked/_isPluginUnavailable` hide/lock the gallery card.
- Enabling the widget drags the ORS key demand into the widget's orbit (the plugin's key row, the plugin's demo state), which is exactly the reported "map is showing but it says API keys required".
- Conversely a paying user who only wants a location card must configure a routing key to satisfy the plugin's messaging.

**Fix shape:** give the keyless map surfaces their own ownership (a base/`system`-owned location widget, or split `map` into `map` (tiles/location, no key) + `map-routing` (ORS, keyed)), and let `slot-map` resolve to the keyless owner. At minimum, `PluginKeyAvailability` must not mark a purely-visual map surface as demo because *routing* is unconfigured.

#### F19 — Two routers for one job, with contradictory missing-key behaviour
The MapPanel route builder and `MapView.html` route mode both POST `/providers/openrouteservice/route`, both re-implement the key probe (`MapPanel.mjs:2936` `_hasOrsKey` vs `MapView.html:1364` `hasOrsKey` — byte-for-byte equivalent logic), and both format their own error copy.

| Concern | MapPanel router | MapView router | Agree? |
| --- | --- | --- | --- |
| Key probe | `__apiKeyStatus.openrouteservice.configured` | same | ✅ |
| Missing key UX | **blocks**, opens `DemoDataDialog` | **draws a dashed straight line**, info toast | ❌ |
| Profile | walk/cycle/car/bus → `foot-hiking`/`cycling-regular`/`driving-car` | hardcoded `Config.routing.profile` (`foot-hiking`) | ❌ |
| Stale-response guard | **none** | `routeRequestId` (`MapView.html:445`, `:1423-1432`) | ❌ |
| Error surface | key-invalid only, else generic toast | raw `e.message` in the toast | ❌ |
| Auto-route | debounced `_scheduleAutoRoute` (`:3053-3076`) | fires on open | ⚠️ |

**Impact:** the same missing key produces two different products; a cycling or driving trip opened through `InsightCard`/`MapView` gets a *walking* route; `MapPanel` can paint a stale route (see F23).

### Medium

#### F20 — Three names and two descriptions for one widget
- `fixtures/plugin-surfaces.json5:546` widget surface label: **"Map Preview"**.
- `src/views/widgets/WidgetCatalogue.mjs:162-166` (widget that actually mounts): **"My Location"** — *"Compact location info with Wikipedia summary and photo."*
- `src/widgets/widget-catalogue.mjs:64` + `js/i18n-dict.mjs:3169-3170` (gallery card): **"Map"** — *"Topographic map with planned route, waypoints, and GPX overlay."*

**Impact:** the widget gallery promises a route/waypoint map and the dashboard delivers a location card; search, chips and screen-reader names disagree; the click-through opens the ORS route builder (`PANEL_MAP['DashboardMap'] = 'map'`, `DashboardView.mjs:1525`) — a *third*, different surface.

#### F21 — The `API Keys Required:` banner is unreachable code
The banner is built by `globalCheckMissingApiKeys` (`ApiKeyWarning.html:34-129`) but its host element `#dashboard-api-warnings` **does not exist anywhere in the source tree** (verified by a repo-wide search), so `:83` `if (!container) return;` always short-circuits. The same is true of the per-plugin auth banner (`globalShowApiKeyWarning`, `:189`).

Related: `PluginKeyAvailability.applyDemoRender` (`GlobalCore.html:668-746`) — the per-card "Demo data" badge for dashboard/pref cards — has **no production caller** (only tests reference it); its only live consumer is `PluginKeyAvailability.refresh()` (`:777-800`) which targets `#map-view-modal`, not the widget.

**Impact:** the missing-key story is inconsistent *between layers*: the banner path is dead, the panel badge path is live, and the widget path has no key messaging at all. Determining "where the app asks for a key" is currently impossible from the code alone — which is why the reported symptom feels arbitrary.

#### F22 — The server caps a route at 50 coordinates; the client silently allows 1 000
The route schema allows 2–50 points (`providers.routes.mjs:10`), while the import/waypoint cap shared with the panels is `RouteImporter.maxWaypoints` = **1000** (`MapPanel.mjs:2121`, `:2131-2133`).

**Impact:** a 60-waypoint imported route cannot be routed at all. Manual *Calculate* shows the generic `panel.map.routeError` toast ("Could not calculate route."); the debounced auto-route runs with `{ quiet: true }` (`:3073`) and therefore shows **nothing at all** — the map keeps the straight-line estimate with no explanation. Neither message names the 50-point limit.

#### F23 — MapPanel has no stale-response guard (MapView does)
`_calculateRoute` (`:2995-3050`) writes `_routeFeature`, `_lastNumericStats`, the polyline and the details panel in its `.then()` with no sequence check; `_scheduleAutoRoute` can fire while a manual Calculate is in flight (`:3053-3076`), and the Calculate button is re-enabled while a request is outstanding.

**Impact:** a slower earlier response overwrites a newer one — the drawn line, stats and exported `routeFeature` can belong to the *previous* waypoint set. `MapView.html` solved exactly this with `routeRequestId` (`:445`, `:1423-1432`).

#### F24 — The Active Trip "Route Map" inspector reads draft fields that don't exist
`MapFullWidget.mjs` (registered `MapFull`; mounted into the AT inspector at `ActiveTripView.mjs:9465` → `#at-insp-map`, included via the AT inspector template at `:1258`) fills its tiles from `draft.distance || draft.tripDistance`, `draft.ascent || draft.tripAscent`, `draft.duration || draft.tripDays` and `draft.region || draft.origin` (`:50-58`). The `td_shell_designer_draft` payload the AT view reads (`js/views/trip-designer/wiring.mjs:74-115`) carries `origin`, `destination`, `activity`, `startDate`, **`durationDays`** and `distance` — and **no `ascent`, `duration`, `tripDays` or `region`**.

**Impact:** the AT "Route Map" inspector renders `--` for Ascent, `--` for Days and `--` for its region badge, and its "Distance" shows the *planned* trip distance rather than the loaded route's real distance. The Days tile can never resolve at all, because the draft's field is `durationDays` (every other consumer reads `draft.durationDays`). That is the same wrong-field class as F2/F3 on a fourth map-labelled surface; the card also hardcodes `' km'` / `' m'` / `' d'` suffixes (`:55-57`), ignoring the `Units` preference (F16 family).

### Low

#### F25 — Error taxonomy collapses at the client
`providerError` (`providers.routes.mjs:87-95`) distinguishes `PROVIDER_AUTH_FAILED` (502), `PROVIDER_RATE_LIMITED` (429) and `PROVIDER_UNAVAILABLE` (502), and the route handler additionally returns 409 `PROVIDER_KEY_MISSING` all-messages-preserved. `MapPanel` only matches `PROVIDER_AUTH_FAILED` / `'Invalid'` (`:3033-3040`); 429, 409 and 502 all render "Could not calculate route." with no retry/limit guidance. `MapView.html:1432` interpolates the raw server message into a toast.

#### F26 — Router ignores the trip's activity
Profile selection is transport-mode based only (`MapPanel.mjs:3005-3006`); the trip's `activity` (`hike`/`run`/`cycle`) never reaches the router, and `MapView` cannot even pass a transport mode (it always uses `Config.mjs:302-310` `profile: 'foot-hiking'`). ORS has no trail-running profile, so `run` legitimately maps to `foot-hiking` — but that decision is implicit and undocumented, and a `cycle` activity is walked.

#### F27 — Residual dead code in the fallback path
- `MapView.html:1398-1406` `drawStraightLineFallback` ends with an empty block (the toast moved to the caller) — harmless but misleading.
- `MapWidget._fetchUnsplash` (`:179-187`) requests a keyed Unsplash image that `_renderPopulated` never displays (only `wikiSummary` is rendered); the result is cached and discarded. Removing it would make the widget keyless end-to-end.
- The same widget's expanded card is `MapFullWidget.mjs` (registered `MapFull`), which labels itself **"Route Map"** — a fourth name for the `slot-map` surface (F20, F24).

## 15. Remediation order (v3)

1. **F18** — separate keyless map surfaces from the keyed routing plugin (ownership split or a keyless owner for `slot-map`). This is the root cause of the reported symptom.
2. **F19, F23** — extract one shared router module (key probe + fetch + sequence guard + fallback policy + profile map) and have both `MapPanel` and `MapView` consume it; pick **one** missing-key behaviour.
3. **F20, F24, F27** — one name and one description per widget across `fixtures/plugin-surfaces.json5`, both catalogues and the i18n dict; drop the keyed Unsplash call; make the expanded widget unit-aware.
4. **F21** — either restore the banner host or delete `ApiKeyWarning.html`'s banner path; give the widget an explicit (or explicitly absent) key story.
5. **F22, F25, F26** — surface the coordinate cap and the provider error class in the UI; thread the trip activity/transport mode into the router.
6. **F24** — point the AT Route Map inspector at the real route/draft fields (`durationDays`, the saved route's distance/ascent) and make it unit-aware.

## 16. Coverage gaps to add (v3)

- **Ownership contract test** — the My Location widget's owning plugin has no key requirement, and a keyless map surface is never reported demo.
- **Router parity test** — both routers use the same key probe and the same missing-key behaviour (or only one router exists).
- **Stale-response test** — an out-of-order route response must not overwrite the newer route/stats.
- **Over-cap route test** — >50 coordinates produces an explicit, localizable message (and the quiet auto-route does not fail silently).
- **One-name-per-widget test** — fixtures label, legacy registry label, gallery label and i18n key agree for `slot-map`.
- **Widget keyless test** — `MapWidget.mjs` performs no keyed request (guards F27).
- **AT Route Map inspector test** — the four tiles resolve from the draft/route fields (guards F24).

## 17. Verification commands (v3 additions)

```bash
node src/views/widgets/MapWidget.tests.js
node src/views/widgets/WidgetRegistry.tests.js
node src/widgets/retired-dashboard-widgets.tests.js
node src/widgets/ids.tests.js
node server/api/providers.routes.tests.js
node scripts/audit-api-key-boundary.tests.js
node scripts/audit-server-routes.tests.js
npm run audit:window-namespace
npm run audit:uikit
```

**Baseline:** these suites pass today; nothing above is covered by them. `MapWidget.tests.js` and `WidgetRegistry.tests.js` assert mount/unmount/lifecycle, not ownership or key behaviour.

---

# Addendum v4 — four more user-reported bugs on the same surfaces (2026-09-12)

Reported after the v3 addendum, all reproduced from the code. Fixed in `fix/route-consistency-map` (PR #24), commit `e147057d`.

#### F28 (High) — A new route opened onto the previous route's overlays
`src/components/mapLeaflet.js` + `src/panels/MapPanel.mjs` + `src/panels/SavedRoutesPanel.mjs`.

The inline map is a singleton (`#map-view-modal`) whose container the shell never rebuilds, so `MapView.openMap` reuses the same `L.Map` across panel mounts. Every consumer therefore inherited the previous one's layers, and `MapPanel._initInlineMap`'s `onReady` only rendered waypoint markers when `_panelState.waypoints.length` was non-zero (`MapPanel.mjs:1919`) — a brand-new route (0 waypoints) never cleared the previous consumer's `mi._mpWpGroup` / `mi._mpRoute`, and the Saved-Routes preview (`mi._srPreviewGroup`) left them up too.

**Impact:** "creating a new route shows the previously shown waypoints" (the report), with the old route still fitted in view.

**Fix:** new `mapLeaflet.clearRouteOverlays(map)` drops every panel-owned route overlay (`_mpWpGroup`, `_mpRoute`, `_mpStepMarkers`, `_mpDistMarkers`, `_mpStepTooltip`, `_mpPendingMarker`, `_mpElevHoverMarker`, `_srPreviewGroup`) and nulls the slots; the Map panel calls it on every boot and renders markers unconditionally, and the Saved-Routes preview clears before drawing.

#### F29 (High) — Saving a route still prompted "Discard changes?"
`src/panels/MapPanel.mjs:2835` (`_persistRoute`).

The save path wrote the route to `SavedRoutesPanel.saveRoute` but never adopted it: `_originalWaypoints` kept the entry snapshot, so `_hasUnsavedChanges()` (`:69`) stayed true for the rest of the session. The close guard / `beforeunload` (`:1573`) therefore fired over a clean save — and a second save would have created a duplicate, because `_editRouteId` was still null. (The close guard was a monkey-patch of `globalRightInspector.close` at the time; since v16 it is the shell-consulted `beforeShellNav` hook — same contract, see Addendum v16.)

**Fix:** a successful save re-snapshots `_originalWaypoints`, sets `_editRouteId` to the persisted id and leaves new-route mode, so the guard clears and the next save updates.

#### F30 (Medium) — "Partial offline coverage" on a route that was never downloaded
`src/panels/SavedRoutesPanel.mjs:346` (`_refreshCacheBadges`).

The badge and the detail CTA derived their state from `mapLeaflet.isRouteCached`, which counts the *shared* SW tile cache: tiles fetched by ordinary browsing inside the route's bbox incremented `cached`, so any overlap reported `partial` (the 95% full-coverage ratio aside, `cached > 0` is enough for `partial`). Nothing distinguished "the user downloaded this route" from "these tiles happen to be cached".

**Fix:** both surfaces require the persisted download marker (`route.mapCachedAt`, written by `_persistRouteCacheInfo`). A recorded download that has vanished from the tile store now clears its marker via `_clearRouteCacheInfo` instead of claiming an offline copy.

#### F31 (High) — "Plan Trip" from a saved route did nothing visible and opened the trip without the route
`src/panels/SavedRoutesPanel.mjs:1844` (`#sr-plan-btn`) + `js/views/trip-designer/mount.mjs`.

The handler only called `globalShellMode.set('designing')` under the shared discard gate. Two defects: the Saved Routes panel is a **stacked** inspector panel, so flipping the shell mode underneath it left the user on the same full panel with the confirm dialog gone (exactly the report); and nothing ever passed the selected route to the designer, so the new trip mounted blank.

**Fix:** the handler resolves its route (`data-route-id` → `_findRoute`), closes the inspector overlay, flips the mode, then mounts the designer with an explicit `{ route }` prop (deferred one tick, like every other create-trip caller). `mount.mjs` applies it through the canonical `tdApplyRoute` seam at the end of its deferred finalize block, so the origin / stops / destination, the applied-route chip and the map card are all populated. The handoff is a mount prop, not a new `window.__*` flag, so it cannot leak into a later fresh mount.

### Coverage added for F28–F31

- `mapLeaflet.tests.js` — `clearRouteOverlays` removes and nulls all 8 overlay slots, and is a no-op on a fresh map (behavioural).
- `SavedRoutesPanel.tests.js` — cache badge/CTA gate on `mapCachedAt`; the preview clears stale overlays before drawing; Plan Trip closes the panel, hands the route over and still runs the discard gate.
- `MapPanel.tests.js` — a successful save re-snapshots the baseline and enters edit mode; the boot clears overlays before an unconditional marker render.
- `TripDesignerView.tests.js` — the mount applies the `{ route }` prop (id, name, origin, destination and stops) after the deferred finalize tick.

**Verify with:** `node src/panels/SavedRoutesPanel.tests.js`, `node src/panels/MapPanel.tests.js`, `node src/components/mapLeaflet.tests.js`, `node src/views/TripDesignerView.tests.js`, `npm run audit:window-namespace:gate-repo`.

---

# Addendum v5 — elevation arrived for the first waypoints only (2026-09-12)

Reported after v4 ("I created a few waypoints using the map editor but I'm not able to get the elevation data"). Reproduced in a sandbox driving the real panel — 5 dropped waypoints resolved 2. Fixed in `fix/waypoint-elevation-fetch` (PR #25), commit `f9235cba`, stacked on #24.

#### F32 (High) — The waypoint elevation fetch is one-shot, so it resolves only the first pair
`src/panels/MapPanel.mjs:4078` (`_evaluateElevationVisibility`) + `:4101` (`_fetchWaypointElevation`).

The keyless Open-Meteo backfill that feeds the elevation profile was gated on `if (!hasData)` where `hasData = _hasElevationData()` — i.e. it fired **only while fewer than two waypoints had an elevation**. Drawing waypoints one at a time: the second waypoint fetches `[w1, w2]`; from then on `_hasElevationData()` is true, so waypoints 3..n are never looked up (the in-flight flag covers the same window, and the resolve handler's own `_evaluateElevationVisibility()` re-reads the same gate). The fetch also mapped results by *index into the whole waypoint list* while only reading the response prefix, and the ORS-geometry path (`_routeElevCoords`) — the only other source — never runs without an ORS key.

**Impact:** the profile, the Ascent stat and the per-waypoint map labels silently covered the **first leg only**. Measured: 5 waypoints → `A` and `B` resolved, `C`/`D`/`E` `undefined`. Nothing errored and nothing hinted at partial data, which is why it read as "elevation isn't available" — and it matches F18's context (the reporter has no ORS key, so keyless backfill is the only elevation source).

**Secondary defect in the same path:** the resolve handler never revisited the stats. Even when values did land, the Ascent readout and the gradient-adjusted duration kept the flat `+~25 m/km` estimate, so a successful lookup could still leave the numbers estimated.

**Fix:**

- `_waypointsMissingElevation(wps)` selects the waypoints that still lack a finite `.elev`; only those coordinates are sent, and each value is merged onto the exact waypoint object it was requested for — no index drift when the list grows or shrinks mid-flight.
- `_evaluateElevationVisibility()` now triggers the fetch whenever **any** waypoint is missing elevation (the strip stays permanently visible as before).
- On success the handler calls `_updateStats()` (recomputing the canonical numeric stats from the real elevations, which itself re-checks for a remaining backlog) before `_renderElevationChart()`.
- Unresolvable points are remembered per coordinate in `_elevBlockedUntil` for 20s, so the resolve → re-evaluate cycle cannot loop on a null; a request that throws blocks all of its coordinates. The backoff is cleared on `unmount()` so it is per-route, not permanent.
- `_hasElevationData()` is now the single "can a profile be drawn" gate used by the chart's waypoint fallback (it was a second, parallel count).

#### F32b — `/providers/elevation` inherited the route schema's two-point minimum
`server/api/providers.routes.mjs:5` (`coordinatesSchema`, used by both `routeSchema` and `elevationSchema`).

The incremental fetch routinely asks for a **single** point (the third waypoint of a route drawn one at a time), which the shared `2..50` schema rejected — with the route-shaped message *"At least two route points are required."*, a string nobody would connect to an elevation lookup. One coordinate is a valid elevation question and Open-Meteo answers it.

**Fix:** `/providers/elevation` gets its own `elevationCoordinatesSchema` (`1..50`, exported for tests); `/openrouteservice/route` keeps `2..50`. The cap is unchanged, so upstream work per request is still bounded, and the endpoint stays authenticated + rate-limited. `providers.routes.tests.js` previously asserted the accidental `400` for a single coordinate — that assertion is replaced with the corrected contract (single coordinate reaches Open-Meteo, empty list and 51 points rejected before any upstream call), and the upstream mock now answers with exactly one elevation per requested point, mirroring the real API.

### Coverage added for F32

- `MapPanel.tests.js` — **behavioural**: 5 dropped waypoints all end up with a real elevation (was 2); each request contains only the missing waypoints (never the whole route again); the Ascent readout is recomputed (`+…`, no `+~` estimate marker); a provider answering `null` is asked exactly once and never fabricates a value; a remount clears the backoff and asks again.
- `providers.routes.tests.js` — single coordinate accepted and forwarded to Open-Meteo with the right lat/lon order; empty coordinate list rejected; 51 coordinates rejected before any upstream call.

**Verify with:** `node src/panels/MapPanel.tests.js`, `node server/api/providers.routes.tests.js`, `node js/map-router.tests.js`, `node js/elevation-profile.tests.js`.

### Still open (v1–v5)

F12 (grade/ETA assume uniform segment spacing) remains the only finding from v1–v5 without a landed fix.

---

# Addendum v6 — the saved-route model versus its display surfaces (2026-09-13)

Asked to audit *the whole saved route, its widgets, and how they are displayed in the Trip Designer and the Active Trip* — including related widgets and cards. One pass over every surface that renders a saved route: the Saved Routes panel and its widget, the route picker row / applied-route chip / route detail rows in the designer, the AT Route card, the shared map card (`TripMapPreviewCard`), the import review, the export summary, the Inspiration feed, and the AT Full companion.

Fixed in `fix/saved-route-surfaces` (**PR #27**), commit `a0de981f`, stacked on #26.

The four findings share one shape: a value the saved-route model *has* (or that a shared helper already knows how to produce) is read differently — or not at all — by one of the surfaces that is supposed to show it.

#### RT-1 (High) — descent reached the map card only, and was never persisted, so most surfaces could not show it
`src/panels/MapPanel.mjs:2195` (`_displayedRouteStats`), `:2228` (`ascent: stats.ascent`); `src/panels/SavedRoutesPanel.mjs` (the persist path); `js/views/trip-designer/state.mjs` / `map.mjs` (no descent element at all); `js/route-importer.mjs:249` (review stats); `js/route-exporter.mjs:98` (export summary).

`RouteUiHelpers.descentFromCoords` and `computeRouteStats` already existed, and `TripMapPreviewCard` already had an `rd-descent` cell — but **nothing fed it**. The map panel's own stats pass derived distance, ascent and duration and then built its route payload from `ascent` only; no save path wrote a `descent` field. So descent was structurally unreachable for any route without a 3D `routeFeature` (i.e. every hand-drawn/keyless route — the same population as F18/F32), and the designer's detail rows, the import review and the export summary had no descent at all.

**Fix:** the map panel derives descent once (real per-waypoint elevation deltas via the shared `descentFromCoords`, else the same geometry fallback) and keeps it on the route; `saveRoute` and the import review persist it; the saved-route detail, the import review, the export summary and the designer's route rows render it. `null` — not `0` — means "unknown", so the honest `—` survives instead of a fabricated flat profile, and legacy routes saved before this change fall back to the geometry helper rather than showing a wrong zero.

#### RT-2 (High) — the Active Trip routed every trip on foot, and the designer's own activity ids fell through to walking
The AT route assembler hardcoded the profile: `src/views/ActiveTripView.mjs:13390` (`var routeId = null, routeName = '', routeFeature = null, transportMode = 'walk'`), propagated at `:13463` and `:13499`. Separately, `js/route-ui-helpers.mjs` (`ACTIVITY_TRANSPORT`, `ACTIVITY_BASE_KPH`) listed only the *route* vocabulary — `hiking | walking | running | cycling` — while the Trip Designer draft carries the *designer* vocabulary — `walk | hike | run | cycle`. A draft activity of `cycle` matched nothing and fell through to the walk default.

**Impact:** a cycling trip was routed as a foot-hiking route *and* priced at walking pace, with the two paths agreeing on the wrong answer (so nothing looked inconsistent — it just was not a bike route). No surface could reveal it: every route-ish display reads the same resolved value.

**Fix:** the assembler derives the profile from the trip's own activity, and a saved route's recorded `transportMode` still overrides it; both vocabularies are aliased in the shared tables so a designer-side `cycle` resolves to `cycle` and keeps cycling pace.

#### RT-3 (Medium) — the designer's route surfaces hardcoded `' km'` and `' m'`
`js/views/trip-designer/map.mjs:95` (route-picker row), `:632` (`distTxt` for the applied-route chip), `:657` (`ascentTxt`); `js/views/trip-designer/inspector.mjs:1514-1515` (route detail rows).

Every one of these literals bypassed the canonical `Units` module that the saved-route panel, the map card and the Trip Route widget already used. On the imperial preference the same route read `55.2 km · 1,240 m` in the designer and `34.3 mi · 4,068 ft` in the panel — and inside one card, a kilometres distance sat next to a feet elevation badge, because the ascent badge went through `Units` while the distance did not.

**Fix:** the designer formats route distance and elevation through the same `Units` helpers (`tdFormatRouteDist` / `tdFormatRouteElev`), keeping the metric fallback for the pre-boot window.

#### RT-4 (Medium) — readers assumed a numeric distance the store does not enforce
`src/views/widgets/SavedRoutesWidget.mjs:210` (`totalKm += (routes[ri].distance || 0)`) with `.toFixed(1)` at `:214` and `:217`; `src/views/widgets/InspirationWidget.mjs:321` (`route.distance.toFixed(1)`); `src/views/widgets/ActiveTripFullWidget.mjs` (every distance label).

`route.distance` is contractually a number of kilometres, but nothing enforces it at the store boundary (the key is a raw JSON blob written by several paths). A non-numeric value did two different kinds of damage: `totalKm += '12.4'` **string-concatenated**, so the widget's total was nonsense (`'12.445'`), and the following `.toFixed(1)` threw a `TypeError` which blanked the whole Saved Routes widget — while the same throw in the Inspiration feed dropped the saved-route card entirely.

**Fix:** each reader coerces once (`parseFloat`, finite-checked) before any arithmetic or `.toFixed`, and formats through `Units`. Note this is defensive: no *current* write path stores a string — the finding is that the readers were one bad value away from a blank surface, and two of them were already unguarded.

### Coverage added for RT-1–RT-4

- `MapPanel.tests.js` — descent is derived from the route's own elevation deltas, and the DOM fallback still reports it (no silent `0`); a saved route without stored descent falls back to the geometry helper.
- `SavedRoutesPanel.tests.js` / `route-importer.tests.js` / `route-exporter.tests.js` — descent round-trips: computed on import from the file's `<ele>` pairs, persisted by `saveRoute`, shown in the detail stats and in the exported summary.
- `ActiveTripView.tests.js` — the assembler follows the draft activity (`cycle` → cycling profile and pace), and a saved route's `transportMode` still wins.
- `route-ui-helpers.tests.js` — both vocabularies map to the same profile and pace, including `cycle` → `cycle` (the alias that used to fall through to walking).
- `TripDesignerView.tests.js` — the route row honours the imperial preference and returns to kilometres on metric, driven through the **real** `Units` module loaded into the sandbox (not a test double).
- `SavedRoutesWidget.tests.js` / `InspirationWidget.tests.js` / `ActiveTripFullWidget.tests.js` — a non-numeric distance renders instead of throwing, and unit labels follow the preference.

**Verify with:** `node src/panels/MapPanel.tests.js`, `node src/panels/SavedRoutesPanel.tests.js`, `node src/views/TripDesignerView.tests.js`, `node src/views/ActiveTripView.tests.js`, `node js/route-ui-helpers.tests.js`, `node js/route-importer.tests.js`, `node js/route-exporter.tests.js`, `node src/views/widgets/SavedRoutesWidget.tests.js`, `node src/views/widgets/ActiveTripFullWidget.tests.js`, `node src/views/widgets/InspirationWidget.tests.js`.

### Still open (v6)

- **Descent is displayed but never *summarised*.** The saving surfaces now show it per route; nothing aggregates it (trip totals, elevation widgets, the AT stats strip). Worth confirming whether descent belongs in the trip-level rollups the elevation path already computes.
- **Two activity vocabularies remain.** RT-2 patched the symptom by aliasing; there is still no single canonical activity list shared by the designer draft and the saved-route model, so a future id added on one side can silently fall through to `walk` again. A shared enum (the `GearTaxonomy` pattern) would close it structurally.
- **The store boundary still does not validate a saved route.** RT-4 hardened its readers; the `td_saved_routes` blob is still written by several paths with no shape check, so the next reader to assume a field will repeat the same class of bug. `RouteUiHelpers.computeRouteStats` is the natural place for one coercion pass.

## 18. Findings (v7) — a route-created trip read as route-less

User report: *"No route waypoints yet — Add waypoints to your route to use fast check-in" on a resumed active trip that has a saved route.*

### Root cause — the deployed draft never carries the geometry

`js/views/trip-designer/wiring.mjs` persists the trip handoff with `routeId` + `routeName` **only**; the waypoints stay in the saved-route store. Five surfaces knew this and resolved the route by id (`atResolveRouteWaypoints`, `globalGetActiveTripRoute`, `atWrapTripRouteWaypoints`, `ActiveTripFullWidget._getRoute`, `MapPanel`). Two did not, and both are live-trip surfaces:

- `WaypointCheckInWidget._readTripWaypoints` read `draft.route.waypoints` / `draft.waypoints` and stopped. On a route-created trip both are absent, so the widget rendered its empty state, **and** its check-ins were written under the `'default'` bucket while the AT hero band and the Active Trip full panel read/wrote `routeId`.
- `TripDialerWidget.readTrailWaypoints` / `readTrailCheckins` had the same two defects, so the on-trail check-in and behind-pace cards never fired on a route-created trip.

A third divergence sat in `ActiveTripFullWidget`: its Route-tab check-in wrote `'<routeKey>-<index>'`, an id no other surface derives — `WaypointCheckins.waypointId` defines `<waypoint id>` else `'wp-<index>'`. A check-in made in that panel therefore never advanced the hero band or the check-in widget.

### Fix — one owner for both rules

`js/route-ui-helpers.mjs` now exports:

- `readActiveRouteWaypoints(draft, explicit)` — explicit list → `draft.route.waypoints` → `draft.waypoints` → the saved route named by `draft.routeId` → `[]` (never fabricates).
- `readSavedRoutes()` — the panel bridge (`SavedRoutesPanel.getRoutes`), else the `td_saved_routes` key when the panel module is not loaded.
- `activeRouteKey(draft)` — the route-scoped check-in bucket (`routeId`, else `'default'`).

`ActiveTripView.atResolveRouteWaypoints` / `atRouteKey`, `WaypointCheckInWidget`, `TripDialerWidget` and `ActiveTripFullWidget` all read those. The AT writes still use the `window.RouteUiHelpers` bridge (the view has no ESM imports); the widgets import the module. `ActiveTripFullWidget` now writes the canonical `waypointId` while still *reading* the legacy `'<routeKey>-<index>'` form, so check-ins written before this change stay visible.

### Coverage added

- `route-ui-helpers.tests.js` — the resolution order, the panel bridge, the `td_saved_routes` fallback, the four honest-empty cases, malformed JSON, and the bucket rule.
- `WaypointCheckInWidget.tests.js` — a `routeId`-only draft renders the saved route's waypoints (no empty state), reads check-ins under `routeId`, falls back to `td_saved_routes`, and still shows the empty state when there is genuinely no route. The harness now evaluates the real `route-ui-helpers.mjs` instead of stubbing it.
- `TripDialerWidget.tests.js` — the on-trail check-in card fires on a `routeId`-only draft and reads the `routeId` bucket.
- `ActiveTripView.tests.js` — `atResolveRouteWaypoints` (inline geometry wins, id-only resolves, no route stays empty) and the `routeId` bucket; the harness now loads `route-ui-helpers.mjs` in include order.
- `ActiveTripFullWidget.tests.js` — the Route-tab check-in persists the canonical `wp-0` id in the `r1` bucket.

**Verify with:** `node js/route-ui-helpers.tests.js`, `node src/views/widgets/TripRouteWidget.tests.js` (the surviving check-in surface — the standalone Waypoint Check-In card was merged into it, 2026-09), `node src/views/widgets/TripDialerWidget.tests.js`, `node src/views/widgets/ActiveTripFullWidget.tests.js`, `node src/views/ActiveTripView.tests.js`.

### Still open (v7)

- **`ActiveTripFullWidget._getRoute()` only resolves a *saved* route.** A trip whose route was drawn in the designer but never saved has inline geometry the hero band and the check-in widget now show, while that panel's Route tab still says "Route has no drawn coordinates yet". Left as-is deliberately (the tab is about the applied route, and changing it also changes the badge distance), but it is the last known divergence in this family.
- **Two route assemblers remain.** `atResolveRouteWaypoints` (the draft's route, used for check-ins/"where am I") and `globalGetActiveTripRoute` (the draft's route *or* a synthesized origin→stops→destination itinerary, used by the map and the Trip Route widget) answer different questions on purpose; nothing states that in one place. A short contract note, or merging them with an explicit `{ synthesize: boolean }`, would stop the next reader from picking the wrong one.
- **`GearOptimizerPanel` / other panels still parse `td_saved_routes` directly.** They are read-only consumers of a shape nothing validates (see v6).

## 19. Findings (v8) — the distance strip counted stops the map preview did not draw

User report: *"the map preview should show route if it's possible when providing the start/destination and waypoints from the trip designer"* — and, on the same strip: *"does it take into account waypoints? I have a starting point, a destination and a waypoint in between."*

### v8-a (High) — a saved route's named middle stop was measured but never plotted

Applying a saved route wrote only the origin/destination coordinates into the designer state, so a stop was in the chain only when its name doubled as a `lat, lon` label. The straight-line strip therefore reported the direct line (270 km with no per-leg breakdown for a 3-point route that is really 220 + 141), and the map preview had nothing to draw.

**Fix:** the saved-route apply path writes each stop's numeric slot coords (`destination-<n>Lat/Lon`) alongside its name, and the stop-removal renumbering moves them with the names.

### v8-b (Medium) — two collectors decided what "the trip's points" are

The strip collected its own points (`_tdDistPointCoords`, walking origin → `destinations` → destination) and the preview card collected its own (`route.waypoints`, falling back to the origin pin). Two implementations of one rule is how v8-a stayed invisible on one surface.

**Fix:** `RouteUiHelpers.orderedTripPoints(state)` is now the ONE owner of the chain — origin → intermediate stops (in trip order) → destination, read from the picker's coordinate fields with an object entry and a raw `lat, lon` label as fallbacks, skipping any point whose coordinates are unknown. The strip imports it; the card reads it from the bridge. `_tdDistPointCoords` and the strip's local fallback are deleted, so no second collector survives.

### v8-c (Medium) — the preview card could not show a trip that has no saved route

With no applied route the card fell back to an origin pin even when the trip had start + waypoints + destination.

**Fix:** with no coordinate route the card draws the trip's own chain through the shared resolver — a real Leaflet polyline when tiled, the SVG layer otherwise. It is a *straight line between the picked points* (the designer knows no road geometry for a manual trip) and says so: the pill reads `📍 Your trip`, the coords read `N stops · X km` using the SAME shared haversine the strip measures with, and the hint reads "Straight line between your trip's points". An applied saved route still wins and is untouched. The Active Trip card now forwards the whole draft instead of only `{ origin }`, so a route-less trip shows its chain there too.

### Coverage added

- `route-ui-helpers.tests.js` — the chain's shape handling as a unit: the designer's slot keys, object stops, numeric-string coords (accepted, never a silent drop), empty strings (not coerced to 0), `originObj`, a `lat, lon` label, coordinate-less points skipped, and the null/empty/non-object cases.
- `TripMapPreviewCard.tests.js` — the trip chain renders end to end: pill/coords/hint copy, stops count, the shared-haversine total, tappable + empty-state flags, a single known point falling back to the origin pin, and an applied route short-circuiting the resolver.
- `ActiveTripView.tests.js` — the card receives the whole draft (not only the origin) with and without a routeId.
- `TripDesignerView.tests.js` — the applied-route ascent assertion now tolerates the locale's thousands separator, because importing the shared helper into the designer's ESM graph made the sandbox render through the production `fmtRouteElev` (grouped) instead of the old ungrouped test-only fallback.

**Verify with:** `node js/route-ui-helpers.tests.js`, `node src/components/TripMapPreviewCard.tests.js`, `node src/views/TripDesignerView.tests.js`, `node src/views/ActiveTripView.tests.js`.

### Still open (v8)

- **Three route assemblers now read the same draft fields.** `orderedTripPoints` (chain for the strip + preview), `globalGetActiveTripRoute` (map/route widget, with home-coords and geocoding fallbacks) and `atResolveRouteWaypoints` (check-ins). They agree on the slot/object shapes but not on the fallbacks; the v7 note still stands — this family wants one resolver with explicit options.
- **`audit:window-namespace:gate-repo` is red on `polishing` (9 findings, pre-existing).** None are from v8; they are test-sandbox stub symbols and earlier-pass globals (`ActiveTripView`'s `at*` helpers, `environment.mjs`'s `__tdTripEnvelope*`, the TD/Celestial/ATF/Timer/TripDialer test stubs). Closing it needs a per-symbol decision (documented bridge vs. re-baseline), not a blanket `--update-repo`.

---

# Addendum v9 — the route feature across the Active Trip (2026-09-13)

Asked to audit *the Route feature in the Active Trip, its widgets, the briefing card and the trip preview map* — is it all good and consistent, and is there duplication? One read-only pass over every live-trip route surface, then three fixes: the preview's read-only drill-in, the four-way resolver family, and the briefing Route Map card.

### v9-a (High) — tapping the Trip Map Preview opened a blank full map

`src/panels/MapPanel.mjs` `mount()` read-only branch, `js/views/trip-designer/map.mjs` `tdOpenMapDrillIn`, `src/views/ActiveTripView.mjs` `atOpenMapDrillIn`.

The preview card's tap drill-in mounts `MapPanel` with `readOnly:true`. The read-only branch deliberately discards any **previously mounted** editable route — but it also discarded the route *supplied by this mount* (`_routeFeature = null`), and unlike editable mode it has **no straight-line fallback** (route calculation and the missing-key dashed preview are both skipped when read-only). Net effect: the full map opened with no route geometry and, for a waypoint-only route, no line spanning the waypoints — the report "it doesn't draw anything, not even the straight lines between waypoints".

**Fix:** the read-only branch keeps `props.routeFeature` (props only — never stale singleton state), and `onReady` draws a straight line through the waypoint coordinates via a new `_drawWaypointPolyline()` when no geometry exists. The drill-in now shows markers *and* a route line.

Two follow-on consistency fixes in the same family:

- **Active Trip tap** required a *saved* route (`|| !route`) and did nothing on a manual trip whose preview draws the trip's own chain. It now falls back to `globalGetActiveTripRoute()` and opens the same route read-only.
- **Designer tap** forwarded only `_tdPreviewMap` origin/destination, so a 3-stop chain drilled into a 2-point map. It now prefers the trip's own chain through `RouteUiHelpers.orderedTripPoints` — the SAME resolver the preview card draws with — and keeps the preview-coord fallback.

### v9-b (Medium) — four route resolvers became one

`js/route-ui-helpers.mjs`, `src/views/ActiveTripView.mjs`, `src/views/widgets/ActiveTripFullWidget.mjs`.

v7/v8 flagged the resolver family as still open. v9 closes it: `RouteUiHelpers.resolveActiveRoute(draft, opts)` is now the ONE owner of the resolution rule — explicit list → inline `draft.route.waypoints` → flat `draft.waypoints` → the saved route named by `draft.routeId` → the synthesized origin → stops → destination itinerary (opt-in via `synthesize`, with name-only stops returned in `pendingNames`). `coordsOnly` selects the map surfaces' coordinate-only list; the default preserves the check-in surfaces' full list (including name-only points). It returns a `source` tag (`explicit` | `inline` | `flat` | `saved` | `itinerary` | `none`) so callers can see which branch answered.

`RouteUiHelpers.findSavedRoute(id)` is the single by-id store lookup. Delegations:

| Surface | Before | After |
| --- | --- | --- |
| `ActiveTripView.globalGetActiveTripRoute` | ~85-line local saved-route + itinerary synthesis | `resolveActiveRoute(draft, { synthesize:true, coordsOnly:true })` |
| `ActiveTripView.atResolveRouteWaypoints` | wrapper over `readActiveRouteWaypoints` | unchanged wrapper over the same resolver (`synthesize:false`) |
| `ActiveTripView.atRefreshTripMapPreview` | local `getRoutes()` scan | `findSavedRoute(draft.routeId)` |
| `ActiveTripFullWidget._getRoute` | local `getRoutes()` scan | `findSavedRoute(draft.routeId)` |

`readActiveRouteWaypoints(draft, explicit)` keeps its exact contract (explicit list returned by reference, no synthesis) as a thin wrapper, so the hero band / check-in widgets / dialer are untouched. The resolver also now reads inline `draft.route.waypoints` before the saved route on the map path — the same order the check-in rule already used; a trip that persisted geometry no longer has its map surface ignore it.

### v9-c (Medium) — the briefing Route Map card was untranslated and showed the trip length, not the route

`src/panels/BriefingPanel.mjs`, `js/i18n-dict.mjs`.

The inspector's Route Map card hardcoded `"Route Map"`, `"Full map →"` and its Origin/Destination fallbacks (no `data-i18n`, no `_brT`), so the `es` locale rendered it in English while every sibling route surface is translated. It also injected `draft.origin` / `draft.destination` into `innerHTML` **unescaped**, and its sub-label showed the trip's `durationDays` under a route title instead of the route's distance/duration.

**Fix:** the card resolves a new `briefing.routeMap.*` key set (EN + ES), escapes every value (the origin/destination were an open output boundary), and derives its sub-label from the canonical `_brRouteSummary()` — the applied route's `computeRouteStats` distance · duration (seconds), else the trip chain's shared-haversine distance via `orderedTripPoints`, else the trip length in days. Distance formats through `Units` (`fmtRouteDist`), matching the preview card and widgets.

### What checked out (v9)

- One store (`td_saved_routes`), one stats aggregator (`computeRouteStats`), one check-in store (`WaypointCheckins`), one preview card (`TripMapPreviewCard`), one activity/transport vocabulary (`RouteUiHelpers`).
- All audited suites were green on `polishing` before and after: `route-ui-helpers` 87→108, `MapPanel` 362, `ActiveTripView` 1805, `TripDesignerView` 1659→1660, `TripMapPreviewCard` 90, `SavedRoutesPanel` 325, `ActiveTripFullWidget` 247, `TripRouteWidget` 107, `TripDialerWidget` 498, `BriefingPanel` 44, `panel-content` 3310.
- `audit:console`, `audit:gas-style`, `audit:map-entrypoint`, `audit:widget-plugins` all green; eslint clean.

### Still open (v9)

- **Six renderers still share one "route map" concept** (`TripMapPreviewCard`, `TripRouteWidget`, `MapFullWidget`, the briefing Route Map card, `MapPanel`, `SavedRoutesPanel`). They now read the same resolver + stats, but each still owns its markup; a shared mini-map card used by the briefing/ATF surfaces is the next reduction.
- **Two activity vocabularies remain** (RT-2 aliases them, but there is still no single shared enum).
- **Descent is displayed per route but never aggregated** (v6).
- **`ActiveTripFullWidget._getRoute()` still resolves only a *saved* route**, so its Route tab stays empty for a designer-drawn route that was never saved (v7).
- **`audit:window-namespace:gate-repo` remains red (9 findings, unchanged and pre-existing).** The new `resolveActiveRoute` / `findSavedRoute` methods ride the already-baselined `window.RouteUiHelpers` bridge, so v9 adds no new finding.
- **`check:parse5-fragile` is red on `polishing` on a file this change never touched** (`src/shell/chrome/RailMounts.mjs:447`, `durationDays <= 1` in a comment) — pre-existing, not from v9.

**Verify with:** `node js/route-ui-helpers.tests.js`, `node src/panels/MapPanel.tests.js`, `node src/views/TripDesignerView.tests.js`, `node src/views/ActiveTripView.tests.js`, `node src/views/widgets/ActiveTripFullWidget.tests.js`, `node src/panels/BriefingPanel.tests.js`, `node src/panels/panel-content.tests.js`, `npm run lint`.

---

# Addendum v10 — duplicated route map rendering (2026-09-13)

Asked, after v9, to audit the *remaining route surfaces for duplicated map rendering*. One read-only sweep mapped every route-geometry renderer, then v10 collapsed the duplicated **projection** into one shared helper.

### v10-a (High) — four private lat/lon → SVG projections became one

Each of these normalized bounds and inverted latitude itself, with its own pad/dot/aspect choices:

- `src/components/TripMapPreviewCard.mjs` `refresh()` — viewBox 100×100, pad 10, `preserveAspectRatio="none"`, start/end dots.
- `src/views/widgets/ActiveTripFullWidget.mjs` `_atfRouteMapSvg()` — byte-identical math to the card, own all-dots policy.
- `src/panels/SavedRoutesPanel.mjs` `_buildRoutePreview()` — viewBox 100×40, pad 5, `xMidYMid meet`.
- `js/route-actions.mjs` `_buildRoutePdfMapSvg()` — viewBox 600×340, uniform fit + centre.

The first two were the same algorithm copy-pasted (the AT card's own comment said so), so a change to one could silently diverge the other.

**Fix:** `RouteUiHelpers.projectRouteSvg(points, opts)` is now the ONE owner of the bounds math, with an explicit `aspect: 'stretch' | 'meet'` and a `{ pathD, start, end, dots, empty }` result. Stretch covers the in-app mini maps; meet fits uniformly and centres (the PDF export, where an honest shape is the point). Surfaces keep only their own dot/chrome policy.

| Surface | Before | After |
| --- | --- | --- |
| `TripMapPreviewCard.refresh` | inline min/max + `toFixed` loop | `projectRouteSvg(pts, {100×100, pad 10, stretch})` → `pathD` + start/end |
| `ActiveTripFullWidget._atfRouteMapSvg` | inline copy of the card's math | `projectRouteSvg(pts, {100×100, pad 10, stretch})` + its dot policy |
| `SavedRoutesPanel._buildRoutePreview` | inline min/max + per-point clamp | `projectRouteSvg(pts, {100×40, pad 5, stretch})` |
| `route-actions._buildRoutePdfMapSvg` | inline uniform scale + offset | `projectRouteSvg(pts, {600×340, pad 30, meet})` |

Guards: non-finite coordinates are skipped before the bounds math, `<2` valid points returns `empty:true` (the honest empty state is unchanged), and identical points fall back to a 1e-9 span so the projection never divides by zero. The preview-card test harness now loads the real `route-ui-helpers` in index-shell's include order, so its projection assertion exercises the shipping helper rather than a stub.

### v10-b (Medium) — the mini surfaces now draw the one canonical route line

`mapLeaflet.createRoutePolyline` + `bootInlineMap` are the canonical Leaflet seams (MapPanel and SavedRoutesPanel use them), but `TripMapPreviewCard.initRouteMap` and `TripRouteWidget._initMap` built `L.polyline()` themselves — and `TripRouteWidget` drew a private emerald (`#10b981`) while every other surface draws the canonical cyan (`#06b6d4`).

`createRoutePolyline` gained an opt-in `dashArray` (for an un-routed straight-line preview) and both mini surfaces now build their line through it, with an `L.polyline` fallback for the pre-bridge case. The Trip Route widget's route line is now the canonical cyan, so one route reads one colour in the preview card, the Route widget, the AT Route Map card and the map panel.

### v10-c (Medium) — the briefing Route Map card draws the shared shape

`src/panels/BriefingPanel.mjs` / `src/panels/BriefingPanel.css`. The briefing card was the one route surface that drew no shape — just a text `origin ↓ destination` list. It now resolves the same coordinate chain the other surfaces use (`findSavedRoute` → `orderedTripPoints`) and renders the shared `projectRouteSvg` mini-map (aspect `meet`, so the card's shape is honest rather than stretched), keeping the origin/destination labels under it. A trip with no coordinates still falls back to the text chain — never a fabricated shape. New `briefing.routeMap`-adjacent CSS: `.br-route-svg` / `.br-route-path` / `.br-route-node` / `.br-route-ends`.

### What checked out (v10)

- `js/route-ui-helpers.tests.js` 108 → 120 — new `projectRouteSvg` group (stretch/meet maths, first/last flags, empty + non-finite guards, bridge exposure).
- `BriefingPanel` 44 → 50 (new mini-map group), `TripRouteWidget` 107 → 109, `TripMapPreviewCard` 89 → 92, `mapLeaflet` 207 → 213 (new `createRoutePolyline` dash variant), `ActiveTripFullWidget` 247, `SavedRoutesPanel` 325, `MapPanel` 362 — all pass; eslint clean; `check:mirror-pairs`, `audit:console`, `audit:gas-style` green.

### Still open (v10)

- **`MapView.html` still draws its route line in its own `#00f2fe` theme accent** (that hex is also the legacy full-screen map's UI accent, so decoupling it is a theme decision, not a de-duplication). Raw `L.map()` scaffolding also remains in `MapView.html`, `MapWidget.mjs` and `js/views/trip-designer/map.mjs` (all pre-date v10 and still share the same interaction options by hand). (`QuickMapPanel.mjs`, the fourth, was retired in `map-preview-consistency-2026-09` — see `docs/map-preview-consistency-audit-2026-09.md` §6.5.)
- v9's open items stand: two activity vocabularies, descent never aggregated, `ActiveTripFullWidget._getRoute()` saved-route-only, `audit:window-namespace:gate-repo` (9, pre-existing), `check:parse5-fragile` (`src/shell/chrome/RailMounts.mjs:447`, pre-existing).

**Verify with:** `node js/route-ui-helpers.tests.js`, `node src/components/TripMapPreviewCard.tests.js`, `node src/views/widgets/ActiveTripFullWidget.tests.js`, `node src/panels/SavedRoutesPanel.tests.js`, `node src/panels/MapPanel.tests.js`, `npm run lint`.

---

# Addendum v11 — a manual trip becomes a real route (2026-09-13)

The Trip Map Preview card's `.map-overlay` gained a **Calculate route** action: it routes the trip's own chain through the shared `MapRouter.requestRoute` seam — the same one MapView's `fetchRoute` and MapPanel's `_calculateRoute` use — and a **Save to Routes** opt-in. The goal (user request): a hand-entered start/stops/destination produces the same artefact a loaded/imported GPX route is, so nothing downstream branches on "manual vs loaded".

### What was wired

| Layer | Change |
| --- | --- |
| Card (`TripMapPreviewCard.mjs`) | `.map-overlay` action cluster + `calculateRoute(state, opts)` → canonical route object; `buildCalculatedRoute` reads the ORS summary (distance m→km, duration s, ascent) + `descentFromCoords`, and builds a **literal GPX** via `mapLeaflet.buildGpx` (track = ORS geometry). Buttons are host-gated: calculate when a coordinate chain exists and no route is applied; save when an inline route is applied. Host handlers arrive via refresh's 4th arg (designer/AT), so the module stays host-agnostic. |
| Resolver (`route-ui-helpers.mjs`) | `resolveActiveRoute`'s inline branch now carries `routeFeature` + `gpx` (both were discarded before), so an inline calculated route is a first-class route for every surface. |
| Handoff (`wiring.mjs`) | Writes `route: state.route`, so ActiveTripView reads a manual trip's route without a library id. |
| Store (`SavedRoutesPanel.mjs`) | `saveRoute` persists the literal `gpx`. |
| Export (`route-actions.mjs`) | `_exportGpx` prefers the literal `route.gpx`, else re-serialises from the `routeFeature` geometry — it used to export only the sparse chain, dropping the routed track. |
| Hosts | Designer `tdApplyCalculatedRoute` / `tdSaveCalculatedRoute`; Active Trip `atApplyCalculatedRoute` / `atSaveCalculatedRoute`. |

### Consistency rule: the two slots are mutually exclusive

`state.routeId` (a library reference) and `state.route` (inline geometry) never both describe the trip. Inline apply sets `route` + `routeId:''`; a library apply or **Clear** sets `route:null` (added to `tdApplyRoute`/`tdClearRoute`, which previously left a stale inline route in place); the explicit Save clears the inline copy because the library entry becomes the single source of truth. The deploy handoff therefore never carries two copies of the same geometry.

### Still open (v11)

- **Check-in scoping**: `activeRouteKey` keys off `draft.routeId`, so an inline calculated route lands in the `'default'` bucket (same as any manual trip). Fine today; giving inline routes their own bucket would mean revisiting that convention.
- **Card action buttons are dense (~24px)** — below the 44px touch-target guideline. The overlay is a compact chip row by design; flag for the mobile pass.
- **The designer and AT duplicate the `saveRoute` payload mapping** (name/activity/distance/duration/ascent/descent/waypoints/transportMode/routeFeature/gpx). Collapse into one helper if a third caller appears.

### Validation (v11)

- `TripMapPreviewCard` 92 → 115 (calculate happy path, honest nulls, action visibility + click → host), `route-ui-helpers` 120 → 125 (inline geometry + GPX), `SavedRoutesPanel` 325 → 329 (gpx persisted; export prefers it), `TripDesignerView` 1660 → 1665, `ActiveTripView` 1805 → 1809 (host wiring).
- `npm run lint` clean; `audit:console`, `audit:gas-style`, `audit:html-orphans`, `check-inline-scripts`, `check:mirror-pairs` green; `panel-content` 3310.
- `audit:window-namespace:gate-repo` unchanged (9 pre-existing — the new designer helpers ride the established `globalThis.td*` seam and the AT helpers are module-scoped functions).

**Verify with:** `node src/components/TripMapPreviewCard.tests.js`, `node js/route-ui-helpers.tests.js`, `node src/views/TripDesignerView.tests.js`, `node src/views/ActiveTripView.tests.js`, `node src/panels/SavedRoutesPanel.tests.js`, `npm run lint`.

---

# Addendum v12 — waypoint type semantics, routing inputs, and the unsaved-changes guard (2026-09-14)

User request: audit the map view's waypoint model — we now have waypoints with `pointType` (water, food, camp, summit, …) that are POI markers, not route via-points; route-calculation waypoints that participate in ORS routing; and ORS turn-by-turn steps. Should routing waypoints be limited separately from POIs? Are the three kinds handled correctly today?

## 20. Current waypoint model — three things that share one array

`_panelState.waypoints` (`MapPanel.mjs:127`) stores every marker the user places:

```
{ lat, lon, name, type: 'origin'|'waypt'|'dest', pointType?, customPointType? }
```

| Field | Role | Controls routing? |
|---|---|---|
| `type` | Structural: first = `origin`, last = `dest`, middle = `waypt` | No — only affects chip colour / label |
| `pointType` | POI badge: `water`, `food`, `camp`, `landmark`, `trailhead`, `summit`, `viewpoint`, `shelter`, `hazard` | **No — the router ignores it** |
| `customPointType` | User-typed POI label | **No — the router ignores it** |

The route request at `_calculateRoute` (`:3083–3087`) sends every waypoint in order:

```js
for (var i = 0; i < wps.length; i++) {
  coords.push([wps[i].lon, wps[i].lat]);
}
```

There is no filter. A water-source POI placed between start and destination is sent to ORS as a via-point. The server cap of 50 (`map-router.mjs:55`) applies to the total, so 20 routing stops + 30 POIs = 50 and the route request fails.

Turn-by-turn instructions come back from ORS inside `routeFeature.properties.segments[].steps[]` and are rendered by `_renderRouteDetails` (`:3654–3746`). They are display-only — not user waypoints, not editable, not tappable for weather.

## 21. Findings

### High

#### W1 — All waypoints are sent to the ORS router, including POI markers

`MapPanel.mjs:3083–3087` pushes every entry in `_panelState.waypoints` to `/providers/openrouteservice/route`. A waypoint typed as `water`, `camp`, `food`, `landmark`, etc. is treated identically to a mid-route stop.

**Impact:** POI waypoints bloat the coordinate list (wasting the 50-point server cap), can produce unintuitive via-routes through locations the user only wanted to *note*, and mean a trip with many water/camp markers can hit the cap even when the actual route has few stops.

**Fix shape:** filter the coordinate list to routing waypoints only. The natural discriminator is a new `routing` boolean on each waypoint object:

```js
// Routing waypoint (participates in ORS calculation)
{ lat, lon, name, type: 'waypt', routing: true }

// POI waypoint (shown on map, excluded from route)
{ lat, lon, name, type: 'waypt', pointType: 'water', routing: false }
```

Default rules preserving current behaviour for untyped waypoints:
- `type: 'origin'` → `routing: true` (always)
- `type: 'dest'` → `routing: true` (always)
- Mid-route waypoint with no `pointType` / no `customPointType` → `routing: true` (backward compat: untyped waypts route)
- Mid-route waypoint with a `pointType` or `customPointType` → `routing: false` (POI, not in route calc)

The user can override per-waypoint with a toggle in the sidebar row / marker context menu.

### Medium

#### W2 — `_snapshotWaypoints` / `_waypointsEqual` ignore `pointType`, so type changes bypass the unsaved-changes guard

`_snapshotWaypoints` (`:53–58`) captures `{ lat, lon, name, type }` only. `_waypointsEqual` (`:60–67`) compares `lat`, `lon`, `name` only. Changing a waypoint's `pointType` or `customPointType` (via the ⋮ → Set type picker at `:329–358`) does **not** set `_hasUnsavedChanges()` to true, so closing the panel discards the type assignment without a "Discard changes?" prompt.

**Impact:** the user assigns "Water source" to a waypoint, closes the panel, reopens — the type is gone. The same gap means the "Discard changes?" dialog fires on every close after a coordinate change, even when the only difference is a type assignment that was already saved.

**Fix shape:** include `pointType` and `customPointType` in both the snapshot and the equality check.

#### W3 — The sidebar shows all waypoints in one flat list with no routing/POI distinction

`_renderWaypointList` (`:809–888`) renders every waypoint identically: numbered chip, optional type badge, leg distance, role tag (Start / Destination). A waypoint typed as `water` looks the same as a routing midpoint except for the small badge icon. There is no section header, no "Route stops" / "POIs" grouping, and no visual cue that a typed waypoint is excluded from routing.

**Impact:** the user cannot tell at a glance which markers participate in the route and which are optional side-notes. This is the UI gap behind the W1 routing confusion.

**Fix shape:** two sections in the sidebar — "Route stops" (routing waypoints, ordered, reorderable) and "POIs" (non-routing, alphabetical or map-order, no leg distances). A waypoint's routing status is toggled from its context menu or a small chip in its row.

#### W4 — No per-waypoint weather for POI waypoints

The in-app weather integration (`PR-TF.27`, `overlays.mjs`) renders a map-wide rain layer and the weather envelope reads routing waypoints only. There is no way to tap a POI waypoint (water source, campsite, food) and see its forecast. The ORS turn-by-turn steps rendered by `_renderRouteDetails` are tappable but only center the map — they do not offer weather.

**Impact:** a user who drops a "Water" waypoint at a spring cannot check whether that spring is frozen or whether rain is forecast there without manually searching for the location.

**Fix shape:** extend the waypoint marker click / context menu with a "Show forecast" action that calls the existing weather RPC for that coordinate. The ORS step items in `_renderRouteDetails` can carry the same action.

### Low

#### W5 — The "Types map filter was removed" but nothing replaced it

The comment at `:1034` ("Every route waypoint renders a marker (the Types map filter was removed)") documents a removed feature. POI waypoints can currently never be hidden from the map. If a user adds many water/food markers the map can become cluttered with no toggle to clean it up.

**Fix shape:** a small filter chip row above the waypoint list (or a map-layer toggle) that shows/hides POI categories, keeping routing waypoints always visible.

#### W6 — Route instructions (ORS steps) are rendered but not surfaced as navigable waypoints

`_renderRouteDetails` (`:3654`) flattens `segments[].steps` into a list of up to 8 items showing "Turn left after 100 m" etc. These are display-only. They are not part of the waypoint list, cannot be checked off, and cannot have weather shown for their location. The user asked about "route calculation waypoints where we show instructions about turn left, turn right after 100m" — those exist in the rendered HTML but are not interactive beyond centering the map.

**Fix shape:** if navigation-waypoint interaction is desired, render steps as a separate "Directions" section with tappable rows that open the weather forecast for the step's midpoint coordinate. This is additive — the current step list stays as the brief view.

**Superseded (2026-09):** the step rows shipped and their coordinate no longer comes from the range midpoint. A row stands for the step's OWN point — the maneuver at its start, or its END for the ORS arrival step (type 10) — and when that point is a route stop, the STOP's own coordinates win over the vertex ORS snapped it to, matched through the response's own `properties.way_points` (one geometry index per waypoint sent; the map is only built when it lines up with the routed stops). The map's numbered markers keep their per-step midpoint on purpose: they spread along the route as an index, where turn-anchored markers would bunch together.

## 22. Routing-waypoint limit recommendation

| Category | Suggested limit | Rationale |
|---|---|---|
| **Routing waypoints** (start, destination, mid-route via points) | **15 soft / 50 hard** | 15 is plenty for a complex day or multi-day route. The server hard cap stays at 50. The soft cap prompts the user at 15: *"This route has many stops — consider splitting it into two days."* |
| **POI waypoints** (water, food, camp, shelter, summit, …) | **Unlimited** | They are just markers — they do not bloat the route request once W1 is fixed. |
| **Route instructions** (ORS turn-by-turn steps) | Display-only, unlimited | Derived from the route response; not user waypoints. |

The soft cap is enforced client-side before the ORS request (in `_scheduleAutoRoute` and the Calculate button). It does not prevent adding more stops — it nudges. The hard cap is already enforced by `_routeCoordinateCapExceeded` (`:2972–2976`).

## 23. Recommended remediation order

1. **W2** — include `pointType` / `customPointType` in the unsaved-changes guard (small, no behaviour change beyond fixing the silent-discard bug).
2. **W1** — add the `routing` boolean and filter the coordinate list in `_calculateRoute`. Default rules preserve current behaviour for untyped waypoints.
3. **W3** — split the sidebar into "Route stops" and "POIs" sections, with a per-waypoint routing toggle.
4. **W4** — add "Show forecast" to waypoint marker actions and ORS step rows.
5. **W5, W6** — POI visibility filter and interactive step rows (nice-to-have, lower priority).

## 24. Coverage gaps to add

- **Unsaved-changes type test** — assigning `pointType` to a waypoint sets `_hasUnsavedChanges()` to true; clearing it also sets it.
- **Routing-filter test** — `_calculateRoute` sends only `routing: true` waypoints to the API; a POI waypoint between two routing stops does not appear in the coordinate list.
- **Default-routing test** — an untyped mid-route waypoint still routes (backward compat); a typed one does not.
- **Soft-cap test** — adding the 16th routing waypoint shows the nudge toast; POI waypoints do not count toward it.
- **Per-waypoint-forecast test** — tapping a waypoint's "Show forecast" action calls the weather RPC for that coordinate and renders the result.

## 25. Verification commands

```bash
node src/panels/MapPanel.tests.js
node src/panels/SavedRoutesPanel.tests.js
node js/route-ui-helpers.tests.js
npm run lint
```

**Baseline:** all of the above pass today. The findings here are **not** covered by existing tests — notably, `MapPanel.tests.js` has no group for the unsaved-changes guard on `pointType` changes, and no group asserting which waypoints the route request sends.

---

# Addendum v13 — trip-designer waypoint cap and export content gaps (2026-09-14)

User request: the Trip Designer lets users add as many intermediate stops as they want between start and destination with no limit, but a day trip with 20 destinations makes no sense. Also, when exporting GPX and PDF, the exports should include the full route context: route details for GPX, and waypoints + POIs + route details for PDF.

## 26. Trip-designer waypoint limit

### Current state — no cap on intermediate stops

The Trip Designer's "Add stop" button (`tdWireAddStop` in `js/views/trip-designer/wiring.mjs:545-558`) opens the location picker for the next `destination-<n>` slot with **no count check**. A user can add arbitrarily many stops between origin and final destination:

```js
globalThis.tdWireAddStop = function tdWireAddStop(canvasEl) {
  var addStopBtn = canvasEl.querySelector('#td-add-stop');
  if (addStopBtn) {
    addStopBtn.addEventListener('click', function () {
      var container = canvasEl.querySelector('#td-extra-dests');
      var childCount = (container && container.children.length) || 0;
      tdOpenLocationPicker(canvasEl, 'destination-' + (childCount + 1));  // no cap
    });
  }
};
```

These `destination-<n>Lat/Lon` fields feed into `RouteUiHelpers.orderedTripPoints` and the map preview card's polyline. The MapPanel's route calculation cap (50 coordinates, soft 15) is **not** enforced here because the designer's stops become the MapPanel waypoints only when the trip is opened in the map — the designer itself has no routing gate.

### Recommended design

Apply the same soft/hard cap at the point of stop addition, not at export or route-calculation time. This keeps the rule in one place and gives immediate feedback.

| Tier | Limit | Behaviour |
|---|---|---|
| **Soft** | 15 intermediate stops | The "Add stop" button shows a nudge: *"This route has many stops — consider splitting into two days."* The stop is still created. |
| **Hard** | 20 intermediate stops | The button is disabled with a toast: *"Maximum 20 stops per route. Remove a stop or split the route."* |
| **Origin + destination** | Always allowed | These are structural; they do not count toward the stop cap. |

A "stop" here is any `destination-<n>` slot with coordinates. Named-only stops without coordinates are not counted (they cannot participate in routing).

The same cap text should appear in the Trip Designer's Where section, adjacent to the "Add stop" button, so the rule is discoverable before the user hits the limit.

### Fix shape

In `tdWireAddStop`, before calling `tdOpenLocationPicker`:

1. Count existing `destination-<n>Lat/Lon` slots that carry finite coordinates.
2. If count ≥ 20: show the hard-cap toast and return.
3. If count ≥ 15: show the soft-cap nudge (once per session or once per draft) and allow the picker to open.
4. Disable or dim the "Add stop" button at the hard cap.

## 27. Export content gaps

### 27.1 GPX export — missing route steps and POI metadata

**Current behaviour** (`js/components/map-leaflet/exporters.mjs:54-74`, `js/route-exporter.mjs:245-256`):

`buildGpx` writes a `<trk>` with `<trkpt>` elements from the route's track geometry (ORS `routeFeature` coordinates when available, else the waypoint list). Each point carries `<lat>`, `<lon>`, `<ele>` (when present), and `<name>`. The export overlay shows distance/ascent/duration stats.

**What is missing:**

| Missing item | Why it matters |
|---|---|
| Route turn-by-turn steps | A GPX consumer (GPS device, Komoot, Strava) shows the route but not the navigation instructions. The user has to re-derive "turn left after 200 m" from the geometry. |
| POI markers (water, camp, food, …) | Waypoints carry `pointType` / `customPointType` in the saved-route store, but `buildGpx` writes only `<name>` — the type is lost. A water-source waypoint imported into a GPS device reads as a generic waypoint. |
| Route segments metadata | ORS returns `segments[].steps[]` with `distance`, `instruction`, `type`. None of this survives into the GPX. |

**Recommended GPX enrichment:**

- Add `<desc>` elements to each `<trkpt>` carrying the waypoint's type label when `pointType` or `customPointType` is set (e.g. `<desc>Water source</desc>`). This is GPX-standard and survives re-import.
- Add a `<extensions>` block under `<trk>` containing the ORS turn-by-turn steps as `<gpxx:RoutePoint>` or a custom `<ul:step>` element with `instruction`, `distance`, and `type`. Consumers that don't understand the extension ignore it; those that do (including the app's own importer) can surface the directions.
- Alternatively: emit a separate companion `.gpx` for POIs as `<wpt>` elements with `<desc>` carrying the type, distinct from the track.

### 27.2 PDF export — missing waypoint list, POI list, and route details

**Current behaviour** (`js/route-exporter.mjs:384-416`, `js/components/map-leaflet/exporters.mjs:174-262`):

`_buildJpg` calls `renderPdfMapImage(pts, {scale: 2})` which rasterises base tiles + a cyan polyline + numbered start/end markers onto a canvas, then downloads as JPEG. The PDF flow (`_buildPdf`) delegates to an `onPdf` callback supplied by the host — in practice it renders the same map image inside a print window.

**What is missing:**

| Missing item | Current state |
|---|---|
| Waypoint list (route stops) | Not rendered anywhere in the PDF. The numbered markers show position but not name. |
| POI list | Not rendered. POI waypoints are invisible in the export. |
| Route turn-by-turn instructions | Not rendered. The map image shows the line but not "turn left / turn right". |
| Route stats (distance, ascent, duration, descent) | The export overlay shows these in-app before download, but they are not stamped onto the image or included in the print window's page content. |

**Recommended PDF enrichment:**

The PDF export should be a **composite document**, not just a map image. The minimum viable version:

1. **Map image** (top 60-70% of page): the existing `renderPdfMapImage` raster — tiles + route polyline + numbered markers.
2. **Waypoint table** (below the map): origin → each routing stop → destination, with name, leg distance, and cumulative distance.
3. **POI list** (below the waypoint table): icon + name + type label for each POI waypoint.
4. **Route details** (below the POI list or on a second page if long): numbered turn-by-turn instructions from the ORS `segments[].steps[]` array, with instruction text and distance.
5. **Stats footer**: distance, ascent, descent, duration, transport mode.

For the print-window PDF flow (`_buildPdf` → `onPdf` callback), the host page already has access to the full route object (`f.route`) including `routeFeature`, `waypoints`, and `descent`. The callback can compose the print window's `document.write` with the same sections.

For the JPG flow (`_buildJpg`), a single image cannot hold a table — **resolved in §27.5 (2026-09-15)**: the image format now renders the composite sheet (map, headline numbers, elevation profile, numbered directions) rather than the bare map, so it is no longer a "map preview only" export. A full waypoint *table* still belongs to the PDF, which already prints one.

### 27.3 KML export — same gaps as GPX

KML (`_buildKmlString`) writes a single `<LineString>` with geometry coordinates and optional altitude. It has the same structural gaps as GPX: no POI placemarks, no route steps, no waypoint names. The recommended GPX enrichment (extensions block, POI `<wpt>` elements) should be mirrored in the KML builder.

### 27.4 Route details — the shared route sheet (SHIPPED, 2026-09)

The route-details list is exportable now, and the format lives in the shared exporter rather than in the panel that first needed it. `window.RouteExporter.buildRouteSheet(route, opts)` returns `{ filename, mime, text }` — header (name · activity · transport · ISO day), summary (distance, duration with `(est.)` when `routeStatsAreEstimated`, ascent, descent, stop count), the stops with their coordinates and POI type labels, every ORS turn-by-turn step numbered with its own distance, and the `Trip Dialer` creator line (the same string the GPX carries) — and `null` when the route has neither stops nor steps. `window.RouteExporter.exportRouteSheet(route, opts)` builds it and hands it to the shared map downloader (`mapLeaflet.downloadTextFile`, falling back to the local Blob path), toasting the outcome once.

Two contracts are deliberate. **ONE definition of the document:** the numbers come from `RouteUiHelpers.computeRouteStats`, the steps from the same normalizer the GPX export uses (`_routeSteps`), and the copy from the dictionary (`routeSheet.*` section headers + the reused `panel.savedRoutes.*` field labels), so a sheet and the screen it came from cannot disagree — and any surface holding a route object (Saved Routes, Active Trip, a widget) writes the identical document without copying the format. **Export is a READER action:** the Map panel's Route Details foot renders the CTA for read-only previews too (its `#mp-export-details-btn` is wired with the page navigation, before the viewer return), stacked above the destructive Clear route CTA which stays editable-only.

The sheet closes the *text* half of §27.1–27.3 (steps and stop metadata in an export); the GPX/KML/PDF enrichments remain open on their own formats. A native share sheet is deliberately NOT part of it — the share flow was removed from this exporter by request, so the sheet's shareability is the file itself, plus the pure builder any surface can call to produce its text.

### 27.5 The export dialog names the route details, and the image format prints them (SHIPPED, 2026-09-15)

**One profile series.** `RouteUiHelpers.routeElevationProfile(route)` (js/route-ui-helpers.mjs, exposed on the `window.RouteUiHelpers` bridge) is now the single definition of a route's elevation series: the ORS polyline (`routeFeature.geometry.coordinates`, per-vertex `elev`, cumulative haversine distance as x) when it has one, else the stop elevations **only when every stop carries one** — a partly-populated set is refused rather than drawn through invented zeroes. It returns `{ source: 'geometry'|'waypoints', points, distance, min, max, ascent, descent }` or `null`. Consumers: the PDF report (`js/route-actions.mjs::_buildRoutePdfElevSvg`, an ESM import) and the image sheet (`js/route-exporter.mjs`, which reads the bridge). **The reason it exists:** the PDF profile used to be plotted from stop elevations and required every stop to have one, so a *calculated* route — whose stops normally carry none — printed "no elevation data" while the app drew a full chart. The profile is x-ed by distance, never by point index, so the climbs sit where they happened; a stop-only series is labelled `stops only` so the report never over-claims precision.

**The dialog says what the file will hold.** Above the format chips, `_buildIncludesHtml(f)` renders an "In this export" block with two rows — *Turn-by-turn directions* (`N steps`, or *Not on this route* for a hand-drawn chain) and *Elevation profile* (`300–520 m`, or *No elevation data*) — plus a note naming where each format puts them (*PDF and JPG print them; GPX, KML and KMZ embed them in the file.*). Both rows are **textual in both states** (`is-on`/`is-off` is styling, never the message), and both read the same `_routeDetails()` descriptor the image sheet consumes, so the dialog cannot promise a section the file will not have.

**The image format is the sheet.** `RouteExporter.buildImageSheet(route, opts)` is the pure content plan (title, meta, five headline stats, the normalized profile series, the numbered directions capped at `maxDirections` with a `+N more steps` note, creator line; `null` when the route has neither stops nor steps) and `_paintImageSheet(plan, mapImage, canvas)` paints it — map band, stats row, elevation chart (area + polyline, min/max/distance labels), directions with right-aligned distances, footer — sizing the canvas from the measured content so no section is cut off. `_buildJpg` composes it through `_composeImageSheet` (3.5 s guard, `null` on any failure) and writes the JPEG; with no sheet content it degrades to the bare map as a **PNG**. Both the plan and the painter are on the public surface (underscored, like `mapLeaflet`'s internals) because the picture's content is only assertable by driving them.

The JPG format keeps its label: the file really is a `.jpg`. A PNG chip was deliberately not added — the same composed sheet in two near-identical chips is worse than one.

## 28. Summary of new rules

| Surface | Current limit / content | Proposed limit / content |
|---|---|---|
| MapPanel waypoints | 50 total (server cap), no POI separation | 15 soft / 50 hard for routing waypoints; POIs unlimited and excluded from route requests |
| Trip Designer stops | Unlimited | 15 soft / 20 hard intermediate stops; nudge + disable at thresholds |
| GPX export | Track geometry + waypoint names | + POI `<desc>` per waypoint, + route steps in `<extensions>` |
| PDF export | Map image only | Map image + waypoint table + POI list + route details + stats (shipped: map + table + stats + **elevation profile** + ORS directions — §27.5) |
| JPG export | Map image only | The route sheet as one image: map + headline numbers + elevation profile + numbered directions (§27.5) |
| KML export | Geometry LineString only | + POI placemarks, + route steps (mirror GPX enrichment) |
| Unsaved-changes guard | Snapshot/equal ignore `pointType` | Include `pointType` + `customPointType` (W2 from v12) |

## 29. Coverage gaps to add

- **Trip-designer stop-cap test** — adding the 16th stop shows a nudge; the 21st is blocked; origin and destination do not count.
- **GPX POI-description test** — a waypoint with `pointType: 'water'` exports with `<desc>Water source</desc>` in the GPX.
- **GPX route-steps extension test** — a calculated route exports its ORS steps inside a `<trk><extensions><ul:steps>` block.
- **PDF composite test** — the PDF export contains a waypoint table, a POI list, and a route-details section beneath the map image.
- **PDF stats test** — distance, ascent, descent, duration, and transport mode appear in the PDF footer.
- **KML POI placemark test** — a saved route with typed waypoints exports separate `<Placemark>` elements for each POI alongside the route LineString.

## 30. Verification commands

```bash
node src/panels/MapPanel.tests.js
node src/panels/SavedRoutesPanel.tests.js
node js/route-ui-helpers.tests.js
node js/route-exporter.tests.js
node js/components/map-leaflet/exporters.tests.js
node js/views/trip-designer/state.tests.js
npm run lint
```

**Baseline:** all of the above pass today. The findings in §26-27 are **not** covered by existing tests — the trip designer has no stop-cap test group, and the exporter tests assert only the geometry/waypoint payload, not POI metadata or route steps.

---

# Addendum v14 — shared-map layer ownership (2026-09-14)

## 31. One map, many surfaces: the inheritance problem

Every map surface in the app mounts the SAME Leaflet instance — `#map-view-modal` is a singleton the shell re-parents between `#map-inline-container` hosts (the Map panel, the Saved Routes preview, the location/place previews, the trip designer's route viewer). Nothing rebuilds that map between mounts, so any layer a surface leaves attached is silently inherited by the next one. Two shipped bugs came from exactly this:

- a route loaded in the map view stayed painted in the **My Location / place-details preview**;
- a previous route's waypoint pins appeared when **creating a new route** (the original `clearRouteOverlays` fix), and — because the teardown only covered *route* layers — a distance measurement, a "locate me" marker, and the Saved Routes **draw-mode click handler** survived into unrelated surfaces (the handler kept dropping draw pins into whatever opened the map next).

## 32. The ownership table (single source of truth)

`js/components/map-leaflet/overlay-ownership.mjs` lists every member a surface may attach a layer to, each with an owner and a reset policy:

| Policy | Meaning | Cleared by |
|---|---|---|
| `route` | Route/preview content: waypoint groups, route polyline, step + distance markers, draft/hover markers, Saved Routes preview + draw groups (and the draw click handler) | `clearRouteOverlays` on every open **and** before a consumer redraws its own route |
| `open` | Tool output of the opener (measurement, locate marker + accuracy circle, standalone draft pins) and the module-owned GPS-trail / sight-line groups | `clearConsumerOverlays` on every open |
| `preference` | Basemap choice, precipitation overlay, RainViewer radar (and their intent flags) | never — deliberate inheritance |
| `n/a` | Wiring flags, exposed actions, the opener's reset hook | not a layer |

The teardowns are **derived** from that table (`layerKeysFor` / `clearersForReset` / `keysForReset`), so a hand-written key list cannot drift from it. The opener (`MapView.html`) calls `clearConsumerOverlays(mapInstance)` in the same teardown as its own `clearMarkersAndRoute()`, and the opener's private tool closures are reset through a registered hook (`_tdResetOwnLayers`).

Two reset moments, deliberately different: **open** starts from a clean map (a fresh surface must never inherit another's route *or* tool output), while **redraw** clears only route layers — so a surface that re-renders its own route keeps whatever its own tools drew.

## 33. The gate

```bash
npm run audit:map-overlay-ownership
```

Fails when (1) a member is written on the shared instance (`mi._x = …` / `mapInstance._x = …`) with no registry row, (2) a module-level seam holder attached to a map has no row, (3) the teardown stops being key-driven or a declared clearer/handler is not wired, or (4) the opener stops calling the open-time reset. Wired into `check:all` / `check:gates`; self-tested by `scripts/audit-map-overlay-ownership.tests.js` (which drives every detector with synthetic violations so the gate cannot pass vacuously).

---

# Addendum v15 — the Map panel's expand is the WHOLE panel (2026-09-14)

## 34. The map canvas is the panel, not the map div

The Map panel's full view is ONE composition: `.mp-body` is a row of `.mp-map-col` (the map, with its Details panel pinned under it) and the `#mp-sidebar` column to their right. `InspectorSlot` therefore keeps the sheet-head ⛶ **Full screen / Exit** toggle on `panelId === 'map'` — expanding the sheet *is* how the canvas is reached, and the canvas includes the details and the sidebar. Excluding the map (the previous rule, on the rationale that the map had "its own fullscreen drill-in") produced exactly the complaint this addendum records: a bare-map expansion that left the Details panel and the sidebar behind in the sheet.

Rules that still hold:

- **A drill-in hides it.** When the back button is visible (Routes → Builder), Back + Close is the navigation and the toggle gives way. This is applied in `_syncBackButton` as well as in `mountPanel`, because `mountPanel`'s own check runs *before* the back button's visibility for that mount is established (it still holds the previous mount's value), which otherwise left ⛶ sitting next to Back.
- **Narrow viewports never restack.** `.mp-body` stays `flex-direction: row` at every width; the responsive blocks tune the sidebar's width only (28% at ≤960px, 38% at ≤560px). Measured in Chromium at 1440/1200/1000/820/560/420/360px: the sidebar starts exactly at the map column's right edge and the Details panel sits under the map, with no horizontal overflow.
- **`#mp-open-full-btn`** on the condensed card toggles the same `.rail-sheet-wrapper.fullscreen` class, and the panel's `MutationObserver` switches views in both directions — expand lands on the full canvas, collapse returns to the condensed card.

Verification: `node src/shell/shell.tests.js` (the toggle is visible on a top-level map mount, hidden for a Routes → Builder drill-in, hidden for `space-invaders` and `*Full` panels), plus `node src/panels/MapPanel.tests.js` and `node src/panels/panel-content.tests.js`.

## 35. Stop-row chrome: SVG action icons, no role chip

Two changes to the Map panel's stop rows, both user requests:

- **Action icons are inline SVG, never emoji.** The row's weather / edit / delete buttons (and the POI + ORS-step forecast chips) drew emoji, whose glyph comes from the PLATFORM's emoji font — where a codepoint is missing the browser substitutes a placeholder box, which is exactly how the delete button rendered on one machine while its neighbours looked fine. The icons are now `ICO_*` constants built by `_icoSvg()` with `stroke="currentColor"`, the same convention the map's fit-all / expand controls use, sized by `.mp-icon-btn svg` in the stylesheet rather than by a font shorthand. `currentColor` also means the destructive button tints its icon on hover. Text CTAs (e.g. "✏️ Edit route stops") keep their emoji prefix — they are labels, not icons.
- **The Start / End role chip is removed.** The row's bubble already identifies each end by position (green ⛳ origin, amber 🏁 destination, 📍 between), which is what the map markers use too, and the chip cost the name column 32–87px of the sidebar's ~299px content width. Gone from the markup, the stylesheet and the dictionary (`panel.map.endWaypoint`, whose only consumer it was; `panel.map.startWaypoint` remains — the map markers and Saved Routes use it). The MAP MARKERS keep their long role labels.

Verification: `node src/panels/MapPanel.tests.js` — the icons are asserted by shape (the row buttons interpolate an `ICO_*` constant, the SVG strokes `currentColor`, and no icon-only button falls back to an emoji glyph), the chip by absence (markup, stylesheet and key), and the row's column order (icon → body → actions) plus the name column's width floor.

## 36. The global POI library — POIs belong to the ACCOUNT, not the route (2026-09-15)

A POI is a place the user curated on the map (camp, water, summit, food). It used to
be a `routing:false` waypoint inside `route.waypoints`, which meant discarding the route
deleted the user's camps and water sources with it. POIs are now their own store.

**Server — `poi_places` (new collection).** Four RPC methods, registered through the
domain-handler dispatcher like every other domain (`server/rpc/pois.js`):
`listPois` · `addPoi` · `updatePoi` · `deletePoi`. Every read and write is scoped to the
authenticated `userId` (never a client-supplied id), writes pass through an allowlist
projection with coordinate range checks behind the Zod schemas, the per-user ceiling is
500, and `addPoi` is an idempotent upsert on `{ userId, id }` so a replayed offline write
cannot duplicate a POI. Index: `{ userId, id }` (`server/mongo-indexes.js`); the collection
is in the account-deletion sweep (`server/account-deletion.js`).

**Browser — `src/services/PoiStore.mjs`** (mirrored to `/js/services/PoiStore.mjs`, the
sanctioned ESM service path — MapPanel imports it, no new window bridge). Cached reads +
queued writes:

- reads come from a local cache instantly, online or not, and `refresh()` replaces the
  list with the server's, then replays the outbox;
- writes apply locally first and go into an ORDERED outbox that drains on connectivity;
  a failed replay stops at the first failure so a later write can never overtake an
  earlier one;
- the cache is stamped with the owning `userId` and a cache written by another account
  is dropped rather than shown (shared browser);
- cache key: `td_poi_places`, via `TripDialedStorage` (versioned record
  `{ v, userId, pois, outbox }`), owned by this service only.

**Panel (MapPanel).** `_panelState.pois` mirrors the store snapshot; the POIs tab lists
the library (id-keyed rows, rename + delete) and the pins are drawn into their own marker
group `_mpPoiGroup` — separate from `_mpWpGroup` because the route's group is rebuilt on
every route change and the library must survive that. `_mpPoiGroup` is declared in
`js/components/map-leaflet/overlay-ownership.mjs` with reset policy `route` (the opener
clears it, the panel repaints the library right after). Add POI writes to the store rather
than to `waypoints`, so a new POI never touches the route, and the route's endpoint
contract is not reshuffled to make room for it.

**The sidebar tab is remembered across sessions.** `_sidebarTab` is restored at module
load from `td_map_sidebar_tab` (through `TripDialedStorage`, so the physical key is
`tripdialed.storage.v1.td_map_sidebar_tab`) and written in exactly ONE place —
`_activateSidebarTab` — and only when the tab actually changes. That covers both the
user's tab press and the programmatic reveals the user caused (Add POI → the POIs tab,
tapping a POI row), so the panel opens where they left off on the next mount and the next
page load. A value that is not one of the two tab ids is IGNORED: the sidebar must never
open with neither list showing. Without the storage helper the tab is session-scoped.

**The sidebar itself collapses to a rail, and that is remembered too.** `_sidebarCollapsed`
restores from `td_map_sidebar_collapsed` (`tripdialed.storage.v1.td_map_sidebar_collapsed`,
boolean, default EXPANDED) and is written by `_setSidebarCollapsed` — the ONE applier. It is
expressed as a single class on `.mp-body` (`mp-body--collapsed`), which is what lets the grid
track own the rail width (45px: the 44px control plus the sidebar's own 1px separator, so the
collapsed rail is identical on a phone and a desktop) while the read-only rules that hide the
sidebar wholesale keep working. The toggle lives in the sidebar's `.mp-sidebar-head`, so it
stays reachable inside the rail it creates. Two contracts here are deliberate: the flip is
DOM-ONLY (a `_render` would tear down Leaflet and drop the user's pan/zoom), and only a stored
`true` collapses anything — a malformed or foreign value leaves the sidebar expanded rather
than opening the map with its contents hidden for no visible reason.

**The numbered step markers have their own toggle on the Route Details page, and that is remembered too.** `_stepMarkersVisible` restores from `td_map_step_markers` (`tripdialed.storage.v1.td_map_step_markers`, boolean, default VISIBLE) and is written by `_setStepMarkersVisible` — the ONE applier, driven by the `#mp-step-toggle` chip in the page head. The read is fail-safe in the other direction from the sidebar: only an exact stored `false` takes the steps off the map, so a malformed or foreign value can never remove the route's own turn-by-turn markers with no visible cause. Two contracts are deliberate. First, `_drawRoutePolyline` still BUILDS the marker group through the shared `buildStepMarkers` seam and gates only the `addTo`, so the toggle is a layer add/remove (`_applyStepMarkersVisibility`) that never rebuilds or refetches anything — and the flip is DOM-only, never a `_render`, which would tear Leaflet down and drop the user's pan/zoom. Second, the chip is `flex: 0 0 auto` in a head that wraps: measured in Chromium at the panel's real 210-300px sidebar track, the labelled chip never fits beside the title's full width, so it takes its own row (full width at the 44px touch target in the ≤272px container), and the page title is never ellipsized to make room for it. The chip's `on` state is the cyan `buildStepMarkers` uses, and its state is carried by `aria-pressed` — never by colour alone.

**The POIs section's Show/Hide switch is remembered the same way** (user request: "persist the Map
markers (POIs) Show/Hide toggle the same way as the sidebar and step-markers preferences, through one
storage key and a fail-safe read"). `_poisVisible` restores from `td_map_pois_visible`
(`tripdialed.storage.v1.td_map_pois_visible`, boolean, default VISIBLE) and is written by
`_setPoisVisible` — the ONE applier, which BOTH the `#mp-toggle-pois` chip and the mount call, so a
remembered `false` is applied on the first frame (the chip's markup is rendered from the state, so
there is no flash of the wrong label) and the chip, the list, the type chips, the search box and the
POI pins can never disagree. The read is fail-safe like the step markers', in the safe direction: only
an exact stored `false` hides the pins, so a malformed or foreign value can never open the map with the
user's own places invisible (and the search box and chips hidden with them) for no visible cause. The
write happens only on an actual CHANGE, so opening the panel never stamps a value the user did not
choose. This is deliberately NOT a revival of the retired pre-v2 `mp_hiddenPointTypes` list: that was
per-route filter state and stays gone — the per-TYPE chips and the name search remain session-scoped.

**A remembered OFF explains itself** (user request: "Make the remembered POI switch discoverable to
the user who hid it and forgot, so an empty-looking POI tab explains itself"). Because the choice
outlives the session, the tab can open with its rows gone and nothing on screen connecting that
emptiness to a control pressed days ago — and `Show` / `Hide` is a STATE label the reader has to
already suspect. So `#mp-poi-hidden-note` stands where the rows would be: it names the switch, says
the choice is remembered on this device (which is the difference between a preference and a bug), and
carries its own **Show my places** action at a 44px touch target. Three contracts are deliberate.
First, it is a SIBLING of `#mp-poi-list` — the node `_renderWaypointList` rewrites wholesale — so no
list render can drop it; second, its visibility is the `hidden` attribute written by
`_syncPoiHiddenNote`, called from `_setPoisVisible` alone, so the note, the chip, the list and the
pins can never disagree; third, its button calls the SAME `_setPoisVisible(true)` the chip does and
then hands focus to the first restored row (falling back to the switch, never `<body>`), so the tab
leads somewhere instead of just explaining. The note is silent while the markers are shown — a tab
with no places in it is the list's own empty states' job, not this one's. It is announced as well as
drawn (`#mp-poi-hidden-status`, `role="status"`), the tab badge keeps counting the hidden places so
the tab never looks empty from outside, and its icon is inline SVG (`ICO_EYE_OFF`, the shape of the
app's `UL_ICONS.svgEyeOff`) because panel chrome never rides a platform font.

**The same way back from the Route stops tab.** A route whose every point is a TAGGED PLACE (water,
camp, a custom type) has no routing stops at all: `isRoutingWaypoint` files them all under the POIs
tab, so the Stops list is empty BY DESIGN. While the markers are on that is self-explanatory (the
places are one tab away, with the tab badge saying so); with the markers OFF it was a dead end — the
Stops tab empty and the POIs tab hiding its rows too. `#mp-stops-places-note` therefore stands where
the stop rows would be, and reuses the explainer's copy and button (`panel.map.poisHiddenTitle` /
`panel.map.poisHiddenShow`, plus `panel.map.stopsPlacesHiddenDesc` for the route-specific reason).
Its visibility comes from `_syncStopsPlacesNote`, called by BOTH entry points that can change the
answer — `_syncPoiHiddenNote` (so the markers switch and the POIs-tab button drive it) and
`_renderWaypointList` (so a point retyped into a stop, a re-tag or a route load does) — and it is
shown only when `!_poisVisible && _routeHasNoStops()`, never in a read-only mount. The button calls
the SAME `_setPoisVisible(true)` applier as the chip and the POIs-tab explainer, then activates the
POIs tab and focuses its first row, because this tab has no rows to reveal. Like its twin it is a
SIBLING of the list it stands in for and is announced through its own `role="status"` region.

**Two lifetimes share the tab, deliberately.** The POIs tab also lists route stops tagged
with a POI category, which keep their existing (route-scoped) behaviour: they stay
`routing:false` route annotations, they are saved with and discarded with the route, and
their routing exclusion is unchanged. Only "Add POI" creates library POIs. Promoting
tagged stops into the library was considered and declined.

**The map context menu reaches a POI too.** `_openPoiCtxPopover` shows the same shared
popover on a POI marker; because that popover bridges a numeric target only
(`window._mpCtxWpIdx`, read back by MapView), a POI is addressed with the sentinel `-1`
plus a panel-local `_ctxPoiId`, so MapView's existing `removeWaypoint` /
`editWaypointType` / `clearWaypointType` dispatch reaches the library without a second
bridge. The point-type picker therefore takes a TARGET ADAPTER (`{ get, set }`) instead of
a waypoint index — a route stop by list index, a POI by store id.

**Known limits.** A read-only viewer (`props.readOnly`) does not load the library, so a
route preview shows exactly the route it was handed; a POI row's delete is immediate
(parity with the tagged rows, no confirmation); and a global POI's point type is set from
the map menu, not from the sidebar row.

Verification: `node --test src/services/PoiStore.tests.mjs` (13 — outbox order, offline
queueing, per-user cache, malformed state, cap), `node server/rpc/pois.tests.js` (ownership
scoping, allowlist projection, projection of stored docs, idempotent upsert),
`node src/panels/MapPanel.tests.js` (block 22 drives the panel↔store seam) and
`node scripts/audit-map-overlay-ownership.mjs`.

## 37. The calculated-route page scrolls one way, at every column width (2026-09-15)

The steps page (`.mp-route-page`) is a full-height view inside the sidebar, so it owns the
scroll region: `.mp-route-page-body` is the only thing that scrolls, and it scrolls
**vertically only**. `overflow-y: auto` alone is not enough — CSS computes the missing axis
to `auto` as well, so the region grew a horizontal scrollbar the moment a row's fixed parts
exceeded a narrow column. Both axes are therefore stated:
`overflow-y: auto; overflow-x: hidden`.

A step row's fixed parts (number, icon, distance, forecast ≈ 127px with gaps) leave nothing
for the instruction below ~272px of column. The desktop rail gives the page ~286px, the
phone split ~150px, so below that threshold the row becomes a **two-row grid** — identity
line (number, icon, distance) then reading line (instruction + forecast) — and the
instruction WRAPS instead of ellipsizing, because on a phone the instruction is the page.
The query is a **container** query (`container-type: inline-size` on `.mp-route-page`),
keyed to the page's own width, not the viewport: the same page is 286px in the rail and
150px in the phone sheet at the SAME viewport width.

Measured in Chromium at 1280/960/760/700/560/414/375/360/320px (`getComputedStyle` +
scrollWidth/clientWidth): pre-change the region scrolled sideways by 4px at 375/360/320
and six descendants exceeded it; post-change zero. The one remaining finding is
pre-existing and identical on both sides — at 1280px the widest rail still ellipsizes the
longest instructions in one line, which is a readability debt, not an overflow.

`.mp-sidebar-footer[hidden]`, `.mp-tabpanel[hidden]` and `.mp-sidebar-normal[hidden]` are
explicit because those elements declare `display: flex`, and an author `display` rule beats
the UA's `[hidden] { display: none }`. That is now a single global contract: the baseline
`[hidden] { display: none !important }` lives once in `src/styles/styles/_preamble.css`,
and `npm run audit:hidden-display` fails the build when a JS-hidden element is still won by
a more specific/`!important` rule.

Verification: `node src/panels/MapPanel.tests.js` (the narrow-column block, pinned by the
CSS text), `.freebuff/route-details-overflow.cjs` (real Chromium measurement at nine
widths) and `.freebuff/ab-route-details-css.cjs` (six mutations, each must fail the suite).

# Addendum v16 — the unsaved-route guard, and who owns the navigation order (2026-09-15)

**Report:** pressing `← Routes` (`.rail-sheet-back`) in the Map panel "has a return
navigation effect and then shows the confirmation dialog".

**Cause — order, not copy.** `MapPanel` armed its unsaved-work guard by replacing
`window.globalRightInspector.goBack` / `.close` with wrappers. The sheet's back button does not
call `goBack()` directly: it calls `InspectorSlot.backWithAnimation()`, which adds
`sheet-back-nav` (the 0.3s slide-out), and only calls `goBack()` from inside that timeout — so
the wrapper ran *after* the sheet had already slid away. On the `goBack()` return the class was
removed again, sliding the same panel back in, and the discard dialog sat on top of a
navigation the app had visibly taken and undone. Cancelling animated the sheet out and back for
nothing, and a non-listening caller could not tell "deferred" from "nothing to go back to".

**Contract now (one leave guard, shell-owned ordering).** Panels may implement an optional
`beforeShellNav(intent, proceed)` — `intent` is `'back'` (Back / ESC in the Map⇄Routes
drill-in) or `'close'` (✕ / ESC / backdrop):

- `InspectorSlot._withLeaveGuard(intent, action)` consults the **active** panel's hook and does
  nothing until it calls `proceed()`; a hook that throws proceeds rather than trapping the user
  in the sheet, and `proceed` is one-shot.
- `goBack()` = guard → `_goBackNow()` (the stack pop), so it keeps its synchronous boolean for
  hook-less panels but returns `false` while a guard is still asking.
- `backWithAnimation()` = guard → *then* slide out → `_goBackNow()` — the animation can no longer
  run ahead of the question.
- `close()` = guard → `_closeNow()` (the teardown), so nothing is unmounted before the answer.

`MapPanel.beforeShellNav` is `_confirmLeaveEdit` (the discard dialog), and it is also where the
Favourites/Discovery return-to-caller now lives: `props.onMapClosed` fires on `intent === 'close'`
only (Back restores the pushed panel instead), after `proceed()` — it is captured *before*
`proceed()` because that unmounts the panel and clears the callback. Read-only viewers proceed
without asking. The inspector monkey-patching is gone; the `beforeunload` guard is unchanged.

**Tests.** `shell.tests.js` group 26c runs the real `InspectorSlot` against a fake guarded panel:
the back button asks first, `sheet-back-nav` is absent for the whole wait, confirming starts the
animation and restores the previous panel, `close()` leaves `isOpen`/the panel untouched until
the answer, a hook-less panel keeps the synchronous `goBack() === true`, a throwing guard still
closes, and a double `proceed()` closes once. `MapPanel.tests.js` §3b/§3c (+ the v12 W2 guard
case) drive the same hook and additionally pin that mounting no longer replaces
`globalRightInspector.close`.

---

# Addendum v17 — the Details strip is a shared seam (2026-09-15)

**Request:** "make the `mp-details` (route detail and elevation profile) shareable, we will use it
somewhere else."

**What moved.** The strip — the title row, the four stat cells (distance · duration · ascent ·
descent) and the interactive elevation profile — is now ONE module, `js/route-details.mjs`,
extracted from `src/panels/MapPanel.mjs` (god-file decomposition, AGENTS §4.2). `MapPanel` renders
it through the shared builder (`_rdBuildHtml(...)`, `collapsed: true`) and wires it through the
shared `attachRouteDetails` handle; it no longer owns the chart painter, and `_renderElevationChart`
is a thin adapter that feeds the component the route data.

**The seam (named ESM exports, no global).**

| Export | Purpose |
|---|---|
| `DETAILS_IDS` | the default ids (`mp-details`, `mp-details-header`, …) — a consumer overrides any of them through `opts.ids` |
| `ELEVATION_VIEWBOX` | the profile's SVG coordinate space |
| `statValues(stats, opts)` | the four display strings from canonical metric numbers (units, the `+` on ascent, `~` on a modelled duration) |
| `statsFromRoute(route)` | canonical numbers + provenance for a route record |
| `buildRouteDetailsHtml(opts)` | the strip markup, embeddable in any markup pipeline |
| `paintRouteStats(root, stats, opts)` | write the four cells (`null` restores the resting placeholders) |
| `paintElevationProfile(chartEl, opts)` | draw the profile; returns the painted series, or leaves the honest empty state when there is no real elevation |
| `elevationSeries(opts)` | the pure series (geometry first, waypoint fallback, never fabricated) |
| `showElevationCursor(chartEl, km)` / `hideElevationCursor(chartEl)` | drive the cursor from the outside |
| `attachRouteDetails(root, opts)` / `mountRouteDetails(host, opts)` | wire an existing strip / build + wire one → `{ root, ids, paintStats, paintElevation, showCursor, hideCursor, setCollapsed, isCollapsed, destroy }` |

`opts` carries `ids`, `stats`, `coords` (the ORS `[lon, lat, elev]` profile), `waypoints`, `units`,
`titleField` (`false` omits the title row), `collapsed`, `t`/`esc` (default: the shared
`js/route-ui-helpers.mjs` seams) and the chart hooks — `onHoverPoint`/`onHoverEnd`/`onClickPoint`/
`onProfile`. The panel supplies only the map-specific half of that (the pulsing dot on the route
under the cursor, `flyTo` on a tapped point); a second surface supplies its own or none.

**No bridge.** The module deliberately has no `window.RouteDetails`. AGENTS §4.6/§8 keeps the
sanctioned-bridge list closed and `npm run audit:window-namespace:gate-repo` fails on a new
`window.X =`, so the seam is import-only — every consumer of the strip is already ESM.

**Styling.** The strip reuses the `.mp-details*` / `.mp-preview-stats` / `.mp-elevation-chart`
classes that already ship with the shell (`src/panels/MapPanel.css`, included once as `#map-css`),
so a host needs the module plus a container element — no new stylesheet. A host outside the shell
(a standalone/desktop surface) must load that stylesheet itself.

**Tests.** `js/route-details.tests.js` covers the seam directly (113 assertions: the markup
contract — ids, labels, tone, order, escaping — the formatting/unit preference, the profile painter
with geometry and the waypoint fallback, its refusals, the cursor API, and the mount/attach
lifecycle incl. `destroy`). `MapPanel.tests.js` §36 pins the *consumer* half: the panel imports the
shared builder + attach, carries no profile SVG of its own, adds no window global, renders the
component's own ids, paints the cells through the shared formatter, expands through the component's
own disclosure, and releases the strip's listeners on unmount.

**One bug the extraction surfaced (fixed here).** Mounting the strip outside the panel in a real
browser showed that the *routed* stats path handed the component `ascentM: 0` when ORS returned no
elevation at all (2D geometry, no `summary.ascent`) — and a 0 is a measurement, so the strip painted
`+0 m` / `0 m` over a 25 km route nobody had measured. `_updateStatsFromRoute` now derives
`hasElev = summaryAscent != null || hasProfile` (a third coordinate is the evidence a profile
exists) and passes `null` for the gap, so the component shows its resting placeholder; a real 0 that
*does* come with a profile still prints as a real 0. `_lastNumericStats` stays numeric for the
save/export record — only the cells distinguish "unknown" from "zero". `MapPanel.tests.js` pins both
halves (the routed gap case, and the call shape with its `hasElev ? … : null` rule), and
`.freebuff/route-details-overflow.cjs` asserts it in Chromium as the `GAP CASE`.

---

# Addendum v18 — the Saved Routes preview uses the shared strip (2026-09-15)

**Request:** "the shareable `mp-details` — we need to use it here: the route preview."

**Where it mounts.** `SavedRoutesPanel` now renders a host (`<div class="sr-map-details" id="sr-map-details">`,
from `_routeDetailsHostHtml()`) as a sibling of `.sr-map`, *between* the preview map and `.sr-detail`.
That is the canonical place for the component: `.mp-details` is built as the bottom bar of a map column
(full width, top border, dark blurred card), so the preview reads exactly like the Map panel's map
column. `_wireRouteDetails(route)` mounts it from the same post-render pass that boots the preview map
(so it also renders for a route with stats but no drawable geometry), with:

| opt | value | why |
|---|---|---|
| `titleField` | `false` | the detail header already names the route; an editable input here would read as a rename |
| `stats` | `statsFromRoute(route)` | the same canonical model the detail row uses — the two cannot disagree |
| `coords` | the route's `routeFeature` geometry | the profile when the record has a 3D line |
| `waypoints` | `route.waypoints` | the per-waypoint fallback (`<ele>`/altitude from GPX/KML) |
| `t` / `esc` | the panel's own seams | same dictionary + escaping as the rest of the panel |
| `onToggle` | `_saveDetailsState` | the disclosure is remembered |

**One import, no bridge.** This panel is a real ESM module, so it takes the strip by name
(`import { mountRouteDetails, statsFromRoute } from '/js/route-details.mjs'`) — the first and only
import in the file, and the static test now pins exactly that (any other import is still a regression).
No `window.*` bridge was added for it.

**Two rules the second consumer needed.**

1. `js/route-details.mjs` gained `onToggle(collapsed)` — fired only for a **user** toggle, never by a
   programmatic `setCollapsed`, so a consumer that persists the state is not told about its own restore.
   The Map panel passes nothing and is unaffected.
2. An **honesty guard** in the panel: `_routeHasElevationData(route)` is false when the record has no 3D
   profile, no per-waypoint elevation and no positive ascent/descent — in that case the cells are handed
   `null` and show the component's resting placeholders instead of a modelled `0 m` (`saveRoute` stores 0
   for an unknown ascent, and a descent cannot be modelled from distance at all). The detail row beside it
   renders `--` for the same reason.

**Persistence.** `td_sr_details_collapsed` (panel-local `td_sr_*` convention, same as
`td_sr_sidebar_collapsed`; the sibling `td_sr_detail_collapsed` is RETIRED — see Addendum v26, the
detail section is always expanded and mount drops that key). **Unset means collapsed** (raw `null` →
`true`), matching the Map panel's shipping default, so a preview stays a preview until asked.

**Layout, measured in Chromium** (`.freebuff/sr-strip-check.cjs`). Collapsed (37px) costs nothing: the map
keeps its 220px floor and the column does not scroll. Expanded, map floor + strip + detail body can exceed
a short panel (measured at 1100×800 and 375×800) — so `.sr-main` is now `min-height: 0; overflow-y: auto`
(the column scrolls; `.sr-root`'s `overflow: hidden` would otherwise clip the detail's actions out of
reach) and the strip host is capped at `min(360px, 60vh)` with its own overflow. No horizontal overflow at
320/375/900. At a 320px viewport the sidebar (min-width 280) leaves the main column ~0 wide — pre-existing
panel behaviour, not this change (the mobile sheet's rail is the answer there).

**Still duplicated (deliberate follow-up).** The detail body keeps its own `.sr-stats` row and
`.sr-elev-wrap` chart, so the same four numbers now render twice on one screen (the strip collapsed by
default hides that). Retiring those for the shared component is a separate change: the row carries the
estimates caveat icon and its own collapse memory, and several suites pin both.

---

# Addendum v19 — one removal entry point for the Map panel (2026-09-15)

**Request:** "Collapse the Map panel's stop deletion into one function shared by the sidebar row
button and the map's right-click menu, so both entry points keep identical role handling,
recalculation and copy."

**What diverged.** The callers had already converged on `_deleteWaypointAt` — but only for the
*mechanical* removal. Above it sat three per-surface wrappers, and the two surfaces picked different
ones: the sidebar's 🗑️ called `_confirmDeleteStop` / `_confirmDeleteTaggedPoi` (shared confirmation,
stop-vs-POI copy, recalculation warning), while the map's right-click `removeWaypoint` called
`_deleteWaypointAt` **directly** — no warning at all, so deleting a stop from the map silently threw
the calculated route away, and the same menu item removed a *saved* POI without a word while the
library row asked first.

**Contract now (two entry points, one per key type).**

- `_requestDeleteWaypoint(idx)` — every row **of the route**, addressed by index: the sidebar's stop
  rows, the sidebar's route-tagged POI rows, and the map menu's Delete Waypoint. It *classifies the
  target itself* (`_isRoutingWaypoint`): a routing stop gets the stop title and `_deleteStopMessage`
  (which states whether the calculated route is rebuilt from what remains or discarded), a route-tagged
  POI gets the POI title and `_deleteRoutePoiMessage` (the route is not affected). Confirming calls
  `_deleteWaypointAt`, which re-derives the endpoint roles, re-reads the stats and either schedules the
  recalculation or clears the route — so no caller can pick the wrong copy or skip the re-derivation.
- `_requestDeletePoi(id)` — the id-addressed twin, for a **saved** POI (the account's library, which
  belongs to every route): the library row's 🗑️ and the map menu's sentinel target.
- `removeWaypoint(idx)` (MapView's bridge) now **routes into those two** instead of removing: the menu
  asks the same question with the same copy. It returns `true` when a confirmation was requested and
  `false` when there was nothing to ask about (read-only preview, a bad index, or the POI sentinel with
  no open menu — that last one used to delete the library entry directly).
- The three per-surface wrappers (`_confirmDeleteStop`, `_confirmDeleteTaggedPoi`, `_confirmDeletePoi`)
  are retired. `_deleteWaypointAt` has exactly one call site (the confirmed one) — pinned by the suite,
  so a surface that starts removing on its own fails the build.

**Tests.** `MapPanel.tests.js` §26 gains the equivalence block: the sidebar row and
`removeWaypoint(1)` on the same mounted state produce an identical dialog (`title`, `message`,
`confirmLabel`) — the copy compared character for character, recalc warning included — the menu
removes nothing before confirming, confirming removes the same stop, and deleting the origin **from the
map** promotes the next stop to `origin` (the role path is shared, not duplicated). It also pins the
classification (a route-tagged POI index through `removeWaypoint` gets the POI copy), the sentinel
guard, the one-call-site rule and the three-retired-wrappers rule. Probes: reverting the bridge to a
direct `_deleteWaypointAt` fails 6 assertions (and the harness now reports those failures instead of
crashing on the missing dialog), and the source-level callsite pins fail on their own.

**Known gap (not in this change).** The map popover's item labels are hardcoded English in
`src/components/MapView.html` ("Delete Waypoint", "Edit type", …), and the dictionary already carries
an unused `panel.map.removeWaypoint` (`Remove waypoint` / `Eliminar waypoint`) that looks intended for
exactly that item. Translating the popover is a separate change in the legacy-boundary component.

### Addendum v17 — no delete entry point is unguarded (fail closed + one label per target)

**The hole was the fallback, not the routing.** v16 collapsed the removal into one entry point, but
`_confirmDanger` still ran the action when the app's dialog layer was absent (`if (typeof onConfirm ===
'function') onConfirm()`), so every entry point quietly depended on the modal having loaded: with no
host, the sidebar row and the map menu both removed a stop (and a saved POI) without asking. A
confirmation that only happens when a global is present is not a guard.

- `_confirmDanger(opts)` now **returns whether it asked** (`true` when the dialog took the action,
  `false` when it could not be shown) and honors `requireConfirmation`.
- `_requestDeleteWaypoint`, `_requestDeletePoi` and Clear route pass `requireConfirmation: true` and
  return that answer, so a removal can only happen from the dialog's own callback. `removeWaypoint`
  therefore reports `false` for "could not ask" as well as "nothing to ask about".
- The leave guard deliberately keeps the other fallback: with no dialog to show, `beforeShellNav`
  proceeds instead of refusing, because refusing would trap the user inside the sheet.
- **One label per target.** The menu's delete item is MapView's markup (hardcoded English, one word for
  both targets), so the panel now writes it on every open — `panel.map.removeWaypoint` for a route stop,
  the new `panel.map.removePoi` for a saved place — through one helper that replaces the item's text
  node and leaves the U+FE0F bin span alone. Same idea as the header above it, which the panel already
  owned.

**Tests.** `MapPanel.tests.js` §26d mounts a window with **no** dialog host: the sidebar 🗑️, the map
bridge and the library row all remove nothing, the store never sees a `remove`, and the leave guard
still lets the user out. §26e pins that each opener labels the item for its own target and that the
writer never rebuilds the markup (the U+FE0F span). Probes: deleting the fail-closed line fails 7
assertions; dropping the POI label call fails the label pin.

**Browser proof.** `.freebuff/map-menu-delete-guard.cjs` (Playwright, 34 checks) boots the real
MapPanel + real Leaflet + the shipping `#map-ctx-popover` markup, fires real marker `contextmenu`
events and dispatches the exact call MapView's item makes. It shows the menu on a stop reading "Remove
waypoint" (POI: "Remove POI"), the menu and the sidebar row asking character-for-character the same
question, confirming removing that stop from state + rows + markers, the POI path removing from DB +
row + pin, and — with the dialog layer deleted — **all three entry points removing nothing**. It also
pins MapView's item → `removeWaypoint(window._mpCtxWpIdx)` dispatch, so the chain from the menu button
is covered end to end.

**Still open (separate surfaces).** The trip designer's stop pill ✕ (`designer.where.stop.remove`,
`js/views/trip-designer/wiring.mjs`) removes a draft destination with no confirmation, and the map
panel's own "Edit type" on a *stop* is dead code (it looks for the retired `.mp-wp-ctx-wrap` row menu
that no longer exists in the sidebar markup; the POI path works).

### Addendum v18 — the idle add buttons explain themselves on demand

A `disabled` button swallows its own activation, so an idle "＋ Add route stop" / "＋ Add POI" could only
ever deliver the "click on the map first" hint through a hover tooltip: nothing about the control told a
user (or a keyboard user, since a disabled button is not focusable at all) *why* it was unavailable. The
real button stays disabled; the **wrapper** answers instead.

- Each button ships inside `.mp-add-wrap` (`#mp-add-route-stop-wrap` / `#mp-add-poi-wrap`). While idle
  `_syncAddIdleWrap` marks it `is-idle`, gives it `role="button"`, `tabindex="0"`,
  `aria-disabled="true"` and an `aria-label` of "label — hint", and the CSS takes the button out of the
  pointer path (`pointer-events: none`) so the gesture always lands on the wrapper. Armed, the wrapper
  drops all of that, leaving exactly one control in the tab order — the real button.
- `_addIdleHint(kind)` is the ONE source of the words, shared by the click path and the Enter/Space path,
  and it distinguishes the two reasons: with a point selected but the routing ceiling reached, the stop
  button says so ("Maximum N route stops…") instead of blaming a missing map tap.
- The gesture that started on the button is never a request for the hint: a click on the armed button
  bubbles to the wrapper *after* the handler committed the draft (so the button reads `disabled` again),
  and without checking the event target the hint fired on the click that had just done the real thing —
  measured in Chromium, now pinned.

**Tests.** `MapPanel.tests.js` §21b (30 assertions) drives the wrappers through the store/panel harness:
idle state + role/name/tab stop, the click and Enter/Space hint, silence for other keys and for
wrapper clicks while armed, the wrapper going inert when armed, the ceiling copy, and the mid-bubble
regression above. `styles`/CSS pins cover `pointer-events` and the focus ring. Probes: removing the
gesture wiring fails 6 assertions, removing the pointer rule fails 1, removing the target guard fails 2.

**Browser proof.** `.freebuff/map-add-idle-hint.cjs` (Playwright, 21 checks) with the shipping
stylesheet: the hit-test on the *disabled button's own pixels* resolves to the wrapper; a real
coordinate mouse click there toasts the hint and adds nothing; Enter/Space on the focused wrapper say the
same; arming flips the hit-test back to the button and a real click then adds the stop with no hint; and
at the ceiling the wrapper names the ceiling. Screenshot: `.freebuff/map-add-idle-hint.png`.

### Addendum v19 — the reason sits under the button

v18 gave the idle add buttons a wrapper that answers a click and a keyboard press, but the explanation
still required a gesture: the hover `title` and the click toast both assume the user already suspects
something is wrong. The idle state now says why **in sight**, on every paint.

- Each wrapper carries a `.mp-add-hint` line (`#mp-add-route-stop-hint` / `#mp-add-poi-hint`), shipped
  empty and `hidden` so the markup holds no copy. `_syncAddIdleWrap` publishes it while the button is
  disabled and withdraws it — *emptying* it, not only hiding it — when the button is armed.
- The line, the wrapper's accessible name and the toast all come from the one `_addIdleHint(kind)`
  string, so the three cannot drift; the ceiling case therefore reads "Maximum N route stops…" in the
  line as well, instead of promising a map tap the user already made.
- Visibility is the `hidden` attribute alone (`[hidden]` is authoritative here, §8), so there is no CSS
  rule to keep in step; the stylesheet only styles the published state (dim, centred, `10px`, wrapping
  with `text-wrap: pretty`).

**Tests.** `MapPanel.tests.js` §21b (+15) asserts the line is published with the hint copy for both
lists, that its text is identical to the wrapper's accessible name and to the toast, that arming hides
*and* empties it, and that the ceiling case publishes the ceiling copy; plus markup pins (both lines ship
empty and hidden) and a CSS pin (no `display: none` counterpart rule). Probe: dropping the visibility
toggle fails the "goes with it" assertion.

**Browser proof.** `.freebuff/map-add-idle-hint.cjs` (Playwright, 29 checks) measures the published
rectangle: painted, directly below the button it belongs to and across the same width; withdrawn and
emptied once armed; the ceiling copy under a capped button; and, at a 280px sidebar, the sentence wraps
inside its own box with no overflow of the hint or the panel. Screenshots:
`.freebuff/map-add-idle-hint.png` (idle) and `.freebuff/map-add-idle-hint-narrow.png`.

### Addendum v20 — the POI tab searches by name, and the map follows (2026-09-16)

The type chips answer "show me only the water" but nothing answered "where was that spring called
Sierra…". Finding a place meant scanning a list that the account owns and grows, and the pins stayed
pinned while the rows scrolled.

- The POIs tab renders `#mp-poi-search` (a sibling class of the sidebar's geocode box, `.mp-poi-search`,
  deliberately not a reuse: that one geocodes and flies the map, this one filters in place) with
  `aria-controls="mp-poi-list"`, a real `<label>`-free accessible name, and a `#mp-poi-search-clear`
  button that ships `hidden`. Its own `#mp-poi-search-status` is a `role="status"` live region.
- **One query narrows both lifetimes.** `_poiQuery` is session state (never persisted) and the rows are
  matched on the name the user SEES — the fallback label when a POI is unnamed — through
  `_poiNameMatches`, so `_renderWaypointList` (both the saved library and the route-tagged POIs) and
  the two marker renderers never disagree. Matching is case- AND accent-folded via
  `_poiSearchFold` (`'penon'` finds `Peñón`), and a routing stop is never filtered — it is the route,
  not a place the search owns.
- **The type filter and the search compose.** The type chips keep reporting the whole type inventory
  while a query is active, and clearing the query restores the type filter's own state instead of
  resetting it.
- The box follows the section's master switch (`#mp-toggle-pois`): with the markers off there is nothing
  to narrow, so a live input over an empty area would be a dead control.
- The tab badge counts what is SHOWN while a query is active, so it can never disagree with the rows
  beneath it; the un-narrowed total moves into the live region ("3 of 5 POIs shown"). An empty result
  names the query (`No POI matches "zzz"`) and never claims the user has no POIs.
- The input FILLS its row (`align-self: stretch`) and the ≤560px block sets `height: auto` +
  `min-height: 44px` on both the row and the field, so the pointer target is the field itself rather
  than a 12px text box inside a 44px frame.

**Tests.** `MapPanel.tests.js` §29b — the shipping input handler is driven with both lifetimes present:
rows, badge, live region, both marker groups, accent folding, the empty state, the Escape-clears-first
contract, the clear button returning the caret, the composition with the type filter, the master switch,
plus source and copy pins (EN + ES, the query never persisted).

**Browser proof.** `.freebuff/map-poi-search.cjs` (Playwright, 43 checks) boots the real panel + real
`PoiStore` + real Leaflet against a fake server and types with a real keyboard: the pins are counted off
the real layer groups (4 library pins + the 3 route markers), the route-tagged POI follows the query
while the routing stops never do, the accent/case/whitespace cases hold, the field is what a tap lands on
at 380px, and no page errors are raised. Screenshots: `.freebuff/map-poi-search.png` (desktop) and
`.freebuff/map-poi-search-narrow.png` (phone).

### Addendum v21 — Calculate Route stops looking like the commit CTA (2026-09-16)

The sidebar footer stacked two full-width cyan pills: **Calculate Route** and, directly under it,
**Save Route** / **Update Route**. Same fill, same border, same glow — so the tool that *builds* the
route read as a variant of the action that *stores* it (user request: "the user knows that this
calculate route doesn't have anything to do with update route").

- **Structure.** Calculate now owns a row of its own (`.mp-calc-wrap` / `#mp-calc-route-wrap`) above a
  dashed hairline, with the button and a caption inside it. The commit block (`.mp-actions-pin`) is
  untouched beneath the hairline.
- **Visual.** `mp-calc-route-cta` is *outlined* — `border-style: dashed`, a fainter fill, and **no
  primary glow** — while the glow moved onto `.mp-sidebar-footer .mp-btn-primary`, where it now means
  "this commits the route". The button keeps `mp-cta-primary`, which stays a rule-free state hook
  (`:disabled`), so the canonical `.ul-cta` system still owns font, radius and colour tier.
- **Verbal.** `panel.map.calcRouteHint` sits under the button and says what the action is *not*:
  "Builds the route line & steps from your stops. Saving is a separate step." (`Crea la línea y los
  pasos desde tus paradas. Guardar es otro paso.`) It is hidden by the SAME `hasRoute` state as the
  button — a hint over an absent control would be the dead-control problem in reverse.

**Tests.** `MapPanel.tests.js` §18 gained the markup pin (own modifier + the `mp-cta-primary` state
hook), the caption's EN + ES copies, the CSS pins (dashed outline, `box-shadow: none`, the wrap's
hairline and `[hidden]` rule, the glow's new owner), and the source pin that the row is driven from the
same `hasRoute` decision; the driven §26 block asserts the caption row comes back with the button after
the calculated route is discarded.

**Browser proof.** `.freebuff/map-calc-vs-save.cjs` (Playwright, 25 checks) injects the GENERATED global
stylesheet (the `.ul-cta` system lives there — measuring without it would "prove" a difference that is
really a missing stylesheet) and measures the real footer in both shapes: new route (Calculate + Save
Route) and a saved route (Calculate + Update Route + Update & plan trip). It asserts dashed vs solid
borders, glow on the commit action only, a different fill/border pair, both at the 44px target and the
same width, the caption painted *between* the tool and the commit block, the dashed hairline, the
disabled state, the row hiding with its caption, and the 380px case. Screenshots:
`.freebuff/map-calc-vs-save.png` and `.freebuff/map-calc-vs-save-narrow.png`.

### Addendum v22 — the Map-markers switch is a remembered preference (2026-09-16)

Logged here only as a pointer: the contract lives in §36 ("The POIs section's Show/Hide switch is
remembered the same way"), next to the sidebar tab / collapse and the step-marker toggle it now matches.

**Tests.** `MapPanel.tests.js` §29c mirrors the sidebar-collapse group: a remembered `false` paints on
the first frame (chip, list, search box, type chips AND the map's pins — the route's own stops keep
their markers), a stored `'false'` / `0` / `1` / `''` / `{}` / `null` / a foreign key all still SHOW the
pins, both presses are written under ONE key, mounting writes nothing, the round trip reads back, and
source pins keep it collapsed to one key / one reader / one applier / one write path with no raw
localStorage call. `makeFilterWindow` gained an OPTIONAL storage stub, so the sections that do not ask
for persistence keep exercising the "no versioned helper loaded" path.

**Browser proof (v22).** `.freebuff/map-pois-toggle-persist.cjs` (Playwright, 28 checks) uses the REAL
`js/trip-dialed-storage.mjs` and RELOADS the page for every scenario — a real next session: mounting
writes nothing, the press writes `tripdialed.storage.v1.td_map_pois_visible` and no bare legacy key, the
reload paints the remembered state on the first frame with the pins still off, the round trip restores
them, eight malformed values are refused while the literal `false` is honoured, and a corrupt store
leaves the map usable with no page errors. Screenshot: `.freebuff/map-pois-toggle-persist.png`.

### Addendum v23 — the remembered Map-markers switch explains the empty POI tab (2026-09-16)

Contract in §36 ("A remembered OFF explains itself"). Why it exists: the preference outlives the
session, so the failure is a user who pressed the chip last week, forgot, and met an empty POI tab
with no cause on screen — `Show` / `Hide` alone cannot say "and this is remembered".

**Tests.** `MapPanel.tests.js` §29d: a remembered `false` paints the explainer on the first frame
(with the list it stands in for still hidden, and no value written back on mount), the live region
carries the state, a SHOWN switch renders no explainer and leaves the region silent, the action takes
the note down / reveals the list / flips the chip / persists under the one key / repaints both POI
pins / hands focus to a real control, a sidebar re-render keeps it (sibling of the rewritten list),
and the copy is dictionary-driven with BOTH locales present. Source pins keep it to one applier, one
action path and one icon source.

**Browser proof.** `.freebuff/map-pois-toggle-persist.cjs` §[G] (Playwright, 47 checks in total, real
`trip-dialed-storage.mjs`, a real reload between sessions): the explainer is on screen on the first
frame inside the tab it explains, sits between the switch row and Add POI (exactly where the hidden
rows would be), fits its column with no clipped copy and no horizontal overflow, its action is 44px+,
and the badge still counts the two places — then pressing it brings the rows, the pins and the search
box back, leaves the chip in step, persists `true`, and lands focus on the first restored row
("Sierra spring"). Hiding them again brings the explainer back with no reload. Screenshot:
`.freebuff/map-pois-hidden-note.png`.

---

# Addendum v24 — one route surface: the Active Trip panel stops restating the route (2026-09-16)

**The rule.** (Superseded by Addendum v30: the ONE route surface in this workspace is now the
Focus-grid **Trip Route widget**, `slot-trip-route-at`. The Briefing Route Map card named below was
retired.) The Briefing **Route Map card** (`BriefingPanel` `.br-card--route` — geometry through
`RouteUiHelpers.projectRouteSvg`, figures through `_brRouteSummary`) is the ONE place a route's
**geometry, total distance and route duration** render. The **Active Trip panel**
(`ActiveTripFullWidget`) states TRIP STATE only.

**What was removed from the AT panel.**

1. Its own **“Route Map & Leg 1 Itinerary” card** — `_atfRouteMapSvg` (the second polyline), its
   `.atf-map-wrap` / `.atf-map-badge` / `.atf-map-empty` / `.atf-route-line` rules, its empty state,
   and the `📍 <distance> · n waypoints` badge. v10-a had already collapsed its *math* into the shared
   projection; v24 removes the second **surface**.
2. The route distance in the Trip Status chips → `📍 n stops` (the panel's own itinerary count).
3. The progress line's `… km total · … km done` → `… km done`.
4. The Next Waypoint card's cumulative `… total` chip.

**Why it was wrong, not just redundant.** The two surfaces read different sources and could show the
same trip two different ways: the card prints `_brRouteSummary` (the canonical applied-route / chain
summary — 160 km in the browser probe) while the panel's badge printed the applied route's or the
draft's 46.1 km. Two numbers, one route, both on screen.

**Progress is not a summary (the rule's boundary).** The Route Progress card still prints a distance,
and it is the distance **covered**: `_legDistances[lastCheckedWaypoint]` — the cumulative figure for
the waypoint the user last checked in at, which equals the route total once every waypoint is done —
and nothing at all before the first check-in (“0.0 km done” is noise). It used to print `routeDist`
plus `routeDist - _legDistances[current]` labelled “done”: the route **total**, and then the distance
still **ahead**, as the distance covered. Per-leg figures in the itinerary/timeline rows and the
trip length in days stay — they are the panel's own answers.

**Two defects fixed on the way.** (a) With no coordinates the equal-leg fallback divided by
`_totalWps`, leaving the DESTINATION at (n-1)/n of the route (2/3 for three waypoints) and every
leg label short by the same ratio; it divides by `_totalWps - 1` now. (b) The draft-distance
fallback ran only when **no** route was applied, so a route saved without a distance blanked every
leg while the designer already knew the number; it now runs whenever no numeric route distance
exists.

**The endpoints followed (v24-b).** The same rule applies to the route's ENDS: the card prints
`🅰️ origin → 🏁 destination`, so the AT panel stopped restating them — the pre-deploy sub
(`Until departure · 🏁 <destination>`), the `🏁 <end>` fallback chip it pushed when no other chip
rendered, and the completed-trip sub are all gone. The status card now states trip STATE in every
phase (`Until departure` / `On trail · Next: <waypoint>` / `Trip complete`, plus the stop count and
the covered distance); the sub node is omitted when a phase has nothing left to say. The
`destLabel`/`originLabel` plumbing went with it, including the unused `originLabel` parameter that
was threaded through `_atfConditionsCardHtml` / `_wireAtfCondViewToggle` but never read.

**Coverage.** `ActiveTripFullWidget.tests.js` 247 → 263: the card/geometry/badge absence (markup
**and** comment-stripped source, so a doc comment naming a retired helper cannot keep it green),
the stop-count chips, RT-3 re-aimed at the itinerary's own unit-formatted figures, RT-4 re-aimed at
the coerced string distance, and a new *“distance covered, never the route total”* group (none /
partial / complete check-ins). Browser proof: `.freebuff/at-route-dedupe-verify.cjs` (Playwright,
built app) — 18/18: the briefing card still draws geometry + `46.1 km` + `Full map →` and still
states the ends (`🅰️My Location🏁Madrid`), the AT panel shows `📍 3 stops`, `1.4 km done`, no
`total`, no polyline, no badge, and its status card reads `On trail · Next: Penon del Moral` with no
endpoint anywhere in the sub or the chips. Phase coverage is pinned in
`ActiveTripFullWidget.tests.js` (273): pre-deploy, a bare pre-deploy with no chips at all (the old
endpoint fallback), active and complete.

---

# Addendum v25 — the rail footer, the slim strip header, and one disclosure per section (2026-09-17)

**1. ＋ New Route is the rail's footer, not a list child.** The button is now the LAST child of
`.sr-sidebar-content` — a sibling AFTER the scrollable `#sr-course-list`, never inside it — and wears
the canonical `.ul-cta--solid` CTA instead of a panel-local accent-blue background. The old
`position: sticky; bottom: 0` inside the list only helped while the list overflowed: with one or two
routes it sat directly under the last row, nowhere near the bottom of the rail, which is the defect
the user reported. Its visibility follows the results (`hidden` while `.sr-no-results` owns the rail),
set by the same `_renderSearchList` swap that repaints the rows, so the element itself is never
re-created and its mount-time handler survives every keystroke.

**2. The shared Details header is one control family with the rail grip.** `mp-details-header` is a
slim bar (~32px measured in Chromium, down from ~44px): the grip's 1px border and 6px radius, the
label warming to the shared accent on hover, and the chevron losing `.panel-icon-btn-sm`'s inner box —
the BAR is the control, so a second border inside it read as two nested buttons. The chevron keeps its
28×28 hit area (it is the keyboard-operable control; the bar is the pointer convenience).

**Its surface follows the product's accent rule.** At REST the bar rides the app's own glass token
(`var(--glass)`, `rgba(15, 23, 42, 0.55)`) behind the `--border-mockup` hairline — the same glass
family `.mp-details` behind it is built from, and deliberately the grip's relationship too (its rest
fill is `rgba(0,0,0,0.35)`). The ACCENT is the interaction colour across the product: it tints a
control's border, text or fill on hover / active / selected, and is never a wide surface fill. A
rest-state `rgba(6, 182, 212, …)` plate made this the one solid cyan bar in the app (user report: "the
bg blue doesn't match the app"), so the accent now arrives on hover with the grip's own pair —
`rgba(6, 182, 212, 0.10)` fill + `rgba(6, 182, 212, 0.35)` border. Pinned by `MapPanel.tests.js`
(rest fill is the glass token and carries no accent hue; hover is that pair) and measured on the
rendered element in `.freebuff/mp-details-surface.cjs`.

**3. The full-width `sr-detail-toggle` bar is retired.** The detail section's disclosure is
`.sr-detail-collapse-btn`, a 28×28 chevron in the detail **title row**, sharing the grip's surface and
radius. Two consequences are deliberate:

- **The collapsed rule changed with it.** The chevron lives inside `#sr-detail-body`, so the old
  `.sr-detail.collapsed .sr-detail-body { display: none }` would have hidden the only control that
  could unfold the section — a user with a persisted `td_sr_detail_collapsed=true` would have been
  stranded. Collapsed now hides every body child **except** the header row
  (`.sr-detail.collapsed .sr-detail-body > *:not(.sr-detail-header)`), and the header's divider is
  dropped so it does not underline empty space. The persisted key, its fail-safe read and the
  CSS-only in-place toggle are unchanged — the map is still never re-booted by a disclosure.
- **The header lost its own surface too.** `.sr-detail-header` no longer paints
  `color-mix(… var(--bg) 88% …)`; the title/actions row sits on the section it belongs to, instead of
  being a second, darker panel inside an already-dark `.sr-detail`. Only the divider stays (and the
  collapsed state drops that).
- **One cluster of tests changed, not the behaviour.** The groups that pinned the “shared bar” shape
  now pin the chevron + the header-row rule instead.

**A defect the browser probe caught.** `.sr-root`'s `width: auto` button reset had been collapsing the
**shared** strip's chevron (`.mp-details-collapse-btn`, `js/route-details.mjs`) from its 28×28 box to
**21.8×28** inside this panel only — the strip is hosted inside `.sr-root`, and the Map panel's own
copy of the control is not. The reset's exclusion list now names `.mp-details-collapse-btn`; measured
byte-for-byte before and after in the same harness.

**4. The calculated marker moved to the offline badge (and became a clipboard).** The
route-calculated chip left the header cluster (`.sr-route-status`, right after the route name) for the
course row's meta line, where it renders **immediately left of the 💾 offline badge** — the two answer
the same kind of question about a route's data (is there a real line? are the tiles stored?), so they
belong together. The inline checkmark SVG is gone; the marker draws `📋`. Two mechanical notes: the
pair sits in a right-aligned `.sr-meta-tail` cluster that owns `margin-left: auto` (the badge gives
its own up inside it — two competing auto margins on one flex line SPLIT the free space, which would
have parked the clipboard in the middle of the row), and the tooltip became dictionary-driven
(`panel.savedRoutes.routeCalculated`, EN + ES) instead of a hardcoded `title`. The trip designer's
twin (`td-route-status-item is-calc` in `js/views/trip-designer/map.mjs` + the applied-route chip in
`js/views/trip-designer/state.mjs`) was left on the checkmark in this change and picked up the SAME
📋 marker afterwards (the chip's label also reads "Calculated", keyed `designer.route.calcLabel` /
`designer.route.calcTitle` so it can never drift from the row's tooltip).

**Coverage.** `SavedRoutesPanel.tests.js` 385 → 388 (footer placement + hidden state + canonical CTA,
the grip/chevron family, the absence of `sr-detail-toggle` in markup **and** CSS, and the header-row
rule). Browser proof: `.freebuff/sr-rail-footer-checks.cjs` (Playwright, 44 checks) boots the REAL
panel + the REAL shared strip with the shipping cascade (`_preamble`, `_panel-primitives`,
`_buttons`, both panel stylesheets) at 320/375/768/1100px — a SHORT one-route list pins the footer to
the rail's bottom edge, a search that empties the list hides it and clearing brings it back, the
header measures 32px with a blue-dominant surface and a chromeless 28×28 chevron, and a remembered
`collapsed=true` survives a re-mount **and** one click unfolds the section because the title row is
still on screen. Section 8 of the same harness hands the offline badge exactly what the shared
controller paints into it and measures the row: the clipboard is on the same line, 6px left of the
badge, right-aligned with it, and no checkmark SVG remains. Screenshot:
`.freebuff/sr-rail-footer-checks.png`; a self-contained DOM snapshot sits at
`.freebuff/sr-rail-footer-preview.html`.

# Addendum v25 — the Map column gets the rail grip, the details link moves to the bottom, the offline
item measures ONE area, and "Update & plan trip" hands the route over (2026-09-17)

Four user requests on the Map panel (Markers / sidebar), all in `src/panels/MapPanel.{mjs,css}`:

1. **The sidebar collapse control is the rail grip family, not a header chevron.** `#mp-sidebar-toggle`
   was a 28px `.panel-icon-btn-sm` in `.mp-sidebar-head`, so the only way to collapse the ~299px
   column was one small dot in a row that scrolled with nothing. It is now `.mp-sidebar-grip`: a
   14px (18px on hover) **full-height** bar absolutely positioned on the column's inner edge, wearing
   the Saved Routes rail grip's surface verbatim (1px `rgba(255,255,255,0.10)`, `rgba(0,0,0,0.35)`
   fill, `rgba(6,182,212,0.10)` hover + accent glow, `border-radius: 0 6px 6px 0`, `:active`
   `rgba(6,182,212,0.16)`). The `›` / `‹` glyphs are CSS `::before` content, so the button carries
   **no text** — its name is the stateful `aria-label`, which is also why `_setSidebarCollapsed`
   stays attribute-only. `.mp-sidebar-head` is retired (markup + CSS); the outer column's inner
   padding (`10px 10px 10px 20px`) clears the bar so no row ever sits under it. Collapsed, the grip
   spans the whole 44px rail (`width: auto; left: 0; right: 0` — `width` must be `auto`: with
   `left`+`right`+`width` all set the box is over-constrained and CSS drops `right`, which would
   anchor it left and leave the gap on the map side) and the glyph flips to the accent `‹`. On a
   phone it widens to 20px with the column's padding following (a 14px line is not a thumb target);
   the retired rule was a 44×44 box for a 28px button.

2. **The Route Details link is the footer's first row.** It left `#mp-sidebar-normal` (it sat at the
   end of the scrolling content, so it moved with the stop/POI lists) and is now the first child of
   `#mp-sidebar-footer` — below the lists, above the Calculate row and the pinned commit CTA. It is
   a guest of the footer, so the route page (which hides the footer wholesale) still takes it off
   screen with everything else, and no new hide logic was needed.

3. **One route, one area (the "Cached (partial)" vs "Cached" disagreement).** Both surfaces read the
   REAL SW tile cache, so a disagreement means they measured different areas: Saved Routes measures
   the **record** (`routeFeature` → geometry, else `waypoints`, with the recorded basemap/zoom),
   while the Map panel measured its **live** draft. `_cacheTargetForMap()` now resolves the record
   through the new `_savedRouteRecord()` (the ONE lookup, shared with `_savedRouteStats`) and, when
   the panel is editing that record **with an unchanged stop signature** (`_stopSignature`, the same
   count + rounded first/last comparison the shared controller uses), returns the record's geometry
   (falling back to the live polyline when the record predates geometry) — so both answer with one
   tile set. An unsaved stop change — a moved/added stop — changes the signature and the panel goes
   back to its own draft, because then the area on screen genuinely IS a different one. Separately,
   `_persistMapCacheHint` now records the window the warm **actually used** (`outcome.opts`), not the
   panel's live guesses: replaying a different window is the other way "downloaded" and "missing"
   disagreed on reopen.

4. **"Update & plan trip" opens the designer WITH the route.** The handler called
   `globalStartFreshTrip()`, which only mounts the designer — the route was never handed over, so the
   trip opened with nothing loaded (user report). It now runs `_planTripWithRoute(savedId)`:
   the shared create-trip gate, then close the inspector overlay (this panel is stacked — flipping
   the mode underneath it leaves the user staring at the same full panel), then flip
   `globalShellMode` to `'designing'`, then mount the designer **deferred** with `{ route }` as an
   explicit mount prop — the same sequence Saved Routes' "Plan Trip" already proved.

**Coverage.** `MapPanel.tests.js` 1211 → 1223 with a new §37 that drives the real panel: the plan
button persists, passes the gate, closes the inspector, flips the shell and mounts the designer with
`{ route }` (the harness gained `__elsById` so `#shell-canvas` can answer); the offline target is the
RECORD's geometry for unchanged stops and the panel's own draft once a stop changes.

**Browser proof.** `.freebuff/map-grip-plan-footer.cjs` (Playwright, 39 checks, `ALL CHECKS PASS`) boots
the REAL MapPanel with the REAL Leaflet core **and the real ESM seam stack** (`index.mjs`) plus the
shipping cascade, and measures geometry: the grip is full-height, 14px, flush to the column's inner
edge and never overlaps the search box; a press collapses to the 44px rail where the grip fills it,
flips the glyph, hides content + footer, persists `tripdialed.storage.v1.td_map_sidebar_collapsed`
(no bare legacy key) and survives a real reload; clearing the preference reopens the column; the
details link is the footer's first child, below `#mp-sidebar-normal` and above the commit block; the
captured `OfflineMapAction.attach` target carries the record's geometry; the plan-trip click runs the
gate, closes the inspector, flips the mode and mounts the designer with `route.id === 'r-grip'`; and
at 375px the grip widens to 20px with no horizontal overflow. Screenshot:
`.freebuff/map-grip-plan-footer.png`.

# Addendum v26 — the Saved Routes detail section is always expanded (2026-09-17)

The detail card's disclosure is retired (user request). The **full-width**
`sr-detail-toggle` bar went first (v23), replaced by a 28×28 title-row chevron because the section's
*persisted* `collapsed` state would otherwise have stranded a user with no way back — the control
lived inside what it hid. The title-row chevron is gone now too, and with it the state:

- **Markup**: `.sr-detail` renders with no state class, the body is its first child, and the
  title-row button is removed — nothing is left between the header and the content that could fold it.
- **Wiring**: the click handler, the in-place `classList.toggle('collapsed', …)`, the `aria-expanded`
  sync and the `invalidateSize` nudge (there for the height change a collapse caused) are all gone.
  `_detailCollapsed` is no longer module state.
- **CSS**: the control's 28px box, its chevron, the rotation rule and the whole `.sr-detail.collapsed`
  fold are removed; the grip's grouped base/hover/active/focus rules collapse back to naming
  `.sr-sidebar-toggle` alone, and the `.sr-root button:not(…)` width reset drops its
  `.sr-detail-collapse-btn` clause (it keeps `.mp-details-collapse-btn` — the SHARED strip's own
  chevron still needs that exclusion). The `panel.savedRoutes.toggleDetails` dictionary key stays:
  `js/route-details.mjs` still labels the shared strip's disclosure with it.
- **Persistence**: `td_sr_detail_collapsed` is **retired**, not re-interpreted. Mount calls
  `_dropRetiredDetailState()` (best-effort `removeItem`, never a read and never a write), so a user
  who had the section folded simply finds it open and no orphan value is left behind — proven by
  planting `true` and re-mounting.

**Coverage.** `SavedRoutesPanel.tests.js` 399 → 394 (the retired control's pins are replaced by the
inverse ones: no `sr-detail-collapse*` in markup, wiring or CSS, no `.sr-detail.collapsed` rule, no
`.sr-detail-toggle`, and the retired key only ever removed). Browser proof:
`.freebuff/sr-rail-footer-checks.cjs` (Playwright, 52 checks, PASS) now asserts the section renders
with **every** body block visible, that no disclosure element exists in the DOM, and that a planted
`td_sr_detail_collapsed=true` cannot fold it at 320/375/768/1100px and is cleaned up by the mount.

# Addendum v27 — the metric is called INTENSITY (2026-09-17)

The detail card's last row was labelled **Difficulty** while rendering the graded ⚡ pill
(`Easy` / `Moderate` / `Strenuous`) — the label named a different metric than the value (user report).
The UI now says **Intensity** in both places that spoke: the row label (`panel.savedRoutes.intensityLabel`,
EN + ES) and the pill's tooltip, which was a hardcoded untranslated `"<level> difficulty"` and is now
chosen per level from the dictionary (`panel.savedRoutes.intensityTitle.{easy,moderate,strenuous}`).
The tooltip is a **whole phrase** per language ("Easy intensity" / "Intensidad suave") rather than a
translated label glued to a translated suffix, because that word order differs between EN and ES —
the same rule the rest of the dictionary follows. The retired `panel.savedRoutes.difficulty` key is
removed from both locales (nothing else referenced it; the shared strip's `toggleDetails` key stays).

**The persisted field is unchanged on purpose.** A saved route still stores `difficulty` (a level 1–3),
so no migration, no re-keyed user data and no reader change — only the copy and the key that carries
it. `_buildIntensity` keeps its name and its fallbacks keep working without the dictionary.

**Coverage.** `SavedRoutesPanel.tests.js` 394 → 401: the row label is pinned through the translator
call, the tooltip must come from the per-level dictionary key, no hardcoded `" difficulty"` string may
return, all six new entries are asserted in EN **and** ES, and the retired key must be absent from the
dictionary. The Chromium harness grew section 4b, which reads the **rendered** card rather than the
source: a row is labelled Intensity, no row says Difficulty, the pill keeps its `sr-intensity` grading,
the tooltip ends in “intensity”, and the word “Difficulty” appears nowhere in the card's text or any
`title` attribute.

# Addendum v28 — the condensed Map card opens READ-ONLY (2026-09-17)

The condensed card in the inspector is a **preview**, so the user asked that pressing the thumbnail
(“clicking on the map”) or the `⛶ Open Full Map Canvas` CTA opens the map **read-only**. The three
ways out of the card now route through ONE transition, `_viewerOnExpand()`, which sets
`_readOnlyMode = true` **before** the full render (every reader of the flag — the `.mp-readonly-mode`
root class, the sidebar gate, `map-readonly` on the host — reads it at render time):

- the CTA (`#mp-open-full-btn`) calls `_expandCondensedCard()` — the **keyboard** path;
- a press inside the thumbnail is caught by a **card-level** click handler guarded by the preview's
own `getBoundingClientRect()` (the compact host is deliberately `pointer-events: none`, so the press
lands on the card; the hero and the rest of the card stay inert);
- the sheet's own `⛶` button is caught by the existing MutationObserver on the wrapper's class, so one
rule covers it without a second listener.

The editable canvas is untouched: the rail's Map tool and Saved Routes → New/Edit route mount the panel
with `view: 'full'` and no `readOnly`, and `_readOnlyMode` is re-read from props on every mount — the
flag is per-**expansion**, not sticky.

**A drag is not a press.** A read-only card is the one case where the preview itself is live
(`.mp-readonly-mode #map-inline-container.map-readonly { pointer-events: auto }`), so panning the
thumbnail ends in a click too. The card records the `pointerdown` point and ignores any click whose
pointer travelled more than 6px — otherwise a pan would throw the user into the full canvas.

**The read-only marker is now copy, not CSS.** `VIEW ONLY` was a `.mp-header-title::after` content
string, which can only ever ship English; it is now `<span class="mp-viewonly" data-i18n="panel.map.viewOnly">`
(EN `· VIEW ONLY` / ES `· SOLO LECTURA`) styled by `.mp-viewonly`. This matters more now that every
condensed card expands into a viewer — the marker is the only thing telling the user the map they just
opened cannot draft or edit.

**The CTA is no longer hidden on the card that owns it.** The read-only hide rule was
`.mp-readonly-mode .mp-open-full-btn`, and `.mp-full` is the only render that has one — so a bare rule
hid the CTA on the condensed card: a user who expanded and collapsed the sheet lost the only keyboard
path back to the canvas, and a pre-existing single-location read-only mount could not reach the big map
at all. It is scoped to `.mp-readonly-mode.mp-full .mp-open-full-btn`.

**Fixed on the way — the card was rendered twice over.** `_render()` wrapped `_buildCondensedHtml()`
(which owns the `.mp-condensed` root, the same markup `getContent()` returns) in a SECOND
`.mp-condensed`, so the card's `padding: 12px` and `gap: 10px` applied twice — the exact nesting visible
in the user's DOM dump. The sheet wrapper now carries only `.sheet-condensed`.

**Coverage.** `MapPanel.tests.js` 1227 → **1247** (section 38): the four structural pins plus a
behavioural run through the REAL handlers on a pressable slot — a press outside the preview does
nothing, a press that travelled 100px does nothing, a still press inside opens the full canvas with
`mp-readonly-mode` + `map-readonly` and the viewer marker, the CTA takes the same transition, and a
read-only card keeps its CTA and expands into the viewer. `.freebuff/map-grip-plan-footer.cjs` grew
section 7 in real Chromium: ONE `.mp-condensed` root at 12px inset, a real mouse press inside the
thumbnail expands the rail sheet and lands read-only (sidebar + toolbar hidden, marker visible), the
collapse returns the card **with** its CTA still hittable, a real drag pans the map (the click is
delivered, the card stays put, the map centre moved) and the CTA opens the same canvas at phone and
desktop widths.

Unchanged pre-existing red gates: `audit:emoji-presentation` (`src/components/MapView.html:318`) and
`audit:parse5-fragile` (`src/shell/chrome/RailMounts.mjs:447`, `src/sw.js:358`).

# Addendum v29 — the map menu's “Add as POI” asks for the TYPE, at the click (2026-09-17)

The right-click menu is **MapView's markup** (the panel only handles its actions), and the item's copy,
the type chooser and the whole add path already existed — but the **built fragment** the app actually
serves (`public/fragments/map-view.html`, mounted by `FragmentLoader.mount('map-view', …)`) predated
the item, so the running UI showed “Add as Waypoint” only. Rebuilt; the served fragment now carries it
(`grep -c add-poi public/fragments/map-view.html` → 4).

**The type is chosen at the point the user clicked.** MapView measures the click (container box +
Leaflet's own `latLngToContainerPoint`, never the raw lat/lon) in `_ctxAnchorRect()` and passes
`{ anchorRect }` with `addPoiFromMap(lat, lon, opts)`; `_wpRepositionPopover` now accepts an anchor
**point** as well as a button, so the chooser opens where the user is looking instead of hanging off the
sidebar's Add-POI button — which may be scrolled, collapsed or (before this) **required** for the picker
to open at all. Choosing a type remains the commit step (`_createDraftPoi` → ONE `addPoi` write carrying
`pointType`); dismissing it still creates nothing.

**Two defects the measurements found, both fixed:**

1. A null anchor collided with the picker's “a second tap on the same anchor closes it” test
   (`_poiTypeAnchor === anchorEl` with both sides null), so a map-menu chooser closed itself the moment
   it opened. Now guarded with `!!anchorEl` — the toggle needs a real anchor element.
2. `_renderWaypointList()` closed the chooser on **every** repaint and its orphan sweep deleted the node,
   so a keystroke in the POI search box — or the POI store's async refresh landing — made the chooser
   vanish before the user could answer. The render now closes it only when what it hangs on is **inside
   the lists being replaced** (a row's own icon); the sweep spares a chooser that outlived the render.

The item's icon is inline SVG (`UL_ICONS.svgCamp` geometry) instead of the bare 🏕: **`audit:emoji-presentation`
is now GREEN** — that finding was `src/components/MapView.html:318`, the line the audit itself named. The
menu's labels stay hardcoded English like their neighbours; a dictionary pass over the whole menu is its
own change, not this one.

**Coverage.** `MapPanel.tests.js` 1247 → **1262**: the map-anchor picker (positioned against the point),
the no-sidebar-button path, the null-anchor toggle guard, the repaint rule in both directions, and the
`MapView` side (SVG icon, measured anchor, anchor passed with the call). `.freebuff/map-grip-plan-footer.cjs`
grew section 8 in real Chromium: the chooser opens at the click (right-aligned to it, inside the map,
on None with one checked option), survives a synthetic-`input` repaint, is not covered by anything at
its centre, writes exactly one `addPoi` stamped `pointType: 'water'` at the clicked coordinates, and a
row-anchored chooser still closes with the rows it belongs to.

---

# Addendum v30 — the route card leaves the briefing, Trip Route takes Focus, one sun calculator (2026-09-17)

**The route surface moved to the card that already draws it live.** The Briefing **Route Map card**
(`BriefingPanel` `.br-card--route`) is RETIRED, together with everything that existed only to serve it:

1. the card markup (including its map-plugin + destination gate) and its "Full map →" action;
2. `_brRouteMiniHtml`, `_brRoutePoints`, `_brRouteSummary`, `_brFormatDistKm`, `_brFormatLocation`,
   `_brHaversineKm` and `_brFormatDuration` (each had exactly one caller: the card);
3. `.br-card--route`, `.br-route-mini`, `.br-route-svg`, `.br-route-path`, `.br-route-node*`,
   `.br-route-ends`, `.br-route-from/-to`, `.br-route-dot*`, `.br-route-line`, `.br-route-arrow`;
4. `atSetRouteCardSlim` / `atSyncRouteCardVariant` and their call sites in `ActiveTripView`
   (the slim-vs-full variant switching, plus the `at-map-panel-open` canvas class);
5. the `briefing.routeMap.*` dictionary keys (EN + ES).

**Why retire rather than keep it slim.** v24 made the card the workspace's one route surface because the
Active Trip panel was drawing a second, contradictory polyline. That reasoning did not survive the Trip
Route widget arriving in the same workspace: the widget draws the route **live** (real Leaflet preview,
geometry, the shared stats, waypoint pills, check-in state) where the card drew a static 100×46 SVG. The
slim variant existed only to stop the *card* duplicating the *map panel*; with the widget in Focus the
card duplicated *it*, and the two could disagree again.

**Trip Route is now a Focus-grid card.** Its template home moved from `#ov-secondary-grid` to
`#ov-focus-grid` (second slot, after Trip Prep), so the first paint — before any step layout has run —
already shows it there. `AT_STEP_FOCUS_SLOTS` already listed it for the active/trail steps; the planning
steps (`weather`, `gear`) keep it in `AT_STEP_SECONDARY_SLOTS`, so the step layout still demotes it (and
collapses it to its mini card) exactly as before. This is what `AT_FOCUS_TEMPLATE_ORDER` always claimed.

**Its stats strip is two rows, not three.** `tr-stats` + `tr-mode` were a wrap-flex strip plus a
separate mode pill row, so the card stacked three rows of trip facts and could grow a fourth as values
widened. Both are now ONE `grid-template-columns: repeat(3, minmax(0, 1fr))` block: five figures plus the
transport mode as the sixth cell, i.e. exactly two rows at any width. The mode cell lost its pill
styling (it is a tile like its neighbours) and its label is the new `widget.tripRoute.mode` key —
"Transport mode" is the tooltip.

**One sun calculator — and it was never reaching the app.** The reported `05:55 / 18:05` (designer
Environment card, Skyline widget) against the topbar's `08:10 / 20:20` was a **solar-time answer with no
meridian or zone correction**, produced by copies of the same math: `SkyDataService`'s inline fallback,
the Skyline widget's own noon-anchored approximation, and the designer's `(40.0, null)` latitude-only
call. All of them now read `TripTimeAdvisor.sunTimesFor(lat, lon, date)` — the canonical, place-aware
calculator — and the two inline copies that remain (topbar pill, `DashboardView._computeDaylight`) are
documented partial-boot fallbacks that keep the same corrections. The designer resolves the **home
location's latitude AND longitude** once, from `SkyDataService.readHomeLocation()`.

**The build was the other half of the bug.** `public/js/services/SkyDataService.mjs` and
`public/js/utils/TripTimeAdvisor.mjs` were stale: the fixed source had been committed to `src/` but the
mirrors still carried the old math, and the shell imports `/js/services/SkyDataService.mjs` — the BUILD
copy. `npm run build` is what actually delivered the fix; `check:mirror-pairs` (which only resolves
`.mjs`/`.js` naming pairs) does not catch a stale `public/` copy, so this is a freshness gap to watch.

**Coverage.** `TripTimeAdvisor.tests.js` pins the clock reading (`38.98, -3.93`, 17 Sep 2026, tz +2 →
≈08:10 / 20:20), the zone-shift delta, the longitude term, both polar flags and a cross-realm Date.
`BriefingPanel.tests.js` 49/0 (the card is gone in EN and ES, no `br-route-*` markup, no
`briefing.routeMap` lookup, the Conditions Preview marker survives). `panel-content.tests.js` pins the
same inverse contract across map-plugin-on / -off / no-destination. The `.freebuff/map-grip-plan-footer.cjs`
and `.freebuff/sr-rail-footer-checks.cjs` Chromium harnesses plus `.freebuff/at-route-dedupe-*` re-run
against the built app.

---

## Addendum (2026-09-18) — previews open readers, and they start clean

The full inventory of every surface that draws a map or a route line, the view-mode contract, and
the cleaning contract are now one document: **`docs/map-preview-consistency-audit-2026-09.md`**.
Read it before adding a map preview or an "open the map" action.

Two rules from it apply to the surfaces this document describes:

- **A preview opens a READER.** A surface that shows a thing (a place, a route, a trip) hands the
  user the read-only MapPanel — the canonical opener is `mapLeaflet.openReadOnlyLocationsMap`,
  which forces `readOnly: true` itself, and the AT route viewer is
  `ActiveTripView.globalOpenActiveTripMap`. Only the drafting entries (Saved Routes → New Route,
  Discovery/Favourites → Create route, the designer route ✎) open the editable canvas.
- **A preview starts CLEAN.** The shared inline map already drops route/tool overlays on every open
  (`js/components/map-leaflet/overlay-ownership.mjs`; `preference` members such as the basemap
  deliberately survive). The panel's own working route is the other half: a mount with NO route
  context retires a finished session's route, an interrupted draft is preserved, and a confirmed
  discard retires it on the spot — see the audit's Contract B.
- **The basemap list has ONE source, and surfaces never name one.** `MAP_CONFIG.tiles`
  (`src/utils/Config.mjs`) declares every basemap together with how it is presented — `name`,
  `label` (short picker label, falls back to `name`) and `icon` (optional). A surface that draws a
  map asks `mapLeaflet.createBaseLayer(L, mapLeaflet.activeTileId())`; a surface that OFFERS a
  choice renders `mapLeaflet.tileOptions()` in config order. Never hardcode a tile id, label or icon
  list, and never declare a second default (`defaults.tileId` is deliberately gone: the FIRST entry
  of `tiles` is the default). The ONE exception is the service worker's cache-first host allowlist
  (`TILE_HOST_PATTERNS` in `js/offline-cache.mjs`) — it stays explicit because it is a caching
  boundary, and `js/offline-cache.tests.js` fails until a newly configured basemap's host is added
  there. See the audit's §6.3.

---

## Addendum (2026-09-18) — a row deep-link must force the sheet FULL

The Saved Routes **widget** row and the Saved Routes **panel** are two different states of one panel id,
and the panel picks between them from ONE signal: the presence of `fullscreen` on
`.rail-sheet-wrapper` (`mount()` reads the class into `_view` — `'full'` or `'condensed'`, and
`_observeSheetFullscreen()` keeps them in sync afterwards). The condensed view builds the recent-routes
list and **never consults `_selectedRouteId`**.

So `props.routeId` alone is not a deep-link. The row tap used to call
`mountPanel('saved-routes', { routeId })` with no options; a top-level mount **collapses** the wrapper
(`InspectorSlot` removes `fullscreen` for every non-`push`, non-back mount) *before* the panel mounts,
which is precisely the state in which the selection cannot be shown — the user tapped a row and landed
back on the same rows. The canonical opener therefore forces the state the selection lives in:

```js
window.globalRightInspector.mountPanel('saved-routes', { routeId: id }, { fullscreen: true });
```

`fullscreen: true` is the shell's documented pre-mount force-expand (the same option the designer's
route-edit ✎, the gear optimizer/closet swap and Discovery/Favourites use for the map). It is applied
to the wrapper before `panel.mount()` runs, so mount reads `'full'`, takes `props.routeId` into
`_selectedRouteId` and renders that route's map + detail. The list entries ("View all", the empty-state
CTA) pass neither, because the condensed list *is* what they ask for.

Two properties worth keeping:
- **A row that is not the first must deep-link its own route.** The id is read from
  `row.getAttribute('data-route-id')` at click time, never captured once.
- **A refused mount must not swallow the tap.** The opener treats `mountPanel(...) === false` as
  failure and continues to the `globalShowPanel('saved-routes', props)` fallback, which now carries the
  route id so the selection survives even without the inspector. `SavedRoutesWidget.tests.js` pins the
  row click, the per-row id, the condensed list mount and both fallback shapes.

---

## Addendum (2026-09-18) — the offline-map flow narrates itself on `console.warn`

The offline-map pipeline (estimate → coverage read → warm → verify → delete) has a diagnostic channel,
and it is **`console.warn` on purpose**: a user running the built app has `window.__APP_MODE =
'production'`, and `Logger.resolveLevel()` answers `'warn'` for that — so `_Logger.info`/`debug` are
silently DROPPED exactly where a user reports "we are getting some error". `console.log`/`debug` are
banned by `audit:console`. `console.warn` is the one sanctioned channel that reaches that console, so
every line is a single warn tagged `[offline-map]` (`src/components/OfflineMapAction.mjs`) or
`[tile-cache]` (`js/components/map-leaflet/tile-cache.mjs`), emitted on a phase change or a verdict —
never once per tile.

What the lines answer, in the order a user hits them: is there a seam at all (a missing
`mapLeaflet.warmRouteTiles` / `isRouteCached`, said once per controller rather than once per render);
what the action started with (target id, tile window, estimate, whether the target was already marked
stored); what the cache read back (state + cached/missing/total); how big the queue is and whether
`maxTiles` capped it; **why a tile did not land** (an HTTP status + content type that is not an image
is a tile host answering a rate-limited request with HTML, a refused `cache.put`, a dead socket — up
to five named, with the remainder counted in the closing summary); and the verdict (`OK` with coverage
and the verified count, or the exact failure key the control keeps showing as "↻ Retry").

**The `file://` tripwire.** A URL the warm is about to fetch that is not `http(s)` is reported by name
—

```
[tile-cache] NON-WEB TILE URL — this is the "may not load or link to file:///" cause: file:///…
```

— because that is the browser's security error (`Content at http://… may not load or link to
file:///`), and the alternative was a silent tile-by-tile failure with nothing pointing at the tile
template that produced it. `tile-cache.tests.js` pins both the tripwire and the reason per refusal
against a stubbed browser that refuses non-web URLs the way the real one does.

**No line carries the user's coordinates** (AGENTS §4.5): a warm reports counts and states, and only a
FAILING tile names its own public CDN URL. Both suites assert that, and
`.freebuff/offline-map-diag.cjs` proves the whole channel end-to-end in the BUILT app — a real 2-tile
warm against the live tile host, with a `_Logger.info` probe asserted SILENT in the same console.

## Addendum (2026-09-18) — a viewer map shows the user's POSITION, and nothing else you act through

A read-only full map (the Saved Routes route preview, the Map panel viewer, an expanded preview) used
to hide MapView's whole `.map-actions-ctrl`, which threw away the one tool a viewer actually needs:
📍 **locate-me** — "where am I on this route?". It is the only map action that reveals nothing about
the route and edits nothing: it reads `navigator.geolocation`, drops the `_mvLocateGroup` "You are
here" pin and moves the camera.

The viewer's control set is therefore the **navigation kit plus locate-me**: Leaflet zoom +/−, the
`map-fit-zoom-btn` anchor in that zoom bar, the scale rule, the north compass, and 📍 locate-me. The
**editing** tools stay hidden — 🧭 reset view (it discards the bounds the viewer just fitted) and
📏 measure (it draws tool layers on the shared map) — together with the right-click context popover.
The 180px `mp-cond-map` thumbnail still hides the entire stack, because it is a static picture whose
click expands to this viewer.

Three things make that contract enforceable rather than incidental:

1. **The tools are selected by ROLE, never by text.** MapView tags each anchor
   `map-action-locate` / `map-action-reset` / `map-action-measure` on top of the shared
   `.map-action-btn` look, so the viewer rules cannot break when a title or aria-label is translated.
2. **The host class IS the gate.** `#map-inline-container.map-readonly` and
   `#map-view-modal.map-preview-expanded` hide reset + measure; a host without `map-readonly` (the
   editable canvas) is untouched and keeps all three; `mp-cond-map` still hides everything.
3. **One control, one implementation.** The Saved Routes preview used to draw its OWN 30px 📍 chip
   (`.sr-map-tools` / `#sr-map-locate`) precisely because the shared stack was hidden — a second
   geolocation path with weaker permission diagnostics. It is retired: the preview carries no map
   tool row, wires only the shared fit anchor (`_ensurePreviewFitControl`), and its `panel.savedRoutes`
   `mapLocate` i18n key went with it.

Measured on the rendered element in the built app by `.freebuff/viewer-map-tools.cjs` (13/13): the
preview host is `map-readonly pp-fill`; 📍 is `display: flex` in a 30×30 hit-testable box and is the
topmost element at its own centre; 🧭 and 📏 are `display: none`; the context popover is `none`; the
zoom bar still carries the fit anchor; a click asks geolocation for a position and drops the "You are
here" pin at the reported coordinates; the page holds exactly ONE locate control (no panel chip); and
toggling the host classes proves the other two contracts (editable → all three tools, `mp-cond-map` →
none). `MapPanel.tests.js` (1362/0) and `SavedRoutesPanel.tests.js` (410/0) pin the rules and the
retirement; `panel-content.tests.js` (3338/0) pins the expanded overlay.

## Addendum (2026-09-18) — view-only has TWO scenarios, and one predicate decides both

A read-only Map mount is one of two things, and `_readOnlyHasRoute()` — the predicate the sidebar already used for
"does this viewer get a Stops tab" — decides which:

| | **Scenario 1 — holds a route** | **Scenario 2 — just the map** |
|---|---|---|
| Activity label (⛰️ Hiking) | kept, as a static LABEL | **not rendered** — there is no route for it to describe |
| ⋮ More options | kept (Export GPX, Download map, Plan a trip, open elsewhere) | **not rendered** — every item in it is a route action |
| Basemap picker | kept | kept — it is a MAP option, true of any map |
| Sidebar | Stops + POIs tabs | POIs alone (no lone-tab strip), folded to its rail |
| Sidebar search | works | works |

Both removals are withheld IN THE MARKUP rather than hidden by CSS, so a viewer never gets a menu that opens onto
nothing, and `_bindPopover` / `_wireMorePopover` are null-safe about the missing nodes. One predicate means the
toolbar and the sidebar can never disagree about whether this mount is showing a route.

**The search box was a visible, dead control.** `_wireSearch` now runs in the shared READ-surface block (above the
viewer early return, with the tile popover, the ⋮ menu, the tabs, the details strip and the sidebar grip), because
looking a place up is READING. Two consequences worth stating:

1. **A viewer's lookup never adopts the place.** `_geocodeAndFly` writes `_geocodedName` and rewrites the header's
   "Home base …" line; both are the panel's own identity (they seed the route's default title and the next geocode
   pass), so a viewer guards them behind `_readOnlyLookup` and keeps only the fly-to, the toast and the cleared field.
2. **One path for both gestures.** Enter in the field and the GO button call the same lookup, so they cannot diverge
   (the same reason the fit anchor is adopted rather than re-bound).

Measured in the built app by `.freebuff/viewer-scenarios.cjs` (**17/17**): scenario 1 keeps the pill + ⋮ + tile picker
+ search and its Enter lookup flies Madrid → the searched place; scenario 2 has no `#mp-activity-pill` and no
`#mp-more-wrap` (so no Export and no Download map item either), keeps the tile picker and the search, flies on Enter
**and** on GO (tested against a DIFFERENT pair of coordinates, so "it moved" cannot be satisfied by the map standing
still), and its header still names the place it was handed afterwards. `MapPanel.tests.js` group 39c pins the same
split on a stubbed DOM (1,362 assertions total), including the two contracts a mount cannot show: the predicate, and
the position of `_wireSearch(slotEl);` above the viewer return.

## Addendum (2026-09-18) — a viewer's Download map is live, and it is the route's own window

**Question asked:** the ⋮ menu's Download map item in a read-only route viewer — make it work, or withhold it like
the other dead viewer controls.

**It already worked, and that was worth proving rather than assuming.** The item is wired where every other reader
control is (`_wireMorePopover`, inside the shared READ-surface block above the viewer early return), so a viewer gets a
live control: `.freebuff/mp-viewer-download.cjs` mounts a read-only route viewer, reads the item the way a user sees it
— label plus the price line the shared controller painted (`~54 KB`), then presses it and watches the flow narrate
itself (`[offline-map] download start` → `[tile-cache] warm queue` → `warm done` → `download verdict: OK · coverage
100% · stored 3` → `settled`) and flip to `💾 Cached`. **13/13**. Withholding it would have been a regression.

**The real gap the harness found was agreement, not reachability.** Two things were wrong about WHICH tiles:

1. **The window.** The panel warmed a hardcoded 12–16, while Saved Routes measures a record's coverage with the
   persisted `mapCacheZoomMin/Max`. For the probe route (a persisted zoom-12 window) that is 3 tiles against ~48 000
   for the default window — the same route, two different answers about whether it is offline. The panel now reads the
   window off the route (`_cacheWindowFor`) and hands it to the controller through `optsFor`; the basemap stays the one
   on screen, because that is the one the user chose to take offline.
2. **The record.** `_persistMapCacheHint` bailed unless the panel was *editing* a route, so a viewer's download stored
   the tiles and told nobody: Saved Routes and the trip designer then measured a window that was never warmed. It now
   records on `_attachedRouteId()` — the edited route, or in a viewer the route it displays — so the route the user
   downloaded from is the route that reports itself downloaded (`mapCachedAt`, tile id, zooms).

**One reader, both meanings.** `_routeRecordById(id)` is now the single lookup, called with `_editRouteId` by
`_savedRouteRecord` and with the attached route by the offline-map flow (`_cacheRouteRecord`); the offline-map half is
scoped to that flow on purpose, so a viewer's stats keep rendering what the viewer was handed.

Measured end to end (`.freebuff/mp-viewer-download.cjs`, **13/13**): the price line is the small window's (`~54 KB`),
the warm's coverage read says `missing: 3 / total: 3` (the recorded zoom, not the panel default), the item ends
`💾 Cached` with `click to delete it`, and the seeded record comes back carrying `mapCachedAt`, `mapCacheZoomMin/Max =
12`, `mapCacheTileId = osm`. `MapPanel.tests.js` (**1,365/0**) pins the source contracts a mount cannot show: the
attached-route id, the window read, the single lookup, and that Download map is the one ⋮ entry NOT gated on the edit
mode (while Import and the dev GPS trail stay withheld).

## Addendum (2026-09-18) — one line resolver, one step list, and the full panel joins the trip

**User report + requests:** the inspector **Trip Route** full panel (`TripRouteFullWidget`) "shows the map but it shows
a straight line between stops instead of the correct route"; plus "we should be able to check in stops as well there"
and "a route detail (calculated route with the steps if available) … default collapsed".

**Why the line was wrong there and right elsewhere.** Three surfaces each answered "what is this route's line?"
privately: the trip-designer card (`routeLinePoints`), the AT Trip Route card (`_routeLineLatLngs`) and this panel —
which never asked at all, plotting its waypoint list. A calculated route therefore drew as its geometry on two surfaces
and as straight hops between stops on the third. The rule now lives once, in `RouteUiHelpers`:

- **`routeLinePoints(route, fallbackPts, maxPoints)`** — router geometry (`routeFeature.geometry` or a designer's
  `feature`), GeoJSON `[lon, lat]` → `{ lat, lon }`, non-finite vertices skipped rather than fabricated, optional
  even-spaced thinning that always keeps both ends, and the fallback (the stop chain) when there is no usable line.
- **`routeLineLatLngs(route, fallbackLatLngs)`** — the same answer in Leaflet's `[lat, lon]` pair form, converted
  locally so it does not depend on the map module being up.

The trip-designer card and the AT card now delegate to it (their private wrappers keep the call sites and the
pre-bridge fallback, and the map tests bridge the REAL module as the page loads it, so the integration is pinned rather
than a stub's opinion of it). The full panel resolves through it too, which is what turns its straight line back into
the route — and a geometry-only track (no located stops) is now a route there as well, instead of the empty state.

**Check in a stop from the panel, without a second trip model.** Each row of a stop that is not checked in yet carries a
check-in action writing through the same canonical store the AT route tab uses (`WaypointCheckins.recordCheckin` →
`saveCheckins`, canonical `waypointId`, the stop's own `lat`/`lon` so pace stays real, the route's bucket). Rows are
**re-rendered in place** rather than remounting the panel, because a remount would rebuild the Leaflet preview — and the
same row pass is re-run on the store's own `td:waypoint-checkin` announcement, so a check-in made in the Active Trip
shows up here too. A row already checked in offers no action, so a stop cannot be recorded twice by accident, and
without the store the action reports failure instead of throwing.

**Route details, default collapsed.** The panel's disclosure is a real button (`aria-expanded` +
`aria-controls`, chevron rotation, `hidden` body) and the list inside it is the **shared** step renderer,
`RouteUiHelpers.routeStepsHtml(route, { prefix })`, extracted from the Saved Routes detail modal's own list — so the same
route reads identically in the modal and in the panel, and the instruction escaping happens at one boundary. No
calculated steps ⇒ the whole disclosure stays hidden rather than opening onto an empty box.

**Measured in the built app** (`.freebuff/trf-full-panel.cjs`, headless Chromium against the served bundle, **14/14**):
the drawn polyline is the 4-vertex geometry (not the 3 stop hops) in vertex order; all three stops are listed with a
check-in each; the details section is offered with `body hidden`; clicking the control reveals the list
(`aria-expanded="true"`); clicking one stop's check-in writes exactly one route-scoped record with the canonical
`wp-1` id and the stop's coordinates, drops that row's action, marks it done, advances the subline to `1/3` and leaves
the drawn line intact (no remount). Unit: `TripRouteFullWidget.tests.js` **81/0**, `TripRouteWidget.tests.js` **155/0**,
`route-ui-helpers.tests.js` **220/0**, `SavedRoutesPanel.tests.js` **411/0**.

**Left alone on purpose:** `MapPanel._renderRouteDetails` still flattens its own `routeFeature.properties.segments`.
It reads a different input shape (the raw feature, not a route) and its renderer is far richer — step positions on the
map, hover, transport mode — so folding it in would be a rewrite, not a dedupe. The shared `routeSteps(route)` seam now
exists for any surface that wants the flattening.

## Addendum (2026-09-18) — the elevation profile names the stops on it

**User request:** "Elevation profile widget — if we have a loaded route, it would be nice to show the stops (waypoints)
as well there so the user can identify the stop with the elevation point."

**Where the stops come from is a rule, not a guess.** The chart's x-axis spreads the route's distance uniformly over
the profile points, so a stop's position is a fraction — and which fraction is now resolved once, in
`ElevationProfile.stopsAlongRoute(route, pts, totalKm)`, in this order:

1. **the router's own `properties.way_points`** (geometry indices aligned with the routing stops) when its length
   matches the located stop count — the SAME rule `MapPanel._routeStopPoints` uses, so the map and the profile cannot
   disagree about where a stop sits;
2. **nearest-vertex projection** of the stop onto the geometry (longitude scaled by `cos(lat)`, so east–west degrees
   are not stretched);
3. for an imported route with no ORS geometry, **the stop's own profile sample** (`pts[i].dist === waypoint index`) —
   the point the chart already draws for it.

A stop that cannot be located under any of those is **dropped**, never placed by guesswork, and a route with no distance
keeps the positions but reports `km: null` rather than a fabricated number.

**How it reads on the chart.** A 64–96px chart drawn with `preserveAspectRatio="none"` cannot carry a name (SVG text
and circles stretch), so the marks are a tick from the curve point down to the baseline plus a dot on the curve, each
carrying a `<title>` (`2 · Ridge camp · 2.0 km · 480 m`) — and the names live in an HTML legend under the chart, one
numbered pill per stop with its km and elevation. Both are emitted by the shared `buildScrubChart`, so the dashboard
widget and the inspector panel render the same thing under their own scoped `ep-stop-*` CSS.

**The cursor now names the stop you are on.** `attachScrubber` takes the same `stops` list and, when the cursor is
within tolerance of a stop, prefixes the tooltip with it — `📍 2 · Ridge camp · ▲ 480 m · +0 / −430 m · Next 1.0 km:
28% grade`. Between stops it claims nothing (verified: that same hover reads `▲ 250 m · …` with no stop).

**Measured in the built app** (`.freebuff/ep-stops.cjs`, headless Chromium against the served bundle, **12/12**):
three marks and three ticks on both surfaces; the legend reads `1 Trailhead 0.0 km · 100 m | 2 Ridge camp 2.0 km ·
480 m | 3 Summit 4.0 km · 50 m`; every mark's hover title matches; the inspector scopes `ep-stop-*` under its own
chart; a real pointer drag on the middle stop names it, and a drag a quarter of the way between stops names nothing.
Unit: `js/elevation-profile.tests.js` **115/0** (way_points path, projection path, waypoint-elevation path, dropped
stops, `nearestStop` tolerance, marker + legend markup, custom label/formatters), `ElevationProfileWidget.tests.js`
**67/0**, `ElevationProfileFullWidget.tests.js` **43/0** (the inspector harness now memoises its bind nodes, so the
injected chart markup is observable at all).

**Left alone on purpose:** the Map panel's own "Details and Elevation" strip (`js/route-details.mjs`
`paintElevationProfile`) draws its own profile with its own cursor and no stop marks — it reads a different input
(stats + series rather than the widget's route record), so adopting the marks there is its own change.

## Addendum (2026-09-19) — the stops are pinned ON the line, by one rule

**Where the gap was.** Once a route's *line* became the calculated geometry (addendum 2026-09-18), the read-only route
previews drew that line with its two ends only: the inspector **Trip Route** full panel and the designer's
**Trip Map Preview** card showed a track whose stops were invisible, while the AT Trip Route card and the Map panel
pinned every stop. So the same trip marked its stops on two surfaces and not on the other two.

**`RouteUiHelpers.routeStopPositions(route, stops)` is now the one answer** to "where does this stop sit on that line?"
(`stops` defaults to `route.waypoints`). It returns `[{ wp, index, lat, lon, role, snapped, name, geoIndex }]` in the
caller's own order, resolving each located stop in this order:

1. **the router's own `properties.way_points`** — one geometry index per waypoint the router was sent, in request order
   — when its length lines up one-for-one with the located stops. A **partial match is refused** rather than guessed:
   attributing a stop to the wrong vertex moves its pin (and its forecast) to the wrong place;
2. **the nearest geometry vertex**, longitude scaled by `cos(lat)` — the same fallback `ElevationProfile` uses;
3. **the stop's own coordinate**, marked `snapped: false`, when the route carries no geometry at all (an imported
   track, a straight-line trip chain).

A stop with no finite coordinate is **dropped, never placed**, and each survivor keeps its `index` in the caller's list,
so a pin reading “3” is always the third stop even when a neighbour could not be located.

**Who draws them.** `mapLeaflet.renderMiniRouteMap({ host, points, stops })` — the shared private-preview renderer —
now paints one ordinal chip per stop **between** the ends (`td-leaflet-stop-icon`, centred on the vertex with no tail,
`role="img"` + the stop's name on the element, plus a hover tooltip) and leaves the ends their 📍/🏁 glyphs. The pins
live in their own layer group on the host (`host._tdLeafletStopLayer`, released by `destroyMiniRouteMap`) and that group
is **rebuilt on every render**, so a stop added, removed or reordered between renders cannot leave a stale chip behind.
Positions are resolved by the CALLER, deliberately: the seam draws, it does not decide where a stop belongs — which is
what keeps the panel and the card from drifting apart. The chip's styling is a single rule in the shell-wide
`MapPanel.css` (it is not owned by either consumer), and a Leaflet without a layer group loses the pins, never the map.

`geoIndex` is the **geometry vertex the position was resolved to** — the ordinal a surface that places marks *by vertex*
needs — and it is `-1` whenever the position did not come from the line (no geometry, or a stop that could not be
projected), never a fabricated index. The elevation profile consumes it (addendum 2026-09-20 below).

**The Map panel is deliberately not a consumer of the snapped positions.** Its pins are the **editable** waypoints
(`_renderWaypointMarkers`) and sit on the user's own coordinates — a marker you can drag and delete must not move
itself onto a road; it lists the same stops and marks them on the same line.

**Measured in the built app** (`.freebuff/trf-full-panel.cjs`, headless Chromium against the served bundle, **22/22**):
with `way_points: [0, 1, 3]` the middle stop's pin lands exactly on geometry vertex `v1` instead of the coordinate that
was typed; the rendered chip reads `2` with the label `2 · Canyon View`; no vertex of the line gains a pin; the pin and
the drawn line both survive a check-in (no remount); and the **designer card marks the identical point**
(`[40.45, -3.55]` on both surfaces). Unit: `route-ui-helpers.tests.js` **230/0** (way_points path, refused partial
match, projection, no-geometry, dropped stop, out-of-range index, the window bridge),
`js/components/map-leaflet/preview.tests.js` **70/0** (pins between the ends only, ordinals that do not shift, the layer
group reused and cleared, the accessible name, teardown), `TripRouteFullWidget.tests.js` **85/0**,
`TripMapPreviewCard.tests.js` **147/0**.

**Not folded in, on purpose:** `MapPanel._routeStopPoints` maps a *geometry index back to a stop* for the details page's
step attribution — the inverse question, with the refusal rule the shared resolver also applies — and the trip-designer
canvas map reaches the pins through `TripMapPreviewCard.initRouteMap`, so it is covered without a second call site.

## Addendum (2026-09-20) — the offline map download belongs to the PAGE, and so does its progress

**The warm was already page-owned; its progress was not.** `warmTilesForBbox` (`js/components/map-leaflet/tile-cache.mjs`)
never touches a map instance or a panel — `caches.open` + `fetch` + `cache.put` with its own tile and total timeouts — so
closing the map never stopped the tiles. What closed with the surface was everything the user could see: the label and the
spinner lived on the `OfflineMapAction` control, and the running line went through the app's ONE toast slot
(`#app-toast`). Three failures followed from that, all reported from the same CTA:

1. **a long download lost its progress UI** the moment the panel closed — the work continued, silently;
2. **any other message stole the line.** A check-in, a save or a failed poll wrote to `#app-toast`, and the warm's next
   tick then painted a tile count into that unrelated message (they are one element, `globalShowToast` /
   `globalUpdateToast` both write it);
3. **the completion copy was written and dismissed in the same breath** — `settle()` called `globalDismissToast()`
   right after the verdict toast, so “Map cached for offline use” flashed and vanished.

**The card is its own element with its own slot.** `src/components/OfflineMapAction.mjs` now owns
`#offline-download-toast`: created on first use, `toast-notification toast-progress toast-sticky` with
`role="status"` + `aria-live="polite"`, positioned at `bottom: 104px` (`src/styles/styles/_toast.css`) — deliberately
above the transient `#app-toast` slot at 32px, so the two stack instead of fighting. Every value in it is written with
`textContent` (the same escape discipline as the app toast); its ✕ hides the card and **never cancels the job**; a
progress tick never resurrects a card the user put away; and only the controller that OPENED the card may hide it, so
settling an unrelated job (deleting another area's cache runs through the same `settle()`) cannot take a running
download's progress off the screen.

**One progress string.** `panel.savedRoutes.cachingProgress` (`{pct}% · {done}/{total}`, EN + ES) is printed by both the
control and the card — the same string from the same helper, so the number the user watches cannot differ between the
two, and the completion itself keeps the ordinary app toast (nothing clears it).

**A warm belongs to the AREA, and a surface that mounts mid-download joins it.** `_warms` keys an in-flight warm by the
area's identity + its tile window + basemap. `download()` joins a warm already running for the same key, and — the half
that was missing — **`refresh()` adopts one**: a reopened panel or a re-rendered control used to paint a fresh
“⬇️ Download map” while that very area was being downloaded, because a control cannot know from its own state alone.
It now subscribes (once — `refresh()` runs on every host render) and shows the running progress, then settles with the
shared verdict. Only the click that started the work announces the outcome; an adopting host computes its own Retry
reason but stays silent, so a re-opened map no longer says “Map cached for offline use” a second time for work it did
not do.

**Verified.** `src/components/OfflineMapAction.tests.js` **164/0** (was 133/2 — the two failures were the *old*
contract asserting a sticky app toast and a `globalDismissToast` on settle). The suite gained a DOM mock (the card is
the one part of the component that creates nodes) and a group covering the card's identity and live-region attributes,
the one-line progress, the join, the adoption on mount, dismissal that does not cancel, the unrelated-delete guard and
the single announcement — each mutation-checked (removing the join, the adoption, the dismissed-card guard and the
`ownsCard` guard each fail). `src/panels/SavedRoutesPanel.tests.js` **412/0**; its source-reading assertion pinned the
pre-percentage `done + '/' + total` label and now pins the shared `progressLine` instead. Real-browser proof:
`.freebuff/offline-bg-download.cjs` **23/23** against the built app — the card exists exactly once and is not
`#app-toast`, it survives closing the panel while progress keeps arriving, it coexists with a “Check-in saved” toast
(each keeps its own content), a surface that mounts mid-download shows the running job instead of a download offer, a
second click starts no second warm, and the outcome is announced.

**Left alone on purpose.** `globalDismissToast` / `globalUpdateToast` (both in `src/utils/GlobalCore.html`) now have no
callers in the app but are still exported; retiring them is its own change, not a side effect of this one.

## Addendum (2026-09-20) — the chart marks the vertex the map pins, because it reads the map's answer

**Two implementations of one rule, and the 2026-09-18 addendum is where it went wrong.** That addendum described
`ElevationProfile.stopsAlongRoute` resolving a stop itself — `way_points`, then nearest-vertex projection, then the
waypoint-elevation fallback — and called it "the SAME rule `MapPanel._routeStopPoints` uses". It was the same
*sequence*, written twice. Then the line-pinning work (2026-09-19) moved the rule to
`RouteUiHelpers.routeStopPositions` and left the profile on its own copy, so the chart and the map could still drift:
the profile had no access to the vertex a pin actually lands on, and nothing in the test suite compared the two. This
addendum supersedes the three-step list above — the resolution order now lives in ONE function, documented there.

**What the profile needs is an ordinal, so the resolver now reports one.** `routeStopPositions` returns `geoIndex`:
the geometry vertex the position was resolved to, `-1` when it did not come from the line. That is the one value only
the resolver can produce (a router-supplied index and a projected vertex are indistinguishable once you have
coordinates), and a surface that places marks *by vertex* — the chart — cannot answer it privately without re-deriving
the whole order, which is how two copies happened in the first place.

**The chart converts, it does not decide.** `stopsAlongRoute(route, pts, totalKm)` now asks
`RU.routeStopPositions(route, wps)` and turns each answer into a chart fraction. The conversion has exactly one
decision left in it, and it is about the profile's OWN key space rather than about the route:

- a profile built from **geometry z-values** is keyed by coordinate index (`extractPoints` stamps `dist` with it), so
  only `geoIndex` may key a mark — a stop the resolver could not place is **dropped**, because its waypoint ordinal
  names a different sample entirely;
- a profile built from **waypoint elevations** (an imported GPX/KML track) is keyed by waypoint index, so the stop's own
  `index` keys the mark and a `geoIndex` is ignored rather than approximated.

Which space applies is decided by the same condition `extractPoints` branches on, kept beside it (`_profileFromGeometry`)
so extraction and placement cannot pick different ones. With the shared resolver **not loaded** the function returns no
marks at all — a chart that invents its own projection is worse than a chart with no stop pins. A stop whose sample is
missing in either space is dropped, never guessed, and a route with no distance still reports `km: null`.

**The harness trap this exposed, worth recording.** `ElevationProfileWidget.tests.js` and
`ElevationProfileFullWidget.tests.js` load the real `js/elevation-profile.mjs` into a vm sandbox — and their sandbox has
no `RouteUiHelpers`, so the stop group went from passing to **6 failures** ("one mark per stop (got 0)") the moment the
profile delegated. That is the same class of silent degradation AGENTS.md §8 records for the `EffortGrade` bridge: the
assertions were failing, but a stub would have made them pass against something the app never runs. Both loaders now
install the real `js/route-ui-helpers.mjs` into the same sandbox first (as `js/elevation-profile.tests.js` already did),
so the suites measure the shipped rule.

**Verified.** `js/elevation-profile.tests.js` **127/0** and `js/route-ui-helpers.tests.js` **254/0**. The profile suite
carries the agreement group: for every located stop, the sample the chart marks is the vertex index the shared resolver
returns *and* the coordinate under it is the pin's own, and a partial `way_points` list (refused by the resolver) still
lands both surfaces on the same projected vertex. `route-ui-helpers.tests.js` pins `geoIndex` on all three paths
(router index, projection, no-geometry `-1`) and that a partial list is refused. `TripRouteFullWidget` **85/0**,
`TripMapPreviewCard` **147/0** and the Map panel suite are unaffected — nothing else consumes `geoIndex`.

**The baseline this suite already carried, stated plainly.** The two widget suites keep **6 pre-existing failures**
(`ElevationProfileWidget` 62/2, `ElevationProfileFullWidget` 36/4), all in groups asserting the retired SVG peak/trough
text labels — `50m` as one token and a `▼` marker — while a later group in the SAME file asserts those labels were
deliberately removed ("peak/trough labels removed from SVG (preserveAspectRatio=none stretches text)"). They contradict
each other, they are not related to stop placement, and they predate this change; the stale assertions are left for
their own change rather than "fixed" here.
