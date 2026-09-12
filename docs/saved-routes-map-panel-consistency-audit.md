# Saved Routes · Map Panel · Location/Trip surfaces — Deep Consistency Audit

**Date:** 2026-09-12
**Branch audited:** `polishing`
**Type:** read-only consistency/feature audit (source trace + test runs)
**Environment caveat:** Windows `core.autocrlf=true` checkout. The repo stores LF; local working copies are CRLF, and `public/` is generated build output (gitignored) that can lag `src/`.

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

- Any code fix for F1–F17 (tracked as follow-up work).
- The `customActivityName` / `customIntensity` legacy flat-key namespace migration (repo-wide, pre-existing).
- God-file decomposition of `MapPanel.mjs` / `SavedRoutesPanel.mjs`.
- The stale `public/` build output (regenerate with `npm run build`; never edit generated files).
