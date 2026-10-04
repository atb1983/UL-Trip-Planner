/**
 * src/services/CelestialCatalogue.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Single source of truth for the constellation catalogue, the moonlight
 * visibility grade, and the sun-time resolution used by the Celestial & Sky
 * card (CelestialWidget.mjs) and the inspector panel (CelestialFullWidget.mjs).
 *
 * WHY THIS FILE EXISTS: both widgets carried a private copy of the
 * month → constellation table, the name → icon map and the grade function.
 * The copies had already drifted — the inspector's grade returned a CSS class
 * the compact card lacked, and only the inspector knew each constellation's
 * bright-star highlight — so a name present in one catalogue could silently
 * fall through to a generic icon in the other. Both surfaces now read this
 * module, so a new constellation or grade band is defined exactly once.
 *
 * Sun times: real data wins. `resolveSunTimes()` reads the SAME sources the
 * Celestial Outlook panel reads (AstroEventsService → the persisted
 * `td_astro_events_v3` payload), so the card and the panel can no longer
 * disagree about the same night. Only when no real data exists does it fall
 * back to `sunTimesForMonth()`, the mid-latitude table the card has always
 * shown. Values are returned as 24h "HH:MM" strings to match the card's
 * compact "05:30–19:30" contract.
 *
 * Deliberate boundary: the Celestial Outlook *panel*
 * (src/panels/CelestialOutlookPanel.mjs) keeps its own `_CEL_CONSTELLATIONS`
 * RA/dec model. That is a different algorithm — it computes which
 * constellations transit at local midnight plus hemisphere-aware circumpolar
 * sets — and the panel is an inlined module-block include whose `import`
 * lines the build strips, so reaching this module would require a new
 * `window.*` bridge, which the architecture rules forbid.
 *
 * Plain ESM export, no `import` statements and no `window` attachment:
 * mirrored to public/js/services/CelestialCatalogue.mjs and imported by the
 * widget modules as `/js/services/CelestialCatalogue.mjs`. Being dependency
 * free is what lets the vm-based widget test harnesses inline this file ahead
 * of the widget source (the same way the include pipeline concatenates
 * modules) without needing a bridge.
 */

'use strict';

// ── Constellation catalogue ────────────────────────────────────────────
// `highlight` names the bright star / asterism the inspector row shows.
var CONSTELLATIONS = [
  { name: 'Orion', icon: '\uD83D\uDD2D', highlight: 'Betelgeuse · Rigel' },
  { name: 'Gemini', icon: '\u2728', highlight: 'Castor & Pollux' },
  { name: 'Taurus', icon: '\uD83D\uDC02', highlight: 'Aldebaran · Pleiades' },
  { name: 'Canis Major', icon: '\uD83D\uDC15', highlight: 'Sirius — brightest star' },
  { name: 'Auriga', icon: '\u2B50', highlight: 'Capella · twin kids' },
  { name: 'Leo', icon: '\uD83E\uDD81', highlight: 'Regulus · Sickle' },
  { name: 'Virgo', icon: '\uD83C\uDF0D', highlight: 'Spica · Virgo Cluster' },
  { name: 'Bo\u00F6tes', icon: '\uD83E\uDDD9', highlight: 'Arcturus' },
  { name: 'Ursa Major', icon: '\uD83D\uDC3B', highlight: 'Big Dipper · Dubhe' },
  { name: 'Cygnus', icon: '\uD83E\uDD89', highlight: 'Deneb · Northern Cross' },
  { name: 'Lyra', icon: '\uD83C\uDFB5', highlight: 'Vega' },
  { name: 'Aquila', icon: '\uD83E\uDD85', highlight: 'Altair' },
  { name: 'Scorpius', icon: '\uD83E\uDD82', highlight: 'Antares' },
  { name: 'Sagittarius', icon: '\uD83C\uDF0C', highlight: 'Galactic centre' },
  { name: 'Pegasus', icon: '\uD83D\uDC34', highlight: 'Great Square' },
  { name: 'Andromeda', icon: '\uD83C\uDF00', highlight: 'Andromeda Galaxy' },
  { name: 'Cassiopeia', icon: '\uD83D\uDC26', highlight: 'W asterism' },
  { name: 'Perseus', icon: '\u2694\uFE0F', highlight: 'Double Cluster' },
  { name: 'Pisces', icon: '\uD83D\uDC1F', highlight: 'Vernal equinox' }
];

// Month (0-based, Jan = 0) → the four constellations best placed that night
// from a northern mid-latitude. The first entry is the headline name.
var CONSTELLATIONS_BY_MONTH = [
  ['Orion', 'Gemini', 'Taurus', 'Canis Major'],          // Jan
  ['Orion', 'Auriga', 'Gemini', 'Canis Major'],          // Feb
  ['Gemini', 'Leo', 'Auriga', 'Canis Major'],            // Mar
  ['Leo', 'Virgo', 'Ursa Major', 'Bo\u00F6tes'],          // Apr
  ['Virgo', 'Bo\u00F6tes', 'Leo', 'Ursa Major'],          // May
  ['Bo\u00F6tes', 'Cygnus', 'Lyra', 'Scorpius'],          // Jun
  ['Cygnus', 'Lyra', 'Aquila', 'Scorpius'],              // Jul
  ['Lyra', 'Aquila', 'Cygnus', 'Sagittarius'],           // Aug
  ['Pegasus', 'Andromeda', 'Aquila', 'Sagittarius'],     // Sep
  ['Pegasus', 'Andromeda', 'Cassiopeia', 'Perseus'],     // Oct
  ['Perseus', 'Cassiopeia', 'Pegasus', 'Andromeda'],     // Nov
  ['Orion', 'Taurus', 'Perseus', 'Cassiopeia']           // Dec
];

// June — the pre-existing fallback for an unparseable/missing trip date.
var DEFAULT_MONTH = 5;

/** Month index → constellation names visible that night (never empty). */
function constellationsForMonth(month) {
  var m = (typeof month === 'number' && month >= 0 && month <= 11) ? Math.floor(month) : DEFAULT_MONTH;
  return CONSTELLATIONS_BY_MONTH[m] || CONSTELLATIONS_BY_MONTH[DEFAULT_MONTH];
}

/** Name → full catalogue entry (icon + bright-star highlight), with a safe default. */
function constByName(name) {
  for (var i = 0; i < CONSTELLATIONS.length; i++) {
    if (CONSTELLATIONS[i].name === name) return CONSTELLATIONS[i];
  }
  return { name: name, icon: '\uD83D\uDD2D', highlight: '' };
}

/**
 * Moonlight → constellation visibility grade.
 *
 * @param {number|null|undefined} illumination moon illumination percent
 * @returns {{ label: string, cls: string }} `cls` is the CSS modifier
 *   (unknown | excellent | good | moonlit | washed) used for colour coding.
 */
function constGrade(illumination) {
  if (illumination == null) return { label: 'Unknown', cls: 'unknown' };
  if (illumination <= 15) return { label: 'Excellent', cls: 'excellent' };
  if (illumination <= 45) return { label: 'Good', cls: 'good' };
  if (illumination <= 75) return { label: 'Moonlit', cls: 'moonlit' };
  return { label: 'Washed out', cls: 'washed' };
}

/** Grade class → design-token colour for the inline grade label. */
function constGradeColor(cls) {
  if (cls === 'excellent') return 'var(--success,#10b981)';
  if (cls === 'good') return 'var(--text-accent,#22d3ee)';
  if (cls === 'moonlit') return 'var(--warning,#f59e0b)';
  return 'var(--text-tertiary,#64748b)';
}

// ── Sun times ──────────────────────────────────────────────────────────

// Mid-latitude (≈40°N) fallback, 24h "HH:MM". Kept month-based to preserve the
// card's long-standing display when no real sky data is available.
var SUN_TIMES_BY_MONTH = [
  { sunrise: '07:30', sunset: '16:45' }, // Jan
  { sunrise: '07:30', sunset: '16:45' }, // Feb
  { sunrise: '06:45', sunset: '17:30' }, // Mar
  { sunrise: '06:00', sunset: '19:30' }, // Apr
  { sunrise: '06:00', sunset: '19:30' }, // May
  { sunrise: '05:30', sunset: '19:30' }, // Jun
  { sunrise: '05:30', sunset: '19:30' }, // Jul
  { sunrise: '05:30', sunset: '19:30' }, // Aug
  { sunrise: '06:00', sunset: '19:30' }, // Sep
  { sunrise: '06:45', sunset: '17:30' }, // Oct
  { sunrise: '07:30', sunset: '16:45' }, // Nov
  { sunrise: '07:30', sunset: '16:45' }  // Dec
];

/** Mid-latitude fallback sunrise/sunset for a month index. */
function sunTimesForMonth(month) {
  var m = (typeof month === 'number' && month >= 0 && month <= 11) ? Math.floor(month) : DEFAULT_MONTH;
  return SUN_TIMES_BY_MONTH[m] || SUN_TIMES_BY_MONTH[DEFAULT_MONTH];
}

/**
 * Normalize a provider time string to the card's 24h "HH:MM" contract.
 * Accepts "07:05", "7:05 AM" and "19:05". Returns null when unparseable.
 * Mirrors SkyDataService.parseTimeToHours' accepted shapes.
 */
function to24h(value) {
  if (typeof value !== 'string') return null;
  var m = value.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return null;
  var h = parseInt(m[1], 10);
  var min = parseInt(m[2], 10);
  var ampm = (m[3] || '').toUpperCase();
  if (min > 59 || h > 23) return null;
  if (ampm === 'PM' && h < 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  return (h < 10 ? '0' : '') + h + ':' + (min < 10 ? '0' : '') + min;
}

/** Real sunrise/sunset from the same sources the Celestial Outlook panel reads. */
function readLiveSunTimes() {
  // Source 1: the persisted sky payload (AstroSkyPayload — browser-side owner
  // of the getAstroEventsData RPC result). This used to read
  // window.AstroEventsService, which is server-only and so always undefined.
  try {
    var sky = (typeof window !== 'undefined') ? window.AstroSkyPayload : null;
    if (sky && typeof sky.sunTimes === 'function') {
      var times = sky.sunTimes();
      var fromSvc = times ? normalizePair(times.sunrise, times.sunset) : null;
      if (fromSvc) return fromSvc;
    }
  } catch (_) { /* fall through to the persisted payload */ }

  // Source 2: persisted astronomy payload (canonical key, shared with the panel).
  try {
    var raw = (typeof window !== 'undefined' && window.localStorage)
      ? window.localStorage.getItem('td_astro_events_v3')
      : null;
    if (raw) {
      var data = JSON.parse(raw);
      var fromStore = data ? normalizePair(data.sunrise, data.sunset) : null;
      if (fromStore) return fromStore;
    }
  } catch (_) { /* fall back to the month table */ }

  return null;
}

/** Both times must normalize, otherwise the pair is unusable (mixed formats). */
function normalizePair(sunrise, sunset) {
  var rise = to24h(sunrise);
  var set = to24h(sunset);
  return (rise && set) ? { sunrise: rise, sunset: set, source: 'live' } : null;
}

/**
 * Sunrise/sunset for a trip date: real sky data when available, else the
 * mid-latitude month table. Always returns `{ sunrise, sunset, source }`.
 *
 * A missing or unparseable date falls back to the neutral default month rather
 * than "today", so a draft without a startDate renders the same times on every
 * day of the year (the card's long-standing behaviour).
 *
 * @param {Date|string} [date] trip date
 */
function resolveSunTimes(date) {
  var d = null;
  if (date instanceof Date) d = date;
  else if (typeof date === 'string' && date) d = new Date(date);
  if (d && isNaN(d.getTime())) d = null;
  var live = readLiveSunTimes();
  if (live) return live;
  var fallback = sunTimesForMonth(d ? d.getMonth() : DEFAULT_MONTH);
  return { sunrise: fallback.sunrise, sunset: fallback.sunset, source: 'fallback' };
}

export const CelestialCatalogue = {
  CONSTELLATIONS: CONSTELLATIONS,
  CONSTELLATIONS_BY_MONTH: CONSTELLATIONS_BY_MONTH,
  constellationsForMonth: constellationsForMonth,
  constByName: constByName,
  constGrade: constGrade,
  constGradeColor: constGradeColor,
  sunTimesForMonth: sunTimesForMonth,
  resolveSunTimes: resolveSunTimes,
  to24h: to24h
};
