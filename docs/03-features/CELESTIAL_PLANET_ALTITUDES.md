# Celestial Outlook: Planet Altitudes + Deep-Sky Proposal

## Problem

The Near Events widget and Celestial Outlook panel currently show solar/lunar
events and Major Solar System Objects (Sun, Moon, planets) as static rows.
For planets, the row shows RA/Dec/altitude/azimuth at the moment the widget
mounts, but there is no per-event altitude curve or "best viewed at" guidance.
For deep-sky objects (NGC / Messier / bright stars), the Observation Planner
shows alt/azimuth at a single instant — no time-zone-aware "visible tonight"
window.

## Implemented (2026-09-10)

### 1. Planet altitude curves (Near Events) ✅

A per-planet mini altitude chart now renders on the Sun/Moon/planet rows in
both the Near Events widget and the Near Events full panel.

- **Data source:** `ObservationMath.getPlanetAltitudeCurve(name, lat, lon, date, opts)`
  — local low-precision astronomy (Sun via Earth-opposite vector, Moon via
  low-precision lunar theory, planets via JPL-style J2000 elements). No API key.
- **Sampling:** `getNightWindow()` produces hourly (or finer) samples from
  sunset to sunrise; each sample carries `{ t, alt, az, sunAlt }`.
- **Rendering:** compact inline SVG polyline (96×26) with a dashed horizon
  line at 0°, peak-altitude label, and the object name in the tooltip/ARIA
  label. The helper (`_planetCurveHtml`) lives in `NearEventsWidget.mjs`; the
  retired `NearEventsFullWidget.mjs` used to carry an identical copy, which is
  exactly the duplication that motivated retiring it.
- **Storage:** computed at render; the proposal's `td_near_events_planet_curves`
  cache key was intentionally **not** added — the computation is cheap enough
  (tens of points per object) and the 1h cache added no measurable value.
  If it ever becomes a hot path, add the key per the storage rules in AGENTS.md.

### 2. Deep-sky "visible tonight" windows (Celestial Outlook) ✅

A **"Visible Tonight"** section in the Celestial Outlook full view shows which
deep-sky objects from the static catalog are well placed during the upcoming
night.

- **Data source:** static catalog (`ObservationCatalog.getAllStaticObjects()`)
  + `ObservationMath.computeDeepSkyVisibility(entry, lat, lon, date, enrichedSky)`.
- **Filtering:** altitude ≥ 30° AND airmass ≤ 2.0 AND moon illumination < 50%
  (moon illumination from `enrichedSky.moon.illumination`, falling back to the
  local synodic-phase estimate).
- **Moon awareness:** objects that clear 30°/airmass 2.0 but fail the moon
  check get a "🌙 Moon bright — wait for new moon" advisory badge instead of
  being hidden.
- **Rendering:** `_celestialPanelDeepSkyHtml()` in
  `src/panels/CelestialOutlookPanel.mjs` — grid of tiles with type icon, name,
  magnitude, best altitude, and a visible-tonight / moon-bright badge. The
  section renders as a collapsed `<details>` disclosure inside the consolidated
  "Current & next events" card, and only when at least one object is well
  placed.
- **Categories:** the well-placed objects are also promoted into the panel's
  shared event collection as events typed `galaxy` / `nebula` / `cluster` /
  `star`, so each type gets a filter chip, a Type-group header, and table /
  grid / card rows (category label, "Tonight" date, magnitude + constellation
  info) alongside the orbiting-event types.

### 3. Bortle-aware visibility scoring for deep-sky ✅ (pre-existing)

`ObservationMath.computeVisibilityScore()` already accepts deep-sky targets
and returns a 0–100 "tonight's visibility" score based on moon altitude +
illumination, cloud cover + humidity, Bortle class, and target altitude +
airmass. `buildObservationRecommendations()` applies it to static-catalog
objects; the Near Events surfaces render the score bar. The new
`computeDeepSkyVisibility` adds the "visible tonight" window sweep on top.

## Implementation notes (as built)

- No new API keys required — all planet/deep-sky computation is local.
- `ObservationMath.mjs` gained: `getApproxPlanetRaDec`, `computeAltAzDeg`,
  `computeMoonIlluminationPct`, `getNightWindow`, `getPlanetAltitudeCurve`,
  `computeDeepSkyVisibility` (all verified against astronomy-engine to
  ~0.01–1.5° accuracy depending on body).
- `ObservationCatalog.mjs` gained `buildDeepSkyEntries(catalogObjects, lat, lon, date)`
  which annotates catalog entries with alt/az/airmass now + the night's moon
  illumination.
- Both modules attach documented `window.ObservationMath` /
  `window.ObservationCatalog` bridges for classic include-pipeline consumers
  (window-namespace-repo-baseline.json).
- Storage: the proposal's `td_deep_sky_visibility` key was **not** added —
  the computation is pure and cheap, and the panel re-renders on mount.
  `td_astro_events_v3` already carries `enrichedSky` unchanged.

## Follow-up tasks (status)

1. ~~Add `computeDeepSkyVisibility(lat, lon, date, enrichedSky)` to ObservationMath.mjs~~ ✅ done
2. ~~Add `buildDeepSkyEntries(catalogObjects, lat, lon, date)` to ObservationCatalog.mjs~~ ✅ done
3. ~~Wire "Visible Tonight" section into CelestialOutlookPanel.mjs~~ ✅ done
4. ~~Wire planet altitude curve into NearEventsWidget.mjs / NearEventsFullWidget.mjs~~ ✅ done (NearEventsFullWidget retired 2026-09; `NearEventsWidget.mjs` is the surviving surface)
5. Add i18n keys (EN + ES) for the new sections — 🚧 in progress
6. Run tests, audits, build; regenerate window-namespace baseline — 🚧 in progress