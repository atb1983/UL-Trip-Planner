# Trip Score & Pitch Score — Scoring Reference

**Status:** Current contracts (2026-09-05)  
**Source of truth:** `src/views/ActiveTripView.mjs` (trip score + camp-hour blend), `src/views/widgets/PitchWidget.mjs` + `PitchFullWidget.mjs` (`_computePitchScore`), `src/panels/PitchGuidePanel.mjs` (full-modal factor metrics + camp-hour itinerary), `src/views/widgets/InsightsWidget.mjs` (insight pitch advisory), `src/services/WeatherHazards.mjs` (canonical hazard thresholds)

---

## 1. Trip Score (`atComputeTripScore`)

The trip score is a 0–100 readiness rating that combines weather safety, campsite quality, and pack weight into a single number. It is displayed as the hero ring on the Active Trip and as the Score widget.

### 1.1 Three-stage pipeline

```
┌──────────────────────┐
│  Stage 1: Weather    │  100 − (wind + rain + cold + UV + intensity) = weatherScore
│  (live data)         │
└──────────┬───────────┘
           ▼
┌──────────────────────┐
│  Stage 2: Pitch      │  weatherScore × 0.85 + pitchScore × 0.15 = blendedScore
│  blend (15%)         │  (only when live weather + pitch function available)
└──────────┬───────────┘
           ▼
┌──────────────────────┐
│  Stage 3: Gear       │  blendedScore − weightPenalty = finalScore
│  weight penalty      │  (crew-aware: divided by active humans)
└──────────────────────┘
```

### 1.2 Stage 1 — Weather deductions

Starts at 100. Each factor applies when its threshold is met. All thresholds come from `WX_THRESH`:

```js
var WX_THRESH = { WIND: 30, RAIN: 30, COLD: 2, UV: 8 };
```

| Factor | Threshold | Penalty | Formula |
|---|---|---|---|
| 💨 Wind | ≥ 30 km/h | `Math.round((wind - 25) * 1.2)` | Scales with severity |
| 🌧️ Rain | ≥ 30% | `Math.round(rain / 5)` | Linear from percentage |
| 🌡 Cold | feels-like ≤ activity gate (2° low / 3° mod / 4° high) | 8–20 | Tiered ladder (1.2a) |
| 🌡 Heat | temp ≥ activity gate (35° low / 33° mod / 29° high) | 10–32 | Tiered ladder (1.2a) |
| ☀️ UV | ≥ 8 | 5 | Flat |
| ⚡ Intensity: high | — | +10 | Extra deduction |
| ⚡ Intensity: low | — | −5 | Bonus (easier conditions) |

**weatherScore** = `clamp(0, 100, 100 − totalDeductions)`

### 1.2a Activity-aware heat/cold ladders (user decision 2026-09)

The heat/cold deductions move with the trip's effort intensity — the same
temperature is not equally dangerous to a walker and a runner. Effort scale
(`_atHeatDrop` / `_atColdRise` in ActiveTripView.mjs; mirrors
`WeatherHazards.EFFORT_HEAT_DROP` / `EFFORT_COLD_RISE`):

| Effort | Heat drop | Heat severe line | Cold rise | Cold severe line |
|---|---|---|---|---|
| low (walk) | 0° | 36°C | 0° | −3°C |
| mod (hike) | 2° | 34°C | 2° | −1°C |
| high (run/cycle) | 6° | 30°C | 4° | +1°C |

- **Heat** (intense effort produces body heat): deduction base = `36 − drop`,
  ladder rungs `≥ base−1 → 10, ≥ base → 16, ≥ base+2 → 22, ≥ base+4 → 28,
  ≥ base+6 → 32`. The deduction gate is `≥ min(30, base−1)` — capped at
  the flat MED "Hot day" line (30° low / 30° mod / 29° high). A lowest
  MED rung (`≥ 30 → −6`) opens at the flat 30° line for EVERY effort, so
  a hot day is never a perfect score — user report 2026-09: the score
  read 100/100 "No significant weather risk" at 32° on a hike while the
  env card graded it hot. Example: a 34°C hike is severe (−16); a 34°C
  walk is a MED hot day (−6); 32°C on a hike is MED (−6), not 100/100.
  No intensity ⇒ low baseline (the historical 35°-start ladder, plus the
  same flat MED rung).
- **Cold** (sweat + wind chill while moving in the cold): deduction base =
  `−3 + rise`, ladder rungs `≤ base+5 → 8, ≤ base+3 → 12, ≤ base−2 → 16,
  ≤ base−7 → 20`. The deduction gate is `≤ 2 + round(rise/2)` (2° low /
  3° mod / 4° high). No intensity ⇒ low baseline.
- These lines match `WeatherHazards.activityAdjustedThresholds`, so the
  Trip Score, hero stepper, Insights & Warnings, briefing risks, and Trip
  Designer env card grade the same temperature identically for the same
  trip. Forecast cards / timeline (no trip context) keep the unadjusted
  36° / −3° baselines.

### 1.3 Stage 2 — Pitch score blend

When live weather is available AND the pitch plugin is enabled AND the Pitch surfaces are loaded (`window._computePitchScore` exists — pitch plugin off means the campsite component is skipped entirely, so the score and the insight's pitch advisory agree), the pitch score is blended in:

**blendedScore** = `round(weatherScore × 0.85 + pitchScore × 0.15)`

The pitch input grades each **windowed forecast day's CAMP-HOUR slot** — the hourly row nearest **sunset + 30′** (19:00 fallback when the day has no sun data) — using the SAME rule as the Pitch Guide full modal and (since 2026-09) the compact Pitch widget + drawer. The **worst night across the trip window** is blended, so a hot 35° afternoon never dings campsite quality when the 21:00 night is cool, and the ring's internal blend agrees with the pitch surfaces. Payloads without hourly rows fall back to the aggregated worst-day `wData.current` (legacy behavior). Moon illumination feeds the scorer via `atComputeLunarPhase(draft)` (celestial-plugin gated).

The blend reports its exact inputs so breakdown surfaces can reconcile the ring with the row list: `pitchBlend = { weather, pitch, weight: 0.15 }` (null when no blend ran).

The no-live-data path returns `score: null` — no pitch blend, no fabricated number (see §1.5).

### 1.4 Stage 3 — Gear weight penalty

A flat penalty based on effective pack weight per person:

| Effective weight | Penalty |
|---|---|
| ≤ 4.5 kg (ultralight) | 0 |
| ≤ 7 kg (lightweight) | −5 |
| ≤ 10 kg (standard) | −10 |
| ≤ 15 kg (heavy) | −15 |
| > 15 kg (expedition) | −20 |

**Crew-aware:** Weight is divided by active human crew members before the tier lookup.

```
effectiveWeight = totalGearWeight / activeHumanCrewCount
```

- **Solo** (1 human): full weight → full penalty
- **Team of 2**: weight halved → reduced penalty
- **Team of 3+**: weight divided by 3 → further reduced
- **Pets excluded**: `type === 'partner'` members don't count (they cannot carry gear)

**Data sources** (in priority order):
1. `appDataStore.getGearList()` — actual packed gear weights (grams → kg)
2. `draft.packWeight` — planned pack weight from Trip Designer (kg)
3. No data → no penalty

**finalScore** = `clamp(0, 100, blendedScore − weightPenalty)`

### 1.5 No-live-weather behavior (honest null, no heuristic)

When no live/demo weather payload exists (weather plugin off, missing key, or a trip window with no forecast coverage), `atComputeTripScore` returns **`score: null`** with `hasLiveWeather: false` — the old intensity-only heuristic (92/78/65) fabricated a number that surfaced as “Well dialed” with no forecast behind it (user report 2026-09). Every consumer renders a hidden / no-forecast state instead. Non-weather deductions (route pacing, night safety, seasonal) are still returned — they are real trip math — but no number is invented.

No pitch blend in this path.

### 1.6 Score tiers

| Range | Label | Color |
|---|---|---|
| ≥ 80 | Excellent | `#10b981` (green) |
| ≥ 65 | Good | `#10b981` (green) |
| ≥ 55 | Fair | `#f59e0b` (amber) |
| ≥ 45 | Fair | `#f59e0b` (amber) |
| < 45 | Poor | `#ef4444` (red) |

---

## 2. Pitch Score (`_computePitchScore`)

The pitch score is a 15–100 campsite quality rating that evaluates conditions specifically for tent pitching and overnight comfort (wind, rain, moon brightness, cold and hot nights). It is used by the compact Pitch widget, the inspector drawer (`PitchFullWidget`), the Pitch Guide full modal (for its weather-based scores), the trip score's 15% blend, and the trip insight's poor-pitch advisory. One canonical implementation is exposed as `window._computePitchScore` (PitchWidget/PitchFullWidget); the full modal and insight keep deterministic local copies so no surface depends on bridge load order.

### 2.1 Data sources — the CAMP-HOUR slot (weather + moon)

Every surface grades the **camp-hour slot** — the hourly forecast row nearest **sunset + 30′** (19:00 fallback when the day has no sun data) — because that is when you actually pitch the tent. This is the exact rule used by the full modal's itinerary, the trip-score blend, and (since 2026-09) the compact widget and drawer; before that they graded the daily summary (`day.current/peak/start`) and heat-dinged a hot afternoon on a cool night (user reports).

| Field | Source | Fallback |
|---|---|---|
| `windSpeed` | Camp-hour slot (nearest hourly to sunset+30′) | `wData.current.wind` → 18 |
| `gust` | Same slot | null |
| `rain` | Same slot | `wData.current.rain` → 20 |
| `temp` | Same slot | `wData.current.temp` → 15 |
| `moonIllum` | `atComputeLunarPhase` (celestial-plugin gated) — per itinerary day for the drawer/modal chips, trip-start moon for the blend + insight | null |

`humidity`, `clouds`, gust and north-wind compound penalties were listed in earlier drafts of this doc but are **not implemented** in the shipped scorer — do not re-add them without updating this table and the tests.

### 2.2 Penalty factors (as shipped)

Starts at 100. Each factor applies independently (multiple penalties can stack):

| Factor | Condition | Penalty | Rationale |
|---|---|---|---|
| 💨 Wind speed | > 25 km/h | `min(30, (speed − 25) × 2)` | Tent stability |
| 💨 Wind speed | > 15 km/h | 8 | Moderate wind concern |
| 🌧 Rain | > 50% | 20 | Heavy rain exposure |
| 🌧 Rain | > 30% | 10 | Moderate rain risk |
| 🌧 Rain | > 15% | 4 | Light rain concern |
| 🌕 Moon | > 85% illuminated | 12 | Sleep disruption |
| 🌕 Moon | > 65% illuminated | 5 | Mild brightness |
| ❄️ Cold | temp < 0°C | 15 | Freezing conditions |
| ❄️ Cold | temp < 5°C | 8 | Near-freezing |
| 🌡 Hot night | temp > 36°C | 22 | Oppressive sleep |
| 🌡 Hot night | temp > 32°C | 14 | Hot tent |
| 🌡 Hot night | temp > 28°C | 7 | Warm tent, poor sleep |

**pitchScore** = `clamp(15, 100, round(100 − totalPenalties))`

Minimum score is 15 (never zero — some baseline readability).

### 2.3 Pitch score tiers

| Range | Label | Color |
|---|---|---|
| ≥ 80 | Excellent | `#10b981` (green) |
| ≥ 65 | Good | `#10b981` (green) |
| ≥ 45 | Fair | `#f59e0b` (amber) |
| < 45 | Poor | `#ef4444` (red) |

### 2.4 Day selector (multi-day trips)

The compact widget and inspector drawer show a day scrubber scoped to the **trip's own calendar window** (`atTripWindowDays` — same rule as the Trip Score and advisories), so a 1-day trip shows exactly one day. Each day chip is scored from that day's own camp-hour slot and (drawer/modal) its own per-day moon phase. The Pitch Guide full modal's itinerary follows the same windowing and camp-hour rule.

### 2.5 The full modal's factor-metrics model (separate, site-aware)

The Pitch Guide full modal (`PitchGuidePanel.mjs`) also renders a **six-factor campsite estimate** per itinerary day — Wind aerodynamics, Natural shelter, Ground anchoring, Drainage & flood safety, Condensation management, LNT & hazard clearance — as `avg(factors)` (the modal's day pill and its factor bars always agree). These metrics combine the day's camp-hour conditions with the **user-selected surface scenario** (rocky/grass/river/shale/dirt constants: shelter lee, stake hold, drainage, LNT). This is a deliberately different, site-aware model: it is the only number that accounts for the *ground you pitch on*, and it can legitimately differ from `_computePitchScore` for the same night. The trip-score blend and the insight advisory use `_computePitchScore`, never the factor metrics.

### 2.6 Trip-insight awareness of poor pitch (advisory)

Since 2026-09 the trip insight (`InsightsWidget` — canonical seam consumed by `InsightsFullWidget`) surfaces a **“Poor pitch conditions — N/100”** advisory when the worst camp-hour night across the trip window scores **< 55/100** (`< 45` → high severity, else med), listing the driving factors (wind / rain / bright moon / cold / heat, localized). It uses the same `_computePitchScore` math the score blend uses (local copy when the bridge isn't loaded) and grades each windowed day's camp-hour slot with the trip-start moon — so weather AND moon phase both count, exactly as in the pitch surfaces. Gates:

- **Live weather required** — no fabricated estimate without a payload.
- **Pitch plugin enabled** — same gate as the trip-score blend, so the score and the insight agree: pitch off ⇒ neither penalizes nor warns.
- **Hourly coverage** — no usable hourly rows falls back to the aggregated worst-day values (same fallback as the blend).

This advisory is the insight side of the trip score's existing 15% campsite blend: the score already *drops* on poor pitch, and the insight now *explains* it.

---

## 3. Key differences between Trip Score and Pitch Score

| Aspect | Trip Score | Pitch Score |
|---|---|---|
| Scope | Overall trip readiness | Campsite/overnight quality |
| Wind threshold | ≥ 30 km/h (of worst windowed day) | > 25 km/h (more sensitive) |
| Rain threshold | ≥ 30% (of worst windowed day) | > 15% (more sensitive) |
| Cold threshold | feels-like ≤ 2°C (activity ladder) | temp < 0°C / < 5°C |
| Heat threshold | ≥ 30°C (activity ladder, MED rung) | > 28°C (hot-night rungs) |
| Moon factor | None directly (only via the 15% pitch blend) | Yes (sleep disruption) |
| UV factor | Yes (≥ 8 → −5) | None |
| Intensity factor | Yes (high +10, low −5) | None |
| Gear weight | Yes (crew-aware penalty) | None |
| Weather source | Worst real day of the trip window (`atAggregateWeather`) | Camp-hour slot (sunset + 30′) of each windowed day, worst night |

The pitch score uses different thresholds because campsite quality has different sensitivity than general trip safety. For example, 25 km/h wind is already problematic for tent stability, while the trip score doesn't penalize until 30 km/h.

---

## 4. Consumers

| Consumer | Reads from | Displays |
|---|---|---|
| Hero ring (`atHydrateHeroWeather`) | `atComputeTripScore` | Score number + color |
| Score widget (`ScoreWidget`) | `window.atComputeTripScore` | Compact card with deductions + campsite-blend row |
| Score full panel (`ScoreFullWidget`) | `window.atComputeTripScore` | Detailed breakdown + campsite-blend row |
| Score card (`atHydrateScoreCard`) | Recomputes inline (mirrors `atComputeTripScore`) | Deduction list with progress bars |
| Designer env card (`js/views/trip-designer/renderers.mjs`) | `window.atComputeTripScore` | Compact score + deduction list |
| Pitch widget (`PitchWidget`) | `_computePitchScore` (camp-hour slot) | Pitch quality ring + day chips |
| Pitch inspector drawer (`PitchFullWidget`) | `_computePitchScore` (camp-hour slot) | Badge + day chips + tactical advice |
| Pitch Guide full modal (`PitchGuidePanel`) | `_computePitchScore` + factor metrics | Day pills (factor avg) + weather badges |
| Trip insight (`InsightsWidget` + full panel) | `_computePitchScore` (worst camp-hour night) | “Poor pitch conditions” advisory |
| Journal widget (`JournalFullWidget`) | `window.atComputeWeatherScore` | Trip score in journal entry |
| Summary widget (`SummaryFullWidget`) | `window.atComputeWeatherScore` | Score in trip summary |

**One draft, every surface.** `tdEnvScoreDraft(source)` (js/views/trip-designer/renderers.mjs) is the only
place that builds the input for `atComputeTripScore`. It accepts either the designer's LIVE state or a persisted
trip draft and normalizes both to the same shape — canonical forecast-location label, `startDate`, `durationDays`,
canonical effort (`intensity` + `activity`), route `distance` (a deployed draft's `estimatedDistance` counts), and
the trip envelope. The Conditions card, the Score widget and the Score full panel all resolve through it; a
surface that hands the scorer a raw draft will grade route pacing / effort differently for the same trip and
show a different number.

---

## 5. Shared constants

```js
// ActiveTripView.mjs — shared thresholds for weather deductions
var WX_THRESH = {
  WIND: 30,   // km/h — wind penalty threshold
  RAIN: 30,   // %   — rain penalty threshold
  COLD: 2,    // °C  — cold penalty threshold (feels-like)
  UV: 8       //     — UV index penalty threshold
};
```

All three weather-related consumers (`atComputeTripScore`, `atHydrateScoreCard`, `atHydrateHeroWeather`) use these constants. `atDeriveAdvisories` is intentionally separate (narrative: season/crew/intensity).

### 5.1 Activity-aware effort scale

Canonical in `WeatherHazards.mjs`; `ActiveTripView.mjs` keeps deterministic copies so the score never depends on bridge load order:

```js
EFFORT_HEAT_DROP = { low: 0, mod: 2, high: 6 }  // heat severe line: 36 − drop
EFFORT_COLD_RISE = { low: 0, mod: 2, high: 4 }  // cold severe line: −3 + rise
```
