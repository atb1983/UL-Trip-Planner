/**
 * AstroEvaluator.mjs — Phase 21d migration (classic script → ESM).
 *
 * Replaces AstroEvaluator.js (the pre-migration classic script loaded
 * into the VM via loadScripts()). Migration is pure ESM renames:
 *
 *   1. `const AstroEvaluator = {...}` → `export const ...`. The
 *      object body is byte-identical — the single bare-identifier
 *      read of SkyTimelineUI / globalGetWeatherEmoji stays inside
 *      the `prepare(weatherObj, startIdx, durationHours, isMock,
 *      missionWindow)` method body, so resolution happens at CALL
 *      time when both globals are guaranteed on globalThis:
 *        - `SkyTimelineUI`: a classic-script file (NOT in the
 *          excluded set), loaded by loadScripts() AFTER the
 *          MIGRATED_FILES loop completes. So at .mjs module-
 *          evaluation time, `globalThis.SkyTimelineUI` is still
 *          undefined — but the bare-identifier reference is inside
 *          the prepare() method body, not at module top-level,
 *          which means resolution happens only when Sky Timeline
 *          UI is needed (after loadScripts has populated it).
 *        - `globalGetWeatherEmoji`: exposed by vite.config.mjs's
 *          `ResolvedConfig` injection path (browser) + the
 *          `server/build-html.js` page-bundling path. On the
 *          server runtime, this global is mirrored onto globalThis
 *          by the boot sequence so .mjs module-evaluation doesn't
 *          try to dereference it at top-level (no top-level
 *          references exist in this file; the resolution is purely
 *          call-time inside prepare()).
 *
 *   2. MIGRATED_FILES loop in server.js mirrors the named export
 *      `AstroEvaluator` onto both `context` AND `globalThis`, so
 *      the remaining classic-script consumers (SituationReport
 *      View.js's prepareMissionReport renderer,
 *      Client_ResultDisplay.html's sky-aware flowchart) + future
 *      .mjs code can read it interchangeably.
 *
 *   3. The classic AstroEvaluator.js KEEPS existing on disk in an
 *      "excluded-from-VM" state — same defensive pattern as the
 *      prior 15 Phase-5/6 migrations. No filesystem readers today,
 *      but the parallel pattern keeps the migration consistent.
 *
 * Net effect: zero functional change. The .mjs is the new VM
 * canonical; the .js is the defensive filesystem-reader mirror.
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
