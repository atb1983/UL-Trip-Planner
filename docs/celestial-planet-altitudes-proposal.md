# Celestial Outlook: Planet Altitudes + Deep-Sky Proposal

## Problem

The Near Events widget and Celestial Outlook panel currently show solar/lunar
events and Major Solar System Objects (Sun, Moon, planets) as static rows.
For planets, the row shows RA/Dec/altitude/azimuth at the moment the widget
mounts, but there is no per-event altitude curve or "best viewed at" guidance.
For deep-sky objects (NGC / Messier / bright stars), the Observation Planner
shows alt/azimuth at a single instant — no time-zone-aware "visible tonight"
window.

## Proposed additions

### 1. Planet altitude curves (Near Events)

Add a per-planet mini altitude chart to the planet event card in Near Events
so the user can see when the planet is above 10°/20°/30° during the night.

- **Data source:** `ObservationMath.getPlanetPositions(utcTimestamp, lat, lon)`
  from `astronomy-engine` — no new API key needed.
- **Sampling:** hourly from sunset to sunrise (or the trip window).
- **Storage:** computed at widget mount and cached in `td_near_events_planet_curves`
  for 1h (avoids recomputation on every render).

### 2. Deep-sky "visible tonight" windows (Celestial Outlook)

Add a "Visible Tonight" section to the Observation Planner that shows which
deep-sky objects from the static catalog (`ObservationCatalog`) are above 30°
during the upcoming night.

- **Data source:** static catalog (`ObservationCatalog.getAllStaticObjects()`)
  + local sidereal time → alt/az computation (`ObservationCatalog.computeAltAz()`).
- **Filtering:** altitude ≥ 30°, airmass ≤ 2.0, moon illumination < 50%.
- **Moon awareness:** when moon illumination is high, surface a "Moon bright —
  wait for new moon" advisory for objects that are otherwise well-placed.

### 3. Bortle-aware visibility scoring for deep-sky

Extend `ObservationMath.computeVisibilityScore()` to accept deep-sky targets
and return a 0–100 "tonight's visibility" score based on:
- Moon altitude + illumination (from enrichedSky)
- Cloud cover + humidity (from enrichedSky.conditions)
- Bortle class (from enrichedSky.conditions)
- Target altitude + airmass

## Implementation notes

- No new API keys required. All computation is local.
- The static deep-sky catalog (`ObservationCatalog.DEEP_SKY`) already contains
  ~25 entries with RA/Dec/magnitude/angular size. The altitude/azimuth math
  is a pure spherical-astronomy conversion (no engine required, but the
  existing `astronomy-engine` path is preferred for accuracy).
- Planet positions require `astronomy-engine`, which is already a dependency.
- The enrichedSky `conditions` block (`cloudCoverPct`, `humidityPct`,
  `bortleClass`) already exists; no new parsing needed.
- Storage: `td_astro_events_v3` already carries `enrichedSky`. Deep-sky
  visibility results can live in a separate key (`td_deep_sky_visibility`) to
  avoid bloating the astronomy cache.

## Follow-up tasks

1. Add `computeDeepSkyVisibility(lat, lon, date, enrichedSky)` to `ObservationMath.mjs`.
2. Add `buildDeepSkyEntries(catalogObjects, lat, lon, date)` to `ObservationCatalog.mjs`.
3. Wire "Visible Tonight" section into `CelestialOutlookPanel.mjs`.
4. Wire planet altitude curve into `NearEventsWidget.mjs` / `NearEventsFullWidget.mjs`.
5. Add i18n keys (EN + ES) for the new sections.
