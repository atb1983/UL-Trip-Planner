/**
 * AstroEventsService.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5: GAS-to-Node migration — ESM conversion.
 *
 * Fetches and caches astronomical events from NASA NeoWs + IPGeolocation
 * Astronomy API. Uses these GAS-shim globals (all attached to globalThis
 * by server/gas-shim.js at boot):
 *   • CacheService  → in-process Map (per-process, no cross-instance)
 *   • PropertiesService → process.env-backed; reads NASA_API_KEY
 *   • Session.getScriptTimeZone() → IANA tz string
 *   • Utilities.formatDate(...) → Node's yyyy-MM-dd formatter
 *   • UrlFetchApp.fetch(...) → curlFetch shim (external HTTPS)
 *
 * Because all those globals live on globalThis, the ESM file can use
 * them as bare identifiers just like the classic-script version did —
 * no callsite changes needed inside the methods.
 *
 * Backwards compat: server.js mirrors `AstroEventsService` onto
 * `context.X` and `globalThis.X` so un-migrated classic scripts
 * (AstroEventsPresenter.js, LunarPhasePresenter.js, AppGlobals.js) keep
 * reading the same name.
 */
export const AstroEventsService = {
  _cacheKey: "ASTRO_EVENTS_CACHE",

  /**
   * Fetches astronomical events for a given location and date range.
   * @param {string} location - The location (e.g., "London" or "lat,lon").
   * @param {Date} startDate - The start date for the event search.
   * @param {number} daysAhead - Number of days to look ahead.
   * @returns {Array<Object>} An array of astronomical events.
   */
  fetchEvents(locationInfo, startDate, daysAhead = 30, weatherMode = 'live', forceRefresh = false) {
    // Handle both legacy string input and new location object { name, lat, lon }
    const name = (typeof locationInfo === 'object' && locationInfo !== null) ? locationInfo.name : locationInfo;
    const lat = (typeof locationInfo === 'object' && locationInfo !== null) ? (locationInfo.lat ?? null) : null;
    const lon = (typeof locationInfo === 'object' && locationInfo !== null) ? (locationInfo.lon ?? null) : null;

    const searchSource = (lat !== null && lon !== null) ? `${lat},${lon}` : name;
    console.log(`> [ASTRO] Service initiated for ${searchSource} (${weatherMode})`);
    const cache = CacheService.getScriptCache();

    // Differentiate cache by mode and location to prevent "sticky" mock data
    const locId = (searchSource || "global").toLowerCase().replace(/\W/g, '');
    const specificCacheKey = `${this._cacheKey}_${weatherMode}_${locId}`;

    let cachedEvents = cache.get(specificCacheKey);

    // Return cached data if not forcing refresh
    if (!forceRefresh && cachedEvents) {
      console.log(`> [ASTRO] Cache Hit: ${specificCacheKey}`);
      const cachedData = JSON.parse(cachedEvents);
      // Handle legacy cache format (was just an array) and ensure new format is always returned
      if (Array.isArray(cachedData)) {
        return { events: cachedData, lastUpdated: Date.now() }; // Not ideal timestamp, but won't break client
      }
      return cachedData; // New format is { events: [], lastUpdated: ... }
    }

    // Ensure startDate is a valid Date object for both logic and formatting
    const safeDate = (startDate instanceof Date && !isNaN(startDate.getTime())) ? startDate : new Date();

    // If in mock mode, bypass all API calls and return mock data directly
    if (weatherMode === 'mock') {
      console.log(`> [ASTRO] MOCK MODE ACTIVE: Suppressing all external API calls for ${searchSource}`);
      const mocks = this._getMockEvents(safeDate, daysAhead);
      return { events: mocks, lastUpdated: Date.now(), isMock: true };
    }

    // Phase 13 — strip the OPENWEATHER_KEY fallback (it was a confusing
    // hack: semantically unrelated keys). Use NASA_API_KEY || DEMO_KEY
    // (DEMO_KEY is a legitimate free NASA test key and stays free for
    // non-developer users). When NASA_API_KEY is missing, mark the
    // response with `keyMissing: true` so the client can paint the Sky
    // Timeline card in its degraded state via PluginKeyAvailability.
    const scriptProps = PropertiesService.getScriptProperties();
    const nasaKey = scriptProps.getProperty("NASA_API_KEY") || "DEMO_KEY";
    const nasaKeyMissing = !scriptProps.getProperty("NASA_API_KEY");

    const startStr = Utilities.formatDate(safeDate, Session.getScriptTimeZone(), "yyyy-MM-dd");

    // NASA NeoWs limit is 7 days per request
    const range = Math.min(daysAhead, 7);
    const endDate = new Date(safeDate.getTime() + (range * 86400000));
    const endStr = Utilities.formatDate(endDate, Session.getScriptTimeZone(), "yyyy-MM-dd");

    const apiUrl = `https://api.nasa.gov/neo/rest/v1/feed?start_date=${startStr}&end_date=${endStr}&api_key=${nasaKey}`;

    let apiEvents = [];
    try {
      console.log(`> [ASTRO] FETCHING NASA NeoWs: ${startStr} to ${endStr}`);
      const response = UrlFetchApp.fetch(apiUrl, {
        muteHttpExceptions: true,
        timeout: 15000, // 15s limit to prevent infinite hangs
        validateHttpsCertificates: true,
        followRedirects: true
      });

      if (response.getResponseCode() !== 200) {
        console.error(`NASA API Error: ${response.getResponseCode()}`);
      } else {
        const data = JSON.parse(response.getContentText());
        const neos = data.near_earth_objects || {};

        let count = 0;
        for (const dateKey in neos) {
          neos[dateKey].forEach(obj => {
            count++;
            if (obj.close_approach_data && obj.close_approach_data.length > 0) {
              apiEvents.push({ // Removed duplicate icon from name
                name: `NEO: ${obj.name.replace(/\(|\)/g, '')}`,
                date: new Date(obj.close_approach_data[0].epoch_date_close_approach),
                type: "neo",
                zhr: Math.round(obj.estimated_diameter.meters.estimated_diameter_max),
              dist: parseFloat(obj.close_approach_data[0].miss_distance.kilometers),
              link: obj.nasa_jpl_url
              });
            }
          });
        }
        console.log(`> [ASTRO] NASA Success: Found ${count} objects.`);
      }
    } catch (e) {
      console.error("NASA API Fetch Failed:", e);
    }

    // IPGeolocation Astronomy API for Solar/Lunar Events
    const ipgKey = PropertiesService.getScriptProperties().getProperty("IPGEOLOCATION_KEY");
    if (ipgKey) {
      try {
        const ipgUrl = `https://api.ipgeolocation.io/astronomy?apiKey=${ipgKey}&location=${encodeURIComponent(searchSource)}&date=${startStr}`;
        console.log(`> [ASTRO] Requesting IPGeolocation for ${searchSource} on ${startStr}`);
        const ipgRes = UrlFetchApp.fetch(ipgUrl, { muteHttpExceptions: true });
        if (ipgRes.getResponseCode() === 200) {
          const ipgData = JSON.parse(ipgRes.getContentText());
          if (ipgData.solar_eclipse) {
            apiEvents.push({ name: `Solar Eclipse: ${ipgData.solar_eclipse_type || 'Active'}`, date: safeDate, type: "eclipse" });
          }
          if (ipgData.lunar_eclipse) {
            apiEvents.push({ name: `Lunar Eclipse: ${ipgData.lunar_eclipse_type || 'Active'}`, date: safeDate, type: "eclipse" });
          }
        }
      } catch (e) {
        console.error("IPGeolocation API Fetch Failed:", e);
      }
    }

    console.log(`> [ASTRO] API Operations Complete. Merging with calendar mocks...`);
    const mocks = this._getMockEvents(safeDate, daysAhead);

    // Combine and limit to top 50 events.
    // Handle mixed string/Date types defensively to prevent engine hangs.
    const combined = [...apiEvents, ...mocks]
      .sort((a, b) => {
        const timeA = (a.date instanceof Date ? a.date : new Date(a.date)).getTime();
        const timeB = (b.date instanceof Date ? b.date : new Date(b.date)).getTime();
        if (isNaN(timeA)) return 1;
        if (isNaN(timeB)) return -1;
        return timeA - timeB;
      })
      .slice(0, 50);

    console.log(`> [ASTRO] Saving ${combined.length} events to cache...`);
    // Phase 13 — surface `keyMissing: true` so the client can detect
    // whether the API call went via a real key or DEMO_KEY, and paint
    // the Sky Timeline card in its demo state via
    // PluginKeyAvailability.applyDemoRender('sky', cardEl).
    const dataToCache = { events: combined, lastUpdated: Date.now(), keyMissing: !!nasaKeyMissing };
    const serialized = JSON.stringify(dataToCache);

    // Store in short-term cache (Fast)
    cache.put(specificCacheKey, serialized, APP_CONSTANTS.ASTRO.CACHE_TTL);

    return dataToCache;
  },

  /**
   * Generates mock astronomical events for testing and demonstration.
   * @param {Date} startDate - The base date for generating events.
   * @param {number} daysAhead - How many days into the future to generate events.
   * @returns {Array<Object>} Mock astronomical events.
   */
  _getMockEvents(startDate, daysAhead) {
    const events = [];
    const baseYear = startDate.getFullYear();

    const addEvent = (name, month, day, type, yearOffset = 0, zhr = 0) => {
      const eventDate = new Date(baseYear + yearOffset, month, day);
      if (eventDate >= startDate && (eventDate - startDate) / (1000 * 60 * 60 * 24) <= daysAhead) {
        events.push({ name, date: eventDate, type, zhr });
      }
    };



    // NEW: Event for "right now" (at the start of the mission window)
    events.push({
      name: "Conjunction: Jupiter & Saturn", // Removed duplicate icon from name
      date: new Date(startDate.getTime()), // Right now, relative to startDate
      type: "planet",
      zhr: 0, // Not applicable for conjunction
      dist: null,
      link: "https://www.nasa.gov/solar-system/planets/jupiter/"
    });

    // NEW: Event for "tomorrow" (24 hours from the start of the mission window)
    events.push({
      name: "Meteor Shower: Alpha Centaurids", // Removed duplicate icon from name
      date: new Date(startDate.getTime() + 24 * 60 * 60 * 1000), // Tomorrow, relative to startDate
      type: "meteor",
      zhr: 75, // High intensity
      dist: null,
      link: "https://www.amsmeteors.org/"
    });

    // Meteor Showers (Peak Dates)
    addEvent("Quadrantids", 0, 4, "meteor", 0, 120); // Removed duplicate icon from name
    addEvent("Lyrids", 3, 22, "meteor", 0, 18); // Removed duplicate icon from name
    addEvent("Eta Aquariids", 4, 6, "meteor", 0, 50); // Removed duplicate icon from name
    addEvent("Perseids", 7, 12, "meteor", 0, 100); // Removed duplicate icon from name
    addEvent("Orionids", 9, 21, "meteor", 0, 25); // Removed duplicate icon from name
    addEvent("Leonids", 10, 17, "meteor", 0, 15); // Removed duplicate icon from name
    addEvent("Geminids", 11, 14, "meteor", 0, 150); // Removed duplicate icon from name
    addEvent("Ursids", 11, 22, "meteor", 0, 10); // Removed duplicate icon from name

    // Planetary & Special Events
    addEvent("Jupiter at Opposition (Peak View)", 11, 7, "planet");
    addEvent("Supermoon (Perigee)", 9, 17, "moon");
    addEvent("Blue Moon", 7, 19, "moon");
    addEvent("Saturn at Opposition", 8, 8, "planet");

    // Eclipses (Example dates for 2024-2026)
    addEvent("Total Solar Eclipse", 7, 12, "eclipse", 0); // Adjusted to 2024 for 180-day visibility

    // Sort events chronologically
    events.sort((a, b) => a.date.getTime() - b.date.getTime());
    return events;
  }
};
