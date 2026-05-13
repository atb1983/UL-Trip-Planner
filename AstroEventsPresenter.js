/**
 * AstroEventsPresenter: Decoupled presenter for the Astronomical Events Dialog.
 * Manages both RPC data fetching and UI configuration for the modal.
 */
const AstroEventsPresenter = {

  /**
   * RPC logic to fetch astronomical events for the UI.
   */
  getForecast(location = null, mode = null) {
    try {
      console.log(`> [ASTRO-PRESENTER] Fetching events for ${location || 'Session Loc'}`);
      
      const config = this.getDialogConfig(location, mode);
      const service = ServiceRegistry.getAstroEventsService();
      const rawEvents = service.fetchEvents(config.location, new Date(), 180, config.weatherMode) || [];

      const events = rawEvents.map(ev => {
        const d = (ev.date instanceof Date) ? ev.date : new Date(ev.date);
        return {
          name: String(ev.name || "Unknown Event"),
          date: isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(),
          type: String(ev.type || "other"),
          zhr: Number(ev.zhr || 0),
          dist: ev.dist ? Number(ev.dist) : null,
          link: String(ev.link || "")
        };
      });

      return { 
        events, 
        location: config.location, 
        coords: config.coords,
        weatherMode: config.weatherMode,
        timestamp: new Date().toISOString()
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
    const target = loc || (weatherMode === 'mock' ? "Mock City" : (state.result?.weather?.location || state.params?.cityInput || "London"));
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