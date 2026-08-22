<!--
  src/widgets/widget-catalogue.mjs
  ─────────────────────────────────────────────────────────────────────
  Phase 165+ PR-N — extracted from WidgetsPanel.html (god-file split).

  Pure data: the unified widget catalogue, category labels, plugin
  labels, and icon mappings. No I/O, no DOM, no side effects.

  Included by src/views/index-shell.html via:
    <?!= include('src/widgets/widget-catalogue.mjs'); ?>
-->

<script>
  (function () {
    'use strict';

    var WIDGETS = [
      // ── Dashboard grid widgets ──
      { id: 'slot-stats', label: 'Lifetime Stats', icon: '📊', accent: '#a78bfa', category: 'gear', type: 'grid', pluginId: 'lifetime', desc: 'Cumulative trip stats: total distance, trips, and adventure summary.' },
      { id: 'slot-inspiration', label: 'Inspiration Card', icon: '✨', accent: '#f59e0b', category: 'planning', type: 'grid', pluginId: 'discovery', desc: 'Featured trail recommendations, seasonal ideas, and nearby hikes.' },
      { id: 'slot-tips', label: 'Travel Tips', icon: '💡', accent: '#14b8a6', category: 'planning', type: 'grid', pluginId: 'tips', desc: 'Safety checklists, tactical warnings, and travel preparation advice.' },
      // User request: Trip Preparation is an Active-Trip widget ONLY —
      // no dashboard slot, so no gallery entry here (the AT mounts it in
      // slot-trip-prep-at via its own profiles, not the dashboard catalogue).
      { id: 'slot-history', label: 'Trip History', icon: '📜', accent: '#94a3b8', category: 'trips', type: 'grid', pluginId: 'history', desc: 'Timeline of completed trips with activity, distance, and stats.' },
      // User request: Trip Journal is an Active-Trip widget ONLY — no
      // dashboard slot, so no gallery entry here (the AT mounts it in
      // slot-journal-at via its own profiles, not the dashboard catalogue).
      { id: 'slot-lunar-phase', label: 'Lunar Phase', icon: '🌙', accent: '#3b82f6', category: 'celestial', type: 'grid', pluginId: 'lunar', tier: 'pro', desc: 'Current moon phase, illumination, and next phase transition.' },
      // User request: Elevation Profile is an Active-Trip widget ONLY —
      // no dashboard slot, so no gallery entry here (the AT mounts it in
      // slot-elevation-at via its own profiles, not the dashboard catalogue).
      { id: 'slot-hydration', label: 'Hydration & Nutrition', icon: '💧', accent: '#3b82f6', category: 'activity', type: 'grid', pluginId: 'weather', tier: 'pro', galleryFeatured: true, desc: 'Daily water target, electrolytes, and calorie estimate for your next trip.' },
      { id: 'slot-gear-checklist', label: 'Gear Checklist', icon: '✅', accent: '#059669', category: 'gear', type: 'grid', pluginId: 'gearManager', desc: 'Essential gear checklist with check/uncheck tracking.' },
      { id: 'slot-gear-closet', label: 'Gear Closet', icon: '🎒', accent: '#a78bfa', category: 'gear', type: 'grid', pluginId: 'gearManager', desc: 'Your personal gear catalog and pack weight tracker.' },
      { id: 'slot-gear-optimizer', label: 'Gear Optimizer', icon: '📐', accent: '#6366f1', category: 'gear', type: 'grid', pluginId: 'gearManager', desc: 'See how much weight you could save by switching to recommended or ultralight gear.' },
      // User requests: Gear Pack AND Pack Weight are Active-Trip widgets
      // ONLY — no dashboard slot, so no gallery entries here (the AT mounts
      // them in slot-gearpack-at / at-insp-pack-weight via its own profiles,
      // not the dashboard catalogue).
      { id: 'slot-mission-tips', label: 'Trail Tips', icon: '💡', accent: '#f59e0b', category: 'planning', type: 'grid', pluginId: 'tips', desc: 'Rotating ultralight backpacking tips and advice.' },
      { id: 'slot-support', label: 'Support the App', icon: '☕', accent: '#f59e0b', category: 'discovery', type: 'grid', pluginId: 'system', desc: 'Support the Trip Dialed project with a coffee donation.' },
      { id: 'slot-sponsor', label: 'Sponsored Gear', icon: '💎', accent: '#f43f5e', category: 'discovery', type: 'grid', pluginId: 'sponsorslideshow', desc: 'Curated sponsor gear carousel with shop links and recommendations.' },
      { id: 'slot-near-events', label: 'Near Events', icon: '🔭', accent: '#f59e0b', category: 'celestial', type: 'grid', pluginId: 'celestial', tier: 'pro', desc: 'Upcoming celestial events, sun times, and seasonal markers.' },
      { id: 'slot-skyline', label: 'Skyline & Sun Curve', icon: '🌄', accent: '#06b6d4', category: 'celestial', type: 'grid', pluginId: 'sky', tier: 'pro', desc: 'Sunrise/sunset timeline and golden-hour windows for your location.' },
      // Trip Insights & Warnings is an Active-Trip widget gated by the
      // `insights` plugin (user request 2026-08): the gallery entry uses
      // its AT slot so the toggle writes td_widget_visibility for
      // slot-insights-at, which the Active Trip arrange honors. When the
      // insights plugin is disabled the slot clears.
      { id: 'slot-insights-at', label: 'Trip Insights & Warnings', icon: '🛡️', accent: '#06b6d4', category: 'planning', type: 'grid', pluginId: 'insights', desc: 'Tactical warnings, advisories, and safety highlights for your trip.' },
      // Trip Score is an Active-Trip widget owned by the `insights` plugin
      // (user request 2026-08): the score is derived from the same
      // insight/advisory data as Trip Insights & Warnings, so the insights
      // toggle is the single gate — with the plugin disabled the AT slot
      // clears (same pattern as slot-insights-at). It has no dashboard grid
      // slot; the gallery entry uses its AT slot so the toggle writes
      // td_widget_visibility for slot-score-at, which the AT arrange honors.
      { id: 'slot-score-at', label: 'Trip Score', icon: '🛡️', accent: '#10b981', category: 'activity', type: 'grid', pluginId: 'insights', desc: 'Weather safety score with wind, rain, and temperature deductions.' },
      { id: 'slot-map', label: 'Map', icon: '🌍', accent: '#10b981', category: 'discovery', type: 'grid', pluginId: 'map', desc: 'Topographic map with planned route, waypoints, and GPX overlay.' },
      { id: 'slot-achievements', label: 'Achievements', icon: '🏆', accent: '#f59e0b', category: 'gear', type: 'grid', pluginId: 'achievements', desc: 'Milestones, badges, and adventure goals tracker.' },
      { id: 'slot-forecast', label: 'Weather Window', icon: '🌤️', accent: '#3b82f6', category: 'weather', type: 'grid', pluginId: 'weather', desc: 'Multi-day forecast with temperature trends and precipitation outlook.' },
      { id: 'slot-saved-routes', label: 'Routes', icon: '🗺️', accent: '#10b981', category: 'planning', type: 'grid', pluginId: 'map', tier: 'pro', galleryFeatured: true, desc: 'Quick overview of your routes with route count and recent activity.' },
      // Pitch Guide is an Active-Trip widget owned by the weather plugin
      // (user request 2026-08): the standalone `pitch` plugin was removed;
      // the widget reads live weather + shares the OpenWeather key, so the
      // weather toggle is the single gate. The AT mounts it in slot-pitch-at.
      { id: 'slot-pitch-at', label: 'Pitch Guide', icon: '🏕️', accent: '#06b6d4', category: 'weather', type: 'grid', pluginId: 'weather', desc: 'Wind-optimized tent placement guide with quality score and campsite conditions.' },
      { id: 'slot-waypoint', label: 'Waypoint Check-In', icon: '📍', accent: '#10b981', category: 'trips', type: 'grid', pluginId: 'map', desc: 'Fast waypoint check-in with live pace delta and ETA tracking.' },
      // My Notes is a base widget owned by the always-on system plugin.
      // It mounts on the dashboard grid (slot-notes) AND the Active Trip
      // (slot-notes-at / slot-briefing-notes-at). The gallery entry uses
      // the dashboard slot so the toggle writes td_widget_visibility for
      // slot-notes, which the dashboard arrange honors.
      { id: 'slot-notes', label: 'My Notes', icon: '📝', accent: '#06b6d4', category: 'planning', type: 'grid', pluginId: 'system', desc: 'Quick trip notes and reminders.' },
      { id: 'slot-water-radar', label: 'On-Trail Water Radar', icon: '💧', accent: '#06b6d4', category: 'activity', type: 'grid', pluginId: 'weather', tier: 'pro', desc: 'Verified trail water sources, flow rates, purification warnings, and carry recommendations.' },
      { id: 'slot-weather-timeline', label: 'Timeline', icon: '📊', accent: '#38bdf8', category: 'weather', type: 'grid', pluginId: 'weather', desc: 'Hourly temperature wave, rain & wind gust timeline with depart & camp window pins.' },
      { id: 'slot-alpine-conditions', label: 'Alpine Lapse Rate', icon: '⛰️', accent: '#06b6d4', category: 'weather', type: 'grid', pluginId: 'weather', desc: 'Interactive mountain ascent profile, 0°C freezing isotherm line, and summit lapse physics.' },
    ];

    window.__WIDGETS_CATALOGUE = WIDGETS;

    window.__WIDGET_CAT_LABELS = { all: 'All', weather: 'Weather', planning: 'Planning', trips: 'Trips', discovery: 'Discovery', gear: 'Gear', celestial: 'Celestial', activity: 'Activity' };
    window.__WIDGET_CAT_ICONS = { all: '▦', weather: '🌤️', planning: '📋', trips: '🏔️', discovery: '🧭', gear: '🎒', celestial: '🌙', activity: '📈' };

    // NOTE: every pluginId here must be a real plugin id declared in
    // fixtures/plugin-surfaces.json5 (enforced by scripts/audit-widget-plugin-mappings.mjs).
    // The gallery hides any widget whose owning plugin is unknown or disabled.
    window.__WIDGET_PLUGIN_LABELS = {
      'weather': 'Weather',
      'history': 'History',
      'lifetime': 'Lifetime Stats',
      'discovery': 'Discovery',
      'tips': 'Travel Tips',
      'locations': 'Locations',
      'celestial': 'Celestial',
      'lunar': 'Lunar Forecast',
      'sky': 'Sky Map',
      'gearManager': 'Gear Manager',
      'sponsorslideshow': 'Sponsor Slider',
      'map': 'Map',
      'insights': 'Trip Insights',
      'achievements': 'Achievements',
      'system': 'System',
      'journal': 'Trip Journal',
    };

    window.__WIDGET_PLUGIN_ICONS = {
      'system': '🔧',
      'weather': '🌤️',
      'celestial': '🔭',
      'lunar': '🌙',
      'sky': '🌌',
      'geolocation': '📍',
      'locations': '🌟',
      'map': '🌍',
      'gearManager': '🎒',

      'mock': '🧪',
      'insights': '🛡️',
      'discovery': '🧭',
      'tips': '💡',
      'adventureTeam': '👥',
      'activities': '🏃‍♂️',
      'nutrition': '🍎',
      'hydration': '💧',
      'lifetime': '📊',
      'achievements': '🏆',
      'history': '📜',
      'network': '📡',
      'notifications': '🔔',
      'sponsorslideshow': '💎',
      'statusBar': '📶',
      'ultralight': '🪶',
      'trends': '📈',
      'journal': '📓',
    };

  })();
</script>
