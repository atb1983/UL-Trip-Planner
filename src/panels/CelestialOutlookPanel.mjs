/**
 * CelestialOutlookPanel — P5.3 / P.1 PR-N — inspector-slot adapter for Celestial Outlook.
 * ==========================================================================================
 *
 * Renders the upcoming astronomical-events timeline into the inspector slot,
 * mirroring the dashboard mockup's #sheet-celestial:
 *   - Condensed: mini-stats (Events / Days to next / Meteor showers) + a
 *     "Next up" list of the 3 nearest events with type-emoji avatars.
 *   - Full: header + type-filter chips + a full event timeline (date, name,
 *     description), plus a "Tonight's sky" sun-times block when available.
 *
 * Data sources (client-side, canonical):
 *   1. window.lastApiResult.weather.astroEvents — the event array returned
 *      free by getForecast (same source FloatingNearestAstroWidget +
 *      CelestialOutlookPanel.html read). Shape: { name, date, type, zhr,
 *      dist, link }.
 *   2. window.AstroSkyPayload — the computed sky payload (sunrise/sunset,
 *      golden + blue hour windows and durations, day length, moon phase and
 *      illumination, twilight crossings, conditions). It arrives on the
 *      getAstroEventsData RPC and is owned by src/services/AstroSkyPayload.mjs.
 *      Do NOT reach for window.AstroEventsService: AstroEventsService imports
 *      Node `child_process` and the bare specifier `astronomy-engine`, so it
 *      cannot load in a browser and that global can never exist.
 *
 * P.1: Removed auto-call to globalChangeStep('astro-events') (opens in the
 * permanently hidden #setup-view). Content now renders in the inspector slot.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var CELESTIAL_PANEL_ID = 'celestial';

// PR-R1.7: view preferences migrate onto the versioned TripDialedStorage
// namespace (js/trip-dialed-storage.mjs). Falls back to the legacy flat
// keys while the adapter is unavailable, and retires the flat key on the
// next write via migrate.
// PR-N bugfix: these .mjs panels bundle into ONE <script type="module">,
// which runs in strict mode. Function declarations inside an if-block are
// BLOCK-scoped in strict mode, so the previous `if (typeof _tdsGet ===
// 'undefined') { function _tdsGet... function _tdsSet... }` guard never
// made _tdsGet/_tdsSet visible at module scope → "_tdsSet is not defined"
// ReferenceError when a user changed the view prefs (celestial/history
// group/range toggles). var-assigned function expressions hoist to module
// scope; the typeof guard still lets the first panel define the pair and
// later panels (same concatenated module) reuse them.
var _tdsGet = (typeof _tdsGet === 'undefined')
  ? function (key, fallback) {
      try {
        if (window.TripDialedStorage && typeof window.TripDialedStorage.get === 'function') {
          var v = window.TripDialedStorage.get(key);
          return v === undefined ? fallback : v;
        }
        return window.localStorage.getItem(key) || fallback;
      } catch (_) { return fallback; }
    }
  : _tdsGet;
var _tdsSet = (typeof _tdsSet === 'undefined')
  ? function (key, value) {
      try {
        if (window.TripDialedStorage && typeof window.TripDialedStorage.set === 'function') {
          window.TripDialedStorage.set(key, value, { migrate: true });
        } else {
          window.localStorage.setItem(key, String(value));
        }
      } catch (_) {}
    }
  : _tdsSet;

function _escCele(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// stop() returned by the canonical SetLocation subpanel opener. Declared at
// module scope (mirrors LunarForecastPanel/FavouritesPanel/DiscoveryPanel) so
// an open picker is cleaned up on panel unmount and re-mount.
var _setlocStop = null;

/** Range options for the celestial events timeline. */
var _DAYS_AHEAD_OPTIONS = [
  { label: '1 Month', days: 30 },
  { label: '3 Months', days: 90 },
  { label: '6 Months', days: 180 }
];

/** Read the user's preferred range (default 30 days for a simpler first view). */
function _getCelRange() {
  try {
    var val = parseInt(String(_tdsGet('cel_range_days', 30)), 10);
    if (val > 0) return val;
  } catch (_) {}
  return 30;
}

/** Persist the user's preferred range and return the new value. */
function _setCelRange(days) {
  _tdsSet('cel_range_days', String(days));
  return days;
}

/** Read the user's preferred view mode (default 'cards'). */
function _getCelView() {
  try {
    var val = _tdsGet('cel_view_mode');
    if (val === 'cards' || val === 'flow' || val === 'grid' || val === 'table') return val === 'flow' ? 'cards' : val;
  } catch (_) {}
  return 'cards';
}

/** Persist the user's preferred view mode ('cards' | 'grid' | 'table'). */
function _setCelView(mode) {
  _tdsSet('cel_view_mode', mode);
}

/** Read the user's preferred grouping mode (default 'none' for a simpler first view). */
function _getCelGroupMode() {
  try {
    var val = _tdsGet('cel_group_mode');
    if (val === 'month' || val === 'type' || val === 'none') return val;
  } catch (_) {}
  return 'none';
}

/** Persist the user's preferred grouping mode. */
function _setCelGroupMode(mode) {
  if (mode !== 'month' && mode !== 'type' && mode !== 'none') return;
  _tdsSet('cel_group_mode', mode);
}

function _celTonightContextOpen() {
  try { return window.localStorage.getItem('cel_tonight_open_v1') === '1'; } catch (_) { return false; }
}
function _celSetTonightContextOpen(open) {
  try { window.localStorage.setItem('cel_tonight_open_v1', open ? '1' : '0'); } catch (_) {}
}

// User request: switching the group-by (or range) re-mounts the panel, which
// rebuilt the category chips to "All". The active category is remembered here
// and re-applied by the fresh mount so the user's filter survives the
// re-render. null means "All" (no type restriction).
var _celActiveCats = null;

/** Map the persisted view mode to the VIEW_CYCLE index (cards=0, grid=1, table=2). */
function _celViewIdx() {
  var v = _getCelView();
  if (v === 'table') return 2;
  if (v === 'grid') return 1;
  return 0;
}

/**
 * Canonical event-type taxonomy — the single source for every type-dependent
 * surface in this panel: ordering (`typeOrder`), avatar gradient class, accent
 * color, filter chips + counts, and the default icon fallback. Add a type here
 * and it flows everywhere; never re-introduce a parallel switch/map.
 *   id        — canonical `type` value on events.
 *   icon      — default emoji (`_celIcon` keeps context-aware overrides for
 *               moon phase / eclipse kind / meteor shower / re-entry).
 *   avatar    — cel-ava-* gradient class (CSS below).
 *   accent    — flow-card stage glow / accent color.
 *   chipKey   — i18n key for the filter-chip label (plural).
 *   chipLabel — English fallback for that key.
 *   oneKey    — i18n key for the SINGULAR label used by the detail type pill
 *               ("Galaxy", not "Galaxies").
 *   one       — English fallback for that key.
 *   chip      — 'always' renders even at 0; 'conditional' renders only with
 *               ≥1 entry (a dead 0-count chip just adds filter-row height).
 * Ordering here IS the Type-group order and the filter-chip order.
 */
var CEL_TYPES = [
  { id: 'meteor',        icon: '\uD83C\uDF20', avatar: 'cel-ava-meteor',        accent: '#f59e0b', chipKey: 'panel.celestial.meteors',        chipLabel: 'Meteors',        oneKey: 'panel.celestial.one.meteor',        one: 'Meteor shower',        chip: 'always' },
  { id: 'moon',          icon: '\uD83C\uDF19', avatar: 'cel-ava-moon',          accent: '#38bdf8', chipKey: 'panel.celestial.moon',           chipLabel: 'Moon',           oneKey: 'panel.celestial.one.moon',          one: 'Moon event',           chip: 'always' },
  { id: 'eclipse',       icon: '\uD83C\uDF11', avatar: 'cel-ava-eclipse',       accent: '#ef4444', chipKey: 'panel.celestial.eclipses',       chipLabel: 'Eclipses',       oneKey: 'panel.celestial.one.eclipse',       one: 'Eclipse',              chip: 'always' },
  { id: 'neo',           icon: '\u2604\uFE0F', avatar: 'cel-ava-neo',           accent: '#06b6d4', chipKey: 'panel.celestial.neos',           chipLabel: 'NEOs',           oneKey: 'panel.celestial.one.neo',           one: 'Near-Earth object',    chip: 'conditional' },
  { id: 'sun',           icon: '\u2600\uFE0F', avatar: 'cel-ava-sun',           accent: '#fbbf24', chipKey: 'panel.celestial.type.sun',       chipLabel: 'Sun',            oneKey: 'panel.celestial.one.sun',           one: 'Sun',                  chip: 'conditional' },
  { id: 'planet',        icon: '\uD83E\uDE90', avatar: 'cel-ava-planet',        accent: '#a78bfa', chipKey: 'panel.celestial.planets',        chipLabel: 'Planets',        oneKey: 'panel.celestial.one.planet',        one: 'Planet',               chip: 'always' },
  { id: 'constellation', icon: '\u2728', avatar: 'cel-ava-constellation', accent: '#10b981', chipKey: 'panel.celestial.constellations', chipLabel: 'Constellations', oneKey: 'panel.celestial.one.constellation', one: 'Constellation',        chip: 'always' },
  { id: 'milky-way',     icon: '\uD83C\uDF0C', avatar: 'cel-ava-milky-way',     accent: '#8b5cf6', chipKey: 'panel.celestial.milkyWay',       chipLabel: 'Milky Way',      oneKey: 'panel.celestial.one.milky-way',     one: 'Milky Way',            chip: 'always' },
  { id: 'galaxy',        icon: '\uD83C\uDF00', avatar: 'cel-ava-galaxy',        accent: '#c084fc', chipKey: 'panel.celestial.type.galaxy',    chipLabel: 'Galaxies',       oneKey: 'panel.celestial.one.galaxy',        one: 'Galaxy',               chip: 'conditional' },
  { id: 'nebula',        icon: '\uD83C\uDF2B\uFE0F', avatar: 'cel-ava-nebula',        accent: '#f472b6', chipKey: 'panel.celestial.type.nebula',    chipLabel: 'Nebulae',        oneKey: 'panel.celestial.one.nebula',        one: 'Nebula',               chip: 'conditional' },
  { id: 'cluster',       icon: '\u2728', avatar: 'cel-ava-cluster',       accent: '#34d399', chipKey: 'panel.celestial.type.cluster',   chipLabel: 'Clusters',       oneKey: 'panel.celestial.one.cluster',       one: 'Cluster',              chip: 'conditional' },
  { id: 'star',          icon: '\u2B50', avatar: 'cel-ava-star',          accent: '#facc15', chipKey: 'panel.celestial.type.star',      chipLabel: 'Stars',          oneKey: 'panel.celestial.one.star',          one: 'Star',                 chip: 'conditional' },
  // 📡 (not the satellite glyph) so a Starlink pass never wears the same icon as
  // a tracked satellite — the chips sit side by side and looked identical
  // (user request 2026-12-10).
  { id: 'satellite',     icon: '\uD83D\uDCE1', avatar: 'cel-ava-satellite',     accent: '#22d3ee', chipKey: 'panel.celestial.starlink',       chipLabel: 'Starlink',       oneKey: 'panel.celestial.one.satellite',     one: 'Starlink pass',        chip: 'conditional' },
  { id: 'tracked-satellite', icon: '\uD83D\uDEF0\uFE0F', avatar: 'cel-ava-tracked-satellite', accent: '#38bdf8', chipKey: 'panel.celestial.trackedSatellites', chipLabel: 'Tracked satellites', oneKey: 'panel.celestial.one.trackedSatellite', one: 'Tracked satellite', chip: 'conditional' }
];

/** Singular, localized label for an event type (detail pill + table cells). */
function _celTypeOne(id) {
  var meta = _celTypeMeta(id);
  return meta ? { key: meta.oneKey, fallback: meta.one } : null;
}

/** Look up a type's canonical metadata (null for unknown types). */
function _celTypeMeta(id) {
  for (var ti = 0; ti < CEL_TYPES.length; ti++) {
    if (CEL_TYPES[ti].id === id) return CEL_TYPES[ti];
  }
  return null;
}


/** Stroke SVG icon helper for Celestial Outlook UI chrome (falls back to emoji/text). */

function _celPlainLabel(text, fallback) {
  var t = String(text == null ? '' : text);
  var fb = String(fallback == null ? '' : fallback);
  // Strip leading emoji/pictographs/variation selectors/ZWJ and spaces
  t = t.replace(/^[\s\uFE0F\u200D\p{Extended_Pictographic}\p{Emoji_Presentation}]+/gu, '').trim();
  if (!t) t = fb.replace(/^[\s\uFE0F\u200D\p{Extended_Pictographic}\p{Emoji_Presentation}]+/gu, '').trim() || fb;
  return t;
}

/**
 * Is a trip live right now? One predicate for the detail footer (which CTA to
 * offer) and for _planTripFromEvent's own guard, so the two cannot disagree
 * about whether the user is already on trail.
 */
function _celInActiveTrip() {
  try {
    if (typeof window === 'undefined' || !window.globalShellMode) return false;
    var mode = (typeof window.globalShellMode.currentMode === 'function')
      ? window.globalShellMode.currentMode()
      : (window.globalShellMode._currentMode || '');
    return mode === 'deployed' || mode === 'ontrail';
  } catch (_) { return false; }
}

/** A reminder is the NotificationCenter scheduler's job, so the CTA is offered
 *  only when the notifications plugin is on AND a scheduler is present. */
function _celNotificationsReady() {
  try {
    if (typeof window === 'undefined' || !window.NotificationCenter ||
        typeof window.NotificationCenter.scheduleEvent !== 'function') return false;
    if (typeof window.globalIsPluginEnabled === 'function') {
      return window.globalIsPluginEnabled('notifications') !== false;
    }
    return !window.localStorage || window.localStorage.getItem('plugin_notifications') !== 'false';
  } catch (_) { return false; }
}

/** Calendar export writes into the surface the Calendar plugin owns, so it is
 *  offered only while that plugin is enabled (fail-open when the gate helper
 *  is not on this page — the button predates the gate). */
function _celCalendarReady() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      return window.globalIsPluginEnabled('calendar') !== false;
    }
    return true;
  } catch (_) { return true; }
}

var _CEL_SVGS = {
  star: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l2.1 6.5H21l-5.2 3.8 2 6.2L12 15.8 6.2 19.5l2-6.2L3 9.5h6.9L12 3z"></path></svg>',
  galaxy: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3c4.5 0 8.2 3.3 8.2 7.4 0 3-2 5.6-5.1 6.7"></path><path d="M12 21c-4.5 0-8.2-3.3-8.2-7.4 0-3 2-5.6 5.1-6.7"></path><path d="M9.2 8.6c1-.7 2.3-1.1 3.6-1.1 3.2 0 5.8 2.2 5.8 4.9"></path><path d="M14.8 15.4c-1 .7-2.3 1.1-3.6 1.1-3.2 0-5.8-2.2-5.8-4.9"></path><circle cx="12" cy="12" r="1.6"></circle></svg>',
  nebula: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7.5 17.5c-2.2 0-4-1.6-4-3.6 0-1.8 1.4-3.3 3.3-3.6.3-2.5 2.5-4.4 5.2-4.4 2.4 0 4.4 1.5 5 3.6 2.5.2 4.5 2.1 4.5 4.5 0 2.5-2.2 4.5-5 4.5H7.5z"></path></svg>',
  cluster: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="7" cy="8" r="1.4"></circle><circle cx="12" cy="6.5" r="1.4"></circle><circle cx="17" cy="8.5" r="1.4"></circle><circle cx="9" cy="13" r="1.4"></circle><circle cx="15" cy="13.5" r="1.4"></circle><circle cx="12" cy="17.5" r="1.4"></circle></svg>',
  constellation: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="6" cy="7" r="1.5"></circle><circle cx="12" cy="5" r="1.5"></circle><circle cx="18" cy="8" r="1.5"></circle><circle cx="8" cy="15" r="1.5"></circle><circle cx="16" cy="16" r="1.5"></circle><path d="M6 7l6-2 6 3-4 8-8-1z"></path></svg>',
  'milky-way': '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 12c2.5-4 6.5-6 10.5-6S20 8 20 12s-2.5 6-6.5 6S6.5 16 4 12z"></path><path d="M7 10h.01M10 8.5h.01M14 9h.01M17 11h.01M9 13.5h.01M13 14h.01M16 13h.01"></path></svg>'
};
function _celSvg(name, fallback) {
  var fb = fallback || '';
  // Local distinct SVGs for certain types
  if (name === 'svgCelStar') return _CEL_SVGS.star || fb;
  if (name === 'svgCelGalaxy') return _CEL_SVGS.galaxy || fb;
  if (name === 'svgCelNebula') return _CEL_SVGS.nebula || fb;
  if (name === 'svgCelCluster') return _CEL_SVGS.cluster || fb;
  if (name === 'svgCelConstellation') return _CEL_SVGS.constellation || fb;
  if (name === 'svgCelMilkyWay') return _CEL_SVGS['milky-way'] || fb;
  try {
    if (typeof window !== 'undefined' && name) {
      if (window.UL_ICONS && window.UL_ICONS[name]) return window.UL_ICONS[name];
      if (typeof window.globalIconSpan === 'function') {
        var span = window.globalIconSpan(name);
        if (span && typeof span === 'string') {
          if (span.indexOf('<svg') !== -1) return span;
          if (!/\bul-ico\b/.test(span)) return span;
        }
      }
    }
  } catch (_) {}
  return fb;
}

function _celSvgNameForType(type, event) {
  if (type === 'moon') return 'svgMoon';
  if (type === 'sun') return 'svgSun';
  if (type === 'meteor') return 'svgSparkle';
  if (type === 'eclipse') return 'svgMoon';
  if (type === 'planet') return 'svgGlobe';
  if (type === 'constellation') return 'svgCelConstellation';
  if (type === 'star') return 'svgCelStar';
  if (type === 'milky-way') return 'svgCelMilkyWay';
  if (type === 'galaxy') return 'svgCelGalaxy';
  if (type === 'nebula') return 'svgCelNebula';
  if (type === 'cluster') return 'svgCelCluster';
  if (type === 'neo') return 'svgRadio';
  if (type === 'satellite' || type === 'tracked-satellite') return (event && event.reEntry) ? 'svgAlert' : 'svgRadio';
  return 'svgTelescope';
}

function _celTypeIconSvg(type, event, fallbackEmoji) {
  return _celSvg(_celSvgNameForType(type, event), fallbackEmoji || _celIcon(type, event));
}

/** Context-aware event icon for cards, grid, table, and detail views. */
function _celIcon(type, event) {
  var text = String((event && (event.name || event.title)) || '').toLowerCase();
  if (type === 'moon') {
    if (/new moon|luna nueva/.test(text)) return '🌑';
    if (/full moon|luna llena/.test(text)) return '🌕';
    if (/first quarter|cuarto creciente/.test(text)) return '🌓';
    if (/last quarter|third quarter|cuarto menguante/.test(text)) return '🌗';
    if (/crescent|creciente/.test(text)) return '🌙';
    return '🌔';
  }
  if (type === 'eclipse') {
    if (/lunar|luna/.test(text)) return '🌑';
    if (/solar|sol/.test(text)) return '🌒';
    return '🌗';
  }
  if (type === 'meteor') {
    if (/perseid/.test(text)) return '☄️';
    if (/geminid/.test(text)) return '🌠';
    if (/leonid/.test(text)) return '✨';
    return '🌠';
  }
  if (type === 'neo') {
    if (/comet|cometa/.test(text)) return '☄️';
    if (/asteroid|asteroide/.test(text)) return '🪨';
    if (event && typeof event.dist === 'number' && event.dist < 1000000) return '⚠️';
    return '🛰️';
  }
  // Starlink passes / re-entries promoted from the cached snapshot — the only
  // context-aware override left for the promoted deep-sky/satellite types.
  if (type === 'satellite') return event && event.reEntry ? '🔥' : '📡';
  if (type === 'tracked-satellite') return event && event.reEntry ? '🔥' : '🛰️';
  if (type === 'sun' || type === 'moon' || type === 'planet') return event && event.icon ? event.icon : '🔭';
  // Everything else (milky-way, constellation, galaxy, nebula, star, cluster)
  // resolves from the canonical taxonomy.
  var meta = _celTypeMeta(type);
  return meta ? meta.icon : '🌟';
}

/** CSS class per event type for avatar tiles (canonical taxonomy lookup). */
function _celAvaCls(type) {
  var meta = _celTypeMeta(type);
  return meta ? meta.avatar : 'cel-ava-default';
}

/** Parse an event date (Date | ISO string | epoch) to a Date, or null. */
function _celDate(raw) {
  if (!raw) return null;
  try {
    var d = (raw instanceof Date) ? raw : new Date(raw);
    return isNaN(d.getTime()) ? null : d;
  } catch (_) { return null; }
}

var _CEL_MONTHS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];

/** Current UI locale ('en' | 'es') — mirrors tdGetLocale() in index-shell.html. */
function _celLocale() {
  try {
    var saved = window.localStorage.getItem('td_locale');
    if (saved === 'es' || saved === 'en') return saved;
  } catch (_) {}
  return 'en';
}

/** Localized uppercase short month name ("AGO" es / "AUG" en), via Intl. */
function _celMonthShort(d) {
  try {
    return new Intl.DateTimeFormat(_celLocale(), { month: 'short' }).format(d).toUpperCase();
  } catch (_) {
    return _CEL_MONTHS[d.getMonth()];
  }
}

/** Format a Date as a 24-hour local clock string ("20:42"). */
function _celTimeLabel(d) {
  if (!d) return '';
  var h = d.getHours();
  var m = d.getMinutes();
  return (h < 10 ? '0' + h : h) + ':' + (m < 10 ? '0' + m : m);
}

/**
 * Format a Date for compact display.
 * Returns "APR 12" when the time lands at midnight (00:00:00), otherwise
 * appends the time: "APR 12 · 20:42". Hiding the time at midnight matches
 * the common astro-API convention that an ISO date with no clock time means
 * "all-day event"; rendering a midnight clock value would be noise.
 */
function _celDateLabel(d) {
  if (!d) return '';
  var base = _celMonthShort(d) + ' ' + d.getDate() + ', ' + d.getFullYear();
  if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0) {
    return base;
  }
  return base + ' · ' + _celTimeLabel(d);
}

/**
 * Spotlight date label — ALWAYS includes the time (unlike _celDateLabel,
 * which hides midnight as an all-day convention). Midnight events render
 * "APR 12 · All day" so the user sees a time/status on every spotlight row.
 */
function _celSpotlightDateLabel(d) {
  if (!d) return '';
  var isMidnight = d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0;
  if (!isMidnight) return _celDateLabel(d);
  var SP = (typeof window !== 'undefined' && window._sharedPanel) ? window._sharedPanel : null;
  var allDay = (SP && typeof SP.t === 'function') ? SP.t('panel.celestial.allDay', 'All day') : 'All day';
  return _celDateLabel(d) + ' · ' + allDay;
}

/** True when `d` falls on `ref`'s calendar day. */
function _celIsSameDay(d, ref) {
  if (!d) return false;
  var r = ref || new Date();
  return d.getFullYear() === r.getFullYear() && d.getMonth() === r.getMonth() && d.getDate() === r.getDate();
}

/** True when the event date falls on today's calendar day (urgent treatment). */
function _celIsToday(d) {
  return _celIsSameDay(d, new Date());
}

/**
 * Human countdown text to an epoch target, e.g. "3d 4h" / "5h 12m" / "18m".
 */
function _celCountdownText(targetMs) {
  if (!targetMs) return '';
  var diff = targetMs - Date.now();
  if (diff <= 0) return 'now';
  var d = Math.floor(diff / 86400000);
  var h = Math.floor((diff % 86400000) / 3600000);
  var m = Math.floor((diff % 3600000) / 60000);
  if (d > 0) return d + 'd ' + h + 'h';
  if (h > 0) return h + 'h ' + m + 'm';
  return Math.max(1, m) + 'm';
}

/**
 * Read the upcoming astronomical events from the canonical client cache.
 * Sorted soonest-first, past events dropped. Never throws.
 * @returns {Array<{name,type,date:Date}>}
 */
function _celestialPanelReadEvents() {
  var events = [];
  var now = Date.now();
  try {
    var lar = window.lastApiResult;
    var raw = (lar && lar.weather && Array.isArray(lar.weather.astroEvents))
      ? lar.weather.astroEvents : [];

    // Fallback cache reads — v2 keys: the pre-v2 payloads contained
    // fabricated mock calendar events (Conjunction: Jupiter & Saturn, etc.)
    // that were merged into live API results; those stale entries must
    // never be served again.
    if ((!raw || !raw.length) && typeof window !== 'undefined' && window.localStorage) {
      try {
        var c1 = window.localStorage.getItem('td_astro_events_v3');
        if (c1) {
          var p1 = JSON.parse(c1);
          if (Array.isArray(p1)) raw = p1;
          else if (p1 && Array.isArray(p1.events)) raw = p1.events;
        }
      } catch (_) {}
    }
    if ((!raw || !raw.length) && typeof window !== 'undefined' && window.localStorage) {
      try {
        var c2 = window.localStorage.getItem('insp_cache_astro_v3');
        if (c2) {
          var p2 = JSON.parse(c2);
          if (p2 && Array.isArray(p2.events)) raw = p2.events;
        }
      } catch (_) {}
    }

    for (var i = 0; i < (raw ? raw.length : 0); i++) {
      var ev = raw[i];
      if (!ev) continue;
      var d = _celDate(ev.date || ev.timestamp || ev.eventDate);
      // Keep undated events (d == null) — they will be surfaced in a separate "Undated" bucket
      // Drop past-dated events (d < now)
      if (d && d.getTime() < now) continue;
      events.push({
        name: ev.name || ev.title || 'Celestial Event',
        type: ev.type || ev.category || 'meteor',
        subtype: ev.subtype,
        zhr: (typeof ev.zhr === 'number') ? ev.zhr : (ev.type === 'meteor' ? 60 : null),
        date: d,
      });
    }

    events.sort(function (a, b) {
      var ta = a.date ? a.date.getTime() : Infinity;
      var tb = b.date ? b.date.getTime() : Infinity;
      return ta - tb;
    });


    // Drop planet-planet conjunction entries (the server computes these as
    // type=planet with a "Conjunction: A & B" name); there are typically
    // none in the short lookahead, and when there are, this panel does not
    // surface them (user request — remove conjunctions).
    events = events.filter(function (ev) {
      return !(String(ev.name || '').toLowerCase().indexOf('conjunction') >= 0);
    });

    // Apply user-configured range filter (default 180 days = ~6 months)
    var rangeCutoff = now + _getCelRange() * 86400000;
    events = events.filter(function (ev) {
      return ev.date ? ev.date.getTime() <= rangeCutoff : true;
    });
  } catch (_) { /* fall through — empty */ }
  return events;
}

/** Read supplementary sun/moon times (sunrise/sunset/golden hour/moon phase). */
function _celestialPanelReadSunTimes() {
  var sunrise = null, sunset = null, goldenHour = null, moonPhase = null, moonIllum = null;
  var goldenDuration = null, blueDuration = null;
  var dayLength = null, sunDistance = null, moonAngle = null, moonParallactic = null;
  // The sky payload arrives over the getAstroEventsData RPC and is owned
  // browser-side by AstroSkyPayload. It used to be read from
  // window.AstroEventsService, which is server-only and so permanently
  // undefined here — every field below silently stayed empty.
  try {
    var sky = window.AstroSkyPayload;
    if (sky && typeof sky.read === 'function') {
      var enriched = sky.read();
      if (enriched) {
        var times = sky.sunTimes();
        sunrise = times.sunrise;
        sunset = times.sunset;
        goldenHour = times.goldenHour;
        moonPhase = times.moonPhase;
        moonIllum = times.moonIllum;
        dayLength = times.dayLength;
        sunDistance = times.sunDistance;
        moonAngle = times.moonAngle;
        moonParallactic = times.moonParallacticAngle;
        var durations = sky.hourDurations();
        var totalGolden = (durations.goldenHours.morningMinutes || 0) + (durations.goldenHours.eveningMinutes || 0);
        var totalBlue = (durations.blueHours.morningMinutes || 0) + (durations.blueHours.eveningMinutes || 0);
        if (totalGolden > 0) goldenDuration = totalGolden + ' min';
        if (totalBlue > 0) blueDuration = totalBlue + ' min';
      }
    }
  } catch (_) { /* fall through */ }
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_astro_events_v3');
    if (raw) {
      var data = JSON.parse(raw);
      if (data) {
        if (!sunrise && data.sunrise) sunrise = data.sunrise;
        if (!sunset && data.sunset) sunset = data.sunset;
        if (!goldenHour && data.goldenHour) goldenHour = data.goldenHour;
        if (!moonPhase && data.moonPhase) moonPhase = data.moonPhase;
        if (!moonIllum && data.moonIllum) moonIllum = data.moonIllum;
      }
    }
  } catch (_) { /* fall through */ }
  var rows = [];
  if (sunrise) rows.push(['☀️ Sunrise', sunrise]);
  if (sunset) rows.push(['🌅 Sunset', sunset]);
  if (goldenHour) rows.push(['✨ Golden Hour', goldenHour]);
  if (goldenDuration) rows.push(['⏱ Golden hour', goldenDuration]);
  if (blueDuration) rows.push(['🔵 Blue hour', blueDuration]);
  if (dayLength) rows.push(['📏 Day length', dayLength]);
  if (sunDistance) rows.push(['🌍 Sun distance', typeof sunDistance === 'number' ? Math.round(sunDistance).toLocaleString() + ' km' : sunDistance]);
  if (moonPhase) rows.push(['🌙 Moon Phase', moonPhase]);
  if (moonIllum != null) rows.push(['🌙 Illumination', Math.round(moonIllum) + '%']);
  // moonAngle is DEGREES (2*asin(r/dist)*180/PI), not arcseconds — this used to
  // render '0.49″', wrong by 3600x. Unreachable until the sky payload had a
  // browser delivery path.
  if (moonAngle) rows.push(['🌙 Angular size', (Math.round(moonAngle * 100) / 100) + '°']);
  if (moonParallactic) rows.push(['🌙 Parallactic', Math.round(moonParallactic) + '°']);
  return rows;
}

/** Human-readable one-line description for an event (best-effort from fields). */
function _celDesc(ev) {
  if (ev.type === 'constellation') return 'Constellation · visible from this location';
  if (ev.type === 'galaxy' || ev.type === 'nebula' || ev.type === 'star' || ev.type === 'cluster') return 'Deep-sky object';
  if (ev.type === 'satellite') return ev.reEntry ? 'Deorbiting — re-entry fireball possible' : 'Starlink pass';
  if (ev.type === 'tracked-satellite') return ev.visible === false ? 'Tracked satellite pass (not visible)' : 'Tracked satellite pass';
  if (ev.type === 'milky-way') return 'Milky Way core · dark-sky target';
  if (ev.type === 'sun') return 'Sun · altitude ' + (ev.altitude || '—') + '°';
  if (ev.type === 'moon') return 'Moon · altitude ' + (ev.altitude || '—') + '°';
  if (ev.type === 'planet') return 'Major solar system object · altitude ' + (ev.altitude || '—') + '°';
  if (ev.type === 'meteor') {
    return ev.zhr ? ('Meteor shower · ~' + ev.zhr + '/hr at peak') : 'Meteor shower';
  }
  if (ev.type === 'eclipse') return 'Eclipse · visible with clear skies';
  if (ev.type === 'neo') return 'Near-Earth object flyby';
  return 'Celestial event';
}

/** Translated event description using S.t() — used in HTML rendering. */
function _celDescTranslated(S, ev) {
  if (!S || typeof S.t !== 'function') return _celDesc(ev);
  if (ev.type === 'constellation') return S.t('panel.celestial.eventConstellation', 'Constellation · visible from this location');
  if (ev.type === 'galaxy' || ev.type === 'nebula' || ev.type === 'star' || ev.type === 'cluster') {
    var dsParts = [];
    if (typeof ev.magnitude === 'number') dsParts.push(ev.magnitude.toFixed(1) + ' mag');
    if (ev.constellation) dsParts.push(ev.constellation);
    var dsBase = S.t('panel.celestial.eventDeepSky', 'Deep-sky object');
    return dsParts.length ? dsBase + ' · ' + dsParts.join(' · ') : dsBase;
  }
  if (ev.type === 'satellite' || ev.type === 'tracked-satellite') {
    if (ev.reEntry) return S.t('panel.celestial.eventReentry', 'Deorbiting — re-entry fireball possible');
    return S.t('panel.celestial.eventSatellitePass', 'Pass · {d} peak · {m} min')
      .replace('{d}', (ev.maxElev != null ? ev.maxElev + '\u00B0' : '—'))
      .replace('{m}', (ev.durationMin != null ? String(ev.durationMin) : '—'));
  }
  if (ev.type === 'milky-way') return S.t('panel.celestial.eventMilkyWay', 'Milky Way core · dark-sky target');
  if (ev.type === 'sun') return S.t('panel.celestial.eventSun', 'Sun · altitude {n}°').replace('{n}', ev.altitude || '—');
  if (ev.type === 'moon') return S.t('panel.celestial.eventMoon', 'Moon · altitude {n}°').replace('{n}', ev.altitude || '—');
  if (ev.type === 'planet') return S.t('panel.celestial.eventPlanetVisible', 'Major solar system object · altitude {n}°').replace('{n}', ev.altitude || '—');
  if (ev.type === 'meteor') {
    return ev.zhr
      ? S.t('panel.celestial.eventMeteorZHR', 'Meteor shower \u00B7 ~{n}/hr at peak').replace('{n}', ev.zhr)
      : S.t('panel.celestial.eventMeteor', 'Meteor shower');
  }
  if (ev.type === 'eclipse') return S.t('panel.celestial.eventEclipse', 'Eclipse \u00B7 visible with clear skies');
  if (ev.type === 'neo') return S.t('panel.celestial.eventNeo', 'Near-Earth object flyby');
  return S.t('panel.celestial.eventOther', 'Celestial event');
}

/**
 * Resolve the canonical location/coordinates for the current mission.
 * Priority: lastApiResult.weather -> localStorage.user_location_coords
 */
function _resolveMissionContext() {
  try {
    var lar = window.lastApiResult;
    if (lar && lar.weather && lar.weather.location) {
      var coord = lar.weather.coord || {};
      return {
        name: lar.weather.location,
        lat: typeof coord.lat === 'number' ? coord.lat : null,
        lon: typeof coord.lon === 'number' ? coord.lon : null,
        elevation: typeof coord.elevation === 'number' ? coord.elevation : null
      };
    }
  } catch (_) { /* lastApiResult missing — fine */ }
  // The app's own home location, BEFORE the legacy localStorage pair: a reader
  // who set their base through Set Location must get passes for it even when
  // `user_location_coords` was never written. Without this the tracked fetch
  // (and every other consumer of this context) silently did nothing — no chip,
  // no ISS rows, no error (user report 2026-12-10: "I still don't see any").
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getHomeLocation === 'function') {
      var home = window.appDataStore.getHomeLocation();
      if (home && typeof home.lat === 'number' && typeof home.lon === 'number') {
        return {
          name: home.name || '',
          lat: home.lat,
          lon: home.lon,
          elevation: typeof home.elevation === 'number' ? home.elevation : null
        };
      }
    }
  } catch (_) { /* no store — fall through to the legacy pair */ }
  try {
    var raw = window.localStorage && window.localStorage.getItem('user_location_coords');
    if (raw && raw !== 'null') {
      var c = JSON.parse(raw);
      return {
        name: window.localStorage.getItem('user_location_name') || '',
        lat: typeof c.lat === 'number' ? c.lat : null,
        lon: typeof c.lon === 'number' ? c.lon : null,
        elevation: typeof c.elevation === 'number' ? c.elevation : null
      };
    }
  } catch (_) {}
  return { name: '', lat: null, lon: null, elevation: null };
}

// ── Constellation visibility (client-side, key-less, deterministic) ──
// Approximate real-sky geometry so "Constellations visible tonight" renders
// without any external API. Each entry is a well-known constellation's
// approximate geocentric center: { name, raHrs, decDeg, circumpolar? }.
// `raHrs` is the central Right Ascension in hours (0-24); `decDeg` the mean
// declination. A constellation is shown when it is either: (1) circumpolar
// for the observer's latitude (never sets — always up), or (2) transiting
// near local midnight that night (its RA is roughly opposite the Sun's RA,
// so it rides high in the dark sky). Proper nouns — the constellation names
// stay literal in every locale by design (no translation).
var _CEL_CONSTELLATION_ART = {
  'Orion': 'orion',
  'Ursa Major': 'ursa-major',
  'Ursa Minor': 'ursa-minor',
  'Cassiopeia': 'cassiopeia',
  'Cygnus': 'cygnus',
  'Lyra': 'lyra'
};

function _celConstellationIcon(name) {
  var slug = _CEL_CONSTELLATION_ART[name];
  return slug
    ? '<img class="cel-viscon-svg" src="assets/svg/constellations/' + slug + '.svg" alt="" aria-hidden="true" draggable="false">'
    : '<span class="cel-viscon-chip-icon" aria-hidden="true">' + _celSvg('svgSparkle','✦') + '</span>';
}

var _CEL_CONSTELLATIONS = [
  // Zodiac (transits seasonally, sun-opposite criterion applies)
  { name: 'Pisces',   raHrs: 0.7,  decDeg: 11 },
  { name: 'Aries',    raHrs: 2.0,  decDeg: 23 },
  { name: 'Taurus',   raHrs: 4.6,  decDeg: 15 },
  { name: 'Gemini',   raHrs: 7.0,  decDeg: 22 },
  { name: 'Cancer',   raHrs: 8.7,  decDeg: 20 },
  { name: 'Leo',      raHrs: 10.5, decDeg: 13 },
  { name: 'Virgo',    raHrs: 13.3, decDeg: -2 },
  { name: 'Libra',    raHrs: 15.2, decDeg: -16 },
  { name: 'Scorpius', raHrs: 16.5, decDeg: -26 },
  { name: 'Sagittarius', raHrs: 19.2, decDeg: -25 },
  { name: 'Capricornus', raHrs: 21.0, decDeg: -20 },
  { name: 'Aquarius', raHrs: 22.3, decDeg: -13 },
  // Prominent northern-hemisphere favourites
  { name: 'Orion',    raHrs: 5.4,  decDeg: 5 },
  { name: 'Canis Major', raHrs: 6.8,  decDeg: -25 },
  { name: 'Lyra',     raHrs: 18.8, decDeg: 36 },
  { name: 'Cygnus',   raHrs: 20.6, decDeg: 42 },
  { name: 'Pegasus',  raHrs: 22.7, decDeg: 20 }
];

// Circumpolar-north set appended only when the observer is in the northern
// hemisphere (these stay up all night regardless of date).
var _CEL_CIRCUMPOLAR_N = [
  { name: 'Ursa Major' },
  { name: 'Ursa Minor' },
  { name: 'Cassiopeia' },
  { name: 'Draco' }
];
// Circumpolar-south (visible year-round from deep southern latitudes).
var _CEL_CIRCUMPOLAR_S = [
  { name: 'Crux' },
  { name: 'Centaurus' }
];

/**
 * Estimate the Sun's Right Ascension (hours, 0-24) for a given date using
 * the mean ecliptic longitude approximation (ignores equation of time and
 * nutation; accurate to ~15°). Sufficient for "which constellations are up"
 * purposes. For precise ephemeris, use astronomy-engine's SolarPosition.
 */
function _celSunRaHrs(date) {
  var start = new Date(date.getFullYear(), 0, 1);
  var doy = Math.round((date.getTime() - start.getTime()) / 86400000) + 1;
  var lambda = ((doy - 80) / 365) * 360; // degrees of ecliptic longitude
  var eps = 23.44 * Math.PI / 180;
  var lamR = lambda * Math.PI / 180;
  var raDeg = Math.atan2(Math.cos(eps) * Math.sin(lamR), Math.cos(lamR)) * 180 / Math.PI;
  if (raDeg < 0) raDeg += 360;
  return (raDeg / 15) % 24;
}

/**
 * Best-visibility window for a constellation: the ~3-month span centered on
 * the month it transits at local midnight (i.e. opposite the Sun). The Sun's
 * RA advances ≈ (doy−80)/365 × 24h, so the transit-at-midnight day of year
 * is doy ≈ 80 + ((raHrs − 12) mod 24) × 365/24. Returns { from, to } month
 * indices (0–11) for the well-placed window.
 */
function _celConstBestWindow(raHrs) {
  try {
    var doy = 80 + ((((raHrs - 12) % 24) + 24) % 24) * (365 / 24);
    if (doy > 365) doy -= 365;
    var d = new Date(2026, 0, 1);
    d.setDate(Math.round(doy));
    var peak = d.getMonth();
    return { from: (peak + 11) % 12, to: (peak + 1) % 12 };
  } catch (_) { return null; }
}

/** Locale-aware "DEC–JAN" label for a constellation's best-viewing window. */
function _celConstBestLabel(ev) {
  if (!ev || typeof ev.bestFrom !== 'number' || typeof ev.bestTo !== 'number') return '';
  try {
    var f = _celMonthShort(new Date(2000, ev.bestFrom, 1));
    var t = _celMonthShort(new Date(2000, ev.bestTo, 1));
    return f === t ? f : f + '\u2013' + t;
  } catch (_) { return ''; }
}

/**
 * Date label for any event. Dated events render their calendar date;
 * constellations render their best-viewing month window (e.g. "Best viewed
 * NOV–JAN"); everything else falls back to the "UPCOMING" placeholder.
 */
function _celEventDateStr(ev, S) {
  if (!ev) return '';
  if (ev.date) return _celDateLabel(ev.date);
  // Deep-sky objects have no calendar date — they are "well placed tonight".
  if (ev.deepSky) return (S && typeof S.t === 'function') ? S.t('panel.celestial.tonightContext', 'Tonight') : 'Tonight';
  if (ev.type === 'constellation' && typeof ev.bestFrom === 'number') {
    var lbl = _celConstBestLabel(ev);
    if (lbl) {
      var pre = (S && typeof S.t === 'function') ? S.t('panel.celestial.bestViewed', 'Best viewed') : 'Best viewed';
      return pre + ' ' + lbl;
    }
  }
  return (S && typeof S.t === 'function') ? S.t('panel.celestial.upcoming', 'UPCOMING') : 'UPCOMING';
}

/**
 * Compute the constellations well placed for viewing tonight from a
 * latitude. Returns an array of { name, circumpolar?, bestFrom?, bestTo? }.
 * Never throws.
 * @param {number|null} lat - observer latitude in degrees (null → neutral).
 * @param {Date} [date] - reference date (defaults to now) for the season.
 */
function _celestialVisibleConstellations(lat, date, lon, elevation) {
  var now = date instanceof Date ? date : new Date();
  try {
    var sunRa = _celSunRaHrs(now);
    var longitudeHours = (typeof lon === 'number' && !isNaN(lon)) ? lon / 15 : 0;
    var localOffsetHours = (now.getTimezoneOffset() * -1 / 60) - longitudeHours;
    // At local midnight the meridian's RA ≈ Sun RA + 12h (the constellation
    // exactly opposite the Sun transits high overhead in the middle of night).
    var midTransit = (sunRa + 12 + localOffsetHours) % 24;
    if (midTransit < 0) midTransit += 24;
    var result = [];
    var seen = {};
    var add = function (name, circumpolar, proximity, bestWin) {
      if (!name || seen[name]) return;
      seen[name] = true;
      var entry = { name: name, circumpolar: !!circumpolar, proximity: proximity == null ? 0 : proximity };
      if (bestWin && typeof bestWin.from === 'number' && typeof bestWin.to === 'number') {
        entry.bestFrom = bestWin.from;
        entry.bestTo = bestWin.to;
      }
      result.push(entry);
    };

    var dec = (typeof lat === 'number' && !isNaN(lat)) ? lat : 0;

    for (var i = 0; i < _CEL_CONSTELLATIONS.length; i++) {
      var c = _CEL_CONSTELLATIONS[i];
      // Angular distance (hours) of the constellation's RA to the midnight
      // meridian; 0 = transiting right overhead at local midnight.
      var raw = Math.abs(c.raHrs - midTransit) % 24;
      var angDelta = Math.min(raw, 24 - raw);
      if (angDelta <= 3.5) add(c.name, false, angDelta, _celConstBestWindow(c.raHrs));
    }

    // Always-visible circumpolar sets by hemisphere — the standard sky
    // figures that genuinely never set for the observer's latitude band.
    // Skipped for equatorial/unknown (lat≈0) locations where nothing is
    // circumpolar; the seasonal (sun-opposite) list still applies there.
    if (dec >= 45) {
      for (var n = 0; n < _CEL_CIRCUMPOLAR_N.length; n++) add(_CEL_CIRCUMPOLAR_N[n].name, true);
    } else if (dec <= -35) {
      for (var s = 0; s < _CEL_CIRCUMPOLAR_S.length; s++) add(_CEL_CIRCUMPOLAR_S[s].name, true);
    }

    // Put the best positioned objects first; circumpolar objects are highly
    // reliable and then sort by distance from the midnight meridian.
    result.sort(function (a, b) {
      if (a.circumpolar !== b.circumpolar) return a.circumpolar ? -1 : 1;
      return a.proximity - b.proximity;
    });
    // Cap the list so the panel never overwhelms on very wide windows.
    return result.slice(0, 9);
  } catch (_) {
    return [];
  }
}

/**
  * Fetch real astro events from the API and cache them.
  * Returns a Promise that resolves with the events array.
  */
function _fetchCelestialEvents(forceRefresh) {
  var events = [];
  try {
    if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
      var ctx = _resolveMissionContext();
      var loc = (ctx.lat != null && ctx.lon != null)
        ? { lat: ctx.lat, lon: ctx.lon, name: ctx.name || '' }
        : { name: ctx.name || 'Current Location' };
      var rpcCall = (typeof window.cachedRpc === 'function')
        ? window.cachedRpc('getAstroEventsData', loc, 'live', !!forceRefresh, { forceRefresh: !!forceRefresh })
        : window.API.rpc('getAstroEventsData', loc, 'live', !!forceRefresh);
      return Promise.resolve(rpcCall)
        .then(function (result) {
          if (result && window.AstroSkyPayload &&
              typeof window.AstroSkyPayload.fromRpcResult === 'function') {
            window.AstroSkyPayload.fromRpcResult(result);
          }
          if (result && result.events && Array.isArray(result.events)) {
            events = result.events;
            try {
              window.localStorage.setItem('td_astro_events_v3', JSON.stringify(events));
              if (result.lastUpdated) window.localStorage.setItem('td_astro_events_v3_ts', String(result.lastUpdated));
            } catch (_) {}
          }
          return events;
        })
        .catch(function () {
          return events;
        });
    }
  } catch (_) {}
  return Promise.resolve(events);
}

/** Group events by type, sort each group by name, preserve canonical type order. */
function _groupAndSortEvents(events) {
  var grouped = {};
  for (var i = 0; i < events.length; i++) {
    var type = events[i].type || 'other';
    if (!grouped[type]) grouped[type] = [];
    grouped[type].push(events[i]);
  }
  // Derived from the canonical taxonomy — one order for Type grouping and chips.
  var typeOrder = CEL_TYPES.map(function (t) { return t.id; });
  var result = [];
  for (var t = 0; t < typeOrder.length; t++) {
    if (grouped[typeOrder[t]] && grouped[typeOrder[t]].length > 0) {
      grouped[typeOrder[t]].sort(function (a, b) {
        var na = (a.name || '').toLowerCase();
        var nb = (b.name || '').toLowerCase();
        return na < nb ? -1 : na > nb ? 1 : 0;
      });
      result.push({ type: typeOrder[t], items: grouped[typeOrder[t]] });
    }
  }
  for (var type in grouped) {
    if (typeOrder.indexOf(type) === -1 && grouped[type].length > 0) {
      grouped[type].sort(function (a, b) {
        var na = (a.name || '').toLowerCase();
        var nb = (b.name || '').toLowerCase();
        return na < nb ? -1 : na > nb ? 1 : 0;
      });
      result.push({ type: type, items: grouped[type] });
    }
  }
  return result;
}

/**
 * Group events by month-year, sorted chronologically, with items sorted by
 * date within each month. Events without a parseable date (e.g. NEOs whose
 * close-approach epoch is missing) are NOT dropped — they land in a final
 * "UPCOMING" bucket so they stay visible in the table/grid/date views.
 */
function _groupEventsByMonth(events, S) {
  var months = {};
  var undated = [];
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (!ev.date) { undated.push(ev); continue; }
    var d = ev.date;
    var key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    var label = d.toLocaleString(_celLocale(), { month: 'long', year: 'numeric' });
    if (!months[key]) months[key] = { label: label, year: d.getFullYear(), month: d.getMonth(), items: [] };
    months[key].items.push(ev);
  }
  var sortedKeys = Object.keys(months).sort();
  var result = [];
  for (var k = 0; k < sortedKeys.length; k++) {
    months[sortedKeys[k]].items.sort(function (a, b) {
      var ta = a.date ? a.date.getTime() : 0;
      var tb = b.date ? b.date.getTime() : 0;
      return ta - tb;
    });
    result.push(months[sortedKeys[k]]);
  }
  if (undated.length) {
    result.push({
      label: (S && typeof S.t === 'function') ? S.t('panel.celestial.upcoming', 'UPCOMING') : 'UPCOMING',
      year: 0,
      month: -1,
      undated: true,
      icon: '📅',
      iconSvg: _celSvg('svgCalendar', '📅'),
      items: undated
    });
  }
  return result;
}

/**
 * Resolve the selected grouping mode to the common { label, items, icon }
 * shape consumed by both the grid and table renderers.
 */
function _groupCelEvents(events, S) {
  var mode = _getCelGroupMode();
  // Separate dated and undated events
  var datedEvents = events.filter(function (e) { return e.date; });
  var undatedEvents = events.filter(function (e) { return !e.date; });
  
  if (mode === 'type') {
    var typeGroups = _groupAndSortEvents(datedEvents);
    // Add undated group if there are undated events
    if (undatedEvents.length) {
      typeGroups.push({
        label: (S && typeof S.t === 'function') ? S.t('panel.celestial.undated', 'Undated') : 'Undated',
        items: undatedEvents,
        icon: '❓',
        iconSvg: _celSvg('svgHelp', '❓')
      });
    }
    return typeGroups.map(function (group) {
      var label = group.type || 'other';
      if (S && typeof S.t === 'function') {
        label = S.t('panel.celestial.type.' + label, label.charAt(0).toUpperCase() + label.slice(1));
      } else {
        label = label.charAt(0).toUpperCase() + label.slice(1);
      }
      var _gEv = group.items && group.items[0];
      return { label: label, items: group.items, icon: _celIcon(group.type, _gEv), iconSvg: _celTypeIconSvg(group.type, _gEv) };
    });
  }
  if (mode === 'none') {
    var allItems = datedEvents.concat(undatedEvents);
    if (undatedEvents.length) {
      // Put undated at the end with a clear label
      return [{
        label: S && typeof S.t === 'function' ? S.t('panel.celestial.groupAll', 'All events') : 'All events',
        items: datedEvents,
        icon: '🌌',
        iconSvg: _celSvg('svgSparkle', '🌌')
      }, {
        label: (S && typeof S.t === 'function') ? S.t('panel.celestial.undated', 'Undated') : 'Undated',
        items: undatedEvents,
        icon: '❓',
        iconSvg: _celSvg('svgHelp', '❓')
      }];
    }
    return allItems.length ? [{
      label: S && typeof S.t === 'function' ? S.t('panel.celestial.groupAll', 'All events') : 'All events',
      items: allItems,
      icon: '🌌',
      iconSvg: _celSvg('svgSparkle', '🌌')
    }] : [];
  }
  var monthGroups = _groupEventsByMonth(datedEvents, S).map(function (group) {
    return { label: group.label, items: group.items, icon: '📅', iconSvg: _celSvg('svgCalendar','📅') };
  });
  if (undatedEvents.length) {
    monthGroups.push({
      label: (S && typeof S.t === 'function') ? S.t('panel.celestial.undated', 'Undated') : 'Undated',
      items: undatedEvents,
      icon: '❓',
      iconSvg: _celSvg('svgHelp', '❓')
    });
  }
  return monthGroups;
}

/** Build the view toggle button markup for the overflow popover (3D Flow / Grid / Table). */
function _buildCelViewButtons(S, activeIdx) {
  var views = [
    { id: 'cards', icon: 'svgLayers', fallback: '🎴', label: S && typeof S.t === 'function' ? S.t('panel.celestial.cardsView', 'Cards') : 'Cards' },
    { id: 'grid',  icon: 'svgGrid',   fallback: '🧩', label: S && typeof S.t === 'function' ? S.t('panel.celestial.gridView', 'Grid') : 'Grid' },
    { id: 'table', icon: 'svgList',   fallback: '📋', label: S && typeof S.t === 'function' ? S.t('panel.celestial.tableView', 'Table') : 'Table' }
  ];
  var html = '';
  for (var v = 0; v < views.length; v++) {
    var isActive = (v === (activeIdx || 0));
    html += '<button class="panel-overflow-chk' + (isActive ? ' active' : '') + '" data-view="' + views[v].id + '" type="button" role="menuitemradio" aria-checked="' + (isActive ? 'true' : 'false') + '">'
      + '<span class="panel-overflow-chk-icon" aria-hidden="true">' + _celSvg(views[v].icon, views[v].fallback) + '</span>'
      + '<span>' + views[v].label + '</span></button>';
  }
  return html;
}

/** Accent color per event type for 3D Flow Card stage glow & accents. */
function _celAccentColor(type) {
  var meta = _celTypeMeta(type);
  return meta ? meta.accent : '#6366f1';
}

/** Localize a label via S.t with an English fallback (module-level helper).
 * Needed by helpers that run outside the panel's closure (e.g. _celTimingLabel). */
function _celT(S, key, fallback) {
  return (S && typeof S.t === 'function') ? S.t(key, fallback) : fallback;
}

/** Timing / countdown label for 3D flow card footer & badges. */
function _celTimingLabel(d, S) {
  if (!d) return _celT(S, 'panel.celestial.timingUpcoming', 'Upcoming');
  var diffDays = Math.round((d.getTime() - Date.now()) / 86400000);
  if (diffDays <= 0) return _celT(S, 'panel.celestial.today', 'Today');
  if (diffDays === 1) return _celT(S, 'panel.celestial.tomorrow', 'Tomorrow');
  return _celT(S, 'panel.celestial.inDays', 'in {n}d').replace('{n}', diffDays);
}

/** Build canonical 3D Flow Card HTML for a single celestial event. */
function _buildCelFlowCardHtml(ef, idx, S, isCarousel) {
  var dateStr = _celEventDateStr(ef, S);
  var isToday = _celIsToday(ef.date);
  var accent = _celAccentColor(ef.type);
  var timing = _celTimingLabel(ef.date, S);
  var typeIcon = _celIcon(ef.type, ef);
  var typeLabel = ef.type ? (ef.type.charAt(0).toUpperCase() + ef.type.slice(1)) : 'Celestial';
  if (S && typeof S.t === 'function') {
    typeLabel = S.t('panel.celestial.type.' + (ef.type || 'other'), typeLabel);
  }
  // Deep-sky objects surface magnitude instead of "Optimal sky", and need
  // glass for the faint extended objects (galaxies/nebulae).
  var isDeepSkyObj = ef.type === 'galaxy' || ef.type === 'nebula' || ef.type === 'star' || ef.type === 'cluster';
  var peakRate = ef.zhr ? (ef.zhr + '/hr') : (ef.type === 'meteor' ? S.t('panel.celestial.peakNight', 'Peak night') : (ef.type === 'moon' ? S.t('panel.celestial.fullPhase', 'Full phase') : (isDeepSkyObj && typeof ef.magnitude === 'number' ? ef.magnitude.toFixed(1) + ' mag' : (ef.type === 'satellite' && ef.maxElev != null ? ef.maxElev + '°' : S.t('panel.celestial.optimalSky', 'Optimal sky')))));
  var skyClass = ef.type === 'meteor' ? 'Bortle 1–3' : (ef.type === 'moon' ? S.t('panel.celestial.anySky', 'Any') : (ef.type === 'eclipse' ? S.t('panel.celestial.solarSafe', 'Solar Safe') : (ef.type === 'satellite' ? S.t('panel.celestial.anySky', 'Any') : S.t('panel.celestial.darkSky', 'Dark Sky'))));
  var optics = ef.type === 'neo' ? S.t('panel.celestial.telescope', 'Telescope') : (ef.type === 'sun' || ef.type === 'moon' || ef.type === 'planet' ? S.t('panel.celestial.binocularsEye', 'Binoculars / Eye') : (ef.type === 'galaxy' || ef.type === 'nebula' ? S.t('panel.celestial.telescope', 'Telescope') : S.t('panel.celestial.nakedEye', 'Naked Eye')));
  var customCls = isCarousel ? ' cel-carousel-card' : '';

  var satIdAttr = (ef && ef.noradId) ? (' data-sat-id="' + _escCele(String(ef.noradId)) + '"') : '';
  return '<div class="flow-card-3d cel-item-clickable cel-flow-card' + (isToday ? ' active cel-is-today' : '') + customCls + '"'
    + ' data-flow-id="cel-ev-' + idx + '"'
    + ' data-event-idx="' + idx + '"'
    + ' data-cat="' + _escCele(ef.type) + '"'
    + satIdAttr
    + ' style="--flow-card-accent:' + accent + ';"'
    + ' role="article"'
    + ' tabindex="0">'
    + '<div class="flow-card-stage flow-card-stage--' + _escCele(ef.type || 'other') + '">'
    +   '<div class="flow-card-glow" aria-hidden="true"></div>'
    +   '<div class="flow-card-pedestal" aria-hidden="true"></div>'
    +   '<span class="flow-card-fallback-ico ' + _celAvaCls(ef.type) + '" aria-hidden="true">' + (ef.type === 'neo' ? typeIcon : _celTypeIconSvg(ef.type, ef, typeIcon)) + '</span>'
    +   '<span class="flow-card-orbit-icon" aria-hidden="true">' + _celSvg('svgSparkle','✦') + '</span>'
    + '</div>'
    + '<div class="flow-card-meta-top">'
    +   '<span class="flow-card-pill"><span aria-hidden="true">' + typeIcon + '</span> ' + _escCele(typeLabel) + '</span>'
    +   '<span class="flow-card-badge">' + _escCele(timing) + '</span>'
    + '</div>'
    + '<div class="flow-card-body">'
    +   '<h4 class="flow-card-title" title="' + _escCele(ef.name) + '">' + _escCele(ef.name) + '</h4>'
    +   '<p class="flow-card-desc">' + _escCele(_celDescTranslated(S, ef)) + '</p>'
    +   '<div class="flow-card-specs">'
    +     '<div class="flow-card-spec-box"><span class="flow-card-spec-icon" aria-hidden="true">' + _celSvg('svgCalendar','📅') + '</span><span class="flow-card-spec-lbl">' + S.t('panel.celestial.date', 'Date') + '</span><span class="flow-card-spec-val">' + _escCele(dateStr) + '</span></div>'
    +     '<div class="flow-card-spec-box"><span class="flow-card-spec-icon" aria-hidden="true">' + _celSvg('svgBolt','⚡') + '</span><span class="flow-card-spec-lbl">' + S.t('panel.celestial.peakRate', 'Peak / Rate') + '</span><span class="flow-card-spec-val">' + _escCele(peakRate) + '</span></div>'
    +     '<div class="flow-card-spec-box"><span class="flow-card-spec-icon" aria-hidden="true">' + _celSvg('svgSparkle','🌌') + '</span><span class="flow-card-spec-lbl">' + S.t('panel.celestial.skyClass', 'Sky Class') + '</span><span class="flow-card-spec-val">' + _escCele(skyClass) + '</span></div>'
    +     '<div class="flow-card-spec-box"><span class="flow-card-spec-icon" aria-hidden="true">' + _celSvg('svgTelescope','🔭') + '</span><span class="flow-card-spec-lbl">' + S.t('panel.celestial.optics', 'Optics') + '</span><span class="flow-card-spec-val">' + _escCele(optics) + '</span></div>'
    +   '</div>'
    + '</div>'
    + '<div class="flow-card-footer">'
    +   '<span class="flow-card-metric"><span class="flow-card-spark"><span aria-hidden="true">' + _celSvg('svgSparkle','✨') + '</span> ' + S.t('panel.celestial.skyLabel', 'SKY') + '</span><span>' + _escCele(timing) + '</span></span>'
    +   '<div class="flow-card-actions">'
    +     '<button type="button" class="flow-card-btn flow-card-btn-primary cel-card-inspect-btn" data-event-idx="' + idx + '">' + _escCele((S && typeof S.t === 'function') ? S.t('panel.celestial.inspect', 'Inspect') : 'Inspect') + ' →</button>'
    +     '<button type="button" class="flow-card-btn flow-card-btn-icon cel-card-cal-btn" data-event-name="' + _escCele(ef.name) + '" data-event-type="' + _escCele(ef.type) + '" data-event-date="' + (ef.date ? ef.date.getTime() : '') + '" title="' + _escCele((S && typeof S.t === 'function') ? S.t('panel.celestial.addCalendar', 'Add to Google Calendar') : 'Add to Google Calendar') + '" aria-label="' + _escCele(S.t('panel.celestial.addCalendar', 'Add to Calendar')) + '"><span aria-hidden="true">' + _celSvg('svgCalendar','📅') + '</span></button>'
    +   '</div>'
    + '</div>'
    + '</div>';
}

/** Build the grouping selector buttons for the overflow popover. */
function _buildCelGroupButtons(S) {
  var current = _getCelGroupMode();
  var options = [
    { id: 'month', label: S && typeof S.t === 'function' ? S.t('panel.celestial.groupMonth', 'Month') : 'Month' },
    { id: 'type', label: S && typeof S.t === 'function' ? S.t('panel.celestial.groupType', 'Type') : 'Type' },
    { id: 'none', label: S && typeof S.t === 'function' ? S.t('panel.celestial.groupNone', 'None') : 'None' }
  ];
  var html = '';
  for (var g = 0; g < options.length; g++) {
    var isActive = options[g].id === current;
    html += '<button class="panel-overflow-chk' + (isActive ? ' active' : '') + '" data-group-mode="' + options[g].id + '" type="button" role="menuitemradio" aria-checked="' + (isActive ? 'true' : 'false') + '">' + options[g].label + '</button>';
  }
  return html;
}

/** Build the range selector button markup for the overflow popover. */
function _buildCelRangeButtons(S) {
  var current = _getCelRange();
  var html = '';
  for (var r = 0; r < _DAYS_AHEAD_OPTIONS.length; r++) {
    var opt = _DAYS_AHEAD_OPTIONS[r];
    var translatedLabel = opt.label;
    // Translate range labels using the i18n dict keys
    if (S && typeof S.t === 'function') {
      if (opt.days === 30) translatedLabel = S.t('panel.celestial.range1m', '1 Month');
      else if (opt.days === 90) translatedLabel = S.t('panel.celestial.range3m', '3 Months');
      else if (opt.days === 180) translatedLabel = S.t('panel.celestial.range6m', '6 Months');
    }
    html += '<button class="panel-overflow-chk cel-range-option' + (opt.days === current ? ' active' : '') + '" data-range-days="' + opt.days + '" type="button" role="menuitemradio" aria-checked="' + (opt.days === current ? 'true' : 'false') + '">' + translatedLabel + '</button>';
  }
  return html;
}

/**
 * Build the panel body HTML string. Extracted from mount() so `getContent()`
 * (called by `globalShowPanel('celestial')`) can return the same markup
 * without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _celestialVisiblePlanets(lat, lon, date, elevation) {
  var solarSystem = [
    // Approximate mean positions (J2000 epoch) — used as fallback when live ephemeris unavailable.
    // Real positions come from ObservationMath.getSolarSystemPositions below.
    // NOT from the sky payload: its `moon` is {altitude, azimuth, distance,
    // phase, illumination} with no RA/Dec, and it has no `sun` object at all.
    { name: 'Sun', ra: 0, dec: 0, icon: '☉', type: 'sun' },
    { name: 'Moon', ra: 0, dec: 0, icon: '☽', type: 'moon' },
    { name: 'Mercury', ra: 0.5, dec: 8, icon: '☿', type: 'planet' },
    { name: 'Venus', ra: 2.2, dec: 12, icon: '♀', type: 'planet' },
    { name: 'Mars', ra: 5.8, dec: 23, icon: '♂', type: 'planet' },
    { name: 'Jupiter', ra: 7.8, dec: 20, icon: '♃', type: 'planet' },
    { name: 'Saturn', ra: 21.2, dec: -15, icon: '♄', type: 'planet' },
    { name: 'Uranus', ra: 3.0, dec: 15, icon: '⛢', type: 'planet' },
    { name: 'Neptune', ra: 23.5, dec: -3, icon: '♆', type: 'planet' }
  ];
  var result = [];
  var observerLat = typeof lat === 'number' && !isNaN(lat) ? lat : 0;
  var longitudeHours = typeof lon === 'number' && !isNaN(lon) ? lon / 15 : 0;
  var utcOffset = date.getTimezoneOffset() * -1 / 60;
  var localHour = date.getHours() + date.getMinutes() / 60;
  var sunRa = _celSunRaHrs(date);
  var lst = (sunRa + localHour + utcOffset - longitudeHours + 24) % 24;
  var utcTimestamp = Math.floor(date.getTime() / 1000);
  // RA/Dec comes from ObservationMath.getSolarSystemPositions, which returns
  // real ephemeris for every body.
  //
  // There is deliberately NO AstroSkyPayload source here. The payload's `moon`
  // is { altitude, azimuth, distance, phase, illumination } and it has no `sun`
  // object at all, so `enriched.moon.ra || 0` yielded { ra: 0, dec: 0 } — a
  // TRUTHY value that then suppressed the real ephemeris below and computed the
  // Moon's altitude from RA 0h / Dec 0deg (vernal equinox). That read was
  // invisible while the payload had no browser delivery path; it became a live
  // wrong-altitude bug the moment one existed.
  var livePositions = {};
  if (!livePositions.sun || !livePositions.moon) {
    try {
      if (typeof window !== 'undefined' && window.ObservationMath &&
          typeof window.ObservationMath.getSolarSystemPositions === 'function') {
        var positions = window.ObservationMath.getSolarSystemPositions(utcTimestamp, lat, lon);
        for (var pi = 0; pi < positions.length; pi++) {
          var p = positions[pi];
          if (p.type === 'sun' && !livePositions.sun) livePositions.sun = { ra: p.ra, dec: p.dec };
          if (p.type === 'moon' && !livePositions.moon) livePositions.moon = { ra: p.ra, dec: p.dec };
        }
      }
    } catch (_) {}
  }
  for (var i = 0; i < solarSystem.length; i++) {
    var obj = solarSystem[i];
    var ra = obj.ra;
    var dec = obj.dec;
    if (obj.type === 'sun' && livePositions.sun) { ra = livePositions.sun.ra; dec = livePositions.sun.dec; }
    if (obj.type === 'moon' && livePositions.moon) { ra = livePositions.moon.ra; dec = livePositions.moon.dec; }
    var hourAngle = (lst - ra + 24) % 24;
    if (hourAngle > 12) hourAngle -= 24;
    var altitude = Math.asin(
      Math.sin(observerLat * Math.PI / 180) * Math.sin(dec * Math.PI / 180)
      + Math.cos(observerLat * Math.PI / 180) * Math.cos(dec * Math.PI / 180) * Math.cos(hourAngle * 15 * Math.PI / 180)
    ) * 180 / Math.PI;
    if (altitude >= 10) {
      result.push({ name: obj.name, type: obj.type, icon: obj.icon, altitude: Math.round(altitude), nakedEye: ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'].indexOf(obj.name) >= 0 || obj.type === 'sun' || obj.type === 'moon' });
    }
  }
  return result.sort(function (a, b) { return b.altitude - a.altitude; });
}

/**
 * Deep-sky "Visible Tonight" candidates for the full view.
 * Uses ObservationCatalog.buildDeepSkyEntries + ObservationMath.
 * computeDeepSkyVisibility (alt ≥ 30°, airmass ≤ 2.0, moon < 50%)
 * and returns the top ~6 well-placed objects with window info.
 * Never throws — returns [] when the catalog/math bridge is absent.
 */
function _celestialPanelDeepSky(ctx, enrichedSky, at) {
  var out = [];
  try {
    if (typeof window === 'undefined' || !window.ObservationCatalog || !window.ObservationMath) return out;
    var lat = (typeof ctx.lat === 'number' && !isNaN(ctx.lat)) ? ctx.lat : null;
    var lon = (typeof ctx.lon === 'number' && !isNaN(ctx.lon)) ? ctx.lon : null;
    if (lat == null || lon == null) return out;
    var objects = (typeof window.ObservationCatalog.getAllStaticObjects === 'function')
      ? window.ObservationCatalog.getAllStaticObjects()
      : (window.ObservationCatalog.DEEP_SKY || []);
    if (!objects || !objects.length) return out;
    // The hero's day focus selects the night being computed; without it the
    // panel answers for tonight, as before.
    var now = (at instanceof Date) ? at : new Date();
    var entries = (typeof window.ObservationCatalog.buildDeepSkyEntries === 'function')
      ? window.ObservationCatalog.buildDeepSkyEntries(objects, lat, lon, now)
      : objects;
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      var vis = null;
      if (typeof window.ObservationMath.computeDeepSkyVisibility === 'function') {
        vis = window.ObservationMath.computeDeepSkyVisibility(entry, lat, lon, now, enrichedSky);
      }
      var altNow = (typeof entry.altNow === 'number') ? entry.altNow : null;
      var bestAlt = vis && typeof vis.bestAlt === 'number' ? vis.bestAlt : (altNow != null ? Math.round(altNow * 10) / 10 : null);
      out.push({
        name: entry.name || entry.displayName || 'Deep-sky object',
        type: entry.type || 'nebula',
        magnitude: (typeof entry.magnitude === 'number') ? entry.magnitude : null,
        constellation: entry.constellation || '',
        altNow: altNow != null ? Math.round(altNow) : null,
        bestAlt: bestAlt,
        visibleTonight: !!(vis && vis.visibleTonight),
        wellPlaced: !!(vis && vis.wellPlaced),
        moonOk: !(vis && vis.moonOk === false),
        advisory: vis ? vis.advisory : null,
        moonIllumPct: vis && typeof vis.moonIllumPct === 'number' ? Math.round(vis.moonIllumPct) : null,
        windowStart: vis ? vis.windowStart : null,
        windowEnd: vis ? vis.windowEnd : null
      });
    }
    out.sort(function (a, b) {
      // Visible tonight first, then best altitude desc.
      if (a.visibleTonight !== b.visibleTonight) return a.visibleTonight ? -1 : 1;
      if (a.wellPlaced !== b.wellPlaced) return a.wellPlaced ? -1 : 1;
      return (b.bestAlt || 0) - (a.bestAlt || 0);
    });
    return out.slice(0, 8);
  } catch (_) {
    return [];
  }
}

/**
 * EVERYTHING visible tonight, any category (user request: the "Visible Tonight"
 * disclosure is the single tonight list, not a deep-sky-only block). Replaces
 * the separate "Major Solar System Objects visibility" sub-panel — the
 * solar-system bodies it used to list now appear here, alongside the deep-sky
 * objects and tonight's Starlink passes.
 *
 * Sources, all canonical:
 *   - deep-sky catalog objects well placed tonight (ObservationCatalog +
 *     ObservationMath.computeDeepSkyVisibility) → galaxy / nebula / cluster / star
 *   - solar-system bodies that clear the horizon inside tonight's dark window
 *     (ObservationMath.getPlanetAltitudeCurve peak altitude) → moon / planet.
 *     The Sun is never included: evaluated over the night window its curve
 *     stays below the horizon.
 *   - cached Starlink passes (StarlinkDataService snapshot) → satellite
 *
 * Entries use canonical CEL_TYPES ids, so the filter chips, icons, accents and
 * Type grouping apply to tonight targets exactly as they do to the event list.
 * Never throws — returns [] when the catalog/math bridges are absent.
 */
function _celestialPanelTonightTargets(ctx, enrichedSky, starlinkCached, atDate) {
  // Deep-sky objects that are actually well placed tonight.
  var out = _celestialPanelDeepSky(ctx, enrichedSky, atDate).filter(function (d) { return d.wellPlaced; });
  // "Tonight" in the sense of the hero's focus: passes only exist for the next
  // 24 h, so a future night must not borrow tonight's list.
  var isTonight = !atDate || _celIsSameDay(atDate, new Date());

  // ── Solar-system bodies: peak altitude reached inside the night window.
  // 20° keeps the list meaningful (bright bodies only need to clear haze);
  // deep-sky entries above already carry their own 30°/airmass gate.
  var SOLAR_BODIES = ['Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
  var SOLAR_MIN_ALT = 20;
  try {
    var hasCoords = typeof ctx.lat === 'number' && typeof ctx.lon === 'number' &&
      !isNaN(ctx.lat) && !isNaN(ctx.lon);
    if (hasCoords && typeof window !== 'undefined' && window.ObservationMath &&
        typeof window.ObservationMath.getPlanetAltitudeCurve === 'function') {
      for (var b = 0; b < SOLAR_BODIES.length; b++) {
        var body = SOLAR_BODIES[b];
        var refDate = atDate || ctx.tripStart || new Date();
    var curve = window.ObservationMath.getPlanetAltitudeCurve(body, ctx.lat, ctx.lon, refDate);
        if (!curve || typeof curve.maxAlt !== 'number' || curve.maxAlt < SOLAR_MIN_ALT) continue;
        out.push({
          name: body,
          type: body === 'Moon' ? 'moon' : 'planet',
          magnitude: null,
          constellation: '',
          altNow: null,
          bestAlt: Math.round(curve.maxAlt * 10) / 10,
          visibleTonight: true,
          wellPlaced: true,
          moonOk: true,
          advisory: null,
          moonIllumPct: null,
          windowStart: null,
          windowEnd: null
        });
      }
    }
  } catch (_) { /* solar-system additions are best-effort */ }

  // ── Starlink passes from the cached snapshot (max 3 keeps the grid calm).
  try {
    var passes = (starlinkCached && starlinkCached.passes && Array.isArray(starlinkCached.passes.passes))
      ? starlinkCached.passes.passes : [];
    var nowMs = Date.now();
    var added = 0;
    for (var p = 0; p < passes.length && added < 3; p++) {
      var rawTime = passes[p].timeMs != null ? passes[p].timeMs : passes[p].time;
      var passMs = (typeof rawTime === 'number') ? rawTime : Date.parse(rawTime);
      out.push({
        name: passes[p].name,
        type: 'satellite',
        magnitude: null,
        constellation: '',
        altNow: null,
        bestAlt: (typeof passes[p].maxElev === 'number') ? Math.round(passes[p].maxElev) : null,
        visibleTonight: isFinite(passMs) ? passMs >= nowMs : true,
        wellPlaced: true,
        moonOk: true,
        advisory: null,
        moonIllumPct: null,
        windowStart: null,
        windowEnd: null
      });
      added++;
    }
  } catch (_) { /* Starlink additions are best-effort */ }

  // ── Tracked-satellite passes (ISS, CSS, HST…) from the cached snapshot. They
  // are the same kind of object as a Starlink pass, so they belong in the same
  // tonight list (user report 2026-12-10: Visible Tonight must cover satellites
  // such as ISS, not just Starlink). Max 3 keeps the grid calm; objects the
  // reader hid stay hidden.
  try {
    var trackedSnap = null;
    if (isTonight && typeof window !== 'undefined' && window.TrackedSatellitesService &&
        typeof window.TrackedSatellitesService.getCached === 'function') {
      trackedSnap = window.TrackedSatellitesService.getCached();
    }
    var trackedPasses = (trackedSnap && Array.isArray(trackedSnap.passes)) ? trackedSnap.passes : [];
    var nowTracked = Date.now();
    var trackedAdded = 0;
    for (var tp = 0; tp < trackedPasses.length && trackedAdded < 3; tp++) {
      var tpMs = _celPassMs(trackedPasses[tp]);
      if (isFinite(tpMs) && tpMs < nowTracked) continue;
      if (trackedPasses[tp] && trackedPasses[tp].noradId && _celIsTypeHidden('tracked-sat:' + trackedPasses[tp].noradId)) continue;
      out.push({
        name: trackedPasses[tp].name,
        type: 'tracked-satellite',
        magnitude: null,
        constellation: '',
        altNow: null,
        bestAlt: (typeof trackedPasses[tp].maxElev === 'number') ? Math.round(trackedPasses[tp].maxElev) : null,
        visibleTonight: isFinite(tpMs) ? tpMs >= nowTracked : true,
        wellPlaced: true,
        moonOk: true,
        advisory: null,
        moonIllumPct: null,
        windowStart: null,
        windowEnd: null
      });
      trackedAdded++;
    }
  } catch (_) { /* tracked additions are best-effort */ }

  out.sort(function (a, b) {
    if (a.visibleTonight !== b.visibleTonight) return a.visibleTonight ? -1 : 1;
    return (b.bestAlt || 0) - (a.bestAlt || 0);
  });
  return out.slice(0, 12);
}

/**
 * HTML for the "Visible Tonight" collapsible block (full view only).
 * Nested inside the consolidated .cel-solar-context card so tonight's sky
 * surfaces live in one place; the tile grid stays collapsed until disclosed
 * so the card keeps its compact height. Uses a native <details>/<summary>
 * disclosure (no wiring) because the panel body also renders through
 * getContent() in hosts that never run mount()'s event handlers.
 *
 * Each tile carries `data-cat` (its canonical type) so the .cel-filters chips
 * filter this grid too — that is the "unless the user uses cel-filters" half of
 * the request. A hidden .cel-deepsky-empty note is revealed by _applyCelFilter
 * when the active chip matches none of tonight's targets.
 *
 * @param {Array} targets - every visible-tonight target (all categories).
 * @param {object} S - i18n resolver.
 */
function _celestialPanelTonightHtml(targets, S, tonightEvents) {
  if (!targets || !targets.length) {
    if (!tonightEvents || !tonightEvents.length) return '';
  }
  targets = targets || [];
  tonightEvents = tonightEvents || [];
  var html = '<div class="cel-deepsky-section">'
    + '<div class="cel-deepsky-grid">';
  for (var i = 0; i < targets.length; i++) {
    var d = targets[i];
    // Canonical taxonomy drives the tile icon + the localized type label, so a
    // new category never needs a hand-maintained icon map here again.
    var tmeta = _celTypeMeta(d.type);
    var badge = (d.advisory === 'moon-bright')
      ? '<span class="cel-deepsky-badge cel-deepsky-badge-warn"><span aria-hidden="true">' + _celSvg('svgMoon','🌙') + '</span> ' + _escCele(S.t('panel.celestial.moonBright', 'Moon bright — wait for new moon')) + '</span>'
      : '';
    var mag = (typeof d.magnitude === 'number') ? d.magnitude.toFixed(1) + ' mag' : '';
    var alt = d.bestAlt != null ? d.bestAlt + '°' : '';
    var typeLabel = tmeta ? S.t(tmeta.chipKey, tmeta.chipLabel) : '';
    var meta = [typeLabel, mag, alt, d.constellation ? _escCele(d.constellation) : ''].filter(Boolean).join(' · ');
    html += '<div class="cel-deepsky-tile cel-item-clickable" data-cat="' + _escCele(d.type || '') + '" data-target-idx="' + i + '" role="button" tabindex="0">'
      + '<div class="cel-deepsky-tile-top">'
        + '<span class="cel-deepsky-icon" aria-hidden="true">' + _celTypeIconSvg(d.type, d, (tmeta ? tmeta.icon : '🔭')) + '</span>'
        + '<span class="cel-deepsky-name">' + _escCele(d.name) + '</span>'
      + '</div>'
      + '<div class="cel-deepsky-meta">' + meta + '</div>'
      + badge
      + '</div>';
  }
  html += '</div>';
  html += '<div class="cel-deepsky-empty" hidden>' + _escCele(S.t('panel.celestial.noTonightTargets', 'No objects for this filter tonight')) + '</div>'
    + '</div>';
  return html;
}

/**
 * Render the Starlink fleet stats + next passes card into the panel's
 * placeholder container (async — fired from mount()). Degrades silently
 * to the cached snapshot or hides the card entirely when unavailable.
 */
// Day focus for the hero's inline stepper: 0 = today, N = N days ahead. The
// Tonight card (counts, Next Up, Visible Tonight) renders for this day, so the
// stepper and the card it heads can never disagree. Reset on unmount so a
// reopened panel starts at today.
var _celDayOffset = 0;

/** Start of the focused calendar day (local midnight). */
function _celDayFocusDate() {
  var d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + _celDayOffset);
  return d;
}

/** Short, locale-aware "Month day" label ("Dec 13" / "13 dic"). */
function _celDayFocusLabel(date) {
  var locale = 'en';
  try {
    var stored = window.localStorage && window.localStorage.getItem('td_locale');
    if (stored === 'es') locale = 'es';
    else if (stored !== 'en' && typeof navigator !== 'undefined' && navigator && navigator.language) {
      if (String(navigator.language).slice(0, 2).toLowerCase() === 'es') locale = 'es';
    }
  } catch (_) {}
  try {
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(date);
  } catch (_) {
    return date.getMonth() + 1 + '/' + date.getDate();
  }
}

/**
 * Inline day stepper for the hero, in the Sky panel's shape (‹ Today · Dec 13 ›).
 * Backwards stops at today; forward covers the event list's practical horizon.
 */
function _celDayNavHtml(S) {
  var date = _celDayFocusDate();
  var dayLabel = _celDayOffset === 0
    ? S.t('panel.sky.today', 'Today')
    : (_celDayOffset === 1 ? S.t('panel.sky.tomorrow', 'Tomorrow') : _celDayFocusLabel(date));
  var label = dayLabel + ' · ' + _celDayFocusLabel(date);
  var prevDisabled = _celDayOffset <= 0;
  var nextDisabled = _celDayOffset >= CEL_DAY_FOCUS_MAX;
  return '<span class="lunar-nav-inline sky-nav-inline cel-day-nav">'
    + '<button class="lunar-nav-btn sky-nav-bar-btn" id="cel-day-prev" type="button"'
      + ' aria-label="' + _escCele(S.t('panel.celestial.prevDay', 'Previous day')) + '"'
      + (prevDisabled ? ' disabled aria-disabled="true"' : '') + '>' + _celSvg('svgChevronLeft', '‹') + '</button>'
    + '<span class="lunar-hero-day-label sky-nav-bar-label">' + _escCele(label) + '</span>'
    + '<button class="lunar-nav-btn sky-nav-bar-btn sky-nav-bar-btn--right" id="cel-day-next" type="button"'
      + ' aria-label="' + _escCele(S.t('panel.celestial.nextDay', 'Next day')) + '"'
      + (nextDisabled ? ' disabled aria-disabled="true"' : '') + '>' + _celSvg('svgChevronRight', '›') + '</button>'
    + '</span>';
}

/** How far ahead the day stepper goes (the event list's practical horizon). */
var CEL_DAY_FOCUS_MAX = 14;

/**
 * The soonest event at or after `sinceMs` (default: now).
 *
 * The event list is ordered for READING — provider events first, then the
 * locally derived objects (constellations, planets), then satellite passes — so
 * its head is not the next thing in the sky. `events[0]` advertised a NEO two
 * hours out while an ISS pass left in one (user report 2026-12-10). Satellite
 * passes are already in this list, so they compete on time with everything else.
 */
function _celNextUpEvent(events, sinceMs) {
  if (!events || !events.length) return null;
  var best = null;
  var bestMs = Infinity;
  var nowMs = typeof sinceMs === 'number' ? sinceMs : Date.now();
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (!ev || !ev.date) continue;
    var ms = (ev.date instanceof Date) ? ev.date.getTime() : Date.parse(ev.date);
    if (!isFinite(ms) || ms < nowMs || ms >= bestMs) continue;
    bestMs = ms;
    best = ev;
  }
  // Nothing dated ahead (a stale-only list): keep the list's own head so the
  // spotlight never goes blank.
  return best || events[0] || null;
}

/** Epoch ms for a pass's `timeMs`/`time`, or NaN. */
function _celPassMs(pass) {
  if (!pass) return NaN;
  var t = pass.timeMs != null ? pass.timeMs : pass.time;
  return (typeof t === 'number') ? t : Date.parse(t);
}

/** Future passes from a Starlink snapshot (never throws). */
function _celSatStarlinkPasses(data) {
  var out = [];
  try {
    var raw = (data && data.passes && Array.isArray(data.passes.passes)) ? data.passes.passes : [];
    var nowMs = Date.now();
    for (var i = 0; i < raw.length; i++) {
      var ms = _celPassMs(raw[i]);
      if (isFinite(ms) && ms < nowMs) continue;
      out.push(raw[i]);
    }
  } catch (_) { /* best-effort */ }
  return out;
}

/** Future tracked-satellite passes, minus the objects the user hid. */
function _celSatTrackedPasses(data) {
  var out = [];
  try {
    var raw = (data && Array.isArray(data.passes)) ? data.passes : [];
    var nowMs = Date.now();
    for (var i = 0; i < raw.length; i++) {
      var ms = _celPassMs(raw[i]);
      if (isFinite(ms) && ms < nowMs) continue;
      if (raw[i] && raw[i].noradId && _celIsTypeHidden('tracked-sat:' + raw[i].noradId)) continue;
      out.push(raw[i]);
    }
  } catch (_) { /* best-effort */ }
  return out;
}

/**
 * Both satellite snapshots in one bundle: the row and its sheet read the SAME
 * numbers, and either snapshot may be missing (its service may not have
 * answered yet). Fills from the services' caches when a snapshot is absent.
 */
function _celSatellitesBundle(sl, tr) {
  if (!sl && typeof window !== 'undefined' && window.StarlinkDataService && typeof window.StarlinkDataService.getCached === 'function') {
    try { sl = window.StarlinkDataService.getCached() || null; } catch (_) { sl = null; }
  }
  if (!tr && typeof window !== 'undefined' && window.TrackedSatellitesService && typeof window.TrackedSatellitesService.getCached === 'function') {
    try { tr = window.TrackedSatellitesService.getCached() || null; } catch (_) { tr = null; }
  }
  return {
    starlink: sl || null,
    tracked: tr || null,
    fleet: (sl && sl.fleet) ? sl.fleet : null,
    starlinkPasses: _celSatStarlinkPasses(sl),
    trackedPasses: _celSatTrackedPasses(tr)
  };
}

/** The soonest pass of EITHER kind, so the row never advertises a later one. */
function _celSatNextPass(bundle) {
  var best = null, bestMs = Infinity;
  var groups = [bundle.trackedPasses, bundle.starlinkPasses];
  for (var g = 0; g < groups.length; g++) {
    for (var i = 0; i < groups[g].length; i++) {
      var ms = _celPassMs(groups[g][i]);
      if (!isFinite(ms) || ms >= bestMs) continue;
      bestMs = ms;
      best = groups[g][i];
    }
  }
  return best;
}

/**
 * ONE satellites summary row for the Tonight card.
 *
 * Starlink and the tracked objects (ISS, CSS, HST…) are the same thing to a
 * reader — hardware crossing the sky — and two summary rows made them look like
 * two systems (user request 2026-12-10: combine them). The row carries both
 * counts plus the soonest pass of EITHER kind, and its sheet lists both.
 *
 * Emitted only when it can carry content: a fleet snapshot, a Starlink pass or a
 * tracked pass. `window._celSatellitesDetailData` keeps the exact bundle the row
 * counted, so the sheet cannot disagree with the row that opened it.
 */
function _celestialPanelSatellitesHtml(sl, tr, S) {
  var bundle = _celSatellitesBundle(sl, tr);
  if (!bundle.fleet && !bundle.starlinkPasses.length && !bundle.trackedPasses.length) return '';
  try { if (typeof window !== 'undefined') window._celSatellitesDetailData = bundle; } catch (_) {}
  var next = _celSatNextPass(bundle);
  var when = '';
  if (next) {
    try {
      when = new Date(_celPassMs(next)).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (_) { when = ''; }
  }
  // "0 in orbit" would be a false claim when only the tracked snapshot answered,
  // so the orbit count is dropped from the row rather than guessed.
  var summary = bundle.fleet
    ? _escCele(S.t('panel.celestial.satellitesSummary', '{s} Starlink · {t} tracked · {n} in orbit')
      .replace('{s}', String(bundle.starlinkPasses.length))
      .replace('{t}', String(bundle.trackedPasses.length))
      .replace('{n}', (bundle.fleet.inOrbit || 0).toLocaleString()))
    : _escCele(S.t('panel.celestial.satellitesSummaryShort', '{s} Starlink · {t} tracked')
      .replace('{s}', String(bundle.starlinkPasses.length))
      .replace('{t}', String(bundle.trackedPasses.length)));
  var nextLine = next
    ? (_escCele(S.t('panel.celestial.starlinkNextPass', 'Next pass')) + ': ' + _escCele(next.name) + ' ' + _escCele(when) + ' · ' + _escCele(String(next.maxElev || '')) + '°')
    : '';
  var title = _escCele(S.t('panel.celestial.satellites', 'Satellites'));
  return '<button type="button" class="cel-starlink-summary cel-satellites-open-detail" data-cel-satellites-open="1" aria-label="' + title + '">'
    + '<span class="cel-starlink-toggle-ico" aria-hidden="true">' + _celSvg('svgRadio', '🛰️') + '</span>'
    + '<span class="cel-starlink-toggle-body">'
    +   '<span class="cel-starlink-toggle-title">' + title + '</span>'
    +   '<span class="cel-starlink-toggle-sub">' + summary + (nextLine ? ' · ' + nextLine : '') + '</span>'
    + '</span>'
    + '<span class="cel-starlink-chevron" aria-hidden="true">›</span>'
    + '</button>';
}

var CEL_VIS_KEY = 'cel_visibility_v1';
function _celVisLoad() {
  try {
    var raw = window.localStorage && window.localStorage.getItem(CEL_VIS_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) { return []; }
}
function _celVisHiddenSet() {
  var arr = _celVisLoad();
  var set = {};
  for (var i = 0; i < arr.length; i++) set[String(arr[i])] = true;
  return set;
}
function _celIsTypeHidden(typeId) {
  return !!_celVisHiddenSet()[String(typeId || '')];
}
/**
 * Open the ONE settings surface for this panel's filters: the registered
 * `celestial-outlook-config` panel. That panel writes both `ne_cat_*` (the
 * dashboard card) and `cel_visibility_v1` (this panel), so the two surfaces
 * cannot disagree about what is visible.
 *
 * It STACKS over this panel (openSubPanel), it does not replace it: closing the
 * sheet has to hand the reader back to the Celestial Outlook they were reading,
 * not to an empty inspector (user request 2026-12-10: "don't close the celestial
 * outlook panel when we click here"). `mountPanel` remains the fallback for a
 * shell with no stacking support.
 *
 * This used to fall back to a bespoke `celestial-visibility` dialog. That dialog
 * could never open — `openSubPanel` returns null for an unregistered id, and it
 * passed `content:` where the shell reads `props.html` — and it re-listed the
 * config panel's own visibility rows. Removed rather than repaired: a second
 * settings surface is how the two drifted apart in the first place.
 */
function _celOpenVisibilityConfig() {
  try {
    var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
    if (insp && typeof insp.openSubPanel === 'function') {
      var overlay = insp.openSubPanel('celestial-outlook-config', {
        title: _celT(window._sharedPanel, 'panel.celestial.categoriesVisibility', 'Categories & visibility')
      });
      if (overlay) return;
    }
    // No stacking in this shell: still the one settings surface, at the cost of
    // the panel underneath. Returns false only when unregistered or its plugin
    // is disabled.
    if (insp && typeof insp.mountPanel === 'function' && insp.mountPanel('celestial-outlook-config') !== false) return;
  } catch (_) { /* fall through to the toast */ }
  try {
    if (typeof window !== 'undefined' && window.globalShowToast) {
      window.globalShowToast(_celT(window._sharedPanel, 'preferences.inspector.unavailable', 'Right panel not available'), 'warn');
    }
  } catch (_) {}
}

/** ONE pass row, shared by the tracked and Starlink sections of the sheet. */
function _celSatPassRowHtml(pass, S, withVisibility, kind, idx) {
  var when = '';
  try {
    when = new Date(_celPassMs(pass)).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (_) { when = ''; }
  var meta = String(pass.maxElev || '') + '° · ' + _celCompassDir(pass.azimuth) + ' · ' + (pass.durationMin || '') + 'min';
  if (withVisibility) {
    meta += ' · ' + (pass.visible ? _celT(S, 'panel.celestial.passVisible', 'Visible pass') : _celT(S, 'panel.celestial.passNotVisible', 'Not visible'));
  }
  return '<div class="cel-starlink-pass cel-starlink-pass--clickable" role="button" tabindex="0" data-cel-sat-kind="' + _escCele(kind) + '" data-cel-sat-idx="' + String(idx) + '">'
    + '<span class="cel-starlink-pass-name">' + _escCele(pass.name) + '</span>'
    + '<span class="cel-starlink-pass-when">' + _escCele(when) + '</span>'
    + '<span class="cel-starlink-pass-meta">' + _escCele(meta) + '</span>'
    + '</div>';
}

/**
 * The ONE satellites sheet, behind the merged row: tracked objects, Starlink
 * fleet and re-entries grouped into tabs (ordered by date/time). Rows are
 * clickable to open a detail subpanel.
 */
function _openSatellitesDetail() {
  if (typeof window === 'undefined' || !window.globalRightInspector || typeof window.globalRightInspector.openSubPanel !== 'function') return;
  var S = window._sharedPanel;
  var stored = window._celSatellitesDetailData || null;
  var bundle = _celSatellitesBundle(stored && stored.starlink, stored && stored.tracked);
  var tracked = bundle.trackedPasses.slice().sort(function (a, b) { return _celPassMs(a) - _celPassMs(b); });
  var starlink = bundle.starlinkPasses.slice().sort(function (a, b) { return _celPassMs(a) - _celPassMs(b); });
  var reEntries = (bundle.starlink && bundle.starlink.reEntries && Array.isArray(bundle.starlink.reEntries))
    ? bundle.starlink.reEntries.slice()
    : [];
  try {
    window._celSatellitesDetailSorted = { tracked: tracked, starlink: starlink, reEntries: reEntries };
  } catch (_) {}
  var html = '<div class="cel-detail-body cel-starlink-detail cel-sat-tabs-root">';

  // Tabs header
  var tabs = [];
  if (tracked.length) tabs.push({ id: 'tracked', label: _celT(S, 'panel.celestial.satellitesTracked', 'Tracked objects') + ' (' + tracked.length + ')' });
  if (starlink.length) tabs.push({ id: 'starlink', label: _celT(S, 'panel.celestial.starlinkFleet', 'Starlink fleet') + ' (' + starlink.length + ')' });
  if (reEntries.length) tabs.push({ id: 'reentries', label: '🔥 ' + _celT(S, 'panel.celestial.starlinkReentry', 'Re-entries') + ' (' + reEntries.length + ')' });
  if (tabs.length > 1) {
    html += '<div class="cel-sat-tabs" role="tablist" aria-label="' + _escCele(_celT(S, 'panel.celestial.satellites', 'Satellites')) + '">';
    for (var ti = 0; ti < tabs.length; ti++) {
      var t = tabs[ti];
      var active = ti === 0 ? ' true' : 'false';
      html += '<button type="button" class="cel-sat-tab' + (ti === 0 ? ' is-active' : '') + '" role="tab" aria-selected="' + active + '" data-cel-sat-tab="' + _escCele(t.id) + '">' + _escCele(t.label) + '</button>';
    }
    html += '</div>';
  }

  // Tracked tab
  if (tracked.length) {
    html += '<div class="cel-sat-tabpanel" data-cel-sat-panel="tracked">';
    html += '<div class="cel-starlink-passes-title"><span aria-hidden="true">' + _celSvg('svgRadio', '🛰️') + '</span> ' + _escCele(_celT(S, 'panel.celestial.satellitesTracked', 'Tracked objects')) + '</div><div>';
    for (var tt = 0; tt < tracked.length; tt++) {
      html += _celSatPassRowHtml(tracked[tt], S, true, 'tracked', tt);
    }
    html += '</div></div>';
  }

  // Starlink tab
  if (starlink.length) {
    html += '<div class="cel-sat-tabpanel"' + (tracked.length ? ' hidden' : '') + ' data-cel-sat-panel="starlink">';
    if (bundle.fleet) {
      html += '<div class="cel-starlink-stats">'
        + '<div class="cel-starlink-stat"><div class="v v--accent">' + (bundle.fleet.total || 0).toLocaleString() + '</div><div class="l">' + _escCele(_celT(S, 'panel.celestial.starlinkTotal', 'Launched')) + '</div></div>'
        + '<div class="cel-starlink-stat"><div class="v">' + (bundle.fleet.inOrbit || 0).toLocaleString() + '</div><div class="l">' + _escCele(_celT(S, 'panel.celestial.starlinkInOrbit', 'In orbit')) + '</div></div>'
        + '<div class="cel-starlink-stat"><div class="v v--warning">' + (bundle.fleet.reEntered || 0).toLocaleString() + '</div><div class="l">' + _escCele(_celT(S, 'panel.celestial.starlinkReentered', 'Re-entered')) + '</div></div>'
        + '</div>';
    }
    html += '<div class="cel-starlink-passes-title"><span aria-hidden="true">' + _celSvg('svgSparkle', '✨') + '</span> ' + _escCele(_celT(S, 'panel.celestial.starlinkFleet', 'Starlink fleet')) + '</div><div>';
    for (var sp = 0; sp < starlink.length; sp++) {
      html += _celSatPassRowHtml(starlink[sp], S, false, 'starlink', sp);
    }
    html += '</div></div>';
  }

  // Re-entries tab
  if (reEntries.length) {
    html += '<div class="cel-sat-tabpanel"' + (tracked.length || starlink.length ? ' hidden' : '') + ' data-cel-sat-panel="reentries">';
    html += '<div class="cel-starlink-reentry-title">🔥 ' + _escCele(_celT(S, 'panel.celestial.starlinkReentry', 'Re-entries in progress')) + '</div><div>';
    for (var rr = 0; rr < reEntries.length; rr++) {
      var re = reEntries[rr];
      html += '<div class="cel-starlink-reentry cel-starlink-reentry--clickable" role="button" tabindex="0" data-cel-sat-reentry-idx="' + rr + '"><span>' + _escCele(re.name || '') + '</span><span class="cel-starlink-reentry-meta">' + _escCele((re.epoch || '').slice(0, 10)) + '</span></div>';
    }
    html += '</div></div>';
  }

  if (!tracked.length && !starlink.length && !reEntries.length) {
    html += '<div class="cel-detail-desc">' + _escCele(_celT(S, 'panel.celestial.starlinkNoData', 'Starlink data is not available right now.')) + '</div>';
  }
  html += '</div>';
  window.globalRightInspector.openSubPanel('satellites-detail', {
    title: _celT(S, 'panel.celestial.satellites', 'Satellites'),
    icon: '🛰️',
    props: { html: html }
  });
}

function _openSatPassDetail(kind, idx) {
  var S = window._sharedPanel;
  var data = window._celSatellitesDetailSorted || { tracked: [], starlink: [], reEntries: [] };
  var pass = null;
  if (kind === 'tracked') pass = data.tracked[idx];
  else if (kind === 'starlink') pass = data.starlink[idx];
  if (!pass) return;
  var when = '';
  try { when = new Date(_celPassMs(pass)).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (_) { when = ''; }
  var html = '<div class="cel-detail-body">'
    + '<div class="cel-detail-title">' + _escCele(pass.name || '') + '</div>'
    + (when ? '<div class="cel-detail-desc">' + _escCele(when) + '</div>' : '')
    + '<div class="cel-detail-desc">Max elevation: ' + _escCele(String(pass.maxElev != null ? pass.maxElev : '—')) + '° · Direction: ' + _escCele(_celCompassDir(pass.azimuth) || '—')
    + ' (az ' + _escCele(String(pass.azimuth != null ? Math.round(pass.azimuth) : '—')) + '°) · Duration: ' + _escCele(String(pass.durationMin != null ? pass.durationMin : '—')) + ' min'
    + (kind === 'tracked' ? ' · ' + (pass.visible ? _escCele(_celT(S, 'panel.celestial.passVisible', 'Visible pass')) : _escCele(_celT(S, 'panel.celestial.passNotVisible', 'Not visible'))) : '')
    + '</div>'
    + '</div>';
  try {
    if (window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('satellite-pass-detail', { title: pass.name || _celT(S, 'panel.celestial.satellites', 'Satellites'), icon: '🛰️', props: { html: html } });
    }
  } catch (_) {}
}
function _openSatReentryDetail(idx) {
  var S = window._sharedPanel;
  var data = window._celSatellitesDetailSorted || { reEntries: [] };
  var re = data.reEntries[idx];
  if (!re) return;
  var html = '<div class="cel-detail-body">'
    + '<div class="cel-detail-title">' + _escCele(re.name || 'Re-entry') + '</div>'
    + '<div class="cel-detail-desc">' + _escCele(_celT(S, 'panel.celestial.starlinkReentry', 'Re-entry')) + (re.epoch ? ' · ' + _escCele(String(re.epoch).slice(0, 10)) : '') + '</div>'
    + '</div>';
  try {
    if (window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('satellite-reentry-detail', { title: re.name || 'Re-entry', icon: '🔥', props: { html: html } });
    }
  } catch (_) {}
}

if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('click', function (ev) {
    var btn = ev && ev.target && ev.target.closest ? ev.target.closest('[data-cel-satellites-open]') : null;
    if (btn) { if (ev.preventDefault) ev.preventDefault(); _openSatellitesDetail(); return; }
    // Satellites detail tabs
    var satTab = ev && ev.target && ev.target.closest ? ev.target.closest('[data-cel-sat-tab]') : null;
    if (satTab) {
      if (ev.preventDefault) ev.preventDefault();
      var root = satTab.closest('.cel-sat-tabs-root');
      if (!root) return;
      var tabId = satTab.getAttribute('data-cel-sat-tab');
      var tabs = root.querySelectorAll('[data-cel-sat-tab]');
      for (var i = 0; i < tabs.length; i++) {
        var isOn = tabs[i].getAttribute('data-cel-sat-tab') === tabId;
        tabs[i].classList.toggle('is-active', isOn);
        tabs[i].setAttribute('aria-selected', isOn ? 'true' : 'false');
      }
      var panels = root.querySelectorAll('[data-cel-sat-panel]');
      for (var j = 0; j < panels.length; j++) {
        panels[j].hidden = panels[j].getAttribute('data-cel-sat-panel') !== tabId;
      }
      return;
    }
    // Satellite pass click
    var satPass = ev && ev.target && ev.target.closest ? ev.target.closest('[data-cel-sat-kind]') : null;
    if (satPass) {
      if (ev.preventDefault) ev.preventDefault();
      var kind = satPass.getAttribute('data-cel-sat-kind');
      var pidx = parseInt(satPass.getAttribute('data-cel-sat-idx'), 10);
      if (!isNaN(pidx)) _openSatPassDetail(kind, pidx);
      return;
    }
    // Re-entry click
    var satRe = ev && ev.target && ev.target.closest ? ev.target.closest('[data-cel-sat-reentry-idx]') : null;
    if (satRe) {
      if (ev.preventDefault) ev.preventDefault();
      var ridx = parseInt(satRe.getAttribute('data-cel-sat-reentry-idx'), 10);
      if (!isNaN(ridx)) _openSatReentryDetail(ridx);
      return;
    }
    var visBtn = ev && ev.target && ev.target.closest ? ev.target.closest('#cel-visibility-btn') : null;
    if (visBtn) { if (ev.preventDefault) ev.preventDefault(); ev.stopPropagation(); var pop = document.getElementById('cel-overflow-popover'); if (pop) pop.hidden = true; _celOpenVisibilityConfig(); return; }
    var tile = ev && ev.target && ev.target.closest ? ev.target.closest('.cel-deepsky-tile[data-target-idx]') : null;
    if (!tile) return;
    var idx = parseInt(tile.getAttribute('data-target-idx'), 10);
    var targets = (typeof window !== 'undefined' && window._celTonightTargets) ? window._celTonightTargets : null;
    if (isNaN(idx) || !targets || !targets[idx]) return;
    if (ev.preventDefault) ev.preventDefault();
    var t = targets[idx];
    _openCelestialEventDetail(_celTonightTileEvent(t, window._sharedPanel));
  });
  document.addEventListener('keydown', function (ev) {
    if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    var satPass = ev.target && ev.target.closest ? ev.target.closest('[data-cel-sat-kind]') : null;
    if (satPass) { ev.preventDefault(); var kind = satPass.getAttribute('data-cel-sat-kind'); var pidx = parseInt(satPass.getAttribute('data-cel-sat-idx'), 10); if (!isNaN(pidx)) _openSatPassDetail(kind, pidx); return; }
    var satRe = ev.target && ev.target.closest ? ev.target.closest('[data-cel-sat-reentry-idx]') : null;
    if (satRe) { ev.preventDefault(); var ridx = parseInt(satRe.getAttribute('data-cel-sat-reentry-idx'), 10); if (!isNaN(ridx)) _openSatReentryDetail(ridx); return; }
    var tile = ev.target && ev.target.closest ? ev.target.closest('.cel-deepsky-tile[data-target-idx]') : null;
    if (!tile) return;
    var idx = parseInt(tile.getAttribute('data-target-idx'), 10);
    var targets = (typeof window !== 'undefined' && window._celTonightTargets) ? window._celTonightTargets : null;
    if (isNaN(idx) || !targets || !targets[idx]) return;
    ev.preventDefault();
    var t = targets[idx];
    _openCelestialEventDetail(_celTonightTileEvent(t, window._sharedPanel));
  });
}

/** 16-point compass label for an azimuth in degrees. */
function _celCompassDir(azDeg) {
  if (azDeg == null || isNaN(azDeg)) return '';
  var dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(((azDeg % 360) + 360) % 360 / 22.5) % 16];
}

/**
 * The condensed sheet's data-provenance line, in the Lunar panel's shape: one
 * sentence saying where the SKY DATA came from and whether it survives a
 * connection loss.
 *
 * Driven by the PROVIDER PAYLOAD's provenance, never by the rendered event
 * count: the panel always lists locally-computed objects (visible
 * constellations, planets) alongside provider events, so a non-zero count says
 * nothing about whether any sky data was fetched. The payload IS cached on the
 * device — the fetch path writes `td_astro_events_v3` + `td_astro_events_v3_ts`
 * and _celestialPanelReadEvents() reads both back with no live payload — so
 * "available offline" is a fact about this device, and it is only claimed when
 * a stored copy actually exists.
 *
 * @param {{cachedMs: (number|null), hasStoredCopy: boolean, hasLivePayload: boolean}} state
 * @param {{t: Function, locale: string}} deps injected for testing
 * @returns {string}
 */
function _celestialDataStatus(state, deps) {
  var t = deps.t;
  var locale = deps.locale || 'en';
  var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
  var timeLabel = '';
  if (state.cachedMs) {
    var d = new Date(state.cachedMs);
    try {
      timeLabel = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(d);
    } catch (_) {
      timeLabel = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    }
  }
  if (state.hasStoredCopy) {
    if (timeLabel) {
      return t('panel.celestial.statusCached',
        'Sky data updated {time} — stored on this device, available offline.').replace('{time}', timeLabel);
    }
    return t('panel.celestial.statusStored',
      'Sky data stored on this device — available offline.');
  }
  if (state.hasLivePayload) {
    return t('panel.celestial.statusLive',
      'Live sky data — not stored on this device yet, so it will not load offline.');
  }
  return t('panel.celestial.statusLocal',
    'Showing locally computed sky objects — live sky data has not loaded yet.');
}

function _celestialPanelBuildBodyHtml(props) {
  var S = window._sharedPanel;
  var events = _celestialPanelReadEvents();
  // How many events the PROVIDER gave us, captured here before any synthetic
  // entry is appended below. mount() needs this to decide whether to fetch:
  // every later signal is contaminated, because the constellation,
  // planet-visibility, Milky Way, deep-sky and satellite pushes below all fire
  // even with zero provider data (the constellation list alone is never
  // empty), so `events.length` is always truthy by the time mount() sees it.
  var providerEventCount = events.length;
  // Provenance facts, read once. The two cache questions are separate: a
  // payload can be cached without its timestamp, and a live in-memory payload
  // can have neither. `lastApiResult` is the in-memory copy the fetch path
  // fills, so it answers "is there a live payload" without re-reading storage.
  var cachedMs = null;
  var hasStoredCopy = false;
  var hasLivePayload = false;
  try {
    var lar = window.lastApiResult;
    hasLivePayload = !!(lar && lar.weather && Array.isArray(lar.weather.astroEvents) && lar.weather.astroEvents.length);
  } catch (_) {}
  try {
    if (window.localStorage) {
      var storedFreshness = window.localStorage.getItem('td_astro_events_v3_ts');
      if (storedFreshness) {
        // The writer stores String(epochMs), and a numeric string is not a
        // date string — Date.parse('1789…') is NaN, which is why this line
        // could never render a time before. Coerce a number first.
        var asNumber = Number(storedFreshness);
        var freshnessMs = isFinite(asNumber) ? asNumber : Date.parse(storedFreshness);
        if (isFinite(freshnessMs)) cachedMs = freshnessMs;
      }
      // Either cache key counts: _celestialPanelReadEvents() falls back
      // through both, so a panel that rendered from disk HAS a stored copy.
      hasStoredCopy = !!(window.localStorage.getItem('td_astro_events_v3')
        || window.localStorage.getItem('insp_cache_astro_v3'));
    }
  } catch (_) {}

  var sunRows = _celestialPanelReadSunTimes();

  // Base-location context (mirrors the Favourites/Discovery hero pattern) so
  // the celestial hero shows where events are being computed for.
  var missionCtx = _resolveMissionContext();
  var refDate = missionCtx.tripStart || new Date();
  var constells = _celestialVisibleConstellations(missionCtx.lat, refDate, missionCtx.lon, missionCtx.elevation);
  var visiblePlanets = _celestialVisiblePlanets(missionCtx.lat, missionCtx.lon, refDate, missionCtx.elevation);

  // Computed sky payload for position context (RPC-delivered, see
  // src/services/AstroSkyPayload.mjs).
  var enrichedSky = null;
  try {
    if (typeof window !== 'undefined' && window.AstroSkyPayload &&
        typeof window.AstroSkyPayload.read === 'function') {
      enrichedSky = window.AstroSkyPayload.read();
    }
  } catch (_) {}
  // Conjunction events (server/engine-computed planet-planet zero crossings)
  // are intentionally not surfaced in this panel; they rarely fall in the
  // short lookahead and just showed a misleading 0-count chip.
  constells.forEach(function (con) {
    events.push({
      name: con.name,
      type: 'constellation',
      constellation: true,
      circumpolar: !!con.circumpolar,
      proximity: con.proximity,
      bestFrom: con.bestFrom,
      bestTo: con.bestTo,
      date: null
    });
  });
  // Planet visibility entries are generated locally and intentionally have no
  // event date; they remain inspectable in every view while the optional
  // category filter controls only its own generated/server data.
  //
  // NB: this is the PROVIDER count, snapshotted above — not events.length,
  // which by now includes the constellation and planet pushes.
  var hasEvents = providerEventCount > 0;

  // Promote the Milky Way Core entry into the shared collection (always
  // shown — the optional-category toggle was removed).
  if (!events.some(function (event) { return event.type === 'milky-way'; })) {
    events.push({ name: 'Milky Way Core', type: 'milky-way', quality: 'dark-sky', date: null });
  }

  // Summary metrics
  visiblePlanets.forEach(function (planet) {
    events.push({
      name: planet.name,
      type: planet.type,
      planet: planet.type === 'planet',
      icon: planet.icon,
      altitude: planet.altitude,
      nakedEye: planet.nakedEye,
      date: null
    });
  });
  // Deep-sky catalog objects well placed tonight: promoted from the
  // "Visible Tonight" disclosure into the shared event collection so their
  // object types (galaxy / nebula / cluster / star) gain filter chips, Type
  // grouping, and table rows. `deepSkyVisible` is the exact list the
  // disclosure renders, so chip counts and tile counts always agree.
  var deepSkyVisible = _celestialPanelDeepSky(missionCtx, enrichedSky).filter(function (d) { return d.wellPlaced; });
  deepSkyVisible.forEach(function (d) {
    events.push({
      name: d.name,
      type: d.type || 'nebula',
      deepSky: true,
      magnitude: (typeof d.magnitude === 'number') ? d.magnitude : null,
      constellation: d.constellation || '',
      altitude: (typeof d.bestAlt === 'number') ? Math.round(d.bestAlt) : null,
      visibleTonight: !!d.visibleTonight,
      date: null
    });
  });

  // Starlink snapshot (synchronous cache read; mount() refreshes it async).
  // Passes and re-entries become `satellite` events so the Starlink category
  // chip, Type grouping, and table rows cover them. Read once here and reused
  // for the fleet card below. Silent no-op without the service bridge/snapshot.
  var starlinkCached = null;
  try {
    if (typeof window !== 'undefined' && window.StarlinkDataService &&
        typeof window.StarlinkDataService.getCached === 'function') {
      starlinkCached = window.StarlinkDataService.getCached();
    }
  } catch (_) {}
  if (starlinkCached) {
    var nowMs = Date.now();
    var slPasses = (starlinkCached.passes && Array.isArray(starlinkCached.passes.passes)) ? starlinkCached.passes.passes : [];
    for (var slp = 0; slp < slPasses.length; slp++) {
      var slPass = slPasses[slp];
      var slPassDate = _celDate(slPass.timeMs != null ? slPass.timeMs : slPass.time);
      if (!slPassDate || slPassDate.getTime() < nowMs) continue;
      events.push({
        name: slPass.name || 'Starlink',
        type: 'satellite',
        satPass: true,
        date: slPassDate,
        maxElev: (typeof slPass.maxElev === 'number') ? slPass.maxElev : null,
        durationMin: (typeof slPass.durationMin === 'number') ? slPass.durationMin : null,
        azimuth: (typeof slPass.azimuth === 'number') ? slPass.azimuth : null
      });
    }
    var slReEntries = (starlinkCached.reEntries && Array.isArray(starlinkCached.reEntries)) ? starlinkCached.reEntries : [];
    for (var slr = 0; slr < slReEntries.length; slr++) {
      var slReDate = _celDate(slReEntries[slr].epoch) || null;
      if (slReDate && slReDate.getTime() < nowMs) continue;
      events.push({
        name: slReEntries[slr].name || 'Starlink',
        type: 'satellite',
        reEntry: true,
        date: slReDate
      });
    }
  }
  // Tracked satellites (ISS/HST/CSS/BlueWalker 3/ACS 3) — cached snapshot.
  var trackedCachedForEvents = null;
  try {
    if (typeof window !== 'undefined' && window.TrackedSatellitesService && typeof window.TrackedSatellitesService.getCached === 'function') {
      trackedCachedForEvents = window.TrackedSatellitesService.getCached();
    }
  } catch (_) {}
  if (trackedCachedForEvents && Array.isArray(trackedCachedForEvents.passes)) {
    var nowMsTs = Date.now();
    for (var tsp = 0; tsp < trackedCachedForEvents.passes.length; tsp++) {
      var tPass = trackedCachedForEvents.passes[tsp];
      var tPassDate = _celDate(tPass.timeMs != null ? tPass.timeMs : tPass.time);
      if (!tPassDate || tPassDate.getTime() < nowMsTs) continue;
      events.push({
        name: tPass.name || 'Tracked satellite',
        type: 'tracked-satellite',
        satPass: true,
        date: tPassDate,
        maxElev: (typeof tPass.maxElev === 'number') ? tPass.maxElev : null,
        durationMin: (typeof tPass.durationMin === 'number') ? tPass.durationMin : null,
        azimuth: (typeof tPass.azimuth === 'number') ? tPass.azimuth : null,
        noradId: tPass.noradId || '',
        visible: tPass.visible === true
      });
    }
  }

  // Per-type tallies for the filter chips, derived from the same taxonomy.
  var typeCounts = {};
  for (var m = 0; m < events.length; m++) {
    var evtType = events[m].type || 'other';
    typeCounts[evtType] = (typeCounts[evtType] || 0) + 1;
  }
  var meteorCount = typeCounts.meteor || 0;
  var daysToNext = '—';
  for (var n = 0; n < events.length; n++) {
    if (events[n].date) {
      var diff = Math.round((events[n].date.getTime() - Date.now()) / 86400000);
      daysToNext = diff <= 0 ? 0 : diff;
      break;
    }
  }

  // ── Condensed view ──
  var html = '<div class="sheet-condensed"><div class="panel-condensed panel-hero-tint--violet">';
  html += '<div class="panel-data-status cel-data-status" role="status" aria-live="polite">'
    + _escCele(_celestialDataStatus(
      { cachedMs: cachedMs, hasStoredCopy: hasStoredCopy, hasLivePayload: hasLivePayload },
      { t: S.t, locale: _celLocale() }))
    + '</div>';

  // Canonical header: emoji + title. The numeric summary line was removed
  // because the mini-stats row right below already shows the same three
  // figures (Events / Days to next / Showers) — the text sub was a repeat.
  html += '<div class="panel-condensed-header">'
    + '<div class="panel-condensed-emoji">' + (typeof window !== 'undefined' && window.__renderPanelIcon ? window.__renderPanelIcon('celestial', '🔭') : '🔭') + '</div>'
    + '<div class="panel-condensed-title">' + S.t('panel.celestial.title', 'Celestial Outlook') + '</div>'
    + '</div>';

  // Mini stats (3 columns)
  html += '<div class="panel-mini-stats">'
    + '<div class="panel-mini-stat"><div class="v v--accent">' + events.length + '</div><div class="l">' + S.t('panel.celestial.events', 'Events') + '</div></div>'
    + '<div class="panel-mini-stat"><div class="v">' + daysToNext + '</div><div class="l">' + S.t('panel.celestial.daysToNext', 'Days to next') + '</div></div>'
    + '<div class="panel-mini-stat"><div class="v v--warning">' + meteorCount + '</div><div class="l">' + S.t('panel.celestial.showers', 'Showers') + '</div></div>'
    + '</div>';

  // Next Up — featured list
  html += '<div class="panel-featured"><div class="panel-featured-title">' + S.t('panel.celestial.nextUp', 'Next Up') + '</div>';
  if (hasEvents) {
    for (var i = 0; i < Math.min(events.length, 4); i++) {
      var e = events[i];
      html += '<div class="panel-featured-item cel-item-clickable" role="button" tabindex="0" data-event-idx="' + i + '">'
        + '<div class="panel-featured-ico ' + _celAvaCls(e.type) + '">' + (e.type === 'neo' ? _celIcon(e.type, e) : _celTypeIconSvg(e.type, e)) + '</div>'
        + '<div class="panel-featured-body"><div class="panel-featured-name">' + _escCele(e.name) + '</div><div class="panel-featured-cat">' + _escCele(_celDescTranslated(S, e)) + '</div></div>'
        + (e.date ? '<div class="panel-featured-dist">' + _celDateLabel(e.date) + '</div>' : '')
        + '</div>';
    }
  } else {
    html += '<div class="panel-featured-item cel-featured-empty"><div class="panel-featured-name cel-featured-empty-name">' + S.t('panel.celestial.empty', 'No upcoming celestial events.') + '</div></div>';
  }
  html += '</div>';  // close panel-featured

  // Tonight's Sky (condensed tiles) — supplementary block inside condensed
  if (sunRows.length) {
    html += '<div class="cel-sky-section"><div class="cel-sky-title">' + S.t('panel.celestial.tonightSky', 'Tonight\u2019s Sky') + '</div>'
      + '<div class="cel-sky-grid">';
    for (var s = 0; s < sunRows.length; s++) {
      html += '<div class="cel-sky-tile">'
        + '<div class="cel-sky-tile-label">' + sunRows[s][0] + '</div>'
        + '<div class="cel-sky-tile-val">' + _escCele(sunRows[s][1]) + '</div>'
        + '</div>';
    }
    html += '</div></div>';
  }

  // Open full button
  html += '<button class="panel-btn panel-btn-primary panel-open-full-btn" id="celestial-panel-open-full" type="button"><span aria-hidden="true">' + _celSvg('svgExpand', '⛶') + '</span> ' + S.t('panel.celestial.openFull', 'Open Celestial Outlook') + '</button>';

  html += '</div></div>';  // close panel-condensed + sheet-condensed

  // ── Full-only view ──
  // The active view is stamped on the panel root so the MARKUP alone shows
  // exactly one of Cards / Grid / Table. It used to be decided only by the
  // post-mount wiring, which every interrupted mount (the skeleton /
  // cold-cache early return) skips — and the CSS defaults then left the cards
  // view on screen whatever the user had chosen. The wiring still owns the
  // switch; this owns the first paint and any render that stops early.
  html += '<div class="sheet-full-only cel-full-root" data-cel-view="' + _getCelView() + '">';

  // Next event (soonest) — drives the hero spotlight + mode glow
  // The NEXT event is the soonest one still ahead — NOT whatever sits first in
  // the list. The list is grouped for reading (provider events, then synthesized
  // objects, then satellite passes), so `events[0]` was often hours away while
  // an ISS pass left sooner: the hero advertised a NEO 2h out with an ISS pass
  // 1h out (user report 2026-12-10). Satellite passes are already in `events`,
  // so they now win on time like everything else.
  // The hero's day focus drives the whole card: counts, Next Up and Visible
  // Tonight all describe the SAME day, so the stepper and the card beneath it
  // can never disagree (user request 2026-12-10: put the day stepper here and
  // make sure the Tonight block follows it).
  var dayFocusDate = _celDayFocusDate();
  var isTodayFocus = _celDayOffset === 0;
  var nextEv = _celNextUpEvent(events, isTodayFocus ? Date.now() : dayFocusDate.getTime());
  var nextEvMode = nextEv ? (nextEv.type || 'default') : 'default';
  var nextEvCount = nextEv && nextEv.date ? _celCountdownText(nextEv.date.getTime()) : '';

  // Hero banner (canonical + interactive stats + next-event spotlight),
  // wrapped in .cel-hero-zone so the ⋯ overflow menu can anchor to the
  // hero's right edge. The menu is a SIBLING of .cel-hero (not a child)
  // because the hero's overflow:hidden starfield would clip the popover.
  html += '<div class="cel-hero-zone panel-hero-tint--violet">'
    + S.buildHeroBanner({
    classPrefix: 'cel',
    icon: '<img class="sheet-title-icon-img" src="assets/svg/plugins/celestial%20outlook.svg" alt="" aria-hidden="true" draggable="false">',
    title: S.t('panel.celestial.title', 'Celestial Outlook'),
    subtitle: S.t('panel.celestial.subtitle', 'Upcoming events, meteor showers, and moon moments.'),
    mode: nextEvMode,
    // Base-location home pill — renders INSIDE the hero (left of the ⋯
    // button, vertically centered) via buildHeroBanner's sidePill, so it
    // stays anchored to the hero rather than dropping below it. Clicking it
    // opens SetLocation (wired by id).
    sidePill: {
      id: 'cel-hero-home',
      className: missionCtx.name ? '' : 'cel-hero-home-unset',
      label: S.t('panel.celestial.homeBase', 'Home Base'),
      value: missionCtx.name || S.t('panel.celestial.setHome', 'Set home →')
    }
  })
    + '<div class="panel-overflow-wrap" id="cel-overflow-wrap">'
    +   '<button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="cel-overflow-btn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="' + S.t('panel.celestial.moreOptions', 'More options') + '">' + _celSvg('svgMoreHorizontal', '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.5"></circle><circle cx="12" cy="12" r="1.5"></circle><circle cx="19" cy="12" r="1.5"></circle></svg>') + '</button>'
    +   '<div class="panel-overflow-popover" id="cel-overflow-popover" hidden>'
    +     '<div class="panel-overflow-section">'
    +       '<div class="panel-overflow-section-label">' + S.t('panel.celestial.view', 'View') + '</div>'
    +       '<div class="panel-overflow-row">'
    +         _buildCelViewButtons(S, _celViewIdx())
    +       '</div>'
    +     '</div>'
    +     '<div class="panel-overflow-divider"></div>'
    +     '<div class="panel-overflow-section">'
    +       '<div class="panel-overflow-section-label">' + S.t('panel.celestial.groupBy', 'Group by') + '</div>'
    +       '<div class="panel-overflow-row" id="cel-group-row">'
    +         _buildCelGroupButtons(S)
    +       '</div>'
    +     '</div>'
    +     '<div class="panel-overflow-divider"></div>'
    +     '<div class="panel-overflow-section">'
    +       '<div class="panel-overflow-section-label">' + S.t('panel.celestial.range', 'Range') + '</div>'
    +       '<div class="panel-overflow-row panel-overflow-row--wrap" id="cel-range-row">'
    +         _buildCelRangeButtons(S)
    +       '</div>'
    +     '</div>'
    +     '<div class="panel-overflow-divider"></div>'
    +     '<button class="panel-overflow-action" id="cel-visibility-btn" type="button"><span class="panel-overflow-action-icon" aria-hidden="true">' + _celSvg('svgSliders', '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 6h16"></path><path d="M4 12h16"></path><path d="M4 18h16"></path><circle cx="8" cy="6" r="2"></circle><circle cx="16" cy="12" r="2"></circle><circle cx="10" cy="18" r="2"></circle></svg>') + '</span><span>' + S.t('panel.celestial.categoriesVisibility', 'Categories & visibility') + '</span></button>'
    +     '<div class="panel-overflow-divider"></div>'
    +     '<button class="panel-overflow-action" id="cel-add-cal-btn" type="button"><span class="panel-overflow-action-icon" aria-hidden="true">' + _celSvg('svgCalendar', '\uD83D\uDCC5') + '</span><span>' + S.t('panel.celestial.addAllCalendar', 'Export all events to calendar') + '</span></button>'
    +     '<div class="panel-overflow-divider"></div>'
    +     '<button class="panel-overflow-action" id="cel-refresh-btn" type="button"><span class="panel-overflow-action-icon" aria-hidden="true">' + _celSvg('svgRefresh', '\uD83D\uDD04') + '</span><span>' + S.t('panel.celestial.refresh', 'Refresh') + '</span></button>'
    +   '</div>'
    + '</div>'
    + '</div>';  // close cel-hero-zone 

  // Deep-sky "Visible Tonight" (full view): catalog objects above 30° with
  // moon-aware recommendations. Silent no-op when the catalog/math bridges
  // are absent or nothing is well placed. Nested in the consolidated card so
  // the tonights-sky surfaces share one section instead of stacking two tall
  // banner blocks above the event list.
  // The single tonight list (user request): every category visible tonight —
  // deep-sky objects, solar-system bodies, and Starlink passes — replacing the
  // separate "Major Solar System Objects visibility" sub-panel.
  var tonightTargets = _celestialPanelTonightTargets(missionCtx, enrichedSky, isTodayFocus ? starlinkCached : null, dayFocusDate);
  // Publish the EXACT list these tiles index into. The tap-through wiring used
  // to recompute it with `enrichedSky` — a variable that exists only in this
  // function — so the wiring threw a ReferenceError that its own try/catch
  // swallowed: no tile was ever wired, `_celTonightTargets` was never
  // published either, and tapping a Visible Tonight tile did nothing (user
  // report 2026-12-10). One render, one list, one place to read it from.
  try { if (typeof window !== 'undefined') window._celTonightTargets = tonightTargets; } catch (_) {}
  var tonightEvents = [];
  for (var te = 0; te < events.length; te++) {
    if (events[te] && events[te].date && _celIsSameDay(events[te].date, dayFocusDate)) tonightEvents.push(events[te]);
  }
  var tonightHtml = _celestialPanelTonightHtml(tonightTargets, S, tonightEvents);
  // Starlink fleet + passes now lives inside the same consolidated
  // "tonight's sky" card (it used to be a standalone tall block above the
  // filter chips). `starlinkCached` was read above; the placeholder is
  // re-filled async in mount() when the snapshot is cold.
  // The placeholder is only emitted when it can actually carry content
  // (user request: never show an empty Starlink block). With the cached
  // snapshot it renders filled; when only the live service can supply data it
  // is emitted `hidden` and mount()'s async fill reveals it once the payload
  // lands. No payload and no service → no placeholder at all.
  var trackedCached = (typeof window !== 'undefined' && window.TrackedSatellitesService && typeof window.TrackedSatellitesService.getCached === 'function')
    ? window.TrackedSatellitesService.getCached() : null;
  // ONE row for both satellite kinds (user request 2026-12-10): Starlink and the
  // tracked objects are the same thing to a reader, and two summary rows made
  // them look like two systems. Emitted only when it can carry content; when a
  // snapshot is cold the placeholder ships `hidden` and mount()'s one async fill
  // refreshes once the service answers.
  // Pass predictions only cover the next 24 h, so the satellites row belongs to
  // TODAY's view; a future night simply does not know its passes yet.
  var satellitesHtml = isTodayFocus ? _celestialPanelSatellitesHtml(starlinkCached, trackedCached, S) : '';
  var starlinkCanFill = typeof window !== 'undefined' && window.StarlinkDataService
    && typeof window.StarlinkDataService.getStarlinkData === 'function';
  var trackedCanFill = typeof window !== 'undefined' && window.TrackedSatellitesService
    && typeof window.TrackedSatellitesService.getTrackedSatellites === 'function';
  // Starlink availability also decides whether the Starlink filter chip shows.
  var starlinkAvailable = !!(satellitesHtml || starlinkCanFill);
  var satellitesComplete = !!(starlinkCached && starlinkCached.fleet)
    && !!(trackedCached && Array.isArray(trackedCached.passes) && trackedCached.passes.length);
  var satellitesMountHtml = isTodayFocus && (satellitesHtml || starlinkCanFill || trackedCanFill)
    ? '<div id="cel-satellites-mount"' + (satellitesHtml ? '' : ' hidden') + ' data-satellites-rendered="' + (satellitesComplete ? '1' : '0') + '">' + satellitesHtml + '</div>'
    : '';

  // Current & Next events card — the "Tonight" planets summary (current)
  // sits above the moved next-event spotlight (next), so both are one
  // coherent component; the collapsible deep-sky block sits below them as the
  // less time-critical supplementary surface. Renders ABOVE the search
  // toolbar (user request 2026-08: the solar context was moved up from below
  // the toolbar).
  var tonightPeekSummary = _escCele(String(tonightEvents.length)) + ' ' + _escCele(S.t('panel.celestial.tonightEvents', 'events tonight'))
    + ' · ' + _escCele(String(tonightTargets.length)) + ' ' + _escCele(S.t('panel.celestial.visibleObjectsTonight', 'visible objects'));
  // Offset 0 is literally tonight; any other day names itself, so "Tonight"
  // never heads a future night.
  var tonightTitle = isTodayFocus
    ? S.t('panel.celestial.tonightContext', 'Tonight')
    : S.t('panel.celestial.nightOf', 'Night of {date}').replace('{date}', _celDayFocusLabel(dayFocusDate));
  html += '<details class="cel-solar-context"' + (_celTonightContextOpen() ? ' open' : '') + ' aria-label="' + _escCele(S.t('panel.celestial.currentNext', 'Current & next events')) + '">' + '<summary class="cel-solar-context-summary-toggle"><span class="cel-solar-context-icon" aria-hidden="true">' + _celSvg('svgSun', '☀️') + '</span><span class="cel-solar-context-toggle-body"><span class="cel-solar-context-toggle-title"><b>' + _escCele(tonightTitle) + '</b></span><span class="cel-solar-context-toggle-sub">' + tonightPeekSummary + '</span><span class="cel-solar-context-daynav-inline">' + _celDayNavHtml(S) + '</span></span><span class="cel-solar-context-chevron" aria-hidden="true">' + _celSvg('svgChevronDown', '⌄') + '</span></summary>'
    + '<div class="cel-solar-context-body">'
    + (nextEv ? '<div class="cel-hero-spotlight cel-solar-context-next" data-mode="' + _escCele(nextEvMode) + '" role="button" tabindex="0" aria-label="' + _escCele(S.t('panel.celestial.nextUp', 'Next Up')) + ': ' + _escCele(nextEv.name) + '">'
        + '<span class="cel-hero-spot-ico" aria-hidden="true">' + _celTypeIconSvg(nextEv.type, nextEv) + '</span>'
        + '<span class="cel-hero-spot-body">'
        +   '<span class="cel-hero-spot-label">' + S.t('panel.celestial.nextUp', 'Next Up') + '</span>'
        +   '<span class="cel-hero-spot-name">' + _escCele(nextEv.name) + '</span>'
        +   '<span class="cel-hero-spot-meta">'
        +     (nextEv.date ? '<span aria-hidden="true">' + _celSvg('svgCalendar','📅') + '</span> ' + _escCele(_celSpotlightDateLabel(nextEv.date)) : '')
        +     (enrichedSky && enrichedSky.sunAltitude != null ? ' · <span aria-hidden="true">' + _celSvg('svgSun','☀️') + '</span> Alt ' + Math.round(enrichedSky.sunAltitude) + '°' : '')
        +     (enrichedSky && enrichedSky.moon && enrichedSky.moon.altitude != null ? ' · <span aria-hidden="true">' + _celSvg('svgMoon','🌙') + '</span> Alt ' + Math.round(enrichedSky.moon.altitude) + '°' : '')
        +   '</span>'
        + '</span>'
        + '<span class="cel-hero-spot-count" id="cel-hero-countdown" data-ts="' + (nextEv.date ? nextEv.date.getTime() : '') + '">' + _escCele(nextEvCount) + '</span>'
        + '</div>' : '')
    + (sunRows.length ? '<div class="cel-full-sky-bar cel-full-sky-bar--in-context">' + (function(){ var h=''; for (var f = 0; f < sunRows.length; f++) { h += '<div class="cel-full-sky-tile"><div class="cel-full-sky-label">' + sunRows[f][0] + '</div><div class="cel-full-sky-val">' + _escCele(sunRows[f][1]) + '</div></div>'; } return h; })() + '</div>' : '')
    + tonightHtml
    + satellitesMountHtml
    + '</div></details>';

  // Toolbar: search only (⋯ overflow menu lives in the hero zone)
  html += '<div class="cel-full-toolbar">'
    +   '<div class="cel-search-wrap">'
    +     '<span class="cel-search-icon" aria-hidden="true">' + _celSvg('svgSearch', '🔍') + '</span>'
    +     '<input type="text" id="cel-panel-search" placeholder="' + S.t('panel.celestial.search', 'Search events, meteors, eclipses\u2026') + '" class="search-input-canonical" />'
    +   '</div>'
    + '</div>';


  // Category Filter Chips — generated from the canonical taxonomy so the
  // chip order, icon, label, and count can never drift from the Type
  // grouping. 'always' types render even at 0; 'conditional' ones only when
  // they have entries for this location/date (a dead 0-count chip would just
  // add filter-row height and a filter that only ever shows an empty list).
  html += '<div class="cel-filters">'
    + '<button class="chip cel-filter-chip active" data-cat="all" aria-pressed="true"><span aria-hidden="true">' + _celSvg('svgSparkle', '🌌') + '</span> ' + S.t('panel.celestial.all', 'All') + ' (' + events.length + ')</button>';
  for (var ct = 0; ct < CEL_TYPES.length; ct++) {
    var ctype = CEL_TYPES[ct];
    if (ctype.id === 'tracked-satellite') continue; // combined into Satellites chip
    if (ctype.id === 'satellite') {
      var satCombined = (typeCounts['satellite'] || 0) + (typeCounts['tracked-satellite'] || 0);
      var showSat = ctype.chip === 'always' || satCombined > 0 || starlinkAvailable;
      if (showSat) {
        html += '<button class="chip cel-filter-chip" data-cat="satellites" aria-pressed="false"><span aria-hidden="true">' + _celTypeIconSvg('satellite', null, ctype.icon) + '</span> ' + _escCele(S.t('panel.celestial.satellites', 'Satellites')) + ' (' + satCombined + ')</button>';
      }
      continue;
    }
    var ccount = typeCounts[ctype.id] || 0;
    if (ctype.chip === 'always' || ccount > 0) {
      html += '<button class="chip cel-filter-chip" data-cat="' + ctype.id + '" aria-pressed="false"><span aria-hidden="true">' + _celTypeIconSvg(ctype.id, null, ctype.icon) + '</span> ' + S.t(ctype.chipKey, ctype.chipLabel) + ' (' + ccount + ')</button>';
    }
  }
  html += '</div>';

  // ── 3D Flow Cards View Container (Canonical 3D Flow) ──
  var celGroups = _groupCelEvents(events, S);
  html += '<div id="cel-view-cards-container" class="cel-view-cards-container">';
  if (events.length > 0) {
    // Grouped Cards Grid (primary browse view)
    html += '<div class="cel-flow-cards-grid">';
    for (var cfg = 0; cfg < celGroups.length; cfg++) {
      var cfGrp = celGroups[cfg];
      html += '<div class="cel-group-header"><span aria-hidden="true">' + (cfGrp.iconSvg || cfGrp.icon || _celSvg('svgCalendar','📅')) + '</span> ' + _escCele(cfGrp.label) + ' (' + cfGrp.items.length + ')</div>';
      for (var cfj = 0; cfj < cfGrp.items.length; cfj++) {
        var cfEv = cfGrp.items[cfj];
        var cfIdx = events.indexOf(cfEv);
        html += _buildCelFlowCardHtml(cfEv, cfIdx, S, false);
      }
    }
    html += '</div>';
  } else {
    html += '<div class="cel-featured-empty"><div class="cel-featured-empty-name">' + S.t('panel.celestial.empty', 'No upcoming celestial events.') + '</div></div>';
  }
  html += '</div>';

  // Grid View Container (grouping follows the persisted overflow-menu choice)
html += '<div id="cel-view-grid-container" class="cel-card-grid">';
  for (var mg = 0; mg < celGroups.length; mg++) {
    var mgrp = celGroups[mg];
    html += '<div class="cel-group-header"><span aria-hidden="true">' + (mgrp.iconSvg || mgrp.icon || _celSvg('svgCalendar','📅')) + '</span> ' + _escCele(mgrp.label) + ' (' + mgrp.items.length + ')</div>';
    for (var mj = 0; mj < mgrp.items.length; mj++) {
      var ef = mgrp.items[mj];
      var dateStr = _celEventDateStr(ef, S);
      html += '<div class="cel-card cel-item-clickable' + (_celIsToday(ef.date) ? ' cel-is-today' : '') + '" role="button" tabindex="0" data-event-idx="' + (events.indexOf(ef)) + '" data-cat="' + _escCele(ef.type) + '">'
        + '<div>'
        +   '<div class="cel-card-row">'
        +     '<div class="cel-card-row-inner">'
        +       '<div class="cel-card-ava ' + _celAvaCls(ef.type) + '">' + (ef.type === 'neo' ? _celIcon(ef.type, ef) : _celTypeIconSvg(ef.type, ef)) + '</div>'
        +       '<div>'
        +         '<div class="cel-card-name">' + _escCele(ef.name) + '</div>'
        +         '<div class="cel-card-desc">' + _escCele(_celDescTranslated(S, ef)) + '</div>'
        +       '</div>'
        +     '</div>'
        +   '</div>'
        + '</div>'
        + '<div class="cel-card-footer">'
        +   '<span class="cel-card-date"><span aria-hidden="true">' + _celSvg('svgCalendar','📅') + '</span> ' + _escCele(dateStr) + '</span>'
        +   (ef.zhr ? '<span class="cel-card-zhr">ZHR ' + ef.zhr + '/hr</span>' : '')
        +   '<button type="button" class="cel-card-inspect-btn" data-event-idx="' + events.indexOf(ef) + '">' + S.t('panel.celestial.inspect', 'Inspect') + '</button>'
        + '</div>'
        + '</div>';
    }
    // NO close here: `#cel-view-grid-container` is closed once, after the
    // group loop and after the grid's own "no results" note. The close used to
    // sit INSIDE the loop, so the first group already shut the container —
    // every later group, the grid's empty note and the entire Table view were
    // emitted as siblings of it, outside `.cel-full-root`, which is why the
    // table could sit on screen next to the grid (user report).
  }
  // No results message for grid view (shown when all items filtered out)
  html += '<div id="cel-grid-empty" class="cel-grid-empty" hidden>' + S.t('panel.celestial.noResults', 'No events match this filter.') + '</div>';
  html += '</div>';

  // Table View Container (uses the same grouping choice as the grid)
  var tableGroups = celGroups;
  html += '<div id="cel-view-table-container" class="cel-view-table-container" aria-label="' + _escCele(S.t('panel.celestial.tableLabel', 'Celestial events table')) + '">'

    + '<table id="cel-view-table" class="cel-table">'
    + '<thead>'
    + '<tr>'
    + '<th class="cel-sort-th" data-sort="name">' + S.t('panel.celestial.tableName', 'Event Name') + ' ⇅</th>'
    + '<th class="cel-sort-th" data-sort="type">' + S.t('panel.celestial.tableCategory', 'Category') + ' ⇅</th>'
    + '<th class="cel-sort-th" data-sort="date">' + S.t('panel.celestial.tableDate', 'Date') + ' ⇅</th>'
    + '<th class="cel-sort-th" data-sort="desc">' + S.t('panel.celestial.tableInfo', 'Peak / Info') + ' ⇅</th>'
    + '<th class="cel-td-action">' + S.t('panel.celestial.tableAction', 'Action') + '</th>'
    + '</tr>'
    + '</thead>'
    + '<tbody>';
  for (var tmg = 0; tmg < tableGroups.length; tmg++) {
    var tmgp = tableGroups[tmg];
    html += '<tr class="cel-group-row"><td colspan="5"><span aria-hidden="true">' + (tmgp.iconSvg || tmgp.icon || _celSvg('svgCalendar','📅')) + '</span> ' + _escCele(tmgp.label) + ' (' + tmgp.items.length + ')</td></tr>';
    for (var tmk = 0; tmk < tmgp.items.length; tmk++) {
      var etm = tmgp.items[tmk];
      html += '<tr class="cel-table-row cel-item-clickable" data-event-idx="' + (events.indexOf(etm)) + '" data-cat="' + _escCele(etm.type) + '"' + (etm && etm.noradId ? ' data-sat-id="' + _escCele(String(etm.noradId)) + '"' : '') + '>'
        + '<td class="cel-td-name">' + _escCele(etm.name) + '</td>'
        + '<td class="cel-td-cat">' + _escCele(S.t('panel.celestial.type.' + (etm.type || 'other'), etm.type || 'Other')) + '</td>'
        + '<td class="cel-td-date">' + _celEventDateStr(etm, S) + '</td>'
        + '<td class="cel-td-desc">' + _escCele(_celDescTranslated(S, etm)) + '</td>'
        + '<td class="cel-td-action"><button type="button" class="cel-inspect-btn">' + S.t('panel.celestial.inspect', 'Inspect') + '</button></td>'
        + '</tr>';
    }
  }
  html += '</tbody></table>';
  // The table's "no results" note belongs INSIDE the table view container,
  // exactly as the grid's does. It used to be emitted after the container's
  // closing tag, which made it a sibling of all three views: it stayed on
  // screen whatever view the user had open, so one filter that matched nothing
  // printed the same sentence twice (user report).
  html += '<div id="cel-table-empty" class="cel-table-empty" hidden>' + S.t('panel.celestial.noResults', 'No events match this filter.') + '</div>';
  html += '</div>';
  html += '</div>';

  // Return the final events array alongside the HTML so mount/getContent can
  // wire clicks against the EXACT array the data-event-idx attributes index
  // into. A separately re-read events array (the old mount bug) produced a
  // SHORTER list, so appended events (synthetic Milky Way, constellations,
  // local planet visibility) had stale indices and their Inspect/details did
  // nothing (user report).
  // `hasProviderEvents` is the provider count captured immediately after
  // _celestialPanelReadEvents(), so it means "did the provider give us
  // anything" rather than "is the array non-empty" — the constellation,
  // planet, Milky Way, deep-sky and satellite pushes all fire regardless.
  // mount()'s cold-cache guard depends on that distinction.
  return { html: html, events: events, hasProviderEvents: hasEvents };
}

/** Open detail subpanel overlay for a selected event — enhanced with type pill, external links, Unsplash image, and resource links. */
/**
 * Fact rows for the Celestial detail sub-panel.
 *
 * Everything here is driven by data the event already carries (the astronomy
 * sweep attaches altitude / magnitude / window / moon illumination), so the
 * panel stops repeating one generic paragraph and instead says the specific
 * true things: how high the object gets, how bright it is, when the window is,
 * and whether moonlight will wash it out.
 *
 * @param {Object} S - shared panel helper (i18n).
 * @param {Object} eventObj - event being inspected.
 * @param {string} peakTime - pre-computed peak-time label ('' when unknown).
 * @param {Object} flags - { isDeepSkyEvent, isSolarBody, isObservingType }.
 * @returns {string} HTML
 */
function _celDetailBodyHtml(S, eventObj, peakTime, flags) {
  var t = function (key, fallback) {
    return (S && typeof S.t === 'function') ? S.t(key, fallback) : fallback;
  };
  var fact = function (labelKey, labelFallback, valueHtml, extraCls) {
    return '<p class="cel-detail-fact' + (extraCls ? ' ' + extraCls : '') + '"><strong>'
      + t(labelKey, labelFallback) + '</strong> ' + valueHtml + '</p>';
  };
  var isDeepSkyEvent = !!(flags && flags.isDeepSkyEvent);
  var isSolarBody = !!(flags && flags.isSolarBody);
  var isObservingType = !!(flags && flags.isObservingType);

  // An explicit `description` wins — cross-surface callers (the Near Events
  // card tap-through, the grid Inspect action) compute it for the event they
  // already resolved, so the detail never re-derives a generic sentence.
  var descValue = (eventObj.description != null && eventObj.description !== '')
    ? String(eventObj.description)
    : _celDescTranslated(S, eventObj);
  var html = '<p><strong>' + t('panel.celestial.detailDescription', 'Description:') + '</strong> '
    + _escCele(descValue) + '</p>';

  // Altitude is meaningful for anything you can point at: Sun / Moon / planets
  // and the deep-sky catalog objects.
  if ((isSolarBody || isDeepSkyEvent) && eventObj.altitude != null) {
    var altValue = _escCele(eventObj.altitude + '°');
    if (isDeepSkyEvent && eventObj.constellation) altValue += ' · ' + _escCele(eventObj.constellation);
    html += fact('panel.celestial.altitudeLabel', 'Altitude:', altValue);
  }

  // Apparent magnitude — carried by deep-sky objects (and anything else that
  // supplies one); previously computed and then thrown away.
  if (typeof eventObj.magnitude === 'number') {
    html += fact('panel.celestial.magnitude', 'Magnitude:', _escCele(eventObj.magnitude.toFixed(1)));
  }

  if (eventObj.type === 'constellation') {
    html += '<p class="cel-detail-fact"><strong>' + t('panel.celestial.constellationVisibility', 'Visibility:') + '</strong> '
      + (eventObj.circumpolar
        ? t('panel.celestial.circumpolar', 'Circumpolar from this location.')
        : t('panel.celestial.bestPositioned', 'Best positioned near local midnight.'))
      + '</p>';
    if (typeof eventObj.bestFrom === 'number') {
      html += fact('panel.celestial.bestViewed', 'Best viewed:', _escCele(_celConstBestLabel(eventObj)));
    }
  }

  // Overnight window when the astronomy sweep supplied one (epoch ms).
  if (eventObj.windowStart && eventObj.windowEnd) {
    var wStart = new Date(eventObj.windowStart);
    var wEnd = new Date(eventObj.windowEnd);
    if (!isNaN(wStart.getTime()) && !isNaN(wEnd.getTime())) {
      html += fact('panel.celestial.viewWindow', 'Best window:',
        _escCele(_celTimeLabel(wStart) + ' – ' + _celTimeLabel(wEnd)));
    }
  }

  if (eventObj.type === 'satellite' && eventObj.bestAlt != null) {
    html += fact('panel.celestial.passElevation', 'Peak elevation:', _escCele(eventObj.bestAlt + '°'));
  }

  // Moonlight interference — the sweep already flags it, so say it out loud.
  if (typeof eventObj.moonIllumPct === 'number' && eventObj.moonIllumPct >= 50) {
    html += '<p class="cel-detail-fact cel-detail-fact-warn"><strong>' + t('panel.celestial.moonlight', 'Moonlight:')
      + '</strong> ' + _escCele(eventObj.moonIllumPct + '%') + ' · '
      + t('panel.celestial.moonBright', 'Moon bright — wait for new moon') + '</p>';
  }

  // The dark-site advice only applies to objects you actually observe — it used
  // to be appended to every event, including sunrise and solstices.
  if (isObservingType) {
    html += '<p class="cel-detail-fact cel-detail-fact-sky"><strong>' + t('panel.celestial.detailDarkSky', 'Dark-Sky Recommendation:')
      + '</strong> ' + t('panel.celestial.detailDarkSkyBody', 'Best viewed in Bortle 1\u20134 zones away from city light pollution. Peak viewing between midnight and twilight.') + '</p>';
  }

  if (peakTime) {
    html += '<p class="cel-detail-fact cel-detail-fact-peak"><strong>' + t('panel.celestial.peakTime', 'Peak Viewing:')
      + '</strong> ' + _escCele(peakTime) + '</p>';
  }

  if (eventObj.zhr) {
    html += '<p class="cel-detail-fact cel-detail-fact-zhr"><strong>' + t('panel.celestial.detailZHR', 'Zenithal Hourly Rate (ZHR):')
      + '</strong> ' + t('panel.celestial.detailZHBody', 'Approx. {n} meteors per hour at peak under clear skies.').replace('{n}', eventObj.zhr) + '</p>';
  }

  return html;
}

/**
 * The event object a Visible Tonight tile opens with.
 *
 * A tile is an object that is UP NOW, not a dated appointment: it carries no
 * date, so the detail must not label it "UPCOMING". `visibleTonight` is what
 * tells the detail header to say so. The description is localized here (it used
 * to be an English literal concatenated at three call sites).
 */
function _celTonightTileEvent(t, S) {
  var typeLabel = (t && t.type) ? String(t.type) : '';
  // The tiles describe the NIGHT the hero's stepper is on. Today that is
  // "visible tonight"; a future focus must say so instead of borrowing tonight's
  // wording (user request 2026-12-10). `visibleNight` is the date label the
  // detail header appends.
  var visibleNight = _celDayOffset === 0 ? '' : _celDayFocusLabel(_celDayFocusDate());
  // The type inside the sentence is the same localized singular the type pill
  // uses, so the detail never mixes "Galaxy" with a raw `galaxy` id.
  var tOne = _celTypeOne(typeLabel);
  var typeName = (tOne && S && typeof S.t === 'function')
    ? S.t(tOne.key, tOne.fallback)
    : (tOne ? tOne.fallback : typeLabel);
  var desc = (S && typeof S.t === 'function')
    ? (visibleNight
      ? S.t('panel.celestial.visibleThatNightDesc', '{name} ({type}) — visible on {date}')
        .replace('{name}', String((t && t.name) || ''))
        .replace('{type}', typeName)
        .replace('{date}', visibleNight)
      : S.t('panel.celestial.visibleTonightDesc', '{name} ({type}) — visible tonight')
        .replace('{name}', String((t && t.name) || ''))
        .replace('{type}', typeName))
    : String((t && t.name) || '') + (typeName ? ' (' + typeName + ')' : '') + (visibleNight ? ' — visible on ' + visibleNight : ' — visible tonight');
  return {
    name: t.name,
    type: t.type,
    date: null,
    magnitude: t.magnitude,
    constellation: t.constellation,
    bestAlt: t.bestAlt,
    altitude: t.bestAlt,
    visibleTonight: true,
    visibleNight: visibleNight,
    moonIllumPct: t.moonIllumPct,
    description: desc
  };
}

function _openCelestialEventDetail(eventObj, opts) {
  opts = opts || {};
  if (!eventObj) return;
  // without dismissing first, opening a second event would
  // leave the FIRST event's content on screen. Every caller (table rows, grid
  // and condensed cards, flow cards, hero spotlight, the Near Events
  // tap-through) gets the fix from this single point.
  if (opts && opts.dismiss === false) {
    // keep current behavior
  } else {
    _celDismissOpenDetail();
  }
  var S = window._sharedPanel;
  var title = eventObj.name;
  var icon = _celIcon(eventObj.type, eventObj);
  // An object that is up tonight is not "upcoming": it has no date because it is
  // observable RIGHT NOW (a Visible Tonight tile), so the header says so
  // (user report 2026-12-10: M31 read UPCOMING beside its own "visible tonight").
  // The header names the same night the tile did: "Visible Tonight" while the
  // hero is on today, "Visible that night · Dec 13" once the stepper moved.
  var dateStr;
  if (eventObj.date) {
    dateStr = _celDateLabel(eventObj.date);
  } else if (eventObj.visibleTonight && eventObj.visibleNight) {
    dateStr = (S && typeof S.t === 'function'
      ? S.t('panel.celestial.visibleThatNight', 'Visible that night')
      : 'Visible that night') + ' · ' + String(eventObj.visibleNight);
  } else if (eventObj.visibleTonight) {
    dateStr = (S && typeof S.t === 'function') ? S.t('panel.celestial.visibleTonight', 'Visible Tonight') : 'Visible Tonight';
  } else {
    dateStr = (S && typeof S.t === 'function') ? S.t('panel.celestial.upcoming', 'UPCOMING') : 'Upcoming';
  }
  var typeLabel = eventObj.type || 'other';

  // Type pill + icon resolve from the canonical taxonomy, so the pill is
  // localized (EN + ES) and a new CEL_TYPES entry can never fall back to raw
  // English here — the previous hardcoded map was English-only.
  var tmeta = _celTypeMeta(typeLabel);
  var tOne = _celTypeOne(typeLabel);
  var typeDisplay = tmeta
    ? '<span aria-hidden="true">' + _celTypeIconSvg(typeLabel, eventObj, tmeta.icon) + '</span> ' + ((S && typeof S.t === 'function' && tOne) ? S.t(tOne.key, tOne.fallback) : (tOne ? tOne.fallback : typeLabel))
    : '<span aria-hidden="true">' + _celSvg('svgStar', '🌟') + '</span> ' + (typeLabel.charAt(0).toUpperCase() + typeLabel.slice(1));
  var isDeepSkyEvent = eventObj.type === 'galaxy' || eventObj.type === 'nebula' || eventObj.type === 'star' || eventObj.type === 'cluster';
  var isSolarBody = eventObj.type === 'sun' || eventObj.type === 'moon' || eventObj.type === 'planet';
  // The generic "view it from a dark site" advice only makes sense for objects
  // you actually observe — it used to be appended to every event, including
  // sunrise and solstices.
  var isObservingType = isDeepSkyEvent || eventObj.type === 'meteor' || eventObj.type === 'milky-way' ||
    eventObj.type === 'constellation' || eventObj.type === 'neo' || eventObj.type === 'satellite';


  // Compute approximate peak time (for transit) if event has a date
  var peakTime = '';
  if (eventObj.date) {
    var h = eventObj.date.getHours();
    if (h === 0 && eventObj.date.getMinutes() === 0) {
      // All-day event — peak at "midnight to dawn"
      peakTime = (S && typeof S.t === 'function' ? S.t('panel.celestial.peakMidnight', 'Midnight to dawn (best viewing)') : 'Midnight to dawn (best viewing)');
    } else {
      peakTime = '~' + (h < 10 ? '0' + h : h) + ':00 ' + S.t('panel.celestial.localTime', 'local time');
    }
  }

  // Build type-specific external resource links (matches lunar-resources pattern)
  var wikiQuery = encodeURIComponent(eventObj.name + ' ' + (eventObj.type || 'astronomy'));
  var resourceLinks = [
    { icon: _celSvg('svgBook','📖'), label: 'Wikipedia', url: 'https://en.wikipedia.org/w/index.php?search=' + wikiQuery + '&title=Special%3ASearch' },
    { icon: _celSvg('svgSparkle','🚀'), label: 'NASA', url: 'https://science.nasa.gov/solar-system/' },
    { icon: _celSvg('svgCalendar','📅'), label: 'Time & Date', url: 'https://www.timeanddate.com/astronomy/night/' },
    { icon: _celSvg('svgTelescope','🔭'), label: 'Heavens-Above', url: 'https://www.heavens-above.com/' }
  ];
  if (eventObj.type === 'neo') {
    resourceLinks.push({ icon: _celSvg('svgRadio','🛰️'), label: 'NASA Eyes', url: 'https://eyes.nasa.gov/apps/asteroids/' });
  } else {
    var _celCtx = _resolveMissionContext();
    if (_celCtx.lat != null && _celCtx.lon != null && eventObj.date) {
      var _celIso = eventObj.date.toISOString();
      resourceLinks.push({ icon: _celSvg('svgMap','🔭'), label: 'Sky Map', url: 'https://theskylive.com/planetarium?lat=' + _celCtx.lat + '&lng=' + _celCtx.lon + '&date=' + _celIso.slice(0, 10) + '&time=' + _celIso.slice(11, 16) });
    }
  }

  var detailHtml = '<div class="cel-detail-root">'
    // ── Header: avatar + title + date + type pill ──
    + '<div class="cel-detail-hdr">'
    +   '<div class="pp-flex-1">'
    +     '<div class="cel-detail-title">' + _escCele(eventObj.name) + '</div>'
    +     '<div class="cel-detail-date"><span aria-hidden="true">' + _celSvg('svgCalendar','📅') + '</span> ' + _escCele(dateStr) + '</div>'
    +     '<span class="cel-detail-type-pill">' + typeDisplay + '</span>'
    +   '</div>'
    + '</div>'
    // ── Unsplash image placeholder (filled async) ──
    + '<div class="cel-detail-image-wrap"><div class="cel-detail-image-container" id="cel-detail-img-' + (eventObj.date ? eventObj.date.getTime() : '0') + '"><div class="cel-detail-image-loading">' + _celSvg('svgRefresh','🔄') + '</div></div></div>'
    // ── External event link (if available from API) ──
    + (eventObj.link ? '<a href="' + _escCele(eventObj.link) + '" target="_blank" rel="noopener" class="cel-detail-ext-link"><span aria-hidden="true">' + _celSvg('svgLink','🔗') + '</span> ' + (S && typeof S.t === 'function' ? S.t('panel.celestial.viewEventPage', 'View event page') : 'View event page') + ' →</a>' : '')
    // ── Body: description + type-aware facts + dark-sky + ZHR + peak time ──
    + '<div class="cel-detail-body">'
    +   _celDetailBodyHtml(S, eventObj, peakTime, { isDeepSkyEvent: isDeepSkyEvent, isSolarBody: isSolarBody, isObservingType: isObservingType })
    + '</div>'
    // ── Resource links (collapsible, matches lunar pattern) ──
    + '<div class="cel-detail-resources">'
    + '<button class="cel-detail-resources-toggle" data-cel-res-toggle="1" type="button" aria-expanded="false"><span aria-hidden="true">' + _celSvg('svgBook','📚') + '</span> ' + (S && typeof S.t === 'function' ? S.t('panel.celestial.learnMore', 'Learn more about this event') : 'Learn more about this event') + '</button>'
    + '<div class="cel-detail-resources-list" hidden>';
  for (var ri = 0; ri < resourceLinks.length; ri++) {
    detailHtml += '<a href="' + resourceLinks[ri].url + '" target="_blank" rel="noopener" class="cel-detail-resource-link"><span aria-hidden="true">' + resourceLinks[ri].icon + '</span> ' + _escCele(resourceLinks[ri].label) + '</a>';
  }
  detailHtml += '</div>'
    + '</div>'
    + '</div>';

  // CTAs live in the canonical pinned sub-panel footer, not at the end of the
  // scrolling body. The footer slot renders BELOW .insp-subpanel-body (see
  // InspectorSlot.openSubPanel: the panel's transform + backdrop-filter make
  // position:sticky unreliable), and one horizontal row keeps both actions in
  // reach without scrolling past the facts and the resource links.
  // Which CTAs the footer offers (user request 2026-11-20):
  //   • Add reminder — notifications plugin + a live scheduler, future event only.
  //   • Add to calendar — calendar plugin enabled.
  //   • Plan Trip — ONLY when no trip is live: on trail, planning a new trip
  //     would have to discard the live one, and the button's only outcome was
  //     a warning toast. Hiding it is the honest version of the same guard
  //     _planTripFromEvent still enforces.
  // A CTA that cannot act is not rendered at all — no dead buttons, no
  // buttons that exist only to apologise.
  var celNextMs = (eventObj.date && typeof eventObj.date.getTime === 'function')
    ? eventObj.date.getTime() : 0;
  var footerActions = '<div class="cel-detail-actions">';

  if (!_celInActiveTrip()) {
    footerActions += '<button type="button" id="cel-detail-plan-trip" data-cel-detail-plan-trip="1" data-event-name="' + _escCele(eventObj.name) + '" data-event-date="' + (eventObj.date ? eventObj.date.getTime() : '') + '" class="cel-detail-plan"><span class="cel-detail-cta-icon" aria-hidden="true">' + _celSvg('svgCompass', '🧭') + '</span><span>' + _escCele(_celPlainLabel((S && typeof S.t === 'function') ? S.t('panel.celestial.planTrip', 'Plan Trip') : 'Plan Trip', 'Plan Trip')) + '</span></button>';
  }

  var moreActions = '';
  if (_celCalendarReady()) {
    moreActions += '<button type="button" id="cel-detail-add-cal" data-cel-detail-add-cal="1" data-event-name="' + _escCele(eventObj.name) + '" data-event-type="' + _escCele(eventObj.type) + '" data-event-date="' + (eventObj.date ? eventObj.date.getTime() : '') + '" class="cel-detail-menu-item" role="menuitem"><span class="cel-detail-cta-icon" aria-hidden="true">' + _celSvg('svgCalendar', '📅') + '</span><span>' + _escCele(_celPlainLabel((S && typeof S.t === 'function') ? S.t('panel.celestial.addCalendar', 'Add to Google Calendar') : 'Add to Google Calendar', 'Add to Google Calendar')) + '</span></button>';
    moreActions += '<button type="button" id="cel-detail-add-to-calendar" data-cel-detail-add-to-calendar="1" data-event-name="' + _escCele(eventObj.name) + '" data-event-type="' + _escCele(eventObj.type) + '" data-event-date="' + (eventObj.date ? eventObj.date.getTime() : '') + '" class="cel-detail-menu-item" role="menuitem"><span class="cel-detail-cta-icon" aria-hidden="true">' + _celSvg('svgCalendarPlus', _celSvg('svgCalendar', '📅')) + '</span><span>' + _escCele(_celPlainLabel((S && typeof S.t === 'function') ? S.t('panel.celestial.addToCalendar', 'Add to calendar') : 'Add to calendar', 'Add to calendar')) + '</span></button>';
  }

  if (celNextMs > Date.now()) {
    var celNotifyId = 'celestial|' + eventObj.name + '|' + celNextMs;
    var celRemindSet = false;
    try {
      celRemindSet = typeof window.NotificationCenter !== 'undefined' &&
        window.NotificationCenter &&
        typeof window.NotificationCenter.isEventScheduled === 'function' &&
        window.NotificationCenter.isEventScheduled(celNotifyId);
    } catch (_) { /* treat as not scheduled */ }
    var celRemindLabel = _celPlainLabel(
      _celT(window._sharedPanel, celRemindSet ? 'panel.celestial.reminderSet' : 'panel.celestial.addReminder',
        celRemindSet ? 'Reminder set' : 'Add reminder'),
      celRemindSet ? 'Reminder set' : 'Add reminder');
    moreActions +=
      '<button type="button" id="cel-detail-add-reminder" data-cel-detail-add-reminder="1"'
      + ' data-cel-notify-id="' + _escCele(celNotifyId) + '" data-cel-notify-at="' + celNextMs + '"'
      + ' data-cel-notify-title="' + _escCele(_celT(window._sharedPanel, 'panel.celestial.reminderTitle', 'Celestial event reminder') + ': ' + eventObj.name) + '"'
      + ' data-cel-notify-body="' + _escCele(dateStr + ' · ' + _celDescTranslated(S, eventObj)) + '"'
      + ' class="cel-detail-menu-item cel-detail-remind' + (celRemindSet ? ' is-scheduled' : '') + '"'
      + ' role="menuitem" aria-pressed="' + (celRemindSet ? 'true' : 'false') + '">'
      + '<span class="cel-detail-cta-icon" aria-hidden="true">' + (celRemindSet ? _celSvg('svgCheck', '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"></path></svg>') : _celSvg('svgBell', '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5"></path><path d="M9 17a3 3 0 0 0 6 0"></path></svg>')) + '</span>'
      + '<span>' + _escCele(celRemindLabel) + '</span></button>';
  }

  if (moreActions) {
    footerActions += '<div class="cel-detail-more-wrap">'
      + '<button type="button" id="cel-detail-more-btn" class="cel-detail-more-btn" aria-haspopup="menu" aria-expanded="false" aria-label="' + _escCele(_celT(window._sharedPanel, 'panel.celestial.moreActions', 'More actions')) + '">⋯</button>'
      + '<div class="cel-detail-more-menu" id="cel-detail-more-menu" role="menu" hidden>' + moreActions + '</div>'
      + '</div>';
  }

  footerActions += '</div>';

  if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
    window.globalRightInspector.openSubPanel('celestial-detail', {
      title: title,
      icon: icon,
      // A TAPPED detail (a card handed us an event) is the whole reason the
      // sheet is open, so closing it closes the sheet too — one close, not two.
      // Browsing inside the panel and opening a row does NOT set this: there the
      // condensed view is where the user wants to go back to.
      closeParent: !!(opts && opts.closeParent),
      footerActions: footerActions,
      props: { html: detailHtml, event: eventObj }
    });

    // ── Action wiring ─────────────────────────────────────────────────
    // The detail markup used to carry inline onclick handlers; those are gone
    // (AGENTS §5.3 bans new inline handlers), so bind the sub-panel's controls
    // here instead. Scoped to the open sub-panel, so re-opening the detail
    // attaches to the fresh DOM rather than duplicating listeners.
    var detailScope = (typeof document !== 'undefined' &&
      document.querySelector('[data-subpanel="celestial-detail"]')) || document;
    var resToggle = detailScope.querySelector('[data-cel-res-toggle]');
    if (resToggle) {
      resToggle.addEventListener('click', function () {
        var list = resToggle.nextElementSibling;
        if (!list) return;
        list.hidden = !list.hidden;
        resToggle.setAttribute('aria-expanded', list.hidden ? 'false' : 'true');
      });
    }
    var moreBtn = detailScope.querySelector('#cel-detail-more-btn');
    var moreMenu = detailScope.querySelector('#cel-detail-more-menu');
    if (moreBtn && moreMenu) {
      moreBtn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        var open = !moreMenu.hidden;
        moreMenu.hidden = open;
        moreBtn.setAttribute('aria-expanded', open ? 'false' : 'true');
      });
      moreMenu.addEventListener('click', function (e) {
        var item = e && e.target && e.target.closest ? e.target.closest('[role="menuitem"]') : null;
        if (!item) return;
        moreMenu.hidden = true;
        moreBtn.setAttribute('aria-expanded', 'false');
      });
    }
    var addCalBtn = detailScope.querySelector('[data-cel-detail-add-cal]');
    if (addCalBtn) {
      addCalBtn.addEventListener('click', function () {
        if (window._openCelestialGoogleCalendar) window._openCelestialGoogleCalendar(addCalBtn);
      });
    }
    var addToCalBtn = detailScope.querySelector('[data-cel-detail-add-to-calendar]');
    if (addToCalBtn) {
      addToCalBtn.addEventListener('click', function () {
        var PT = (typeof window !== 'undefined' && window.PlannedTrips) ? window.PlannedTrips : null;
        if (!PT || typeof PT.save !== 'function') return;
        var name = addToCalBtn.getAttribute('data-event-name') || 'Celestial Event';
        var dateTs = addToCalBtn.getAttribute('data-event-date');
        var evDate = dateTs ? new Date(parseInt(dateTs, 10)) : null;
        if (!evDate || !isFinite(evDate.getTime())) return;
        var y = evDate.getFullYear();
        var m = String(evDate.getMonth() + 1).padStart(2, '0');
        var d = String(evDate.getDate()).padStart(2, '0');
        var iso = y + '-' + m + '-' + d;
        try {
          var existing = (typeof PT.list === 'function') ? PT.list() : [];
          for (var ei = 0; ei < existing.length; ei++) {
            var ex = existing[ei];
            if (ex && ex.startDate === iso && String(ex.name || '') === String(name)) {
              if (typeof window.globalShowToast === 'function') {
                window.globalShowToast(_celT(window._sharedPanel, 'panel.celestial.addedToCalendar', 'Added to calendar'), 'info');
              }
              return;
            }
          }
        } catch (_) { /* best-effort dedupe */ }
        var saved = PT.save({
          name: name,
          startDate: iso,
          endDate: iso,
          type: 'trip',
          description: _celT(window._sharedPanel, 'panel.celestial.addedToCalendarDesc', 'Celestial event from Trip Dialed')
        });
        if (saved && typeof window.globalShowToast === 'function') {
          window.globalShowToast(_celT(window._sharedPanel, 'panel.celestial.addedToCalendar', 'Added to calendar'), 'success');
        }
      });
    }
    var remindBtn = detailScope.querySelector('[data-cel-detail-add-reminder]');
    if (remindBtn) {
      remindBtn.addEventListener('click', function () {
        var nc = (typeof window !== 'undefined') ? window.NotificationCenter : null;
        if (!nc || typeof nc.scheduleEvent !== 'function') {
          if (window.globalShowToast) window.globalShowToast(_celT(window._sharedPanel, 'panel.celestial.reminderFail', 'Could not set the reminder'), 'warning');
          return;
        }
        var scheduled = nc.scheduleEvent({
          id: remindBtn.getAttribute('data-cel-notify-id'),
          atMs: Number(remindBtn.getAttribute('data-cel-notify-at')),
          title: remindBtn.getAttribute('data-cel-notify-title'),
          body: remindBtn.getAttribute('data-cel-notify-body'),
          icon: '⏰'
        });
        if (!scheduled) {
          if (window.globalShowToast) window.globalShowToast(_celT(window._sharedPanel, 'panel.celestial.reminderFail', 'Could not set the reminder'), 'warning');
          return;
        }
        var setLabel = _celPlainLabel(_celT(window._sharedPanel, 'panel.celestial.reminderSet', 'Reminder set'), 'Reminder set');
        remindBtn.classList.add('is-scheduled');
        remindBtn.setAttribute('aria-pressed', 'true');
        remindBtn.innerHTML = '<span class="cel-detail-cta-icon" aria-hidden="true">' + _celSvg('svgCheck', '✓') + '</span><span>' + _escCele(setLabel) + '</span>';
        if (window.globalShowToast) window.globalShowToast(setLabel, 'success');
      });
    }
    var planTripBtn = detailScope.querySelector('[data-cel-detail-plan-trip]');
    if (planTripBtn) {
      planTripBtn.addEventListener('click', function () {
        // No second dialog here on purpose. _planTripFromEvent() already routes
        // through the single canonical create-trip gate (globalConfirmTripCreation
        // → ModalsController), which asks the discard question when there IS an
        // active trip to lose and proceeds silently when there is not. This used
        // to wrap that in window.globalShowConfirm, which is not a real API
        // anywhere in the repo — the guard was always false, so the block never
        // ran and would have double-confirmed had it been renamed to a real one.
        if (window._planTripFromEvent) window._planTripFromEvent(planTripBtn);
      });
    }
    // ── Detail image — Wikipedia thumbnail (key-less) → Unsplash → placeholder ──
    // The legacy path only called searchUnsplash, which returns '' when no
    // UNSPLASH_KEY is configured — so the image slot stayed a spinner forever.
    // Now we try the free Wikipedia REST API first (WikiService.getSummary,
    // same key-less source MapWidget uses), fall back to searchUnsplash when
    // the wiki hit misses, and finally swap in a styled placeholder instead of
    // leaving the loading spinner spinning. The resolution is delegated to
    // the shared EventImageHelper chain (cache → Wikipedia → Unsplash),
    // persisted to localStorage so already-viewed events load instantly
    // across sessions.
    if (eventObj.name) {
      var celImgId = 'cel-detail-img-' + (eventObj.date ? eventObj.date.getTime() : '0');
      var celContainer = document.getElementById(celImgId);
      if (celContainer) {
        var _celImgFallbackLabel = function () {
          return (S && typeof S.t === 'function') ? S.t('panel.celestial.imgUnavailable', 'No image available') : 'No image available';
        };
        var _celShowPlaceholder = function () {
          if (!celContainer) return;
          celContainer.innerHTML = '<div class="cel-detail-img-fallback"><span aria-hidden="true">' + _celSvg('svgGlobe','🪐') + '</span><span>' + _escCele(_celImgFallbackLabel()) + '</span></div>';
        };
        var _setCelImage = function (url) {
          if (!url || typeof url !== 'string' || !celContainer) return false;
          // Build the <img> via DOM APIs instead of an innerHTML string so the
          // onerror fallback doesn't fight nested-quote escaping inside the
          // onerror="..." attribute (the old string form broke on the inner quotes).
          celContainer.innerHTML = '';
          var imgEl = document.createElement('img');
          imgEl.src = url;
          imgEl.alt = eventObj.name || 'Event image';
          imgEl.className = 'cel-detail-image';
          imgEl.loading = 'lazy';
          imgEl.onerror = function () { _celShowPlaceholder(); };
          celContainer.appendChild(imgEl);
          return true;
        };
        // Shared image chain (EventImageHelper): cache → Wikipedia
        // thumbnail (key-less) → Unsplash → null. Same code path the
        // Near Events widget card tiles use, so both features stay in
        // sync and the cache is shared. Never rejects — null → placeholder.
        if (window.EventImageHelper && typeof window.EventImageHelper.resolveEventImage === 'function') {
          window.EventImageHelper.resolveEventImage(eventObj.name, eventObj.name + ' astronomy')
            .then(function (imgUrl) {
              if (imgUrl) { _setCelImage(imgUrl) || _celShowPlaceholder(); }
              else { _celShowPlaceholder(); }
            })
            .catch(function () { _celShowPlaceholder(); });
        } else {
          _celShowPlaceholder();
        }
      }
    }
  } else {
    if (typeof window !== 'undefined' && window.globalShowToast) window.globalShowToast(title + ' — ' + _celDescTranslated(S, eventObj) + ' (' + dateStr + ')', 'info');
  }
}

/** Clean up mount-owned timers and document listeners before a remount/unmount. */
function _cleanupCelestialMount(slotEl) {
  if (!slotEl) return;
  if (slotEl.__celCountTimer) {
    clearInterval(slotEl.__celCountTimer);
    slotEl.__celCountTimer = null;
  }
  if (typeof slotEl.__celPopoverCleanup === 'function') {
    slotEl.__celPopoverCleanup();
    slotEl.__celPopoverCleanup = null;
  }
}

/**
 * Tap-through detail (`props.event`).
 *
 * Other surfaces (the dashboard Near Events card) hand over the event the
 * user tapped as `props.event`, and the panel opens THAT event's detail
 * sub-panel instead of leaving the user on the condensed sky overview.
 */

/** True when two Date objects land on the same calendar day. */
function _celSameDay(a, b) {
  if (!a || !b) return false;
  return a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
}

/**
 * Resolve an incoming tap-through payload to one of THIS panel's own events.
 *
 * The panel's events carry the astronomy sweep's rich fields (altitude,
 * magnitude, viewing window, moon illumination) that the card payload lacks,
 * so a name match is preferred — but only when the nights agree, otherwise a
 * recurring same-named event (a nightly planet window, next month's full
 * moon) would show the wrong night's data. Returns null when the payload has
 * no counterpart here; the caller then falls back to the payload itself.
 *
 * @param {Array} events — the panel's canonical event list.
 * @param {Object} payload — `{ name, type, dateMs, ... }` from the caller.
 * @returns {Object|null}
 */
function _celMatchIncomingEvent(events, payload) {
  if (!Array.isArray(events) || !events.length || !payload) return null;
  var wantName = String(payload.name || '').trim().toLowerCase();
  if (!wantName) return null;
  var wantType = String(payload.type || '');
  var wantDate = _celDate(payload.dateMs != null ? payload.dateMs : payload.date);
  var undated = null;
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (!ev || !ev.name) continue;
    if (String(ev.name).trim().toLowerCase() !== wantName) continue;
    var evDate = _celDate(ev.date);
    if (wantDate && evDate) {
      if (_celSameDay(evDate, wantDate) && (!wantType || String(ev.type || '') === wantType)) return ev;
      continue; // a different night — never answer the tapped event with it
    }
    if (!undated) undated = ev;
  }
  // A dated payload without a same-night match keeps its own (card) truth.
  return wantDate ? null : undated;
}

/**
 * Build a detail-compatible event from a tap-through payload — used when the
 * panel has no counterpart (sunrise / sunset / golden hour / solstice are
 * card-only events the panel never lists). Everything the detail renders
 * gracefully degrades when absent.
 */
function _celEventFromPayload(payload) {
  if (!payload || !payload.name) return null;
  return {
    name: String(payload.name),
    type: payload.type || 'other',
    date: _celDate(payload.dateMs != null ? payload.dateMs : payload.date),
    icon: payload.emoji || null,
    // _celDetailBodyHtml honors an explicit `description` — the same contract
    // the grid Inspect action uses — so a cross-surface event describes
    // itself instead of showing a generic per-type sentence.
    description: payload.desc || payload.when || '',
    link: payload.link || null,
    zhr: payload.zhr,
    reEntry: !!payload.reEntry
  };
}

/**
 * Dismiss an already-open detail sub-panel.
 *
 * The sub-panel is keyed by a fixed id and openSubPanel() is idempotent, so
 * without this the previous event's detail would stay on screen when the user
 * taps a different event. Closes through the shared close path so the
 * sub-panel's ESC listener is unbound too.
 */
function _celDismissOpenDetail() {
  try {
    if (typeof document === 'undefined') return;
    var overlays = document.querySelectorAll('[data-subpanel="celestial-detail"]');
    if (!overlays || !overlays.length) return;
    var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
    if (insp && typeof insp.closeSubPanel === 'function') {
      insp.closeSubPanel();
    } else if (overlays[0].parentNode) {
      overlays[0].parentNode.removeChild(overlays[0]);
    }
    // Whether the SHEET closes with this detail is decided where the close
    // happens: `openSubPanel({ closeParent })`, which the inspector honours in
    // its own close handler. It used to be decided here, by setting a flag and
    // reading it back from a different element — one carrying
    // `[data-panel-id="celestial"]`, an attribute that exists nowhere in the
    // inspector DOM (the sheet is named by id, `#sheet-celestial`), so the
    // lookup always returned null and the whole path was dead code. Worse, the
    // ✕ the user actually clicks is wired to the inspector's OWN close, which
    // never consulted this function at all. Either way the user closed the
    // detail and then had to close the condensed panel behind it (user report).
    // Nothing to do here beyond closing the sub-panel.
  } catch (_) { /* best-effort — never break the mount */ }
}

/**
 * Open the detail for a tap-through event (`props.event`) once the panel is
 * mounted and its event list is available.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.allowFallback] — the caller knows no event list is
 *   coming (the fetch settled empty), so open from the payload alone instead
 *   of waiting for a list that will never arrive.
 */
function _celOpenPendingEventDetail(slotEl, props, events, opts) {
  if (!props || !props.event) return;
  // Re-mounts (refresh, group/range change, the post-fetch re-render) pass the
  // SAME props object — never re-open a detail the user already dismissed.
  if (slotEl && slotEl.__celDetailEvent === props.event) return;
  var hasEvents = Array.isArray(events) && events.length > 0;
  // Cold cache: wait for the fetched events so the payload can resolve to the
  // panel's richer record; the post-fetch re-mount calls back in here.
  if (!hasEvents && !(opts && opts.allowFallback)) return;
  if (slotEl) slotEl.__celDetailEvent = props.event;
  var target = hasEvents ? _celMatchIncomingEvent(events, props.event) : null;
  if (!target) target = _celEventFromPayload(props.event);
  if (!target) return;
  // `closeParent`: this detail exists because a CARD handed us an event, so the
  // condensed view behind it was never what the user opened — closing the detail
  // closes the sheet too. A row opened from inside the panel goes through
  // `_openCelestialEventDetail` without this, and the condensed view stays.
  _openCelestialEventDetail(target, { dismiss: false, closeParent: true });
}

/**
 * Mount the Celestial Outlook panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function celestialPanelMount(slotEl, props) {
  if (!slotEl) return;
  _cleanupCelestialMount(slotEl);
  // Canonical i18n helper — declared at mount scope so the nested sort
  // functions (_renderSortIndicators / _sortEventsBy / _renderTableBody)
  // and the view-switch wiring all have S in scope (the view-label block
  // that used to carry a local `var S` was removed with the ⋯ duplicate).
  var S = window._sharedPanel;
  var missionCtx = _resolveMissionContext();
  // NOTE: the old mount-scope `visiblePlanets` list fed the "Major Solar System
  // Objects visibility" sub-panel; that panel was removed (user request) in
  // favour of the all-category Visible Tonight list inside .cel-solar-context.
  // Auto-fetch celestial events when no cached data exists.
  // Tries cache first, then API, then renders once (no re-render race).
  // Read from cache first — after the astro cache-key invalidation the
  // localStorage fallback may be cold, so the panel would render empty on
  // first open; the async fetch below re-renders once real data arrives.
  var body = _celestialPanelBuildBodyHtml(props);
  slotEl.innerHTML = body.html;
  // Use the SAME events array the body was built with — the builder
  // appends synthesized milky-way / constellations / local planets after
  // the base events, so indexing into a separately-read `events` here would
  // misalign data-event-idx and break detail-open (undefined lookups).
  var events = body.events;
  // Cold-cache test. This used to be `events.length === 0`, which could never
  // be true: the body builder always appends a synthetic Milky Way entry, so a
  // device with NO cached provider data took the "we have data" branch and the
  // auto-fetch below never ran. `hasProviderEvents` is the provider count
  // captured immediately after _celestialPanelReadEvents(), before any of those
  // pushes — including the constellation push, which alone guarantees the
  // array is never empty.
  if (!body.hasProviderEvents) {
    // Cold cache: fetch from the API and re-render when it lands. The
    // previous code assigned the fetch Promise to `events` and then coerced
    // it to [] — so the fetched events never made it into the DOM and the
    // panel stayed permanently empty until a manual refresh.
    // Show a skeleton loading state so the brief fetch window isn't mistaken
    // for a permanently empty panel.
    var SP = window._sharedPanel;
    var loadingHint;
    // Capture what we are about to overwrite so the empty/failure path can put
    // it back. The table container holds the sort headers; wiping it and never
    // restoring leaves the user on permanent shimmer rows with no sorting.
    //
    // QUERY FIRST, THEN CAPTURE. `gridHtml` / `tableHtml` were read ABOVE the
    // two lines that assign `gridEl` / `tableEl`, so `var` hoisting made both
    // `undefined` at capture time and `restoreEmptyState()` wrote the literal
    // string "undefined" into both containers on a failed cold fetch — the
    // sort headers vanished and the panel rendered garbage. Same shape as the
    // `featuredEl` capture below, which was always in the right order.
    // The markup class is `panel-featured`, not `cel-featured` — the old
    // selector never matched, so this skeleton never injected.
    var featuredEl = slotEl.querySelector('.panel-featured');
    var featuredHtml = featuredEl ? featuredEl.innerHTML : '';
    var gridEl = slotEl.querySelector('.cel-card-grid');
    var tableEl = slotEl.querySelector('.cel-view-table-container');
    var gridHtml = gridEl ? gridEl.innerHTML : '';
    var tableHtml = tableEl ? tableEl.innerHTML : '';
    // Inject skeleton cards for featured, grid, and table views
    var skeletonHtml = '<div class="cel-skeleton cel-skeleton-card" aria-busy="true">' +
      '<div class="cel-skeleton-header"><div class="cel-skeleton-ring"></div><div class="cel-skeleton-line"></div></div>' +
      '<div class="cel-skeleton-block"></div>' +
      '<div class="cel-skeleton-block"></div></div>' +
      '<div class="cel-skeleton cel-skeleton-card" aria-busy="true">' +
      '<div class="cel-skeleton-header"><div class="cel-skeleton-ring"></div><div class="cel-skeleton-line"></div></div>' +
      '<div class="cel-skeleton-block"></div>' +
      '<div class="cel-skeleton-block"></div></div>' +
      '<div class="cel-skeleton cel-skeleton-card" aria-busy="true">' +
      '<div class="cel-skeleton-header"><div class="cel-skeleton-ring"></div><div class="cel-skeleton-line"></div></div>' +
      '<div class="cel-skeleton-block"></div>' +
      '<div class="cel-skeleton-block"></div></div>' +
      '<div class="cel-skeleton cel-skeleton-card" aria-busy="true">' +
      '<div class="cel-skeleton-header"><div class="cel-skeleton-ring"></div><div class="cel-skeleton-line"></div></div>' +
      '<div class="cel-skeleton-block"></div>' +
      '<div class="cel-skeleton-block"></div></div>';
    if (featuredEl) featuredEl.innerHTML = skeletonHtml;
    if (gridEl) gridEl.innerHTML = skeletonHtml;
    // Only the table skeleton is announced; the featured/grid cards are visual.
    // aria-busy on the wrapper tells AT the region is still settling.
    if (tableEl) tableEl.innerHTML = '<div class="cel-skeleton cel-skeleton-table" aria-live="polite" aria-busy="true"><div class="cel-skeleton-header"><div class="cel-skeleton-ring"></div></div><div class="cel-skeleton-block"></div><div class="cel-skeleton-block"></div><div class="cel-skeleton-block"></div><div class="cel-skeleton-block"></div></div>';
    // Re-query AFTER the injections — featuredEl.innerHTML detaches whatever
    // node was captured above. `S` IS in scope here (declared at the top of
    // this function); the old comment claiming otherwise was stale.
    loadingHint = slotEl.querySelector('.cel-featured-empty-name');
    // The i18n value already carries the emoji; prefixing it again rendered
    // "🔭 🔭 Loading celestial events…".
    if (loadingHint) loadingHint.textContent = (SP && typeof SP.t === 'function') ? SP.t('panel.celestial.loading', 'Loading celestial events…') : 'Loading celestial events…';

    function restoreEmptyState() {
      if (featuredEl) featuredEl.innerHTML = featuredHtml;
      if (gridEl) gridEl.innerHTML = gridHtml;
      if (tableEl) tableEl.innerHTML = tableHtml;
      // Re-resolve the table handles. The skeleton above replaced the whole
      // container's children, so by the time the mount reached
      // `var tableTbody = slotEl.querySelector('#cel-view-table tbody')` there
      // was NO table left to find: `tableTbody` was null and `sortHeaders` an
      // empty NodeList. Restoring `tableHtml` puts a real `<table>` back on
      // screen, but those two variables still pointed at nothing — which left
      // the restored table completely inert: every row, and therefore every
      // `.cel-inspect-btn` INSIDE it, did nothing (user report), and sorting
      // was dead too. _wireInteractiveRows() cannot cover this: it
      // deliberately skips table rows, which belong to _wireTableRows().
      sortHeaders = slotEl.querySelectorAll('.cel-sort-th');
      tableTbody = tableEl ? tableEl.querySelector('#cel-view-table tbody') : null;
      loadingHint = slotEl.querySelector('.cel-featured-empty-name');
      if (loadingHint) loadingHint.textContent = (SP && typeof SP.t === 'function') ? SP.t('panel.celestial.empty', 'No upcoming celestial events.') : 'No upcoming celestial events.';
      // Re-attach. The three lines above assigned HTML STRINGS, so every card,
      // row and Inspect button in them is a fresh node carrying none of the
      // listeners the mount attached. Without this the panel came back looking
      // correct and was completely inert — the grid "Inspect" button did
      // nothing at all (user report).
      try { _wireInteractiveRows(); } catch (_) { /* non-critical */ }
      // …and the table half the helper deliberately leaves out: the restored
      // rows and sort headers are brand-new nodes, exactly like the cards.
      try { _wireTableRows(); } catch (_) { /* non-critical */ }
      try { _wireSortHeaders(); } catch (_) { /* non-critical */ }
    }
    _fetchCelestialEvents(false).then(function (fresh) {
      if (!document.body.contains(slotEl)) return; // panel closed meanwhile
      if (fresh && fresh.length) {
        celestialPanelMount(slotEl, props);
      } else {
        // Fetch returned nothing (server error / no keys). Restore the real
        // empty state — leaving the skeletons up stranded the user on shimmer
        // with no message and no sort headers. Do NOT remount here: the provider
        // cache is still empty, so a remount would re-enter this branch and
        // fetch again.
        restoreEmptyState();
        // The tap-through still has to land: no list came back, so open the
        // tapped event from its own payload rather than dropping the request.
        _celOpenPendingEventDetail(slotEl, props, null, { allowFallback: true });
      }
    });
  }

  var cta = slotEl.querySelector('#celestial-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
      if (wrapper) wrapper.classList.add('fullscreen');
    });
  }

  // ── Overflow (⋯) menu wiring ──────────────────────────────
  var ovWrap = slotEl.querySelector('#cel-overflow-wrap');
  if (ovWrap) {
    var ovBtn = slotEl.querySelector('#cel-overflow-btn');
    var ovPopover = slotEl.querySelector('#cel-overflow-popover');
    if (ovBtn && ovPopover) {
      function _toggleCelPopover(forceOpen) {
        var open = (typeof forceOpen === 'boolean') ? forceOpen : ovPopover.hidden;
        ovPopover.hidden = !open;
        if (ovBtn) ovBtn.setAttribute('aria-expanded', String(!ovPopover.hidden));
      }
      ovBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        _toggleCelPopover();
      });
      function closePopover(e) {
        if (ovPopover.hidden) return;
        if (!ovWrap.contains(e.target)) _toggleCelPopover(false);
      }
      function celEscClose(e) {
        if (e.key === 'Escape' && !ovPopover.hidden) _toggleCelPopover(false);
      }
      document.addEventListener('click', closePopover);
      document.addEventListener('keydown', celEscClose);
      slotEl.__celPopoverCleanup = function () {
        document.removeEventListener('click', closePopover);
        document.removeEventListener('keydown', celEscClose);
      };
      var refreshBtn = slotEl.querySelector('#cel-refresh-btn');
      if (refreshBtn) {
        refreshBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          ovPopover.hidden = true;
          _fetchCelestialEvents(true).then(function (fresh) {
            // ALWAYS re-mount after a force refresh — even when the server
            // returns zero events — so the panel reflects the freshest
            // server response (empty state, updated location pill) instead
            // of keeping a stale render. Only toast on a genuine error,
            // never a misleading "success" when nothing came back.
            celestialPanelMount(slotEl, props);
          }).catch(function () {
            if (window.globalShowToast) {
              window.globalShowToast(_celT(window._sharedPanel, 'panel.celestial.refreshFailed', 'Could not refresh celestial data'), 'error');
            }
          });
        });
      }

      // Wire "Export all events to calendar" (exports an .ics download)
      var addCalBtn = slotEl.querySelector('#cel-add-cal-btn');
      if (addCalBtn) {
        // Disable if no dated events exist
        var hasDated = events && events.some(function (e) { return e.date && e.date.getTime(); });
        if (!hasDated) {
          addCalBtn.disabled = true;
          addCalBtn.title = S && typeof S.t === 'function' ? S.t('panel.celestial.noEventsToExport', 'No dated events to export') : 'No dated events to export';
          addCalBtn.style.opacity = '0.5';
          addCalBtn.style.cursor = 'not-allowed';
        }
        addCalBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          ovPopover.hidden = true;
          if (window._exportCelestialICS && typeof window._exportCelestialICS === 'function') {
            window._exportCelestialICS(S);
          }
        });
      }

      // Wire grouping option buttons
      var groupRow = slotEl.querySelector('#cel-group-row');
      if (groupRow) {
        groupRow.addEventListener('click', function (e) {
          var btn = e.target && e.target.closest && e.target.closest('[data-group-mode]');
          if (!btn) return;
          e.stopPropagation();
          var mode = btn.getAttribute('data-group-mode');
          if (mode !== 'month' && mode !== 'type' && mode !== 'none') return;
          _setCelGroupMode(mode);
          ovPopover.hidden = true;
          celestialPanelMount(slotEl, props);
        });
      }

      // Wire range option buttons
      var rangeRow = slotEl.querySelector('#cel-range-row');
      if (rangeRow) {
        rangeRow.addEventListener('click', function (e) {
          var btn = e.target && e.target.closest && e.target.closest('.cel-range-option');
          if (!btn) return;
          e.stopPropagation();
          var days = parseInt(btn.getAttribute('data-range-days'), 10);
          if (isNaN(days) || days <= 0) return;
          _setCelRange(days);
          ovPopover.hidden = true;
          // Re-mount to re-render with the new range
          celestialPanelMount(slotEl, props);
        });
      }

    }
  }

  // ── Home base pill wiring ────────────────────────────────────
  // Clicking the hero's base-location pill opens the canonical SetLocation
  // subpanel (mirrors LunarForecastPanel/DiscoveryPanel/FavouritesPanel).
  var homePill = slotEl.querySelector('#cel-hero-home');
  if (homePill) {
    function _openCelSetLoc(ev) {
      ev.stopPropagation();
      if (typeof window !== 'undefined' && typeof window.globalOpenSetLocationSubpanel === 'function') {
        if (_setlocStop) _setlocStop();
        _setlocStop = window.globalOpenSetLocationSubpanel({
          onHomeChange: function () {
            if (slotEl && slotEl.isConnected) celestialPanelMount(slotEl, props);
          }
        });
      }
    }
    homePill.addEventListener('click', _openCelSetLoc);
    homePill.addEventListener('keydown', function (ev) {
      if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      ev.preventDefault();
      ev.stopPropagation();
      _openCelSetLoc(ev);
    });
  }

  // ── Satellites row (async fill) ─────────────────────────────
  // ONE row covers Starlink and the tracked objects, so this is ONE pass: fill
  // whichever snapshot is missing, then refresh the panel once. The client
  // writes its cache before the promise resolves, so the refresh renders from
  // the snapshot instead of fetching again (guarded per mount).
  var satMountEl = slotEl.querySelector('#cel-satellites-mount');
  if (satMountEl && satMountEl.getAttribute('data-satellites-rendered') !== '1') {
    var satCtx = _resolveMissionContext();
    if (typeof satCtx.lat === 'number' && typeof satCtx.lon === 'number') {
      var slNow = null;
      try {
        if (typeof window !== 'undefined' && window.StarlinkDataService && typeof window.StarlinkDataService.getCached === 'function') {
          slNow = window.StarlinkDataService.getCached();
        }
      } catch (_) {}
      var trNow = null;
      try {
        if (typeof window !== 'undefined' && window.TrackedSatellitesService && typeof window.TrackedSatellitesService.getCached === 'function') {
          trNow = window.TrackedSatellitesService.getCached();
        }
      } catch (_) {}
      var slNeed = !(slNow && slNow.fleet) && typeof window !== 'undefined' && window.StarlinkDataService
        && typeof window.StarlinkDataService.getStarlinkData === 'function';
      var trNeed = !(trNow && Array.isArray(trNow.passes) && trNow.passes.length)
        && typeof window !== 'undefined' && window.TrackedSatellitesService
        && typeof window.TrackedSatellitesService.getTrackedSatellites === 'function';
      var satJobs = [];
      if (slNeed) {
        satJobs.push(window.StarlinkDataService.getStarlinkData({ lat: satCtx.lat, lon: satCtx.lon })
          .catch(function () { return null; }));
      }
      if (trNeed) {
        satJobs.push(window.TrackedSatellitesService.getTrackedSatellites({ lat: satCtx.lat, lon: satCtx.lon })
          .catch(function () { return null; }));
      }
      if (satJobs.length) {
        Promise.all(satJobs).then(function () {
          if (!document.body.contains(slotEl)) return;
          if (_celSatellitesPromoted) return;
          _celSatellitesPromoted = true;
          try { celestialPanelRefresh(slotEl, props); } catch (_) { /* keep the cached row */ }
        });
      }
    }
  }

  function _updateCelGroupHeaders() {
    var headers = slotEl.querySelectorAll('.sheet-full-only .cel-group-header, .sheet-full-only .cel-group-row');
    for (var h = 0; h < headers.length; h++) {
      var header = headers[h];
      var node = header.nextElementSibling;
      var hasVisibleItem = false;
      while (node) {
        if (node.classList.contains('cel-group-header') || node.classList.contains('cel-group-row')) break;
        if (node.classList.contains('cel-item-clickable') && !node.classList.contains('cel-filter-hidden')) {
          hasVisibleItem = true;
          break;
        }
        node = node.nextElementSibling;
      }
      header.classList.toggle('cel-filter-hidden', !hasVisibleItem);
    }
  }

  // Wire search + category filters (multi-select). Category state is
  // module-level so it survives re-mounts (group/range changes).
  var searchInput = slotEl.querySelector('#cel-panel-search');
  var _celSearchQuery = '';
  // Accent-insensitive search, through the shared fold so this field answers a
  // typed "eclipse" the same way every other search does (user request
  // 2026-11-30). Inline fallback for a harness without the shell bridge.
  function _celFold(value) {
    var S = (typeof window !== 'undefined') ? window._sharedPanel : null;
    if (S && typeof S.foldSearch === 'function') return S.foldSearch(value);
    var s = String(value == null ? '' : value);
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* raw */ }
    return s.toLowerCase().trim();
  }

  // The "Major Solar System Objects visibility" right-inspector sub-panel and
  // its "Show details" toggle were removed (user request): solar-system bodies
  // now appear in the all-category Visible Tonight list inside
  // .cel-solar-context, so the sub-panel was a second copy of the same data.

  // Wire category filter chips
  var chips = slotEl.querySelectorAll('.cel-filter-chip');
  function _syncCelFilterChips() {
    var allOn = !_celActiveCats || _celActiveCats.length === 0;
    var selected = {};
    if (!allOn) {
      for (var si = 0; si < _celActiveCats.length; si++) selected[_celActiveCats[si]] = true;
    }
    for (var k = 0; k < chips.length; k++) {
      var cat = chips[k].getAttribute('data-cat');
      var isActive = (cat === 'all') ? allOn : !!selected[cat];
      chips[k].classList.toggle('active', isActive);
      chips[k].setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
  }
  function _applyCelFilters() {
    _syncCelFilterChips();
    var allCats = !_celActiveCats || _celActiveCats.length === 0;
    var selected = null;
    if (!allCats) {
      selected = {};
      for (var si = 0; si < _celActiveCats.length; si++) selected[_celActiveCats[si]] = true;
    }
    var q = _celSearchQuery;
    // Event rows (cards / grid / table) AND the Visible Tonight tiles share the
    // data-cat contract, so filters apply to both surfaces.
    var items = slotEl.querySelectorAll('.cel-item-clickable[data-cat], .cel-deepsky-tile[data-cat]');
    var tonightShown = 0;
    var mainShown = 0;
    for (var i = 0; i < items.length; i++) {
      var icat = items[i].getAttribute('data-cat');
      var satId = items[i].getAttribute('data-sat-id');
      var isTonightTile = String(items[i].className || '').indexOf('cel-deepsky-tile') !== -1;
      var typeHidden = _celIsTypeHidden(icat);
      if (!typeHidden && icat === 'tracked-satellite' && satId) {
        typeHidden = _celIsTypeHidden('tracked-sat:' + satId);
      }
      var catShownByFilter = true;
      if (!isTonightTile && !allCats) {
        if (icat === 'satellite' || icat === 'tracked-satellite') {
          catShownByFilter = !!selected['satellites'];
        } else {
          catShownByFilter = !!selected[icat];
        }
      }
      var catHidden = typeHidden || (!isTonightTile && !allCats && !catShownByFilter);
      var searchHidden = !!(!isTonightTile && q && _celFold(items[i].textContent).indexOf(q) === -1);
      var hidden = catHidden || searchHidden;
      items[i].classList.toggle('cel-filter-hidden', hidden);
      if (!hidden) {
        if (isTonightTile) tonightShown++;
        else mainShown++;
      }
    }
    // The satellites row carries BOTH kinds, so it hides only when the reader
    // switched off the Starlink category AND tracked objects; hiding either one
    // alone would take the other's passes off screen with it.
    var satellitesMount = slotEl.querySelector('#cel-satellites-mount');
    if (satellitesMount) {
      var satHiddenByType = _celIsTypeHidden('satellite') && _celIsTypeHidden('tracked-satellite');
      if (satHiddenByType) satellitesMount.hidden = true;
      else if (satellitesMount.getAttribute('data-satellites-rendered') === '1') satellitesMount.hidden = false;
    }
    // Explain an empty grid rather than leaving it looking broken.
    var emptyNote = slotEl.querySelector('.cel-deepsky-empty');
    if (emptyNote) {
      var totalTonight = slotEl.querySelectorAll('.cel-deepsky-tile').length;
      emptyNote.hidden = !(totalTonight > 0 && tonightShown === 0);
    }
    // Show/hide "no results" for main content (cards/grid/table)
    var mainEmpty = slotEl.querySelector('.cel-grid-empty');
    if (!mainEmpty) mainEmpty = slotEl.querySelector('.cel-featured-empty');
    if (mainEmpty) mainEmpty.hidden = !(mainShown === 0 && events.length > 0);
    var tableEmpty = slotEl.querySelector('.cel-table-empty');
    if (tableEmpty) tableEmpty.hidden = !(mainShown === 0 && events.length > 0);
    _updateCelGroupHeaders();
  }
  try { if (typeof window !== 'undefined') window._celApplyFilters = _applyCelFilters; } catch (_) {}
  function _toggleCelFilter(cat) {
    if (!cat || cat === 'all') {
      _celActiveCats = null;
    } else {
      var cur = (_celActiveCats && _celActiveCats.length) ? _celActiveCats.slice() : [];
      var idx = cur.indexOf(cat);
      if (idx === -1) cur.push(cat);
      else cur.splice(idx, 1);
      _celActiveCats = cur.length ? cur : null;
    }
    _applyCelFilters();
  }

  if (searchInput) {
    searchInput.addEventListener('input', function () {
      _celSearchQuery = _celFold(searchInput.value);
      _applyCelFilters();
    });
  }

  for (var c = 0; c < chips.length; c++) {
    (function (btn) {
      btn.addEventListener('click', function () {
        _toggleCelFilter(btn.getAttribute('data-cat'));
      });
    })(chips[c]);
  }

  // Re-apply persisted multi-select after re-mount (group/range changes).
  // Drop any categories no longer present as chips.
  if (_celActiveCats && _celActiveCats.length) {
    var kept = [];
    var sawSat = false;
    for (var ki = 0; ki < _celActiveCats.length; ki++) {
      var kcat = _celActiveCats[ki];
      if (kcat === 'satellite' || kcat === 'tracked-satellite') { sawSat = true; continue; }
      if (slotEl.querySelector('.cel-filter-chip[data-cat="' + kcat + '"]')) kept.push(kcat);
    }
    if (sawSat && !kept.includes('satellites') && slotEl.querySelector('.cel-filter-chip[data-cat="satellites"]')) {
      kept.push('satellites');
    }
    _celActiveCats = kept.length ? kept : null;
  }
  // Always apply so hidden-category visibility settings take effect on mount.
  _applyCelFilters();
  if (!_celActiveCats || !_celActiveCats.length) _syncCelFilterChips();

  // Day stepper: shift the focus one day and re-render, so the card below (Next
  // Up, counts, Visible Tonight) follows the label the user just changed.
  var dayPrev = slotEl.querySelector('#cel-day-prev');
  var dayNext = slotEl.querySelector('#cel-day-next');
  function _shiftDay(delta) {
    var next = _celDayOffset + delta;
    if (next < 0) next = 0;
    if (next > CEL_DAY_FOCUS_MAX) next = CEL_DAY_FOCUS_MAX;
    if (next === _celDayOffset) return;
    _celDayOffset = next;
    try { celestialPanelRefresh(slotEl, props); } catch (_) { /* keep the current day */ }
  }
  if (dayPrev) dayPrev.addEventListener('click', function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); _shiftDay(-1); });
  if (dayNext) dayNext.addEventListener('click', function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); _shiftDay(1); });

  // Hero next-event spotlight → the SAME event the banner names. It opened
  // events[0] (the list's head) rather than the soonest event, so the spotlight
  // could announce one event and open another.
  var heroNext = _celNextUpEvent(events, _celDayOffset === 0 ? Date.now() : _celDayFocusDate().getTime());
  var heroSpot = slotEl.querySelector('.cel-hero-spotlight');
  if (heroSpot && heroNext) {
    var openNextEvent = function (ev) {
      ev.stopPropagation();
      _openCelestialEventDetail(heroNext);
    };
    heroSpot.addEventListener('click', openNextEvent);
    heroSpot.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        openNextEvent(ev);
      }
    });
  }

  // Live countdown ticker for the hero spotlight (1s cadence, self-cleaning)
  var countEl = slotEl.querySelector('#cel-hero-countdown');
  if (countEl && countEl.getAttribute('data-ts')) {
    var countTs = parseInt(countEl.getAttribute('data-ts'), 10) || 0;
    // aria-live region for screen readers to announce countdown changes
    var liveEl = slotEl.querySelector('#cel-countdown-live');
    if (!liveEl) {
      liveEl = document.createElement('div');
      liveEl.id = 'cel-countdown-live';
      liveEl.setAttribute('aria-live', 'polite');
      liveEl.setAttribute('aria-atomic', 'true');
      liveEl.style.position = 'absolute';
      liveEl.style.width = '1px';
      liveEl.style.height = '1px';
      liveEl.style.padding = '0';
      liveEl.style.margin = '-1px';
      liveEl.style.overflow = 'hidden';
      liveEl.style.clip = 'rect(0, 0, 0, 0)';
      liveEl.style.whiteSpace = 'nowrap';
      liveEl.style.border = '0';
      slotEl.appendChild(liveEl);
    }
    var countTimer = setInterval(function () {
      if (!document.body.contains(countEl)) { clearInterval(countTimer); return; }
      var txt = _celCountdownText(countTs);
      if (countEl.textContent !== txt) {
        countEl.textContent = txt;
        if (liveEl) liveEl.textContent = txt;
      }
    }, 1000);
    // Detach timer when the panel re-renders or unmounts
    if (slotEl.__celCountTimer) clearInterval(slotEl.__celCountTimer);
    slotEl.__celCountTimer = countTimer;
  }

    // Wire view toggle via overflow menu chips (Cards / Grid / Table)
    var cardsContainer = slotEl.querySelector('#cel-view-cards-container');
    var gridContainer = slotEl.querySelector('#cel-view-grid-container');
    var tableContainer = slotEl.querySelector('#cel-view-table-container');
    // NO `label` here. The view chips are RENDERED by `_buildCelViewButtons`,
    // which owns the one translated vocabulary (EN + ES); a second copy inside
    // VIEW_CYCLE was dead data that had already drifted - the Grid entry was a
    // hardcoded English string with no ES value at all, and the Cards fallback
    // read "🎴 Cards" where the renderer's own fallback says "🎴 3D Flow". A
    // third copy of the same three words is how the chip and the state drift.
    var VIEW_CYCLE = [
      { id: 'cards', container: cardsContainer },
      { id: 'grid',  container: gridContainer },
      { id: 'table', container: tableContainer }
    ];
    var currentViewIdx = 0;

   function _setActiveView(idx) {
     currentViewIdx = idx;
     var view = VIEW_CYCLE[idx];
     // Keep the rendered attribute truthful so the CSS first-paint rules and
     // the inline displays below can never disagree about which view is live.
     var viewRoot = slotEl.querySelector('.cel-full-root');
     if (viewRoot) viewRoot.setAttribute('data-cel-view', view.id);
     for (var vi = 0; vi < VIEW_CYCLE.length; vi++) {
       var c = VIEW_CYCLE[vi].container;
       if (!c) continue;
       c.style.display = (vi === idx) ? (vi === 1 ? 'grid' : 'block') : 'none';
     }
     // Update overflow chips
     var chips = slotEl.querySelectorAll('.panel-overflow-chk[data-view]');
     for (var ck = 0; ck < chips.length; ck++) {
       var isChipActive = chips[ck].getAttribute('data-view') === view.id;
       chips[ck].classList.toggle('active', isChipActive);
       chips[ck].setAttribute('aria-checked', isChipActive ? 'true' : 'false');
     }
   }

   // Wire view chips from overflow menu
   var viewChips = slotEl.querySelectorAll('.panel-overflow-chk[data-view]');
   if (viewChips.length && (cardsContainer || gridContainer)) {
     for (var vk = 0; vk < viewChips.length; vk++) {
       (function (chip) {
         chip.addEventListener('click', function () {
           var viewId = chip.getAttribute('data-view');
           var idx = VIEW_CYCLE.findIndex(function (v) { return v.id === viewId; });
           if (idx !== -1) {
             // Close popover
             var popover = slotEl.querySelector('#cel-overflow-popover');
             if (popover) popover.hidden = true;
             _setCelView(viewId);
             _setActiveView(idx);
           }
         });
       })(viewChips[vk]);
     }
   }
   // Initialize with the user's persisted view (default Cards / 3D Flow).
   // Runs whenever the containers exist, NOT only when the overflow chips were
   // found: the chips are how the user CHANGES the view, not what makes the
   // rendered surfaces agree with it.
   if (cardsContainer || gridContainer || tableContainer) _setActiveView(_celViewIdx());

   // Wire sortable table headers
  var tableSortState = { column: null, asc: true };
  var sortHeaders = slotEl.querySelectorAll('.cel-sort-th');
  var tableTbody = slotEl.querySelector('#cel-view-table tbody');

  function _renderSortIndicators() {
    for (var sh = 0; sh < sortHeaders.length; sh++) {
      var th = sortHeaders[sh];
      var col = th.getAttribute('data-sort');
      var baseLabel = th.getAttribute('data-base-label') || th.textContent.replace(/[⇅▲▼]/g, '').trim();
      th.setAttribute('data-base-label', baseLabel);
      if (col === tableSortState.column) {
        th.classList.add('active');
        th.textContent = baseLabel + (tableSortState.asc ? ' ▲' : ' ▼');
      } else {
        th.classList.remove('active');
        th.textContent = baseLabel + ' ⇅';
      }
    }
  }

  function _sortEventsBy(column) {
    tableSortState.asc = (tableSortState.column === column) ? !tableSortState.asc : true;
    tableSortState.column = column;
    // Sort a copy to avoid mutating the shared events array (which would stale grid/flow card indices)
    events = events.slice().sort(function (a, b) {
      var va, vb;
      if (column === 'name') { va = (a.name || '').toLowerCase(); vb = (b.name || '').toLowerCase(); }
      else if (column === 'type') { va = (a.type || '').toLowerCase(); vb = (b.type || '').toLowerCase(); }
      else if (column === 'date') { va = a.date ? a.date.getTime() : 0; vb = b.date ? b.date.getTime() : 0; }
      else if (column === 'desc') { va = _celDesc(a).toLowerCase(); vb = _celDesc(b).toLowerCase(); }
      else { va = 0; vb = 0; }
      if (va < vb) return tableSortState.asc ? -1 : 1;
      if (va > vb) return tableSortState.asc ? 1 : -1;
      return 0;
    });
  }

  function _renderTableBody() {
    if (!tableTbody) return;
    var html = '';
    var groups = _groupCelEvents(events, S);
    for (var g = 0; g < groups.length; g++) {
      var grp = groups[g];
      html += '<tr class="cel-group-row"><td colspan="5"><span aria-hidden="true">' + (grp.iconSvg || grp.icon || _celSvg('svgCalendar','📅')) + '</span> ' + _escCele(grp.label) + ' (' + grp.items.length + ')</td></tr>';
      for (var i = 0; i < grp.items.length; i++) {
        var et = grp.items[i];
        var idx = events.indexOf(et);
        html += '<tr class="cel-table-row cel-item-clickable" data-event-idx="' + idx + '" data-cat="' + _escCele(et.type) + '">'
          + '<td class="cel-td-name">' + _escCele(et.name) + '</td>'
          + '<td class="cel-td-cat">' + _escCele(S.t('panel.celestial.type.' + (et.type || 'other'), et.type || 'Other')) + '</td>'
          + '<td class="cel-td-date">' + (et.date ? _celDateLabel(et.date) : S.t('panel.celestial.upcoming', 'UPCOMING')) + '</td>'
          + '<td class="cel-td-desc">' + _escCele(_celDescTranslated(S, et)) + '</td>'
          + '<td class="cel-td-action"><button type="button" class="cel-inspect-btn">' + S.t('panel.celestial.inspect', 'Inspect') + '</button></td>'
          + '</tr>';
      }
    }
    tableTbody.innerHTML = html;
    _wireTableRows();
  }

  function _wireTableRows() {
    // The cold-cache branch above replaces the WHOLE table container's
    // innerHTML with a skeleton `<div>`, which detaches `#cel-view-table`
    // and its `<tbody>` — so `tableTbody` is null on exactly the path a
    // FIRST open takes (no cached provider data). Without this guard the
    // TypeError escaped `celestialPanelMount`, `mountPanel` threw, the
    // inspector never opened, and the rail tab looked completely inert
    // (user report: "click Celestial Outlook, nothing happens"). Every
    // sibling reader of `tableTbody` — `_renderTableBody`, the sort-header
    // block — already guards; this one had to as well.
    if (!tableTbody) return;
    var rows = tableTbody.querySelectorAll('.cel-item-clickable');
    for (var m = 0; m < rows.length; m++) {
      (function (el) {
        el.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var idx = parseInt(el.getAttribute('data-event-idx'), 10);
          if (!isNaN(idx) && events[idx]) {
            _openCelestialEventDetail(events[idx]);
          }
        });
      })(rows[m]);
    }
  }

  // Wire the initially rendered table rows as well as rows rebuilt after sort.
  _wireTableRows();

  // Sort-header wiring, extracted for the same reason as _wireTableRows():
  // the cold-cache path REBUILDS the header cells from an HTML string, so the
  // restored `<th>`s are new nodes with no listeners. Kept a function so
  // restoreEmptyState() can re-attach them.
  function _wireSortHeaders() {
    if (!sortHeaders.length || !tableTbody) return;
    _renderSortIndicators();
    for (var s = 0; s < sortHeaders.length; s++) {
      (function (th) {
        th.addEventListener('click', function () {
          var col = th.getAttribute('data-sort');
          if (!col) return;
          _sortEventsBy(col);
          _renderSortIndicators();
          _renderTableBody();
        });
      })(sortHeaders[s]);
    }
  }
  _wireSortHeaders();

  // ── Interactive wiring ───────────────────────────────────────────────────
  // ONE place that attaches listeners to the rendered rows, cards, tiles and
  // buttons. It exists as a re-runnable function, not a straight-line run,
  // because the cold-cache branch above REPLACES the featured / grid / table
  // containers with skeleton markup and then restores them from a captured
  // HTML STRING. Restoring markup does not restore listeners: every restored
  // node is brand new, so a `restoreEmptyState()` that put the DOM back and
  // stopped left the cards fully visible and completely inert — the grid
  // "Inspect" button did nothing at all (user report).
  //
  // Called once after the initial render and again after every restore.
  function _wireInteractiveRows() {
    // Condensed and grid cards need their own inspection handler. Table rows
    // are intentionally handled only by _wireTableRows(), which is rerun after
    // each table sort/render and prevents duplicate detail opens.
    var gridInspectButtons = slotEl.querySelectorAll('#cel-view-grid-container .cel-card-inspect-btn');
    for (var gib = 0; gib < gridInspectButtons.length; gib++) {
      gridInspectButtons[gib].addEventListener('click', function (ev) {
        ev.stopPropagation();
        var idx = parseInt(ev.currentTarget.getAttribute('data-event-idx'), 10);
        if (!isNaN(idx) && events[idx]) {
          _openCelestialEventDetail(Object.assign({}, events[idx], {
            description: _celDescTranslated(S, events[idx])
          }));
        }
      });
    }

    // The grid CARD is a button in its own right (`role="button"`, tabindex 0),
    // so tapping anywhere on it must open the same detail its Inspect button
    // opens. It was excluded from the pass below — that selector skips cards
    // containing an Inspect button so the button is not wired twice — and only
    // the button had a listener, so the card body (most of the surface) did
    // nothing at all (user report 2026-12-10).
    var gridCards = slotEl.querySelectorAll('#cel-view-grid-container .cel-card[data-event-idx]');
    for (var gci = 0; gci < gridCards.length; gci++) {
      (function (card) {
        function openGridCard(ev) {
          // Nested controls (the Inspect button, any future action) own their tap.
          if (ev.target && ev.target.closest && ev.target.closest('button, a')) return;
          if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
          if (ev.type === 'keydown') ev.preventDefault();
          ev.stopPropagation();
          var idx = parseInt(card.getAttribute('data-event-idx'), 10);
          if (!isNaN(idx) && events[idx]) {
            _openCelestialEventDetail(Object.assign({}, events[idx], {
              description: _celDescTranslated(S, events[idx])
            }));
          }
        }
        card.addEventListener('click', openGridCard);
        card.addEventListener('keydown', openGridCard);
      })(gridCards[gci]);
    }

    var nonTableItems = slotEl.querySelectorAll('.sheet-condensed .cel-item-clickable, #cel-view-grid-container .cel-item-clickable:not(:has(.cel-card-inspect-btn))');
    for (var nti = 0; nti < nonTableItems.length; nti++) {
      (function (el) {
        function openNonTableItem(ev) {
          if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
          if (ev.type === 'keydown') ev.preventDefault();
          ev.stopPropagation();
          var idx = parseInt(el.getAttribute('data-event-idx'), 10);
          if (!isNaN(idx) && events[idx]) _openCelestialEventDetail(events[idx]);
        }
        el.addEventListener('click', openNonTableItem);
        el.addEventListener('keydown', openNonTableItem);
      })(nonTableItems[nti]);
    }

    // Wire 3D Flow Card view items (cards, inspect buttons, calendar buttons)
    var flowCardItems = slotEl.querySelectorAll('#cel-view-cards-container .cel-flow-card');
    for (var fci = 0; fci < flowCardItems.length; fci++) {
      (function (card) {
        function openFlowCard(ev) {
          if (ev.target && ev.target.closest && (ev.target.closest('.flow-card-btn-icon') || ev.target.closest('.cel-card-cal-btn'))) {
            return;
          }
          if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
          if (ev.type === 'keydown') ev.preventDefault();
          ev.stopPropagation();
          var idx = parseInt(card.getAttribute('data-event-idx'), 10);
          if (!isNaN(idx) && events[idx]) _openCelestialEventDetail(events[idx]);
        }
        card.addEventListener('click', openFlowCard);
        card.addEventListener('keydown', openFlowCard);
      })(flowCardItems[fci]);
    }

    var calBtns = slotEl.querySelectorAll('#cel-view-cards-container .cel-card-cal-btn');
    for (var cbi = 0; cbi < calBtns.length; cbi++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          if (window._openCelestialGoogleCalendar) window._openCelestialGoogleCalendar(btn);
        });
      })(calBtns[cbi]);
    }

    var showAllBtn = slotEl.querySelector('[data-cel-deepsky-showall]');
    if (showAllBtn) {
      showAllBtn.addEventListener('click', function () {
        var grid = slotEl.querySelector('.cel-deepsky-grid');
        if (!grid) return;
        var expanded = showAllBtn.getAttribute('aria-expanded') === 'true';
        var extras = grid.querySelectorAll('.cel-deepsky-tile[data-cel-extra="1"]');
        for (var xi = 0; xi < extras.length; xi++) extras[xi].hidden = expanded;
        showAllBtn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
        showAllBtn.textContent = expanded
          ? _celT(window._sharedPanel, 'panel.celestial.showAllObjects', 'Show all {n} objects').replace('{n}', String(grid.querySelectorAll('.cel-deepsky-tile').length))
          : _celT(window._sharedPanel, 'panel.celestial.showLess', 'Show less');
      });
    }

    slotEl.addEventListener('click', function (ev) {
      var satellitesOpen = ev && ev.target && ev.target.closest ? ev.target.closest('[data-cel-satellites-open]') : null;
      if (satellitesOpen) {
        if (ev.preventDefault) ev.preventDefault();
        _openSatellitesDetail();
      }
    });

    // Wire Visible Tonight tiles + Starlink rows: tap to open detail sub-panel.
    // tonightTargets is computed from the same data the body HTML used.
    try {
      var starlinkSnap = null;
      try {
        if (typeof window !== 'undefined' && window.StarlinkDataService &&
            typeof window.StarlinkDataService.getCached === 'function') {
          var _slCtx = _resolveMissionContext();
          if (typeof _slCtx.lat === 'number' && typeof _slCtx.lon === 'number') {
            starlinkSnap = window.StarlinkDataService.getCached() || null;
          }
        }
      } catch (_) {}
      // The list the rendered tiles were built from (published above). Reading it
      // keeps every `data-target-idx` aligned with the markup; recomputing here
      // would drift from the tiles — and did throw (see the note there).
      var tonightTargets = (typeof window !== 'undefined' && window._celTonightTargets) || [];
      // Tiles: deep-sky objects + planets + Starlink passes in the tonight grid
      var tiles = slotEl.querySelectorAll('.cel-deepsky-tile[data-target-idx]');
      for (var ti = 0; ti < tiles.length; ti++) {
        (function (el) {
          function openTile(ev) {
            if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
            if (ev.type === 'keydown') ev.preventDefault();
            ev.stopPropagation();
            var idx = parseInt(el.getAttribute('data-target-idx'), 10);
            if (!isNaN(idx) && tonightTargets[idx]) {
              _openCelestialEventDetail(_celTonightTileEvent(tonightTargets[idx], S));
            }
          }
          el.addEventListener('click', openTile);
          el.addEventListener('keydown', openTile);
        })(tiles[ti]);
      }
      // Starlink pass rows
      var starlinkData = starlinkSnap;
      var passRows = slotEl.querySelectorAll('.cel-starlink-pass[data-pass-idx]');
      for (var pri = 0; pri < passRows.length; pri++) {
        (function (el) {
          function openPass(ev) {
            if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
            if (ev.type === 'keydown') ev.preventDefault();
            ev.stopPropagation();
            var idx = parseInt(el.getAttribute('data-pass-idx'), 10);
            // Find the pass data from tonightTargets (Starlink passes are type 'satellite')
            if (!isNaN(idx)) {
              var passTarget = null;
              for (var j = 0; j < tonightTargets.length; j++) {
                if (tonightTargets[j].type === 'satellite') {
                  if (idx === 0) { passTarget = tonightTargets[j]; break; }
                  idx--;
                }
              }
              if (passTarget) {
                _openCelestialEventDetail({
                  name: passTarget.name, type: 'satellite', date: null,
                  bestAlt: passTarget.bestAlt, altitude: passTarget.bestAlt,
                  visibleTonight: passTarget.visibleTonight,
                  description: passTarget.name + ' — Starlink pass visible tonight'
                });
              }
            }
          }
          el.addEventListener('click', openPass);
          el.addEventListener('keydown', openPass);
        })(passRows[pri]);
      }
      // Starlink re-entry rows
      var reentryRows = slotEl.querySelectorAll('.cel-starlink-reentry[data-reentry-idx]');
      for (var rri = 0; rri < reentryRows.length; rri++) {
        (function (el) {
          function openReentry(ev) {
            if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
            if (ev.type === 'keydown') ev.preventDefault();
            ev.stopPropagation();
            var idx = parseInt(el.getAttribute('data-reentry-idx'), 10);
            if (!isNaN(idx)) {
              var reTarget = null;
              for (var j = 0; j < tonightTargets.length; j++) {
                if (tonightTargets[j].type === 'satellite') {
                  if (idx === 0) { reTarget = tonightTargets[j]; break; }
                  idx--;
                }
              }
              if (reTarget) {
                _openCelestialEventDetail({
                  name: reTarget.name, type: 'satellite', date: null,
                  description: reTarget.name + ' — Starlink re-entry event'
                });
              }
            }
          }
          el.addEventListener('click', openReentry);
          el.addEventListener('keydown', openReentry);
        })(reentryRows[rri]);
      }
    } catch (_) { /* best-effort — tonight targets wiring is non-critical */ }
  }


  // Attach every row / card / tile listener for the CURRENT DOM. Declared as a
  // hoisted function so `restoreEmptyState` (defined far above, inside the
  // cold-cache branch) can call it after it puts the markup back.
  _wireInteractiveRows();

  // Persist the Tonight context open/closed state so it doesn't collapse on re-render/day change
  var tonightDetailsEl = slotEl.querySelector('.cel-solar-context');
  if (tonightDetailsEl) {
    tonightDetailsEl.addEventListener('toggle', function () {
      _celSetTonightContextOpen(!!tonightDetailsEl.open);
    });
  }

  // Tap-through: when the mount was requested WITH an event (the Near Events
  // card hands over the tapped event as props.event), open its detail now
  // that the list + panel chrome are live.
  _celOpenPendingEventDetail(slotEl, props, events);
}

// One promotion per mount of the satellite snapshots into the row and the event
// list (see the satellites fetch above); reset on unmount so a later open can
// promote again.
var _celSatellitesPromoted = false;

function celestialPanelUnmount(slotEl) {
  _celSatellitesPromoted = false;
  _celDayOffset = 0;
  if (_setlocStop) { _setlocStop(); _setlocStop = null; }
  _cleanupCelestialMount(slotEl);
  // The tap-through marker is per-mount: a fresh open of the panel may show
  // the requested event's detail again (re-mounts of the SAME mount keep it
  // set so a dismissed detail never pops back open).
  if (slotEl) slotEl.__celDetailEvent = null;
}
function celestialPanelRefresh(slotEl, props) { celestialPanelMount(slotEl, props); }
var CelestialOutlookPanel = { mount: celestialPanelMount, unmount: celestialPanelUnmount, refresh: celestialPanelRefresh, getContent: function (props) { return _celestialPanelBuildBodyHtml(props).html; } };

if (typeof window !== 'undefined') {
  window.CelestialOutlookPanel = CelestialOutlookPanel;

  /** Export all upcoming celestial events as an .ics file (mirrors Lunar's
   *  dark-sky export so the overflow menu can offer "Add all events").
   *  @param {Object} S - shared panel helper (for i18n labels) */
  window._exportCelestialICS = function (S) {
    var events = _celestialPanelReadEvents();
    var list = [];
    for (var i = 0; i < events.length; i++) {
      if (events[i] && events[i].date) list.push(events[i]);
    }
    if (!list.length) {
      if (window.globalShowToast) window.globalShowToast((S && typeof S.t === 'function' ? S.t('panel.celestial.noEventsToExport', 'No upcoming events to export') : 'No upcoming events to export'), 'info');
      return;
    }
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Trip Dialer//Celestial Outlook//EN'];
    for (var e = 0; e < list.length; e++) {
      var ev = list[e];
      var dt = ev.date;
      var uid = 'cel-' + dt.getTime() + '-' + e + '@ultripplanner';
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + uid);
      lines.push('DTSTART:' + _celICSStamp(dt));
      lines.push('DTEND:' + _celICSStamp(new Date(dt.getTime() + 3600000)));
      lines.push('SUMMARY:' + _celICSsafe(ev.name || 'Celestial Event'));
      lines.push('DESCRIPTION:' + _celICSsafe((ev.type || 'celestial') + ' event from Trip Dialer'));
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    var blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8;' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', 'celestial_events.ics');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    var exportMsg = (S && typeof S.t === 'function')
      ? String(S.t('panel.celestial.exportedICS', '\uD83D\uDCC5 ' + list.length + ' celestial events exported as ICS')).replace(/\{count\}/g, String(list.length))
      : '📅 ' + list.length + ' celestial events exported as ICS';
    if (window.globalShowToast) window.globalShowToast(exportMsg, 'info', 6000);
  };

  /** Build an ICS date-time stamp (YYYYMMDDTHHMMSSZ) from a Date. */
  function _celICSStamp(d) {
    return String(d.getUTCFullYear())
      + String(d.getUTCMonth() + 1).padStart(2, '0')
      + String(d.getUTCDate()).padStart(2, '0')
      + 'T' + String(d.getUTCHours()).padStart(2, '0')
      + String(d.getUTCMinutes()).padStart(2, '0')
      + String(d.getUTCSeconds()).padStart(2, '0')
      + 'Z';
  }

  /** Escape ICS text-field line breaks / commas to keep the blob well-formed. */
  function _celICSsafe(s) {
    return String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').replace(/;/g, '\\;').replace(/,/g, '\\,');
  }

  window._openCelestialGoogleCalendar = function (btn) {
    if (!btn) return;
    var name = btn.getAttribute('data-event-name') || 'Celestial Event';
    var dateTs = btn.getAttribute('data-event-date');
    var evDate = dateTs ? new Date(parseInt(dateTs, 10)) : new Date();
    // UTC via the shared stamp helper. This used to build the string from
    // getFullYear/getHours (LOCAL wall-clock) and then append 'Z', so every
    // event landed at the wrong absolute time by the viewer's UTC offset and
    // disagreed with the .ics export from the very same Date.
    var start = _celICSStamp(evDate);
    var end = _celICSStamp(new Date(evDate.getTime() + 3600000));
    var url = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text='
      + encodeURIComponent(name)
      + '&dates=' + start + '/' + end
      + '&details=' + encodeURIComponent('Celestial event from Trip Dialer');
    window.open(url, '_blank', 'noopener');
  };

    window._planTripFromEvent = function (btn) {
      if (!btn || !window.globalShellMode || typeof window.globalShellMode.set !== 'function') return;
      // Guard: block Plan Trip from the active trip context. In deployed mode
      // the user is already on trail — creating a new plan from a celestial
      // event here would silently override the current trip.
      var currentMode = (typeof window.globalShellMode.currentMode === 'function')
        ? window.globalShellMode.currentMode()
        : (window.globalShellMode._currentMode || '');
      // Same predicate the detail footer uses to decide whether to draw the
      // Plan Trip CTA at all — one answer, two callers.
      if (_celInActiveTrip() || currentMode === 'deployed' || currentMode === 'ontrail') {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(_celT(window._sharedPanel, 'panel.celestial.activeTripBlock', 'You are already on an active trip. Complete or dismiss it before planning a new one.'), 'warning');
        }
        return;
      }
     var doPlan = function () {
     // Close any open sub-panel first (e.g. event detail overlay), then
     // close the inspector slot so the canvas has full viewport space
     // for the Trip Designer view.
     if (window.globalRightInspector) {
       if (typeof window.globalRightInspector.closeSubPanel === 'function') {
         try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
       }
       if (typeof window.globalRightInspector.close === 'function') {
         try { window.globalRightInspector.close(); } catch (_) {}
       }
     }
     var name = btn.getAttribute('data-event-name') || 'Celestial Trip';
    var dateTs = btn.getAttribute('data-event-date');
    var evDate = dateTs ? new Date(parseInt(dateTs, 10)) : new Date();
    var yyyy = evDate.getFullYear();
    var mm = String(evDate.getMonth() + 1).padStart(2, '0');
    var dd = String(evDate.getDate()).padStart(2, '0');
    var hh = String(evDate.getHours()).padStart(2, '0');
    var mi = String(evDate.getMinutes()).padStart(2, '0');
    var startDate = yyyy + '-' + mm + '-' + dd + 'T' + hh + ':' + mi;

    window.globalShellMode.set('designing');

    setTimeout(function () {
      var canvas = document.getElementById('shell-canvas');
      if (!canvas) return;
      if (typeof window.globalMountTripDesignerView === 'function') {
        window.globalMountTripDesignerView(canvas, { startDateOverride: startDate });
      }
      setTimeout(function () {
        // Every Trip Designer hook is guarded so a refactor of the designer
        // cannot break the Plan Trip flow silently (each call degrades to
        // best-effort). The whole block is also wrapped so a single throw
        // never leaves the designer half-populated.
        try {
          if (typeof window.tdSetField === 'function') {
            window.tdSetField(canvas, 'activity', 'hike');
          }
          if (typeof window.tdSetDuration === 'function') {
            window.tdSetDuration(canvas, 1);
          }
          var nameInput = canvas.querySelector('#td-trip-name');
          if (nameInput) nameInput.value = name;
          if (typeof window.tdSetField === 'function') {
            window.tdSetField(canvas, 'tripName', name);
          }
          if (typeof window.tdRefreshCompletion === 'function') {
            window.tdRefreshCompletion(canvas, window.tdGetState ? window.tdGetState() : null);
          }
        } catch (_) { /* best-effort — designer still mounts with defaults */ }
        // Do not remount Celestial here. The inspector was intentionally
        // closed above so Trip Designer owns the canvas without the old
        // event-detail/right-panel overlay reopening over it.
      }, 100);
    }, 50);
     };
     // Single source of truth: the shared create-trip gate
     // (globalConfirmTripCreation, ModalsController) shows the discard
     // confirmation when an active trip exists, then runs doPlan() AFTER
     // the canonical teardown — the new trip starts from a clean slate.
     if (typeof window.globalConfirmTripCreation === 'function') {
       window.globalConfirmTripCreation(doPlan);
     } else {
       doPlan();
     }
   };

  // ── P5.1 — Self-register with the inspector slot so the sidebar rail
  // can open this panel via globalRightInspector.mountPanel('celestial').
  //
  // Load-order: this code runs at module-eval time inside the IIFE. If
  // InspectorSlot.mjs's singleton `globalRightInspector` evaluates LATER
  // in the same <script type="module"> block, the immediate registerIfReady
  // call has nothing to attach to and would be dropped. Defense-in-depth:
  // try immediately, then queue a one-shot retry if InspectorSlot isn't on
  // window yet. (registerIfReady also retries internally when panelLoader
  // returns null — covers the panel-object race independently.)
  // P5.12 — Pending-registration queue strategy (mirrors WidgetPanel.mjs).
  //   1. globalRightInspector IS on window (InspectorSlot loaded first):
  //      register immediately via registerIfReady.
  //   2. globalRightInspector NOT on window (panel loaded first OR
  //      InspectorSlot is still a <script type="module"> being parsed,
  //      so document.readyState is already 'interactive'/'complete' and
  //      a DOMContentLoaded retry would NEVER fire): enqueue
  //      {id, loader} on window.__pendingRegistrations. InspectorSlot's
  //      P5.12 block drains the queue at the end of its module evaluation.
  //   3. document.readyState is still 'loading' (classic <script> order)
  //      AND InspectorSlot isn't yet live: add a DOMContentLoaded retry
  //      that calls _celTryRegister once the event fires.
  function _celPanelLoader() { return window.CelestialOutlookPanel; }
  // P5.18 — _celTryRegister now returns a boolean so the P5.16 polling
  // correctly clears itself the moment registration is attempted. See
  // WidgetPanel.mjs#_wgTryRegister for the full rationale.
  function _celTryRegister() {
    if (window.globalRightInspector &&
        typeof window.globalRightInspector.registerIfReady === 'function') {
      window.globalRightInspector.registerIfReady('celestial', _celPanelLoader);
      return true;  // sync registration attempt made
    }
    if (typeof window !== 'undefined') {
      window.__pendingRegistrations = window.__pendingRegistrations || [];
      var _celExists = false;
      for (var _celi = 0; _celi < window.__pendingRegistrations.length; _celi++) {
        if (window.__pendingRegistrations[_celi] && window.__pendingRegistrations[_celi].id === 'celestial') {
          _celExists = true;
          break;
        }
      }
      if (!_celExists) {
        window.__pendingRegistrations.push({ id: 'celestial', loader: _celPanelLoader });
      }
      return true;  // queued OR already-queued → "I tried" success
    }
    return false;  // no window → true failure (rare)
  }
  _celTryRegister();
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', _celTryRegister);
    } else if (window.globalRightInspector &&
               typeof window.globalRightInspector.registerIfReady === 'function') {
      _celTryRegister();
    }
  }

  // P5.16 — Polling fallback (mirrors WidgetPanel.mjs#P5.16). Covers the
  // residual load-order case where the document is already past 'loading'
  // AND InspectorSlot hasn't yet exported `globalRightInspector` — neither
  // pending-queue drain nor DOMContentLoaded retry catches that narrow
  // case. Self-clears the moment `_celTryRegister` succeeds; console.warns
  // on the 30×200ms=6s ceiling so the failure mode is loud instead of
  // silent. The Celestial panel ALSO has a parallel direct-registration
  // path via index-shell.html lines 1156, so this is mainly belt-and-
  // suspenders; if BOTH paths fail, this is the last line of defence.
  var _celAttempts = 0;
  var _celMaxAttempts = 30;
  var _celInterval = setInterval(function () {
    if (_celTryRegister()) {
      clearInterval(_celInterval);
      return;
    }
    _celAttempts++;
    if (_celAttempts >= _celMaxAttempts) {
      clearInterval(_celInterval);
      if (typeof console !== 'undefined') {
        console.warn('[CelestialOutlookPanel] failed to register after '
          + _celMaxAttempts + ' attempts ('
          + (Math.round(_celMaxAttempts * 200 / 100) / 10)
          + 's) — sidebar "Celestial" click will not open the panel. '
          + 'Window has globalRightInspector=' + (typeof window.globalRightInspector)
          + ' globalRightInspector.registerIfReady='
          + (typeof (window.globalRightInspector && window.globalRightInspector.registerIfReady))
          + ' window.CelestialOutlookPanel=' + (typeof window.CelestialOutlookPanel) + '.');
      }
    }
  }, 200);
}
