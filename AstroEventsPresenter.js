/**
 * AstroEventsPresenter: Decoupled presenter for the Astronomical Events Dialog.
 * Manages both RPC data fetching and UI configuration for the modal.
 */
const AstroEventsPresenter = {

  /**
   * RPC logic to fetch astronomical events for the UI.
   */
  getForecast(locationInfo = null, mode = null, forceRefresh = false) {
    try {
      // Normalize input: handle both legacy string and new location object
      const name = (typeof locationInfo === 'object' && locationInfo !== null) ? locationInfo.name : locationInfo;
      const lat = (typeof locationInfo === 'object' && locationInfo !== null) ? (locationInfo.lat ?? null) : null;
      const lon = (typeof locationInfo === 'object' && locationInfo !== null) ? (locationInfo.lon ?? null) : null;

      console.log(`> [ASTRO-PRESENTER] Fetching events for ${name || 'Session Loc'}`);
      
      const config = this.getDialogConfig(name, mode);
      const effectiveLat = lat ?? config.coords.lat;
      const effectiveLon = lon ?? config.coords.lon;

      const service = ServiceRegistry.getAstroEventsService();
      const serviceResponse = service.fetchEvents({ name: config.location, lat: effectiveLat, lon: effectiveLon }, new Date(), 180, config.weatherMode, forceRefresh) || { events: [] };
      const rawEvents = serviceResponse.events || [];
      const lastUpdated = serviceResponse.lastUpdated;
      const isMock = serviceResponse.isMock;

      const events = Array.isArray(rawEvents) ? rawEvents.map(ev => {
        const d = (ev.date instanceof Date) ? ev.date : new Date(ev.date);
        return {
          name: CommonUtils.stripEmojis(String(ev.name || "Unknown Event")).trim(),
          date: isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(),
          type: String(ev.type || "other"),
          zhr: Number(ev.zhr || 0),
          dist: ev.dist ? Number(ev.dist) : null,
          link: String(ev.link || "")
        };
      }) : [];

      return { 
        events, 
        location: config.location, 
        coords: config.coords,
        weatherMode: config.weatherMode, // No change here
        timestamp: new Date().toISOString(), // This will be overwritten by lastUpdated from serviceResponse
        lastUpdated: lastUpdated,
        isMock: isMock
      };
    } catch (e) {
      console.error("[ASTRO-PRESENTER] Preparation Failed:", e);
      return ErrorHandler.format(e);
    }
  },

  /**
   * Prepares the initial configuration parameters for the Dialog UI.
   */
  getDialogConfig(loc = null, mode = null) {
    const state = getLastMissionState();
    const weatherMode = mode || state.params?.weatherMode || "live";
    // Prioritize explicit location, then result, then params, then a safe default.
    const target = loc || 
                   (state.result?.weather?.location) || 
                   (state.params?.cityInput) || 
                   (weatherMode === 'mock' ? "Mock City" : "Current Location");
    const coords = state.result?.weather?.coord || { lat: 40.41, lon: -3.70 };
    // Note: astroEvents are fetched by getForecast, not passed directly from state here.
    // The dialog template will receive them from the getForecast RPC call.

    return {
      location: target,
      coords: coords,
      weatherMode: weatherMode,
      events: [] // Events will be populated by getForecast RPC call from the client
    };
  }
};