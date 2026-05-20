/**
 * LunarPhasePresenter: Decoupled presenter for the Lunar Phase Forecast Dialog.
 * Manages both RPC data fetching and UI configuration for the modal.
 */
const LunarPhasePresenter = {

  /**
   * RPC logic to generate a detailed 60-day lunar forecast.
   */
  getForecast(location = null, mode = null) {
    try {
      console.log(`> [LUNAR-PRESENTER] Calculating 60-day outlook for ${location || 'Session'}`);
      
      const config = this.getDialogConfig(location, mode);
      const forecast = [];
      const nowTs = Math.floor(Date.now() / 1000);

      for (let i = 0; i < 60; i++) {
        const dt = nowTs + (i * 86400);
        const date = new Date(dt * 1000);
        const phase = EnvironmentUtils.calculateMoonPhase(dt);
        const moonTimes = EnvironmentUtils.getMoonTimes(phase);

        forecast.push({
          date: date.toISOString(),
          day: date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
          weekday: date.toLocaleDateString('en-GB', { weekday: 'short' }),
          phase: phase,
          phaseName: EnvironmentUtils.getMoonPhaseName(phase),
          emoji: EnvironmentUtils.getMoonEmoji(phase),
          moonrise: moonTimes.moonrise,
          moonset: moonTimes.moonset,
          isBright: EnvironmentUtils.isHighAmbientLight(phase)
        });
      }

      return { 
        forecast, 
        location: config.location, 
        coords: config.coords,
        weatherMode: config.weatherMode,
        timestamp: new Date().toISOString()
      };
    } catch (e) {
      console.error("[LUNAR-PRESENTER] Preparation Failed:", e);
      return ErrorHandler.format(e);
    }
  },

  /**
   * RPC logic to generate a detailed 60-day lunar forecast for LunarPhaseDialog2.
   */
  getLunarForecastData2(location = null, mode = null) {
    try {
      console.log(`> [LUNAR-PRESENTER] Calculating 60-day outlook for ${location || 'Session'} (Dialog 2)`);
      
      const config = this.getDialogConfig(location, mode);
      const forecast = [];
      const nowTs = Math.floor(Date.now() / 1000);

      for (let i = 0; i < 60; i++) {
        const dt = nowTs + (i * 86400);
        const date = new Date(dt * 1000);
        const phase = EnvironmentUtils.calculateMoonPhase(dt);
        const moonTimes = EnvironmentUtils.getMoonTimes(phase);

        forecast.push({
          date: date.toISOString(),
          day: date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
          weekday: date.toLocaleDateString('en-GB', { weekday: 'short' }),
          phase: phase,
          phaseName: EnvironmentUtils.getMoonPhaseName(phase),
          emoji: EnvironmentUtils.getMoonEmoji(phase),
          moonrise: moonTimes.moonrise,
          moonset: moonTimes.moonset,
          isBright: EnvironmentUtils.isHighAmbientLight(phase)
        });
      }

      return { 
        forecast, 
        location: config.location, 
        coords: config.coords,
        weatherMode: config.weatherMode,
        timestamp: new Date().toISOString()
      };
    } catch (e) {
      console.error("[LUNAR-PRESENTER] Preparation Failed (Dialog 2):", e);
      return ErrorHandler.format(e);
    }
  },

  /**
   * Prepares the initial configuration parameters for the Dialog UI.
   */
  getDialogConfig(loc = null, mode = null) {
    const state = getLastMissionState();
    const weatherMode = mode || state.params?.weatherMode || "live";
    const target = loc || (weatherMode === 'mock' ? "🧪 Mock City" : (state.result?.weather?.location || state.params?.cityInput || "Selected Location"));
    const coords = state.result?.weather?.coord || state.result?.briefing?.locationDetails || { lat: 40.41, lon: -3.70 };
    const events = state.result?.weather?.astroEvents || [];

    return {
      location: target,
      coords: coords,
      weatherMode: weatherMode,
      events: events
    };
  }
};