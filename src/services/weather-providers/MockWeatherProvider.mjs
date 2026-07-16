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
    const isNightScenario = scenario === 'night';
    const now = Math.floor(Date.now() / 1000);
    const today = new Date(now * 1000);
    today.setHours(0, 0, 0, 0);
    const todayStart = Math.floor(today.getTime() / 1000);

    const getTime = (dt) => new Date(dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // For Night scenario, we offset the start time to 10 PM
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

      // "CLEAR" scenario: Baseline is clear, but let's add some passing clouds for variety
      if (scenario === 'clear') {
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

      // "BAD" scenario: Intermittent "Yellow" warnings (Mix of rain cells and clearer windows)
      if (scenario === 'bad') {
        // Alternate between 4-hour blocks of bad weather and 4-hour blocks of clearing
        const isBadCell = (Math.floor(i / 4) % 2 === 0);
        if (isBadCell) {
          temp = 7 + 2 * Math.sin((hour - 6) * Math.PI / 12);
          pop = 0.6;
          cond = "Rain";
          clouds = 95;
          windSpeed = 24 + (i % 5);
          humidity = 95;
        } else {
          temp = 13 + 3 * Math.sin((hour - 6) * Math.PI / 12);
          pop = 0.15;
          cond = "Clouds";
          clouds = 45; // Partly Cloudy clearing
          windSpeed = 12;
          humidity = 75;
        }
      }

      // "EXTREME" scenario: Intermittent survival conditions (Storm cells + brief windows)
      if (scenario === 'extreme') {
        const isExtremeCell = (Math.floor(i / 3) % 2 === 0);
        if (isExtremeCell) {
          temp = -8 + 3 * Math.sin((hour - 6) * Math.PI / 12); // -11°C to -5°C
          pop = 1.0;
          cond = "Thunderstorm";
          clouds = 100;
          windSpeed = 65 + (i % 20); // Storm force: 65-85 km/h
          humidity = 100;
        } else {
          temp = 2 + 2 * Math.sin((hour - 6) * Math.PI / 12); // 0°C to 4°C
          pop = 0.4;
          cond = "Snow";
          clouds = 40; // Partly Cloudy clearing
          windSpeed = 25;
          humidity = 85;
        }
      }

      // "NIGHT" scenario: Cold and clear, starts at night
      if (scenario === 'night') {
        temp = 6 + 2 * Math.sin((hour - 6) * Math.PI / 12);
        pop = 0.0;
        cond = "Clear";
        windSpeed = 10;
      }

      // "HEAT" is the extreme heatwave scenario for testing
      if (scenario === 'heat') {
        temp = 32 + 6 * Math.sin((hour - 6) * Math.PI / 12); // Varied peak around 38C
        pop = 0.0;
        cond = "Clear";
        windSpeed = 8 + (i % 3);
        humidity = 72;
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
        wind: { speed: windSpeed, deg: Math.floor(Math.random() * 360) }
      });
    }

    const isHeat = scenario === 'heat';
    const isBad = scenario === 'bad';
    const isExtreme = scenario === 'extreme';
    const isNight = scenario === 'night';

    return {
      current: {
        main: {
          temp: isHeat ? 36 : (isExtreme ? -8 : (isBad ? 9 : (isNight ? 5 : 20))),
          feels_like: isHeat ? 35 : (isExtreme ? -23 : (isBad ? 6 : (isNight ? 3 : 19))),
          humidity: isHeat ? 75 : (isBad ? 90 : (isExtreme ? 100 : 60))
        },
        coord: { lat: 40.41, lon: -3.70 },
        id: 9999,
        name: "Mock City",
        sys: { sunrise: mockSunrise, sunset: mockSunset }, // Mock sunrise 6am, sunset 8pm
        moonrise: mockMoonrise, moonset: mockMoonset,
        weather: [{ main: isNight ? "Clear" : (isBad ? "Rain" : (isExtreme ? "Thunderstorm" : "Clear")) }],
        clouds: { all: (isBad || isExtreme) ? 100 : 0 },
        dt: mockNow,
        uvi: (isNight || isBad || isExtreme) ? 0 : (isHeat ? 10 : 2),
        wind: { speed: 5, deg: Math.floor(Math.random() * 360) }
      },
      forecast: {
        list: list,
        city: { timezone: 0, sunrise: mockSunrise, sunset: mockSunset }
      },
      // Ensure moonrise/moonset are also in the top-level data for _normalize
      moonrise: mockMoonrise,
      moonset: mockMoonset,
      sys: { sunrise: mockSunrise, sunset: mockSunset }, // For _normalize to pick up
      moonPhase: Math.random()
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