/**
 * AstroEventsService: Fetches and caches astronomical events from an external API.
 * This is a placeholder implementation. You would replace the fetch logic
 * with your chosen API (e.g., NASA APIs, Time and Date AS API, etc.).
 */
const AstroEventsService = {
  _cacheKey: "ASTRO_EVENTS_CACHE",

  /**
   * Fetches astronomical events for a given location and date range.
   * @param {string} location - The location (e.g., "London" or "lat,lon").
   * @param {Date} startDate - The start date for the event search.
   * @param {number} daysAhead - Number of days to look ahead.
   * @returns {Array<Object>} An array of astronomical events.
   */
  fetchEvents(location, startDate, daysAhead = 30) {
    const cache = CacheService.getScriptCache();
    let cachedEvents = cache.get(this._cacheKey);

    if (cachedEvents) {
      try {
        const parsed = JSON.parse(cachedEvents);
        // Filter out events that are too old
        const now = new Date();
        return parsed.filter(event => new Date(event.date) >= now);
      } catch (e) {
        console.warn("Failed to parse cached astro events, refetching.", e);
      }
    }

    // --- PLACEHOLDER API CALL ---
    // Replace this with your actual API integration.
    // Example: Using UrlFetchApp to call an external API.
    // const apiUrl = CONFIG.ASTRO_API_URL;
    // const apiKey = PropertiesService.getScriptProperties().getProperty("ASTRO_API_KEY");
    // if (!apiUrl || !apiKey) {
    //   console.warn("Astro API URL or Key not configured. Using mock data.");
    //   return this._getMockEvents(startDate, daysAhead);
    // }
    // try {
    //   const response = UrlFetchApp.fetch(`${apiUrl}?location=${encodeURIComponent(location)}&start=${startDate.toISOString()}&days=${daysAhead}&apiKey=${apiKey}`);
    //   const rawEvents = JSON.parse(response.getContentText());
    //   // You'll need to transform rawEvents into a standardized format
    //   const formattedEvents = rawEvents.map(event => ({
    //     name: event.name,
    //     date: new Date(event.timestamp * 1000), // Assuming timestamp in seconds
//         type: event.type,
//         zhr: event.zhr || 0
    //   }));
//       cache.put(this._cacheKey, JSON.stringify(formattedEvents), CONFIG.ASTRO.CACHE_TTL);
    //   return formattedEvents;
    // } catch (e) {
    //   console.error("Error fetching astro events:", e);
    //   return this._getMockEvents(startDate, daysAhead); // Fallback to mock on error
    // }
    // --- END PLACEHOLDER API CALL ---

    // Fallback to mock events if no real API is integrated or on error
    const events = this._getMockEvents(startDate, daysAhead);
    cache.put(this._cacheKey, JSON.stringify(events), CONFIG.ASTRO.CACHE_TTL);
    return events;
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

    // Meteor Showers (Peak Dates)
    addEvent("Quadrantids Meteor Shower", 0, 4, "meteor", 0, 120);
    addEvent("Lyrids Meteor Shower", 3, 22, "meteor", 0, 18);
    addEvent("Eta Aquariids Meteor Shower", 4, 6, "meteor", 0, 50);
    addEvent("Perseids Meteor Shower", 7, 12, "meteor", 0, 100);
    addEvent("Orionids Meteor Shower", 9, 21, "meteor", 0, 25);
    addEvent("Leonids Meteor Shower", 10, 17, "meteor", 0, 15);
    addEvent("Geminids Meteor Shower", 11, 14, "meteor", 0, 150);
    addEvent("Ursids Meteor Shower", 11, 22, "meteor", 0, 10);

    // Eclipses (Example dates for 2024-2026)
    addEvent("Partial Lunar Eclipse", 8, 18, "eclipse", 0); // 2024
    addEvent("Annular Solar Eclipse", 9, 2, "eclipse", 0); // 2024
    addEvent("Total Lunar Eclipse", 2, 14, "eclipse", 1); // 2025
    addEvent("Partial Solar Eclipse", 2, 29, "eclipse", 1); // 2025
    addEvent("Total Lunar Eclipse", 8, 7, "eclipse", 1); // 2025
    addEvent("Partial Solar Eclipse", 8, 21, "eclipse", 1); // 2025
    addEvent("Total Solar Eclipse", 7, 12, "eclipse", 2); // 2026

    // Sort events chronologically
    events.sort((a, b) => a.date.getTime() - b.date.getTime());
    return events;
  }
};