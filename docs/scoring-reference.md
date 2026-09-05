# Trip Score & Pitch Score — Scoring Reference

**Status:** Current contracts (2026-09-05)  
**Source of truth:** `src/views/ActiveTripView.mjs` (trip score), `src/views/widgets/PitchWidget.mjs` + `PitchFullWidget.mjs` (pitch score), `src/services/WeatherHazards.mjs` (canonical hazard thresholds)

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

When the Pitch widget is loaded (`window._computePitchScore` exists) and live weather is available, the pitch score is blended in:

**blendedScore** = `round(weatherScore × 0.85 + pitchScore × 0.15)`

The pitch input uses **camp-time weather** (evening slot closest to 19:00 from the forecast), not current conditions. Falls back to `wData.current` if no forecast is available.

The intensity-heuristic fallback path (no live data) stays weather-only — no pitch blend.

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

### 1.5 Intensity-based fallback (no live weather)

When no live weather data is available, the score falls back to:

| Intensity | Base score |
|---|---|
| low | 92 |
| mod | 78 |
| high | 65 |

Adjustments: `mock` source → −12 (min 40), `live` source → +5 (max 95).

No pitch blend or gear weight penalty in this path.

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

The pitch score is a 15–100 campsite quality rating that evaluates conditions specifically for tent pitching and overnight comfort. It is used by the Pitch Guide widget/panel and blended into the trip score.

### 2.1 Data sources

The pitch score uses **camp-time weather** (evening slot closest to 19:00 from the forecast) rather than current conditions. This reflects the actual conditions when you pitch your tent, not the current time of day.

| Field | Source | Fallback |
|---|---|---|
| `windSpeed` | Forecast evening slot | `wData.current.wind` → 18 |
| `windDeg` | Forecast evening slot | `wData.current.windDeg` → 225 (SW) |
| `gust` | Forecast evening slot | null |
| `rain` | Forecast evening slot | `wData.current.rain` → 20 |
| `temp` | Forecast evening slot | `wData.current.temp` → 15 |
| `humidity` | Forecast evening slot | null |
| `clouds` | Forecast evening slot | null |
| `moonIllum` | `atComputeLunarPhase(draft)` | null |
| `month` | `draft.startDate` → `getMonth() + 1` | Current month |

### 2.2 Penalty factors

Starts at 100. Each factor applies independently (multiple penalties can stack):

| Factor | Condition | Penalty | Rationale |
|---|---|---|---|
| 💨 Wind speed | > 25 km/h | `min(30, (speed − 25) × 2)` | Tent stability |
| 💨 Wind speed | > 15 km/h | 8 | Moderate wind concern |
| 💨 Wind gusts | > 40 km/h | 8 | Gusts stress stakes/fabric |
| 💨 Gust delta | gust − sustained > 10 | 5 | Variability risk |
| 🌧 Rain | > 50% | 20 | Heavy rain exposure |
| 🌧 Rain | > 30% | 10 | Moderate rain risk |
| 🌧 Rain | > 15% | 4 | Light rain concern |
| 🌕 Moon | > 85% illuminated | 12 | Sleep disruption |
| 🌕 Moon | > 65% illuminated | 5 | Mild brightness |
| ❄️ Cold | temp < 0°C | 15 | Freezing conditions |
| ❄️ Cold | temp < 5°C | 8 | Near-freezing |
| 💧 Humidity | > 85% | 8 | Tent condensation + sleep discomfort |
| 💧 Humidity | > 70% | 3 | Mild condensation risk |
| ☁️ Clouds | > 80% cover | 3 | No stargazing + rain signal |
| 🧭 North wind + winter | wind from 315°–45° AND month 12–2 AND temp < 5°C | 5 | Wind chill compound |

**pitchScore** = `clamp(15, 100, round(100 − totalPenalties))`

Minimum score is 15 (never zero — some baseline readability).

### 2.3 Pitch score tiers

| Range | Label | Color |
|---|---|---|
| ≥ 80 | Excellent | `#10b981` (green) |
| ≥ 65 | Good | `#10b981` (green) |
| ≥ 55 | Fair | `#f59e0b` (amber) |
| ≥ 45 | Fair | `#f59e0b` (amber) |
| < 45 | Poor | `#ef4444` (red) |

### 2.4 Day selector (multi-day trips)

The full Pitch panel (`PitchFullWidget`) shows a day selector when the forecast has multiple days. Clicking a day tab re-fetches the evening weather slot for that day and re-renders the entire panel (compass, score, conditions, tips). The compact widget always shows Day 1.

---

## 3. Key differences between Trip Score and Pitch Score

| Aspect | Trip Score | Pitch Score |
|---|---|---|
| Scope | Overall trip readiness | Campsite/overnight quality |
| Wind threshold | ≥ 30 km/h | > 25 km/h (more sensitive) |
| Rain threshold | ≥ 30% | > 15% (more sensitive) |
| Cold threshold | feels-like ≤ 2°C | temp < 0°C / < 5°C |
| Moon factor | None | Yes (sleep disruption) |
| Humidity factor | None | Yes (condensation) |
| Cloud factor | None | Yes (stargazing) |
| Wind gusts | None | Yes (gust penalty) |
| Wind direction | None | Yes (north + winter compound) |
| UV factor | Yes (≥ 8 → −5) | None |
| Intensity factor | Yes (high +10, low −5) | None |
| Gear weight | Yes (crew-aware penalty) | None |
| Weather source | Current conditions | Camp-time (evening slot) |

The pitch score uses different thresholds because campsite quality has different sensitivity than general trip safety. For example, 25 km/h wind is already problematic for tent stability, while the trip score doesn't penalize until 30 km/h.

---

## 4. Consumers

| Consumer | Reads from | Displays |
|---|---|---|
| Hero ring (`atHydrateHeroWeather`) | `atComputeTripScore` | Score number + color |
| Score widget (`ScoreWidget`) | `window.atComputeTripScore` | Compact card with deductions |
| Score full panel (`ScoreFullWidget`) | `window.atComputeWeatherScore` | Detailed breakdown |
| Score card (`atHydrateScoreCard`) | Recomputes inline (mirrors `atComputeTripScore`) | Deduction list with progress bars |
| Pitch widget (`PitchWidget`) | `_computePitchScore` | Pitch quality ring |
| Pitch full panel (`PitchFullWidget`) | `_computePitchScore` | Compass + score + conditions |
| Journal widget (`JournalFullWidget`) | `window.atComputeWeatherScore` | Trip score in journal entry |
| Summary widget (`SummaryFullWidget`) | `window.atComputeWeatherScore` | Score in trip summary |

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
