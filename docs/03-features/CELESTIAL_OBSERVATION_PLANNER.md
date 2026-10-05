# Near Events — Observation Planner Proposal

## Purpose

Convert the existing Near Events widget into an observation planner that answers:
- **"What can I see?"**
- **"Now"** vs **"Tonight"** visibility
- Brightness-ranked objects with altitude, type, and magnitude where available
- Conditions-aware visibility score combining weather, light pollution, and moon interference

This document covers the UX proposal, the data architecture, the gaps that still need new providers, and the recommended implementation path.

## PRs

| PR | Title | Status |
|---|---|---|
| PR-NEAR-1 | Observation planner UX + mockups | **Shipped (core)** — obs-target section + magnitude presets live in `NearEventsWidget`; Now/Tonight toggle still pending |
| PR-NEAR-2 | Visibility score + enriched sky payload | **Shipped** — `ObservationMath.computeVisibilityScore` + `AstroEventsService` `enrichedSky` are implemented and wired |
| PR-NEAR-3 | Sky Map popover + widget polish | Proposed — popover links, Sun/Moon + Milky Way rows, full-panel polish not yet wired |
| PR-NEAR-4 | Docs + mockup alignment | **Done (this revision)** — de-dup rules added, mockups aligned with the shipped widget (event hero + target list, no overlap) |

## Implementation status (verified 2026-09)

The proposal was written before parts of it were built. Verified against source:

| Piece | Status | Where |
|---|---|---|
| `ObservationCatalog.mjs` (stars, DSOs, planet magnitudes, presets) | ✅ Shipped | `src/services/ObservationCatalog.mjs` |
| `ObservationMath.mjs` (alt/az, dark window, sun declination, visibility score, recommendations) | ✅ Shipped | `src/services/ObservationMath.mjs` |
| `enrichedSky` payload (sun/moon position, twilight, night, conditions + Bortle) | ✅ Shipped | `AstroEventsService.mjs` (IPGeolocation parse + `estimateBortleClass`) |
| `buildObservationRecommendations` ranking | ✅ Shipped | `ObservationMath.mjs` — used by `NearEventsWidget` obs section |
| Magnitude preset pills in widget header | ✅ Shipped | `NearEventsWidget.mjs` (`ne-obs-preset`) |
| Per-row visibility score bars | ✅ Shipped | `NearEventsWidget` + the Celestial Outlook panel |
| Now / Tonight toggle | ❌ Pending | Widget header has presets only — toggle is the main remaining UX gap |
| Sky Map popover (external links) | ❌ Pending | Mockups only; detail subpanel already has a planetarium link |
| Sun/Moon context row + Milky Way row in full panel | ❌ Pending | Mockups only |
| Best-window computation per target | ⚠️ Partial | `getNextDarkWindow` exists; per-target "Best …" window in rows is mockup-only |

## Current implementation vs proposed changes

### What exists today

- `src/views/widgets/NearEventsWidget.mjs` — event-list widget with cinematic hero + next-up row. Shows upcoming celestial events, sun/moon events, and seasonal markers, plus the observation-targets section with magnitude presets + per-row visibility bars.
- ~~`src/views/widgets/NearEventsFullWidget.mjs`~~ — full inspector panel rendering the same event list in expanded form (with visibility score on events). **Retired 2026-09:** the Celestial Outlook panel is the single sky surface.
- `src/services/AstroEventsService.mjs` — fetches NASA NEOs, astronomy-engine computed events, and IPGeolocation astronomy data. Builds the `enrichedSky` payload (sun/moon position, twilight, night window, conditions, Bortle).
- `src/services/SkyDataService.mjs` — single source of truth for sunrise/sunset/moon phase/illumination.
- `src/services/ObservationCatalog.mjs` — static catalog (bright stars, deep-sky objects, planet magnitudes).
- `src/services/ObservationMath.mjs` — astronomy-engine wrappers (planet/sun/moon positions, dark-window computation, visibility score, ranked recommendations).

### What is changing

| Area | Current | Proposed |
|---|---|---|
| Widget title/branding | "Near Events" event-centric card | "Near Events" observation planner — same brand, visibility-centric data |
| Data model | Upcoming events list (eclipses, meteor showers, conjunctions) | Observable targets list filtered by Now/Tonight + magnitude preset |
| Object metadata | Event name, date, emoji | Altitude, azimuth, magnitude, airmass, visibility score, type, constellation |
| Controls | Category toggles in config panel | Now/Tonight toggle + Naked eye/Binoculars/Telescope pills in the "What can I see?" zone header (shipped position — they never touch the event hero) |
| Visibility context | Per-object visibility bars (shipped) | Conditions summary (clouds, humidity, moon, Bortle) + per-object visibility score — consolidated into one "Current conditions" block (mockup parity) |
| Sun/Moon context | Only as timed events | Dedicated Sun/Moon context row (rise/set) — no duplication with the widget hero's timed events |
| Milky Way context | Not shown | Milky Way row with core-up time + altitude only; moon phase + Bortle live in the conditions summary (deduplicated) |
| External shortcuts | None | Context-aware Sky Map ▾ popover (theskylive + Stellarium Web on all objects; NASA Eyes only on NEO rows) — full panel + detail subpanel only, never on compact rows |
| Disclaimers | "Astronomical visibility only. Weather, light pollution and local obstructions are not included." | Slimmed to a one-liner: the score now reflects weather + light pollution + moon, but local obstructions (trees, buildings) and atmospheric transparency are still NOT included — keep an honest caveat in the full panel footer |
| Data layer | AstroEventsService returns `events` + `lastUpdated` | AstroEventsService enriches payload with `enrichedSky` (sun/moon positions, twilight, night windows, conditions, Bortle) |
| Visibility scoring | None | `ObservationMath.computeVisibilityScore()` combines altitude/airmass, weather, light pollution, and moon interference into 0–100% score |
| Static catalog | None | `ObservationCatalog.mjs` with ~40 bright stars, ~45 deep-sky objects, planet magnitude table, and magnitude presets |
| Config panel | Category-based (meteor, eclipse, planet, etc.) | Category-based preserved, plus observation mode view toggle inside widget |

### What is NOT changing

- Widget IDs, registration keys, and window bridges remain `NearEvents` / `near-events`.
- Existing event-list behavior is preserved; observation mode is an enhanced view of the same widget.
- No new API key requirement. Reuses `IPGEOLOCATION_KEY` and expands payload parsing in `AstroEventsService.mjs`.
- Mini preview contract remains one line of context.
- Full inspector panel remains the expanded surface for detailed object information.

## Mockups

- [`proposal/observation-planner-widget.html`](../proposal/observation-planner-widget.html) — compact widget with two non-overlapping zones: **Upcoming** (event hero + next-up row) and **What can I see?** (Now/Tonight toggle + magnitude pills + ranked target list). Includes the empty state.
- [`proposal/observation-planner-full-widget.html`](../proposal/observation-planner-full-widget.html) — full inspector panel: Tonight's pick (single source for dark-window times), Current conditions (single source for weather/moon/Bortle), grouped target lists with context-aware Sky Map popovers, Sun/Moon rise-set and Milky Way rows, honest caveat.
- [`proposal/celestial-outlook-next-hero-improvements.html`](../proposal/celestial-outlook-next-hero-improvements.html) — Celestial Outlook next-event hero with position/magnitude/visibility context, one dark-sky sentence, one conditions strip, and a single context-aware Sky Map action.

## Current Near Events widget

| What it does well | What limits it as an observation planner |
|---|---|
| Cinematic hero + next-up layout | Event-list model — it shows *what happens*, not *what is visible* |
| Per-type scene art (sun, moon, meteor, eclipse, NEO, planet, season) | No altitude / magnitude / airmass data |
| Category toggles in config | No "Now" / "Tonight" split |
| Reuses `AstroEventsService` + `getCurrentWeather` | Sun/Moon are time events, not observable targets with position |
| Mini preview + full inspector panel | No deep-sky catalog, no planet positions |

## Proposed Near Events UX

### Header

- Title: **Near Events**
- Subtitle: **What can I see?**
- Two zones, zero overlap: **Upcoming** (event hero + next-up) and **What can I see?** (target list). A target never appears in the hero because the hero shows events only.
- The **What can I see?** zone header carries the segmented control **Now** | **Tonight** and the magnitude preset pills **Naked eye** | **Binoculars** | **Telescope** (persisted as `td_obs_mag_preset`). They re-filter only the target list — never the event hero.

### Visibility score

Each object row shows a conditions-aware visibility score (0–100%) that combines:
- Astronomical suitability (altitude, airmass)
- Weather (cloud cover, humidity)
- Light pollution (Bortle class)
- Moon interference (illumination, altitude)

Color bands: excellent (green), good (cyan), moderate (amber), poor (red).

### "Now" tab (bright-sky / daytime / bright-twilight visibility)

- Show only objects that are **above the horizon** AND **observable in current sky brightness**.
- If it is currently daylight or bright twilight, surface the **brightest suitable objects**:
  - Jupiter / Mercury / Mars / Venus when they are above the horizon and not lost in solar glare
  - The Moon when above the horizon and not a washed-out thin crescent near the Sun
  - Bright stars / deep-sky objects only when it is truly dark enough
- Each item shows:
  - Type badge: Planet · Star · Nebula · Open cluster
  - Altitude: `Alt 49°`
  - Magnitude when available: `4.0 mag`
  - Visibility score bar + percentage
  - Sky Map shortcut button with popover

### "Tonight" tab (astronomical-dark window)

- Show objects observable during the **next astronomical-dark period**.
- Split into two groups:
  1. **Solar system / bright objects** — visible during or near darkness
  2. **Deep sky** — nebulae, open clusters, galaxies, bright stars
- Each item shows:
  - Type badge
  - Altitude at meridian or at rise/set
  - Magnitude when available
  - Best window / notes when available
  - Visibility score bar + percentage
  - Sky Map shortcut button with popover

### Sky Map popover

The **Sky Map ▾** popover lives in the **full-panel rows and the detail subpanel** — not on compact-widget rows. Tapping a compact row opens the detail subpanel, which owns the links; a per-row button on the dashboard card would clutter the list and duplicate the detail surface. Tapping the button opens a popover with external planetarium links:

- **theskylive.com** — general planetarium view (all objects)
- **Stellarium Web** — deep-sky / constellation view (all objects)
- **NASA Eyes** — NEO / asteroid tracking (**NEO rows only** — it tracks asteroids, not stars, so showing it on Jupiter or M31 is misleading)

Links are pre-seeded with the observer's location, date, and target name. The popover also offers **Add to calendar** for event rows, matching the detail subpanel's calendar export so the two surfaces never disagree.

### Detail subpanel (existing CelestialOutlookPanel detail view)

- Tapping an object opens the existing detail subpanel.
- Add an **external planetarium link** (already added) so the user can jump to:
  - TheSkyLive: `https://theskylive.com/planetarium?lat={lat}&lng={lon}&date={date}&time={time}`
  - NASA Eyes for NEOs: `https://eyes.nasa.gov/apps/asteroids/`

## Data architecture

### Existing data we can reuse today

| Source | Already provides | How we read it today |
|---|---|---|
| OpenWeatherMap weather | `sunrise`, `sunset`, `moonrise`, `moonset`, `moonPhase` | `WeatherService` + `SkyDataService.readSkyData()` |
| IPGeolocation Astronomy API | `sun_azimuth`, `sun_altitude`, `solar_noon`, `day_length`, `moon_azimuth`, `moon_altitude`, `moon_distance`, `moon_illumination_percentage`, `moon_angle`, twilight windows, `night_begin`, `night_end`, `mid_night` | **Currently ignored except for eclipses** |
| `LunarUtils` / `EnvironmentUtils` | Moon phase name, illumination, rise/set | Already wired into `SkyDataService` |
| astronomy-engine | Eclipses, moon phases, planet conjunctions | `computeRealUpcomingEvents()` |
| Built-in almanac (no provider, no API key) | Meteor-shower annual peaks | `computeMeteorShowerEvents()` — pure date arithmetic, computed unconditionally so showers survive when `astronomy-engine` is unavailable or its search throws |
| NASA NeoWs | NEO close approaches | `fetchEvents()` |

### New data required for the Observation Planner

| Missing group | Why we need it | Recommended source | Effort |
|---|---|---|---|
| Planet altitudes / hour angles | "Jupiter · Alt 49°" | astronomy-engine extended computation OR external planetarium API | Medium |
| Planet magnitudes | "Jupiter · Alt 49°" without magnitude is less useful | astronomy-engine ephemeris OR static planet-magnitude table | Medium |
| Sun declination / celestial-pole altitude | "The Sun is currently 6.3° north of the celestial equator" | astronomy-engine sun-position math | Small |
| Named deep-sky objects (NGC 7000, M 39, etc.) with altitude + magnitude | Core of the "Tonight" tab for observers | Star catalog / planetarium API | Hard |
| Best observing window (dark-sky duration) | "Best window 21:36–01:01" | Computable from twilight + moon altitude | Medium |
| Airmass / transparency proxy | Adds context to altitude | Approximate from altitude + location elevation | Small |
| Weather (cloud cover, humidity) | Visibility score | `WeatherService` | Small |
| Light pollution (Bortle class) | Visibility score | Heuristic / future API | Small |

### Recommended approach: do NOT add a new API key requirement

The IPGeolocation Astronomy API already returns most of the missing sun/moon positional data. The app already has `IPGEOLOCATION_KEY` configured. The gap is only in parsing.

#### Step 1: expand IPGeolocation payload parsing in `AstroEventsService.mjs`

Add a small `_parseAstronomyPayload(ipgData, date)` helper that returns:

```
{
  sun: {
    azimuth, altitude, distance, solarNoon, dayLength, status
  },
  moon: {
    azimuth, altitude, distance, parallacticAngle, illuminationPercentage,
    angle, status, phaseName (if available from IPGeolocation)
  },
  twilight: {
    morning: { civilBegin, civilEnd, nauticalBegin, nauticalEnd, astronomicalBegin, astronomicalEnd, blueHourBegin, blueHourEnd, goldenHourBegin, goldenHourEnd },
    evening: { civilBegin, civilEnd, nauticalBegin, nauticalEnd, astronomicalBegin, astronomicalEnd, blueHourBegin, blueHourEnd, goldenHourBegin, goldenHourEnd }
  },
  night: {
    begin, end, midnight
  }
}
```

Persist this object into `localStorage td_astro_events_v3` alongside the existing `events`, `lastUpdated`, and eclipse flags.

This is a **single-file change** in `AstroEventsService.mjs` and does NOT require:
- A new API key
- A new provider
- A new server RPC

#### Step 2: extend `SkyDataService.readSkyData()` to expose the new fields

Add optional reads for the new keys so every existing consumer (`SkylineWidget`, `SkytimePanel`, `CelestialOutlookPanel`) can access them without changing their own code shape.

#### Step 3: add a small sun-position helper

Use the existing `astronomy-engine` dependency (already imported in `AstroEventsService.mjs`) to compute:
- Sun declination for the selected date/location
- Celestial-pole altitude = observer latitude

This is a few lines of math using `Body.Sun` and the observer's lat/lon.

#### Step 4: compute "Tonight" dark-sky window

Combine:
- `night.begin` / `night.end` from IPGeolocation
- Moon altitude + illumination from IPGeolocation
- Moonrise / moonset from OpenWeatherMap / `LunarUtils`

Derive:
- Dark-sky duration
- Best observing window (dark + moon below horizon or low illumination)

#### Step 5: planet altitudes + magnitudes (the harder gap)

Options:
- **Option A — astronomy-engine extended computation**: `Body.Mercury/Venus/Mars/Jupiter/Saturn` already exist in `astronomy-engine`. We can compute their altitude/azimuth for the observer's location/time in a small helper. Magnitudes are not in `astronomy-engine`, but we can use a static magnitude table for the major planets (Jupiter ≈ -2.9, Venus ≈ -4.6, Mars ≈ -1.5, Mercury ≈ -1.9, Saturn ≈ 0.5) and interpolate by phase if needed.
- **Option B — external planetarium API**: e.g. `https://theskylive.com` or a dedicated astronomy API. This would require a new server-side adapter and possibly a new key.
- **Option C — keep the existing planet-conjunction events and add altitude/magnitude from a static table**: lowest effort, good enough for an Observation Planner v1.

**Recommended**: Option A + C hybrid. Use `astronomy-engine` for altitude/azimuth; use a small static magnitude table for the five naked-eye planets. This fills the gap without a new API.

#### Step 6: named deep-sky objects (the hardest gap)

Options:
- **Option A — static curated catalog**: embed a small JSON of the top 50–100 observable NGC / Messier / IC objects with RA/Dec, magnitude, and size. Compute altitude/azimuth from observer lat/lon + time. No API key. Static, never stale, zero network cost.
- **Option B — external star catalog API**: e.g. SIMBAD, VizieR, or a commercial planetarium API. Higher quality, but needs network, key, and caching.
- **Option C — observation-planner-only catalog**: merge Option A with the existing NASA NEO + astronomy-engine events. The Observation Planner shows whatever the combined catalog supports; the disclaimer already says weather/light pollution/obstructions are not included, so a limited catalog is honest.

**Recommended**: Option A for v1. A 50-object static catalog is small (< 10 KB), fast, and good enough for an observation primer. We can add `{ name, type, ra, dec, magnitude, size, constellation }` entries for:
- Bright stars: Sirius, Canopus, Arcturus, Vega, Capella, Rigel, Procyon, Betelgeuse, Altair, Aldebaran, Antares, Spica, Pollux, Fomalhaut, Deneb, Regulus, etc.
- Messier / NGC highlights: M31, M42, M45, M51, M101, NGC 7000, NGC 869/884, etc.

## Widget mapping

| Current widget | Proposed new widget | Notes |
|---|---|---|
| `NearEventsWidget.mjs` (dashboard mini + hero) | `NearEventsWidget.mjs` (observation mode) | Reuse the cinematic hero layout, replace event-centric data with visibility-centric data |
| ~~`NearEventsFullWidget.mjs` (inspector panel)~~ | `CelestialOutlookPanel.mjs` (observation mode) | Retired 2026-09 — the Celestial Outlook panel owns the observation-mode layout; add altitude/magnitude columns there |
| `NearEventsConfigPanel.mjs` | Keep, but extend with observation mode | Categories become: Bright objects / Deep sky / Solar system / NEOs / Moon / Sun times / Twilight windows |
| `src/components/CelestialOutlookPanel.html` | Keep as-is for event detail | Near Events opens CelestialOutlookPanel detail for events |
| `src/panels/CelestialOutlookPanel.mjs` | Extend with position block | Add altitude/azimuth for Sun/Moon from IPGeolocation payload |

### Data flow for the new widget

```
NearEventsWidget
  ├── reads SkyDataService.readSkyData()
  │     ├── sunrise, sunset, golden hour, moon phase, illumination
  │     ├── NEW: twilight windows, night begin/end, solar noon
  │     └── NEW: sun azimuth/altitude, moon azimuth/altitude/distance
  ├── reads AstroEventsService.fetchEvents()
  │     ├── NASA NEOs
  │     ├── astronomy-engine events
  │     └── NEW: IPGeolocation positional payload + conditions
  ├── reads ObservationCatalog (static embedded JSON)
  │     └── bright stars, Messier/NGC highlights with RA/Dec/magnitude
  └── computes:
        ├── "Now" visibility: above horizon + dark-enough filter
        ├── "Tonight" visibility: dark-sky window + above horizon
        ├── visibility score: altitude + weather + light pollution + moon
        └── altitude/azimuth for catalog objects (right ascension → hour angle → alt/az)
```

## New modules

| Module | Responsibility |
|---|---|
| `src/services/ObservationCatalog.mjs` | Static catalog: ~40 bright stars, ~45 deep-sky objects, planet magnitude table, magnitude presets |
| `src/services/ObservationMath.mjs` | astronomy-engine wrappers: planet/sun/moon positions, dark-window computation, sun declination, visibility score |

## Magnitude cutoff presets

The Near Events widget should let the user choose an observing mode. Each mode maps to a maximum apparent magnitude and a short description.

| Preset key | Label | Max magnitude | Description |
|---|---|---|---|
| `naked-eye` | Naked eye | 6.0 | Dark rural sky, no optics |
| `binoculars` | Binoculars | 9.5 | 50mm binoculars, dark sky |
| `telescope` | Telescope | 13.0 | 8" telescope, 30s exposure |

### Recommended UX

- Default preset: **Naked eye** (6.0 mag).
- Preset selector in the Near Events header, next to the **Now / Tonight** toggle.
- Each preset filters the static catalog + planet list before altitude/airmass filtering.
- The preset is persisted in `localStorage` under a key like `td_obs_mag_preset`.
- When the preset changes, re-filter the catalog and re-render the list.

### Magnitude notes

- Apparent magnitude is not brightness alone: a -4.9 Venus is brighter than a -1.5 Mars, but both are easy naked-eye targets.
- The static catalog uses **representative** planet magnitudes from `PLANET_MAGNITUDES`. Real magnitudes vary with phase/distance; the widget can show a range (`-4.9 … -3.8`) or a single typical value.
- For stars and deep-sky objects, the catalog uses a single apparent V-band magnitude. No phase variation.
- Air mass is approximated as `1 / cos(zenith)` and shown as a numeric hint when altitude < 30°.

## Keep the Near Events name

The observation planner remains branded as **Near Events** in the UI. The widget ID, catalogue entry, window bridge, and config panel all keep their current `near-events` / `NearEvents` naming. Only the data layer and UX change.

## Integrated controls

The observation mode is not a separate panel or sidebar setting. It lives inside the widget itself so the user can switch context without leaving the dashboard.

| Control | Placement | Behavior |
|---|---|---|
| **Now / Tonight** toggle | "What can I see?" zone header (below the event hero) | Re-filters the observable list between current-sky and next-dark-window; never touches the event hero |
| **Naked eye / Binoculars / Telescope** pills | Same zone header, beside the toggle | Sets the maximum magnitude cutoff; re-filters the list immediately |
| **Magnitude preset persistence** | `localStorage td_obs_mag_preset` | Restores the last-selected mode on reload |
| **Widget mini preview** | Shows best current object for active mode | Updates when toggle/preset changes |
| **Widget hero** | Shows top observable object with altitude, azimuth, magnitude, airmass, visibility score | Updates when toggle/preset changes |
| **Next-up row** | Shows second-best observable object | Updates when toggle/preset changes |
| **Sky Map ▾ button** | Per-object row | Opens popover with theskylive.com, NASA Eyes, Stellarium Web links |

### Why inline controls instead of a config panel?

- The existing Near Events config panel (`NearEventsConfigPanel.mjs`) is category-based (meteor, eclipse, planet, etc.). Observation mode is a *view mode*, not a category preference.
- The user needs to switch Now/Tonight and magnitude presets repeatedly while observing. A context switch to the right inspector panel would break flow.
- The zone header already has room; the toggle + pills fit without expanding the card footprint.

### De-duplication rules (each fact appears once)

The mockups enforce a single-source rule so no surface repeats another surface's facts:

| Fact | Single source |
|---|---|
| Dark-window + best-window times | Tonight's pick (full panel) / mini-preview escape hatch (compact) — never a separate "dark window card" |
| Clouds / humidity / moon phase / Bortle | "Current conditions" block — the pick's rationale references it without restating the numbers |
| Moon phase + illumination | Current conditions — the Sun/Moon row carries rise/set only |
| Rise/set times | Sun/Moon row — not duplicated in the hero's timed events |
| Milky Way core-up time + altitude | Milky Way row — Bortle stays in conditions |
| Planetarium links | Sky Map popover (full panel + detail subpanel) — never on compact rows |
| "Best" object | Top row of each target group — never duplicated in the hero (the hero shows events, not targets) |

A "best window" line appears only in Tonight mode; Now-mode rows show current position/magnitude only.

### Mini-preview contract

The collapsed mini card must remain one line of context — the best target for the **active mode** (no "best window" line in Now mode; that only makes sense for Tonight):

```
Jupiter · Alt 49°
Naked eye · -2.5 mag · Vis 92%
```

When Tonight mode is active:

```
M31 · Andromeda Galaxy
Tonight · Alt 62° · 3.4 mag
```

When no object meets the current preset, the mini preview shows the escape hatch (next preset + dark window — never dead space):

```
Nothing visible at Naked eye
Tonight dark window: 21:36 – 04:19
```

## Open questions

1. **Should the Near Events observation mode replace the event-centric view entirely, or live alongside it?** — **Resolved: it lives alongside.** The shipped widget already renders the cinematic hero + next-up event row with the observation-targets section below it; the Now/Tonight toggle and magnitude pills switch the target list, never the event hero. No event data is removed.
2. **Do we want additional magnitude presets (e.g., "DSLR / untracked" at ~12 mag)?** — **Resolved: keep three for v1.** The pills are the primary control and a fourth crowds the zone header; a DSLR preset can be added later without a data change (the cutoff table is data-driven).
3. **Should the static catalog be user-extendable, or fixed at build time?** — **Resolved: fixed at build time for v1.** A small static catalog is deterministic and offline-friendly; user extension is scope creep until a live catalog provider is adopted (see Step 6, Option B).

## Recommendation

1. Keep the **Near Events** name and widget ID.
2. Data layer is built — catalog, math, and the `enrichedSky` payload are all implemented — but it is **not fully wired**: `window.AstroEventsService` is never assigned, so the browser cannot read `enrichedSky` at all. See `docs/02-plugins/CELESTIAL_OUTLOOK.md` §1 (B-1, B-2). The remaining work is that wiring plus UX, not new services.
3. Add the **Now/Tonight toggle** to the widget header (the one core control still missing) — magnitude presets are already there.
4. **Do NOT add a new API key.** The IPGeolocation dependency is already **removed** — astronomy data is computed locally with `astronomy-engine`. Record: `docs/05-archive/legacy/pr-ipg-remove-ipgeolocation-dependency.md`.
5. Ship the **Sky Map popover** (theskylive / NASA Eyes / Stellarium Web — mockups now consistent across all three surfaces) + the Sun/Moon and Milky Way context rows in the full panel.
6. Keep the honest one-line caveat (local obstructions / transparency not included) in the full-panel footer.
7. File planet/DSO provider follow-ups as a separate proposal if live-catalog updates are desired later.
