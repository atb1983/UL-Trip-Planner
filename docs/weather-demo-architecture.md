# Weather Demo / Mock Architecture

**Status:** Current-state audit — identifies the unified source of truth and the remaining drift points where different surfaces show different "demo" weather when no API key is configured.

---

## 1. The unified source of truth

`src/services/WeatherDemoState.mjs` is the single source of truth for weather demo mode. It owns:

| Concern | API |
|---|---|
| Is the weather plugin in demo mode? | `WeatherDemoState.isWeatherDemo()` → reads `PluginKeyAvailability.computeStatus('weather')` |
| Which demo scenario is active? | `WeatherDemoState.getDemoScenario(locKey)` → canonical `td_demo_weather_scenario` localStorage key, legacy `mock_scenario` fallback, then deterministic per-location hash |
| Raw mock weather data | `WeatherDemoState.getDemoWeatherData(locKey, scenario)` → delegates to `MockWeatherProvider.fetch()` |
| Mock provider instance | `WeatherDemoState.getMockProvider()` → singleton `MockWeatherProvider` |

`MockWeatherProvider` ( `src/services/weather-providers/MockWeatherProvider.mjs` ) generates a deterministic 120-hour (5-day) hourly forecast for 7 scenarios:

| Scenario key | Label | Icon | Characteristics |
|---|---|---|---|
| `clear` | Clear | ☀️ | Baseline with passing clouds |
| `bad` | Rainy | 🚨 | Intermittent rain cells (4h blocks) |
| `cold` | Cold/Snow | ❄️ | Freezing temps, snow showers |
| `windy` | Windy | 💨 | Strong sustained winds (48–63 km/h) |
| `heat` | Heatwave | 🔥 | Extreme heat (38°C peak) |
| `extreme` | Storm | ⛈️ | Severe thunderstorm & survival windows |
| `night` | Night | 🌙 | Cold + clear, starts at night |

---

## 2. The correct data path (singleton)

`src/services/WeatherService.mjs` initializes the singleton at module load:

```js
if (!globalThis.__tdWeatherService) {
  globalThis.__tdWeatherService = WeatherInteractor;
}
```

`WeatherInteractor.getWeatherData()` (the path `window.__tdWeatherService` uses) handles the demo fallback correctly:

1. For `weatherMode === 'live'`, it gets an `OpenWeatherMapProvider`.
2. If `provider.disabled` is true (no API key), it falls back to:
   - `WeatherDemoState.getMockProvider()` — the same `MockWeatherProvider` instance
   - `WeatherDemoState.getDemoScenario(locKey)` — the unified scenario for that location
3. Sets `data.isDemo = true` and `data.demoScenario = <resolved scenario>`.

Every consumer that uses `window.__tdWeatherService.getWeatherData()` gets the **same unified scenario** for the same location, and the data is correctly flagged as demo.

### Correct consumers (use the singleton)

These files call `window.__tdWeatherService.getWeatherData()` directly or via the fallback chain and receive unified demo data:

- `src/views/ActiveTripView.mjs` — `atComputeTripScore`, `atHydrateHeroWeather`, `atHydrateWeatherFocusCard`
- `src/views/widgets/InsightsWidget.mjs` — `fetchWeatherData`
- `src/views/widgets/WeatherTimelineWidget.mjs` — `_resolveMultiDayData`
- `src/views/widgets/ForecastWidget.mjs` — data fetch
- `src/views/widgets/TodayWeatherFullWidget.mjs` — data fetch
- `src/views/widgets/PitchWidget.mjs` — data fetch
- `src/views/widgets/ScoreFullWidget.mjs` — `fetchWeatherData`
- `src/panels/BriefingPanel.mjs` — `_brGetWeather`
- `src/panels/PlanPanel.mjs` — weather fetch
- `src/services/JournalService.mjs` — weather fetch
- `src/services/HydrationScenario.mjs` — weather fetch

---

## 3. The broken DI path (bypasses the unified scenario)

`src/services/WeatherService.mjs` also exports a DI class `WeatherService` (line 453) that accepts an injected provider. Many widgets have this fallback chain:

```js
window.__tdWeatherService || window.WeatherInteractor || new WeatherService(new MockWeatherProvider())
```

In production, `__tdWeatherService` is always defined, so this fallback is never reached. **But the DI class itself has a bug** that would cause drift if it ever IS reached:

```js
// WeatherService.getWeatherData() line 488
if (this._provider.disabled || weatherMode === 'mock') {
  mockScenario = WeatherDemoState.getDemoScenario(locKey);
}
```

`MockWeatherProvider` does **not** have a `disabled` getter (unlike `OpenWeatherMapProvider`). So when `new WeatherService(new MockWeatherProvider())` is created:

- `this._provider.disabled` → `undefined` (falsy)
- `weatherMode` defaults to `'live'`
- The demo fallback is **NOT triggered**
- `mockScenario` stays at the default `'clear'`
- `data.isDemo` → `false` (line 504)
- The returned data has `isDemo: false` and `demoScenario: 'clear'`

This means the DI path with an explicit `MockWeatherProvider` produces **non-demo-flagged data with a hardcoded `'clear'` scenario**, completely bypassing `WeatherDemoState`.

### Impact

In production today, this path is not exercised because `__tdWeatherService` is always present. The bug is latent but would surface in:
- Tests that create `new WeatherService(new MockWeatherProvider())` directly
- Any future environment where the singleton isn't initialized
- Any future widget that explicitly instantiates the DI class with a mock provider and passes `weatherMode = 'live'`

---

## 4. Hardcoded demo weather in panels (complete divergence from MockWeatherProvider)

Two panels bypass `WeatherDemoState` and `MockWeatherProvider` entirely with hardcoded intensity-based demo values:

### BriefingPanel.mjs (lines 430–434)

```js
if (maxTemp === '--' && isDemo && draft) {
  var intensity = draft.intensity || 'mod';
  if (intensity === 'low')      { maxTemp = '18°C'; minTemp = '6°C';  condition = 'Partly cloudy (Demo)'; feelsLike = '14°C'; windSpd = '32 km/h'; }
  else if (intensity === 'high') { maxTemp = '10°C'; minTemp = '-2°C'; condition = 'Cloudy (Demo)';      feelsLike = '3°C';  windSpd = '45 km/h'; }
  else                           { maxTemp = '15°C'; minTemp = '4°C';  condition = 'Partly cloudy (Demo)'; feelsLike = '12°C'; windSpd = '28 km/h'; }
}
```

### PlanPanel.mjs (lines 272–277)

```js
if (maxTemp === '--' && draft) {
  var intensity = draft.intensity || 'mod';
  if (intensity === 'low')      { maxTemp = '18°C'; minTemp = '6°C';  condition = 'Partly cloudy'; feelsLike = '14°C'; windSpd = '32 km/h'; }
  else if (intensity === 'high') { maxTemp = '10°C'; minTemp = '-2°C'; condition = 'Cloudy';      feelsLike = '3°C';  windSpd = '45 km/h'; }
  else                           { maxTemp = '15°C'; minTemp = '4°C';  condition = 'Partly cloudy'; feelsLike = '12°C'; windSpd = '28 km/h'; }
}
```

### ActiveTripView.mjs `atDeriveTemp` (lines 1001–1005)

```js
function atDeriveTemp(intensity) {
  if (intensity === 'low') return 21;
  if (intensity === 'high') return 10;
  return 15; // mod or unset
}
```

**These three hardcoded sets do not match any `MockWeatherProvider` scenario:**
- `MockWeatherProvider.clear` → current temp ~20°C, feels_like ~16°C
- `MockWeatherProvider.bad` → current temp ~9°C, rain, wind ~22 km/h
- `MockWeatherProvider.cold` → current temp ~-3°C, snow
- etc.

The BriefingPanel/PlanPanel values are intensity-based heuristics, not scenario-driven. The `atDeriveTemp` values (21/10/15) are yet a third set that doesn't match either the panels or the mock provider.

---

## 5. Demo-mode detection: three patterns still in use

| Pattern | Where used | Correct? |
|---|---|---|
| `WeatherDemoState.isWeatherDemo()` | `WeatherTimelineWidget`, `AlpineConditionsWidget`, `ForecastWidget`, `ScoreFullWidget`, `InsightsWidget`, `ActiveTripFullWidget`, `BriefingPanel`, `PlanPanel` | ✅ Yes — delegates to PKA |
| `PluginKeyAvailability.computeStatus('weather')` inline | `ActiveTripView.atIsWeatherDemo()`, `savedLocationView.js`, `TripCommonCard.html`, `GearPackWidget`, `GearPackCore` | ✅ Yes — same logic |
| Legacy `td_demo_mode` localStorage flag | `BriefingPanel.mjs` line 428 | ⚠️ Legacy fallback — should be removed once `WeatherDemoState` is the only path |

All three produce the same boolean result in practice, but the legacy `td_demo_mode` key is a broader sandbox flag that is not weather-specific.

---

## 6. Summary of drift points

| Surface | Data source when no API key | Scenario | `isDemo` flag | Consistent with MockWeatherProvider? |
|---|---|---|---|---|
| **Weather widgets** (Timeline, Forecast, Today, Score, Pitch, Insights) | `__tdWeatherService` → `WeatherDemoState` fallback | Unified hash-based scenario | ✅ `true` | ✅ Yes |
| **ActiveTrip hero / score** | `__tdWeatherService` → `WeatherDemoState` fallback | Unified hash-based scenario | ✅ `true` | ✅ Yes |
| **BriefingPanel** | `__tdWeatherService` first, then **hardcoded intensity values** | Intensity heuristic (low/mod/high) | ✅ `true` | ❌ No — different values, no scenario |
| **PlanPanel** | `__tdWeatherService` first, then **hardcoded intensity values** | Intensity heuristic (low/mod/high) | ✅ `true` | ❌ No — different values, no scenario |
| **ActiveTrip fallback temp** (`atDeriveTemp`) | Only used when NO live data at all | Intensity heuristic (21/10/15) | N/A (no badge) | ❌ No — third distinct set |
| **DI `WeatherService` with explicit `MockWeatherProvider`** | `MockWeatherProvider.fetch()` directly | Default `'clear'` | ❌ `false` | ⚠️ Partial — same provider, wrong scenario flag |

---

## 7. Recommended fix

The lightweight fix is to eliminate the three hardcoded demo sets and make every surface consume the unified `WeatherDemoState` path:

1. **BriefingPanel.mjs / PlanPanel.mjs** — Replace the hardcoded `intensity` fallback with a call to `WeatherDemoState.getDemoWeatherData()` (or simply use the already-fetched `__tdWeatherService` data if available).

2. **ActiveTripView.mjs `atDeriveTemp`** — Remove or redirect to `WeatherDemoState`. The function is only used as a last-resort fallback when `__tdWeatherService` returns nothing; in that case it should return a value from the unified mock data, not an unrelated intensity heuristic.

3. **`WeatherService` DI class** — Add a `disabled = true` fallback when the injected provider is a `MockWeatherProvider`, OR require callers to pass `weatherMode = 'mock'` when they inject a mock provider. This prevents the latent `isDemo: false` / `demoScenario: 'clear'` drift.

4. **Consolidate demo detection** — Keep `WeatherDemoState.isWeatherDemo()` as the single call site. Remove the inline `PluginKeyAvailability.computeStatus('weather')` duplicates and the legacy `td_demo_mode` fallback once all callers have migrated.

---

## 8. Current consumer map

| Consumer | Weather data path | Demo detection | Demo data source |
|---|---|---|---|
| `ActiveTripView` | `__tdWeatherService.getWeatherData()` | `WeatherDemoState.isWeatherDemo()` | Unified via `WeatherDemoState` |
| `InsightsWidget` | `__tdWeatherService` fallback chain | `WeatherDemoState.isWeatherDemo()` | Unified via `__tdWeatherService` |
| `WeatherTimelineWidget` | `__tdWeatherService` fallback chain | `_isDemoMode()` → `WeatherDemoState` | Unified via `__tdWeatherService` |
| `ForecastWidget` | `__tdWeatherService` fallback chain | `WeatherDemoState.isWeatherDemo()` | Unified via `__tdWeatherService` |
| `TodayWeatherFullWidget` | `__tdWeatherService` fallback chain | (uses widget-level `_isDemo`) | Unified via `__tdWeatherService` |
| `PitchWidget` | `__tdWeatherService` fallback chain | `WeatherDemoState.isWeatherDemo()` | Unified via `__tdWeatherService` |
| `ScoreFullWidget` | `__tdWeatherService` fallback chain | `WeatherDemoState.isWeatherDemo()` | Unified via `__tdWeatherService` |
| `BriefingPanel` | `__tdWeatherService.getWeatherData()` | `WeatherDemoState.isWeatherDemo()` | **Hardcoded intensity fallback** ❌ |
| `PlanPanel` | `__tdWeatherService` fallback chain | (no explicit check) | **Hardcoded intensity fallback** ❌ |
| `JournalService` | `__tdWeatherService.getWeatherData()` | (inherits `isDemo` from data) | Unified via `__tdWeatherService` |
| `HydrationScenario` | `__tdWeatherService.getWeatherData()` | (inherits `isDemo` from data) | Unified via `__tdWeatherService` |
| `ActiveTripFullWidget` | Uses data from `ActiveTripView` | `WeatherDemoState.isWeatherDemo()` | Unified via parent |
| `GearPackWidget` | Uses `lastApiResult.weather` | `PKA.computeStatus('weather')` | Inherited from upstream |
| `GearPackCore` | Uses `lastApiResult.weather` | `PKA.computeStatus('weather')` | Inherited from upstream |
| `ScoreWidget` | Uses `atComputeWeatherScore` | (inherits from ActiveTripView) | Unified via ActiveTripView |
| `AlpineConditionsWidget` | `__tdWeatherService` fallback chain | `_isDemoMode()` → `WeatherDemoState` | Unified via `__tdWeatherService` |

---

## 9. How to enable a unified random demo scenario

**Yes, this is already possible** — `WeatherDemoState` was designed for exactly this. The canonical localStorage key `td_demo_weather_scenario` acts as a global override: when set to a valid scenario key, **every** call to `WeatherDemoState.getDemoScenario(locKey)` returns that same scenario for every location. That means every widget that consumes `__tdWeatherService.getWeatherData()` will see the identical mock conditions.

### 9.1 The mechanism (already in place)

```
WeatherDemoState.getDemoScenario(locKey)
  ├─ 1. Read localStorage['td_demo_weather_scenario']
  │     ↓ if valid scenario key → return it (GLOBAL OVERRIDE)
  ├─ 2. Read localStorage['mock_scenario'] (legacy)
  │     ↓ if valid scenario key → return it (GLOBAL OVERRIDE)
  ├─ 3. Deterministic hash of locKey → VALID_KEYS[hash % 7]
  │     ↓ per-location deterministic scenario
  └─ 4. 'clear' (final fallback)
```

When `td_demo_weather_scenario` is set (e.g., `'windy'`), **all** locations resolve to `'windy'`. The `MockWeatherProvider.fetch()` call receives `'windy'` and generates the same 120-hour forecast for every location. All widgets display the same unified scenario.

### 9.2 What needs to be fixed first

Before a random unified scenario would actually be visible everywhere, three hardcoded fallbacks must be eliminated (they bypass the unified path entirely):

| File | Issue | Required fix |
|---|---|---|
| `src/panels/BriefingPanel.mjs` lines 430–434 | Hardcoded intensity temps (18°C/6°C etc.) when `__tdWeatherService` returns nothing | Delegate to `WeatherDemoState.getDemoWeatherData()` instead |
| `src/panels/PlanPanel.mjs` lines 272–277 | Same hardcoded intensity temps | Same fix |
| `src/views/ActiveTripView.mjs` `atDeriveTemp()` lines 1001–1005 | Returns 21/10/15°C as last-resort fallback | Delegate to `WeatherDemoState` or remove (the singleton should always return data) |
| `src/services/WeatherService.mjs` `WeatherService` DI class line 488 | `MockWeatherProvider` lacks `disabled` getter, so `data.isDemo` stays `false` and scenario stays `'clear'` | Add `disabled = true` when injected provider is `MockWeatherProvider`, or require `weatherMode = 'mock'` from callers |

### 9.3 Implementation: random unified scenario on demo-mode activation

The feature requires one new method and one trigger call:

#### Step 1 — Add `WeatherDemoState.setRandomDemoScenario()`

Add to `src/services/WeatherDemoState.mjs`:

```js
/**
 * Pick a random demo scenario and persist it as the global override.
 * All surfaces that consume WeatherDemoState will now show the same
 * unified scenario until the user picks a specific one or resets.
 */
setRandomDemoScenario() {
  const keys = VALID_KEYS.filter(function (k) { return k !== 'clear'; });
  const pick = keys[Math.floor(Math.random() * keys.length)];
  return this.setDemoScenario(pick);
},
```

This writes to `td_demo_weather_scenario`, which is the highest-priority key in `getDemoScenario()`.

#### Step 2 — Trigger when demo mode activates

The natural trigger points are:

| Trigger | Location | Current behavior |
|---|---|---|
| Weather API key missing / plugin toggled to demo | `PluginKeyAvailability.computeStatus('weather')` returns `available: false` | `WeatherDemoState.isWeatherDemo()` flips to `true`, but no scenario is explicitly set — surfaces use the per-location hash |
| User explicitly enables demo mode in Preferences | `PreferencesPanel.html` weather plugin row | Same — `isDemo` flips but scenario stays per-location |
| Onboarding "Scenario Mocking" plugin toggle | `Step_Environment.html` | Calls `globalSetMockScenario()` which writes `mock_scenario` localStorage |

**Recommended trigger:** hook into the same place where `WeatherDemoState.isWeatherDemo()` transitions from `false` to `true`. The cleanest approach is a `MutationObserver`-style gate or a single init call in the weather-service bootstrap:

```js
// In WeatherService.mjs or WeatherDemoState.mjs init:
if (this.isWeatherDemo() && !WeatherDemoState.getDemoScenario('')) {
  WeatherDemoState.setRandomDemoScenario();
}
```

This fires once when demo mode is first detected and no explicit scenario has been chosen yet.

#### Step 3 — Surface the scenario picker (optional UX)

The existing `DEMO_SCENARIOS` catalog is already exposed via `WeatherDemoState.getScenarioCatalog()`. Any widget can render a selector:

```js
var scenarios = WeatherDemoState.getScenarioCatalog();
// scenarios = [
//   { key: 'clear', label: 'Clear', icon: '☀️', desc: 'Baseline with passing clouds' },
//   { key: 'bad', label: 'Rainy', icon: '🚨', desc: 'Intermittent rain cells' },
//   ...
// ]
```

The `setDemoScenario(key)` method persists the choice. A "🎲 Random" button would call `setRandomDemoScenario()`.

### 9.4 What the user sees

After the fix, when demo mode is enabled with no prior scenario choice:

1. A random scenario (e.g., `'windy'`) is written to `td_demo_weather_scenario`
2. Every widget that calls `__tdWeatherService.getWeatherData()` receives the **same** windy forecast
3. All demo badges (`plugin-demo-badge`) show consistently
4. The BriefingPanel, PlanPanel, and ActiveTrip hero all show the same temps/wind/conditions
5. If the user opens a scenario picker and selects `'heat'`, all surfaces instantly switch to the same heatwave data

### 9.5 Current trigger points in the codebase

| File | Line | What it does |
|---|---|---|
| `src/controllers/NavigationController.html` | 888–889 | Calls `WeatherDemoState.setDemoScenario(val)` when user picks a scenario from the mock dropdown |
| `src/onboarding/Step_Environment.html` | 33–42 | Has `#mock-scenario-in` input + `#mock-scenario-opts` grid for scenario selection |
| `src/controllers/DashboardController.html` | 1122 | Reads `mock-scenario-in` value and passes it as `mockScenario` to `getGearData` RPC |
| `src/shell/chrome/ChromeMounts.mjs` | 535 | Reads `mock_scenario` localStorage for dashboard chrome banners |
| `src/services/WeatherDemoState.mjs` | 173–177 | `setDemoScenario(scenario)` — the write method |
| `src/services/WeatherDemoState.mjs` | 148–164 | `getDemoScenario(locKey)` — the read method with global override |

The `NavigationController.html` and `Step_Environment.html` already provide UI for scenario selection. The missing piece is the **auto-random-on-activation** behavior and the three hardcoded fallback fixes.
