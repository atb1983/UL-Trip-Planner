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
      { id: 'slot-trip-prep', label: 'Trip Prep', icon: '🌍', accent: '#6366f1', category: 'planning', type: 'grid', pluginId: 'system', desc: 'Pre-trip checklist, packing summary, and route overview.' },
      { id: 'slot-history', label: 'Trip History', icon: '📜', accent: '#94a3b8', category: 'trips', type: 'grid', pluginId: 'history', desc: 'Timeline of completed trips with activity, distance, and stats.' },
      // Trip Journal is Pro-tier (user request 2026-08) — matches
      // fixtures/plugin-surfaces.json5 (journal: tier 'pro').
      { id: 'slot-journal', label: 'Trip Journal', icon: '📓', accent: '#06b6d4', category: 'trips', type: 'grid', pluginId: 'journal', tier: 'pro', desc: 'Your personal trip journal with day-by-day notes, moods, and highlights.' },
      { id: 'slot-lunar-phase', label: 'Lunar Phase', icon: '🌙', accent: '#3b82f6', category: 'celestial', type: 'grid', pluginId: 'lunar', tier: 'pro', desc: 'Current moon phase, illumination, and next phase transition.' },
      { id: 'slot-elevation', label: 'Elevation Profile', icon: '⛰️', accent: '#f59e0b', category: 'activity', type: 'grid', pluginId: 'map', tier: 'pro', galleryFeatured: true, desc: 'Elevation gain/loss preview for your most recent saved route.' },
      { id: 'slot-hydration', label: 'Hydration & Nutrition', icon: '💧', accent: '#3b82f6', category: 'activity', type: 'grid', pluginId: 'weather', tier: 'pro', galleryFeatured: true, desc: 'Daily water target, electrolytes, and calorie estimate for your next trip.' },
      { id: 'slot-gear-checklist', label: 'Gear Checklist', icon: '✅', accent: '#059669', category: 'gear', type: 'grid', pluginId: 'gearManager', desc: 'Essential gear checklist with check/uncheck tracking.' },
      { id: 'slot-gear-closet', label: 'Gear Closet', icon: '🎒', accent: '#a78bfa', category: 'gear', type: 'grid', pluginId: 'gearManager', desc: 'Your personal gear catalog and pack weight tracker.' },
      { id: 'slot-pack-weight', label: 'Pack Weight', icon: '⚖️', accent: '#a78bfa', category: 'gear', type: 'grid', pluginId: 'gearManager', tier: 'pro', desc: 'Quick pack weight total and carry/worn/consumable breakdown.' },
      { id: 'slot-gearpack', label: 'Gear Pack', icon: '🎒', accent: '#06b6d4', category: 'gear', type: 'grid', pluginId: 'gearManager', desc: 'Weather-driven gear recommendations with MUST/AUTO badges.' },
      { id: 'slot-mission-tips', label: 'Trail Tips', icon: '💡', accent: '#f59e0b', category: 'planning', type: 'grid', pluginId: 'tips', desc: 'Rotating ultralight backpacking tips and advice.' },
      { id: 'slot-support', label: 'Support the App', icon: '☕', accent: '#f59e0b', category: 'discovery', type: 'grid', pluginId: 'system', desc: 'Support the Trip Dialed project with a coffee donation.' },
      { id: 'slot-sponsor', label: 'Sponsored Gear', icon: '💎', accent: '#f43f5e', category: 'discovery', type: 'grid', pluginId: 'sponsorslideshow', desc: 'Curated sponsor gear carousel with shop links and recommendations.' },
      { id: 'slot-near-events', label: 'Near Events', icon: '🔭', accent: '#f59e0b', category: 'celestial', type: 'grid', pluginId: 'celestial', tier: 'pro', desc: 'Upcoming celestial events, sun times, and seasonal markers.' },
      { id: 'slot-skyline', label: 'Skyline & Sun Curve', icon: '🌄', accent: '#06b6d4', category: 'celestial', type: 'grid', pluginId: 'sky', tier: 'pro', desc: 'Sunrise/sunset timeline and golden-hour windows for your location.' },
      // User request: insights belong to the BASE plugin (always on) —
      // pluginId 'system', not the toggleable 'insights' extension card.
      { id: 'slot-insights', label: 'Trip Insights & Warnings', icon: '🛡️', accent: '#06b6d4', category: 'planning', type: 'grid', pluginId: 'system', desc: 'Tactical warnings, advisories, and safety highlights for your trip.' },
      // User request: Trip Score is an Active-Trip widget, not a dashboard
      // one — no dashboard slot, so no gallery entry here (AT uses
      // slot-score-at via the AT profile, not the dashboard catalogue).
      { id: 'slot-map', label: 'Map', icon: '🌍', accent: '#10b981', category: 'discovery', type: 'grid', pluginId: 'map', desc: 'Topographic map with planned route, waypoints, and GPX overlay.' },
      { id: 'slot-achievements', label: 'Achievements', icon: '🏆', accent: '#f59e0b', category: 'gear', type: 'grid', pluginId: 'achievements', desc: 'Milestones, badges, and adventure goals tracker.' },
      { id: 'slot-forecast', label: 'Weather Window', icon: '🌤️', accent: '#3b82f6', category: 'weather', type: 'grid', pluginId: 'weather', desc: 'Multi-day forecast with temperature trends and precipitation outlook.' },
      { id: 'slot-saved-routes', label: 'Routes', icon: '🗺️', accent: '#10b981', category: 'planning', type: 'grid', pluginId: 'map', tier: 'pro', galleryFeatured: true, desc: 'Quick overview of your routes with route count and recent activity.' },
      { id: 'slot-pitch', label: 'Pitch Guide', icon: '🏕️', accent: '#06b6d4', category: 'weather', type: 'grid', pluginId: 'pitch', desc: 'Wind-optimized tent placement guide with quality score and campsite conditions.' },
      { id: 'slot-waypoint', label: 'Waypoint Check-In', icon: '📍', accent: '#10b981', category: 'trips', type: 'grid', pluginId: 'map', desc: 'Fast waypoint check-in with live pace delta and ETA tracking.' },
      { id: 'slot-water-radar', label: 'On-Trail Water Radar', icon: '💧', accent: '#06b6d4', category: 'activity', type: 'grid', pluginId: 'weather', tier: 'pro', desc: 'Verified trail water sources, flow rates, purification warnings, and carry recommendations.' },
      { id: 'slot-weather-timeline', label: '24h Trekking Timeline', icon: '📊', accent: '#38bdf8', category: 'weather', type: 'grid', pluginId: 'weather', desc: 'Hourly 24h temperature wave, rain & wind gust timeline with depart & camp window pins.' },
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
      'pitch': 'Pitch Guide',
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
      'pitch': '🏕️',
      'statusBar': '📶',
      'ultralight': '🪶',
      'trends': '📈',
      'journal': '📓',
    };

  })();
</script>
