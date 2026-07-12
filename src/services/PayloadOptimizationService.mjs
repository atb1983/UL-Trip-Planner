/**
 * src/services/PayloadOptimizationService.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5: GAS-to-Node migration — ESM conversion.
 *
 * Pure logic — no GAS-only globals. Aggressively prunes result objects
 * to stay under the 50–100 KB Google Apps Script execution/serialization
 * limit (the same limit still applies in the Node-Express world for
 * /api/rpc response bodies).
 *
 * Backwards compat: server.js mirrors the export onto `context.X` and
 * `globalThis.X` so un-migrated classic scripts (MissionPlanner.js's
 * `PayloadOptimizationService.optimize(finalResult, startIdx)` call)
 * keep working without any change.
 */
export const PayloadOptimizationService = {
  /**
   * Prunes a mission result object to its absolute essentials for client-side rendering.
   * @param {Object} res - The final mission result object.
   * @param {number} startIdx - The index of the selected mission start day.
   */
  optimize(res, startIdx) {
    if (!res) return;

    if (res.weather) {
      // Flatten coords for easier access and consistency
      res.weather.coord = res.weather.rawOpenWeatherMapData?.current?.coord || res.weather.rawOpenWeatherMapData?.coord;

      // Remove heavy raw data structures (API responses)
      delete res.weather.rawOpenWeatherMapData;

      if (res.weather.days) {
        res.weather.days.forEach((day, idx) => {
          // Keep hourly data only for the selected mission day block.
          // This data is required for Sky Timeline and Trends graphs.
          // Pruning non-mission days significantly reduces payload weight.
          if (idx !== startIdx) {
            delete day.hourly;
          }
        });
      }

      // Prune astroEvents: Dates must be strings to prevent serialization failure,
      // and limit quantity to save bytes.
      if (res.weather.astroEvents) {
        res.weather.astroEvents = res.weather.astroEvents.slice(0, 10).map(ev => {
          const d = (ev.date instanceof Date) ? ev.date : new Date(ev.date);
          return {
            name: ev.name,
            date: isNaN(d.getTime()) ? "" : d.toISOString(),
            type: ev.type
          };
        });
      }

      // Remove redundant data used for intermediate calculations
      delete res.weather.missionSlots;
    }

    // Clean up briefing data structures already rendered to HTML
    if (res.briefing) {
      if (res.briefing.currentWeather?.event?.date instanceof Date) {
        res.briefing.currentWeather.event.date = res.briefing.currentWeather.event.date.toISOString();
      }
      delete res.briefing.sections;
    }
    delete res.missionSlots;
  }
};
