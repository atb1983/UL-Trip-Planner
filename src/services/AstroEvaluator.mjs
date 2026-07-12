/**
 * AstroEvaluator: astronomical calculations and sky timeline preparation.
 *
 * Phase 21d ESM migration — single named export. Bare-identifier reads
 * of `SkyTimelineUI` and `globalGetWeatherEmoji` stay inside
 * `prepare()`'s method body (call-time resolution), so .mjs module-
 * evaluation doesn't try to dereference them before loadScripts /
 * ResolvedConfig has populated globalThis.
 *
 * The classic .js stays on disk in "excluded-from-VM" / defensive-
 * mirror state (same pattern as the other Phase 5/6/20/21 migrations).
 */

/**
 * AstroEvaluator: Handles astronomical calculations and timeline preparation.
 */
export const AstroEvaluator = {
  prepare(weatherObj, startIdx, durationHours, isMock = false, missionWindow = null) {
    const day = weatherObj.days[startIdx];
    const events = (weatherObj.astroEvents || []).map(ev => ({
      ...ev,
      date: (ev.date instanceof Date) ? ev.date : new Date(ev.date)
    }));

    const startTime = (missionWindow && missionWindow.start) ? (missionWindow.start * 1000) : ((startIdx === 0) ? (weatherObj.dt * 1000) : (day.dt * 1000));
    const endTime = (missionWindow && missionWindow.end) ? (missionWindow.end * 1000) : (startTime + (durationHours * 3600000));

    // Find all events occurring within the mission's precise temporal window
    const activeEvents = events.filter(ev => {
      const et = ev.date.getTime();
      return et >= startTime && et <= endTime;
    });

    // The "Primary" event for the UI headers and Journal should be one that actually happens during the mission
    const primaryEvent = activeEvents.length > 0 ? activeEvents[0] : null;

    let primaryAstroEventSummary = 'No special events.';
    if (primaryEvent) {
      const d = primaryEvent.date;
      const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
      primaryAstroEventSummary = primaryEvent.name + (hasTime ? ` @ ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}` : '');
    } else if (events.length > 0) {
      primaryAstroEventSummary = "No active events in mission window.";
    }

    const missionHourlyData = (weatherObj.missionSlots || []).map(slot => ({
      slot: slot,
      time: new Date(slot.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
      dt: slot.dt
    }));

    const skyTimelineHtml = SkyTimelineUI.render(
      missionHourlyData,
      day.sunsetRaw,
      day.sunriseRaw,
      weatherObj.moonPhase,
      weatherObj.coord || { lat: 40.41, lon: -3.70 },
      events,
      globalGetWeatherEmoji,
      durationHours,
      weatherObj.location,
      isMock,
      missionWindow
    );

    return { primaryEvent, activeEvents, primaryAstroEventSummary, skyTimelineHtml };
  }
};
