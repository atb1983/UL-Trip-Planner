/**
 * CelestialOutlookConfigPanel — inspector-slot config shared by the Celestial
 * Outlook widget AND the Celestial Outlook panel.
 * ============================================================================
 *
 * The surface shows celestial events (sunrise/sunset, golden hour, full & new
 * moon, meteor showers, eclipses, planets, NEOs, seasonal markers, Starlink
 * passes) in two places: the dashboard **widget** and the inspector **panel**.
 * They store their filters in two places, and that is the whole contract:
 *
 *   ne_cat_<key>            'true' | 'false'   → widget category filter
 *   cel_visibility_v1       JSON ["<id>", …]   → panel hidden types / objects
 *
 * A concept that exists on both surfaces (Planets, the Moon, meteors, eclipses,
 * NEOs, Starlink) therefore used to appear TWICE — once in the widget groups and
 * once in the panel's visibility list — with two switches writing two keys for
 * the same idea. This file now has ONE catalog (`_NEAR_EVENTS_CATEGORIES`) where
 * a row declares both ids (`key` + `visId`): one row, one switch, both surfaces.
 * Rows that only the panel knows about (stars, galaxies, tracked satellites…)
 * live in `_NECFG_PANEL_VIS_GROUPS` and write only the panel key.
 *
 * Grouping (user request, 2026-09): nine flat toggles was too many, so the
 * widget categories are grouped under three master switches — **Major Solar
 * System**, **Events & Watches**, **Satellites** — each with its member rows in
 * a disclosure. A master switch drives every member's widget flag and, for
 * members that declare one, the panel flag too.
 *
 * There is deliberately no "Deep sky" group: the Celestial Outlook card renders
 * no deep-sky objects, so a toggle here would be a dead option.
 *
 * Rendering is three primitives, in this order:
 *   _necfgRow(…)         one switch row   (both surfaces)
 *   _necfgGroupFrame(…)  one group section (head + disclosure container)
 *   _nearEventsConfigBuildBodyHtml()  intro + best times + groups
 * Adding a category means adding one catalog entry, not new markup.
 *
 * After each change the widget is re-rendered
 * (`window.globalRegenerateCelestialOutlook`) and the open panel re-filters
 * (`window._celApplyFilters`), so both surfaces reflect the switch immediately.
 *
 * This panel can be opened standalone (widget ⋯ → Settings) with no panel
 * loaded, so the `cel_visibility_v1` adapter below is intentionally
 * self-contained rather than reaching for the panel's module-scope `_celVis*`
 * helpers — depending on that would be an include-order dependency.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

var CELESTIAL_OUTLOOK_CONFIG_PANEL_ID = 'celestial-outlook-config';

/** Escape a value at a text or attribute boundary. */
function _necfgEsc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Canonical catalog — ONE row per concept.
 *   key      — `ne_cat_<key>` flag (Celestial Outlook widget category filter).
 *   visId    — `cel_visibility_v1` id (Celestial Outlook panel filter), or null
 *              when the concept is widget-only.
 *   group    — master switch that owns the row (`_NEAR_EVENTS_GROUPS`).
 * Order here IS the render order inside a group.
 */
var _NEAR_EVENTS_CATEGORIES = [
  { key: 'sun', group: 'major', visId: null, titleKey: 'widget.celestialOutlook.cat.sun', title: 'Sunrise & Sunset', descKey: 'widget.celestialOutlook.cat.sunDesc', desc: 'Daily sun rise/set times.' },
  { key: 'golden', group: 'major', visId: null, titleKey: 'widget.celestialOutlook.cat.golden', title: 'Golden Hour', descKey: 'widget.celestialOutlook.cat.goldenDesc', desc: 'Best light windows around dawn and dusk.' },
  { key: 'moon', group: 'major', visId: 'moon', titleKey: 'widget.celestialOutlook.cat.moon', title: 'Full & New Moon', descKey: 'widget.celestialOutlook.cat.moonDesc', desc: 'Full and new moon phases in the week ahead.' },
  { key: 'planet', group: 'major', visId: 'planet', titleKey: 'widget.celestialOutlook.cat.planet', title: 'Planets', descKey: 'widget.celestialOutlook.cat.planetDesc', desc: 'Planet positions and visibility.' },
  { key: 'meteor', group: 'events', visId: 'meteor', titleKey: 'widget.celestialOutlook.cat.meteor', title: 'Meteor Showers', descKey: 'widget.celestialOutlook.cat.meteorDesc', desc: 'Peak meteor shower activity.' },
  { key: 'eclipse', group: 'events', visId: 'eclipse', titleKey: 'widget.celestialOutlook.cat.eclipse', title: 'Eclipses', descKey: 'widget.celestialOutlook.cat.eclipseDesc', desc: 'Solar and lunar eclipses.' },
  { key: 'neo', group: 'events', visId: 'neo', titleKey: 'widget.celestialOutlook.cat.neo', title: 'NEO Approaches', descKey: 'widget.celestialOutlook.cat.neoDesc', desc: 'Near-Earth object flybys.' },
  { key: 'season', group: 'events', visId: null, titleKey: 'widget.celestialOutlook.cat.season', title: 'Seasons & Solstices', descKey: 'widget.celestialOutlook.cat.seasonDesc', desc: 'Equinoxes, solstices and seasonal markers.' },
  { key: 'satellite', group: 'satellites', visId: 'satellite', titleKey: 'widget.celestialOutlook.cat.satellite', title: 'Starlink passes & re-entries', descKey: 'widget.celestialOutlook.cat.satelliteDesc', desc: 'Starlink passes and re-entry fireballs for your location.' }
];

/**
 * The master switches. `iconKey` names the shared icon artwork — a group reuses
 * its lead category's glyph instead of shipping a second SVG.
 */
var _NEAR_EVENTS_GROUPS = [
  { key: 'major', iconKey: 'planet', titleKey: 'widget.celestialOutlook.config.group.major', title: 'Major Solar System', descKey: 'widget.celestialOutlook.config.group.majorDesc', desc: 'The Sun, the Moon, the golden hours and the planets.' },
  { key: 'events', iconKey: 'meteor', titleKey: 'widget.celestialOutlook.config.group.events', title: 'Sky & events', descKey: 'widget.celestialOutlook.config.group.eventsDesc', desc: 'Meteor showers, eclipses, near-Earth objects, seasonal markers and the objects visible tonight.' },
  { key: 'satellites', iconKey: 'satellite', titleKey: 'widget.celestialOutlook.config.group.satellites', title: 'Satellites', descKey: 'widget.celestialOutlook.config.group.satellitesDesc', desc: 'Starlink passes, re-entry fireballs and the tracked objects you follow.' }
];

/** One stroke-SVG artwork per icon concept (aliases reuse these). */
var _NECFG_ICONS = {
  sun: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M12 2.5v2.2M12 19.3v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6"></path></svg>',
  golden: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v2"></path><path d="M7 7l1.4 1.4"></path><path d="M3 13h2"></path><path d="M19 13h2"></path><path d="M15.6 8.4 17 7"></path><path d="M6 18h12"></path><path d="M8 18a4 4 0 1 1 8 0"></path></svg>',
  moon: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"></path></svg>',
  planet: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M3.5 14.5c2.2 2 6 2.6 9.8 1.4 3.8-1.2 6.6-3.8 7.2-6.4-2.2-2-6-2.6-9.8-1.4-3.8 1.2-6.6 3.8-7.2 6.4Z"></path></svg>',
  meteor: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3c.6 4.6 3 7 7.6 7.6C15 11.2 12.6 13.6 12 18.2 11.4 13.6 9 11.2 4.4 10.6 9 10 11.4 7.6 12 3Z"></path><path d="M5 19l3-3"></path></svg>',
  eclipse: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="10" cy="12" r="5"></circle><path d="M14 7.5A5 5 0 0 1 14 16.5"></path></svg>',
  neo: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="2.5"></circle><path d="M3 12c2.5-3.5 6-5.5 9-5.5s6.5 2 9 5.5c-2.5 3.5-6 5.5-9 5.5S5.5 15.5 3 12Z"></path></svg>',
  season: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2v4"></path><path d="M12 18v4"></path><path d="m4.9 4.9 2.8 2.8"></path><path d="m16.3 16.3 2.8 2.8"></path><path d="M2 12h4"></path><path d="M18 12h4"></path><path d="m4.9 19.1 2.8-2.8"></path><path d="m16.3 7.7 2.8-2.8"></path><circle cx="12" cy="12" r="3"></circle></svg>',
  satellite: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 17 17 7"></path><path d="M14 6l4 4"></path><path d="M6 14l4 4"></path><path d="m3 11 2-2 2 2-2 2Z"></path><path d="m17 13 2-2 2 2-2 2Z"></path></svg>',
  sunrise: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2v4"></path><path d="m8 6 4-4 4 4"></path><path d="M4 18h16"></path><path d="M6 18a6 6 0 0 1 12 0"></path></svg>',
  sunset: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 10V6"></path><path d="m8 8 4 4 4-4"></path><path d="M4 18h16"></path><path d="M6 18a6 6 0 0 1 12 0"></path></svg>',
  star: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l2.1 6.5H21l-5.2 3.8 2 6.2L12 15.8 6.2 19.5l2-6.2L3 9.5h6.9L12 3z"></path></svg>',
  galaxy: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3c4.5 0 8.2 3.3 8.2 7.4 0 3-2 5.6-5.1 6.7"></path><path d="M12 21c-4.5 0-8.2-3.3-8.2-7.4 0-3 2-5.6 5.1-6.7"></path><path d="M9.2 8.6c1-.7 2.3-1.1 3.6-1.1 3.2 0 5.8 2.2 5.8 4.9"></path><path d="M14.8 15.4c-1 .7-2.3 1.1-3.6 1.1-3.2 0-5.8-2.2-5.8-4.9"></path><circle cx="12" cy="12" r="1.6"></circle></svg>',
  nebula: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7.5 17.5c-2.2 0-4-1.6-4-3.6 0-1.8 1.4-3.3 3.3-3.6.3-2.5 2.5-4.4 5.2-4.4 2.4 0 4.4 1.5 5 3.6 2.5.2 4.5 2.1 4.5 4.5 0 2.5-2.2 4.5-5 4.5H7.5z"></path></svg>',
  cluster: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="7" cy="8" r="1.4"></circle><circle cx="12" cy="6.5" r="1.4"></circle><circle cx="17" cy="8.5" r="1.4"></circle><circle cx="9" cy="13" r="1.4"></circle><circle cx="15" cy="13.5" r="1.4"></circle><circle cx="12" cy="17.5" r="1.4"></circle></svg>',
  constellation: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="6" cy="7" r="1.5"></circle><circle cx="12" cy="5" r="1.5"></circle><circle cx="18" cy="8" r="1.5"></circle><circle cx="8" cy="15" r="1.5"></circle><circle cx="16" cy="16" r="1.5"></circle><path d="M6 7l6-2 6 3-4 8-8-1z"></path></svg>',
  'milky-way': '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 12c2.5-4 6.5-6 10.5-6S20 8 20 12s-2.5 6-6.5 6S6.5 16 4 12z"></path><path d="M7 10h.01M10 8.5h.01M14 9h.01M17 11h.01M9 13.5h.01M13 14h.01M16 13h.01"></path></svg>'
};

/** Icon + tint aliases — a group or a synonym reuses one artwork/colour. */
var _NECFG_ICON_ALIAS = { major: 'planet', events: 'meteor', satellites: 'satellite', 'visible-objects': 'planet', 'tracked-sats': 'satellite' };

var _NECFG_TINTS = {
  sun: '#f59e0b', golden: '#fb923c', moon: '#a5b4fc', planet: '#a78bfa',
  meteor: '#22d3ee', eclipse: '#fbbf24', neo: '#34d399', season: '#86efac',
  satellite: '#38bdf8', sunrise: '#fbbf24', sunset: '#fb7185',
  star: '#fde68a', galaxy: '#c4b5fd', nebula: '#a5b4fc', cluster: '#93c5fd',
  constellation: '#67e8f9', 'milky-way': '#e2e8f0'
};

var _NECFG_CHEVRON = '<svg class="ul-ico-svg necfg-chevron" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"></path></svg>';

function _necfgIconKey(key) {
  return _NECFG_ICON_ALIAS[key] || key;
}

function _necfgSvg(key) {
  return _NECFG_ICONS[_necfgIconKey(key)] || _NECFG_ICONS.meteor;
}

function _necfgTint(key) {
  return _NECFG_TINTS[_necfgIconKey(key)] || '#94a3b8';
}

function _necfgIcon(key, cls) {
  return '<span class="necfg-ico ' + (cls || '') + '" style="--necfg-tint:' + _necfgTint(key) + '" aria-hidden="true">' + _necfgSvg(key) + '</span>';
}

/** Category keys belonging to a group, in render order. */
function _nearEventsConfigGroupKeys(groupKey) {
  var keys = [];
  for (var i = 0; i < _NEAR_EVENTS_CATEGORIES.length; i++) {
    if (_NEAR_EVENTS_CATEGORIES[i].group === groupKey) keys.push(_NEAR_EVENTS_CATEGORIES[i].key);
  }
  return keys;
}

function _necfgCategoryByKey(key) {
  for (var i = 0; i < _NEAR_EVENTS_CATEGORIES.length; i++) {
    if (_NEAR_EVENTS_CATEGORIES[i].key === key) return _NEAR_EVENTS_CATEGORIES[i];
  }
  return null;
}

function _nearEventsConfigDetectLocale() {
  if (typeof window === 'undefined') return 'en';
  try {
    var s = window.localStorage && window.localStorage.getItem('td_locale');
    if (s === 'en' || s === 'es') return s;
  } catch (_) {}
  if (typeof navigator !== 'undefined' && navigator && navigator.language) {
    var l = String(navigator.language).slice(0, 2).toLowerCase();
    if (l === 'en' || l === 'es') return l;
  }
  return 'en';
}

function _nearEventsConfigT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
      var v = window.i18nDict[key][_nearEventsConfigDetectLocale()] || window.i18nDict[key].en;
      if (v != null && v !== '') return v;
    }
  } catch (_) {}
  return fallback || key;
}

/** Read one category flag (default on, mirroring the widget). */
function _nearEventsConfigIsOn(key) {
  try {
    return localStorage.getItem('ne_cat_' + key) !== 'false';
  } catch (_) { return true; }
}

/** Write one category flag — the widget half of the contract (`ne_cat_<key>`). */
function _nearEventsConfigSetOn(key, on) {
  try { localStorage.setItem('ne_cat_' + key, on ? 'true' : 'false'); } catch (_) {}
}

// ── Panel half of the contract (`cel_visibility_v1`, hidden ids) ───────────
var CEL_VIS_KEY = 'cel_visibility_v1';

function _necfgVisLoad() {
  try {
    var raw = window.localStorage && window.localStorage.getItem(CEL_VIS_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) { return []; }
}

function _necfgVisSave(arr) {
  try { if (window.localStorage) window.localStorage.setItem(CEL_VIS_KEY, JSON.stringify(arr || [])); } catch (_) {}
}

function _necfgVisHiddenSet() {
  var arr = _necfgVisLoad();
  var set = {};
  for (var i = 0; i < arr.length; i++) set[String(arr[i])] = true;
  return set;
}

function _necfgVisIsHidden(id) {
  return !!_necfgVisHiddenSet()[String(id || '')];
}

function _necfgVisSetHidden(id, hidden) {
  var arr = _necfgVisLoad();
  var next = [];
  var key = String(id || '');
  for (var i = 0; i < arr.length; i++) if (String(arr[i]) !== key) next.push(String(arr[i]));
  if (hidden) next.push(key);
  _necfgVisSave(next);
}

/**
 * Is a concept on? Both surfaces must agree: the widget flag says yes AND the
 * panel has not hidden it. A row that owns only one key ignores the other.
 */
function _necfgCategoryOn(cat) {
  if (!cat) return false;
  if (!_nearEventsConfigIsOn(cat.key)) return false;
  return cat.visId ? !_necfgVisIsHidden(cat.visId) : true;
}

/** Turn a concept on/off on EVERY surface it appears on — one call, both keys. */
function _necfgSetCategory(cat, on) {
  if (!cat) return;
  _nearEventsConfigSetOn(cat.key, on);
  if (cat.visId) _necfgVisSetHidden(cat.visId, !on);
}

/** Panel-only groups whose rows render inside a widget group (see mergeInto). */
function _necfgMergedVisGroups(groupKey) {
  var out = [];
  for (var i = 0; i < _NECFG_PANEL_VIS_GROUPS.length; i++) {
    if (_NECFG_PANEL_VIS_GROUPS[i].mergeInto === groupKey) out.push(_NECFG_PANEL_VIS_GROUPS[i]);
  }
  return out;
}

/**
 * Aggregate state of a group: its member categories AND the panel-only rows
 * merged into it (the tracked satellites). A master switch that ignored the
 * merged rows would claim "all on" while half of its list was off.
 */
function _nearEventsConfigGroupState(groupKey) {
  var keys = _nearEventsConfigGroupKeys(groupKey);
  var on = 0;
  var total = keys.length;
  for (var i = 0; i < keys.length; i++) if (_necfgCategoryOn(_necfgCategoryByKey(keys[i]))) on++;
  var merged = _necfgMergedVisGroups(groupKey);
  for (var g = 0; g < merged.length; g++) {
    for (var m = 0; m < merged[g].items.length; m++) {
      total++;
      if (!_necfgVisIsHidden(merged[g].items[m].id)) on++;
    }
  }
  return { on: on, total: total, all: total > 0 && on === total, none: on === 0 };
}

/** How many categories are enabled across every group. */
function _nearEventsConfigTotalOn() {
  var on = 0;
  for (var i = 0; i < _NEAR_EVENTS_CATEGORIES.length; i++) {
    if (_necfgCategoryOn(_NEAR_EVENTS_CATEGORIES[i])) on++;
  }
  return on;
}

/**
 * Panel-only rows: concepts the panel filters but the widget never renders.
 * Planets are deliberately absent — the Major Solar System group's Planets row
 * owns both surfaces (see `visId` in _NEAR_EVENTS_CATEGORIES).
 */
var _NECFG_PANEL_VIS_GROUPS = [
  {
    // Also rendered INSIDE a widget group (`mergeInto: 'events'`): a reader
    // filtering what the sky shows tonight was being asked two different
    // questions in two places — "which upcoming events?" here and "which
    // tonight objects?" in a section of its own — for one list in the panel
    // (user request 2026-12-10). They now share the Sky & events group, and its
    // master switch covers both halves.
    key: 'visible-objects',
    mergeInto: 'events',
    iconKey: 'planet',
    title: 'Visible tonight objects',
    desc: 'Objects shown in Visible Tonight and sky lists.',
    items: [
      { id: 'star', title: 'Stars' },
      { id: 'galaxy', title: 'Galaxies' },
      { id: 'nebula', title: 'Nebulae' },
      { id: 'cluster', title: 'Clusters' },
      { id: 'constellation', title: 'Constellations' },
      { id: 'milky-way', title: 'Milky Way' }
    ]
  },
  {
    // Rendered INSIDE the Satellites group (`mergeInto`), never as a section of
    // its own: Starlink passes and tracked objects (ISS, CSS, Hubble…) are the
    // same thing to a reader — hardware crossing the sky — and two group heads
    // made them look like two systems (user request 2026-12-10).
    //
    // There is no "All tracked satellites" row either. The group master already
    // means "all of them", so a second all-or-nothing switch over the same five
    // rows said one sentence twice and took the place of a real category.
    key: 'tracked-sats',
    mergeInto: 'satellites',
    items: [
      { id: 'tracked-sat:25544', title: 'ISS', desc: 'NORAD 25544' },
      { id: 'tracked-sat:48274', title: 'CSS (Tianhe)', desc: 'NORAD 48274' },
      { id: 'tracked-sat:20580', title: 'HST (Hubble)', desc: 'NORAD 20580' },
      { id: 'tracked-sat:53807', title: 'BlueWalker 3', desc: 'NORAD 53807' },
      { id: 'tracked-sat:59588', title: 'ACS 3', desc: 'NORAD 59588' }
    ]
  }
];

/**
 * Read the home location, or null when none is set. Deliberately does NOT fall
 * back to a hardcoded city — a wrong "best viewing times" strip for a location
 * the user is not at is worse than showing nothing (2026-09 audit).
 */
function _nearEventsConfigGetLocation() {
  try {
    if (typeof window !== 'undefined' && window.appDataStore && window.appDataStore.getHomeLocation) {
      var loc = window.appDataStore.getHomeLocation();
      if (loc && loc.lat != null && loc.lon != null) return loc;
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('user_location_coords');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed.lat === 'number' && typeof parsed.lon === 'number') return parsed;
      }
    }
  } catch (_) {}
  return null;
}

function _nearEventsConfigFetchBestTimes() {
  var bestTimes = null;
  try {
    // AstroSkyPayload owns the persisted sky payload; the old
    // window.AstroEventsService read was always undefined (server-only), and it
    // also read a `data.sun.*` shape the payload never had — sunrise/sunset are
    // top-level fields.
    if (typeof window !== 'undefined' && window.AstroSkyPayload &&
        typeof window.AstroSkyPayload.read === 'function') {
      var loc = _nearEventsConfigGetLocation();
      if (!loc) return null;
      var data = window.AstroSkyPayload.read();
      if (data && data.sunrise && data.sunset) {
        var sunrise = data.sunrise;
        var sunset = data.sunset;
        var morningGolden = null;
        var eveningGolden = null;
        if (sunrise) {
          var sd = new Date(sunrise);
          sd.setMinutes(sd.getMinutes() - 30);
          morningGolden = sd;
        }
        if (sunset) {
          var ed = new Date(sunset);
          ed.setMinutes(ed.getMinutes() + 30);
          eveningGolden = ed;
        }
        bestTimes = {
          sunrise: sunrise,
          sunset: sunset,
          morningGolden: morningGolden,
          eveningGolden: eveningGolden
        };
      }
    }
  } catch (_) {}
  return bestTimes;
}

function _nearEventsConfigFormatTime(ts) {
  if (!ts) return '';
  try {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    // Locale-aware 24h/12h formatting instead of a hand-rolled AM/PM clock.
    return new Intl.DateTimeFormat(_nearEventsConfigDetectLocale(), { hour: '2-digit', minute: '2-digit' }).format(d);
  } catch (_) { return ''; }
}

function _nearEventsConfigBuildBestTimesHtml() {
  var bt = _nearEventsConfigFetchBestTimes();
  if (!bt) return '';
  var items = [
    { icon: 'golden', label: _nearEventsConfigT('widget.celestialOutlook.config.morningGolden', 'Morning golden hour'), time: bt.morningGolden ? _nearEventsConfigFormatTime(bt.morningGolden) + ' – ' + _nearEventsConfigFormatTime(bt.sunrise) : '' },
    { icon: 'sunrise', label: _nearEventsConfigT('widget.celestialOutlook.config.sunrise', 'Sunrise'), time: _nearEventsConfigFormatTime(bt.sunrise) },
    { icon: 'sunset', label: _nearEventsConfigT('widget.celestialOutlook.config.sunset', 'Sunset'), time: _nearEventsConfigFormatTime(bt.sunset) },
    { icon: 'golden', label: _nearEventsConfigT('widget.celestialOutlook.config.eveningGolden', 'Evening golden hour'), time: bt.eveningGolden ? _nearEventsConfigFormatTime(bt.sunset) + ' – ' + _nearEventsConfigFormatTime(bt.eveningGolden) : '' }
  ];
  var html = '<div class="necfg-best-times">'
    + '<div class="necfg-best-title">' + _necfgEsc(_nearEventsConfigT('widget.celestialOutlook.config.bestTimes', 'Best viewing times today')) + '</div>'
    + '<div class="necfg-best-grid">';
  for (var i = 0; i < items.length; i++) {
    if (!items[i].time) continue;
    html += '<div class="necfg-best-item">' + _necfgIcon(items[i].icon, 'necfg-best-ico')
      + '<div class="necfg-best-copy"><span class="necfg-best-label">' + _necfgEsc(items[i].label) + '</span>'
      + '<span class="necfg-best-time">' + _necfgEsc(items[i].time) + '</span></div></div>';
  }
  return html + '</div></div>';
}

// ── Markup primitives ─────────────────────────────────────────────────────

/**
 * ONE switch row. `widgetKey` writes `ne_cat_*`, `visKey` writes
 * `cel_visibility_v1`; a shared concept passes both, so the single switch drives
 * the card and the panel. Children (tracked satellites) carry `parentVisKey`.
 */
function _necfgRow(o) {
  var on = !!o.on;
  var sw = '<button type="button" role="switch" class="pref-switch necfg-switch"'
    + (o.widgetKey ? ' data-necat-key="' + _necfgEsc(o.widgetKey) + '"' : '')
    + (o.visKey ? ' data-nevis-key="' + _necfgEsc(o.visKey) + '"' : '')
    + (o.parentVisKey ? ' data-nevis-parent="' + _necfgEsc(o.parentVisKey) + '"' : '')
    + ' aria-checked="' + (on ? 'true' : 'false') + '"'
    + ' aria-label="' + _necfgEsc(o.label) + '"'
    + (o.disabled ? ' disabled' : '')
    + '></button>';
  return '<div class="necfg-row necfg-row--cat' + (o.child ? ' necfg-row--child' : '') + '">'
    + sw
    + (o.iconKey ? _necfgIcon(o.iconKey, 'necfg-row-ico') : '')
    + '<div class="necfg-body">'
    + '<div class="necfg-title">' + _necfgEsc(o.title) + '</div>'
    + (o.desc ? '<div class="necfg-desc">' + _necfgEsc(o.desc) + '</div>' : '')
    + '</div></div>';
}

/** ONE disclosure button, shared by every group head. */
function _necfgExpandBtn(groupKey) {
  var label = _nearEventsConfigT('widget.celestialOutlook.config.showCats', 'Show categories');
  return '<button type="button" class="necfg-gexpand" data-neg-expand="' + _necfgEsc(groupKey) + '"'
    + ' aria-expanded="false" aria-controls="necfg-items-' + _necfgEsc(groupKey) + '"'
    + ' aria-label="' + _necfgEsc(label) + '" title="' + _necfgEsc(label) + '">'
    + _NECFG_CHEVRON + '</button>';
}

/**
 * ONE group frame: icon, title (+ count), description, then the optional master
 * switch and the disclosure button at the trailing edge, then the member rows
 * hidden until expanded.
 *
 * The switch is trailing, not leading, on purpose: only the three category
 * groups own a master, so a leading switch left a dead 44px column on their
 * heads while the two panel-only groups started at the icon — every group row
 * now starts at the same left edge.
 *
 * `o.count` is only passed by groups that own a master.
 */
function _necfgGroupFrame(o) {
  var title = o.count
    ? '<div class="necfg-title-row"><span class="necfg-title">' + _necfgEsc(o.title) + '</span>'
      + '<span class="necfg-gsub" data-neg-count="' + _necfgEsc(o.key) + '">' + _necfgEsc(o.count) + '</span></div>'
    : '<div class="necfg-title">' + _necfgEsc(o.title) + '</div>';
  return '<section class="necfg-group" data-neg-key="' + _necfgEsc(o.key) + '">'
    + '<div class="necfg-row necfg-ghead">'
    + _necfgIcon(o.iconKey, 'necfg-row-ico necfg-row-ico--group')
    + '<div class="necfg-body">' + title + '<div class="necfg-desc">' + _necfgEsc(o.desc) + '</div></div>'
    + (o.switch || '')
    + _necfgExpandBtn(o.key)
    + '</div>'
    + '<div class="necfg-group-items" id="necfg-items-' + _necfgEsc(o.key) + '" hidden>' + o.rows + '</div>'
    + '</section>';
}

function _nearEventsConfigCategoryRow(item) {
  var title = _nearEventsConfigT(item.titleKey, item.title);
  return _necfgRow({
    on: _necfgCategoryOn(item),
    widgetKey: item.key,
    visKey: item.visId || null,
    iconKey: item.key,
    title: title,
    desc: _nearEventsConfigT(item.descKey, item.desc),
    label: _nearEventsConfigT('widget.celestialOutlook.config.toggleOne', 'Toggle {name}').replace('{name}', title)
  });
}

function _nearEventsConfigGroupHtml(group) {
  var state = _nearEventsConfigGroupState(group.key);
  var checked = state.all ? 'true' : (state.none ? 'false' : 'mixed');
  var title = _nearEventsConfigT(group.titleKey, group.title);
  var rows = '';
  for (var i = 0; i < _NEAR_EVENTS_CATEGORIES.length; i++) {
    if (_NEAR_EVENTS_CATEGORIES[i].group === group.key) rows += _nearEventsConfigCategoryRow(_NEAR_EVENTS_CATEGORIES[i]);
  }
  // Panel-only members that belong to this group (see mergeInto): they sit in
  // the same disclosure, as child rows, so one group is one list.
  var merged = _necfgMergedVisGroups(group.key);
  for (var mg = 0; mg < merged.length; mg++) {
    for (var mi = 0; mi < merged[mg].items.length; mi++) rows += _necfgVisRow(merged[mg].items[mi], true);
  }
  return _necfgGroupFrame({
    key: group.key,
    iconKey: group.iconKey,
    title: title,
    desc: _nearEventsConfigT(group.descKey, group.desc),
    count: _nearEventsConfigT('widget.celestialOutlook.config.groupCount', '{n} of {m} on')
      .replace('{n}', state.on).replace('{m}', state.total),
    switch: '<button type="button" role="switch" class="pref-switch necfg-switch necfg-gswitch" data-neg-key="' + _necfgEsc(group.key) + '"'
      + ' aria-checked="' + checked + '"'
      + ' aria-label="' + _necfgEsc(_nearEventsConfigT('widget.celestialOutlook.config.toggleGroup', 'Toggle all {group} events').replace('{group}', title)) + '"></button>',
    rows: rows
  });
}

/**
 * Artwork key for a panel-only visibility row. Ordinary ids are their own
 * artwork (`star`, `galaxy`…); a tracked object's id is `tracked-sat:<norad>`,
 * which names nothing, so it draws the satellite glyph instead of falling back
 * to the meteor one.
 */
function _necfgVisIconKey(id) {
  var key = String(id == null ? '' : id);
  if (key.indexOf('tracked-sat:') === 0) return 'satellite';
  return key.indexOf(':') === -1 ? key : null;
}

function _necfgVisRow(item, child) {
  var on = !_necfgVisIsHidden(item.id);
  var html = _necfgRow({
    on: on,
    visKey: item.id,
    // Panel-only rows draw the artwork named after their own id (star, galaxy…).
    // A tracked id is `tracked-sat:<norad>`, which names no artwork — resolving
    // it by id would paint the generic meteor glyph on every satellite — so it
    // resolves to the SATELLITE artwork explicitly. Those rows used to pass no
    // iconKey at all and showed an empty gap where every neighbouring row has
    // its glyph (user report 2026-12-10).
    iconKey: item.iconKey || _necfgVisIconKey(item.id),
    title: item.title,
    desc: item.desc || '',
    label: item.title,
    child: !!child
  });
  if (item.children && item.children.length) {
    html += '<div class="necfg-vis-children">';
    for (var i = 0; i < item.children.length; i++) {
      var ch = item.children[i];
      html += _necfgRow({
        on: !_necfgVisIsHidden(ch.id),
        visKey: ch.id,
        parentVisKey: item.id,
        child: true,
        iconKey: ch.iconKey || _necfgVisIconKey(ch.id),
        title: ch.title,
        desc: ch.desc || '',
        label: ch.title,
        disabled: !on
      });
    }
    html += '</div>';
  }
  return html;
}

function _necfgVisGroupHtml(group) {
  var rows = '';
  for (var i = 0; i < group.items.length; i++) rows += _necfgVisRow(group.items[i]);
  return _necfgGroupFrame({
    key: group.key,
    iconKey: group.iconKey,
    title: group.title,
    desc: group.desc,
    rows: rows
  });
}

function _nearEventsConfigBuildBodyHtml() {
  var locale = _nearEventsConfigDetectLocale();
  var sections = [];
  _NEAR_EVENTS_GROUPS.forEach(function (group) {
    sections.push({ title: _nearEventsConfigT(group.titleKey, group.title), html: _nearEventsConfigGroupHtml(group) });
  });
  _NECFG_PANEL_VIS_GROUPS.forEach(function (group) {
    if (group.mergeInto) return; // rendered inside that group's own disclosure
    sections.push({ title: group.title, html: _necfgVisGroupHtml(group) });
  });
  // Groups list alphabetically by their displayed name (user request), so the
  // order does not depend on which catalog a group lives in. Sorted on the
  // LOCALIZED title, so the Spanish sheet is alphabetical too.
  sections.sort(function (a, b) {
    return a.title.localeCompare(b.title, locale, { sensitivity: 'base' });
  });
  return '<div class="necfg">'
    + '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    + '<div class="necfg-intro">' + _necfgEsc(_nearEventsConfigT('widget.celestialOutlook.config.intro', 'Choose what appears in Celestial Outlook and related sky views. Switch groups on or off, or expand a group to fine-tune items. Changes apply immediately.')) + '</div>'
    + _nearEventsConfigBuildBestTimesHtml()
    + sections.map(function (section) { return section.html; }).join('')
    + '</div>';
}

// ── Interaction ───────────────────────────────────────────────────────────

/** Repaint every switch bound to a category key (there is one per concept). */
function _necfgPaintCategory(slotEl, key, on) {
  slotEl.querySelectorAll('.necfg-switch[data-necat-key="' + key + '"]').forEach(function (sw) {
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
  });
}

/** Keep a group's master switch + "n of m on" label in sync with its members. */
function _nearEventsConfigSyncGroup(slotEl, groupKey) {
  var state = _nearEventsConfigGroupState(groupKey);
  var checked = state.all ? 'true' : (state.none ? 'false' : 'mixed');
  var master = slotEl.querySelector('.necfg-gswitch[data-neg-key="' + groupKey + '"]');
  if (master) master.setAttribute('aria-checked', checked);
  var countEl = slotEl.querySelector('[data-neg-count="' + groupKey + '"]');
  if (countEl) {
    countEl.textContent = _nearEventsConfigT('widget.celestialOutlook.config.groupCount', '{n} of {m} on')
      .replace('{n}', state.on).replace('{m}', state.total);
  }
}

/**
 * Refresh the surface(s) a switch just changed: the panel re-filters always
 * (it reads cel_visibility_v1), the widget card only when a widget key or a
 * group master moved.
 */
function _necfgAfterChange(slotEl, widgetChanged) {
  _nearEventsConfigFlashSave(slotEl);
  if (widgetChanged && typeof window !== 'undefined' && typeof window.globalRegenerateCelestialOutlook === 'function') {
    try { window.globalRegenerateCelestialOutlook(); } catch (_) {}
  }
  try { if (typeof window !== 'undefined' && typeof window._celApplyFilters === 'function') window._celApplyFilters(); } catch (_) {}
}

function _necfgWarnAtLeastOne() {
  if (typeof globalShowToast === 'function') {
    globalShowToast(_nearEventsConfigT('widget.celestialOutlook.config.atLeastOne', 'At least one Celestial Outlook category must remain enabled.'), 'error');
  }
}

function _necfgBindGroupMaster(slotEl, master) {
  master.addEventListener('click', function () {
    var groupKey = master.getAttribute('data-neg-key');
    var keys = _nearEventsConfigGroupKeys(groupKey);
    var state = _nearEventsConfigGroupState(groupKey);
    var desired = !state.all; // mixed or all-on → turn off; all-off → turn on
    if (!desired && _nearEventsConfigTotalOn() - state.on <= 0) {
      _necfgWarnAtLeastOne();
      return;
    }
    for (var i = 0; i < keys.length; i++) {
      _necfgSetCategory(_necfgCategoryByKey(keys[i]), desired);
      _necfgPaintCategory(slotEl, keys[i], desired);
    }
    // The panel-only rows merged into this group answer to the same master.
    var merged = _necfgMergedVisGroups(groupKey);
    for (var g = 0; g < merged.length; g++) {
      for (var mi = 0; mi < merged[g].items.length; mi++) {
        var visId = merged[g].items[mi].id;
        _necfgVisSetHidden(visId, !desired);
        slotEl.querySelectorAll('.necfg-switch[data-nevis-key="' + visId + '"]').forEach(function (sw) {
          sw.setAttribute('aria-checked', desired ? 'true' : 'false');
        });
      }
    }
    _nearEventsConfigSyncGroup(slotEl, groupKey);
    _necfgAfterChange(slotEl, true);
  });
}

function _necfgBindExpand(slotEl, toggle) {
  toggle.addEventListener('click', function () {
    var groupKey = toggle.getAttribute('data-neg-expand');
    var items = slotEl.querySelector('#necfg-items-' + groupKey);
    if (!items) return;
    var expanded = toggle.getAttribute('aria-expanded') === 'true';
    items.hidden = expanded;
    toggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
    var label = _nearEventsConfigT(expanded ? 'widget.celestialOutlook.config.showCats' : 'widget.celestialOutlook.config.hideCats',
      expanded ? 'Show categories' : 'Hide categories');
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('title', label);
    toggle.classList.toggle('is-open', !expanded);
  });
}

/** Shared concepts (widgetKey) and panel-only rows (visKey) share one handler. */
function _necfgBindRowSwitch(slotEl, sw) {
  sw.addEventListener('click', function () {
    if (sw.disabled) return;
    var widgetKey = sw.getAttribute('data-necat-key');
    var visKey = sw.getAttribute('data-nevis-key');
    var desired = sw.getAttribute('aria-checked') !== 'true';

    if (widgetKey) {
      var cat = _necfgCategoryByKey(widgetKey);
      if (!cat) return;
      if (!desired && _nearEventsConfigTotalOn() <= 1) {
        _necfgWarnAtLeastOne();
        return;
      }
      _necfgSetCategory(cat, desired);
      _necfgPaintCategory(slotEl, widgetKey, desired);
      _nearEventsConfigSyncGroup(slotEl, cat.group);
      _necfgAfterChange(slotEl, true);
      return;
    }

    if (!visKey) return;
    _necfgVisSetHidden(visKey, !desired);
    sw.setAttribute('aria-checked', desired ? 'true' : 'false');
    // A parent switch owns its children: disabling it greys them out, enabling
    // it restores whatever each child's own flag says.
    slotEl.querySelectorAll('.necfg-switch[data-nevis-parent="' + visKey + '"]').forEach(function (child) {
      child.disabled = !desired;
      child.setAttribute('aria-checked', desired && !_necfgVisIsHidden(child.getAttribute('data-nevis-key')) ? 'true' : 'false');
    });
    _necfgAfterChange(slotEl, false);
  });
}

function nearEventsConfigPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _nearEventsConfigBuildBodyHtml();
  slotEl.querySelectorAll('.necfg-gswitch').forEach(function (master) { _necfgBindGroupMaster(slotEl, master); });
  slotEl.querySelectorAll('.necfg-gexpand').forEach(function (toggle) { _necfgBindExpand(slotEl, toggle); });
  slotEl.querySelectorAll('.necfg-switch[data-necat-key], .necfg-switch[data-nevis-key]').forEach(function (sw) {
    _necfgBindRowSwitch(slotEl, sw);
  });
}

// Show a "Saving…" → "Saved ✓" badge inside the panel after each toggle.
// Mirrors the Inspiration config panel (and the Preferences auto-save chip)
// but is self-contained in the inspector slot.
function _nearEventsConfigFlashSave(scope) {
  var badge = scope && scope.querySelector ? scope.querySelector('[data-cfg-save-badge]') : null;
  if (!badge) return;
  if (badge._cfgSaveTimer) { clearTimeout(badge._cfgSaveTimer); badge._cfgSaveTimer = null; }
  badge.hidden = false;
  badge.setAttribute('data-state', 'saving');
  badge.textContent = 'Saving…';
  badge._cfgSaveTimer = setTimeout(function () {
    badge.setAttribute('data-state', 'saved');
    badge.textContent = 'Saved';
    badge._cfgSaveTimer = setTimeout(function () { badge.hidden = true; }, 1400);
  }, 250);
}

function nearEventsConfigPanelUnmount() { /* no-op */ }
function nearEventsConfigPanelRefresh(slotEl) { nearEventsConfigPanelMount(slotEl); }

var CelestialOutlookConfigPanel = {
  mount: nearEventsConfigPanelMount,
  unmount: nearEventsConfigPanelUnmount,
  refresh: nearEventsConfigPanelRefresh,
  getContent: function () { return _nearEventsConfigBuildBodyHtml(); }
};

if (typeof window !== 'undefined') {
  window.CelestialOutlookConfigPanel = CelestialOutlookConfigPanel;
}
