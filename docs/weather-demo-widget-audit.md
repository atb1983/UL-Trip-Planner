# Weather Demo Mode — Widget Consistency Audit

**Status:** Current-state audit + documented pattern for unified demo weather across all weather-consuming widgets.

---

## 1. The Problem

When the weather API key is not configured, the app enters **demo mode**. A random weather scenario should be selected (`clear`, `bad`, `cold`, `windy`, `heat`, `extreme`, `night`) and **every widget** should display the same unified mock weather conditions.

**Observed behavior:** The Forecast widget always shows the same hardcoded demo forecast (`☁️ TodayCloudy🌧️ 18% rain chance, 19° / 22° / 14°`) regardless of which scenario was randomly selected. Other widgets (Weather Timeline, Score, Insights, etc.) correctly show the unified scenario.

---

## 2. Root Cause

The Forecast widget has **three independent code paths** that can produce demo weather, and only one of them respects the unified `WeatherDemoState` scenario:

### Path 1: `_buildDemoWeather()` — SHOULD work, DOESN'T

**File:** `src/views/widgets/ForecastWidget.mjs:506`

This function tries to call `window.__tdWeatherService.getWeatherData()` with the current `WeatherDemoState` scenario. **However**, it passes `weatherMode = 'live'` instead of `'mock'`:

```js
var w = ws.getWeatherData(origin || 'Mock City', false, 'live');  // ← BUG: 'live' mode
```

When `weatherMode = 'live'` and the `OpenWeatherMapProvider` is disabled (no API key), the provider returns `null`. The code then falls through to the hardcoded fallback.

**The fix:** Pass `weatherMode = 'mock'` and explicitly pass the scenario from `WeatherDemoState.getDemoScenario()`:

```js
var w = ws.getWeatherData(locKey, true, 'mock', 'day', 0, 'gt18', scenario);
```

### Path 2: Hardcoded fallback — ALWAYS produces the same data

**File:** `src/views/widgets/ForecastWidget.mjs:535-559`

When `_buildDemoWeather()` fails (Path 1 fails), it falls back to a hardcoded 5-day forecast using `DEMO_DAYS` constants. This produces the **exact same** `☁️ TodayCloudy🌧️ 18% rain chance, 19° / 22° / 14°` every time, regardless of the selected scenario.

### Path 3: WidgetsPanel preview inject — overrides `__tdWeatherService`

**File:** `src/components/WidgetsPanel.html:2061-2070`

When the Forecast widget is rendered in the **widget preview modal** (the "Add Widget" dialog), `WidgetsPanel.html` injects a dummy `__tdWeatherService` that returns static `{ temp: 22, wind: 12, rain: 5, ... }` data. This bypasses the real weather service entirely.

---

## 3. The Fix

### 3.1 ForecastWidget `_buildDemoWeather()`

**File:** `src/views/widgets/ForecastWidget.mjs`

Changed the weather service call from:
```js
var w = ws.getWeatherData(origin || 'Mock City', false, 'live');
```

To:
```js
var scenario = 'clear';
try {
  if (typeof window !== 'undefined' && window.WeatherDemoState &&
      typeof window.WeatherDemoState.getDemoScenario === 'function') {
    scenario = window.WeatherDemoState.getDemoScenario(locKey);
  }
} catch (_) {}
console.warn('[DEMO MODE] ForecastWidget _buildDemoWeather scenario:', scenario);
var w = ws.getWeatherData(locKey, true, 'mock', 'day', 0, 'gt18', scenario);
```

Key changes:
1. **`weatherMode = 'mock'`** — forces the `MockWeatherProvider` path
2. **`forceRefresh = true`** — bypasses any stale cache
3. **Explicit scenario from `WeatherDemoState`** — ensures unified scenario
4. **Console logging** — shows which scenario is being used

### 3.2 Dashboard controller `process()`

**File:** `src/controllers/DashboardController.html:1148-1166`

Changed the `mockScenario` variable from reading the DOM hidden input (which defaults to `'clear'`) to reading from `WeatherDemoState` in demo mode:

```js
var mockScenario = 'clear';
try {
  if (typeof window !== 'undefined' && window.WeatherDemoState &&
      typeof window.WeatherDemoState.isWeatherDemo === 'function' &&
      window.WeatherDemoState.isWeatherDemo() &&
      typeof window.WeatherDemoState.getDemoScenario === 'function') {
    mockScenario = window.WeatherDemoState.getDemoScenario('');
  } else {
    mockScenario = document.getElementById('mock-scenario-in')?.value || 'clear';
  }
} catch (_) {
  mockScenario = document.getElementById('mock-scenario-in')?.value || 'clear';
}
```

### 3.3 Dashboard restoration block

**File:** `src/controllers/DashboardController.html:537-554`

Changed the `last_mission_params` restoration to NOT overwrite the current `WeatherDemoState` scenario with a stale persisted value:

```js
// In demo mode: sync the UI to the current WeatherDemoState scenario
// without changing the scenario itself.
var currentScenario = window.WeatherDemoState.getDemoScenario('');
if (currentScenario && typeof window.globalSetMockScenario === 'function') {
  window.globalSetMockScenario(currentScenario);
}
```

---

## 4. Widgets That Already Work Correctly

These widgets already consume `__tdWeatherService.getWeatherData()` directly and correctly fall back to `WeatherDemoState` when the API key is missing:

| Widget | File | Status |
|---|---|---|
| Weather Timeline | `src/views/widgets/WeatherTimelineWidget.mjs` | ✅ Correct |
| Weather Timeline Full | `src/views/widgets/WeatherTimelineFullWidget.mjs` | ✅ Correct |
| Insights | `src/views/widgets/InsightsWidget.mjs` | ✅ Correct |
| Insights Full | `src/views/widgets/InsightsFullWidget.mjs` | ✅ Correct |
| Score | `src/views/widgets/ScoreWidget.mjs` | ✅ Correct |
| Score Full | `src/views/widgets/ScoreFullWidget.mjs` | ✅ Correct |
| Pitch | `src/views/widgets/PitchWidget.mjs` | ✅ Correct |
| Pitch Full | `src/views/widgets/PitchFullWidget.mjs` | ✅ Correct |
| Today Weather Full | `src/views/widgets/TodayWeatherFullWidget.mjs` | ✅ Correct |
| Alpine Conditions | `src/views/widgets/AlpineConditionsWidget.mjs` | ✅ Correct |
| Active Trip Full | `src/views/widgets/ActiveTripFullWidget.mjs` | ✅ Correct |
| Gear Pack Core | `src/views/widgets/GearPackCore.mjs` | ✅ Correct |
| Hydration Tracker (full) | `src/views/widgets/HydrationTrackerFullWidget.mjs` | ✅ Correct |
| Hydration Tracker (compact) | `src/views/widgets/HydrationTrackerWidget.mjs` | ✅ Correct |

---

## 5. Widgets That Need Auditing

These widgets have their own demo fallback logic that may bypass the unified `WeatherDemoState` path:

| Widget | File | Issue |
|---|---|---|
| **Forecast** | `src/views/widgets/ForecastWidget.mjs` | ⚠️ Fixed — now uses `WeatherDemoState` scenario + `weatherMode='mock'` |
| **Forecast Full** | `src/views/widgets/ForecastFullWidget.mjs` | ⚠️ Imports `_buildDemoWeather` from ForecastWidget — inherits the fix |
| **Briefing Panel** | `src/panels/BriefingPanel.mjs` | ✅ Fixed — now delegates to `WeatherDemoState.getDemoWeatherData()` |
| **Plan Panel** | `src/panels/PlanPanel.mjs` | ✅ Fixed — now delegates to `WeatherDemoState.getDemoWeatherData()` |
| **Active Trip View** | `src/views/ActiveTripView.mjs` | ✅ Fixed — `atDeriveTemp()` now uses `WeatherDemoState` |

---

## 6. The Pattern: How to Correctly Consume Demo Weather

Any widget that needs demo weather data should follow this pattern:

```js
// 1. Check if we're in demo mode
var isDemo = false;
try {
  if (typeof window !== 'undefined' && window.WeatherDemoState &&
      typeof window.WeatherDemoState.isWeatherDemo === 'function') {
    isDemo = window.WeatherDemoState.isWeatherDemo();
  }
} catch (_) {}

// 2. If demo mode, get the unified scenario
var scenario = 'clear';
if (isDemo) {
  try {
    if (typeof window !== 'undefined' && window.WeatherDemoState &&
        typeof window.WeatherDemoState.getDemoScenario === 'function') {
      scenario = window.WeatherDemoState.getDemoScenario(locationKey);
    }
  } catch (_) {}
}

// 3. Fetch weather data through the unified service
var weatherData = null;
try {
  if (typeof window !== 'undefined' && window.__tdWeatherService &&
      typeof window.__tdWeatherService.getWeatherData === 'function') {
    // PASS weatherMode='mock' AND the scenario explicitly
    weatherData = window.__tdWeatherService.getWeatherData(
      locationKey,
      true,           // forceRefresh — bypass stale cache
      'mock',         // weatherMode — forces MockWeatherProvider
      'day',          // duration
      0,              // startIdx
      'gt18',         // manualTemp
      scenario        // mockScenario — the unified scenario
    );
  }
} catch (_) {}

// 4. Use the data, or fall back to a hardcoded default ONLY as last resort
if (weatherData && weatherData.days && weatherData.days.length > 0) {
  // Render with weatherData
} else {
  console.warn('[DEMO MODE] <WidgetName>: falling back to hardcoded demo');
  // Render with hardcoded fallback (but log it!)
}
```

---

## 7. Anti-Patterns to Avoid

### ❌ DON'T: Pass `weatherMode = 'live'` when you want mock data

```js
// BAD — this will try the real API first, then fall through to hardcoded
ws.getWeatherData(loc, false, 'live');
```

### ❌ DON'T: Read scenario from DOM hidden inputs

```js
// BAD — the DOM input defaults to 'clear' and may be stale
const scenario = document.getElementById('mock-scenario-in')?.value || 'clear';
```

### ❌ DON'T: Use hardcoded fallback without logging

```js
// BAD — silently returns the same data every time, no way to debug
return { current: { temp: 19, condition: 'Partly cloudy' }, days: DEMO_DAYS, demo: true };
```

### ❌ DON'T: Inject dummy `__tdWeatherService` in preview modals

```js
// BAD — preview mode bypasses the real weather service entirely
window.__tdWeatherService = {
  getWeatherData: function () {
    return { temp: 22, wind: 12, rain: 5, ... }; // always the same
  }
};
```

---

## 8. Debugging Demo Mode Issues

When a widget shows the wrong demo weather, check these in order:

1. **Console logs:** Look for `[DEMO MODE]` prefixed logs from the widget
2. **Scenario selection:** Verify `WeatherDemoState.getDemoScenario()` returns the expected scenario
3. **Weather service call:** Verify `__tdWeatherService.getWeatherData()` is called with `weatherMode = 'mock'` and the correct scenario
4. **Cache invalidation:** Verify `WeatherDemoState.setDemoScenario()` calls `WeatherInteractor.clearCache()`
5. **Dashboard restoration:** Verify `globalConfirmStartFreshTrip()` doesn't overwrite the scenario with `'clear'`

### Key console logs to watch:

```
[DEMO MODE] No scenario chosen on load — picking random
[DEMO MODE] Random scenario picked: windy 16°C, wind 52 km/h, rain 15%, UV 3, Wind — 🚩 Wind hazard
[DEMO MODE] Scenario set: windy 16°C, wind 52 km/h, rain 15%, UV 3, Wind — 🚩 Wind hazard
[DEMO MODE] ForecastWidget mount: homeLocation= Mock City props.weather= false
[DEMO MODE] ForecastWidget mount: demoReason= api-key
[DEMO MODE] ForecastWidget _buildDemoWeather scenario: windy
[DEMO MODE] ForecastWidget _buildDemoWeather: getWeatherData returned 5 days
```

If you see `using HARDCODED fallback` in the ForecastWidget logs, it means the weather service call failed and the widget is showing static data.

---

## 9. Current State (after fixes)

| Scenario | Expected behavior |
|---|---|
| App loads in demo mode | Random scenario picked, all widgets show same conditions |
| User clicks Reset in trip designer | New random scenario, all widgets update |
| User clicks Create Trip from dashboard | New random scenario, all widgets update |
| User selects specific scenario in onboarding | All widgets show that scenario |
| User adds API key | Live weather replaces demo, demo badge disappears |

---

## 10. Related Files

| File | Role |
|---|---|
| `src/services/WeatherDemoState.mjs` | Single source of truth for demo mode + scenario |
| `src/services/WeatherService.mjs` | Weather service singleton + bootstrap |
| `src/services/weather-providers/MockWeatherProvider.mjs` | Generates deterministic mock weather per scenario |
| `src/views/widgets/ForecastWidget.mjs` | Dashboard forecast widget (was broken, now fixed) |
| `src/controllers/DashboardController.html` | Dashboard load + new-trip flow |
| `src/views/TripDesignerView.mjs` | Trip designer Reset flow |
| `docs/weather-demo-architecture.md` | Full weather demo architecture audit |
