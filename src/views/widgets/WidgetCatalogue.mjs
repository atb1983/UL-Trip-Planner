/**
 * WidgetCatalogue.mjs — CANONICAL metadata source for all widgets.
 * ===================================================================
 *
 * Registers display metadata (label, icon, accent, category, type, desc)
 * for every widget into the WidgetRegistry. Both the Widget Gallery
 * (WidgetsPanel.html) and the Inspector Panel (WidgetPanel.mjs) read
 * from WidgetRegistry.getAllMeta() instead of maintaining separate
 * hardcoded arrays.
 *
 * Conventions:
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Singleton IIFE that calls WidgetRegistry.registerMeta() for each widget.
 *   - Widget name matches data-widget="..." attribute used in DashboardView / ActiveTripView.
 *   - Must be included AFTER WidgetRegistry.mjs and BEFORE any consumer reads from the registry.
 *
 * Singleton per registered widget name (each data-widget value appears at most once
 * in either the Dashboard or ActiveTrip grid — exceptions are noted inline).
 *
 * @see WidgetRegistry.registerMeta() — same file, lower line number
 * @see WidgetsPanel.html — reads from WidgetRegistry.getAllMeta()
 * @see WidgetPanel.mjs — reads from WidgetRegistry.getAllMeta()
 */

(function () {
  'use strict';

  var WR = (typeof window !== 'undefined' && window.WidgetRegistry &&
            typeof window.WidgetRegistry.registerMeta === 'function')
           ? window.WidgetRegistry
           : null;

  if (!WR) return; // Registry not ready — catalogue will be empty. This is safe;
                    // consumers should handle empty results gracefully.

  // ── Dashboard grid widgets ───────────────────────────────────────────
  // These appear in the dashboard's 3-column widget grid (data-widget in
  // DashboardView.html / DashboardView.mjs).

  WR.registerMeta('Conditions', {
    label: 'Conditions', icon: '🌡️', accent: '#3b82f6',
    category: 'cond', type: 'grid',
    desc: 'Hourly weather, wind, and atmospheric conditions at your location.',
    pluginId: 'weather'
  });

  WR.registerMeta('LastAdventure', {
    label: 'Last Adventure', icon: '🏔️', accent: '#10b981',
    category: 'activity', type: 'grid',
    desc: 'Summary card of your most recent completed trip.'
  });

  WR.registerMeta('LifetimeStats', {
    label: 'Lifetime Stats', icon: '📊', accent: '#a78bfa',
    category: 'gear', type: 'grid',
    desc: 'Cumulative trip stats: total distance, trips, and adventure summary.',
    pluginId: 'lifetime'
  });

  WR.registerMeta('Inspiration', {
    label: 'Inspiration Card', icon: '✨', accent: '#f59e0b',
    category: 'activity', type: 'grid',
    desc: 'Featured trail recommendations, seasonal ideas, and nearby hikes.',
    pluginId: 'inspiration'
  });

  WR.registerMeta('Tips', {
    label: 'Travel Tips', icon: '💡', accent: '#14b8a6',
    category: 'activity', type: 'grid',
    desc: 'Safety checklists, tactical warnings, and travel preparation advice.',
    pluginId: 'tips'
  });

  WR.registerMeta('TripPrep', {
    label: 'Trip Prep', icon: '🗺️', accent: '#6366f1',
    category: 'activity', type: 'grid',
    desc: 'Pre-trip checklist, packing summary, and route overview.',
    hideDefault: true
  });

  WR.registerMeta('TripQuick', {
    label: 'Trip Quick', icon: '⚡', accent: '#059669',
    category: 'activity', type: 'grid',
    desc: 'One-tap actions: plan, navigate, log — always at hand.',
    hideDefault: true
  });

  WR.registerMeta('FavouritesRotor', {
    label: 'Favourites Rotor', icon: '⭐', accent: '#06b6d4',
    category: 'activity', type: 'grid',
    desc: 'Rotating showcase of your starred locations, sorted by distance.',
    pluginId: 'locations'
  });

  WR.registerMeta('TripHistory', {
    label: 'Trip History', icon: '📜', accent: '#94a3b8',
    category: 'activity', type: 'grid',
    desc: 'Timeline of completed trips with activity, distance, and stats.',
    pluginId: 'history'
  });

  WR.registerMeta('LunarPhase', {
    label: 'Lunar Phase', icon: '🌙', accent: '#3b82f6',
    category: 'activity', type: 'grid',
    desc: 'Current moon phase, illumination, and next phase transition.',
    pluginId: 'lunar'
  });

  WR.registerMeta('GearChecklist', {
    label: 'Gear Checklist', icon: '✅', accent: '#059669',
    category: 'gear', type: 'grid',
    desc: 'Essential gear checklist with check/uncheck tracking.',
    pluginId: 'gearInventory'
  });

  WR.registerMeta('GearCloset', {
    label: 'Gear Closet', icon: '🎒', accent: '#a78bfa',
    category: 'gear', type: 'grid',
    desc: 'Your personal gear catalog and pack weight tracker.',
    pluginId: 'gearInventory'
  });

  WR.registerMeta('MissionTips', {
    label: 'Trail Tips', icon: '💡', accent: '#f59e0b',
    category: 'activity', type: 'grid',
    desc: 'Rotating ultralight backpacking tips and advice.'
  });

  WR.registerMeta('DiscoveryRotor', {
    label: 'Discovery Rotor', icon: '🧭', accent: '#f59e0b',
    category: 'activity', type: 'grid',
    desc: 'Nearest-first rotating showcase of saved locations with rich previews.',
    pluginId: 'locations'
  });

  WR.registerMeta('Sponsor', {
    label: 'Sponsored Gear', icon: '💎', accent: '#f43f5e',
    category: 'activity', type: 'grid',
    desc: 'Curated sponsor gear carousel with shop links and recommendations.',
    pluginId: 'sponsorslideshow'
  });

  WR.registerMeta('UserLocation', {
    label: 'My Location', icon: '📍', accent: '#3b82f6',
    category: 'cond', type: 'grid',
    desc: 'Your saved home location with quick-set CTA.'
  });

  WR.registerMeta('DashboardMap', {
    label: 'Dashboard Map', icon: '🗺️', accent: '#10b981',
    category: 'activity', type: 'grid',
    desc: 'Interactive topographic map preview with route polyline.',
    pluginId: 'map'
  });

  WR.registerMeta('Pitch', {
    label: 'Pitch Assistant', icon: '🏕️', accent: '#06b6d4',
    category: 'activity', type: 'grid',
    desc: 'Tent pitch analysis with wind protection, level ground, and view scoring.',
    pluginId: 'pitch'
  });

  WR.registerMeta('Achievements', {
    label: 'Achievements', icon: '🏆', accent: '#f59e0b',
    category: 'gear', type: 'grid',
    desc: 'Milestones, badges, and adventure goals tracker.'
  });

  WR.registerMeta('Skyline', {
    label: 'Skyline', icon: '🌄', accent: '#06b6d4',
    category: 'activity', type: 'grid',
    desc: 'Sunrise/sunset timeline and golden-hour windows for your location.'
  });

  // ── Active Trip workspace widgets ──────────────────────────────────
  // These appear in the ActiveTripView overview grid.

  WR.registerMeta('Insights', {
    label: 'Insights & Trends', icon: '📈', accent: '#a78bfa',
    category: 'gear', type: 'grid',
    desc: 'Pace metrics, gear efficiency ratios, and elevation gain analytics.',
    pluginId: 'insights'
  });

  WR.registerMeta('Score', {
    label: 'Trip Score', icon: '📊', accent: '#06b6d4',
    category: 'activity', type: 'grid',
    desc: 'Safety, gear-readiness, and planning completeness score.'
  });

  WR.registerMeta('Today', {
    label: "Today's Plan", icon: '📋', accent: '#10b981',
    category: 'activity', type: 'grid',
    desc: "Today's itinerary, waypoints, and scheduled activities."
  });

  WR.registerMeta('Timer', {
    label: 'Trip Timer', icon: '⏱️', accent: '#f59e0b',
    category: 'activity', type: 'grid',
    desc: 'Elapsed time tracker with split/lap recording.'
  });

  WR.registerMeta('Weather', {
    label: 'Weather Snapshot', icon: '🌡️', accent: '#3b82f6',
    category: 'cond', type: 'grid',
    desc: 'Live local forecast with sunrise, sunset, and conditions.',
    pluginId: 'weather'
  });

  WR.registerMeta('Gear', {
    label: 'Gear Overview', icon: '🎒', accent: '#a78bfa',
    category: 'gear', type: 'grid',
    desc: 'Pack weight breakdown and worn/carried gear summary.',
    pluginId: 'gearInventory'
  });

  WR.registerMeta('Hydration', {
    label: 'Hydration Tracker', icon: '💧', accent: '#06b6d4',
    category: 'activity', type: 'grid',
    desc: 'Water consumption log with daily intake target tracking.'
  });

  WR.registerMeta('Map', {
    label: 'Active Trip Map', icon: '🗺️', accent: '#10b981',
    category: 'activity', type: 'grid',
    desc: 'Topographic map with planned route, waypoints, and GPX overlay.',
    pluginId: 'map'
  });

  WR.registerMeta('Celestial', {
    label: 'Celestial Outlook', icon: '🔭', accent: '#a78bfa',
    category: 'cond', type: 'grid',
    desc: 'Sun arc curve, moon phase calendar & meteor shower alerts.',
    pluginId: 'celestial'
  });

  WR.registerMeta('Debrief', {
    label: 'Trip Debrief', icon: '📝', accent: '#94a3b8',
    category: 'activity', type: 'grid',
    desc: 'Post-trip log notes, photo attachments, and gear performance ratings.'
  });

  // ── Floating widgets ──────────────────────────────────────────────────
  // These are not in the dashboard/workspace grid — they float as overlays
  // or appear in side panels. They are still registered so they show up in
  // the gallery and inspector catalogues.

  WR.registerMeta('WeatherFull', {
    label: 'Weather Outlook', icon: '☀️', accent: '#3b82f6',
    category: 'cond', type: 'floating',
    desc: 'Live local forecast with sunrise, sunset, humidity & UV index.',
    pluginId: 'weather'
  });

  WR.registerMeta('LunarPhaseFull', {
    label: 'Lunar & Dark Sky', icon: '🌙', accent: '#a78bfa',
    category: 'cond', type: 'floating',
    desc: '30-day lunar illumination grid & dark-sky window calendar.',
    pluginId: 'lunar'
  });

  WR.registerMeta('CelestialFull', {
    label: 'Nearest Astro Event', icon: '🔭', accent: '#a78bfa',
    category: 'cond', type: 'floating',
    desc: 'Next ISS pass, meteor showers, and dark-sky windows.',
    pluginId: 'celestial'
  });

  WR.registerMeta('ConditionsFull', {
    label: 'Weather Conditions', icon: '🌡️', accent: '#3b82f6',
    category: 'cond', type: 'floating',
    desc: 'Real-time hourly weather with wind vector graphics & precipitation.',
    pluginId: 'weather'
  });

  WR.registerMeta('InspirationFull', {
    label: 'Adventure Inspiration', icon: '🌄', accent: '#10b981',
    category: 'trip', type: 'floating',
    desc: 'Curated routes, destinations, and seasonal ideas.',
    pluginId: 'inspiration'
  });

  WR.registerMeta('SponsorFull', {
    label: 'Sponsored Gear', icon: '💎', accent: '#ec4899',
    category: 'gear', type: 'floating',
    desc: 'Curated sponsor gear carousel with shop links.',
    pluginId: 'sponsorslideshow'
  });

  WR.registerMeta('GearChecklistFull', {
    label: 'Gear Checklist', icon: '🎒', accent: '#06b6d4',
    category: 'gear', type: 'floating',
    desc: 'Packed / ready progress for every gear item.',
    pluginId: 'gearInventory'
  });

  WR.registerMeta('GearClosetFull', {
    label: 'Gear Closet Prompt', icon: '🧥', accent: '#a78bfa',
    category: 'gear', type: 'floating',
    desc: 'Progressive gear-closet onboarding and completion hints.',
    pluginId: 'gearInventory'
  });

  WR.registerMeta('MissionTipsFull', {
    label: 'Mission Tips', icon: '💡', accent: '#f59e0b',
    category: 'system', type: 'floating',
    desc: 'Contextual advice based on current conditions and gear.',
    pluginId: 'tips'
  });

  WR.registerMeta('DiscoveryFull', {
    label: 'Discovery Rotor', icon: '🧭', accent: '#f59e0b',
    category: 'trip', type: 'floating',
    desc: 'Nearest-first showcase of saved locations with rich previews.',
    pluginId: 'locations'
  });

  WR.registerMeta('FavouritesFull', {
    label: 'Favourite Locations', icon: '⭐', accent: '#f59e0b',
    category: 'trip', type: 'floating',
    desc: 'Starred places with one-tap plan-trip actions.',
    pluginId: 'locations'
  });

  WR.registerMeta('TripHistoryFull', {
    label: 'Trip History Timeline', icon: '📜', accent: '#94a3b8',
    category: 'trip', type: 'floating',
    desc: 'Chronological timeline of completed adventures with total stats.',
    pluginId: 'history'
  });

  WR.registerMeta('TripQuickFull', {
    label: 'Quick Actions', icon: '⚡', accent: '#06b6d4',
    category: 'system', type: 'floating',
    desc: 'One-tap shortcuts for common trip workflows.'
  });

  WR.registerMeta('TripPrepFull', {
    label: 'Trip Prep Guide', icon: '🗺️', accent: '#6366f1',
    category: 'trip', type: 'floating',
    desc: 'Pre-trip checklist, water plan, and route readiness score.'
  });

  WR.registerMeta('LifetimeStatsFull', {
    label: 'Lifetime Metrics', icon: '🏆', accent: '#3b82f6',
    category: 'trip', type: 'floating',
    desc: 'Total trips, distance, and elevation across all time.',
    pluginId: 'lifetime'
  });

  WR.registerMeta('ScoreFull', {
    label: 'Score Details', icon: '📊', accent: '#06b6d4',
    category: 'trip', type: 'floating',
    desc: 'Detailed trip score breakdown across safety, gear, and planning.'
  });

  WR.registerMeta('SkylineFull', {
    label: 'Skyline Timeline', icon: '🌄', accent: '#06b6d4',
    category: 'cond', type: 'floating',
    desc: 'Sunrise/sunset timeline with golden-hour and blue-hour windows.'
  });

  WR.registerMeta('MapFull', {
    label: 'Map Overview', icon: '🗺️', accent: '#10b981',
    category: 'trip', type: 'floating',
    desc: 'Interactive topographic map with full route polyline.',
    pluginId: 'map'
  });

  WR.registerMeta('InsightsFull', {
    label: 'Insights & Trends', icon: '📈', accent: '#a78bfa',
    category: 'analytics', type: 'floating',
    desc: 'Pace metrics, gear efficiency ratios, and elevation gain analytics.',
    pluginId: 'insights'
  });

  WR.registerMeta('DebriefFull', {
    label: 'Trip Debrief & Notes', icon: '📝', accent: '#94a3b8',
    category: 'analytics', type: 'floating',
    desc: 'Post-trip log notes, photo attachments, and gear performance ratings.'
  });

  WR.registerMeta('JournalFull', {
    label: 'Trip Journal', icon: '📓', accent: '#a78bfa',
    category: 'trip', type: 'floating',
    desc: 'Trip journal with timeline entries, photos, and waypoint notes.'
  });

  WR.registerMeta('PitchFull', {
    label: 'Pitch Analysis', icon: '🏕️', accent: '#06b6d4',
    category: 'trip', type: 'floating',
    desc: 'Tent pitch assessment with wind protection and ground scoring.',
    pluginId: 'pitch'
  });

  WR.registerMeta('HydrationFull', {
    label: 'Hydration Log', icon: '💧', accent: '#06b6d4',
    category: 'activity', type: 'floating',
    desc: 'Full hydration history with per-day intake tracking.'
  });

  WR.registerMeta('TimerFull', {
    label: 'Timer Log', icon: '⏱️', accent: '#f59e0b',
    category: 'activity', type: 'floating',
    desc: 'Detailed elapsed time log with split/lap history.'
  });

  WR.registerMeta('TodayFull', {
    label: "Today's Full Plan", icon: '📋', accent: '#10b981',
    category: 'activity', type: 'floating',
    desc: "Complete today's itinerary with all waypoints and notes."
  });

  WR.registerMeta('GearFull', {
    label: 'Gear Details', icon: '🎒', accent: '#a78bfa',
    category: 'gear', type: 'floating',
    desc: 'Full pack breakdown with individual item weights and categories.',
    pluginId: 'gearInventory'
  });

  WR.registerMeta('AchievementsFull', {
    label: 'Achievements Detail', icon: '🏆', accent: '#f59e0b',
    category: 'gear', type: 'floating',
    desc: 'Full achievement list with progress bars and unlock criteria.'
  });

  WR.registerMeta('LastAdventureFull', {
    label: 'Last Adventure Detail', icon: '🏔️', accent: '#10b981',
    category: 'trip', type: 'floating',
    desc: 'Detailed view of your most recent completed trip with full stats.'
  });

  WR.registerMeta('TipsFull', {
    label: 'Tips & Advice', icon: '💡', accent: '#14b8a6',
    category: 'system', type: 'floating',
    desc: 'Full tips catalogue with safety, gear, and tactical advice.',
    pluginId: 'tips'
  });

})();
