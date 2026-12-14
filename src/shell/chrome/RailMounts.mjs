/**
 * RailMounts.mjs — P1.3 PR-N — left rail mount function.
 * ======================================================
 *
 * Registers the left-rail chrome with the shell registry. Per the §7
 * spec: "Rail icons route to the existing modals (no behavior change
 * yet)" — the 4 tab buttons enter the active-trip workspace through
 * `window.globalEnterTripMode(tabId)`, the compatibility seam that
 * delegates to the modern shell panels. Canvas re-mount per tab (the
 * real shell-rail affordance) is deferred to P2.1 / P3.1 / P4.1.
 *
 * Mount function flow:
 *   1. Set the slot's innerHTML to the rail markup (string template —
 *      greppable + testable).
 *   2. Wire each button's onClick → `globalEnterTripMode(tabId)`. The
 *      compatibility seam resolves legacy tab names to the modern panel
 *      registry, so the rail does not depend on the retired result view.
 *   3. Subscribe to `globalShellMode.onChange()` so the rail updates
 *      its selected-tab indicator if mode flips (defer — only matters
 *      when P4.1 wires the canvas swap; for P1.3 we leave the
 *      active rail tab stable across mode flips to match the spec's
 *      "no behavior change" intent).
 *
 * NO `import` statements — references to globalShellRegistry +
 * globalShellMode go via `window.*` because the GAS include pipeline
 * inlines every .mjs into a single `<script type="module">` block in
 * src/views/index-shell.html (see src/shell/README.md "Known Gotcha").
 *
 * Tests: src/shell/shell.tests.js (groups 21–25)
 */

// Tab catalogues — one per shell mode.
//
// Dashboard: pinned top (Dashboard) + plugin-driven dynamic tabs +
//            pinned bottom (Preferences). Dynamic section is assembled
//            from the plugin catalog (window.globalGetAllPlugins) so the
//            sidebar reflects the user's enabled plugins. Falls back to
//            a static list when the catalog is unavailable (early boot,
//            test envs without PluginsManager loaded).
// Designing (trip planner): 4 form-section jump anchors.
// Deployed (active trip):  the original 4 trip-level tabs.
const PINNED_TOP = [
  { id: 'overview', icon: '🏠', label: 'Home' },
];
const PINNED_BOTTOM = [
  { id: 'preferences', icon: '⚙️', label: 'Preferences', separator: true },
];

// Dashboard tabs that paint in the FIXED footer block instead of a scrollable
// category group — the same decision the deployed rail already makes, and for
// the same reason: Travel Helper is the SAFETY surface, and as one entry among
// plugin-category groups it was the button a long list could push out of reach.
//
// The tab itself is not declared here. It comes from the plugin catalogue like
// every other dashboard tab (fixtures/plugin-surfaces.json5 declares
// `{ mode: 'dashboard', tab: 'travelHelper' }`), so switching the plugin off
// removes the button — the same ownership rule the deployed rail's plugin gate
// already enforces. This list only says WHERE it is painted.
//
// The tab is marked `pinned` in `applyVisibility` below, because a footer-pinned
// tab cannot honour what the customize menu offers it: a drag handle or a hide
// toggle for a button whose position is fixed is a control that does nothing.
const DASHBOARD_FOOTER_TOOL_TAB_IDS = ['travelHelper'];
const FALLBACK_DASHBOARD_TABS = [
  // Last-resort boot/test fallback. When plugin metadata is available,
  // buildDashboardTabs() uses the owning plugin.category instead. These
  // entries intentionally carry no hand-maintained category taxonomy; an
  // unavailable catalogue is rendered under the neutral "Other" heading.
  { id: 'trip-designer', icon: '✏️', label: 'Trip Designer' },
  { id: 'crew',           icon: '👥', label: 'Crew' },
  { id: 'favourites',     icon: '⭐', label: 'Favourites' },
  { id: 'saved-routes',   icon: '🗺️', label: 'Routes' },
  { id: 'trips',          icon: '📋', label: 'Trips' },
  { id: 'gear',           icon: '🎒', label: 'Gear Closet' },
  { id: 'gear-optimizer', icon: '⚖️', label: 'Gear Pack Optimizer' },
  { id: 'celestial',      icon: '🌌', label: 'Celestial Outlook' },
  { id: 'lunar',          icon: '🌙', label: 'Lunar Forecast' },
  { id: 'trip-history',   icon: '📜', label: 'Trip History' },
  { id: 'stats',          icon: '📊', label: 'Stats' },
  { id: 'achievements',   icon: '🏆', label: 'Achievements' },
  { id: 'discovery',      icon: '🧭', label: 'Discovery' },
  { id: 'skytime',        icon: '🌇', label: 'Skytime' },
  { id: 'widgets',        icon: '🧩', label: 'Widgets' },
];

/** Sidebar-locale string lookup — delegates to the ONE shared resolver
 *  (js/i18n-bridge.mjs, imported by the host module block). It prefers the
 *  globalT bridge seam (where the shell.* + sidebar.* keys live), then the
 *  runtime dict, then the English literal. Locale comes from the app's
 *  persisted key (localStorage.td_locale) — the previous copy here read
 *  `window.__tripDesignerLocale` / `window.globalUserPreferencesStore`,
 *  both of which are unset outside the Trip Designer, so the rail's Spanish
 *  labels were unreachable. */
function _railT(key, fallback) {
  return resolveText(key, fallback || key);
}

/**
 * THE PHONE BAR SHOWS FIVE TABS AND A MORE SHEET (FM-1, user request
 * 2026-11-21: "4-5 primary bottom tabs plus a More sheet").
 *
 * ≤480px used to put EVERY rendered tab in the bar and let it scroll sideways
 * (15+ dashboard tabs, 8 deployed ones) — a strip, not a navigation. These are
 * the tabs that stay on the bar; everything else is still rendered, marked
 * `data-rail-overflow="1"` and hidden by CSS at that width, and listed in the
 * More sheet. Nothing is removed from the DOM, so routing, badges and the
 * keyboard model are exactly what they were.
 *
 * A list, not a count: "the first five rendered" would move when a plugin is
 * switched off, and the one tab a walker needs (Gear Checklist / Active Trip)
 * must not be the one a reorder pushes off the bar.
 */
const MOBILE_PRIMARY_TAB_IDS = {
  dashboard: ['overview', 'trip-designer', 'trips', 'gear', 'travelHelper'],
  deployed: ['briefing', 'active', 'summary', 'gear-checklist', 'travelHelper'],
};

/** Localized label for a rail tab (keyed by stable tab id). */
function _railTabLabel(tab) {
  return _railT('sidebar.tab.' + tab.id, (tab && tab.label) || tab.id);
}
if (typeof window !== 'undefined') window._railT = _railT;

/** Slugify a plugin category ('Planning Utilities' → 'planning-utilities'). */
function _railCatSlug(cat) {
  return String(cat || 'Other').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'other';
}

/** Localized category heading. */
function _railCatLabel(cat) {
  return _railT('sidebar.cat.' + _railCatSlug(cat), cat || 'Other');
}

// Tab id → onboarding plugin desc key. The onboarding preset-picker already
// ships translated plugin descriptions (onboarding.presetInfo.w.<id>.desc in
// en + es), so the rail subtext reuses those instead of duplicating the
// catalogue descriptions. Tabs without a matching onboarding key fall back
// to the raw English catalogue desc (data, not chrome).
const _RAIL_SUBTEXT_ONBOARDING_KEY = {
  'widgets': null, // system plugin — dedicated sidebar.tab.widgets.sub key
  'celestial': 'onboarding.presetInfo.w.celestial.desc',
  'lunar': 'onboarding.presetInfo.w.lunar.desc',
  'skytime': 'onboarding.presetInfo.w.sky.desc',
  'favourites': 'onboarding.presetInfo.w.locations.desc',
  'saved-routes': 'onboarding.presetInfo.w.map.desc',
  'crew': 'onboarding.presetInfo.w.adventureTeam.desc',
  'stats': 'onboarding.presetInfo.w.lifetime.desc',
  'achievements': 'onboarding.presetInfo.w.achievements.desc',
  'pitch': 'onboarding.presetInfo.w.pitch.desc',
};

// Tabs that are NOT plugin surfaces (the shell's own doors) have no catalogue
// description to borrow, so their rail button collapsed to a bare label while
// its neighbours carried a two-line copy (user report: "some elements of the
// sidebars are missing the rail-tab-subtext"). Each entry is [dict key, EN
// default]; the dictionary carries the Spanish line.
const _RAIL_SUBTEXT_LOCAL = {
  'preferences': ['sidebar.tab.preferences.sub', 'Plugins, units, appearance and data.'],
  'active': ['sidebar.tab.active.sub', 'The trip you are on \u2014 briefing, gear and journal.'],
  'map': ['sidebar.tab.map.sub', 'Routes, maps and saved places for this trip.'],
  'calendar': ['sidebar.tab.calendar.sub', 'Past, current and upcoming trips.'],
  'gear-checklist': ['sidebar.tab.gear-checklist.sub', 'What this trip asks you to carry, item by item.'],
  'journal': ['sidebar.tab.journal.sub', 'Notes and log entries from the trail.'],
  'briefing': ['sidebar.tab.briefing.sub', 'Weather, hazards and the plan in one place.'],
  'summary': ['sidebar.tab.summary.sub', 'How the trip is shaping up, in numbers.'],
  'tips': ['sidebar.tab.tips.sub', 'Field tips matched to this trip.'],
  'trips': ['sidebar.tab.trips.sub', 'Every trip you have planned or finished.'],
  // Travel Helper is a plugin tab, but its catalogue description is the long
  // plugin-catalogue blurb; the rail wants the one-line door copy its
  // neighbours carry (user request: "we need a subtext").
  'travelHelper': ['sidebar.tab.travelHelper.sub', 'Emergency SOS, first aid and field fixes.'],
  'trip-designer': ['sidebar.tab.trip-designer.sub', 'Plan where, when and who \u2014 then dial it in.'],
  // Rail-specific concise copy (preferred over long onboarding/catalog blurbs).
  'widgets': ['sidebar.tab.widgets.sub', 'Weather, ideas and quick tools'],
  'discovery': ['sidebar.tab.discovery.sub', 'Find nearby trails and places'],
  'gear': ['sidebar.tab.gear.sub', 'Manage your gear closet and items'],
  'gear-optimizer': ['sidebar.tab.gear-optimizer.sub', 'Optimize pack weight and coverage'],
  'trip-history': ['sidebar.tab.trip-history.sub', 'Past trips and search history'],
};

/** Localized subtext for a rail tab (reuses the onboarding desc keys). */
function _railSubtext(tabId, fallbackDesc) {
  // Prefer explicit rail-specific subtext keys for concise, contextual copy.
  const railKey = 'sidebar.tab.' + tabId + '.sub';
  const direct = _railT(railKey, '');
  if (direct && direct !== railKey) return direct;

  const key = _RAIL_SUBTEXT_ONBOARDING_KEY[tabId];
  if (key) {
    const v = _railT(key, fallbackDesc || '');
    if (v && v !== key) return v;
  }
  // The catalogue's weather description is about hourly conditions and wind —
  // true of the tracker, wrong for the meal planner. Its own sub-line lives in
  // the rail dictionary so the two hydration surfaces do not trade copy.
  if (tabId === 'hydration-and-nutrition') {
    return _railT('sidebar.tab.hydration-and-nutrition.sub', fallbackDesc || '');
  }
  // A shell-owned tab with no catalogue description answers from the rail's own
  // dictionary rather than rendering a label with no second line.
  const local = _RAIL_SUBTEXT_LOCAL[tabId];
  if (local) return _railT(local[0], fallbackDesc || local[1]);
  return fallbackDesc || '';
}

/**
 * Assemble the dashboard rail tab list from the enabled plugin catalog.
 * Falls back to FALLBACK_DASHBOARD_TABS only when the catalog is unavailable
 * (early boot, test envs without PluginsManager loaded). When the catalog
 * is present but all plugins are disabled, the dynamic section is empty
 * and only PINNED_TOP + PINNED_BOTTOM remain.
 */
function buildDashboardTabs(includeHidden) {
  // Prefer the runtime catalogue API, but use the generated pluginList
  // directly during the short boot window before PluginsManager publishes
  // globalGetAllPlugins. Both paths read plugin.category; the static tab
  // fallback is only a last-resort degraded mode when neither catalogue is
  // available.
  const allPlugins = (typeof window.globalGetAllPlugins === 'function')
    ? window.globalGetAllPlugins()
    : (typeof window !== 'undefined' && Array.isArray(window.pluginList)
      ? window.pluginList : null);

  // Resolve a tab's persisted visibility override (sidebar_hide_<tabId>).
  // An explicit override wins; otherwise fall back to the entry default.
  function resolveHidden(tabId, defaultHidden) {
    if (typeof window === 'undefined' || !window.localStorage) return !!defaultHidden;
    const raw = window.localStorage.getItem('sidebar_hide_' + tabId);
    return raw === null ? !!defaultHidden : (raw === 'true');
  }

  // Resolve a tab's persisted priority override (sidebar_priority_<tabId>),
  // written by the right-click popover's drag-reorder. An explicit numeric
  // override wins; otherwise fall back to the entry default.
  function resolvePriority(tabId, defaultPriority) {
    if (typeof window === 'undefined' || !window.localStorage) return defaultPriority;
    const raw = window.localStorage.getItem('sidebar_priority_' + tabId);
    if (raw === null || raw === '') return defaultPriority;
    const n = parseInt(raw, 10);
    return isNaN(n) ? defaultPriority : n;
  }

  // Mark pinned structural tabs (Dashboard / Preferences) as always-visible
  // and stamp every entry with its resolved hidden state. When includeHidden
  // is true, hidden tabs are KEPT (tagged hidden:true) so the right-click
  // visibility menu can list them for re-enabling; otherwise they're
  // filtered out of the rendered rail.
  function applyVisibility(list) {
    const marked = list.map(function (t) {
      // Pinned = "this tab keeps its place": the two structural controls plus
      // whatever the footer paints (DASHBOARD_FOOTER_TOOL_TAB_IDS). A pinned tab
      // is never hidden and carries no reorder affordance in the customize menu,
      // which is the contract that menu's pin / aria-disabled state promises.
      const pinned = t.id === 'overview' || t.id === 'preferences'
        || DASHBOARD_FOOTER_TOOL_TAB_IDS.indexOf(t.id) !== -1;
      return Object.assign({}, t, {
        label: _railTabLabel(t),
        pinned: pinned,
        // Dashboard grouping is metadata-driven. Pinned controls are kept
        // outside the category groups; dynamic tabs receive their owning
        // plugin category below (or a neutral degraded-mode fallback).
        category: t.category || (pinned ? '' : 'Other'),
        hidden: pinned ? false : resolveHidden(t.id, t.hidden === true),
      });
    });
    return includeHidden ? marked : marked.filter(function (t) { return !t.hidden; });
  }    if (!allPlugins) {
    // Fallback catalogue: stamp index-based default priorities and honor
    // persisted sidebar_priority_<id> overrides so the right-click reorder
    // works even when the plugin catalog isn't loaded. Pinned tabs stay at
    // the edges — only the dynamic middle is sorted.
    const fallbackMiddle = FALLBACK_DASHBOARD_TABS.map(function (t, i) {
      return Object.assign({}, t, { priority: resolvePriority(t.id, (i + 1) * 10) });
    });
    fallbackMiddle.sort(function (a, b) { return a.priority - b.priority; });
    return applyVisibility([...PINNED_TOP, ...fallbackMiddle, ...PINNED_BOTTOM]);
  }

  const tier = (typeof window.globalGetUserTier === 'function')
    ? window.globalGetUserTier() : 'basic';
  const userIsPro = tier === 'pro';
  const ls = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null;
  const seen = new Set();
  const dynamic = [];
  for (const plugin of allPlugins) {
    if (!plugin.surfaces || !plugin.surfaces.sidebar) continue;
    const enabled = typeof window.globalIsPluginEnabled === 'function'
      ? window.globalIsPluginEnabled(plugin.id)
      : (ls ? ls.getItem('plugin_' + plugin.id) !== 'false' : true);
    if (!enabled) continue;
    if (plugin.tier === 'pro' && !userIsPro) continue;
    for (const entry of plugin.surfaces.sidebar) {
      if (entry.mode !== 'dashboard') continue;
      if (seen.has(entry.tab)) continue;
      seen.add(entry.tab);

      // Same sidebar_priority_<tabId> contract as resolvePriority() below
      // (plugin path inlines it; the fallback + CORE_TABS use the helper).
      // Keep both reading the same key + parseInt so reorders persist the
      // same way across plugin-driven and fallback rails.
      const priorityOverride = ls ? parseInt(ls.getItem('sidebar_priority_' + entry.tab) || '', 10) : NaN;
      const priority = !isNaN(priorityOverride)
        ? priorityOverride
        : (typeof entry.priority === 'number' ? entry.priority : (typeof plugin.priority === 'number' ? plugin.priority : 100));

      dynamic.push({
        id: entry.tab,
        icon: _ICON_FOR_TAB[entry.tab] || entry.icon || plugin.icon || '📌',
        label: entry.label || plugin.label || entry.tab,
        subtext: plugin.desc || '',
        category: plugin.category || 'Other',
        priority: priority,
        hidden: resolveHidden(entry.tab, entry.hidden === true || entry.sidebarHidden === true),
      });
    }
  }

  // Always include core app tabs that aren't plugin-driven (widgets
  // panel). These are app-level panels, not plugin-specific features.
  // Deduplicate by id in case a plugin already declares the same tab.
  // Core tabs also resolve sidebar_priority_<id> overrides so the
  // right-click reorder can move them among the dynamic section.
  const CORE_TABS = [
    { id: 'widgets', icon: '🧩', label: 'Widgets', priority: 200 },
  ];
  for (var ci = 0; ci < CORE_TABS.length; ci++) {
    var ct = CORE_TABS[ci];
    if (!seen.has(ct.id)) {
      seen.add(ct.id);
      dynamic.push(Object.assign({}, ct, {
        priority: resolvePriority(ct.id, ct.priority),
        hidden: resolveHidden(ct.id, false),
      }));
    }
  }

  // Priority-based sorting (ascending numerical order: lower number = higher
  // priority). Done AFTER core-tab merge so reordered core tabs participate.
  dynamic.sort(function (a, b) { return a.priority - b.priority; });

  return applyVisibility([...PINNED_TOP, ...dynamic, ...PINNED_BOTTOM]);
}

const _ICON_FOR_TAB = {
  'overview': '📊',
  'favourites': '⭐',
  'discovery': '🧭',
  'gear': '🎒',
  'gear-optimizer': '⚖️',
  'celestial': '🌌',
  'lunar': '🌙',
  'trip-history': '📜',
  'stats': '📊',
  'achievements': '🏆',
  'skytime': '🌇',
  'crew': '👥',
  'weather': '🌤️',
  'hydration': '💧',
  // Hydration & Nutrition — the meal planner's rail tab (its own
  // `hydrationNutrition` Pro plugin since 2026-10).
  // 💧 is taken by the tracker's tab above, and the two are different
  // questions (how much to drink vs what to eat), so they must not share a
  // glyph. The rail uses 🍽️ rather than the panel's 🍱 (user report: at
  // compact-rail size the bento box read as a generic grid, not as food);
  // the plate-and-cutlery mark stays legible at 18px and says "eat here".
  'hydration-and-nutrition': '🍽️',
  'insights': '🛡️',
  'trips': '📋',
  'trip-designer': '✏️',
  'widgets': '🧩',
  'journal': '📓',
  'conditions': '🌦️',
  'gear-checklist': '🎒',
  'active': '🌍',
  'summary': '📊',
  'saved-routes': '🗺️',
};

// Empty — the back button now lives in the TripDesignerView canvas header.
// The rail column is collapsed to 0 via CSS (.shell-mode-designing).
const DESIGNING_TABS = [];

// Empty — the top pinned slot was retired with the pinned navigation tabs
// (Trip Designer / back-to-dashboard). The breadcrumb badges in the Active
// Trip canvas head replaced them; the deployed pinned-top div is only
// rendered when this array is non-empty (see renderRailIfChanged).
const DEPLOYED_PINNED_TOP = [];

// Deployed (active trip) sidebar — one middle list, painted by `renderRail`
// as two labelled sections plus a pinned footer:
//   Journey (DEPLOYED_PRIMARY_TAB_IDS): Briefing, Active, Summary
//   Tools   (DEPLOYED_TOOL_TAB_IDS):    Gear Pack, Hydration & Nutrition,
//                                       Journal, Pitch Guide, Map,
//                                       Travel Helper
//   Bottom pinned:                      Preferences
// INVARIANT: every id below MUST appear in exactly one of those two section
// lists. `renderRail` splits the visible list by membership, so an id in
// neither list is silently never painted — the tab still shows in the ⋯
// customize menu and still resolves through globalShowPanel, but the rail
// renders no button for it. That is exactly how `insights` was lost; the
// partition assertion in deployed-rail-declared-tabs.tests.js now fails on
// the next one.
// User requests: the pinned navigation tabs (Trip Designer / Exit to
// Dashboard) were REMOVED — the Active Trip canvas head now carries the
// breadcrumb badges (← Dashboard / ← Trip Designer) instead. The Route Map
// rail tab was removed earlier, then re-introduced as a dedicated MAP tool
// tab (user request: active-trip route on the full map; owned by the
// In-App Map plugin, hidden when that plugin is disabled).
// The middle tab ICONS mirror the Active Trip mission stepper steps
// (#at-rm-stepper) 1:1 so both surfaces show the same glyphs (user
// request: the sidebar should match the stepper).
const DEPLOYED_TABS = [
  { id: 'briefing',        icon: '🌤️', label: 'Briefing'             },
  // Hydration & Nutrition tool tab — user request 2026-10: the sidebar needs
  // the same button the widget has. It opens the meal PLANNER (the plan, this
  // trip's picks, the pantry, the shopping list) in the inspector, which is
  // the half of "what do I carry" the Gear Pack cannot answer. Gated on its
  // own `hydrationNutrition` Pro plugin (which requires `weather`), see
  // _deployedTabPluginId below.
  { id: 'hydration-and-nutrition', icon: '🍽️', label: 'Hydration & Nutrition' },
  { id: 'gear-checklist',  icon: '🎒', label: 'Gear Pack'           },
  { id: 'active',          icon: '🚀', label: 'Active'              },
  // Journal tool icon = 📓 (the Journal identity across the hero/modal);
  // the 🥾 boot belongs to the stepper's On Trail step node only (user
  // request — the two used to share the boot and read as the same thing).
  { id: 'journal',         icon: '📓', label: 'Journal'              },
  // Pitch Guide tool tab — gated on the standalone `pitch` Pro plugin
  // (see _deployedTabPluginId below). Opens the pitch inspector panel
  // (AT_RAIL_MOUNT_FNS -> mountPitchFull drawer) from the Active Trip
  // sidebar, like the other optional tools.
  { id: 'pitch',           icon: '⛺', label: 'Pitch Guide'           },
  // Route Map tool tab — user request: a MAP button on the Active Trip
  // sidebar. Opens the trip's route (or the start → waypoints → destination
  // chosen when the trip was created) on the full MapPanel in VIEW-ONLY mode
  // (user request: on trail the map is read, not edited). Routed through the
  // dedicated globalOpenActiveTripMap seam (see _deployedOpenTool below) so
  // it opens as a full panel overlay instead of the AT side inspector.
  { id: 'map',             icon: '🗺️', label: 'Map'                  },
  // Smart Insights is NOT here: the tab was removed (user request). It had been
  // re-listed to fix D16/D17 — and the `insights` plugin's fixture declaration
  // `{ mode: 'deployed', tab: 'insights', label: 'Smart Insights' }` was removed
  // with it. That pairing is deliberate: the dynamic rail skips every non-
  // dashboard surface, so a `deployed` declaration is only ever rendered via
  // this list. Leaving the declaration behind while dropping the entry is
  // exactly the dead claim D16 was filed about, and
  // deployed-rail-declared-tabs.tests.js fails on a declared-but-unrendered tab
  // rather than letting it ship again.
  //
  // The plugin itself is unchanged: its widget slot, its AT-25 inspector panel
  // and the Trip Score it owns all stay, and the panel remains reachable through
  // globalShowPanel('insights') (the WidgetRegistry FullWidget bridge).
  // Travel Helper → the `travelHelper` plugin's deployed surface
  // (`{ mode: 'deployed', tab: 'travelHelper', label: 'Travel Helper' }` in
  // fixtures/plugin-surfaces.json5). Gated by `_deployedTabPluginId` below:
  // with Travel Helper switched off the tab goes with it rather than advertise
  // a surface its owner has withdrawn. The tab id stays `advice` (the panel id,
  // its dict keys and its RPC/catalogue all keep that name) — only the display
  // name is Travel Helper.
  //
  // ICON 🆘 (user request): the tab reads as HELP/EMERGENCY, not as a tip. The
  // lightbulb said "advice" while the surface's other half is the SOS path, and
  // it was the quietest mark in the rail — the one button whose whole point is
  // "find me fast under stress". The plugin's declared icon in
  // fixtures/plugin-surfaces.json5 is the same glyph, so the Extensions card
  // and the tab cannot disagree.
  //
  // POSITION: listed here (so the plugin gate, the ⋯ menu and _deployedOpenTool
  // routing all keep working unchanged) but PAINTED in the fixed footer, right
  // above Preferences — see DEPLOYED_FOOTER_TOOL_TAB_IDS.
  { id: 'travelHelper',          icon: '🆘', label: 'Travel Helper'         },
  { id: 'summary',         icon: '📊', label: 'Summary'              },
];
const DEPLOYED_PINNED_BOTTOM = [
  // User request: Preferences is reachable from the Active Trip sidebar too
  // (deployed rail). Wired to globalShowPanel('preferences') by the
  // deployed click handler.
  { id: 'preferences', icon: '⚙️', label: 'Preferences' },
];

// Tool tabs that render in the FIXED footer block instead of the scrollable
// middle — painted directly above the pinned Preferences button (user request:
// "move it just above the preferences button", "easy to see").
//
// Travel Helper is the safety surface: as the last entry of the scrolling tool
// list it was the one button that a short viewport (or a long plugin list on a
// phone) could keep out of sight, which is the opposite of what an emergency
// affordance needs. It stays in DEPLOYED_TABS and in DEPLOYED_TOOL_TAB_IDS, so
// everything else about it is unchanged: the plugin gate still removes it with
// its plugin, the ⋯ menu still lists it, its click still routes through
// _deployedOpenTool, and it still opens a tool WITHOUT taking the active-tab
// highlight. Only WHERE it is painted moved.
const DEPLOYED_FOOTER_TOOL_TAB_IDS = ['travelHelper'];

// Assemble the deployed (active trip) rail tabs in DOM order — the list the
// ⋯ customize trigger shows in Active Trip mode (RailContextMenu.mjs).
// Every entry is pinned: the deployed sidebar is a fixed trip list (same
// treatment as structural dashboard tabs, so the menu lists them read-only
// with a 📌 pin instead of hide/reorder toggles). Signature mirrors
// buildDashboardTabs(includeHidden) for a uniform menu contract; deployed
// tabs are never hidden so both modes return the full list.
function buildDeployedTabs() {
  // User request: mirror the stepper — tabs whose plugin is disabled are
  // omitted (journal / gear-checklist), same as the stepper skips the step.
  return [...DEPLOYED_PINNED_TOP, ...deployedTabsVisible(), ...DEPLOYED_PINNED_BOTTOM].map(function (t) {
    return Object.assign({}, t, { label: _railTabLabel(t), pinned: true, hidden: false, category: '' });
  });
}  // Stepper-parity map: each deployed middle rail tab corresponds to one
// step in the Active Trip roadmap stepper (#at-rm-stepper). Lock state,
// icons, and hover highlight all mirror the stepper (user request). The
// reverse map lets the Active Trip view find its rail tab by step key.
// Only the mandatory journey tabs mirror the roadmap. Gear Pack and Journal
// are optional tools and live in their own sidebar section below it.
const DEPLOYED_TAB_TO_STEP = {
  'briefing': 'weather',
  'active': 'ontrail',
  'summary': 'summary',
};
const DEPLOYED_PRIMARY_TAB_IDS = ['briefing', 'active', 'summary'];
const DEPLOYED_TOOL_TAB_IDS = ['hydration-and-nutrition', 'gear-checklist', 'journal', 'pitch', 'map', 'travelHelper'];

// Open a deployed (Active Trip) tool from the rail — shared by the mouse
// click path and the roving keyboard nav so both behave identically.
// Generic tools route through globalShowPanel (which ActiveTripView wires
// to the AT side inspector / registered InspectorSlot panels). The MAP tool
// opens the trip's route on the VIEW-ONLY MapPanel via the dedicated
// globalOpenActiveTripMap seam (owned by ActiveTripView); a fallback call
// keeps the button working if that seam isn't loaded yet (early boot).
function _deployedOpenTool(tabId) {
  if (tabId === 'map') {
    // THE SAME FULL MAP THE ROUTE CARD AND ITS PANEL OPEN (user report
    // 2026-12-11: "tapping [the Map rail tab] should also open the same as when
    // we tap [the route map]"). One trip, ONE map surface: the canvas read-only
    // map is the seam the route card's preview and the route panel's own map
    // both use, so the rail asks it first. A host with no Active Trip canvas
    // (the dashboard rail) keeps its own routing below.
    try {
      var canvasEl = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
        ? document.querySelector('#at-canvas') : null;
      if (canvasEl && typeof window !== 'undefined'
          && typeof window.atOpenCanvasMapReadOnly === 'function'
          && window.atOpenCanvasMapReadOnly(canvasEl, null, null, {})) return;
    } catch (_) { /* no canvas map → the trip seam below */ }
    if (typeof window !== 'undefined' && typeof window.globalOpenActiveTripMap === 'function') {
      try { window.globalOpenActiveTripMap(); } catch (err) {
        console.warn('[RailMounts] globalOpenActiveTripMap threw:', err);
      }
      return;
    }
    // Fallback — no trip-specific seam available yet: open a plain full
    // MapPanel (empty waypoints, editable). The seam owns route seeding AND
    // the view-only decision, not this.
    if (typeof window !== 'undefined' && window.globalRightInspector
        && typeof window.globalRightInspector.mountPanel === 'function') {
      try { window.globalRightInspector.mountPanel('map', null, { push: true, fullscreen: true }); } catch (_) {}
      return;
    }
  }
  if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
    try { window.globalShowPanel(tabId); } catch (err) {
      console.warn('[RailMounts] globalShowPanel(' + tabId + ') threw:', err);
    }
  }
}

// User request: the Active Trip sidebar must match the mission stepper — if
// a step is unavailable (its plugin disabled) the matching sidebar button is
// hidden too, exactly like the stepper skips the step. Journal → journal
// plugin; Gear Pack → gearManager plugin. Mirrors atHydrateStepper's
// stepVisibleKeys gating in ActiveTripView.mjs (keep both in sync).
function _deployedTabPluginId(tabId) {
  if (tabId === 'journal') return 'journal';
  if (tabId === 'gear-checklist') return 'gearManager';
  if (tabId === 'pitch') return 'pitch';
  // MAP tool → the In-App Map plugin owns the deployed Route Map sidebar
  // surface (handbook §3 "In-App Map"; mirrors atMapPluginEnabled in
  // ActiveTripView — the map card hides when its plugin is disabled).
  if (tabId === 'map') return 'map';
  // Hydration & Nutrition (meal planner) → its OWN Pro plugin since 2026-10
  // (`hydrationNutrition`), which declares the rail tab, both widget slots and
  // the inspector panel. It REQUIRES `weather` (the estimate is derived from
  // the forecast's temperature band), so switching weather off still hides the
  // planner — `globalIsPluginEnabled` resolves the dependency chain — but the
  // forecast no longer DECIDES whether the planner exists.
  if (tabId === 'hydration-and-nutrition') return 'hydrationNutrition';
  // Travel Helper (the 💡 advice panel) is its OWN plugin — split out of `tips`
  // (user request). It used to return 'tips', so switching off the Travel Tips
  // carousel also deleted this tab; the advice panel is the safety surface
  // (its emergency half carries the SOS escalation path) and must not hang off
  // an onboarding widgets toggle. Its deployed sidebar surface is declared
  // under `travelHelper` in fixtures/plugin-surfaces.json5. Same rule as every
  // other plugin-gated tool tab: the plugin off means the tab is not rendered.
  if (tabId === 'travelHelper') return 'travelHelper';
  return null;
}
function _deployedPluginEnabled(pluginId) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      return !!window.globalIsPluginEnabled(pluginId);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('plugin_' + pluginId) !== 'false';
    }
  } catch (_) {}
  return true; // no plugin metadata → show the button (stepper shows the step too)
}
// The tabs a FINISHED trip stops offering (user request: "if the trip is
// finished, don't show [Hydration & Nutrition / Gear Pack / Journal / Pitch]").
// Nothing behind the tools still holds this trip's data — the finish teardown
// clears the pack checklist, the meal picks and the live day log — so the button
// would reopen an editor onto an empty trip. What the trip DID carry is on its
// archived record, reached through the Summary's review doors and Trip History.
//
// BRIEFING AND ACTIVE RETIRE TOO (user request): both are phases the trip has
// left. Their tabs used to stay so the stepper could own their locked/done state,
// and clicking one answered with a "trip finished" toast — a nav item whose only
// possible answer is "no" reads as broken chrome on a page whose whole job is
// the wrap-up. The Summary tab is the finished page; the wrap hub's cards are the
// doors out of it. The Map stays (route view-only) and the Travel Helper is the
// emergency surface, which is never gated.
const DEPLOYED_FINISHED_HIDDEN_TABS = ['briefing', 'active', 'hydration-and-nutrition', 'gear-checklist', 'journal', 'pitch'];

function _isDeployedTabVisible(tabId) {
  var pluginId = _deployedTabPluginId(tabId);
  if (pluginId && !_deployedPluginEnabled(pluginId)) return false;
  if (DEPLOYED_FINISHED_HIDDEN_TABS.indexOf(tabId) !== -1 && _tripIsFinished()) return false;
  // Pitch Guide is overnight-only: hide the rail tab on day trips so the
  // surface is never reachable when there is no campsite to plan.
  if (tabId === 'pitch' && pluginId && _deployedPluginEnabled(pluginId)) {
    try {
      if (typeof window !== 'undefined' && typeof window.atReadTripDraft === 'function') {
        var draft = window.atReadTripDraft();
        if (draft && !_railIsOvernightTrip(draft)) return false;
      }
    } catch (_) {}
  }
  return true;
}

// Overnight detection (mirrors GearPackCore + TripOpportunityEngine).
// A day trip has none of these signals: durationDays ≤ 1, no explicit
// overnight/duration flags, no nights count, and durationHours < 18.
function _railIsOvernightTrip(draft) {
  if (!draft) return false;
  if (draft.isOvernight || draft.stayOvernight || draft.overnight) return true;
  if (draft.tripType === 'overnight' || draft.duration === 'overnight') return true;
  if (typeof draft.nights === 'number' && draft.nights > 0) return true;
  if (typeof draft.durationDays === 'number' && draft.durationDays > 1) return true;
  if (typeof draft.durationHours === 'number' && draft.durationHours >= 18) return true;
  return false;
}
// The deployed middle tab list, filtered by plugin availability. Used by
// every render/wiring path so the rail never shows a button for a plugin
// that's disabled (matches the stepper's hidden steps).
function deployedTabsVisible() {
  return DEPLOYED_TABS.filter(function (t) { return _isDeployedTabVisible(t.id); })
    .map(function (t) { return Object.assign({}, t, { label: _railTabLabel(t) }); });
}
const DEPLOYED_STEP_TO_TAB = {};
for (const _t in DEPLOYED_TAB_TO_STEP) {
  DEPLOYED_STEP_TO_TAB[DEPLOYED_TAB_TO_STEP[_t]] = _t;
}

// Backward-compat alias — deployed middle tabs are the canonical
// RAIL_TABS that legacy consumers (window.RAIL_TABS) expect.
const RAIL_TABS = DEPLOYED_TABS;

// Canonical panel registry — single source of truth for every panel
// exposed via globalRightInspector. Hoisted to module scope so both
// the dashboard-mode click handler AND any test/audit consumer can
// reference it without redeclaring. Includes panels WITHOUT rail tabs
// too (e.g. 'widgets' is opened from the widgets sub-panel).
// Synced with src/views/index-shell.html registerPanel(...) calls.
const PANEL_TABS = ['preferences', 'saved-routes', 'favourites', 'crew', 'celestial', 'lunar', 'trip-history', 'widgets', 'gear-optimizer', 'calendar', 'stats', 'achievements', 'gear-closet', 'discovery', 'skytime', 'profile', 'set-location', 'history', 'hydration-and-nutrition', 'travelHelper'];

// A.2 PR-N — Rail panel-as-modal IDs.
// Subset of PANEL_TABS ∩ DASHBOARD_TABS. The dashboard-mode click
// handler dispatches to globalRightInspector.mountPanel(tab.id) for
// any tab.id in PANEL_TABS (above). The designing-mode click handler
// uses this RAIL_PANEL_IDS list to short-circuit scrollIntoView for
// rail tabs that are panels. The remaining DASHBOARD_TABS
// (overview, trip-designer, trips, gear) keep their scrollIntoView
// fallback for non-panel interactions.
//
// T.15 — added 'gear-optimizer' so the designing-mode rail "Gear Closet"
// tab dispatches to mountPanel('gear-optimizer', { designingContext: true }).
// Without it, the rail falls through to the scrollIntoView fallback
// (which finds no DOM section and is a silent no-op — bug caught by
// code-reviewer-minimax-m3 2026-07-18).
const RAIL_PANEL_IDS = ['favourites', 'saved-routes', 'crew', 'celestial', 'lunar', 'trip-history', 'preferences', 'gear-optimizer', 'calendar', 'stats', 'achievements', 'gear-closet', 'discovery', 'skytime', 'profile', 'set-location', 'history', 'hydration-and-nutrition', 'travelHelper'];

// Default active tab — used when no persistence is present (matches
// the legacy trip-flow's first tab = briefing). Per the same "no
// behavior change" spec, this is hard-coded for P1.3; P2.1 lifts it
// into the legacy-trip-state restore pipeline.
const DEFAULT_ACTIVE_TAB = 'briefing';

// localStorage key for P1.3-floor persistence. Same naming scheme as
// the existing `td_shell_mode` key (see ShellMode + globalMountShell
// for the contract; td_shell_v2 was removed in Phase 105).
const ACTIVE_TAB_KEY = 'td_rail_active';

// Legacy localStorage key — the retired result flow wrote `last_active_tab`
// when users switched tabs pre-P1.3. Reading it preserves the user's
// last visited tab on first load after migrating to the shell.
const LEGACY_TAB_KEY = 'last_active_tab';

/**
 * Read the active tab from URL `?tab=<id>` > localStorage (new key) >
 * localStorage (legacy `last_active_tab`) > DEFAULT.
 * Mirrors ShellMode.check() shape so the two state machines feel
 * uniform to a new reader.
 * @returns {string} the resolved active tab id
 */
function resolveActiveTab() {
  if (typeof window === 'undefined') return DEFAULT_ACTIVE_TAB;
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const urlTab = urlParams.get('tab');
    if (urlTab && RAIL_TABS.some(t => t.id === urlTab)) {
      try { window.localStorage.setItem(ACTIVE_TAB_KEY, urlTab); } catch (_) {}
      return urlTab;
    }
  } catch (_) { /* URLSearchParams can throw in weird sandbox environments */ }
  try {
    const stored = window.localStorage.getItem(ACTIVE_TAB_KEY);
    if (stored && RAIL_TABS.some(t => t.id === stored)) return stored;
    // Legacy: returning users (who never wrote `td_rail_active`) land on
    // their actual last tab from the pre-P1.3 view, not the hard-coded
    // briefing default. Mirror the read into the new key so subsequent
    // reloads hit the fast path.
    const legacy = window.localStorage.getItem(LEGACY_TAB_KEY);
    if (legacy && RAIL_TABS.some(t => t.id === legacy)) {
      try { window.localStorage.setItem(ACTIVE_TAB_KEY, legacy); } catch (_) {}
      return legacy;
    }
  } catch (_) { /* localStorage may be unavailable */ }
  return DEFAULT_ACTIVE_TAB;
}

/**
 * Persist the active tab so the rail is sticky across reloads.
 * Graceful fallback if localStorage is unavailable (private browsing,
 * storage quota, etc).
 * @param {string} tabId
 */
function persistActiveTab(tabId) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ACTIVE_TAB_KEY, tabId);
    }
  } catch (_) { /* localStorage may be unavailable */ }
}

/**
 * AUTO-HIDE: PICKING A TAB PUTS THE RAIL AWAY.
 *
 * The auto-hide rail is revealed by `#shell-rail:hover` / `:focus-within`
 * (Shell.html). A press focuses the tab button it pressed, so the rail stayed
 * revealed after the user had already chosen — the panel opened behind a rail
 * that would not go away until they clicked somewhere else (user report
 * 2026-12-14: "if autohide (the sidebar) and tapping on any of the options,
 * i.e. hydration … we need to hide the sidebar").
 *
 * The press RELEASES focus, it does not change the behavior: the rail is still
 * auto-hide, and the pointer still holds it open while it rests on it (hover is
 * what the mode promises). Only a POINTER press releases — a button activated
 * from the keyboard fires a click too, with `detail === 0`, and those users
 * must keep focus on the tab they are on.
 */
function _wireAutoHideRelease(container) {
  if (!container || container.__tdAutoHideReleaseWired) return;
  if (typeof container.addEventListener !== 'function') return;
  container.__tdAutoHideReleaseWired = true;
  container.addEventListener('click', function (event) {
    if (!event || event.detail === 0) return;
    var target = event.target;
    var tab = target && typeof target.closest === 'function' ? target.closest('.rail-tab') : null;
    if (!tab) return;
    try {
      var shell = document.getElementById('shell');
      if (!shell || !shell.classList || !shell.classList.contains('sidebar-auto-hide')) return;
      var active = document.activeElement;
      if (active && active !== tab && container.contains && !container.contains(active)) return;
      if (active && typeof active.blur === 'function') active.blur();
    } catch (_) { /* a host without focus APIs keeps the rail as it was */ }
  }, true);
}

/**
 * Activate a tab — sets aria-selected="true" on the chosen button +
 * "false" on the others. Pure DOM mutation; no bus event for P1.3
 * (canvas re-mount lands in P2/P3/P4).
 * @param {HTMLElement} container - the #shell-rail node
 * @param {string} tabId - the chosen tab id (must be a RAIL_TABS entry)
 */
function setActiveTab(container, tabId) {
  if (!container || !tabId) return;
  const buttons = container.querySelectorAll('.rail-tab');
  for (const btn of buttons) {
    const isActive = btn.dataset.tab === tabId;
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  }
}

/**
 * Rail tabs are deliberately labelled with aria-label, not title. A title
 * tooltip is especially disruptive in compact mode: it paints a browser
 * black box over the neighbouring icon and can survive a hot refresh from
 * an older rail render. Remove any stale or third-party title attribute at
 * the rendering seam so compact mode is never dependent on browser tooltip
 * behaviour.
 */
/**
 * The phone bar's More sheet (FM-1): open/close, focus, and delegation.
 *
 * ONE behaviour: a press inside the sheet finds the real tab button in the
 * rail and clicks it, so the sheet cannot route anywhere the button would not.
 * Focus goes to the sheet's first control on open and back to the trigger on
 * close; Tab cycles inside the dialog; Escape closes. The sheet is phone-only
 * (CSS), and `hidden` is the single source of "is it open".
 */
function _wireRailMoreSheet(container) {
  if (!container || typeof container.querySelector !== 'function') return;
  var trigger = container.querySelector('#rail-more-trigger');
  var sheet = container.querySelector('#rail-more-sheet');
  if (!trigger || !sheet || typeof trigger.addEventListener !== 'function') return;
  var lastFocus = null;
  var setOpen = function (open) {
    if (open) sheet.removeAttribute('hidden');
    else sheet.setAttribute('hidden', '');
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      lastFocus = (typeof document !== 'undefined') ? document.activeElement : null;
      var first = sheet.querySelector('.rail-more-item, .rail-more-close');
      if (first && typeof first.focus === 'function') {
        try { first.focus(); } catch (_) { /* focus is best-effort */ }
      }
      return;
    }
    if (lastFocus && typeof lastFocus.focus === 'function') {
      try { lastFocus.focus(); } catch (_) { /* focus is best-effort */ }
    }
    lastFocus = null;
  };
  trigger.addEventListener('click', function (e) {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    setOpen(sheet.hasAttribute('hidden'));
  });
  sheet.addEventListener('click', function (e) {
    var t = e && e.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('[data-rail-more-close]')) { setOpen(false); return; }
    if (t.closest('[data-rail-more-notif]')) {
      setOpen(false);
      // The shell's own bell owns the opening (and its read state), so press it
      // rather than growing a second copy of that logic here.
      var bell = (typeof document !== 'undefined') ? document.getElementById('topbar-notifications') : null;
      if (bell && typeof bell.click === 'function') { bell.click(); return; }
      try {
        if (typeof window !== 'undefined' && window.globalRightInspector
            && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('notification-feed');
        }
      } catch (_) { /* no inspector yet: the bell is the only door */ }
      return;
    }
    var row = t.closest('[data-rail-more-tab]');
    if (!row) return;
    var id = row.getAttribute('data-rail-more-tab');
    setOpen(false);
    var target = container.querySelector('.rail-tab[data-tab="' + id + '"]');
    if (target && typeof target.click === 'function') target.click();
  });
  sheet.addEventListener('keydown', function (e) {
    if (!e) return;
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); return; }
    if (e.key !== 'Tab') return;
    var items = sheet.querySelectorAll('button');
    if (!items.length) return;
    var first = items[0];
    var last = items[items.length - 1];
    var active = (typeof document !== 'undefined') ? document.activeElement : null;
    if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  });
}

function removeRailTabTooltips(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return;
  const buttons = container.querySelectorAll('.rail-tab');
  for (const button of buttons) {
    if (button && typeof button.removeAttribute === 'function') {
      button.removeAttribute('title');
    }
  }
}

// ── Deployed rail ⇄ Active Trip stepper parity (user request) ───────
// The Active Trip sidebar mirrors the mission stepper: locked steps lock
// the matching rail tab, icons match (DEPLOYED_TABS), and hovering either
// highlights the other. ActiveTripView pushes step states after each
// stepper hydrate via syncDeployedRailState; the rail drives stepper
// hover highlighting from its own tab hover events, and the Active Trip
// view mirrors its step hovers back onto the rail tabs.
let _deployedStepStates = null;
let _mountedRailContainer = null;

/**
 * Has this trip been FINISHED?
 *
 * A finished trip is a record, not a workspace: its briefing and its trail are
 * closed, so the two tabs that used to open them must stop navigating back into
 * a lifecycle the user already ended (user request: "if trip is finished, don't
 * allow to go back to Briefing or Active"). The summary is the destination.
 *
 * Reads the app's own completion signals and nothing else: the Active Trip
 * view's `atTripIsFinished()` when the workspace is mounted, otherwise the
 * PUBLISHED bridge (`gearPackChecklistProgress.confirmState.tripState`) — the
 * same seam this file already reads the pack confirmation through. The shell is
 * not a second reader of the trip confirm state machine (see shell.tests.js
 * 24a.5), so the raw storage key is never opened here.
 * No new key, no cached flag: a reload, a fresh mount and a re-render all answer
 * the same way.
 */
function _tripIsFinished() {
  var w = (typeof window !== 'undefined') ? window : null;
  if (!w) return false;
  try {
    if (typeof w.atTripIsFinished === 'function') return !!w.atTripIsFinished();
  } catch (_) { /* probe threw → fall through to the bridge */ }
  try {
    var progress = w.gearPackChecklistProgress;
    var cs = progress && progress.confirmState;
    if (cs && typeof cs === 'object' && cs.tripState === 'complete') return true;
  } catch (_) { /* seam threw / not published = not finished */ }
  return false;
}

function _findRailContainer() {
  if (_mountedRailContainer) return _mountedRailContainer;
  if (typeof document === 'undefined') return null;
  return document.getElementById('shell-rail');
}

function _stepperStepEl(stepKey) {
  if (typeof document === 'undefined') return null;
  return document.querySelector('#at-rm-stepper .ha-step[data-rm-step="' + stepKey + '"]');
}

// Rail tab hover → highlight the matching stepper chip. Idempotent per
// button (buttons are recreated on rail re-render, so the guard prevents
// stacking on the same button across repeated state syncs).
function _wireRailStepHover(container, btn, tabId) {
  if (!btn || btn.getAttribute('data-step-hover-wired') !== null) return;
  btn.setAttribute('data-step-hover-wired', '');
  const stepKey = DEPLOYED_TAB_TO_STEP[tabId];
  if (!stepKey) return;
  btn.addEventListener('mouseenter', function () {
    const el = _stepperStepEl(stepKey);
    if (el && el.classList) el.classList.add('rm-hover-mirror');
  });
  btn.addEventListener('mouseleave', function () {
    const el = _stepperStepEl(stepKey);
    if (el && el.classList) el.classList.remove('rm-hover-mirror');
  });
}

// Apply the last-pushed stepper states to the deployed rail tabs:
// locked ↔ aria-disabled + .rail-locked, done/active mirrored as classes.
function _applyDeployedStepStates() {
  if (!_deployedStepStates) return;
  const container = _findRailContainer();
  if (!container || typeof container.querySelector !== 'function') return;
  for (const tabId in DEPLOYED_TAB_TO_STEP) {
    const stepKey = DEPLOYED_TAB_TO_STEP[tabId];
    const btn = container.querySelector('.rail-tab[data-tab="' + tabId + '"]');
    if (!btn) continue;
    const state = _deployedStepStates[stepKey] || '';
    btn.classList.remove('rail-locked', 'rail-done', 'rail-active');
    if (state === 'locked') {
      btn.classList.add('rail-locked');
      btn.setAttribute('aria-disabled', 'true');
      btn.setAttribute('tabindex', '-1');
    } else {
      btn.removeAttribute('aria-disabled');
      if (state === 'done') btn.classList.add('rail-done');
      if (state === 'active') btn.classList.add('rail-active');
    }
    _wireRailStepHover(container, btn, tabId);
  }
}

// Last finished-ness the rail rendered for; `null` until the first sync so boot
// never spends an extra render. See the flip check inside syncDeployedRailState.
let _lastRailFinished = null;

// Push from ActiveTripView: { weather, gear, depart, trail, summary } →
// 'locked' | 'done' | 'active' | '' per stepper step.
function syncDeployedRailState(states) {
  // ActiveTripView publishes the semantic rail aliases (briefing/active)
  // while older callers and tests publish the roadmap keys (weather/ontrail).
  // Normalize both forms here so the rail has one state contract and the
  // optional Gear Pack / Journal tools remain outside it.
  var next = Object.assign({}, states || {});
  if (next.weather == null && next.briefing != null) next.weather = next.briefing;
  if (next.ontrail == null && next.active != null) next.ontrail = next.active;
  _deployedStepStates = next;
  _applyDeployedStepStates();
  // The finished-trip tab set is decided by `_tripIsFinished()`, which flips at
  // finish WITHOUT a shell-mode change — and the rail only re-renders on a mode
  // flip, a plugin toggle or an explicit refresh. Without this the four hidden
  // tools would linger until the next full remount, i.e. the sidebar would still
  // offer the editors the trip just closed. Re-render ONLY on the flip, so an
  // ordinary stepper push never rebuilds the rail under the user's pointer.
  var finished = _tripIsFinished();
  // `null` = no sync yet. The FIRST sync refreshes too when it already reports a
  // finished trip: the rail can mount before the bridge answering
  // `_tripIsFinished()` is published (a reload straight into deployed mode), and
  // then it painted the four live tools off a "false" it had no way to know
  // better about. Re-rendering is cheap and idempotent — renderRailIfChanged
  // drops it when the tab set is already right — while a stale sidebar is not.
  if (_lastRailFinished === null ? finished : finished !== _lastRailFinished) {
    _lastRailFinished = finished;
    try {
      if (typeof window !== 'undefined' && typeof window.globalRefreshSidebar === 'function') {
        window.globalRefreshSidebar();
      }
    } catch (_) { /* best-effort — the rail is optional */ }
  } else {
    _lastRailFinished = finished;
  }
}

// Reverse lookup for the Active Trip view: stepper step key → rail tab id.
function deployedRailTabForStep(stepKey) {
  return DEPLOYED_STEP_TO_TAB[stepKey] || null;
}

  /**
   * Rail mount: renders mode-appropriate tabs.
   *   - deployed:  Briefing / Gear / Journal / Ready (trip-level actions)
   *   - designing: Where / What / When / Conditions (form-section anchors)
   *   - dashboard: Dashboard / Trip Designer / Crew / Favourites / Trips /
   *                Gear / Celestial Outlook / Lunar Forecast / Trip History
   */
function globalMountRail(container) {
  if (!container) return;
  _mountedRailContainer = container;

  // ── Mode-aware rail visibility + content ────────────────────────────

  /** Read the current shell mode (defensive — falls back to 'dashboard'). */
  function railMode() {
    if (typeof window !== 'undefined' && window.globalShellMode) {
      return window.globalShellMode.currentMode;
    }
    return 'dashboard';
  }

  /** Localize a tab list's labels (tab ids are the stable key). */
  function localizeTabs(tabs) {
    return (tabs || []).map(function (t) { return Object.assign({}, t, { label: _railTabLabel(t) }); });
  }

  /** Return the tab list for the given mode. */
  function tabsForMode(mode) {
    if (mode === 'dashboard') return buildDashboardTabs();
    if (mode === 'designing') return localizeTabs(DESIGNING_TABS);
    // User request: deployed (Active Trip) sidebar mirrors the stepper —
    // plugins disabled → their tabs are hidden (journal/gear-checklist).
    if (mode === 'deployed') return [...localizeTabs(DEPLOYED_PINNED_TOP), ...deployedTabsVisible(), ...localizeTabs(DEPLOYED_PINNED_BOTTOM)];
    return buildDashboardTabs(); // fallback
  }

  /** Render the rail with the given tab list. Clearing it hides the rail. */
  function renderRail(tabList, mode) {
    if (!tabList || tabList.length === 0) {
      container.innerHTML = '';
      container.style.display = 'none';
      return;
    }
    container.style.display = '';
    // Auto-hide: a press on a tab releases the reveal that the press itself
    // created (`:focus-within`). Wired once per container, whatever mode draws.
    _wireAutoHideRelease(container);

    const isDashboard = mode === 'dashboard';
    const isDeployed = mode === 'deployed';
    const defaultTab = isDeployed ? DEFAULT_ACTIVE_TAB : tabList[0].id;

    // The bar's members (see MOBILE_PRIMARY_TAB_IDS). Everything else keeps
    // its row in the DOM and gains `data-rail-overflow`, which is what the
    // ≤480px stylesheet hides and what the More sheet lists.
    const _mobilePrimary = MOBILE_PRIMARY_TAB_IDS[mode] || MOBILE_PRIMARY_TAB_IDS.dashboard;
    const _overflowIds = {};
    tabList.forEach(function (t) {
      if (t && t.id && _mobilePrimary.indexOf(t.id) === -1) _overflowIds[t.id] = true;
    });
    const _overflowAttr = function (id) {
      return _overflowIds[id] ? ' data-rail-overflow="1"' : '';
    };

    // Tabs that use gray-only badges (stay gray even when selected).
    // These show informational counts without the cyan selected-state accent.
    var _GRAY_BADGE_TABS = ['crew', 'stats', 'achievements', 'gear-closet', 'trip-history'];
    var _BADGE_TONE_BY_TAB = {
      // Meals picked for the trip/plan are the user's own collection, so the
      // counter takes the same purple as favourites / saved routes rather
      // than the amber of the two "something is outstanding" counters.
      'hydration-and-nutrition': 'rail-badge--purple',
      gear: 'rail-badge--green',
      // The deployed Gear Pack tab's badge counts what is STILL TO PACK, so it
      // takes the same amber the pack-status pill uses for "not done yet"
      // (nothing is outstanding once the checklist is complete — the badge
      // hides at 0 and the tile/status pill states the green state).
      'gear-checklist': 'rail-badge--amber',
      'gear-optimizer': 'rail-badge--amber',
      'saved-routes': 'rail-badge--purple',
      favourites: 'rail-badge--purple',
      discovery: 'rail-badge--cyan',
      stats: 'rail-badge--purple',
      achievements: 'rail-badge--amber',
      // Calendar counts the trips the user still has ahead of them — a
      // collection of their own plans, so it takes the same purple as
      // favourites / saved-routes / stats rather than the amber of the two
      // "something is outstanding" counters (gear pack, gear optimizer).
      calendar: 'rail-badge--purple',
    };

    function _badgeClass(tabId) {
      var tone = _BADGE_TONE_BY_TAB[tabId] || '';
      var gray = _GRAY_BADGE_TABS.indexOf(tabId) !== -1 ? ' rail-badge--gray' : '';
      return 'rail-badge' + (tone ? ' ' + tone : '') + gray;
    }

    const escapeRailText = (value) => String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

    // Group dynamic dashboard tabs by the category declared by their owning
    // plugin. Group order follows the first tab's effective priority, while
    // tab order inside each group remains priority-based. This keeps sidebar
    // reordering useful without allowing one category to be split into
    // repeated sections when a user moves a button.
    //
    // Each category group is preceded by a <li class="rail-section-label">
    // carrying the category name. The existing .rail-section-label CSS hides
    // the heading in compact mode (1px divider) and shows it in labels mode.
    const categoryGroupsHtml = (tabs) => {
      const groups = [];
      const groupsByCategory = new Map();
      tabs.forEach(function (tab) {
        const category = tab.category || 'Other';
        let group = groupsByCategory.get(category);
        if (!group) {
          group = { category: category, tabs: [], firstPriority: Number.POSITIVE_INFINITY };
          groupsByCategory.set(category, group);
          groups.push(group);
        }
        group.tabs.push(tab);
        group.firstPriority = Math.min(group.firstPriority,
          typeof tab.priority === 'number' ? tab.priority : Number.POSITIVE_INFINITY);
      });
      groups.sort(function (a, b) { return a.firstPriority - b.firstPriority; });
      return groups.map(function (group) {
        const slug = _railCatSlug(group.category);
        const label = escapeRailText(_railCatLabel(group.category));
        const hasOverflow = group.tabs.some(function (t) { return !!(t && t.id && _overflowIds[t.id]); });
        var heading;
        if (hasOverflow) {
          heading = '<li class="rail-section-label rail-section-label--collapsible" data-rail-group="' + escapeRailText(slug) + '">'
            + '<button type="button" class="rail-section-toggle" aria-expanded="true">'
            + '<span class="rail-section-label-text" data-i18n="sidebar.cat.' + escapeRailText(slug) + '">' + label + '</span>'
            + '<span class="rail-section-count" aria-hidden="true">' + group.tabs.length + '</span>'
            + '<span class="rail-section-line" aria-hidden="true"></span>'
            + '<span class="rail-section-chevron" aria-hidden="true"></span>'
            + '</button></li>';
        } else {
          heading = '<li class="rail-section-label" role="presentation" aria-hidden="true"><span class="rail-section-label-text" data-i18n="sidebar.cat.' + escapeRailText(slug) + '">' + label + '</span></li>';
        }
        return heading + group.tabs.map(function (tab) { return tabHtmlFor(tab, { groupSlug: slug }); }).join('');
      }).join('');
    };

    // Build a tab→description lookup for pinned/deployed tabs too. Dashboard
    // tabs already carry subtext from buildDashboardTabs(); this lookup keeps
    // the same plugin-catalogue contract for the mode-specific tab lists.
    const railSubtextByTab = new Map();
    const railPlugins = (typeof window.globalGetAllPlugins === 'function')
      ? window.globalGetAllPlugins()
      : (typeof window !== 'undefined' && Array.isArray(window.pluginList) ? window.pluginList : []);
    railPlugins.forEach(function (plugin) {
      const description = plugin && plugin.desc ? plugin.desc : '';
      const surfaces = plugin && plugin.surfaces && plugin.surfaces.sidebar;
      if (!description || !Array.isArray(surfaces)) return;
      surfaces.forEach(function (surface) {
        if (surface && surface.tab && !railSubtextByTab.has(surface.tab)) {
          railSubtextByTab.set(surface.tab, _railSubtext(surface.tab, description));
        }
      });
    });

    const railSubtextForTab = (tab) => escapeRailText(
      _railSubtext(tab && tab.id, (tab && tab.subtext) || railSubtextByTab.get(tab && tab.id) || '')
    );
    const railSubtextI18nKey = (tab) => {
      if (!tab || !tab.id) return '';
      // Keep i18n hook stable so locale switches update; prefer explicit rail sub keys.
      if (tab.id === 'widgets' || tab.id === 'discovery' || tab.id === 'gear' || tab.id === 'gear-optimizer' || tab.id === 'trip-history' || tab.id === 'hydration-and-nutrition') {
        return 'sidebar.tab.' + tab.id + '.sub';
      }
      if (_RAIL_SUBTEXT_LOCAL[tab.id] && _RAIL_SUBTEXT_LOCAL[tab.id][0]) return _RAIL_SUBTEXT_LOCAL[tab.id][0];
      if (_RAIL_SUBTEXT_ONBOARDING_KEY[tab.id]) return _RAIL_SUBTEXT_ONBOARDING_KEY[tab.id];
      return '';
    };
    const railTabCopyHtml = (tab) => {
      const labelHtml = escapeRailText(_railTabLabel(tab));
      const subtextHtml = railSubtextForTab(tab);
      const subKey = railSubtextI18nKey(tab);
      return '<span class="rail-tab-copy"><span class="rail-tab-label" data-i18n="sidebar.tab.' + escapeRailText(tab.id) + '">' + labelHtml + '</span>'
        + (subtextHtml ? '<span class="rail-tab-subtext"' + (subKey ? ' data-i18n="' + escapeRailText(subKey) + '"' : '') + '>' + subtextHtml + '</span>' : '')
        + '</span>';
    };
    // The same copy WITHOUT the subtext, for the pinned footer (its items are a
    // fixed 48/52px tall — see the bottomHtml comment). The label keeps its
    // data-i18n hook, so the locale walker reaches it exactly as before.
    const footerTabCopyHtml = (tab) => {
      return '<span class="rail-tab-copy"><span class="rail-tab-label" data-i18n="sidebar.tab.' + escapeRailText(tab.id) + '">' + escapeRailText(_railTabLabel(tab)) + '</span></span>';
    };

    // The Dashboard (overview) tab uses a dedicated "full robot" SVG mark
    // instead of the emoji; every other tab keeps its emoji glyph. The img
    // is purely decorative (the button already carries aria-label), so
    // alt="" + aria-hidden keep it out of the a11y tree.
    // Sidebar (rail) tab icons — plugin-backed tabs render the matching brand
    // SVG (filename matches the plugin's human-readable name); tabs without a
    // matching SVG keep their emoji. Spaces in filenames are percent-encoded.
    const _railIconSvg = {
      overview: 'assets/svg/plugins/dashboard.svg',
      preferences: 'assets/svg/preferences.svg',
      active: 'assets/svg/rocket.svg',
      map: 'assets/svg/plugins/routes.svg',
      gear: 'assets/svg/plugins/gear closet.svg',
      'gear-checklist': 'assets/svg/plugins/gear closet.svg',
      // The Meals tab is the Hydration & Nutrition surface, and its mark is the
      // shipped hydration plate — the same drawing the panel's own first stage
      // wears (UL_ICONS.svgMeal). Without an entry here the rail fell back to the
      // tab's emoji, so this one plugin was the only tab still painting a glyph
      // while every neighbour painted its brand SVG (user report: "the meal's
      // sidebar icon is wrong").
      'hydration-and-nutrition': 'assets/svg/plugins/hidratation.svg',
      'gear-optimizer': 'assets/svg/plugins/gear optimizer.svg',
      calendar: 'assets/svg/plugins/calendar.svg',
      celestial: 'assets/svg/plugins/celestial outlook.svg',
      lunar: 'assets/svg/plugins/lunar phase.svg',
      stats: 'assets/svg/plugins/stats.svg',
      achievements: 'assets/svg/plugins/achivements.svg',
      discovery: 'assets/svg/plugins/discovery.svg',
      crew: 'assets/svg/plugins/adventure crew.svg',
      favourites: 'assets/svg/plugins/favourites.svg',
      'saved-routes': 'assets/svg/plugins/routes.svg',
      skytime: 'assets/svg/plugins/skyline.svg',
      journal: 'assets/svg/plugins/journal.svg',
      pitch: 'assets/svg/plugins/pitch guide.svg',
      'trip-history': 'assets/svg/plugins/history.svg',
      'trip-designer': 'assets/svg/plugins/globe.svg',
      briefing: 'assets/svg/plugins/weather.svg',
      widgets: 'assets/svg/plugins/widget.svg',
      // The Summary tab wears its own mark: `stats` is the Stats plugin's
      // icon, and sharing it made two different tabs look like the same
      // surface.
      summary: 'assets/svg/plugins/summary.svg',
      tips: 'assets/svg/rocket.svg',
      trips: 'assets/svg/plugins/trips.svg'
    };
    const _railIconHtml = (tab) => {
      const svg = _railIconSvg[tab.id];
      if (svg) {
        return '<img class="rail-tab-ico-img" src="' + svg.replace(/ /g, '%20') + '" alt="" aria-hidden="true" draggable="false">';
      }
      return '<span aria-hidden="true">' + escapeRailText(tab.icon) + '</span>';
    };

    // FOOTER TABS KEEP THEIR SUBTEXT (2026-12-13). They used to be blanked here
    // for a fixed-height footer, which is what the user report named: "some
    // elements of the sidebars are missing the rail-tab-subtext" — Travel Helper
    // sat as a bare label under two-line neighbours. The footer's height is a CSS
    // question (compact mode hides the whole copy block), so one slot rule decides
    // it and this renderer draws every tab the same way.
    const tabHtmlFor = (tab, opts) => {
      const groupSlug = opts && opts.groupSlug ? String(opts.groupSlug) : '';
      const subtext = _railSubtext(tab.id, tab.subtext || railSubtextByTab.get(tab.id) || '');
      const labelHtml = escapeRailText(_railTabLabel(tab));
      const subtextHtml = escapeRailText(subtext);
      // Visual divider rendered BEFORE tabs marked with separator:true.
      // role="separator" + aria-hidden (decorative — the tablist's own
      // group label already conveys the visual grouping).
      const sepHtml = tab.separator
        ? '<li class="rail-separator" role="separator" aria-orientation="horizontal"></li>'
        : '';
      const groupAttr = groupSlug ? ' data-rail-group="' + escapeRailText(groupSlug) + '"' : '';
      return sepHtml + `
    <li${_overflowAttr(tab.id)}${groupAttr}>
      <button
        type="button"
        role="tab"
        class="rail-tab"
        data-tab="${escapeRailText(tab.id)}"
        aria-selected="${tab.id === defaultTab ? 'true' : 'false'}"
        tabindex="${tab.id === defaultTab ? '0' : '-1'}"
        aria-label="${escapeRailText(_railTabLabel(tab))}"
        data-i18n-aria-label="sidebar.tab.${escapeRailText(tab.id)}"
      >
        <span class="rail-icon-wrap">
          ${_railIconHtml(tab)}
          <span class="${_badgeClass(tab.id)}" data-badge-for="${tab.id}" style="display:none">0</span>
        </span>
        ${tab.id === 'overview'
          ? '<span class="rail-home-copy"><span class="rail-tab-label" data-i18n="sidebar.tab.overview">' + labelHtml + '</span><span class="rail-home-meta" data-i18n="sidebar.overview.meta">' + _railT('sidebar.overview.meta', 'Your expedition overview') + '</span></span>'
          : '<span class="rail-tab-copy"><span class="rail-tab-label" data-i18n="sidebar.tab.' + escapeRailText(tab.id) + '">' + labelHtml + '</span>'
            + (subtextHtml ? '<span class="rail-tab-subtext"' + (railSubtextI18nKey(tab) ? ' data-i18n="' + escapeRailText(railSubtextI18nKey(tab)) + '"' : '') + '>' + subtextHtml + '</span>' : '')
            + '</span>'}
      </button>
    </li>
  `;
    };

    const tabsHtml = tabList.map(tabHtmlFor).join('');

    // For dashboard mode, keep pinned controls separate and render the
    // scrollable middle as plugin-category groups. Separators therefore
    // follow the plugin catalogue instead of a hardcoded Plan/Explore map.
    let pinnedTopHtml = '';
    let scrollHtml = '';
    let bottomHtml = '';
    let dashboardNavLabel = _railT('sidebar.list.dashboardNav', 'Dashboard navigation');
    if (isDashboard) {
      const sepMarker = '<li class="rail-separator" role="separator" aria-orientation="horizontal"></li>';
      const dashboardTab = tabList.find(function (tab) { return tab.id === 'overview'; });
      const preferencesTab = tabList.find(function (tab) { return tab.id === 'preferences'; });
      // The footer-pinned tool tabs (Travel Helper) paint in the footer block,
      // so they are kept OUT of the scrollable category groups — the same
      // subtraction the deployed rail makes against DEPLOYED_FOOTER_TOOL_TAB_IDS,
      // and for the same reason: a tab in both lists renders twice.
      const footerToolTabs = tabList.filter(function (tab) {
        return DASHBOARD_FOOTER_TOOL_TAB_IDS.indexOf(tab.id) !== -1;
      });
      const middleTabs = tabList.filter(function (tab) {
        return tab.id !== 'overview' && tab.id !== 'preferences'
          && DASHBOARD_FOOTER_TOOL_TAB_IDS.indexOf(tab.id) === -1;
      });

      pinnedTopHtml = (dashboardTab ? tabHtmlFor(dashboardTab) : '');
      scrollHtml = categoryGroupsHtml(middleTabs);
      dashboardNavLabel = _railT('sidebar.list.dashboardNav', 'Dashboard navigation') + ': ' + Array.from(new Set(middleTabs.map(function (tab) {
        return tab.category || 'Other';
      }))).join(' · ');
      // The footer reads "… Travel Helper ⚙ Preferences" from the top: the same
      // order the deployed rail's footer paints, and the same reason — an
      // emergency surface must not be the entry a long list scrolls away.
      // Footer tool tabs (Travel Helper) keep their subtext in labels mode so
      // the translated one-line description is visible; footer item height is
      // relaxed in CSS to accommodate it.
      bottomHtml = sepMarker
        + footerToolTabs.map(function (tab) { return tabHtmlFor(tab); }).join('')
        + (preferencesTab ? tabHtmlFor(Object.assign({}, preferencesTab, { separator: false }), { footerSlot: true }) : '');
    } else if (isDeployed) {
        const sepMarker = '<li class="rail-separator" role="separator" aria-orientation="horizontal"></li>';
        // Pinned top (Trip Designer) was removed — the canvas-head
        // breadcrumbs (← Dashboard / ← Trip Designer) replace rail nav.
        pinnedTopHtml = (DEPLOYED_PINNED_TOP && DEPLOYED_PINNED_TOP.length)
          ? DEPLOYED_PINNED_TOP.map(function (tab) {
              return `<li${_overflowAttr(tab.id)}>
            <button type="button" role="tab" class="rail-tab" data-tab="${escapeRailText(tab.id)}" aria-selected="false" tabindex="-1" aria-label="${escapeRailText(_railTabLabel(tab))}" data-i18n-aria-label="sidebar.tab.${escapeRailText(tab.id)}">
              <span class="rail-icon-wrap">
                ${_railIconHtml(tab)}
              </span>
              ${railTabCopyHtml(tab)}
            </button>
          </li>`;
            }).join('')
          : '';
        // Build two explicit sections: the mandatory journey first, then
        // optional Gear Pack / Journal tools. Plugin-gated tools simply do
        // not render, so the lower section contains only available tools.
        // `opts.footerSlot` = painted in the pinned footer, which has room for
        // one line of copy (see the bottomHtml comment). Everything else — the
        // data-tab hook, the aria-label, the i18n attributes, the badge and the
        // lock — is identical, so the footer button is the same button.
        var deployedTabHtml = function (tab, opts) {
          var footerSlot = !!(opts && opts.footerSlot);
          var badgeCls = 'rail-badge';
          if (typeof _badgeClass === 'function') badgeCls = _badgeClass(tab.id);
          var packStatus = tab.id === 'gear-checklist'
            ? '<span class="rail-pack-status" data-pack-status-for="gear-checklist" aria-live="polite"></span>'
            : '';
          return '<li' + _overflowAttr(tab.id) + '>' +
             '<button type="button" role="tab" class="rail-tab" data-tab="' + escapeRailText(tab.id) + '" aria-selected="' + (tab.id === defaultTab ? 'true' : 'false') + '" tabindex="' + (tab.id === defaultTab ? '0' : '-1') + '" aria-label="' + escapeRailText(_railTabLabel(tab)) + '" data-i18n-aria-label="sidebar.tab.' + escapeRailText(tab.id) + '">' +
              '<span class="rail-icon-wrap">' +
                // The DEPLOYED rail used to paint the raw emoji here while the
                // dashboard's renderer already resolved `_railIconSvg`, so the
                // same plugin had two glyphs depending on the mode: the deployed
                // Gear Pack read 🎒 and the deployed Journal read 📓 beside
                // brand SVGs the fixture already ships (user request: swap both
                // for gear closet.svg / journal.svg). One renderer, both rails.
                _railIconHtml(tab) +
                '<span class="' + badgeCls + '" data-badge-for="' + escapeRailText(tab.id) + '" style="display:none">0</span>' +
                // The lock occupies the BADGE's slot instead of being a
                // ::after on the tile (user request: "integrate the locked
                // button as an overlay … instead of a badge we show the locked
                // icon"). Emitted unconditionally and revealed by the
                // .rail-locked / aria-disabled state, so the lock never needs
                // its own state plumbing — aria-disabled is set in exactly one
                // place (_applyDeployedStepStates) and only for tabs rendered
                // here, so every lockable tab carries this element.
                '<span class="rail-lock" data-lock-for="' + escapeRailText(tab.id) + '" aria-hidden="true">\u{1F512}</span>' +
              '</span>' +
              (footerSlot ? footerTabCopyHtml(tab) : railTabCopyHtml(tab)) + packStatus +
            '</button>' +
          '</li>';
        };
        var visibleDeployedTabs = deployedTabsVisible();
        var primaryDeployedTabs = visibleDeployedTabs.filter(function (tab) { return DEPLOYED_PRIMARY_TAB_IDS.indexOf(tab.id) !== -1; });
        // The scrollable tools, MINUS the ones the footer paints (they would
        // otherwise render twice — see DEPLOYED_FOOTER_TOOL_TAB_IDS).
        var toolDeployedTabs = visibleDeployedTabs.filter(function (tab) {
          return DEPLOYED_TOOL_TAB_IDS.indexOf(tab.id) !== -1 && DEPLOYED_FOOTER_TOOL_TAB_IDS.indexOf(tab.id) === -1;
        });
        var footerToolTabs = visibleDeployedTabs.filter(function (tab) {
          return DEPLOYED_FOOTER_TOOL_TAB_IDS.indexOf(tab.id) !== -1;
        });
        scrollHtml = '<li class="rail-section-label" aria-label="' + _railT('sidebar.section.journey', 'Trip journey') + '" data-i18n="sidebar.section.journey" data-i18n-aria-label="sidebar.section.journey">' + _railT('sidebar.section.journey', 'Trip journey') + '</li>' +
          primaryDeployedTabs.map(deployedTabHtml).join('') +
          (toolDeployedTabs.length ? '<li class="rail-separator" role="separator" aria-orientation="horizontal"></li>' +
            '<li class="rail-section-label" aria-label="' + _railT('sidebar.section.tools', 'Trip tools') + '" data-i18n="sidebar.section.tools" data-i18n-aria-label="sidebar.section.tools">' + _railT('sidebar.section.tools', 'Trip tools') + '</li>' +
            toolDeployedTabs.map(deployedTabHtml).join('') : '');
        // Build bottom pinned (Exit to Dashboard) with separator above, and the
        // pinned TOOL tabs (Travel Helper) ahead of them — the footer reads
        // "… map · 🆘 Travel Helper · ⚙ Preferences" from the top.
        //
        // THE FOOTER TOOL TABS KEEP THEIR SUBTEXT (2026-12-13), exactly as the
        // dashboard rail already draws them: the same tab answered with two lines
        // on the dashboard and a bare label on the trip, which is the user report
        // "some elements of the sidebars are missing the rail-tab-subtext". The
        // footer height is a CSS question (compact mode hides the copy block
        // entirely); the renderer draws one shape for both rails.
        bottomHtml = sepMarker
          + footerToolTabs.map(function (tab) { return deployedTabHtml(tab); }).join('')
          + DEPLOYED_PINNED_BOTTOM.map(function (tab) {
          return `<li${_overflowAttr(tab.id)}>
            <button type="button" role="tab" class="rail-tab" data-tab="${escapeRailText(tab.id)}" aria-selected="false" tabindex="-1" aria-label="${escapeRailText(_railTabLabel(tab))}" data-i18n-aria-label="sidebar.tab.${escapeRailText(tab.id)}">
              <span class="rail-icon-wrap">
                <span aria-hidden="true">${escapeRailText(tab.icon)}</span>
              </span>
              ${railTabCopyHtml(tab)}
            </button>
          </li>`;        }).join('');
      }
    
    // The customize (⋯) trigger lives in the pinned-top row beside the
    // Dashboard pill. Its own full-width options row cost 34px + 8px of
    // permanent rail height for one 34px control (user request: "takes too
    // much real estate"); the shared row costs nothing in labels mode and a
    // slimmer stacked button in the 56px icon-only rail.
    var railCtxTriggerHtml = (isDashboard || isDeployed)
      ? `<button type="button" class="rail-ctx-trigger" id="rail-ctx-trigger" aria-label="${_railT('sidebar.customize', 'Customize sidebar buttons')}" title="${_railT('sidebar.customize', 'Customize sidebar buttons')}" data-i18n-aria-label="sidebar.customize" data-i18n-title="sidebar.customize" aria-haspopup="true" aria-expanded="false">
          <span class="rail-ctx-dots" aria-hidden="true"><span></span><span></span><span></span></span>
        </button>`
      : '';

    // ── The More sheet: EVERY tab, from the SAME catalogue ────────────
    // The sheet lists what the rail rendered, so a plugin that is switched
    // off disappears from both, and a press delegates to the real tab's own
    // click handler (no second routing table to keep in step).
    var railMoreHtml = (isDashboard || isDeployed) ? `
      <button type="button" class="rail-more-trigger" id="rail-more-trigger" aria-haspopup="dialog" aria-expanded="false" aria-controls="rail-more-sheet" aria-label="${escapeRailText(_railT('sidebar.more', 'More'))}" title="${escapeRailText(_railT('sidebar.more', 'More'))}" data-i18n-aria-label="sidebar.more" data-i18n-title="sidebar.more">
        <span aria-hidden="true">\u2630</span>
      </button>
      <div class="rail-more-sheet" id="rail-more-sheet" hidden>
        <div class="rail-more-backdrop" data-rail-more-close></div>
        <div class="rail-more-panel" role="dialog" aria-modal="true" aria-labelledby="rail-more-title">
          <div class="rail-more-head">
            <span class="rail-more-title" id="rail-more-title" data-i18n="sidebar.moreTitle">${escapeRailText(_railT('sidebar.moreTitle', 'All sections'))}</span>
            <button type="button" class="rail-more-close" data-rail-more-close aria-label="${escapeRailText(_railT('sidebar.moreClose', 'Close menu'))}" data-i18n-aria-label="sidebar.moreClose"><span aria-hidden="true">\u2715</span></button>
          </div>
          <ul class="rail-more-list">
            ${tabList.map(function (tab) {
              return '<li><button type="button" class="rail-more-item" data-rail-more-tab="' + escapeRailText(tab.id) + '">'
                + '<span class="rail-more-ico" aria-hidden="true">' + _railIconHtml(tab) + '</span>'
                + '<span class="rail-more-label">' + escapeRailText(_railTabLabel(tab)) + '</span>'
                + '</button></li>';
            }).join('')}
            ${/* THE BELL LIVES IN THE TOPBAR, and at 640px and below the topbar is
                 hidden: a phone had no way to reach the notification feed at all.
                 The sheet is the phone's one menu, so the door belongs here — it
                 presses the shell's own bell, and the feed panel is the fallback
                 for the window before that bell is wired. */''}
            <li><button type="button" class="rail-more-item" data-rail-more-notif="1">
              <span class="rail-more-ico" aria-hidden="true">\uD83D\uDD14</span>
              <span class="rail-more-label" data-i18n="sidebar.notifications">${escapeRailText(_railT('sidebar.notifications', 'Notifications'))}</span>
            </button></li>
          </ul>
        </div>
      </div>` : '';

    container.innerHTML = `
    <div class="rail-inner">
      ${isDashboard ? `
      <div class="rail-pinned-top">
        <ul class="rail-tablist" role="tablist" aria-label="${_railT('sidebar.list.dashboardHome', 'Dashboard home')}" data-i18n-aria-label="sidebar.list.dashboardHome">
          ${pinnedTopHtml}
        </ul>
        ${railCtxTriggerHtml}
      </div>
      <ul class="rail-tablist rail-tablist-scroll" role="tablist" aria-label="${escapeRailText(dashboardNavLabel)}">
        ${scrollHtml}
      </ul>` : isDeployed ? `
      ${(pinnedTopHtml || railCtxTriggerHtml) ? `
      <div class="rail-pinned-top">
        ${pinnedTopHtml ? `<ul class="rail-tablist" role="tablist" aria-label="${_railT('sidebar.list.tripWorkspace', 'Trip workspace')}" data-i18n-aria-label="sidebar.list.tripWorkspace">
          ${pinnedTopHtml}
        </ul>` : ''}
        ${railCtxTriggerHtml}
      </div>` : ''}
      <ul class="rail-tablist rail-tablist-scroll" role="tablist" aria-label="${_railT('sidebar.list.tripSections', 'Trip sections')}" data-i18n-aria-label="sidebar.list.tripSections">
        ${scrollHtml}
      </ul>` : `
      <ul class="rail-tablist" role="tablist" aria-label="${_railT('sidebar.list.plannerSections', 'Trip planner sections') + ' (' + tabList.map(t => t.label).join(' · ') + ')'}">
        ${tabsHtml}
      </ul>`}
      ${(isDashboard || isDeployed) && bottomHtml ? `
      <div class="rail-bottom-pinned">
        <ul class="rail-tablist rail-tablist-bottom" role="tablist" aria-label="${_railT('sidebar.list.footerNav', 'Sidebar footer navigation')}" data-i18n-aria-label="sidebar.list.footerNav">
          ${bottomHtml}
        </ul>
      </div>` : ''}
      ${railMoreHtml}
    </div>
  `;

    _wireRailMoreSheet(container);

    // Do not allow stale markup from an older bundle or another rail helper
    // to reintroduce native title tooltips over compact-mode icons.
    removeRailTabTooltips(container);

    // Collapsible rail section groups: toggle overflow items visibility.
    container.querySelectorAll('.rail-section-toggle').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var li = btn.closest('.rail-section-label');
        var slug = li && li.getAttribute('data-rail-group');
        if (!slug) return;
        var expanded = btn.getAttribute('aria-expanded') !== 'false';
        var next = !expanded;
        btn.setAttribute('aria-expanded', next ? 'true' : 'false');
        if (li) li.classList.toggle('is-collapsed', !next);
        container.querySelectorAll('li[data-rail-group="' + slug + '"]:not(.rail-section-label)').forEach(function (item) {
          item.classList.toggle('rail-group-collapsed', !next);
        });
      });
    });

    // Wire click handlers — different per mode.
    if (isDashboard) {
      // Dashboard tabs use the shell's current panel/mode seams. The
      // compatibility globalChangeStep path remains only for the inline
      // dashboard/setup controls that have no panel adapter yet.
      // stepMap: legacy fallback for non-panel tabs. After P5.x panel
      // extraction + the gear fix (this PR), only 'overview' + 'trips'
      // remain reachable. crew/favourites/gear/trip-history all have
      // dedicated early-return paths or PANEL_TABS dispatch above.
      const stepMap = {
        overview: 0,
        trips:    'trips',
      };
      for (const tab of tabList) {
        const btn = container.querySelector(`.rail-tab[data-tab="${tab.id}"]`);
        if (!btn) continue;
        btn.addEventListener('click', () => {
          setActiveTab(container, tab.id);
          if (tab.id === 'trip-designer') {
            if (typeof window !== 'undefined' && typeof window.globalShellMode === 'object' && typeof window.globalShellMode.set === 'function') {
              try { window.globalShellMode.set('designing'); } catch (_) { /* best-effort */ }
            }
            return;
          }
          if (tab.id === 'gear') {
            if (typeof window !== 'undefined' && window.globalRightInspector &&
                typeof window.globalRightInspector.mountPanel === 'function') {
              try { window.globalRightInspector.mountPanel('gear'); } catch (_) { /* best-effort */ }
            }
            return;
          }
          // THE DASHBOARD RAIL'S HYDRATION TAB OPENS THE CONDENSED CARD (user
          // request: "it shows the full version at the right panel. we need the
          // condensed version (see gear closet for guidance)"). The full
          // planner is a workspace — library, picks, shopping list, pantry — and
          // a 380px column squeezed it to a few rows, so the rail mounts the
          // widget's dashboard body instead: the counts, the trip's picks, my
          // meals and what is left to buy, with ONE door into the planner. The
          // planner keeps the 'hydration-and-nutrition' id, so every other
          // doorway (the widgets' buttons, `globalShowPanel`) is unchanged; if
          // the card is not registered (a page where the widget never loaded)
          // the tab falls back to the planner rather than doing nothing.
          if (tab.id === 'hydration-and-nutrition') {
            var cardMounted = false;
            if (typeof window !== 'undefined' && window.globalRightInspector &&
                typeof window.globalRightInspector.mountPanel === 'function') {
              try { cardMounted = window.globalRightInspector.mountPanel('hydration-and-nutrition-card') === true; } catch (_) { cardMounted = false; }
              if (!cardMounted) {
                try { window.globalRightInspector.mountPanel('hydration-and-nutrition'); } catch (_) { /* panel unavailable */ }
              }
            }
            return;
          }
          // PANEL_TABS (hoisted to module scope) covers celestial + lunar + 7 others.
          // Hydration & Nutrition follows the GEAR CLOSET rule on the dashboard:
          // mount the panel in the RIGHT COLUMN (the generic path below) and let
          // the panel's own "⛶ Open full planner" CTA widen it. Routing it
          // through globalShowPanel here opened the full meal planner as a modal
          // straight from the sidebar (user report: "it shows the modal meal
          // planner panel directly when tapping on the dashboard->sidebar").
          // The Active Trip rail is the one that opens the full surface: its
          // deployed handler routes through globalShowPanel's hydration branch.
          if (PANEL_TABS.indexOf(tab.id) >= 0) {
            // P5.17 — Diag: when ?tddiag=1 is set, log full sidebar routing
            // state BEFORE calling mountPanel so we can tell apart "tab
            // didn't reach mountPanel" from "mountPanel returned false"
            // from "mountPanel succeeded but CSS hid the result".
            if (typeof window !== 'undefined' && window.__tdDiagPanel === true) {
              var _insp = window.globalRightInspector;
              globalThis._Logger?.info('[Sidebar] PANEL_TAB-CLICK routing', {
                tabId: tab.id,
                globalRightInspectorExists: !!_insp,
                mountPanelIsFn: typeof (_insp && _insp.mountPanel),
                registeredPanelIds: (_insp && _insp._panels) ? Array.from(_insp._panels.keys()) : [],
                panelRegisteredForThisTab: !!(_insp && _insp.getPanel && _insp.getPanel(tab.id))
              });
            }
            if (typeof window !== 'undefined' && window.globalRightInspector &&
                typeof window.globalRightInspector.mountPanel === 'function') {
              try {
                var _result = window.globalRightInspector.mountPanel(tab.id);
                if (_result !== true) {
                  console.warn('[Sidebar] mountPanel(' + tab.id + ') returned', _result, '— panel may not be registered');
                }
              } catch (_e) {
                console.warn('[Sidebar] mountPanel(' + tab.id + ') threw:', _e);
              }
            } else {
              console.warn('[Sidebar] globalRightInspector.mountPanel not available for', tab.id);
            }
            return;
          }
          const step = stepMap[tab.id];
          if (typeof window !== 'undefined' && typeof window.globalChangeStep === 'function') {
            try { window.globalChangeStep(step); } catch (err) {
              console.warn(`[RailMounts] globalChangeStep(${step}) threw:`, err);
            }
          }
          // A.1 fix — for the 'overview' tab specifically, force a clean
          // canvas remount via globalShellMode.set('dashboard'). The legacy
          // globalChangeStep(0) hook was the cleaner path in earlier
          // dashboards, but with the new shell-mounted ActiveTripView /
          // TripDesignerView round-trip, a stale canvas (empty after the
          // user backs out of an active trip) needs an explicit re-mount
          // signal. globalShellMode.set('dashboard') fires the I.2
          // listener in DashboardView.mjs, which now schedules the
          // re-mount on a Promise microtask (vs the old setTimeout(0))
          // so it deterministically runs after any sibling clears.
          if (tab.id === 'overview' && typeof window.globalShellMode === 'object'
              && typeof window.globalShellMode.set === 'function') {
            try { window.globalShellMode.set('dashboard'); } catch (_) { /* best-effort */ }
          }
        });
      }

      // ⋯ top trigger — opens the same visibility popover as the rail
      // right-click, but works for touch users (no context menu available).
      // Rendered as the first child of .rail-inner (dashboard mode) so it
      // sits at the top of the sidebar, easy to spot. Wired to
      // globalOpenRailContextMenu (RailContextMenu.mjs).
      var ctxTrigger = container.querySelector('#rail-ctx-trigger');
      if (ctxTrigger && typeof ctxTrigger.addEventListener === 'function') {
        ctxTrigger.addEventListener('click', function (e) {
          e.stopPropagation();
          if (typeof window.globalOpenRailContextMenu === 'function') {
            try { window.globalOpenRailContextMenu(ctxTrigger); } catch (_) { /* best-effort */ }
          }
        });
      }
    } else if (isDeployed) {
      // Deployed tabs: route to globalShowPanel for inspector panels.
      // Iterate over ALL sections (merged + plugin-gated list) so pinned
      // items get wired too and hidden tabs never bind dead buttons.
      var _allDeployedTabs = [...DEPLOYED_PINNED_TOP, ...deployedTabsVisible(), ...DEPLOYED_PINNED_BOTTOM];
      for (var _di = 0; _di < _allDeployedTabs.length; _di++) {
        var tab = _allDeployedTabs[_di];
        var btn = container.querySelector('.rail-tab[data-tab="' + tab.id + '"]');
        if (!btn) continue;
        btn.addEventListener('click', function (t, btn) {
          return function () {
            // A FINISHED trip does not go back. Briefing and On Trail are the
            // two tabs that reopen a live lifecycle — after the finish they
            // would mount a workspace whose state the teardown deliberately
            // cleared (and, worse, the next trip's pack). The summary below is
            // where a closed trip lives, so the tap is refused with a reason
            // rather than silently swallowed.
            if ((t.id === 'briefing' || t.id === 'active') && _tripIsFinished()) {
              if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
                try {
                  window.globalShowToast(
                    _railT('sidebar.rail.finishedTap', 'This trip is finished — review it in the summary.'),
                    'warning'
                  );
                } catch (_) { /* toast is best-effort */ }
              }
              return;
            }
            // Locked journey tabs normally do not navigate. Briefing is the
            // deliberate exception: after departure it opens the read-only
            // Forecast Detail + Trip Insights & Warnings modal through the
            // Active Trip router, so users can still inspect the conditions
            // that were used for the trip.
            if (btn && btn.getAttribute('aria-disabled') === 'true' && t.id !== 'briefing') return;
            if (t.cmd === 'back-to-dashboard') {
              if (typeof window !== 'undefined' && typeof window.globalShellMode === 'object'
                  && typeof window.globalShellMode.set === 'function') {
                try { window.globalShellMode.set('dashboard'); } catch (_) { /* best-effort */ }
              }
              return;
            }
            if (t.cmd === 'back-to-designer') {
              if (typeof window !== 'undefined' && typeof window.globalShellMode === 'object'
                  && typeof window.globalShellMode.set === 'function') {
                try { window.globalShellMode.set('designing'); } catch (_) { /* best-effort */ }
              }
              return;
            }
            // Optional tools (Gear Pack / Journal) open their panel but do
            // NOT take the selected highlight (user request: tapping them
            // "only opens" — the journey tab keeps the active ring, since
            // opening a tool never changes the phase).
            if (DEPLOYED_TOOL_TAB_IDS.indexOf(t.id) === -1) {
              persistActiveTab(t.id);
              setActiveTab(container, t.id);
            }
            _deployedOpenTool(t.id);
          };
        }(tab, btn));
      }

      // ⋯ top trigger — same customize-sidebar popover as dashboard mode
      // (user request: the options row was missing from the Active Trip
      // sidebar). globalOpenRailContextMenu is mode-agnostic — it shows the
      // sidebar settings block (labels/auto-hide — relevant in every mode)
      // plus the dashboard tab visibility list (the configurable set;
      // deployed tabs are a fixed trip list, so the popover edits the
      // customizable sidebar the user returns to).
      var _deployedCtxTrigger = container.querySelector('#rail-ctx-trigger');
      if (_deployedCtxTrigger && typeof _deployedCtxTrigger.addEventListener === 'function') {
        _deployedCtxTrigger.addEventListener('click', function (e) {
          e.stopPropagation();
          if (typeof window.globalOpenRailContextMenu === 'function') {
            try { window.globalOpenRailContextMenu(_deployedCtxTrigger); } catch (_) { /* best-effort */ }
          }
        });
      }

      // Keyboard nav for deployed middle tabs only (pinned items are
      // navigation commands). Plugin-gated list — hidden tabs have no
      // buttons in the DOM, so keep the roving index aligned with what
      // actually rendered (matches the stepper's visible steps).
      wireDeployedKeyboardNav(container, deployedTabsVisible().filter(function (tab) {
        return DEPLOYED_PRIMARY_TAB_IDS.indexOf(tab.id) !== -1;
      }).concat(deployedTabsVisible().filter(function (tab) {
        return DEPLOYED_TOOL_TAB_IDS.indexOf(tab.id) !== -1
          && DEPLOYED_FOOTER_TOOL_TAB_IDS.indexOf(tab.id) === -1;
      })));
      // The pinned TOOL tabs live in the FOOTER tablist, so their arrow-key
      // cycle is wired on that element. Without this the moved tab would be a
      // button with tabindex="-1" and no roving handler in its own list —
      // reachable by mouse and unreachable by keyboard (AGENTS.md §5.2), which
      // is the one thing a safety affordance cannot be.
      wireDeployedKeyboardNav(container, deployedTabsVisible().filter(function (tab) {
        return DEPLOYED_FOOTER_TOOL_TAB_IDS.indexOf(tab.id) !== -1;
      }), '.rail-tablist-bottom');

      // Resolve the initial active tab.
      const initialTab = resolveActiveTab();
      setActiveTab(container, initialTab);
    } else {
      // T.15 — designing-mode rail dispatches by tab.cmd:
      //   - 'back-to-dashboard' → globalShellMode.set('dashboard')
      //   - otherwise, RAIL_PANEL_IDS IDs (favourites/gear-optimizer/crew)
      //     → globalRightInspector.mountPanel(id, { designingContext: true })
      //     so the panel renders a "Back to Trip Designer" CTA.
      // mountPanel returns false silently for unknown IDs.
      for (const tab of tabList) {
        const btn = container.querySelector(`.rail-tab[data-tab="${tab.id}"]`);
        if (!btn) continue;
        btn.addEventListener('click', () => {
          setActiveTab(container, tab.id);
          if (tab.cmd === 'back-to-dashboard') {
            if (typeof window !== 'undefined' && typeof window.globalShellMode === 'object'
                && typeof window.globalShellMode.set === 'function') {
              try { window.globalShellMode.set('dashboard'); } catch (_) { /* best-effort */ }
            }
            return;
          }
          if (RAIL_PANEL_IDS.indexOf(tab.id) !== -1 &&
              typeof window !== 'undefined' &&
              window.globalRightInspector &&
              typeof window.globalRightInspector.mountPanel === 'function') {
            try {
              window.globalRightInspector.mountPanel(tab.id, { designingContext: true });
            } catch (err) {
              // console.warn is sanctioned (AGENTS §4.5 — the no-console ban covers log/debug/info only)
              console.warn(`[RailMounts] mountPanel(${tab.id}) threw:`, err);
            }
            return;
          }
          const section = (typeof document !== 'undefined') ? document.getElementById(tab.id) : null;
          if (section && typeof section.scrollIntoView === 'function') {
            section.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      }
    }
  }

  // ── Rail re-render signature gate (PR-N 2026-08 boot anti-flicker) ──
  // globalApplyPlugins runs at shell boot AND again after the async
  // server-prefs restore, and each run calls globalRefreshSidebar. Every
  // call used to rebuild the ENTIRE rail — recreating every badge at its
  // hidden/0 state then re-filling them — so the sidebar visibly flashed
  // several times in the first seconds. When the effective tab set (mode
  // + ids + visibility + label + icon) is unchanged, skip the DOM rebuild;
  // badges still refresh through refreshAllBadges (which now skips
  // unchanged values too).
  function railSignature(tabs, mode) {
    // Cover every field renderRail consumes (identity, visibility, copy,
    // grouping, separators, pinning) so no async tab-metadata change can be
    // silently missed by the gate.
    return mode + '|' + (tabs || []).map(function (t) {
      return t.id + ':' + (t.hidden ? 'h' : 'v') + ':' + (t.label || '') + ':' + (t.icon || '')
        + ':' + (t.category || '') + ':' + (t.subtext || '') + ':' + (t.separator ? 's' : '')
        + ':' + (t.pinned ? 'p' : '');
    }).join(',');
  }
  var _lastRailSig = null;
  function renderRailIfChanged(tabs, mode) {
    var sig = railSignature(tabs, mode);
    if (sig === _lastRailSig) return false;
    _lastRailSig = sig;
    renderRail(tabs, mode);
    return true;
  }

  // Initial render + badge refresh.
  const mode = railMode();
  if (renderRailIfChanged(tabsForMode(mode), mode)) {
    // Deployed rail rebuilt → re-apply stepper parity (locks/icons/hover).
    if (mode === 'deployed') _applyDeployedStepStates();
  }
  refreshAllBadges();
  // Phase 1 (reactive badge system): subscribe the badge system to
  // app event bus announcements + store keyed notifications so badges
  // stay live without panels pushing counts directly.
  wireBadgeReactivity();
  // Apply persisted sidebar preferences (labels / auto-hide / disabled).
  // Lives in SidebarState.mjs — resolved via window at runtime so the rail
  // mount keeps working in sandboxes that load RailMounts alone.
  if (typeof window !== 'undefined' && typeof window.globalApplySidebarState === 'function') {
    try { window.globalApplySidebarState(); } catch (_) { /* best-effort */ }
  }
  if (typeof window !== 'undefined' && typeof window.globalWireRailResizeGuard === 'function') {
    try { window.globalWireRailResizeGuard(); } catch (_) { /* best-effort */ }
  }

  // Subscribe to mode changes so the rail re-renders on mode flip.
  if (typeof window !== 'undefined' && window.globalShellMode &&
      typeof window.globalShellMode.onChange === 'function') {
    try {
      window.globalShellMode.onChange(function (newMode) {
        renderRailIfChanged(tabsForMode(newMode), newMode);
        if (newMode === 'deployed') _applyDeployedStepStates();
        setTimeout(refreshAllBadges, 0);
        // Header height can change per mode (trip card vs. empty) — re-apply
        // the sidebar state so the auto-hide overlay re-anchors to the new
        // chrome layout (SidebarState recomputes the bounds when auto-hide).
        if (typeof window !== 'undefined' && typeof window.globalApplySidebarState === 'function') {
          try { window.globalApplySidebarState(); } catch (_) { /* best-effort */ }
        }
      });
    } catch (_) { /* best-effort */ }
  }

  // Subscribe to right-inspector close so the rail highlight follows the
  // canvas: when a panel tab is selected, its button stays highlighted;
  // when the inspector is closed again (ESC / ✕ / toggle), no right panel
  // is shown — the user is back on the dashboard canvas, so the Dashboard
  // (overview) tab becomes the selected one. Dashboard mode only: in
  // deployed/designing modes the rail has its own active-tab semantics
  // (briefing default, form-section anchors) and must not jump to overview.
  if (typeof window !== 'undefined' && window.globalRightInspector &&
      typeof window.globalRightInspector.onClose === 'function') {
    try {
      window.globalRightInspector.onClose(function () {
        if (railMode() === 'dashboard') {
          setActiveTab(container, 'overview');
        }
      });
    } catch (_) { /* best-effort */ }
  }

  // Expose a refresh hook so PluginsManager can re-render the rail when
  // plugin toggles change the enabled-set. Sidebar state (classes + edge
  // tabs + overlay bounds) is re-applied too so a refresh never leaves the
  // rail in a stale configuration.
  TripDialed.register('globalRefreshSidebar', function () {
    const currentMode = railMode();
    renderRailIfChanged(tabsForMode(currentMode), currentMode);
    setTimeout(refreshAllBadges, 0);
    // Sidebar state (classes + edge tabs + overlay bounds) is re-applied
    // too so a refresh never leaves the rail in a stale configuration.
    if (typeof window !== 'undefined' && typeof window.globalApplySidebarState === 'function') {
      try { window.globalApplySidebarState(); } catch (_) { /* best-effort */ }
    }
  });

  TripDialed.register('globalSetSidebarItemVisibility', function (tabId, visible) {
    if (!tabId || typeof window.localStorage === 'undefined') return;
    try {
      window.localStorage.setItem('sidebar_hide_' + tabId, visible ? 'false' : 'true');
    } catch (_) {}
    if (typeof window.globalRefreshSidebar === 'function') window.globalRefreshSidebar();
  });

  TripDialed.register('globalSetSidebarItemPriority', function (tabId, priority) {
    if (!tabId || typeof window.localStorage === 'undefined') return;
    try {
      window.localStorage.setItem('sidebar_priority_' + tabId, String(priority));
    } catch (_) {}
    if (typeof window.globalRefreshSidebar === 'function') window.globalRefreshSidebar();
  });

  // Right-click sidebar visibility manager — lives in RailContextMenu.mjs
  // (kept separate so this file stays under the AGENTS.md 1000-line cap).
  // Dashboard mode only; native menu is preserved for other modes.
  if (typeof window.globalWireRailContextMenu === 'function') {
    try { window.globalWireRailContextMenu(container); } catch (_) { /* best-effort */ }
  }
}

/** Keyboard navigation for ONE deployed tablist (roving tabindex + arrows).
 *  Listens on the given `.rail-tablist` element since the 3-section layout has
 *  separate lists in pinned-top / scroll / pinned-bottom.
 *
 *  Called TWICE: once for the scrollable middle (journey + tools), and once for
 *  the footer's `.rail-tablist-bottom` (the pinned TOOL tabs, see
 *  DEPLOYED_FOOTER_TOOL_TAB_IDS). The pinned nav COMMANDS (Preferences, Exit to
 *  Dashboard) are still mouse-only — unchanged, and not this change's business;
 *  the tabs the footer paints FROM a tab list get a roving cycle because a
 *  tabindex="-1" button with no handler in its own list has no keyboard route.
 */
function wireDeployedKeyboardNav(container, tabList, tablistSelector) {
  const tablist = container.querySelector(tablistSelector || '.rail-tablist-scroll');
  if (!tablist) return;
  function isLocked(tab) {
    const btn = container.querySelector('.rail-tab[data-tab="' + tab.id + '"]');
    return !!(btn && btn.getAttribute('aria-disabled') === 'true');
  }
  // Locked tabs mirror the stepper's locked steps — skip them in the
  // arrow-key cycle so focus never lands on a tab that can't navigate.
  const enabled = tabList.filter(function (t) { return !isLocked(t); });
  tablist.addEventListener('keydown', (event) => {
    const currentTab = resolveActiveTab();
    const currentIdx = enabled.findIndex(t => t.id === currentTab);
    let nextIdx = currentIdx;
    switch (event.key) {
      case 'ArrowDown': nextIdx = (currentIdx + 1) % enabled.length; break;
      case 'ArrowUp':   nextIdx = (currentIdx - 1 + enabled.length) % enabled.length; break;
      case 'Home':      nextIdx = 0; break;
      case 'End':       nextIdx = enabled.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const nextTabId = enabled[nextIdx].id;
    for (const t of enabled) {
      const btn = container.querySelector('.rail-tab[data-tab="' + t.id + '"]');
      if (btn) btn.setAttribute('tabindex', t.id === nextTabId ? '0' : '-1');
    }
    const nextBtn = container.querySelector('.rail-tab[data-tab="' + nextTabId + '"]');
    if (nextBtn) nextBtn.focus();
    // Same tool rule as the mouse path: Gear Pack / Journal open their
    // panel without stealing the journey tab's selected highlight.
    if (DEPLOYED_TOOL_TAB_IDS.indexOf(nextTabId) === -1) {
      persistActiveTab(nextTabId);
      setActiveTab(container, nextTabId);
    }
    _deployedOpenTool(nextTabId);
  });
}

// ── Badge counter system ────────────────────────────────────────────
// Each sidebar tab can show a small numeric badge (e.g. "4" for number
// of favourites). BADGE_SOURCES maps tab IDs to a function that returns
// the current count. Add new entries as more tabs need counters.
// Functions are called lazily — only when the tab button with the
// matching data-badge-for attribute is in the DOM.

/**
 * Today as a LOCAL date-only string (`YYYY-MM-DD`).
 *
 * Deliberately NOT `new Date().toISOString().slice(0, 10)`: that reads the UTC
 * day, so a user west of Greenwich would keep yesterday's date for hours after
 * midnight and the upcoming-trip count would be wrong for exactly the users most
 * likely to plan a dawn start. A planned trip is authored as a date-only string
 * in the user's own day (`js/planned-trips.mjs` stores nothing else), so the
 * comparison has to be made in that same calendar.
 * @param {Date} [d]
 * @returns {string}
 */
function _localIsoDate(d) {
  var date = d instanceof Date ? d : new Date();
  var month = date.getMonth() + 1;
  var day = date.getDate();
  return date.getFullYear() + '-' + (month < 10 ? '0' + month : month) + '-' + (day < 10 ? '0' + day : day);
}

/**
 * How many planned trips are still AHEAD of the user.
 *
 * A planned trip is upcoming while its START DAY has not arrived. That is the
 * same rule the Calendar panel classifies its rows with (`CalendarPanel._classify`:
 * a trip covering today is 'current', not 'future'), so the rail badge and the
 * panel's own Upcoming chip cannot disagree about a trip that starts today.
 *
 * The comparison is a date-only string compare, which is exact here rather than
 * an approximation: `normalize()` in `js/planned-trips.mjs` only ever STORES the
 * date-only form, so this counter never has to parse a date, guess a timezone,
 * or re-derive a trip's day span (the span belongs to `TripCalendar.planEvent`,
 * and a trip's span is not what decides whether it has started).
 *
 * @param {Array} records - planned-trip records (the store's own list)
 * @param {string} todayIso - today's local date-only string
 * @returns {number}
 */
function _countUpcomingPlannedTrips(records, todayIso) {
  if (!Array.isArray(records)) return 0;
  var today = typeof todayIso === 'string' ? todayIso : _localIsoDate();
  var upcoming = 0;
  for (var i = 0; i < records.length; i++) {
    var row = records[i];
    if (!row || typeof row.startDate !== 'string') continue;
    // A trip that has STARTED but not finished is still the calendar's live
    // subject. Counting `startDate > today` only left the rail badge at 0
    // while the user was on a trip (user request 2026-11: "as in this case
    // there is an active trip"). `endDate` is the trip's last day, so a trip
    // ending today still counts; a record without one falls back to its start.
    var endDate = (typeof row.endDate === 'string' && row.endDate) ? row.endDate : row.startDate;
    if (endDate >= today) upcoming++;
  }
  return upcoming;
}

const BADGE_SOURCES = {
  'favourites': function () {
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getFavourites === 'function') {
        var favs = window.appDataStore.getFavourites();
        return Array.isArray(favs) ? favs.length : 0;
      }
    } catch (_) { /* appDataStore or connection may be unavailable */ }
    return 0;
  },
  // BOTH gear badges count the CLOSET, and they count what the panel SHOWS.
  // The count has to be the closet store's, not its storage copy's: a name
  // whose delete is still owed is filtered out of the store's visible list, so
  // reading storage directly made the rail say `99+` beside a panel that had
  // just drawn "Your Gear Closet is empty" (user report). `appDataStore` stays
  // as the fallback for a host where the store is not loaded yet.
  'gear': function () {
    try {
      if (typeof window !== 'undefined' && window.gearClosetStore &&
          typeof window.gearClosetStore.count === 'function') {
        return window.gearClosetStore.count();
      }
    } catch (_) { /* the store or its tombstones may be unavailable */ }
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getGearList === 'function') {
        var list = window.appDataStore.getGearList();
        return Array.isArray(list) ? list.length : 0;
      }
    } catch (_) { /* appDataStore may be unavailable */ }
    return 0;
  },
  'gear-closet': function () {
    try {
      if (typeof window !== 'undefined' && window.gearClosetStore &&
          typeof window.gearClosetStore.count === 'function') {
        return window.gearClosetStore.count();
      }
    } catch (_) { /* the store or its tombstones may be unavailable */ }
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getGearList === 'function') {
        var list = window.appDataStore.getGearList();
        return Array.isArray(list) ? list.length : 0;
      }
    } catch (_) { /* appDataStore may be unavailable */ }
    return 0;
  },
  'discovery': function () {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_discovery_places');
      if (raw) {
        var places = JSON.parse(raw);
        return Array.isArray(places) ? places.length : 0;
      }
    } catch (_) { /* localStorage may be unavailable */ }
    return 0;
  },
  // How many distinct meals this trip's plan holds. The count is the STORE's
  // answer — `surfaceTripKey` names the bucket and `getSelection` reads it, so
  // a pick made pre-trip and one made in the planner count in the same place.
  // A zero hides the badge (updateBadge's own rule), which is the honest state
  // for a plan nobody has filled yet.
  'hydration-and-nutrition': function () {
    try {
      if (typeof window === 'undefined') return 0;
      var M = window.MealLibrary;
      if (!M || typeof M.getSelection !== 'function') return 0;
      var draft = null;
      try {
        draft = (typeof window.tdReadCreatedDraft === 'function') ? window.tdReadCreatedDraft() : null;
      } catch (_) { draft = null; }
      // DASHBOARD IS THE SIMULATOR (user report: "if dashboard, this sidebar
      // button is missing the badge counter (number of my meals)"). The shell is
      // in `dashboard` mode, so the planner beside it reads the SIMULATED bucket —
      // the panel's `_tripKey` returns `MOCK_TRIP_KEY` there rather than the
      // created trip's key. Counting the created draft's bucket meant the badge
      // read 0 (and so vanished) while the planner on screen listed five meals.
      // Handing `surfaceTripKey` no draft asks the same store for the bucket it
      // uses when there is no created trip — no second copy of the literal here.
      var simulated = false;
      try { simulated = !!(window.globalShellMode && window.globalShellMode.currentMode === 'dashboard'); } catch (_) { simulated = false; }
      var key = null;
      try {
        key = (typeof M.surfaceTripKey === 'function')
          ? M.surfaceTripKey(simulated ? null : (draft || {}))
          : (typeof M.mealTripKey === 'function' ? M.mealTripKey(simulated ? {} : (draft || {})) : null);
      } catch (_) { key = null; }
      if (!key) return 0;
      var selection = M.getSelection(key);
      if (!selection || typeof selection !== 'object') return 0;
      var meals = 0;
      for (var id in selection) {
        if (!Object.prototype.hasOwnProperty.call(selection, id)) continue;
        if (Number(selection[id]) > 0) meals++;
      }
      return meals;
    } catch (_) { return 0; }
  },
  'trip-history': function () {
    try {
      if (typeof window !== 'undefined' && window.TripLogsRepository &&
          typeof window.TripLogsRepository.getAll === 'function') {
        var all = window.TripLogsRepository.getAll();
        return Array.isArray(all) ? all.length : 0;
      }
    } catch (_) { /* TripLogsRepository may be unavailable */ }
    // Fallback: localStorage cache
    try {
      var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (raw) {
        var parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.length : 0;
      }
    } catch (_) { /* localStorage may be unavailable */ }
    return 0;
  },
  'gear-optimizer': function () {
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getGearList === 'function') {
        var list = window.appDataStore.getGearList();
        return Array.isArray(list) ? list.length : 0;
      }
    } catch (_) { /* appDataStore may be unavailable */ }
    return 0;
  },
  'crew': function () {
    // Use the canonical crew source, which de-duplicates the self entry
    // (ModalsController's per-user seed + CrewPanel's __self__ leader are
    // the same person). Reading the raw localStorage lists would double
    // count a solo user as 2. appDataStore.getCrewMembers() collapses that
    // and matches every other crew-count consumer (TripDialer, Briefing…).
    //
    // PETS ARE NOT PEOPLE: this rail badge counts PEOPLE, so a solo hiker with
    // a dog is 1, not 2 — the same rule TripSummaryChips.formatCrew applies
    // to the trip chip and atPackWeightPenalty applies to the pack split (a
    // pet cannot carry gear, so it must not divide the load either). The raw
    // fallback counts explorers only, which is the same people-only rule
    // expressed without a roster to classify.
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getCrewMembers === 'function') {
        var members = window.appDataStore.getCrewMembers();
        if (!Array.isArray(members)) return 0;
        var humans = 0;
        for (var mi = 0; mi < members.length; mi++) {
          var cm = members[mi];
          if (!cm) continue;
          if (cm.type === 'partner') continue;
          if (cm.isActive === false) continue;
          humans++;
        }
        // An empty-but-resolved roster means "nobody we can count", not
        // "zero people" — fall through rather than blanking the badge.
        if (humans > 0) return humans;
      }
    } catch (_) { /* appDataStore may be unavailable */ }
    // Fallback: raw localStorage without self-dedup.
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var explorers = [];
        try {
          var rawExp = window.localStorage.getItem('crew_explorers_list');
          if (rawExp) { var e = JSON.parse(rawExp); if (Array.isArray(e)) explorers = e; }
        } catch (_) {}
        return explorers.length;
      }
    } catch (_) { /* localStorage may be unavailable */ }
    return 0;
  },
  'stats': function () {
    try {
      if (typeof window !== 'undefined' && window.TripLogsRepository &&
          typeof window.TripLogsRepository.getAll === 'function') {
        var all = window.TripLogsRepository.getAll();
        return Array.isArray(all) ? all.length : 0;
      }
    } catch (_) { /* TripLogsRepository may be unavailable */ }
    return 0;
  },
  'achievements': function () {
    try {
      if (typeof window !== 'undefined' && window.AchievementRepository &&
          typeof window.AchievementRepository.getAll === 'function') {
        var badges = window.AchievementRepository.getAll();
        if (!Array.isArray(badges) || badges.length === 0) {
          if (typeof window.AchievementRepository.getDefinitions === 'function') {
            badges = window.AchievementRepository.getDefinitions();
          }
        }
        if (Array.isArray(badges)) {
          var earned = 0;
          for (var i = 0; i < badges.length; i++) {
            if (badges[i] && badges[i].earned) earned++;
          }
          return earned;
        }
      }
    } catch (_) { /* AchievementRepository may be unavailable */ }
    return 0;
  },
  'widgets': function () {
    // The badge must match the Widget Gallery right-panel's "shown"
    // counter: only widgets whose OWNING PLUGIN IS ENABLED and that are
    // currently visible count. Both surfaces share the canonical __wg
    // API (widget-persistence.mjs) so they can never drift.
    try {
      if (typeof window !== 'undefined' && window.__wg &&
          typeof window.__wg.enabledWidgets === 'function' &&
          typeof window.__wg.loadVis === 'function') {
        var available = window.__wg.enabledWidgets();
        var vis = window.__wg.loadVis();
        if (!Array.isArray(available)) return 0;
        var count = 0;
        for (var i = 0; i < available.length; i++) {
          if (vis && vis.hasOwnProperty(available[i].id) && !!vis[available[i].id]) count++;
        }
        return count;
      }
      // Fallback when the widget-persistence module hasn't loaded yet:
      // same semantics — filter the full catalogue to widgets whose
      // owning plugin is enabled, then count the visible ones.
      if (typeof window !== 'undefined' && window.__WIDGETS_CATALOGUE && window.localStorage) {
        var catalogue = window.__WIDGETS_CATALOGUE;
        var visMap = {};
        if (typeof window.WidgetPersistence === 'object' && window.WidgetPersistence &&
            typeof window.WidgetPersistence.load === 'function') {
          visMap = window.WidgetPersistence.load();
        } else {
          var raw = window.localStorage.getItem('td_widget_visibility');
          visMap = raw ? JSON.parse(raw) : {};
        }
        var n = 0;
        for (var j = 0; j < catalogue.length; j++) {
          var w = catalogue[j];
          // Skip widgets whose owning plugin is disabled (gallery parity).
          if (w.pluginId && typeof window.__wg === 'object' && window.__wg &&
              typeof window.__wg.pluginEnabled === 'function') {
            if (!window.__wg.pluginEnabled(w.pluginId)) continue;
          }
          var active = visMap.hasOwnProperty(w.id) ? !!visMap[w.id] : !w.hideDefault;
          if (active) n++;
        }
        return n;
      }
    } catch (_) { /* catalogue or localStorage may be unavailable */ }
    return 0;
  },
  'saved-routes': function () {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_saved_routes');
      if (raw) {
        var routes = JSON.parse(raw);
        return Array.isArray(routes) ? routes.length : 0;
      }
    } catch (_) { /* localStorage may be unavailable */ }
    return 0;
  },
  'calendar': function () {
    // The trips the user still has AHEAD of them, read from their ONE
    // future-trip store (`js/planned-trips.mjs` → `window.PlannedTrips`).
    //
    // Read through the STORE, never the key: the store's own reader is the
    // single reader of `td_planned_trips` (it is a versioned TripDialedStorage
    // namespace, user-owned and wiped on sign-out), so parsing that key here
    // would be a second reader with its own idea of the shape — the failure
    // mode AGENTS.md §4.3 and §9.3 exist to prevent. A store that has not been
    // evaluated yet (pre-boot) therefore reads 0 rather than guessing: 0 hides
    // the badge, which is the honest "we do not know yet".
    try {
      if (typeof window !== 'undefined' && window.PlannedTrips &&
          typeof window.PlannedTrips.list === 'function') {
        return _countUpcomingPlannedTrips(window.PlannedTrips.list(), _localIsoDate());
      }
    } catch (_) { /* the store may be absent or unreadable */ }
    return 0;
  },
};

/**
 * Update a single tab's badge count. Finds the badge element by
 * data-badge-for="tabId" and sets its text + visibility.
 * Exposed globally as globalUpdateSidebarBadge(tabId, count) so
 * any part of the app can refresh a badge when data changes.
 * @param {string} tabId - the tab id (e.g. 'favourites')
 * @param {number} count - the count to display (0 hides the badge)
 */
function updateBadge(tabId, count) {
  if (!tabId || typeof document === 'undefined') return;
  var badge = document.querySelector('.rail-badge[data-badge-for="' + tabId + '"]');
  if (!badge) return;
  var n = typeof count === 'number' ? count : 0;
  var nextText = n > 99 ? '99+' : String(n);
  var nextDisplay = n > 0 ? '' : 'none';
  var nextHigh = n > 99;
  // PR-N (2026-08 boot anti-flicker): boot refreshes badges from several
  // sources in the first seconds (rail mount, async server-prefs restore,
  // favourites preload), and every identical write re-flashed the badge.
  // Only mutate the DOM when the value actually changed.
  var hasHigh = badge.classList && badge.classList.contains('rail-badge--high');
  if (badge.textContent === nextText && badge.style.display === nextDisplay && hasHigh === nextHigh) return;
  badge.textContent = nextText;
  badge.style.display = nextDisplay;
  if (badge.classList) {
    if (nextHigh) badge.classList.add('rail-badge--high');
    else badge.classList.remove('rail-badge--high');
  }
}

/**
 * Refresh all sidebar badges by calling each BADGE_SOURCE function
 * and updating the corresponding badge element. Called automatically
 * after each renderRail() call. Safe to call externally (tear-out).
 */
function _readGearPackRailStatus() {
  // ONE rule, read from its owner. The rail's "Packed / Partial / Not packed"
  // describes the trip's CHECKLIST, so it reads the checklist-progress seam
  // (GearPackCore.gearPackChecklistProgress, published as
  // window.gearPackChecklistProgress by GearPackWidget.mjs) — the same read the
  // Gear Weight card's `Confirm gear packed (x/y)` button and the Gear Pack
  // card's own badge state. The rail used to resolve its OWN list (the plan's
  // cache ∪ the owned closet) and count the checklist against that, which is
  // how a 12-item checklist reported the closet's 67 and disagreed with the
  // card beside it.
  try {
    if (typeof window.gearPackChecklistProgress === 'function') {
      var p = window.gearPackChecklistProgress();
      if (p && typeof p.total === 'number') {
        return { packed: Math.max(0, Number(p.packed) || 0), total: Math.max(0, Number(p.total) || 0) };
      }
    }
  } catch (_) { /* fall through to the raw checklist */ }
  // Fallback when the pack module has not been evaluated yet (pre-boot, or a
  // test sandbox without the widget): the raw checklist keys — the seam's own
  // primary input, so the two can only differ by the plan's list and the
  // ghost-packed rows.
  var packed = {};
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
    packed = raw ? JSON.parse(raw) || {} : {};
    // Heal the legacy array shape the same way every pack surface does.
    if (Array.isArray(packed)) {
      var arrMap = {};
      for (var ai = 0; ai < packed.length; ai++) { if (packed[ai]) arrMap[packed[ai]] = true; }
      packed = arrMap;
    }
  } catch (_) {}
  var keys = Object.keys(packed);
  var fallbackPacked = keys.filter(function (key) { return packed[key] === true; }).length;
  return { packed: fallbackPacked, total: keys.length };
}

// The CONFIRMATION half of the pack's state, on the same seam.
// `packedComplete` is the ONE flag that answers "has the user confirmed this
// pack?" — the Gear Pack card's confirm bar, its collapsed mini preview, the
// Edit Pack CTA and the `Confirm gear packed (x/y)` button all read it — and it
// lives in the Active Trip confirm state, NOT in any gear key. It is read here
// through the same published bridge the counts come from (GearPackCore
// `_readConfirmState`, published by GearPackWidget.mjs) rather than by opening
// that key a second time in the shell, so the shell never becomes a second
// owner of the trip's confirmation state machine.
//
// `tripState` travels with it because the question is only meaningful BEFORE
// the trip starts: once the trip is live or complete, Gear Pack no longer asks
// for a confirmation (GearPackWidget gates its confirm bar on the same
// `preDeploy` test), so the rail must not nag about one either.
// Returns `{ known, confirmed, preDeploy }` — `known` false when the seam is
// not published yet, so the rail renders NO confirmation treatment instead of
// asserting "not confirmed" it cannot actually read.
function _readGearPackRailConfirmation() {
  var out = { known: false, confirmed: false, preDeploy: true };
  try {
    if (typeof window.gearPackChecklistProgress === 'function'
        && typeof window.gearPackChecklistProgress.confirmState === 'function') {
      var cs = window.gearPackChecklistProgress.confirmState();
      if (cs && typeof cs === 'object') {
        out.known = true;
        out.confirmed = cs.packedComplete === true;
        out.preDeploy = cs.tripState !== 'active' && cs.tripState !== 'complete';
      }
    }
  } catch (_) { /* seam absent → unknown */ }
  return out;
}

// ── The MEAL PLAN's confirmation, for the Hydration & Nutrition tab ────────
//
// The user asked for the plan's tab to carry the same "done" mark the pack's
// tab wears once its confirmation is recorded: a green ✓ on the icon tile when
// the plan has been CONFIRMED, so the rail states which of the two pre-trip
// reviews is still owed without opening a panel.
//
// The fact is the same one the panel's Meals CTA writes (user request: "mark as
// complete if the user has confirmed the hydration and nutrition using the
// CTA"): `mealsConfirmedCount` — the plan SIZE that was confirmed — compared
// against the servings the plan holds now. A comparison rather than a boolean
// is what makes the mark self-invalidating: adding a meal, dropping one, or
// changing a serving changes the count, so the ✓ leaves the tab in the same
// pass with no write on any plan-edit path and no second owner of the flag.
//
// Read through the SAME published bridge as the pack's half
// (`gearPackChecklistProgress.confirmState`, GearPackCore `_readConfirmState`),
// never by opening the trip's confirm-state KEY here: the shell would become a
// second reader of that state machine.
//
// SIMULATOR SIDE ANSWERS NOT-CONFIRMABLE. The dashboard's planner is the
// simulated surface (`mealLibraryStore.surfaceTripKey`), and a simulated plan
// has no trip to confirm — so the tab states nothing there rather than wearing a
// trip's ✓ over a scenario.
function _readMealPlanRailServings() {
  try {
    if (typeof window === 'undefined') return null;
    var M = window.MealLibrary;
    if (!M || typeof M.getSelection !== 'function') return null;
    var simulated = false;
    try { simulated = !!(window.globalShellMode && window.globalShellMode.currentMode === 'dashboard'); } catch (_) { simulated = false; }
    if (simulated) return 0;
    var draft = null;
    try {
      if (typeof window.tdReadCreatedDraft === 'function') draft = window.tdReadCreatedDraft();
    } catch (_) { draft = null; }
    var key = null;
    try {
      key = (typeof M.surfaceTripKey === 'function')
        ? M.surfaceTripKey(draft || {})
        : (typeof M.mealTripKey === 'function' ? M.mealTripKey(draft || {}) : null);
    } catch (_) { key = null; }
    if (!key) return null;
    var sel = M.getSelection(key);
    if (!sel || typeof sel !== 'object') return null;
    // SERVINGS, not distinct meals: "2 of the oats" is a planned breakfast, and
    // the panel's own `planConfirmed` sums the same way — the two readings must
    // agree or the tab and its footer would state different verdicts.
    var total = 0;
    for (var id in sel) {
      if (!Object.prototype.hasOwnProperty.call(sel, id)) continue;
      var n = Number(sel[id]);
      if (n > 0) total += n;
    }
    return total;
  } catch (_) { return null; }
}

// Returns `{ known, confirmed }`. `known` false when either half cannot be read
// (no bridge yet, no meal store, no draft) — an unreadable state renders NO
// marker rather than a "not confirmed" the rail never actually saw.
function _readHnpRailPlanConfirmation() {
  var out = { known: false, confirmed: false };
  try {
    var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (!bridge || typeof bridge.confirmState !== 'function') return out;
    var cs = bridge.confirmState();
    if (!cs || typeof cs !== 'object') return out;
    var servings = _readMealPlanRailServings();
    if (servings === null) return out;
    out.known = true;
    // An empty plan is never marked complete: `globalConfirmMeals` would have
    // recorded 0, but there is no plan to call ready, so the tab stays plain.
    out.confirmed = servings > 0
      && isFinite(Number(cs.mealsConfirmedCount))
      && Number(cs.mealsConfirmedCount) === servings;
  } catch (_) { /* seam absent → unknown */ }
  return out;
}

/**
 * The Hydration & Nutrition tab's confirmation treatment. Pure, so the state →
 * class + name mapping is assertable on its own (same shape as
 * `_deployedGearPackRailState`, minus the counts: the plan has no tick pair, so
 * there is no badge, pill or amber "pending" here — the reviews list in the AT
 * footer owns that nudge).
 *
 * Only 'confirmed' exists on purpose. A green ✓ marks work that is FINISHED; an
 * unconfirmed plan needs no amber border on the tab, because the plan's own
 * review row states what is missing in words, and a rail that flagged every
 * unconfirmed surface would tint half the sidebar on every new trip.
 * @param {{known?: boolean, confirmed?: boolean}} [confirm]
 * @returns {{tabState: string, ariaLabel: string}}
 */
function _deployedPlanRailState(confirm) {
  var confirmed = !!(confirm && confirm.known && confirm.confirmed === true);
  return {
    tabState: confirmed ? 'confirmed' : '',
    // Named, not only painted: colour plus a corner glyph must never be the
    // only statement of a state.
    ariaLabel: _railT('sidebar.tab.hydration-and-nutrition', 'Hydration & Nutrition')
      + (confirmed ? ' \u2014 ' + _railT('sidebar.hnpStatus.confirmed', 'Confirmed') : ''),
  };
}

/**
 * The rail's statement of the trip's checklist progress, derived from the ONE
 * count pair (`packed`/`total`) the owner seam publishes. Pure by design so the
 * counts → copy mapping is assertable on its own.
 *
 *   badge    — items STILL UNPACKED. This is the only number the compact rail
 *              can carry: its counter pill is a fixed 14px in a 56px column
 *              (see `.rail-badge` in Rail.html), so the pair "18/19" does not
 *              fit and would be sliced by the rail's own overflow clip. 0 when
 *              everything is packed, which hides the badge (completion is
 *              stated by the pill's "Packed" + the green tile).
 *   pillText — the word PLUS the packed/total pair, for the labels-mode pill
 *              where a wide row can hold both answers ("Partial · 18/19").
 *              A checklist with no rows states its status alone, never a
 *              vacant "0/0".
 *   ariaLabel— the tab's accessible name, same pair rule, plus the
 *              confirmation clause when one is readable (see below).
 *   tone     — the existing `.rail-pack-status--*` colour class.
 *   tabState — the CONFIRMATION treatment for the tab button, which the counts
 *              alone cannot answer. Packing every row is not the same act as
 *              confirming the pack, and only the second one was missing from the
 *              rail (user request: "if gear pack was confirmed we can add to
 *              this icon a checkmark as done. if the user still needs to confirm
 *              we could show a amber border or badge"):
 *                'confirmed' — the user confirmed it → green ✓ marker.
 *                'pending'   — a pack exists and a pre-deploy trip has not had
 *                              it confirmed → amber border on the icon tile.
 *                ''          — no treatment: the seam could not be read
 *                              (unknown), the checklist has no rows to confirm,
 *                              or the trip is already live/complete, where
 *                              Gear Pack asks for no confirmation at all.
 *              Never a bare 'not confirmed' claim for a state we cannot read.
 *
 * Both the words and the pair are readable without colour, and the pair is
 * locale-neutral (digits + a slash), so no interpolated copy is needed.
 * @param {{packed?: number, total?: number}} counts
 * @param {{known?: boolean, confirmed?: boolean, preDeploy?: boolean}} [confirm]
 * @returns {{badge: number, tone: string, pillText: string, ariaLabel: string, tabState: string}}
 */
function _deployedGearPackRailState(counts, confirm) {
  var packed = Math.max(0, Number(counts && counts.packed) || 0);
  var total = Math.max(0, Number(counts && counts.total) || 0);
  var tone;
  var word;
  if (total > 0 && packed >= total) {
    tone = 'rail-pack-status--complete';
    word = _railT('sidebar.gearStatus.packed', 'Packed');
  } else if (total > 0 && packed > 0) {
    tone = 'rail-pack-status--partial';
    word = _railT('sidebar.gearStatus.partial', 'Partial');
  } else {
    tone = 'rail-pack-status--empty';
    word = _railT('sidebar.gearStatus.notPacked', 'Not packed');
  }
  var pair = total > 0 ? Math.min(packed, total) + '/' + total : '';
  // The confirmation clause, resolved from the confirm-state read. An unknown
  // read (seam not published yet) contributes NOTHING — not even a "needs
  // confirmation" amber — so a boot-order artefact can never nag the user about
  // a confirmation the rail did not actually see.
  var known = !!(confirm && confirm.known);
  var confirmed = known && confirm.confirmed === true;
  var preDeploy = known && confirm.preDeploy !== false;
  var tabState = '';
  var confirmWord = '';
  if (confirmed) {
    tabState = 'confirmed';
    confirmWord = _railT('sidebar.gearStatus.confirmed', 'Confirmed');
  } else if (preDeploy && total > 0) {
    tabState = 'pending';
    confirmWord = _railT('sidebar.gearStatus.needsConfirm', 'Not confirmed');
  }
  return {
    badge: Math.max(0, total - packed),
    tone: tone,
    pillText: pair ? word + ' \u00b7 ' + pair : word,
    ariaLabel: _railT('sidebar.tab.gear-checklist', 'Gear Pack') + ' \u2014 ' + word
      + (pair ? ' (' + pair + ')' : '')
      + (confirmWord ? ' \u2014 ' + confirmWord : ''),
    tabState: tabState,
  };
}

function refreshDeployedToolStatuses() {
  if (typeof document === 'undefined') return;
  var counts = _readGearPackRailStatus();
  var railState = _deployedGearPackRailState(counts, _readGearPackRailConfirmation());
  // The badge carries what is LEFT TO PACK (user request: "if active trip we
  // need a badge to know how many items are packed and how many still don't").
  // updateBadge owns the DOM write + the 0-hides rule + the anti-flicker
  // guard, exactly as it does for every other counter. Only the deployed rail
  // renders a gear-checklist badge, so this is inherently active-trip-only.
  updateBadge('gear-checklist', railState.badge);
  // The PLAN's ✓, before the pack's status-pill early-return below: the two tabs
  // answer different questions and one of them must never be skipped because the
  // other's pill is absent from this rail mode.
  var planBtn = document.querySelector('.rail-tab[data-tab="hydration-and-nutrition"]');
  if (planBtn) {
    var planState = _deployedPlanRailState(_readHnpRailPlanConfirmation());
    if (planBtn.classList) {
      planBtn.classList.remove('rail-hnp-confirmed');
      if (planState.tabState === 'confirmed') planBtn.classList.add('rail-hnp-confirmed');
    }
    if (planBtn.setAttribute) planBtn.setAttribute('aria-label', planState.ariaLabel);
  }
  var status = document.querySelector('[data-pack-status-for="gear-checklist"]');
  if (!status) return;
  status.classList.remove('rail-pack-status--empty', 'rail-pack-status--partial', 'rail-pack-status--complete');
  status.textContent = railState.pillText;
  status.classList.add(railState.tone);
  var button = status.closest ? status.closest('.rail-tab') : null;
  if (!button) return;
  button.setAttribute('aria-label', railState.ariaLabel);
  // The confirmation marker on the icon tile. Both classes are cleared on every
  // refresh rather than toggled, so a pack that was invalidated back to
  // "unconfirmed" (any checklist mutation drops `packedComplete`) loses its ✓
  // in the same pass. Idempotent writes only — the tab is not re-rendered here.
  if (button.classList) {
    button.classList.remove('rail-gear-confirmed', 'rail-gear-pending');
    if (railState.tabState === 'confirmed') button.classList.add('rail-gear-confirmed');
    else if (railState.tabState === 'pending') button.classList.add('rail-gear-pending');
  }
}

// Store-backed badges hydrate ASYNCHRONOUSLY. `appDataStore.getFavourites()`
// returns [] while its preload is in flight and kicks that preload off itself,
// so the first badge paint is always zero — and nothing bridged the load's
// completion back to the rail, so the badge stayed 0 until the panel that owns
// the data was opened (user report 2026-11: "favourites shows 0 badge until the
// user opens the favourites panel", same for discovery-type counters). The
// store announces each domain as it lands; the rail listens once and re-reads.
var _storeBadgeWired = false;
function _wireStoreBadgeRefresh() {
  if (_storeBadgeWired || typeof window === 'undefined') return;
  var store = window.appDataStore;
  if (!store || typeof store.subscribe !== 'function') return;
  _storeBadgeWired = true;
  var keys = ['favourites', 'gear'];
  for (var i = 0; i < keys.length; i++) {
    try {
      store.subscribe(keys[i], function () { refreshAllBadges(); });
    } catch (_) { /* a store without keyed subscribe keeps its old behaviour */ }
  }
}

function refreshAllBadges() {
  _wireStoreBadgeRefresh();
  for (var tabId in BADGE_SOURCES) {
    if (Object.prototype.hasOwnProperty.call(BADGE_SOURCES, tabId)) {
      var count = BADGE_SOURCES[tabId]();
      updateBadge(tabId, count);
    }
  }
  refreshDeployedToolStatuses();
}

// ── Phase 1: reactive badge refresh (reactive badge system) ────────
// Panels announce data changes on the app event bus instead of pushing
// badge counts directly. The rail subscribes to those events and re-syncs
// the badges. Event payloads carry { tabId, count } so the emitting
// panel's fresh count is authoritative for its own tab — we do NOT run a
// full refreshAllBadges() in that case, because store-backed BADGE_SOURCES
// (e.g. favourites) can lag behind panels that write localStorage directly
// and would clobber the fresh number. Payload-less emits (or emits for
// unknown tabs) fall back to a full badge re-read.
//
// Wired once per module load (guarded) so repeated globalMountRail()
// calls (re-mounts, tests) never stack duplicate listeners.
var _badgeReactivityWired = false;

function wireBadgeReactivity() {
  if (_badgeReactivityWired || typeof window === 'undefined') return;

  var bus = window.globalAppEventBus;
  if (bus && typeof bus.on === 'function') {
    // Canonical producer events. 'achievements:changed' is currently a
    // forward-looking hook — no panel emits it yet (the achievements
    // badge refreshes on mount/mode-change like before). Keep the
    // listener so a future producer gets reactivity for free.
    var BADGE_EVENTS = [
      'favourites:changed', 'discovery:changed', 'crew:changed',
      'gear:updated', 'saved-routes:changed', 'trips:changed',
      'achievements:changed'
    ];
    for (var i = 0; i < BADGE_EVENTS.length; i++) {
      (function (evt) {
        try {
          bus.on(evt, function (payload) {
            if (payload && typeof payload.count === 'number' && payload.tabId) {
              updateBadge(payload.tabId, payload.count);
            } else {
              setTimeout(refreshAllBadges, 0);
            }
          });
        } catch (_) { /* best-effort */ }
      })(BADGE_EVENTS[i]);
    }
  }

  // Store-driven completion: when appDataStore finishes an async load or
  // refresh, re-sync the store-backed badge sources (favourites, gear).
  // Without this the favourites badge stays at 0 when the rail mounts
  // before preloadAppData() resolves (async repo read at boot).
  // The calendar badge counts the future-trip store, which announces on its OWN
  // bus channel (`PluginEventBus` channel 'planned-trips' from
  // js/planned-trips.mjs) rather than on globalAppEventBus — so it takes its own
  // subscription, wired once here with the rest of the reactivity. The count is
  // RECOMPUTED from the store rather than taken from the payload: the store owns
  // the list, and a payload-borne number would be a second opinion about it.
  var plannedBus = window.PluginEventBus;
  if (plannedBus && typeof plannedBus.on === 'function') {
    try {
      plannedBus.on('planned-trips', 'changed', function () {
        updateBadge('calendar', BADGE_SOURCES['calendar']());
      });
    } catch (_) { /* an older bus without on() — the badge still syncs on mount */ }
  }

  var store = window.appDataStore;
  if (store && typeof store.subscribe === 'function') {
    try { store.subscribe('favourites', function () { setTimeout(refreshAllBadges, 0); }); } catch (_) {}
    // 'gear' is a forward-looking hook: no producer calls
    // appDataStore.notify('gear') yet (getGearList() reads cachedGearItems
    // / localStorage directly), so gear badges still refresh on
    // mount/mode-change today. The subscription makes store-managed gear
    // reactivity automatic once a producer announces the key.
    try { store.subscribe('gear', function () { setTimeout(refreshAllBadges, 0); }); } catch (_) {}
  }

  // Meals announce on a window EVENT (`td:meals-changed`, dispatched by the
  // meal planner's write seam) rather than on the app bus, because the panel is
  // a classic include and has no bus handle. The number is still re-read from
  // the store — the event only says "re-read it".
  try {
    window.addEventListener('td:meals-changed', function () {
      updateBadge('hydration-and-nutrition', BADGE_SOURCES['hydration-and-nutrition']());
      // The same event says the PLAN may have been confirmed, changed or
      // emptied, all of which decide the tab's ✓ — so the status treatment is
      // re-derived here rather than waiting for the next full badge refresh.
      refreshDeployedToolStatuses();
    });
  } catch (_) { /* no window event target in this host */ }

  _badgeReactivityWired = true;
}

// Auto-register with the shell registry when this module evaluates.
// Anything that registered first (e.g., a test fixture using `has()`
// + `unregister()` to swap implementations) still wins per the
// Option C duplicate-throw contract in src/shell/registry.mjs.
if (typeof window !== 'undefined') {
  if (window.globalShellRegistry) {
    window.globalShellRegistry.register('rail', globalMountRail);
  }
  TripDialed.register('globalMountRail', globalMountRail);
  TripDialed.register('globalUpdateSidebarBadge', updateBadge);
  TripDialed.register('globalRefreshSidebarBadges', refreshAllBadges);
  // Active Trip stepper parity (user request): the AT view pushes stepper
  // states after each hydrate and mirrors hover onto the rail; the rail
  // mirrors hover back onto the stepper.
  TripDialed.register('syncDeployedRailState', syncDeployedRailState);
  TripDialed.register('deployedRailTabForStep', deployedRailTabForStep);
  // Expose the tab catalogue so canvas-mount phases (P2.1 / P3.1 / P4.1)
  // can iterate the same source of truth without re-declaring it.
  TripDialed.register('RAIL_TABS', RAIL_TABS);
  // Expose the canonical tab→icon map so other surfaces (Preferences
  // plugin cards, Widgets panel) can use the same icons as the rail.
  TripDialed.register('_ICON_FOR_TAB', _ICON_FOR_TAB);
  // Expose the dashboard-tab assembler so the right-click visibility
  // menu (RailContextMenu.mjs) can list ALL tabs (including hidden ones)
  // and re-show them from the same source of truth.
  TripDialed.register('buildDashboardTabs', buildDashboardTabs);
  // Expose the deployed (active trip) tab list for the same menu (user
  // request: in Active Trip mode the ⋯ trigger lists the ACTIVE TRIP's
  // sidebar buttons — Briefing/Gear Pack/Active/Journal/Summary +
  // Preferences — not the dashboard's). The deployed rail is a fixed trip
  // list, so every entry is pinned (read-only in the menu, same treatment
  // as the structural dashboard tabs).
  TripDialed.register('buildDeployedTabs', buildDeployedTabs);
}
