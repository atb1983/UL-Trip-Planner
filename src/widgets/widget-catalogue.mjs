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
      { id: 'slot-inspiration', label: 'Inspiration Card', icon: '✨', accent: '#f97316', category: 'planning', type: 'grid', pluginId: 'discovery', desc: 'Featured trail recommendations, seasonal ideas, and nearby hikes.' },
      // Travel Tips (dashboard carousel) — owned by `travelHelper` since the
      // `tips` plugin was retired into it (user decision 2026-10-18). Slot id,
      // label and description are unchanged; the accent follows the plugin's
      // declared tint (`amber-light`, #fbbf24) because
      // panel-content.tests.js holds every catalogue accent to its fixture tint.
      { id: 'slot-tips', label: 'Travel Tips', icon: '💡', accent: '#fbbf24', category: 'planning', type: 'grid', pluginId: 'travelHelper', hideDefault: true, desc: 'Rotating preparation and planning tips for the dashboard.' },
      // Travel Helper has NO gallery entry (user request 2026-10-17: "remove the
      // travelhelperwidget it is not in used"). Its card surfaces — the
      // dashboard slot and the Active Trip alias — are retired with the module,
      // and the plugin declares `widget: []` in fixtures/plugin-surfaces.json5.
      // The product's surfaces are the rail tab and the sheet, which need no
      // widget toggle. Do not re-add an entry here without a slot AND a module.
      // User request: Trip Preparation is an Active-Trip widget ONLY —
      // no dashboard slot, so no gallery entry here (the AT mounts it in
      // slot-trip-dialer-at via its own profiles, not the dashboard catalogue).
      { id: 'slot-history', label: 'Trip History', icon: '📜', accent: '#9ca3af', category: 'trips', type: 'grid', pluginId: 'history', desc: 'Timeline of completed trips with activity, distance, and stats.' },
      // User request: Trip Journal is an Active-Trip TOOL (rail tab + hero chip)
      // — no dashboard slot, so no gallery entry here. The finished trip's Trip
      // Summary CARD is core, not the journal's: it is listed below with
      // pluginId 'system' (slot-summary-at). It is rendered by the journal
      // component but not owned by the journal plugin, so disabling the journal
      // can no longer take the trip's recap away.
      { id: 'slot-lunar-phase', label: 'Lunar Phase', icon: '🌙', accent: '#6366f1', category: 'celestial', type: 'grid', pluginId: 'lunar', tier: 'pro', tripSlot: 'slot-lunar-at', desc: 'Current moon phase, illumination, and next phase transition.' },
      // Calendar — the Pro `calendar` plugin's dashboard widget. Dashboard-only:
      // the plugin declares `active: []` (no Active-Trip surface), so there is
      // no tripSlot and the gallery shows an n/a trip switch.
      // accent = the plugin's canonical tint (fixtures/plugin-surfaces.json5 →
      // cyan #06b6d4), not a one-off gallery hex: `audit:widget-plugins` check 6
      // requires each plugin's color to be distinct (indigo is `lunar`'s) and
      // the widget tint to be that color or a `<color>-light` variant.
      { id: 'slot-calendar', label: 'Calendar', icon: '🗓️', accent: '#06b6d4', category: 'planning', type: 'grid', pluginId: 'calendar', tier: 'pro', desc: 'Past, current, and future trips in a month grid or agenda, with .ics export.' },
      // User request: Elevation Profile is an Active-Trip widget ONLY —
      // no dashboard slot, so no gallery entry here (the AT mounts it in
      // slot-elevation-at via its own profiles, not the dashboard catalogue).
      // Its own Pro plugin since 2026-10 (`hydrationNutrition`): the card was
      // owned by `weather`, so switching the forecast off deleted the meal
      // planner's widget too.
      { id: 'slot-hydration', label: 'Hydration & Nutrition', icon: '💧', accent: '#7dd3fc', category: 'activity', type: 'grid', pluginId: 'hydrationNutrition', tier: 'pro', galleryFeatured: true, hideDefault: true, tripSlot: 'slot-hydration-at', desc: 'Daily water target, electrolytes, and calorie estimate for your next trip.' },
      // The Gear Checklist entry that used to live here is GONE: there is no
      // GearChecklistWidget implementation, the dashboard template never emits
      // a #slot-gear-checklist element, and the Active Trip has no such slot
      // either — so the card advertised a Dashboard switch that persisted
      // td_widget_visibility for a key nothing read, and the user could never
      // see the widget it promised (user report: "I don't think this is true.
      // we don't have this widget shown in the dashboard"). The gear checklist
      // DATA is not gone — TripDialer, the Hydration widget and the Active Trip
      // gear panel all still read td_gear_checklist; only the standalone widget
      // never existed. Do not re-add a catalogue entry here without a real
      // widget to mount AND a slot on the surface it claims.
      { id: 'slot-gear-closet', label: 'Gear Closet', icon: '🎒', accent: '#f87171', category: 'gear', type: 'grid', pluginId: 'gearManager', desc: 'Your personal gear catalog and pack weight tracker.' },
      // User requests: Gear Pack AND Pack Weight are Active-Trip widgets
      // ONLY — no dashboard slot, so no gallery entries here (the AT mounts
      // them in slot-gearpack-at / at-insp-pack-weight via its own profiles,
      // not the dashboard catalogue).
      // Trail Tips is an Active-Trip widget ONLY — no dashboard slot, so the
      // gallery entry uses its AT slot so the toggle writes td_widget_visibility
      // for slot-mission-tips-at, which the AT arrange honors.
      //
      // OWNER: `travelHelper`, MOVED from `tips` (user decision 2026-10-18).
      // Trail tips are trip advice, which is what the advice plugin already
      // models with condition-gated records; the carousel's own job is
      // onboarding the APP. One toggle therefore covers trail advice end to end
      // — and switching off the product carousel no longer takes the trail tips
      // with it. When the `travelHelper` plugin is disabled the slot clears.
      //
      // ACCENT: the plugin's own amber-light tint (#fbbf24, declared in
      // fixtures/plugin-surfaces.json5 and painted by [data-widget-tint]), NOT
      // the carousel's gold — panel-content.tests.js holds every catalogue
      // accent to its declared tint.
      { id: 'slot-mission-tips-at', label: 'Trail Tips', icon: '💡', accent: '#fbbf24', category: 'planning', type: 'grid', pluginId: 'travelHelper', dashboardSlot: null, tripSlot: 'slot-mission-tips-at', desc: 'Rotating ultralight backpacking tips and advice.' },
      { id: 'slot-support', label: 'Support the App', icon: '☕', accent: '#64748b', category: 'discovery', type: 'grid', pluginId: 'system', desc: 'Support the Trip Dialed project with a coffee donation.' },
      { id: 'slot-sponsor', label: 'Sponsored Gear', icon: '💎', accent: '#f43f5e', category: 'discovery', type: 'grid', pluginId: 'sponsorslideshow', desc: 'Curated sponsor gear carousel with shop links and recommendations.' },
      { id: 'slot-celestial-outlook', label: 'Celestial Outlook', icon: '🔭', accent: '#8b5cf6', category: 'celestial', type: 'grid', pluginId: 'celestial', tier: 'pro', tripSlot: 'slot-celestial-outlook-at', desc: 'Upcoming celestial events, sun times, and seasonal markers.' },
      { id: 'slot-skyline', label: 'Skyline & Sun Curve', icon: '🌄', accent: '#f59e0b', category: 'celestial', type: 'grid', pluginId: 'sky', tier: 'pro', tripSlot: 'slot-celestial-at', desc: 'Sunrise/sunset timeline and golden-hour windows for your location.' },
      // Trip Insights & Warnings is an Active-Trip widget gated by the
      // `insights` plugin (user request 2026-08): the gallery entry uses
      // its AT slot so the toggle writes td_widget_visibility for
      // slot-insights-at, which the Active Trip arrange honors. When the
      // insights plugin is disabled the slot clears.
      //
      // HIDDEN BY DEFAULT (user request 2026-11): the card is a warning feed,
      // not a required planning surface, so it starts off and the gallery's
      // Active Trip switch is the opt-in. `hideDefault` seeds the AT slot
      // false in WidgetPersistence.load(); the AT step layout already treats
      // an explicit false as a hide. The insights plugin stays enabled — its
      // score, advisories and Trip Dialer opportunities do not go away.
      { id: 'slot-insights-at', label: 'Trip Insights & Warnings', icon: '🛡️', accent: '#14b8a6', category: 'planning', type: 'grid', pluginId: 'insights', dashboardSlot: null, tripSlot: 'slot-insights-at', hideDefault: true, desc: 'Tactical warnings, advisories, and safety highlights for your trip.' },
      // Trip Score is an Active-Trip widget owned by the `insights` plugin
      // (user request 2026-08): the score is derived from the same
      // insight/advisory data as Trip Insights & Warnings, so the insights
      // toggle is the single gate — with the plugin disabled the AT slot
      // clears (same pattern as slot-insights-at). It has no dashboard grid
      // slot; the gallery entry uses its AT slot so the toggle writes
      // td_widget_visibility for slot-score-at, which the AT arrange honors.
      { id: 'slot-score-at', label: 'Trip Score', icon: '🛡️', accent: '#2dd4bf', category: 'activity', type: 'grid', pluginId: 'insights', dashboardSlot: null, tripSlot: 'slot-score-at', desc: 'Weather safety score with wind, rain, and temperature deductions.' },
      { id: 'slot-map', label: 'Map', icon: '🌍', accent: '#059669', category: 'discovery', type: 'grid', pluginId: 'map', tripSlot: 'slot-map-at', desc: 'Topographic map with planned route, waypoints, and GPX overlay.' },
      { id: 'slot-achievements', label: 'Achievements', icon: '🏆', accent: '#facc15', category: 'gear', type: 'grid', pluginId: 'achievements', tripSlot: null, desc: 'Milestones, badges, and adventure goals tracker.' },
      { id: 'slot-forecast', label: 'Weather Window', icon: '🌤️', accent: '#38bdf8', category: 'weather', type: 'grid', pluginId: 'weather', tripSlot: 'slot-weather-at', desc: 'Multi-day forecast with temperature trends and precipitation outlook.' },
      // Trip Dialer: ONE gallery card for both real surfaces (user request —
      // it used to render twice). The dashboard slot is the card id; tripSlot
      // maps the Active Trip canvas surface (slot-trip-dialer-at), so the
      // per-surface switches persist slot-trip-dialer (dash) + slot-trip-dialer-at
      // (trip) — same single-entry pattern as Forecast→slot-weather-at / Map→slot-map-at.
      { id: 'slot-trip-dialer', label: 'Trip Dialer', icon: '🤖', accent: '#94a3b8', category: 'planning', type: 'grid', pluginId: 'tripDialer', tripSlot: 'slot-trip-dialer-at', desc: 'Pre-trip checklist and departure readiness — the dashboard focus slot (user request 2026-08).' },
      { id: 'slot-saved-routes', label: 'Routes', icon: '🗺️', accent: '#34d399', category: 'planning', type: 'grid', pluginId: 'map', tier: 'pro', galleryFeatured: true, desc: 'Quick overview of your routes with route count and recent activity.' },
      // Pitch Guide is an Active-Trip widget owned by its own Pro plugin
      // (2026-08 restore): the standalone `pitch` plugin was folded under
      // weather for a season, then restored as id 'pitch', tier pro. The
      // widget reads live weather + shares the OpenWeather key, so disabling
      // weather degrades it to sample data — but the pitch toggle is the
      // single gate. The AT mounts it in slot-pitch-at.
      { id: 'slot-pitch-at', label: 'Pitch Guide', icon: '🏕️', accent: '#22c55e', category: 'weather', type: 'grid', pluginId: 'pitch', dashboardSlot: null, tripSlot: 'slot-pitch-at', desc: 'Wind-optimized tent placement guide with quality score and campsite conditions.' },
      // ── Active-Trip-only widgets (dashboardSlot: null) ─────────────
      // These mount only on the AT canvas via its profiles/step layout; the
      // gallery card shows a disabled (n/a) Dashboard switch and a live
      // Active Trip switch. pluginId mirrors the AT arrange's ownership
      // gates (atSlotPluginHidden) where one exists.
      // pluginId 'system' — the recap is CORE: `TripSummaryWidget.mjs` registers
      // the widget and the finished trip's card must survive the journal plugin
      // being switched off (user request 2026-11).
      { id: 'slot-summary-at', label: 'Trip Summary', icon: '🗂️', accent: '#475569', category: 'trips', type: 'grid', pluginId: 'system', dashboardSlot: null, tripSlot: 'slot-summary-at', desc: 'Read-only recap of the trip: hero, stats, packed gear and journal highlights.' },
      { id: 'slot-gearpack-at', label: 'Gear Pack', icon: '🎒', accent: '#ef4444', category: 'gear', type: 'grid', pluginId: 'gearManager', dashboardSlot: null, tripSlot: 'slot-gearpack-at', desc: 'Live pack weight, worn vs carried, and missing essentials.' },
      { id: 'slot-elevation-at', label: 'Elevation Profile', icon: '⛰️', accent: '#047857', category: 'trips', type: 'grid', pluginId: 'map', dashboardSlot: null, tripSlot: 'slot-elevation-at', desc: 'Route elevation profile with ascent and descent grading.' },
      { id: 'slot-debrief-at', label: 'Trip Debrief', icon: '🗒️', accent: '#475569', category: 'trips', type: 'grid', pluginId: 'system', dashboardSlot: null, tripSlot: 'slot-debrief-at', desc: 'Post-trip recap and wrap-up summary.' },
      { id: 'slot-timer-at', label: 'Timer', icon: '⏱️', accent: '#64748b', category: 'activity', type: 'grid', pluginId: 'system', dashboardSlot: null, tripSlot: 'slot-timer-at', hideDefault: true, desc: 'Trip timer and pace tracking.' },
      // Trends was declared here and implemented nowhere — no mount, no
      // registerMeta, so the gallery offered a toggle for a card that could
      // never render (audit D22). Removed: LifetimeStatsWidget and StatsPanel
      // already render every trend UserStatsRepository computes. No entry here
      // on purpose, mirroring Waypoint Check-In directly below.
      // Waypoint Check-In was retired as a standalone widget (user request
      // 2026-09): its waypoint list duplicated the Trip Route card's, so the
      // check-in action moved onto that card's current-waypoint row and this
      // gallery card went with the widget — no entry here on purpose.
      // My Notes is a base widget owned by the always-on system plugin.
      // It mounts on the dashboard grid (slot-notes) AND the Active Trip
      // (slot-notes-at / slot-briefing-notes-at). The gallery entry uses
      // the dashboard slot so the toggle writes td_widget_visibility for
      // slot-notes, which the dashboard arrange honors.
      { id: 'slot-notes', label: 'My Notes', icon: '📝', accent: '#94a3b8', category: 'planning', type: 'grid', pluginId: 'system', tripSlot: ['slot-notes-at', 'slot-briefing-notes-at'], desc: 'Quick trip notes and reminders.' },
      // Trip Route is an Active-Trip-ONLY surface (user request: the trip's
      // loaded saved route / start → destination → waypoints on a mini map
      // with waypoint pills + stats). It is also the trip's ONE check-in card
      // since the Waypoint Check-In widget was merged into it (user request
      // 2026-09): the current-waypoint row carries the action.
      //
      // MAP-owned (user request 2026-09: "Trip Route should be map owned") —
      // it draws a Leaflet map + tiles, so the canonical registry meta and the
      // Full panel's meta were ALREADY pluginId: 'map', tier: 'pro'. This
      // gallery entry still said 'system' with no tier, which did more than
      // paint the wrong brand icon and the wrong credit badge: _pluginEnabled(
      // 'system') is always true, so isPluginUnavailable() never locked the
      // card and the Active Trip switch stayed live — while the registry's
      // _pluginUnavailable gate cleared the slot with the Map plugin off. The
      // gallery was offering a switch over a card that could never mount.
      // plugins/pluginId parity is enforced by audit:widget-plugins check 2
      // (the surfaces map is the authority) + the pins in
      // retired-dashboard-widgets.tests.js.
      // accent = the MAP plugin's canonical tint for this surface
      // (fixtures/plugin-surfaces.json5 → emerald-light #34d399), not a
      // one-off gallery hex — the gallery must paint what the widget paints.
      { id: 'slot-trip-route-at', label: 'Trip Route', icon: '🗺️', accent: '#34d399', category: 'trips', type: 'grid', pluginId: 'map', tier: 'pro', dashboardSlot: null, tripSlot: 'slot-trip-route-at', desc: 'This trip\'s route on a mini map with waypoint pills and distance / ascent / duration stats.' },
      // User request: the Timeline and On-Trail Water Radar are
      // Active-Trip-only widgets — they must never be shown on the dashboard
      // (dashboardSlot: null + AT slot id, same pattern as Pitch Guide /
      // Trip Score / Trip Journal). Water Radar is MAP-owned (the route's
      // water/food surface on the in-app Map) — it hides with the In-App Map
      // plugin, matching its ActiveTripView.mjs arrange gate.
      // accent = the MAP plugin's canonical tint for this surface
      // (fixtures/plugin-surfaces.json5 → emerald-light #34d399), not a
      // one-off gallery hex — the gallery must paint what the widget paints.
      { id: 'slot-water-radar-at', label: 'Nearby Trails POIs', icon: '📍', accent: '#34d399', category: 'activity', type: 'grid', pluginId: 'map', tier: 'pro', dashboardSlot: null, tripSlot: 'slot-water-radar-at', desc: 'Nearby trail waypoints: water, shelter, campsites, and food sources with carry recommendations.' },
      { id: 'slot-weather-timeline-at', label: 'Timeline', icon: '📊', accent: '#38bdf8', category: 'weather', type: 'grid', pluginId: 'weather', dashboardSlot: null, tripSlot: 'slot-weather-timeline-at', desc: 'Hourly temperature wave, rain & wind gust timeline with depart & camp window pins.' },
    ];

    window.__WIDGETS_CATALOGUE = WIDGETS;

    window.__WIDGET_CAT_LABELS = { all: 'All', weather: 'Weather', planning: 'Planning', trips: 'Trips', discovery: 'Discovery', gear: 'Gear', celestial: 'Celestial', activity: 'Activity' };
    window.__WIDGET_CAT_ICONS = { all: '▦', weather: '🌤️', planning: '📋', trips: '🏔️', discovery: '🧭', gear: '🎒', celestial: '🌙', activity: '📈' };

    // ── The plugin DISPLAY maps (check 7 of audit:widget-plugins) ───────
    //
    // Every key below must be a real plugin id from
    // fixtures/plugin-surfaces.json5, and every plugin that owns a gallery
    // widget must appear in BOTH maps. The gallery hides any widget whose
    // owning plugin is unknown or disabled, and it labels a group through
    // `widget.gallery.plugin.<id>` → __WIDGET_PLUGIN_LABELS → the raw id, so
    // a missing entry is a group header that reads "adventureTeam".
    //
    // The three maps are NOT the same kind of fact, and the gate treats them
    // differently on purpose:
    //
    //   __WIDGET_PLUGIN_ICONS  — a COPY of each plugin's `icon`. The fixture
    //     owns it (the generated `pluginList` carries the same value), so the
    //     gate holds this map to byte-equality: change the fixture, not here.
    //   __WIDGET_PLUGIN_LABELS — deliberately NOT the fixture's `label`. This
    //     is the gallery's own shorter vocabulary ("Weather" where the plugin
    //     is "Weather Forecast", "Map" for "In-App Map"), so the gate checks
    //     its shape and never its words. Seven plugins carry no label
    //     (statusBar, ultralight, mock, adventureTeam, activities, network,
    //     notifications) because none of them owns a widget; a widget added
    //     under any of them fails the gate until it gets one.
    //   __WIDGET_PLUGIN_SVG (below) — twenty hand-written filenames, checked
    //     for existence, because a rename in the assets directory would
    //     otherwise break every gallery glyph at once.
    window.__WIDGET_PLUGIN_LABELS = {
      'weather': 'Weather',
      'history': 'History',
      'lifetime': 'Lifetime Stats',
      'discovery': 'Trip Ideas',
      // `tips` is GONE from this map: the plugin was retired into `travelHelper`
      // (2026-10-18), and a key that names no declared plugin is unreachable
      // data that reads as coverage (audit-widget-plugins check 7).
      'travelHelper': 'Travel Helper',
      'locations': 'Locations',
      'celestial': 'Celestial',
      'lunar': 'Lunar Forecast',
      'sky': 'Sky Map',
      'gearManager': 'Gear Manager',
      'sponsorslideshow': 'Sponsor Slider',
      'map': 'Map',
      'insights': 'Trip Insights',
      'achievements': 'Achievements',
      'tripDialer': 'Trip Dialer',
      'system': 'System',
      'journal': 'Trip Journal',
      'pitch': 'Pitch Guide',
      'calendar': 'Calendar',
      'hydrationNutrition': 'Hydration & Nutrition',
    };

    window.__WIDGET_PLUGIN_ICONS = {
      'system': '🔧',
      'weather': '🌤️',
      'celestial': '🔭',
      'lunar': '🌙',
      'sky': '🌌',
      'locations': '🌟',
      'map': '🌍',
      'gearManager': '🎒',

      'mock': '🧪',
      'insights': '🛡️',
      'discovery': '🧭',
      // Travel Helper is the advice plugin split out of `tips` (2026-10) and
      // the merged owner of both rotating-tips widgets (2026-10-18). 🆘 since
      // the HELP/emergency icon swap (2026-10, user request); the fixture and
      // the generated `pluginList` carry the same value, and
      // audit-widget-plugin-mappings.tests.js fails on any drift between them.
      'travelHelper': '🆘',
      'adventureTeam': '👥',
      // `activities` is GONE from this map: the plugin is no longer declared in
      // `fixtures/plugin-surfaces.json5`, so `globalIsPluginEnabled('activities')`
      // is permanently false and no surface could ever read the entry — a key
      // that names no plugin is unreachable data that reads as coverage
      // (audit:widget-plugins check 7, same rule the retired `tips` key follows).
      'lifetime': '📊',
      'achievements': '🏆',
      'history': '📜',
      'network': '📡',
      'notifications': '🔔',
      'tripDialer': '🤖',
      'sponsorslideshow': '💎',
      'statusBar': '📶',
      'ultralight': '🪶',
      'journal': '📓',
      'pitch': '⛺',
      // Copy of the fixture's `icon` (check 7 holds this map to byte-equality
      // with fixtures/plugin-surfaces.json5): the spiral pad, not 📅 — the 📅
      // glyph prints a "17" day number on Apple's emoji font.
      'calendar': '🗓️',
      // Byte-equal to the fixture's `icon` (check 7 holds this map to
      // byte-equality): the meal tray the rail tab already draws.
      'hydrationNutrition': '🍽️',
    };

    // ── Plugin icon SVGs (user request 2026-08) ───────────────────────────
    // Each plugin's emoji icon is matched to the brand SVG in
    // src/assets/svg/plugins/<name>.svg (filename matches the plugin's
    // human-readable name). Exposed as a SEPARATE map so the change stays
    // scoped to the Widget Gallery: the catalog `icon` globals keep their
    // emoji (DashboardCustomizeMenu / InspectorSlot / PreferencesPanel render
    // them via textContent and would break on a path), while widget-renderer
    // emits an <img> from this map when the owning plugin has a match.
    // Plugins without a matching SVG keep their emoji as a graceful fallback.
    var PLUGIN_SVG = {
      'tripDialer': 'trip dialer.svg',
      'celestial': 'celestial outlook.svg',
      'lunar': 'lunar phase.svg',
      'sky': 'skyline.svg',
      'discovery': 'discovery.svg',
      'journal': 'journal.svg',
      'gearManager': 'gear closet.svg',
      'achievements': 'achivements.svg',
      // Travel Helper draws its SOS emoji (🆘) everywhere — the rail tab,
      // the Extensions card, the sheet head, and the Preferences tile all
      // wear the same mark. No SVG override here: resolvePrefPluginIcon
      // falls through to p.icon ('🆘') for this plugin. The `tips` lightbulb
      // asset stays for tips/TipsFull surfaces only.
      // 'travelHelper': 'travel tips.svg', — removed; use p.icon 🆘 instead
      'adventureTeam': 'adventure crew.svg',
      'pitch': 'pitch guide.svg',
      'lifetime': 'stats.svg',
      'system': 'support.svg',
      'locations': 'favourites.svg',
      'history': 'history.svg',
      'weather': 'weather.svg',
      'sponsorslideshow': 'sponsor.svg',
      'insights': 'score.svg',
      'map': 'routes.svg',
      'calendar': 'calendar.svg'
    };
    var PLUGIN_SVG_PATHS = {};
    Object.keys(PLUGIN_SVG).forEach(function (pid) {
      PLUGIN_SVG_PATHS[pid] = 'assets/svg/plugins/' + PLUGIN_SVG[pid];
    });
    window.__WIDGET_PLUGIN_SVG = PLUGIN_SVG_PATHS;

    // Widget-level SVG overrides (user request 2026-08): some widgets share a
    // plugin but deserve their own brand icon. Keyed by widget id (and full
    // panel id) → SVG path. Checked before the plugin-level map.
    var WIDGET_ICON_SVG = {
      'slot-hydration': 'assets/svg/plugins/hidratation.svg',
      'slot-hydration-at': 'assets/svg/plugins/hidratation.svg',
      'slot-water-radar': 'assets/svg/plugins/hidratation.svg',
      'slot-water-radar-at': 'assets/svg/plugins/hidratation.svg',
      'HydrationTrackerFull': 'assets/svg/plugins/hidratation.svg',
      'NearbyTrailsFull': 'assets/svg/plugins/hidratation.svg',
      // Travel Helper deliberately has NO entry here (user report 2026-10-17):
      // the card drew the Travel TIPS artwork — a lightbulb — while the rail
      // tab, the Extensions card and the sheet head all wear the plugin's own
      // 🆘. With no override, `_pluginIconHtml` falls through to
      // `__WIDGET_PLUGIN_ICONS.travelHelper` ('🆘'), so one feature has one
      // mark. `tips` keeps its lightbulb: that is a different plugin.
    };
    window.__WIDGET_ICON_SVG = WIDGET_ICON_SVG;

    // ── Panel / condensed-icon SVGs (user request 2026-08) ────────────────
    // Right-hand panels (sheet title + condensed header) opened from the
    // sidebar should render the owning plugin's brand SVG instead of the
    // emoji. Keyed by panel/plugin id; any id without a match falls back to
    // its emoji. __renderPanelIcon(id, fallback) returns an <img> for a match
    // or the fallback string (emoji) otherwise.
    var PANEL_ICON_SVG = {
      'overview': 'assets/svg/plugins/dashboard.svg',
      'preferences': 'assets/svg/preferences.svg',
      'active': 'assets/svg/rocket.svg',
      'gear': 'assets/svg/plugins/gear closet.svg',
      'gear-checklist': 'assets/svg/plugins/gear closet.svg',
      'gear-closet': 'assets/svg/plugins/gear closet.svg',
      'gear-optimizer': 'assets/svg/plugins/gear optimizer.svg',
      'celestial': 'assets/svg/plugins/celestial outlook.svg',
      'lunar': 'assets/svg/plugins/lunar phase.svg',
      'stats': 'assets/svg/plugins/stats.svg',
      'achievements': 'assets/svg/plugins/achivements.svg',
      'discovery': 'assets/svg/plugins/discovery.svg',
      'crew': 'assets/svg/plugins/adventure crew.svg',
      'favourites': 'assets/svg/plugins/favourites.svg',
      'saved-routes': 'assets/svg/plugins/routes.svg',
      'skytime': 'assets/svg/plugins/skyline.svg',
      'journal': 'assets/svg/plugins/journal.svg',
      'pitch': 'assets/svg/plugins/pitch guide.svg',
      'briefing': 'assets/svg/plugins/briefing.svg',
      'trip-designer': 'assets/svg/plugins/globe.svg',
      'trips': 'assets/svg/plugins/trips.svg',
      // Hydration & Nutrition — the panel id the rail sheet mounts under (the
      // widget / full-widget ids above are WIDGET ids, not panel ids). Without
      // these entries InspectorSlot found no brand SVG for the panel and fell
      // back to its emoji (🍽️), so the sheet head wore a plate while the rail
      // tab, the panel hero and the full widget all drew the hydration SVG
      // (user report: "the icon here is wrong too"). One surface, one mark.
      'hydration-and-nutrition': 'assets/svg/plugins/hidratation.svg',
      'hydration-and-nutrition-card': 'assets/svg/plugins/hidratation.svg',
      // The calendar panel's own icon (sheet title + condensed header): the
      // brand SVG the rail tab, the gallery and both widget surfaces draw.
      'calendar': 'assets/svg/plugins/calendar.svg',
      'summary': 'assets/svg/plugins/summary.svg',
      'widgets': 'assets/svg/plugins/widget.svg',
      'trip-history': 'assets/svg/plugins/history.svg',
      'tips': 'assets/svg/plugins/travel tips.svg',
      'TipsFull': 'assets/svg/plugins/travel tips.svg',
      // Travel Helper has no SVG here either (user report 2026-10-17): the
      // panel hero, the sheet head and the full-widget inspector head all fall
      // through to the 🆘 in `ICONS` (InspectorSlot) / `_heroIcon`, the same mark
      // the rail tab and the Extensions card wear. The `tips` / `TipsFull` keys
      // above are TIPS-SURFACE ids (the carousel's panels and their own artwork),
      // not this plugin's — since the `tips` PLUGIN was retired into
      // `travelHelper` (2026-10-18), the widgets it owns still open those
      // panels, so the lightbulb asset stays for them while the advice surfaces
      // never pick it up.
    };
    window.__PANEL_ICON_SVG = PANEL_ICON_SVG;
    window.__renderPanelIcon = function (id, fallback) {
      var svg = id && PANEL_ICON_SVG[id];
      if (svg) {
        return '<img class="panel-icon-img" src="' + svg.replace(/ /g, '%20') + '" alt="" aria-hidden="true" draggable="false">';
      }
      return (fallback != null) ? fallback : '';
    };

  })();
</script>
