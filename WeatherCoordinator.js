/**
 * WeatherCoordinator: Orchestrates weather, astronomical, and geocoding services for RPC calls.
 */
const WeatherCoordinator = {
  verifyOpenWeatherKey() {
    const key = PropertiesService.getScriptProperties().getProperty("OPENWEATHER_KEY");
    if (!key) return "Missing Key";
    try {
      const response = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/weather?q=London&appid=${key}`, { muteHttpExceptions: true });
      return response.getResponseCode() === 200 ? "Valid Key" : "Invalid Key";
    } catch (e) { return ErrorHandler.format(e); }
  },
  renderPitchAssistantContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain) {
    return SituationReportView.renderPitchAssistantContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain);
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
            success: true,
            name: `${data.current.name}, ${data.current.sys.country}`,
            lat: data.current.coord.lat,
            lon: data.current.coord.lon
          };
        }
      } catch (e) { return null; }
    }
    const name = WeatherInteractor.reverseGeocode(lat, lon);
    return { success: true, name: name, lat: lat, lon: lon };
  }
};