/**
 * LunarPhasePresenter: Decoupled presenter for the Lunar Phase Forecast Dialog.
 * Manages both RPC data fetching and UI configuration for the modal.
 */
const LunarPhasePresenter = {
  // Cache TTL for pre-computed 60-day forecasts. Lunar phase data shifts
  // slowly so a 10-minute shell-cache hit eliminates the in-script 60-day
  // loop on rapid dialog re-opens (pre-population by showLunarPhaseDialog
  // also helps the onload fast-path skip a redundant RPC).
  _CACHE_TTL_S: 600,

  /**
   * RPC logic to generate a detailed 60-day lunar forecast for LunarPhaseDialog.
   * Uses CacheService to memoize the heavy 60-day loop keyed on (location,
   * coords, mode). Hits log a breadcrumb and bypass EnvironmentUtils; misses
   * recompute and populate the cache before returning.
   */
  getLunarForecastData(locationInfo = null, mode = null) {
    try {
      // Normalize input for display consistency
      const name = (typeof locationInfo === 'object' && locationInfo !== null) ? locationInfo.name : locationInfo;

      console.log(`> [LUNAR-PRESENTER] Calculating 60-day outlook for ${name || 'Session'} (Dialog 2)`);

      const config = this.getDialogConfig(name, mode);

      // Memo key is stable across rapid dialog re-opens for the same
      // location within the same UTC day. The forecast array is anchored to
      // Date.now() at compute time, so we suffix the key with today's UTC
      // YYYYMMDD — a hit on the next day would otherwise surface yesterday's
      // "Today" highlight (and clip today's index 0 out of the visible
      // window). CacheService caps keys at 250 chars and total cap at 100KB;
      // our payload is well clear of both.
      const coords = config.coords || {};
      const utcDay = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');
      const memoKey = 'LUNAR_FCST_' + utcDay + '_' + (name || 'default').toString().toLowerCase().replace(/\W+/g, '_')
        + '_' + (coords.lat != null ? Number(coords.lat).toFixed(2) : 'x')
        + '_' + (coords.lon != null ? Number(coords.lon).toFixed(2) : 'x')
        + '_' + (config.weatherMode || 'live');

      try {
        const cache = CacheService.getScriptCache();
        const cached = cache.get(memoKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && Array.isArray(parsed.forecast)) {
            console.log(`> [LUNAR-PRESENTER] Cache hit for ${name || 'default'}; skipping 60-day loop`);
            return parsed;
          }
        }
      } catch (e) {
        // Cache lookup is best-effort; fall through to a fresh computation.
        console.warn('[LUNAR-PRESENTER] Memo lookup failed:', e.message);
      }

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

      const result = {
        forecast,
        location: config.location,
        coords: config.coords,
        weatherMode: config.weatherMode,
        timestamp: new Date().toISOString()
      };

      try {
        CacheService.getScriptCache().put(memoKey, JSON.stringify(result), this._CACHE_TTL_S);
      } catch (e) {
        // Caching failure is non-fatal — the caller still gets the fresh result.
        console.warn('[LUNAR-PRESENTER] Memo write failed:', e.message);
      }

      return result;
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
    const target = loc || 
                   (state.result?.weather?.location) || 
                   (state.params?.cityInput) || 
                   (weatherMode === 'mock' ? "🧪 Mock City" : "Selected Location");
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