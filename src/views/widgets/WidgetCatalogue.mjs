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

  WR.registerMeta('TodayWeather', {
    label: 'Today\'s Weather', icon: '🌡️', accent: '#3b82f6',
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
    desc: 'Pre-trip checklist, packing summary, and route overview.'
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

  WR.registerMeta('GearCloset', {
    label: 'Gear Closet', icon: '🎒', accent: '#a78bfa',
    category: 'gear', type: 'grid',
    desc: 'Your personal gear catalog and pack weight tracker.',
    pluginId: 'gearInventory'
  });

  WR.registerMeta('GearPack', {
    label: 'Gear Pack', icon: '🎒', accent: '#06b6d4',
    category: 'gear', type: 'grid',
    desc: 'Weather-driven gear recommendations with MUST/AUTO badges.',
    pluginId: 'gearInventory'
  });

  WR.registerMeta('GearWeight', {
    label: 'Gear Weight', icon: '⚖️', accent: '#10b981',
    category: 'gear', type: 'side',
    desc: 'Pack weight breakdown with carry/worn/consumable comparison.'
  });

  WR.registerMeta('GearCategory', {
    label: 'Per Category', icon: '📊', accent: '#f59e0b',
    category: 'gear', type: 'side',
    desc: 'Per-category packing progress bars.'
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

  WR.registerMeta('Support', {
    label: 'Support the App', icon: '☕', accent: '#f59e0b',
    category: 'activity', type: 'grid',
    desc: 'Support the Trip Dialed project with a coffee donation.',
    pluginId: 'donate'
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
    label: 'Location Info', icon: '📍', accent: '#10b981',
    category: 'cond', type: 'grid',
    desc: 'Compact location info with Wikipedia summary and photo.',
    pluginId: 'map'
  });

  WR.registerMeta('Pitch', {
    label: 'Pitch Guide', icon: '🏕️', accent: '#06b6d4',
    category: 'cond', type: 'grid',
    desc: 'Wind-optimized tent placement guide with quality score and campsite conditions.',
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


  WR.registerMeta('PackWeightSummary', {
    label: 'Pack Weight', icon: '⚖️', accent: '#a78bfa',
    category: 'gear', type: 'grid',
    desc: 'Quick pack weight total and carry/worn/consumable breakdown.',
    pluginId: 'gearInventory'
  });

  WR.registerMeta('ElevationProfile', {
    label: 'Elevation Profile', icon: '⛰️', accent: '#f59e0b',
    category: 'activity', type: 'grid',
    desc: 'Elevation gain/loss preview for your most recent saved route.',
    pluginId: 'map'
  });

  WR.registerMeta('HydrationTracker', {
    label: 'Hydration', icon: '💧', accent: '#3b82f6',
    category: 'activity', type: 'grid',
    desc: 'Daily water target, rate, and electrolytes for your next trip.',
    pluginId: 'nutrition'
  });

  WR.registerMeta('Forecast', {
    label: 'Weather Window', icon: '🌤️', accent: '#3b82f6',
    category: 'cond', type: 'grid',
    desc: 'Multi-day forecast with temperature trends and precipitation outlook.',
    pluginId: 'weather'
  });

  WR.registerMeta('SavedRoutes', {
    label: 'Saved Routes', icon: '📂', accent: '#10b981',
    category: 'activity', type: 'grid',
    desc: 'Quick overview of your saved routes with route count and recent activity.',
    pluginId: 'savedRoutes'
  });

  // ── Active Trip workspace widgets ──────────────────────────────────
  // These appear in the ActiveTripView overview grid.

  WR.registerMeta('Insights', {
    label: 'Trip Insights & Warnings', icon: '🛡️', accent: '#06b6d4',
    category: 'activity', type: 'grid',
    desc: 'Tactical warnings, advisories, and safety highlights for your trip.',
    pluginId: 'insights'
  });

  WR.registerMeta('Score', {
    label: 'Trip Score', icon: '🛡️', accent: '#10b981',
    category: 'activity', type: 'grid',
    desc: 'Weather safety score with wind, rain, and temperature deductions.',
    pluginId: 'system'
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

})();
