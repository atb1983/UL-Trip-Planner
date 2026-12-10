/**
 * CelestialOutlookConfigPanel — inspector-slot config for the Celestial Outlook widget.
 * =================================================================================
 *
 * The Celestial Outlook widget shows celestial events (sunrise/sunset, golden hour,
 * full & new moon, meteor showers, eclipses, planets, NEOs, seasonal markers,
 * Starlink passes / re-entries).
 *
 * Grouped options (user request, 2026-09): nine flat toggles was too many, so
 * the categories are grouped into three master switches — **Major Solar System**
 * (which is what puts the Sun and the Moon in the group), **Events & Watches**
 * and **Satellites** — with the individual categories available inside each
 * group's disclosure. The master switch writes the SAME `ne_cat_<key>`
 * localStorage keys the dashboard widget reads, so there is no persistence
 * contract change and no second adapter.
 *
 * Note there is deliberately no "Deep sky" group: the Celestial Outlook card does not
 * render deep-sky objects (that is the Celestial Outlook / Visible Tonight
 * surface), so offering a deep-sky toggle here would be a dead option.
 *
 * After each change the panel calls `window.globalRegenerateCelestialOutlook()`
 * (defined in CelestialOutlookWidget.mjs) so the card re-renders immediately.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

var CELESTIAL_OUTLOOK_CONFIG_PANEL_ID = 'celestial-outlook-config';

/**
 * Canonical category metadata. `group` maps each category to its master switch.
 * Order here is the render order inside a group.
 */
var _NEAR_EVENTS_CATEGORIES = [
  { key: 'sun',     group: 'major',      titleKey: 'widget.celestialOutlook.cat.sun',     title: 'Sunrise & Sunset',   icon: '🌅', descKey: 'widget.celestialOutlook.cat.sunDesc',     desc: 'Daily sun rise/set times.' },
  { key: 'golden',  group: 'major',      titleKey: 'widget.celestialOutlook.cat.golden',  title: 'Golden Hour',        icon: '🌇', descKey: 'widget.celestialOutlook.cat.goldenDesc',  desc: 'Best light windows around dawn and dusk.' },
  { key: 'moon',    group: 'major',      titleKey: 'widget.celestialOutlook.cat.moon',    title: 'Full & New Moon',    icon: '🌕', descKey: 'widget.celestialOutlook.cat.moonDesc',    desc: 'Full and new moon phases in the week ahead.' },
  { key: 'planet',  group: 'major',      titleKey: 'widget.celestialOutlook.cat.planet',  title: 'Planets',            icon: '🪐', descKey: 'widget.celestialOutlook.cat.planetDesc',  desc: 'Planet positions and visibility.' },
  { key: 'meteor',  group: 'events',     titleKey: 'widget.celestialOutlook.cat.meteor',  title: 'Meteor Showers',     icon: '🌠', descKey: 'widget.celestialOutlook.cat.meteorDesc',  desc: 'Peak meteor shower activity.' },
  { key: 'eclipse', group: 'events',     titleKey: 'widget.celestialOutlook.cat.eclipse', title: 'Eclipses',           icon: '🌑', descKey: 'widget.celestialOutlook.cat.eclipseDesc', desc: 'Solar and lunar eclipses.' },
  { key: 'neo',     group: 'events',     titleKey: 'widget.celestialOutlook.cat.neo',     title: 'NEO Approaches',     icon: '☄️', descKey: 'widget.celestialOutlook.cat.neoDesc',     desc: 'Near-Earth object flybys.' },
  { key: 'season',  group: 'events',     titleKey: 'widget.celestialOutlook.cat.season',  title: 'Seasons & Solstices', icon: '🍂', descKey: 'widget.celestialOutlook.cat.seasonDesc', desc: 'Equinoxes, solstices and seasonal markers.' },
  { key: 'satellite', group: 'satellites', titleKey: 'widget.celestialOutlook.cat.satellite', title: 'Starlink passes & re-entries', icon: '🛰️', descKey: 'widget.celestialOutlook.cat.satelliteDesc', desc: 'Starlink passes and re-entry fireballs for your location.' }
];

/**
 * The master switches. Keys are the `ne_cat_*` category keys each group owns —
 * a group toggle turns all of them on or off at once.
 */
var _NEAR_EVENTS_GROUPS = [
  { key: 'major',      icon: '🪐', titleKey: 'widget.celestialOutlook.config.group.major',      title: 'Major Solar System', descKey: 'widget.celestialOutlook.config.group.majorDesc',      desc: 'The Sun, the Moon, the golden hours and the planets.' },
  { key: 'events',     icon: '🌠', titleKey: 'widget.celestialOutlook.config.group.events',     title: 'Events & Watches',   descKey: 'widget.celestialOutlook.config.group.eventsDesc',     desc: 'Meteor showers, eclipses, near-Earth objects and seasonal markers.' },
  { key: 'satellites', icon: '🛰️', titleKey: 'widget.celestialOutlook.config.group.satellites', title: 'Satellites',         descKey: 'widget.celestialOutlook.config.group.satellitesDesc', desc: 'Starlink passes and re-entry fireballs.' }
];

function _necfgSvg(key) {
  var icons = {
    sun: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M12 2.5v2.2M12 19.3v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6"></path></svg>',
    golden: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v2"></path><path d="M7 7l1.4 1.4"></path><path d="M3 13h2"></path><path d="M19 13h2"></path><path d="M15.6 8.4 17 7"></path><path d="M6 18h12"></path><path d="M8 18a4 4 0 1 1 8 0"></path></svg>',
    moon: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"></path></svg>',
    planet: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M3.5 14.5c2.2 2 6 2.6 9.8 1.4 3.8-1.2 6.6-3.8 7.2-6.4-2.2-2-6-2.6-9.8-1.4-3.8 1.2-6.6 3.8-7.2 6.4Z"></path></svg>',
    meteor: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3c.6 4.6 3 7 7.6 7.6C15 11.2 12.6 13.6 12 18.2 11.4 13.6 9 11.2 4.4 10.6 9 10 11.4 7.6 12 3Z"></path><path d="M5 19l3-3"></path></svg>',
    eclipse: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="10" cy="12" r="5"></circle><path d="M14 7.5A5 5 0 0 1 14 16.5"></path></svg>',
    neo: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="2.5"></circle><path d="M3 12c2.5-3.5 6-5.5 9-5.5s6.5 2 9 5.5c-2.5 3.5-6 5.5-9 5.5S5.5 15.5 3 12Z"></path></svg>',
    season: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2v4"></path><path d="M12 18v4"></path><path d="m4.9 4.9 2.8 2.8"></path><path d="m16.3 16.3 2.8 2.8"></path><path d="M2 12h4"></path><path d="M18 12h4"></path><path d="m4.9 19.1 2.8-2.8"></path><path d="m16.3 7.7 2.8-2.8"></path><circle cx="12" cy="12" r="3"></circle></svg>',
    satellite: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 17 17 7"></path><path d="M14 6l4 4"></path><path d="M6 14l4 4"></path><path d="m3 11 2-2 2 2-2 2Z"></path><path d="m17 13 2-2 2 2-2 2Z"></path></svg>',
    major: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M3.5 14.5c2.2 2 6 2.6 9.8 1.4 3.8-1.2 6.6-3.8 7.2-6.4-2.2-2-6-2.6-9.8-1.4-3.8 1.2-6.6 3.8-7.2 6.4Z"></path></svg>',
    events: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3c.6 4.6 3 7 7.6 7.6C15 11.2 12.6 13.6 12 18.2 11.4 13.6 9 11.2 4.4 10.6 9 10 11.4 7.6 12 3Z"></path><path d="M18.5 16.5v3"></path><path d="M17 18h3"></path></svg>',
    satellites: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 17 17 7"></path><path d="M14 6l4 4"></path><path d="M6 14l4 4"></path><path d="m3 11 2-2 2 2-2 2Z"></path><path d="m17 13 2-2 2 2-2 2Z"></path></svg>',
    sunrise: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2v4"></path><path d="m8 6 4-4 4 4"></path><path d="M4 18h16"></path><path d="M6 18a6 6 0 0 1 12 0"></path></svg>',
    sunset: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 10V6"></path><path d="m8 8 4 4 4-4"></path><path d="M4 18h16"></path><path d="M6 18a6 6 0 0 1 12 0"></path></svg>',
    star: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l2.1 6.5H21l-5.2 3.8 2 6.2L12 15.8 6.2 19.5l2-6.2L3 9.5h6.9L12 3z"></path></svg>',
    galaxy: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3c4.5 0 8.2 3.3 8.2 7.4 0 3-2 5.6-5.1 6.7"></path><path d="M12 21c-4.5 0-8.2-3.3-8.2-7.4 0-3 2-5.6 5.1-6.7"></path><path d="M9.2 8.6c1-.7 2.3-1.1 3.6-1.1 3.2 0 5.8 2.2 5.8 4.9"></path><path d="M14.8 15.4c-1 .7-2.3 1.1-3.6 1.1-3.2 0-5.8-2.2-5.8-4.9"></path><circle cx="12" cy="12" r="1.6"></circle></svg>',
    nebula: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7.5 17.5c-2.2 0-4-1.6-4-3.6 0-1.8 1.4-3.3 3.3-3.6.3-2.5 2.5-4.4 5.2-4.4 2.4 0 4.4 1.5 5 3.6 2.5.2 4.5 2.1 4.5 4.5 0 2.5-2.2 4.5-5 4.5H7.5z"></path></svg>',
    cluster: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="7" cy="8" r="1.4"></circle><circle cx="12" cy="6.5" r="1.4"></circle><circle cx="17" cy="8.5" r="1.4"></circle><circle cx="9" cy="13" r="1.4"></circle><circle cx="15" cy="13.5" r="1.4"></circle><circle cx="12" cy="17.5" r="1.4"></circle></svg>',
    constellation: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="6" cy="7" r="1.5"></circle><circle cx="12" cy="5" r="1.5"></circle><circle cx="18" cy="8" r="1.5"></circle><circle cx="8" cy="15" r="1.5"></circle><circle cx="16" cy="16" r="1.5"></circle><path d="M6 7l6-2 6 3-4 8-8-1z"></path></svg>',
    'milky-way': '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 12c2.5-4 6.5-6 10.5-6S20 8 20 12s-2.5 6-6.5 6S6.5 16 4 12z"></path><path d="M7 10h.01M10 8.5h.01M14 9h.01M17 11h.01M9 13.5h.01M13 14h.01M16 13h.01"></path></svg>'
  };
  return icons[key] || icons.events;
}
function _necfgTint(key) {
  var tints = {
    sun: '#f59e0b', golden: '#fb923c', moon: '#a5b4fc', planet: '#a78bfa',
    meteor: '#22d3ee', eclipse: '#fbbf24', neo: '#34d399', season: '#86efac',
    satellite: '#38bdf8', major: '#a78bfa', events: '#22d3ee', satellites: '#38bdf8',
    sunrise: '#fbbf24', sunset: '#fb7185',
    star: '#fde68a', galaxy: '#c4b5fd', nebula: '#a5b4fc', cluster: '#93c5fd',
    constellation: '#67e8f9', 'milky-way': '#e2e8f0'
  };
  return tints[key] || '#94a3b8';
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

/** Write one category flag — the ONLY persistence contract (`ne_cat_<key>`). */
function _nearEventsConfigSetOn(key, on) {
  try { localStorage.setItem('ne_cat_' + key, on ? 'true' : 'false'); } catch (_) {}
}

/** Aggregate state of a group's member categories. */
function _nearEventsConfigGroupState(groupKey) {
  var keys = _nearEventsConfigGroupKeys(groupKey);
  var on = 0;
  for (var i = 0; i < keys.length; i++) if (_nearEventsConfigIsOn(keys[i])) on++;
  return { on: on, total: keys.length, all: keys.length > 0 && on === keys.length, none: on === 0 };
}

/** How many categories are enabled across every group. */
function _nearEventsConfigTotalOn() {
  var on = 0;
  for (var i = 0; i < _NEAR_EVENTS_CATEGORIES.length; i++) {
    if (_nearEventsConfigIsOn(_NEAR_EVENTS_CATEGORIES[i].key)) on++;
  }
  return on;
}

var CEL_VIS_KEY = 'cel_visibility_v1';
function _necfgVisLoad() {
  try { var raw = window.localStorage && window.localStorage.getItem(CEL_VIS_KEY); var arr = raw ? JSON.parse(raw) : []; return Array.isArray(arr) ? arr : []; } catch (_) { return []; }
}
function _necfgVisSave(arr) { try { if (window.localStorage) window.localStorage.setItem(CEL_VIS_KEY, JSON.stringify(arr || [])); } catch (_) {} }
function _necfgVisHiddenSet() { var arr = _necfgVisLoad(); var set = {}; for (var i=0;i<arr.length;i++) set[String(arr[i])] = true; return set; }
function _necfgVisIsHidden(id) { return !!_necfgVisHiddenSet()[String(id || '')]; }
function _necfgVisSetHidden(id, hidden) {
  var arr = _necfgVisLoad(); var next = []; var key = String(id||'');
  for (var i=0;i<arr.length;i++) if (String(arr[i]) !== key) next.push(String(arr[i]));
  if (hidden) next.push(key);
  _necfgVisSave(next);
}

var _NECFG_PANEL_VIS_GROUPS = [
  { key:'visible-objects', title:'Visible tonight objects', desc:'Objects shown in Visible Tonight and sky lists.', items:[
    { id:'planet', key:'planet', title:'Planets' },
    { id:'star', key:'star', title:'Stars' },
    { id:'galaxy', key:'galaxy', title:'Galaxies' },
    { id:'nebula', key:'nebula', title:'Nebulae' },
    { id:'cluster', key:'cluster', title:'Clusters' },
    { id:'constellation', key:'constellation', title:'Constellations' },
    { id:'milky-way', key:'milky-way', title:'Milky Way' }
  ]},
  { key:'tracked-sats', title:'Tracked satellites', desc:'Select which tracked objects appear in Celestial Outlook.', items:[
    { id:'tracked-satellite', key:'satellite', title:'All tracked satellites', children:[
      { id:'tracked-sat:25544', title:'ISS', desc:'NORAD 25544' },
      { id:'tracked-sat:48274', title:'CSS (Tianhe)', desc:'NORAD 48274' },
      { id:'tracked-sat:20580', title:'HST (Hubble)', desc:'NORAD 20580' },
      { id:'tracked-sat:53807', title:'BlueWalker 3', desc:'NORAD 53807' },
      { id:'tracked-sat:59588', title:'ACS 3', desc:'NORAD 59588' }
    ]}
  ]}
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
  var html = '<div class="necfg-best-times">' +
    '<div class="necfg-best-title">' + _nearEventsConfigT('widget.celestialOutlook.config.bestTimes', 'Best viewing times today') + '</div>' +
    '<div class="necfg-best-grid">';
  if (bt.morningGolden) {
    html += '<div class="necfg-best-item">' +
      _necfgIcon('golden', 'necfg-best-ico') +
      '<div class="necfg-best-copy"><span class="necfg-best-label">' + _nearEventsConfigT('widget.celestialOutlook.config.morningGolden', 'Morning golden hour') + '</span>' +
      '<span class="necfg-best-time">' + _nearEventsConfigFormatTime(bt.morningGolden) + ' – ' + _nearEventsConfigFormatTime(bt.sunrise) + '</span></div>' +
    '</div>';
  }
  if (bt.sunrise) {
    html += '<div class="necfg-best-item">' +
      _necfgIcon('sunrise', 'necfg-best-ico') +
      '<div class="necfg-best-copy"><span class="necfg-best-label">' + _nearEventsConfigT('widget.celestialOutlook.config.sunrise', 'Sunrise') + '</span>' +
      '<span class="necfg-best-time">' + _nearEventsConfigFormatTime(bt.sunrise) + '</span></div>' +
    '</div>';
  }
  if (bt.sunset) {
    html += '<div class="necfg-best-item">' +
      _necfgIcon('sunset', 'necfg-best-ico') +
      '<div class="necfg-best-copy"><span class="necfg-best-label">' + _nearEventsConfigT('widget.celestialOutlook.config.sunset', 'Sunset') + '</span>' +
      '<span class="necfg-best-time">' + _nearEventsConfigFormatTime(bt.sunset) + '</span></div>' +
    '</div>';
  }
  if (bt.eveningGolden) {
    html += '<div class="necfg-best-item">' +
      _necfgIcon('golden', 'necfg-best-ico') +
      '<div class="necfg-best-copy"><span class="necfg-best-label">' + _nearEventsConfigT('widget.celestialOutlook.config.eveningGolden', 'Evening golden hour') + '</span>' +
      '<span class="necfg-best-time">' + _nearEventsConfigFormatTime(bt.sunset) + ' – ' + _nearEventsConfigFormatTime(bt.eveningGolden) + '</span></div>' +
    '</div>';
  }
  html += '</div></div>';
  return html;
}

function _nearEventsConfigCategoryRow(item) {
  var on = _nearEventsConfigIsOn(item.key);
  var title = _nearEventsConfigT(item.titleKey, item.title);
  var desc = _nearEventsConfigT(item.descKey, item.desc);
  return ''
    + '<div class="necfg-row necfg-row--cat">'
    +   '<button type="button" role="switch" class="pref-switch necfg-switch" data-necat-key="' + item.key + '" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + _nearEventsConfigT('widget.celestialOutlook.config.toggleOne', 'Toggle {name}').replace('{name}', title) + '"></button>'
    +   _necfgIcon(item.key, 'necfg-row-ico')
    +   '<div class="necfg-body">'
    +     '<div class="necfg-title">' + title + '</div>'
    +     '<div class="necfg-desc">' + desc + '</div>'
    +   '</div>'
    + '</div>';
}

function _nearEventsConfigGroupHtml(group) {
  var keys = _nearEventsConfigGroupKeys(group.key);
  var state = _nearEventsConfigGroupState(group.key);
  var checked = state.all ? 'true' : (state.none ? 'false' : 'mixed');
  var countLabel = _nearEventsConfigT('widget.celestialOutlook.config.groupCount', '{n} of {m} on')
    .replace('{n}', state.on).replace('{m}', state.total);
  var rows = '';
  for (var i = 0; i < _NEAR_EVENTS_CATEGORIES.length; i++) {
    var item = _NEAR_EVENTS_CATEGORIES[i];
    if (item.group !== group.key) continue;
    rows += _nearEventsConfigCategoryRow(item);
  }
  return ''
    + '<section class="necfg-group" data-neg-key="' + group.key + '">'
    +   '<div class="necfg-row necfg-ghead">'
    +     '<button type="button" role="switch" class="pref-switch necfg-gswitch" data-neg-key="' + group.key + '"'
    +       ' aria-checked="' + checked + '"'
    +       ' aria-label="' + _nearEventsConfigT('widget.celestialOutlook.config.toggleGroup', 'Toggle all {group} events').replace('{group}', group.title) + '"></button>'
    +     _necfgIcon(group.key, 'necfg-row-ico necfg-row-ico--group')
    +     '<div class="necfg-body">'
    +       '<div class="necfg-title-row"><span class="necfg-title">' + _nearEventsConfigT(group.titleKey, group.title) + '</span><span class="necfg-gsub" data-neg-count="' + group.key + '">' + countLabel + '</span></div>'
    +       '<div class="necfg-desc">' + _nearEventsConfigT(group.descKey, group.desc) + '</div>'
    +     '</div>'
    +     '<button type="button" class="necfg-gexpand" data-neg-expand="' + group.key + '"'
    +       ' aria-expanded="false" aria-controls="necfg-items-' + group.key + '"'
    +       ' aria-label="' + _nearEventsConfigT('widget.celestialOutlook.config.showCats', 'Show categories') + '"'
    +       ' title="' + _nearEventsConfigT('widget.celestialOutlook.config.showCats', 'Show categories') + '">'
    +       '<svg class="ul-ico-svg necfg-chevron" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"></path></svg>'
    +     '</button>'
    +   '</div>'
    +   '<div class="necfg-group-items" id="necfg-items-' + group.key + '" hidden>' + rows + '</div>'
    + '</section>';
}

function _necfgVisRow(item) {
  var on = !_necfgVisIsHidden(item.id);
  var title = item.title;
  var desc = item.desc || '';
  var iconKey = item.key || item.id;
  var html = ''
    + '<div class="necfg-row necfg-row--cat">'
    +   '<button type="button" role="switch" class="pref-switch necfg-switch necfg-vis-switch" data-nevis-key="' + item.id + '" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + title + '"></button>'
    +   _necfgIcon(iconKey, 'necfg-row-ico')
    +   '<div class="necfg-body">'
    +     '<div class="necfg-title">' + title + '</div>'
    +     (desc ? '<div class="necfg-desc">' + desc + '</div>' : '')
    +   '</div>'
    + '</div>';
  if (item.children && item.children.length) {
    html += '<div class="necfg-vis-children">';
    for (var i=0;i<item.children.length;i++) {
      var ch = item.children[i];
      var chOn = !_necfgVisIsHidden(ch.id);
      html += '<div class="necfg-row necfg-row--cat necfg-row--child">'
        + '<button type="button" role="switch" class="pref-switch necfg-switch necfg-vis-switch" data-nevis-key="' + ch.id + '" data-nevis-parent="' + item.id + '" aria-checked="' + (chOn ? 'true' : 'false') + '" aria-label="' + ch.title + '"' + (!on ? ' disabled' : '') + '></button>'
        + '<div class="necfg-body"><div class="necfg-title">' + ch.title + '</div>' + (ch.desc ? '<div class="necfg-desc">' + ch.desc + '</div>' : '') + '</div>'
        + '</div>';
    }
    html += '</div>';
  }
  return html;
}

function _necfgVisGroupHtml(group) {
  var rows = '';
  for (var i=0;i<group.items.length;i++) rows += _necfgVisRow(group.items[i]);
  var iconKey = group.key === 'tracked-sats' ? 'satellites' : 'planet';
  return ''
    + '<section class="necfg-group" data-neg-key="' + group.key + '">'
    +   '<div class="necfg-row necfg-ghead">'
    +     _necfgIcon(iconKey, 'necfg-row-ico necfg-row-ico--group')
    +     '<div class="necfg-body">'
    +       '<div class="necfg-title-row"><span class="necfg-title">' + group.title + '</span></div>'
    +       '<div class="necfg-desc">' + group.desc + '</div>'
    +     '</div>'
    +     '<button type="button" class="necfg-gexpand" data-neg-expand="' + group.key + '"'
    +       ' aria-expanded="false" aria-controls="necfg-items-' + group.key + '"'
    +       ' aria-label="' + _nearEventsConfigT('widget.celestialOutlook.config.showCats', 'Show categories') + '"'
    +       ' title="' + _nearEventsConfigT('widget.celestialOutlook.config.showCats', 'Show categories') + '">'
    +       '<svg class="ul-ico-svg necfg-chevron" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"></path></svg>'
    +     '</button>'
    +   '</div>'
    +   '<div class="necfg-group-items" id="necfg-items-' + group.key + '" hidden>' + rows + '</div>'
    + '</section>';
}

function _nearEventsConfigBuildBodyHtml() {
  var groups = _NEAR_EVENTS_GROUPS.map(_nearEventsConfigGroupHtml).join('');
  var visGroups = _NECFG_PANEL_VIS_GROUPS.map(_necfgVisGroupHtml).join('');

  return ''
    + '<div class="necfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="necfg-intro">' + _nearEventsConfigT('widget.celestialOutlook.config.intro', 'Choose what appears in Celestial Outlook and related sky views. Switch groups on or off, or expand a group to fine-tune items. Changes apply immediately.') + '</div>'
    +   _nearEventsConfigBuildBestTimesHtml()
    +   groups
    +   visGroups
    + '</div>';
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

function nearEventsConfigPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _nearEventsConfigBuildBodyHtml();

  function regenerate() {
    if (typeof window.globalRegenerateCelestialOutlook === 'function') {
      try { window.globalRegenerateCelestialOutlook(); } catch (_) {}
    }
  }

  // ── Group master switches: turn every member category on / off at once ──
  slotEl.querySelectorAll('.necfg-gswitch').forEach(function (master) {
    master.addEventListener('click', function () {
      var groupKey = master.getAttribute('data-neg-key');
      var keys = _nearEventsConfigGroupKeys(groupKey);
      var state = _nearEventsConfigGroupState(groupKey);
      var desired = !state.all; // mixed or all-on → turn off; all-off → turn on
      if (!desired) {
        var keeps = _nearEventsConfigTotalOn() - state.on;
        if (keeps === 0) {
          if (typeof globalShowToast === 'function') {
            globalShowToast(_nearEventsConfigT('widget.celestialOutlook.config.atLeastOne', 'At least one Celestial Outlook category must remain enabled.'), 'error');
          }
          return;
        }
      }
      for (var i = 0; i < keys.length; i++) _nearEventsConfigSetOn(keys[i], desired);
      var rows = slotEl.querySelectorAll('.necfg-switch[data-necat-key]');
      for (var r = 0; r < rows.length; r++) {
        var k = rows[r].getAttribute('data-necat-key');
        if (keys.indexOf(k) !== -1) rows[r].setAttribute('aria-checked', desired ? 'true' : 'false');
      }
      _nearEventsConfigSyncGroup(slotEl, groupKey);
      _nearEventsConfigFlashSave(slotEl);
      regenerate();
    });
  });

  // ── Group disclosures: reveal the individual categories on demand ──
  slotEl.querySelectorAll('.necfg-gexpand').forEach(function (toggle) {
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
  });

  slotEl.querySelectorAll('.necfg-switch[data-necat-key]').forEach(function (cb) {
    cb.addEventListener('click', function () {
      var key = cb.getAttribute('data-necat-key');
      var wasOn = cb.getAttribute('aria-checked') === 'true';
      var desired = !wasOn;
      if (!desired && _nearEventsConfigTotalOn() <= 1) {
        if (typeof globalShowToast === 'function') {
          globalShowToast(_nearEventsConfigT('widget.celestialOutlook.config.atLeastOne', 'At least one Celestial Outlook category must remain enabled.'), 'error');
        }
        return;
      }
      cb.setAttribute('aria-checked', desired ? 'true' : 'false');
      _nearEventsConfigSetOn(key, desired);
      // Keep the owning group's master switch + count label honest.
      var owner = null;
      for (var gi = 0; gi < _NEAR_EVENTS_GROUPS.length; gi++) {
        if (_nearEventsConfigGroupKeys(_NEAR_EVENTS_GROUPS[gi].key).indexOf(key) !== -1) {
          owner = _NEAR_EVENTS_GROUPS[gi].key;
          break;
        }
      }
      if (owner) _nearEventsConfigSyncGroup(slotEl, owner);
      _nearEventsConfigFlashSave(slotEl);
      regenerate();
    });
  });

  // Panel-visibility toggles (cel_visibility_v1) used by Celestial Outlook panel.
  slotEl.querySelectorAll('.necfg-vis-switch[data-nevis-key]').forEach(function (cb) {
    cb.addEventListener('click', function () {
      if (cb.disabled) return;
      var key = cb.getAttribute('data-nevis-key');
      var wasOn = cb.getAttribute('aria-checked') === 'true';
      var desired = !wasOn;
      cb.setAttribute('aria-checked', desired ? 'true' : 'false');
      _necfgVisSetHidden(key, !desired);
      var parent = cb.getAttribute('data-nevis-parent');
      if (!parent) {
        slotEl.querySelectorAll('.necfg-vis-switch[data-nevis-parent="' + key + '"]').forEach(function (child) {
          child.disabled = !desired;
          if (!desired) child.setAttribute('aria-checked', 'false');
          else child.setAttribute('aria-checked', _necfgVisIsHidden(child.getAttribute('data-nevis-key')) ? 'false' : 'true');
        });
      }
      _nearEventsConfigFlashSave(slotEl);
      try { if (typeof window._celApplyFilters === 'function') window._celApplyFilters(); } catch (_) {}
    });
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
