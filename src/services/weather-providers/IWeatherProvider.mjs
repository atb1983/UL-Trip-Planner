/**
 * IWeatherProvider — P6.0 PR-N — JSDoc interface contract for weather providers.
 * ===========================================================================
 *
 * Defines the contract every weather provider implementation must satisfy.
 * JSDoc ONLY — this file has NO runtime exports. TypeScript users get the
 * type; JS users get documentation + a structural contract verified by
 * the IWeatherProviderCompliance pattern in src/services/weather-providers.tests.js.
 *
 * Why JSDoc-only (not a runtime class)?
 *   - JS has no native interfaces. A runtime "interface" class would be
 *     just an abstract base — which is what `BaseWeatherProvider.mjs`
 *     already provides. Keeping the interface as JSDoc-only avoids
 *     forcing every consumer to import both.
 *   - P6.1 (next) adds true DI via constructor injection. The interface
 *     contract here is what the DI container will type-check against.
 *   - TypeScript can consume the @typedef declarations natively without
 *     runtime cost.
 *
 * Contract methods (every implementation MUST provide):
 *   - fetch(location)        → { current, forecast } | null  (returns null when disabled)
 *   - formatSlot(match, isRealTime) → WeatherSlot
 *   - reverseGeocode(lat, lon) → string
 *
 * Reference implementations:
 *   - BaseWeatherProvider (abstract — throws on unimplemented methods)
 *   - OpenWeatherMapProvider (live — calls OWM API)
 *   - MockWeatherProvider (synthetic — generates 5-day forecast for 5 scenarios)
 */

/**
 * @typedef {Object} WeatherSlot
 * Normalized slot shape returned by `formatSlot(match, isRealTime)`.
 * This is the shape consumed downstream by WeatherProcessingService +
 * the briefing/gear/etc. views.
 *
 * @property {number} dt          Unix timestamp (seconds).
 * @property {number} temp        Temperature in °C (integer).
 * @property {string} feel        "Feels like" string with °C suffix (e.g., "12°C").
 * @property {number} wind        Wind speed in kph (integer).
 * @property {number} windDeg     Wind direction in degrees (0-359).
 * @property {number|null} gust   Wind gust in kph, or null if no gust data.
 * @property {number} rain        Probability of precipitation as % (0-100).
 * @property {number|null} precipMm  Liquid precipitation AMOUNT in mm per
 *   3-hour block, or null when the provider states no amount. Deliberately
 *   separate from `rain`, which is a PROBABILITY: "60% chance" and "12 mm"
 *   are different hazards (heavy rain at 20% is still heavy rain). Providers
 *   that only know an hourly rate scale it to this same 3h block so every
 *   consumer compares one unit; nothing fabricates an amount from `rain`.
 * @property {number|null} snowMm   Snowfall AMOUNT in mm per 3-hour block, or
 *   null when no snow amount is stated (0 is a stated "no snow", null is
 *   "not measured" — the same rule as `uvi`).
 * @property {number|null} visibility  Horizontal visibility in METRES, or
 *   null when the provider does not state it (fog detection reads < 1000).
 * @property {number} clouds      Cloud cover as % (0-100).
 * @property {number} uvi         UV index.
 * @property {number} humidity    Humidity as % (0-100).
 * @property {string} condition   Weather condition (e.g., "Clear", "Rain", "Snow").
 * @property {string} thermalIcon Thermal icon emoji ("🔥" / "🧊" / "🌡️").
 */

/**
 * @typedef {Object} WeatherFetchResult
 * Raw fetch result shape — mirrors OpenWeatherMap's `/data/2.5/weather` +
 * `/data/2.5/forecast` response. The Mock provider generates this same
 * shape synthetically so downstream code (WeatherInteractor._normalize)
 * works regardless of provider.
 *
 * @property {Object} current   OpenWeatherMap-shaped current conditions.
 * @property {Object} forecast  OpenWeatherMap-shaped forecast (`{list: [...], city: {...}}`).
 */

/**
 * @typedef {Object} IWeatherProvider
 * The contract every provider implementation must satisfy.
 *
 * @property {(location: string|Object, ...args: any[]) => (WeatherFetchResult|null)} fetch
 *   Fetch raw weather data. Returns `null` when the provider is disabled
 *   (e.g., OWM with no API key configured). Other errors should throw.
 * @property {(match: Object, isRealTime?: boolean) => WeatherSlot} formatSlot
 *   Normalize a raw forecast block to the canonical WeatherSlot shape.
 * @property {(lat: number, lon: number) => string} reverseGeocode
 *   Convert lat/lon to a human-readable location name. The base class
 *   provides a fallback that returns the formatted lat/lon string.
 */

// Runtime guard: this file exports nothing. Importing it is a no-op
// except for the @typedef declarations (consumed by TypeScript or
// by JSDoc-aware tooling). JS imports are safe to ignore.
export {}; // JSDoc-only module — no runtime exports