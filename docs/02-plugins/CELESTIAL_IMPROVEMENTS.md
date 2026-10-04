# Celestial Outlook — Improvement Proposals

**Date:** 2026-09-10
**Status:** Draft proposals for review
**Reference:** `docs/celestial-outlook-data-sources.md` (field audit)

---

## Context

The IPGeolocation Astronomy API already returns 38 fields per request. We currently use 9 in the UI. The API is already called — no new key, no new provider. The data is fetched and discarded. These proposals surface what we already have, plus new data sources (Starlink, ISS) that require no additional API keys.

---

## PR-A: Expand `enrichedSky` payload — surface discarded API fields

**Scope:** Parse the 20 fields we currently throw away from the IPGeolocation response. No new API calls.

**Files changed:**
- `src/services/AstroEventsService.mjs` — expand `enrichedSky` object (line 490)
- `src/panels/CelestialOutlookPanel.mjs` — render new fields in the sky info block

**New `enrichedSky` fields:**

| Field | Source | UX value |
|---|---|---|
| `dayLength` | `ipgData.day_length` | "13h 39m" — daylight budget for trip planning |
| `sunDistance` | `ipgData.sun_distance` | Earth-Sun distance in km — seasonal context |
| `sunStatus` | `ipgData.sun_status` | "Always above horizon" / "Always below" — polar regions |
| `midNight` | `ipgData.mid_night` | "00:59" — deepest dark for astrophotography |
| `moonParallacticAngle` | `ipgData.moon_parallactic_angle` | Moon camera rotation angle for photographers |
| `moonAngle` | `ipgData.moon_angle` | Moon apparent size — supermoon/micromoon context |
| `moonStatus` | `ipgData.moon_status` | "Always above horizon" — polar moon indicator |
| `morning.astronomicalTwilight` | `ipgData.morning.astronomical_twilight_begin/end` | True dark-sky window (astro begins/ends) |
| `morning.nauticalTwilight` | `ipgData.morning.nautical_twilight_begin/end` | Horizon visible — landscape astrophotography |
| `morning.civilTwilight` | `ipgData.morning.civil_twilight_begin/end` | "Blue hour" precursor — pre-sunrise color |
| `morning.blueHour` | `ipgData.morning.blue_hour_begin/end` | Deep blue sky — photography prime time |
| `morning.goldenHour` | `ipgData.morning.golden_hour_begin/end` | Warm light window — already computed locally but API is more accurate |
| `evening.goldenHour` | `ipgData.evening.golden_hour_begin/end` | Same as above, evening variant |
| `evening.blueHour` | `ipgData.evening.blue_hour_begin/end` | Deep blue sky — post-sunset photography |
| `evening.civilTwilight` | `ipgData.evening.civil_twilight_begin/end` | Horizon visible — evening color |
| `evening.nauticalTwilight` | `ipgData.evening.nautical_twilight_begin/end` | Stars appear — nautical dusk |
| `evening.astronomicalTwilight` | `ipgData.evening.astronomical_twilight_begin/end` | True dark begins — deep-sky observing starts |
| `nightBegin` | `ipgData.night_begin` | Already parsed, not rendered — show in sky info |
| `nightEnd` | `ipgData.night_end` | Already parsed, not rendered — show in sky info |

**Risks:** None — expanding an existing payload, no new API cost.

**Effort:** Small (1–2 hours). Single-file parse expansion + UI row additions.

---

## PR-B: Twilight timeline bar — visual dark-sky planner

**Scope:** Add a horizontal timeline bar to CelestialOutlookPanel showing the full day/night cycle with color-coded segments.

**Visual concept:**
```
|--night--|--astro-twilight--|--nautical--|--civil--|--golden--|--day--|--golden--|--civil--|--nautical--|--astro-twilight--|--night--|
  04:28      05:06           05:41       06:09    06:47     12:59    19:11     19:48     20:17        20:52              21:29
```

**Files changed:**
- `src/panels/CelestialOutlookPanel.mjs` — new `_buildTwilightTimeline(enriched)` helper
- `src/components/CelestialOutlookPanel.html` — timeline container CSS

**Data source:** PR-A's `enrichedSky.morning.*` and `enrichedSky.evening.*` fields.

**UX value:**
- At a glance: "How long do I have before true dark?" for astrophotography planning
- Shows golden hour, blue hour, civil/nautical/astronomical twilight windows
- Highlights the current position on the timeline (pulsing dot)
- Dark-sky duration: time between astronomical twilight end and begin = "true dark" window

**Effort:** Medium (3–4 hours). CSS gradient segments + time math + responsive layout.

---

## PR-C: "Tonight's observing window" card

**Scope:** Derive the best stargazing window from twilight + moon data. Surface as a prominent card.

**Logic:**
```
bestWindow = {
  start: max(astronomical_twilight_end_evening, night_begin),
  end: min(astronomical_twilight_begin_morning, night_end),
  moonDown: moonset < start || moonrise > end,  // moon below horizon = dark sky
  moonUp: !moonDown,
  moonIllum: moon_illumination_percentage,
  bortle: bortleClass
}
```

**Card shows:**
- "Best dark sky: 21:30 – 04:25 (6h 55m)"
- Moon status: "🌙 Moon sets at 23:03 — dark after that" or "🌙 Moon up all night (41% illuminated)"
- Bortle class badge (if available)
- "No twilight tonight" vs "Short window" for polar regions

**Files changed:**
- `src/panels/CelestialOutlookPanel.mjs` — new observing-window card builder
- `src/views/widgets/NearEventsFullWidget.mjs` — surface as event row

**Data source:** PR-A fields + existing `bortleClass` from `enrichedSky.conditions`.

**Effort:** Small (1–2 hours). Pure derivation from existing data.

---

## PR-D: Starlink fleet stats card

**Scope:** Show Starlink constellation status — total launched, in orbit, re-entered.

**Data source:** CelesTrak GP catalog (`https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json`), no auth required.

**Files changed:**
- `src/services/StarlinkDataService.mjs` — new service (fetch + cache + parse)
- `src/panels/CelestialOutlookPanel.mjs` — fleet stats card

**Card shows:**
```
🛰️ Starlink Constellation
┌─────────────────┬───────────┬───────────┐
│   Launched      │  In Orbit │ Re-entered│
│    6,847        │   6,412   │    435    │
└─────────────────┴───────────┴───────────┘
Updated: Sep 10, 2026
```

**Cache:** Daily TTL in `localStorage`. Catalog is ~5MB JSON; count on fetch, don't store raw.

**Effort:** Medium (2–3 hours). New service + simple UI card.

---

## PR-E: Starlink re-entry events

**Scope:** Surface upcoming Starlink re-entries as events in NearEventsFullWidget.

**Data source:** CelesTrak catalog filtered by `DECAY_DATE` within next 7 days.

**Logic:**
1. Fetch CelesTrak catalog (reuse PR-D's service)
2. Filter objects where `DECAY_DATE` is within next 7 days
3. Compute approximate visibility: ground track crosses user's hemisphere within ~500km
4. Surface as event: "🔥 Starlink re-entry — Sep 12, ~02:15 AM"

**Files changed:**
- `src/services/StarlinkDataService.mjs` — add `getReEntries(lat, lon, daysAhead)` method
- `src/views/widgets/NearEventsFullWidget.mjs` — render re-entry events

**Event shape:**
```js
{
  name: 'Starlink re-entry',
  emoji: '🔥',
  type: 'reentry',
  urgency: 'today' | 'tomorrow' | 'future',
  time: '02:15 AM',
  desc: 'Booster re-entry visible over Ireland',
  detail: 'Starlink group 6-42 · visible within 500km of ground track'
}
```

**Effort:** Medium (2–3 hours). Catalog filtering + visibility geometry.

---

## PR-F: Starlink pass predictions (SGP4)

**Scope:** Predict when Starlink satellites are visible from the user's location.

**Data source:** CelesTrak TLEs + JS SGP4 propagator.

**Approach:**
1. Fetch CelesTrak TLE catalog for Starlink
2. Use SGP4 to propagate each satellite's position for the next 24h
3. Convert to topocentric coordinates (azimuth/altitude) from user's lat/lon
4. Filter: altitude > 10°, sun altitude < -6° (user in darkness, satellite illuminated)
5. Group close passes (within 2 minutes, same direction) as "train" events

**Files changed:**
- `src/services/StarlinkDataService.mjs` — add `getPasses(lat, lon, hoursAhead)` method
- `src/views/widgets/NearEventsFullWidget.mjs` — render pass events

**Event shape:**
```js
{
  name: 'Starlink pass',
  emoji: '🛰️',
  type: 'satellite',
  time: '09:42 PM',
  desc: '5 satellites · ESE → NW · max alt 67°',
  detail: 'Visible for 4 minutes · train formation'
}
```

**Dependencies:** SGP4 propagator (can be inlined — ~200 lines, or use `sgp4` npm package).

**Effort:** Hard (4–6 hours). SGP4 implementation + coordinate transforms + visibility filtering.

---

## PR-G: ISS pass predictions

**Scope:** Predict International Space Station visible passes — the brightest, most spectacular satellite pass.

**Data source:** CelesTrak GP catalog (`ISS` group) + same SGP4 engine as PR-F.

**Why it matters:** ISS is the brightest object in the night sky after the moon. A visible ISS pass is a "wow" moment for users. ISS passes are rare (a few per week) and short (< 5 min), so surfacing them as events has high UX value.

**Files changed:**
- `src/services/StarlinkDataService.mjs` — rename to `SatelliteDataService.mjs` or add `getISSPasses()` method
- `src/views/widgets/NearEventsFullWidget.mjs` — render ISS pass events

**Event shape:**
```js
{
  name: 'ISS visible pass',
  emoji: '🛸',
  type: 'satellite',
  time: '09:47 PM',
  desc: 'Very bright · W → ENE · max alt 78°',
  detail: 'Duration 6 minutes · magnitude -3.8'
}
```

**Effort:** Small (1–2 hours) if PR-F's SGP4 engine exists. Same logic, different TLE.

---

## PR-H: Dark-sky quality indicator

**Scope:** Combine Bortle class + moon illumination + twilight to give a single "tonight's sky quality" rating.

**Logic:**
```
score = 100
score -= moonIllum * 0.5          // bright moon washes out sky
score -= (bortleClass - 1) * 8    // light pollution
if (astronomicalTwilightOverlap) score -= 10  // twilight reduces dark time
score = max(0, min(100, score))

rating:
  80-100: "Excellent dark sky — Milky Way visible"
  60-79:  "Good — faint stars visible"
  40-59:  "Moderate — city glow limits faint objects"
  20-39:  "Poor — only bright stars and planets"
  0-19:   "Very poor — moon wash + light pollution"
```

**Card shows:**
```
🌌 Sky Quality: Excellent (92/100)
• Moon: 8% illuminated, sets at 21:03
• Bortle: Class 3 (rural sky)
• Dark window: 21:29 – 04:28 (7h)
```

**Files changed:**
- `src/panels/CelestialOutlookPanel.mjs` — new quality indicator card
- `src/services/AstroEventsService.mjs` — compute score from enrichedSky

**Effort:** Small (1–2 hours). Pure derivation.

---

## PR-I: Photography golden-hour planner

**Scope:** Surface exact golden-hour and blue-hour windows as events for photographers.

**Data source:** PR-A's `morning.goldenHour`, `morning.blueHour`, `evening.goldenHour`, `evening.blueHour` fields.

**Events:**
```
🌅 Golden Hour (morning)  05:52 – 06:47  · Warm light
💙 Blue Hour (morning)    05:29 – 05:52  · Deep blue sky
🌇 Golden Hour (evening)  19:11 – 20:05  · Warm light
💜 Blue Hour (evening)    20:05 – 20:28  · Deep blue sky
```

**Files changed:**
- `src/views/widgets/NearEventsFullWidget.mjs` — render as event rows (we already merged sunrise+golden; this adds blue hour)

**Effort:** Small (1 hour). We already have the merged sunrise/golden row; add blue-hour variant.

---

## Implementation priority

| PR | Value | Effort | Priority |
|---|---|---|---|
| **A** — Expand enrichedSky | High (unlocks all below) | Small | 🔴 First |
| **C** — Tonight's observing window | High (astro planning) | Small | 🔴 Second |
| **B** — Twilight timeline | Medium (visual) | Medium | 🟡 Third |
| **I** — Golden/blue hour events | Medium (photographers) | Small | 🟡 Fourth |
| **H** — Dark-sky quality score | Medium (quick insight) | Small | 🟡 Fifth |
| **D** — Starlink fleet stats | Medium (cool factor) | Medium | 🟢 Sixth |
| **E** — Starlink re-entries | Medium (rare events) | Medium | 🟢 Seventh |
| **G** — ISS passes | High (spectacular) | Small | 🟢 Eighth (needs F) |
| **F** — Starlink passes | High (satellite passes) | Hard | 🟢 Ninth (SGP4) |

**Recommended first sprint:** PR-A + PR-C + PR-I → surface existing data, no new API calls, immediate UX improvement.

---

---

## PR-J: Deep sky object visibility tonight

**Scope:** Show which Messier/NGC objects are visible from the user's location tonight, ranked by altitude and brightness.

**Data source:** `ObservationCatalog.mjs` already has a catalog of ~30 deep-sky objects (M31, M42, M51, M101, NGC 7000, NGC 6888, M57, M27, M8, M20, M17, M83, M81, M82, NGC 253, etc.) with RA/Dec/magnitude/constellation. We also have `lookupConstellation()` and `buildPlanetEntries()` — the infrastructure exists.

**Logic:**
1. Get user's latitude + current LST (local sidereal time) from enrichedSky
2. For each deep-sky object in catalog: compute hour angle, altitude, transit time
3. Filter: altitude > 20°, not in twilight, object magnitude < limiting magnitude for Bortle class
4. Sort by altitude (highest first) — "best targets now"

**Card shows:**
```
🔭 Visible Tonight (from your location)
• M42 Orion Nebula  · Alt 45°  · Mag 4.0  · S
• M31 Andromeda     · Alt 38°  · Mag 3.4  · NE
• NGC 7000 North America · Alt 32° · Mag 4.0 · E
+ 8 more objects visible after astronomical twilight
```

**Files changed:**
- `src/panels/CelestialOutlookPanel.mjs` — new "visible tonight" section
- `src/services/ObservationCatalog.mjs` — add `getVisibleObjects(lat, lon, date, bortle)` method

**Effort:** Medium (2–3 hours). Catalog exists; needs altitude computation + limiting magnitude table.

---

## PR-K: Milky Way core season + visibility

**Scope:** Show the full Milky Way core visibility window (not just a single event), plus tonight's status.

**What we have:** `AstroEventsService.mjs` line 239 already pushes a single `Milky Way Core` event. But it only shows one night, not the full season.

**Enhancement:**
1. Compute the full Milky Way core visibility season (roughly March–October for northern hemisphere, September–March for southern)
2. Show "Milky Way Core visible: 62 more nights" as a countdown
3. Show tonight's core altitude + best viewing window (when core is above horizon AND sky is dark)

**Card shows:**
```
🌌 Milky Way Core
Season: Mar 15 – Oct 12 (184 nights)
Tonight: Core alt 25° at 02:00 AM · best 01:30 – 03:30
Status: ✅ Visible tonight (dark sky, moon sets at 23:03)
```

**Data source:** Milky Way core is at RA 266.4°, Dec -29.0° (Sagittarius center). We can compute its altitude from the user's lat/lon + LST.

**Effort:** Small (1–2 hours). Simple RA/Dec → altitude computation.

---

## PR-L: Zodiac sign positions — "Where are the planets tonight?"

**Scope:** Show which zodiac constellation each planet is currently in, plus the Sun's current sign.

**What we have:** `CONSTELLATION_BY_RA` in `ObservationCatalog.mjs` already maps RA → zodiac constellation. `buildPlanetEntries()` already computes planet RA/Dec from astronomy-engine. The infrastructure exists — we just need to render it.

**Card shows:**
```
♈ Zodiac Tonight
☀️ Sun in Virgo (until Sep 23)
🌙 Moon in Scorpius
☿ Mercury in Leo
♀ Venus in Virgo
♂ Mars in Gemini
♃ Jupiter in Taurus
♄ Saturn in Pisces
```

**Files changed:**
- `src/panels/CelestialOutlookPanel.mjs` — new zodiac section
- `src/services/ObservationCatalog.mjs` — add `getZodiacPositions(planetBodies)` method

**Effort:** Small (1 hour). Pure derivation from existing planet RA data + zodiac lookup.

---

## PR-M: Aurora borealis forecast

**Scope:** Show KP index and aurora visibility probability for the user's location.

**Data source:** NOAA SWPC aurora forecast API (free, no auth):
- `https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json` — 3-day KP forecast
- `https://services.swpc.noaa.gov/json/ovation_aurora_latest.json` — real-time aurora oval

**Logic:**
1. Fetch KP forecast (small JSON, ~1KB)
2. Map KP index to aurora visibility latitude: `visibleLat ≈ 67° - (KP × 3.3°)`
3. Compare with user's latitude: if userLat > visibleLat, aurora may be visible
4. Show KP value + probability + "aurora visible from your latitude?" boolean

**Card shows:**
```
🟢 Aurora Forecast
KP Index: 5 (G1 storm)
Visibility: Aurora likely visible from your latitude (52°N)
Best time: 10 PM – 2 AM
Forecast: KP 4 tonight → KP 3 tomorrow
```

**Files changed:**
- `src/services/AuroraDataService.mjs` — new service (fetch + cache KP forecast)
- `src/panels/CelestialOutlookPanel.mjs` — aurora card
- `src/views/widgets/NearEventsFullWidget.mjs` — aurora event when KP ≥ 5

**Effort:** Medium (2–3 hours). Simple API + latitude mapping.

---

## PR-N: Comet visibility tracker

**Scope:** Show visible comets from a curated list of bright/upcoming comets.

**Data source:** Manual curation (updated quarterly) + JPL Small-Body Database:
- `https://ssd.jpl.nasa.gov/api/ssd.api` — comet ephemeris (free, no auth)
- Curated list of bright comets (mag < 8) updated 4× per year

**Card shows:**
```
☄️ Visible Comets
• C/2023 A3 (Tsuchinshan–ATLAS) — Mag 8.2 · Alt 22° · WNW after sunset
• 12P/Pons-Brooks — Mag 9.1 · not visible tonight
Next update: Dec 2026
```

**Effort:** Medium (2–3 hours). Curated list + altitude computation.

---

## PR-O: Astronomical seeing forecast

**Scope:** Show atmospheric stability (seeing) forecast for telescope observers.

**Data source:** NOAA GFS model or Meteoblue seeing API (free tier available):
- Meteoblue: `https://seeing.meteoblue.com` — 7-day seeing forecast
- Alternative: Compute from GFS turbulence data (harder)

**Card shows:**
```
🔬 Seeing Forecast
Tonight: Excellent (0.8 arcsec)
Tomorrow: Good (1.2 arcsec)
Worst: Poor (2.5 arcsec) — Sep 14
```

**Effort:** Medium (2–3 hours). API integration + caching.

---

## PR-P: Limiting magnitude calculator

**Scope:** Show what magnitude stars are visible from the user's location based on Bortle class + moon phase.

**Logic:**
```
Bortle 1 (excellent dark): mag 7.5+
Bortle 2 (dark rural):     mag 7.0
Bortle 3 (rural):          mag 6.5
Bortle 4 (suburban rural): mag 6.0
Bortle 5 (suburban):       mag 5.5
Bortle 6 (bright suburban): mag 5.0
Bortle 7 (suburban/urban): mag 4.5
Bortle 8 (urban):          mag 4.0
Bortle 9 (inner city):     mag 3.5

// Moon penalty: full moon reduces by ~1.5 mag
moonPenalty = moonIllumination * 0.015
effectiveMag = baseMag - moonPenalty
```

**Card shows:**
```
👁️ Limiting Magnitude: 6.2
• Bortle Class 3 (rural sky)
• Moon penalty: -0.6 (41% illuminated)
• Naked-eye stars visible: ~4,500
• Andromeda Galaxy (M31, mag 3.4): ✅ Visible
• Whirlpool Galaxy (M51, mag 8.4): ❌ Too faint
```

**Effort:** Small (1 hour). Pure computation from existing Bortle + moon data.

---

## PR-Q: Satellite constellation tracker (beyond Starlink)

**Scope:** Track ISS, Tiangong, Hubble, and other bright satellites alongside Starlink.

**Data source:** CelesTrak GP catalog — same as Starlink but different groups:
- ISS: `GROUP=stations`
- Tiangong: included in `GROUP=stations`
- Hubble: included in `GROUP=stations`
- Iridium: `GROUP=iridium` (flares are rare now but still trackable)

**Effort:** Small (1–2 hours) if PR-F's SGP4 engine exists. Same logic, different TLE source.

---

## Updated implementation priority

| PR | Value | Effort | Priority |
|---|---|---|---|
| **A** — Expand enrichedSky | High (unlocks all below) | Small | 🔴 First |
| **C** — Tonight's observing window | High (astro planning) | Small | 🔴 Second |
| **L** — Zodiac sign positions | High (users love this) | Small | 🔴 Third |
| **P** — Limiting magnitude calculator | Medium (quick insight) | Small | 🟡 Fourth |
| **K** — Milky Way core season | Medium (seasonal context) | Small | 🟡 Fifth |
| **J** — Deep sky object visibility | High (telescope planning) | Medium | 🟡 Sixth |
| **B** — Twilight timeline | Medium (visual) | Medium | 🟡 Seventh |
| **I** — Golden/blue hour events | Medium (photographers) | Small | 🟡 Eighth |
| **H** — Dark-sky quality score | Medium (quick insight) | Small | 🟡 Ninth |
| **M** — Aurora borealis forecast | High (wow factor) | Medium | 🟢 Tenth |
| **D** — Starlink fleet stats | Medium (cool factor) | Medium | 🟢 Eleventh |
| **E** — Starlink re-entries | Medium (rare events) | Medium | 🟢 Twelfth |
| **G** — ISS passes | High (spectacular) | Small | 🟢 Thirteenth |
| **N** — Comet visibility tracker | Medium (rare events) | Medium | 🟢 Fourteenth |
| **F** — Starlink passes | High (satellite passes) | Hard | 🟢 Fifteenth |
| **O** — Seeing forecast | Medium (telescope users) | Medium | 🟢 Sixteenth |
| **Q** — Satellite tracker (ISS etc.) | Medium (adds ISS) | Small | 🟢 Seventeenth |

**Recommended first sprint:** PR-A + PR-C + PR-L + PR-P → surface existing data + zodiac + magnitude, no new API calls.

---

## Open questions

1. Should the twilight timeline (PR-B) be horizontal (timeline bar) or vertical (stacked blocks)?
2. For Starlink passes (PR-F), should we show individual satellites or group into "trains"?
3. Do we want the dark-sky quality score (PR-H) as a badge on the existing sky info block, or as a separate card?
4. Should ISS passes (PR-G) get a notification/reminder option (like weather hazard cards)?
5. For the photography planner (PR-I), should we show sun altitude at each window boundary?
6. Should aurora forecast (PR-M) show real-time aurora oval map or just KP index text?
7. For the zodiac positions (PR-L), should we show only visible planets or all planets including those below the horizon?
8. Should the limiting magnitude (PR-P) show a star count estimate or just the magnitude value?
