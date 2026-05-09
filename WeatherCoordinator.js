/**
 * WeatherCoordinator: Orchestrates weather, astronomical, and geocoding services for RPC calls.
 */
const WeatherCoordinator = {
  /**
   * RPC logic to fetch astronomical events for the UI.
   */
  getAstroEvents(location = null, mode = null) {
    try {
      let weatherMode = mode || "live";
      let targetLoc = location;
      const state = getLastMissionState();

      if (!location || !mode) {
        weatherMode = mode || state.params?.weatherMode || "live";
        targetLoc = location || (weatherMode === 'mock' ? "Mock City" : (state.result?.weather?.location || state.params?.cityInput || "London"));
      }

      const coords = state.result?.weather?.coord || { lat: 40.41, lon: -3.70 };
      const service = ServiceRegistry.getAstroEventsService();
      const rawEvents = service.fetchEvents(targetLoc, new Date(), 180, weatherMode) || [];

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

      console.log(`> [WEATHER-COORD] Astro RPC success for ${targetLoc}`);
      return { events, location: targetLoc, coords: coords };
    } catch (e) {
      return ErrorHandler.format(e);
    }
  },

  /**
   * RPC logic to fetch lunar phase data for the UI.
   */
  getLunarForecast(location = null, mode = null) {
    try {
      console.log(`> [WEATHER-COORD] Lunar forecast RPC for ${location || 'Session Loc'}`);
      let forecast = [];
      let weatherMode = mode;
      let targetLoc = location;

      if (!weatherMode) {
        const state = getLastMissionState();
        weatherMode = state.params?.weatherMode || "live";
        if (!targetLoc) targetLoc = (weatherMode === 'mock') ? "Mock City" : (state.result?.weather?.location || state.params?.cityInput || "London");
      }

      const nowTs = Math.floor(Date.now() / 1000);
      for (let i = 0; i < 60; i++) {
        const dt = nowTs + (i * 86400);
        const date = new Date(dt * 1000);
        const phase = EnvironmentUtils.calculateMoonPhase(dt);
        const riseHour = (6 + (phase * 24)) % 24;
        const setHour = (riseHour + 12) % 24;
        
        const formatTime = (h) => {
          const hh = Math.floor(h);
          const mm = Math.floor((h - hh) * 60);
          return `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
        };

        forecast.push({
          date: date.toISOString(),
          phase: phase,
          moonrise: formatTime(riseHour),
          moonset: formatTime(setHour)
        });
      }

      if (!targetLoc) targetLoc = "London";
      return { forecast, location: targetLoc };
    } catch (e) {
      return ErrorHandler.format(e);
    }
  },

  /**
   * RPC logic to add an astronomical event to the user's default Google Calendar.
   */
  addAstroEventToCalendar(name, dateString, description = "") {
    try {
      const date = new Date(dateString);
      CalendarApp.getDefaultCalendar().createAllDayEvent(name, date, { description: description });
      return true;
    } catch (e) {
      throw new Error("Calendar Integration Failed: " + e.message);
    }
  },

  verifyOpenWeatherKey() {
    const key = PropertiesService.getScriptProperties().getProperty("OPENWEATHER_KEY");
    if (!key) return "Missing Key";
    try {
      const response = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/weather?q=London&appid=${key}`, { muteHttpExceptions: true });
      return response.getResponseCode() === 200 ? "Valid Key" : "Invalid Key";
    } catch (e) { return ErrorHandler.format(e); }
  },

  renderEnvTactics(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain) {
    return SituationReportView.renderEnvTacticsContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain);
  },

  /**
   * Fetches approximate location data based on the caller's IP.
   */
  getIpLocation() {
    const key = PropertiesService.getScriptProperties().getProperty("IPGEOLOCATION_KEY");
    if (!key) return null;
    try {
      const response = UrlFetchApp.fetch(`https://api.ipgeolocation.io/ipgeo?apiKey=${key}`, { 
        muteHttpExceptions: true,
        timeout: 5000 // Ensure we don't hang the entire app if the API is slow
      });
      if (response.getResponseCode() === 200) return JSON.parse(response.getContentText());
    } catch (e) { console.warn("IP Geolocation failed:", e.message); }
    return null;
  },

  reverseGeocode(lat, lon, query = null) {
    // If a query (string) is provided instead of coordinates, we use the provider's fetch to verify it
    if (query && !lat && !lon) {
      try {
        const provider = WeatherInteractor.getProvider('live');
        const data = provider.fetch(query);
        if (data && data.current) {
          return {
            name: `${data.current.name}, ${data.current.sys.country}`,
            lat: data.current.coord.lat,
            lon: data.current.coord.lon
          };
        }
      } catch (e) { return null; }
    }
    return WeatherInteractor.reverseGeocode(lat, lon);
  }
};