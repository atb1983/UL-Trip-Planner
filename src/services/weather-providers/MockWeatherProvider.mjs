/**
 * MockWeatherProvider — P6.0 PR-N — synthetic weather provider (5 scenarios).
 * =========================================================================
 *
 * Extracted from src/services/WeatherService.mjs. Generates a 120-hour
 * (5-day) hourly forecast synthetically for 5 scenarios used in dev/test
 * paths:
 *
 *   - "clear"   — baseline with passing clouds for variety
 *   - "bad"     — intermittent rain cells (4h blocks) + clearer windows
 *   - "extreme" — storm cells + brief survival windows (Thunderstorm + Snow)
 *   - "night"   — cold + clear, starts at night
 *   - "heat"    — extreme heatwave (peak around 38°C)
 *
 * Contract (see IWeatherProvider.mjs):
 *   - fetch(location, scenario) → { current, forecast } — always non-null
 *   - formatSlot(match, isRealTime) → normalized WeatherSlot
 *   - reverseGeocode(lat, lon) → "Mock City, MC"
 *
 * No external dependencies (no httpFetch / getApiKey / createTtlCache).
 * The synthetic forecast is fully deterministic given a `scenario` arg,
 * which makes it ideal for unit tests + dev environments without API keys.
 */

import { BaseWeatherProvider } from './BaseWeatherProvider.mjs';

/**
 * MockWeatherProvider — concrete IWeatherProvider implementation.
 * Generates deterministic synthetic weather data for dev/test environments.
 */
export class MockWeatherProvider extends BaseWeatherProvider {
  constructor() {
    super();
  }

  fetch(loc, scenario = "clear") {
    // Normalize scenario aliases
    let sc = String(scenario || 'clear').toLowerCase().trim();
    if (sc === 'sunny') sc = 'clear';
    else if (sc === 'rain' || sc === 'rainy' || sc === 'wet') sc = 'bad';
    else if (sc === 'freeze' || sc === 'freezing' || sc === 'snow') sc = 'cold';
    // The −10 °C rehearsal the Weather settings panel offers (user request
    // 2026-12-02: "very cold (-10º)"). `cold` stops at −7…−1 °C, which is the
    // freezing-but-survivable band; a genuine alpine night is a different
    // answer from every engine axis, so it is its own scenario.
    else if (sc === 'very cold' || sc === 'verycold' || sc === 'arctic' || sc === 'minus10') sc = 'verycold';
    else if (sc === 'wind' || sc === 'gale') sc = 'windy';
    else if (sc === 'hot' || sc === 'very hot' || sc === 'heatwave') sc = 'heat';
    else if (sc === 'storm' || sc === 'thunderstorm') sc = 'extreme';

    const isNightScenario = sc === 'night';
    const now = Math.floor(Date.now() / 1000);
    const today = new Date(now * 1000);
    today.setHours(0, 0, 0, 0);
    const todayStart = Math.floor(today.getTime() / 1000);

    const getTime = (dt) => {
      try {
        if (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.formatClock === 'function') {
          return window.TimeFormat.formatClock(dt * 1000);
        }
      } catch (_) { /* fallback */ }
      try {
        if (typeof window !== 'undefined' && window.TripTimeAdvisor &&
            typeof window.TripTimeAdvisor.TimeFormat === 'object' &&
            typeof window.TripTimeAdvisor.TimeFormat.formatClock === 'function') {
          return window.TripTimeAdvisor.TimeFormat.formatClock(dt * 1000);
        }
      } catch (_) { /* fallback */ }
      return new Date(dt * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    };

    // For Night scenario, we offset the start time to midnight (00:00 of the next day)
    const mockNow = isNightScenario ? (todayStart + (24 * 3600)) : now;

    // Adjust sunrise/sunset to be for the day of mockNow
    const mockDayStart = todayStart + (isNightScenario ? (24 * 3600) : 0);
    const mockSunrise = mockDayStart + (6 * 3600); // 6 AM
    const mockSunset = mockDayStart + (20 * 3600); // 8 PM

    const mockMoonrise = getTime(mockSunrise - (2 * 3600));
    const mockMoonset = getTime(mockSunset + (2 * 3600));

    const list = [];
    // Generate 120 hours (5 days) of hourly data to simulate a true hourly forecast API
    for (let i = 1; i <= 120; i++) {
      const dt = mockNow + (i * 3600);
      const hour = new Date(dt * 1000).getHours();

      // Default diurnal cycle simulation
      let temp = 18 + 4 * Math.sin((hour - 6) * Math.PI / 12);
      let pop = 0.0;
      let cond = "Clear";
      let windSpeed = 5 + (i % 5);
      let humidity = Math.round(60 + 10 * Math.sin(hour * Math.PI / 12));
      let clouds = 0;
      let uvi = Math.max(0, Math.round(6 * Math.sin((hour - 6) * Math.PI / 12)));

      // 1. "CLEAR" scenario: Baseline is clear with occasional light clouds
      if (sc === 'clear') {
        const cyclePos = i % 12;
        if (cyclePos >= 4 && cyclePos <= 6) {
          cond = "Clouds";
          clouds = 75; // Heavy clouds/Overcast
          pop = 0.05;
        } else if (cyclePos >= 9 && cyclePos <= 10) {
          cond = "Clouds";
          clouds = 35; // Partly Cloudy
        }
      }

      // 2. "RAINY" / "BAD" scenario: Intermittent rain cells (4h blocks) + clouds
      if (sc === 'bad') {
        const isBadCell = (Math.floor(i / 4) % 2 === 0);
        if (isBadCell) {
          temp = 8 + 2 * Math.sin((hour - 6) * Math.PI / 12);
          pop = 0.75;
          cond = "Rain";
          clouds = 95;
          windSpeed = 22 + (i % 6);
          humidity = 95;
          uvi = 1;
        } else {
          temp = 13 + 3 * Math.sin((hour - 6) * Math.PI / 12);
          pop = 0.20;
          cond = "Clouds";
          clouds = 60;
          windSpeed = 14;
          humidity = 80;
          uvi = 2;
        }
      }

      // 3. "COLD" scenario: Freezing temperatures, snow showers, wind chill
      if (sc === 'cold') {
        temp = -4 + 3 * Math.sin((hour - 6) * Math.PI / 12); // -7°C to -1°C
        pop = (i % 6 < 3) ? 0.45 : 0.10;
        cond = (pop > 0.3) ? "Snow" : "Clouds";
        clouds = 75;
        windSpeed = 22 + (i % 8);
        humidity = 85;
        uvi = 1;
      }

      // 3b. "VERY COLD" scenario: an alpine −10 °C night (−13…−7 °C), light
      //     snow and a steady wind — the band the gear engine answers with the
      //     deep-cold tier at every category.
      if (sc === 'verycold') {
        temp = -10 + 3 * Math.sin((hour - 6) * Math.PI / 12); // -13°C to -7°C
        pop = (i % 8 < 2) ? 0.35 : 0.05;
        cond = (pop > 0.2) ? "Snow" : "Clear";
        clouds = 40;
        windSpeed = 26 + (i % 10);
        humidity = 70;
        uvi = 1;
      }

      // 4. "WINDY" scenario: Strong sustained winds and gale gusts
      if (sc === 'windy') {
        temp = 15 + 3 * Math.sin((hour - 6) * Math.PI / 12);
        pop = 0.15;
        cond = "Wind";
        clouds = 55;
        windSpeed = 48 + (i % 15); // 48-63 km/h
        humidity = 60;
        uvi = 3;
      }

      // 5. "HEAT" / "VERY HOT" scenario: Extreme heatwave
      if (sc === 'heat') {
        temp = 33 + 6 * Math.sin((hour - 6) * Math.PI / 12); // 33°C to 39°C
        pop = 0.0;
        cond = "Clear";
        windSpeed = 8 + (i % 4);
        humidity = 35;
        uvi = Math.max(0, Math.round(11 * Math.sin((hour - 6) * Math.PI / 12)));
      }

      // 6. "EXTREME" / "STORM" scenario: Severe thunderstorm & survival storm cells
      if (sc === 'extreme') {
        const isExtremeCell = (Math.floor(i / 3) % 2 === 0);
        if (isExtremeCell) {
          temp = 4 + 2 * Math.sin((hour - 6) * Math.PI / 12);
          pop = 1.0;
          cond = "Thunderstorm";
          clouds = 100;
          windSpeed = 68 + (i % 20); // 68-88 km/h storm force
          humidity = 100;
          uvi = 0;
        } else {
          temp = 8 + 3 * Math.sin((hour - 6) * Math.PI / 12);
          pop = 0.4;
          cond = "Rain";
          clouds = 80;
          windSpeed = 32;
          humidity = 90;
          uvi = 1;
        }
      }

      // "NIGHT" scenario: Cold and clear, starts at night
      if (sc === 'night') {
        temp = 6 + 2 * Math.sin((hour - 6) * Math.PI / 12);
        pop = 0.0;
        cond = "Clear";
        windSpeed = 10;
        uvi = 0;
      }

      list.push({
        dt: dt,
        main: {
          temp: Math.round(temp),
          feels_like: Math.round(temp - (windSpeed * 0.2)),
          humidity: humidity
        },
        weather: [{ main: cond }],
        clouds: { all: clouds },
        pop: pop,
        uvi: uvi,
        // Deterministic wind direction (user request: demo data must be a
        // single reproducible source of truth — no Math.random anywhere so
        // every widget sees byte-identical conditions for a scenario).
        wind: { speed: windSpeed, deg: (i * 37) % 360 }
      });
    }

    const isHeat = sc === 'heat';
    const isBad = sc === 'bad';
    const isCold = sc === 'cold';
    const isWindy = sc === 'windy';
    const isExtreme = sc === 'extreme';
    const isNight = sc === 'night';
    const currentTemp = isHeat ? 36 : (isExtreme ? -8 : (isBad ? 9 : (isCold ? -3 : (isWindy ? 16 : (isNight ? 5 : 20)))));
    const currentWind = isWindy ? 52 : (isExtreme ? 72 : (isCold ? 24 : (isBad ? 22 : 5)));
    const currentCond = isNight ? "Clear" : (isBad ? "Rain" : (isCold ? "Snow" : (isExtreme ? "Thunderstorm" : "Clear")));

    return {
      current: {
        main: {
          temp: currentTemp,
          feels_like: Math.round(currentTemp - (currentWind * 0.2)),
          humidity: isHeat ? 35 : (isBad ? 92 : (isExtreme ? 100 : (isCold ? 85 : 55)))
        },
        coord: { lat: 40.41, lon: -3.70 },
        id: 9999,
        name: "Mock City",
        sys: { sunrise: mockSunrise, sunset: mockSunset },
        moonrise: mockMoonrise, moonset: mockMoonset,
        weather: [{ main: currentCond }],
        clouds: { all: (isBad || isExtreme) ? 100 : (isCold ? 80 : 15) },
        dt: mockNow,
        uvi: (isNight || isBad || isExtreme || isCold) ? 0 : (isHeat ? 10 : 4),
        wind: { speed: currentWind, deg: 214 }
      },
      forecast: {
        list: list,
        city: { timezone: 0, sunrise: mockSunrise, sunset: mockSunset }
      },
      // Ensure moonrise/moonset are also in the top-level data for _normalize
      moonrise: mockMoonrise,
      moonset: mockMoonset,
      sys: { sunrise: mockSunrise, sunset: mockSunset }, // For _normalize to pick up
      moonPhase: 0.5
    };
  }

  formatSlot(match, isRealTime = false) {
    // Defensive Default Object to prevent "undefined" errors
    const defaultSlot = {
      dt: Math.floor(Date.now() / 1000),
      main: { temp: 0, feels_like: 0, humidity: 0 },
      wind: { speed: 0, gust: 0 },
      weather: [{ main: "Stable" }],
      pop: 0,
      uvi: 0
    };
    const data = match || defaultSlot;

    const tempVal = Math.round(data.main?.temp ?? 0);
    const feel = Math.round(data.main?.feels_like ?? tempVal);
    const speed = Math.round((data.wind?.speed ?? 0));
    const gust = Math.round((data.wind?.gust ?? 0));
    const slot = {
      dt: data.dt,
      temp: tempVal,
      feel: feel + "°C",
      wind: speed,
      windDeg: data.wind?.deg ?? 0,
      gust: gust,
      rain: isRealTime ? 0 : Math.round((data.pop || 0) * 100),
      // No amount is measured anywhere in the synthetic payload, so none is
      // claimed: the probability above is all this provider can honestly
      // state, and the consumers fall back to it (null ≠ 0 mm).
      precipMm: null,
      snowMm: null,
      visibility: null,
      clouds: (data.clouds?.all ?? 0),
      uvi: data.uvi || 0,
      humidity: data.main?.humidity ?? 0,
      condition: data.weather?.[0]?.main || "Stable",
      thermalIcon: tempVal > 30 ? "🔥" : (tempVal < 5 ? "🧊" : "🌡️")
    };
    return slot;
  }

  reverseGeocode(lat, lon) { return "Mock City, MC"; }
}

if (typeof globalThis !== 'undefined') {
  globalThis.MockWeatherProvider = MockWeatherProvider;
}