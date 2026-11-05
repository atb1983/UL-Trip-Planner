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
 *   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge assignments kept for legacy callers.
 *   - Real ESM module (PR-R4.5 Slice 1) that calls WidgetRegistry.registerMeta() for each widget.
 *   - Widget name matches data-widget="..." attribute used in DashboardView / ActiveTripView.
 *   - Must be included AFTER WidgetRegistry.mjs and BEFORE any consumer reads from the registry.
 *
 * Singleton per registered widget name (each data-widget value appears at most once
 * in either the Dashboard or ActiveTrip grid — exceptions are noted inline).
 * The dashboard Discovery/Favourites rotor widgets were retired; the full
 * DiscoveryPanel and FavouritesPanel remain registered separately.
 *
 * @see WidgetRegistry.registerMeta() — same file, lower line number
 * @see WidgetsPanel.html — reads from WidgetRegistry.getAllMeta()
 * @see WidgetPanel.mjs — reads from WidgetRegistry.getAllMeta()
 */

  'use strict';

  var WR = (typeof window !== 'undefined' && window.WidgetRegistry &&
            typeof window.WidgetRegistry.registerMeta === 'function')
           ? window.WidgetRegistry
           : null;

  if (WR) { // Registry not ready → catalogue stays empty. Consumers handle empty results gracefully.

  // ── Dashboard grid widgets ───────────────────────────────────────────
  // These appear in the dashboard's 3-column widget grid (data-widget in
  // DashboardView.html / DashboardView.mjs).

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
    // Discovery absorbed the retired Inspiration plugin (2026-08).
    pluginId: 'discovery'
  });

  // OWNER: `travelHelper` — the `tips` plugin was retired into it (user
  // decision 2026-10-18), so this id is the gate that decides whether the
  // dashboard carousel mounts. Naming the retired id here would fail closed
  // (`globalIsPluginEnabled('tips')` is false now — the id is no longer in the
  // generated plugin list), which is the Water Radar bug class: the registry
  // clears the slot on every surface and the card silently never mounts.
  WR.registerMeta('Tips', {
    label: 'Travel Tips', icon: '💡', accent: '#14b8a6',
    category: 'activity', type: 'grid',
    desc: 'Safety checklists, tactical warnings, and travel preparation advice.',
    pluginId: 'travelHelper'
  });

  WR.registerMeta('TripDialer', {
    // Brand name is "Trip Dialer" (the widget's own renderers, the Briefing
    // companion card, and the plugin id all use it) — the old marketing
    // "Mission Guide & Prep" label only ever appeared in the customize menus
    // (user report).
    label: 'Trip Dialer', icon: '🚀', accent: '#6366f1',
    category: 'activity', type: 'grid',
    desc: 'Adaptive mission control, proactive trail suggestions, and readiness radar.',
    pluginId: 'tripDialer',
    // Dependency-refresh rule: readiness + suggestions read live weather and
    // the gear checklist — re-render when those plugins refresh or toggle.
    dependsOn: ['weather', 'gearManager']
  });

  WR.registerMeta('TripHistory', {
    label: 'Trip History', icon: '📜', accent: '#94a3b8',
    category: 'activity', type: 'grid',
    desc: 'Timeline of completed trips with activity, distance, and stats.',
    pluginId: 'history'
  });

  WR.registerMeta('Journal', {
    label: 'Trip Journal', icon: '📓', accent: '#06b6d4',
    category: 'activity', type: 'grid',
    desc: 'Your personal trip journal with day-by-day notes, moods, and highlights.',
    pluginId: 'journal',
    // Trip Journal is Pro-tier (user request 2026-08) — matches
    // fixtures/plugin-surfaces.json5 and the gallery catalogue.
    tier: 'pro'
  });

  // CORE recap widget (user request 2026-11): the finished trip's Trip Summary
  // is registered by TripSummaryWidget.mjs and mounted into #slot-summary-at.
  // pluginId 'system' is the point — with 'journal' here the registry cleared
  // the recap slot whenever the journal plugin was switched off.
  WR.registerMeta('TripSummary', {
    label: 'Trip Summary', icon: '🗂️', accent: '#475569',
    category: 'trips', type: 'grid',
    desc: 'Read-only recap of a finished trip: facts, records and the trip insight.',
    pluginId: 'system'
  });

  WR.registerMeta('Notes', {
    label: 'My Notes', icon: '📝', accent: '#06b6d4',
    category: 'planning', type: 'grid',
    desc: 'Quick trip notes and reminders.'
  });

  WR.registerMeta('LunarPhase', {
    label: 'Lunar Phase', icon: '🌙', accent: '#3b82f6',
    category: 'activity', type: 'grid',
    desc: 'Current moon phase, illumination, and next phase transition.',
    pluginId: 'lunar', tier: 'pro'
  });

  WR.registerMeta('GearCloset', {
    label: 'Gear Closet', icon: '🎒', accent: '#a78bfa',
    category: 'gear', type: 'grid',
    desc: 'Your personal gear catalog and pack weight tracker.',
    pluginId: 'gearManager'
  });

  WR.registerMeta('GearPack', {
    label: 'Gear Pack', icon: '🎒', accent: '#06b6d4',
    category: 'gear', type: 'grid',
    desc: 'Weather-driven gear recommendations with REQUIRED/AUTO badges.',
    // Gear Pack is gearManager-owned (user request 2026-08): with the
    // pro-tier gearManager plugin disabled, the pack must NOT mount on the
    // Active Trip — the registry's _pluginUnavailable gate clears its slot
    // like every other plugin-owned widget, and the AT arrange + step
    // layout keep the empty slot hidden so a mid-session plugin toggle can
    // never flash the card.
    pluginId: 'gearManager',
    // Dependency-refresh rule: weather-driven recommendations — re-render
    // when weather or gearManager refreshes or toggles.
    dependsOn: ['weather', 'gearManager']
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

  // OWNER: `travelHelper` (moved from `tips`, user decision 2026-10-18). This
  // pluginId is the WidgetRegistry's own gate (`_pluginUnavailable` clears the
  // slot when the plugin is off), so it MUST name the plugin that declares
  // slot-mission-tips-at in fixtures/plugin-surfaces.json5 — a wrong id here is
  // the Water Radar bug class: the gate fails closed and the card never mounts.
  WR.registerMeta('TrailTips', {
    label: 'Trail Tips', icon: '💡', accent: '#f59e0b',
    category: 'activity', type: 'grid',
    desc: 'Rotating ultralight backpacking tips and advice.',
    pluginId: 'travelHelper'
  });

  WR.registerMeta('Support', {
    label: 'Support the App', icon: '☕', accent: '#f59e0b',
    category: 'activity', type: 'grid',
    desc: 'Support the Trip Dialed project with a coffee donation.',
    pluginId: 'system'
  });

  WR.registerMeta('Sponsor', {
    label: 'Sponsored Gear', icon: '💎', accent: '#f43f5e',
    category: 'activity', type: 'grid',
    desc: 'Curated sponsor gear carousel with shop links and recommendations.',
    pluginId: 'sponsorslideshow'
  });

  WR.registerMeta('DashboardMap', {
    // The dashboard's map card shows the user's SAVED place, so it is the home
    // base — and it is the one name the app uses for that (2026-09 rename).
    // This label is user-visible: the dashboard customize menu prints
    // `meta.label` for every widget row.
    label: 'Home base', icon: '📍', accent: '#10b981',
    category: 'cond', type: 'grid',
    desc: 'Compact location info with Wikipedia summary and photo.',
    pluginId: 'map'
  });

  WR.registerMeta('Pitch', {
    label: 'Pitch Guide', icon: '🏕️', accent: '#06b6d4',
    category: 'cond', type: 'grid',
    desc: 'Wind-optimized tent placement guide with quality score and campsite conditions.',
    // Standalone Pro plugin (2026-08 restore): Pitch Guide owns its own
    // toggle again (fixtures/plugin-surfaces.json5 id 'pitch', tier pro).
    // It still reads live weather from the weather plugin's service, but
    // disabling weather only degrades it to sample data — the pitch
    // toggle is the single ownership gate.
    pluginId: 'pitch',
    // Dependency-refresh rule: the pitch score reads live weather —
    // re-render when the weather plugin refreshes.
    dependsOn: ['weather']
  });

  WR.registerMeta('Achievements', {
    label: 'Achievements', icon: '🏆', accent: '#f59e0b',
    category: 'gear', type: 'grid',
    desc: 'Milestones, badges, and adventure goals tracker.',
    pluginId: 'achievements'
  });

  WR.registerMeta('Skyline', {
    label: 'Skyline', icon: '🌄', accent: '#06b6d4',
    category: 'activity', type: 'grid',
    desc: 'Sunrise/sunset timeline and golden-hour windows for your location.',
    tier: 'pro', pluginId: 'sky'
  });


  WR.registerMeta('PackWeightSummary', {
    label: 'Pack Weight', icon: '⚖️', accent: '#a78bfa',
    category: 'gear', type: 'grid',
    desc: 'Quick pack weight total and carry/worn/consumable breakdown.',
    pluginId: 'gearManager'
  });

  WR.registerMeta('ElevationProfile', {
    label: 'Elevation Profile', icon: '⛰️', accent: '#f59e0b',
    category: 'activity', type: 'grid',
    desc: 'Elevation gain/loss preview for your most recent saved route.',
    pluginId: 'map', tier: 'pro', galleryFeatured: true
  });

  // User request (2026-08): the legacy Hydration widget (HydrationWidget /
  // HydrationFullWidget) is RETIRED — HydrationTracker is the canonical
  // hydration surface and the only one registered.
  WR.registerMeta('HydrationTracker', {
    label: 'Hydration & Nutrition', icon: '💧', accent: '#3b82f6',
    category: 'activity', type: 'grid',
    desc: 'Daily water target, electrolytes, and calorie estimate for your next trip.',
    // Owning plugin is `hydrationNutrition` — the SAME owner its own catalogue
    // entry above states for slot-hydration, and the plugin
    // fixtures/plugin-surfaces.json5 declares for both hydration slots (and for
    // the rail tab and the planner panel) since 2026-10. This meta said
    // 'weather', which is what put "Weather plugin" under the meal planner's
    // sheet: the footer resolves a panel's owner through the widget registry.
    // The dependency is unchanged and stated below — the estimate reads the
    // forecast, so a weather refresh still repaints it, and `hydrationNutrition`
    // itself REQUIRES weather, so switching the forecast off still hides it.
    pluginId: 'hydrationNutrition', tier: 'pro', galleryFeatured: true,
    // Dependency-refresh rule: this widget reads live weather data, so it
    // must re-render when the weather plugin refreshes or toggles.
    dependsOn: ['weather']
  });

  WR.registerMeta('NearbyTrails', {
    label: 'Nearby Trails POIs', icon: '📍', accent: '#34d399',
    category: 'activity', type: 'grid',
    desc: 'Nearby trail waypoints: water, shelter, campsites, and food sources with carry recommendations.',
    // MAP-owned (user request 2026-09): the radar surfaces the route's
    // water/food points — typed from the designer and shown on the in-app
    // Map — so its single owning toggle is the In-App Map plugin (matches
    // the AT arrange gate atMapPluginEnabled + the AT test contract). It
    // still READS the hydration scenario pace for the carry line, so the
    // weather dependency below is a REFRESH coupling only — weather off
    // hides no map-owned surface, it just drops the carry estimate.
    pluginId: 'map', tier: 'pro',
    dependsOn: ['weather']
  });

  WR.registerMeta('Forecast', {
    label: 'Weather Window', icon: '🌤️', accent: '#3b82f6',
    category: 'cond', type: 'grid',
    desc: 'Multi-day forecast with temperature trends and precipitation outlook.',
    pluginId: 'weather',
    dependsOn: ['weather']
  });

  WR.registerMeta('WeatherTimeline', {
    label: 'Timeline', icon: '📊', accent: '#38bdf8',
    category: 'cond', type: 'grid',
    desc: 'Hourly temperature wave, rain & wind gust timeline with depart & camp window pins.',
    pluginId: 'weather',
    dependsOn: ['weather']
  });

  WR.registerMeta('SavedRoutes', {
    label: 'Saved Routes', icon: '📂', accent: '#10b981',
    category: 'activity', type: 'grid',
    desc: 'Quick overview of your saved routes with route count and recent activity.',
    pluginId: 'map', tier: 'pro', galleryFeatured: true
  });

  // Active Trip route surface (user request): shows the trip's loaded
  // saved route / start → destination → waypoints on a mini map with
  // waypoint pills + stats. MAP-owned (user request: "Trip Route should be
  // map owned") — it renders a Leaflet map + tiles, so it hides with the
  // Map plugin like ElevationProfile does. Same map-plugin / pro pairing
  // as its sibling AT route surface.
  WR.registerMeta('TripRoute', {
    label: 'Trip Route', icon: '🗺️', accent: '#10b981',
    category: 'trips', type: 'grid',
    desc: 'This trip\'s route on a mini map with waypoint pills and distance / ascent / duration stats.',
    pluginId: 'map', tier: 'pro'
  });

  // ── Active Trip workspace widgets ──────────────────────────────────
  // These appear in the ActiveTripView overview grid.

  WR.registerMeta('Insights', {
    label: 'Trip Insights & Warnings', icon: '🛡️', accent: '#06b6d4',
    category: 'activity', type: 'grid',
    desc: 'Tactical warnings, advisories, and safety highlights for your trip.',
    // User request (2026-08): the Trip Insights widget gates on the
    // `insights` plugin toggle — when the plugin is disabled the widget
    // slot clears (WidgetRegistry._pluginUnavailable gate) and the AT-25
    // inspector panel hides. Safety-critical
    // advice notifications (tacticAdvice/crewMismatch) moved to the
    // always-on system plugin so they keep firing.
    pluginId: 'insights',
    // Dependency-refresh rule: advisories derive from live weather + lunar
    // data — re-render when those plugins refresh or toggle.
    dependsOn: ['weather', 'celestial']
  });

  WR.registerMeta('Score', {
    label: 'Trip Score', icon: '🛡️', accent: '#10b981',
    category: 'activity', type: 'grid',
    desc: 'Weather safety score with wind, rain, and temperature deductions.',
    // User request (2026-08): Trip Score is insights-owned — it derives
    // from the same advisories as Trip Insights & Warnings, so the
    // `insights` plugin toggle gates the widget (WidgetRegistry
    // _pluginUnavailable clears the AT slot when the plugin is off).
    pluginId: 'insights',
    // Dependency-refresh rule: the score reads weather + packed gear —
    // re-render when weather or gearManager refreshes or toggles.
    dependsOn: ['weather', 'gearManager']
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
    pluginId: 'gearManager'
  });

  WR.registerMeta('Map', {
    label: 'Active Trip Map', icon: '🌍', accent: '#10b981',
    category: 'activity', type: 'grid',
    desc: 'Topographic map with planned route, waypoints, and GPX overlay.',
    pluginId: 'map'
  });

  WR.registerMeta('Celestial', {
    label: 'Celestial Outlook', icon: '🔭', accent: '#a78bfa',
    category: 'cond', type: 'grid',
    desc: 'Sun arc curve, moon phase calendar & meteor shower alerts.',
    pluginId: 'celestial', tier: 'pro',
    dependsOn: ['celestial']
  });

  // Celestial Outlook is the celestial plugin's widget surface (plugin-surfaces.json5
  // declares slot-celestial-outlook under 'celestial'). Metadata is required so the
  // dashboard/rail customize menus render the real label + icon instead of
  // falling back to the raw widget id ('CelestialOutlook') and the generic puzzle
  // emoji (user report). pluginId also drives the celestial brand SVG and the
  // canonical _pluginUnavailable gate, matching its sibling Celestial card.
  WR.registerMeta('CelestialOutlook', {
    label: 'Celestial Outlook', icon: '🔭', accent: '#a78bfa',
    category: 'cond', type: 'grid',
    desc: 'Upcoming celestial events, sun times, and seasonal markers.',
    pluginId: 'celestial', tier: 'pro',
    dependsOn: ['celestial', 'weather']
  });

    WR.registerMeta('Debrief', {
      label: 'Trip Debrief', icon: '📝', accent: '#94a3b8',
      category: 'activity', type: 'grid',
      desc: 'Post-trip log notes, photo attachments, and gear performance ratings.'
    });
  }

// PR-R4.5 Slice 1: real ESM module. Side-effect only: registers widget metadata
// with WidgetRegistry at import time (no public API surface).
