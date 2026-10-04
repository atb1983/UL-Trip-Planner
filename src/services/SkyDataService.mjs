/**
 * src/services/SkyDataService.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Single source of truth for skyline data (sunrise/sunset/golden hour/moon
 * phase/illumination/rise-set times).
 *
 * WHY THIS FILE EXISTS: the dashboard Skyline widget (SkylineWidget.mjs) and
 * the Skytime inspector panel (SkytimePanel.mjs) each owned a private
 * `_readSkyData()` that drifted apart — the panel always filled values via a
 * no-home lat-40 astronomical fallback, while the widget only fell back when
 * a home location existed, so the widget rendered "—" everywhere until a
 * home was set. Both surfaces now read the same `SkyDataService.readSkyData()`
 * so every view of the same data always agrees (single source of truth).
 *
 * Data precedence (canonical, was SkytimePanel's implementation):
 *   1. AstroSkyPayload.sunTimes()  (API / validated-trip results)
 *   2. localStorage td_astro_events_v3   (persisted fetch payload)
 *   3. window.lastApiResult.weather      (trip plan result)
 *   4. LunarUtils                        (moon phase/illumination/rise-set)
 *   5. Astronomical declination math     (ALWAYS fills — defaults to lat 40
 *      when no home location is set, so times exist on every surface)
 *
 * Plain ESM export — mirrored to public/js/services/SkyDataService.mjs and
 * imported by the shell module block (SkytimePanel) and the Skyline widget.
 * No window attachment, no `import` statements of its own. The AstroSkyPayload
 * source-1 branch above DOES fire once a sky payload has been persisted from
 * the getAstroEventsData RPC; it is guarded only so a missing payload degrades
 * to the lower-precedence sources.
 */

'use strict';

// ── Time parsing / formatting (shared with the panel renderers) ────────

/** "7:05 AM" / "19:05" → decimal hours (NaN when unparseable). */
function parseTimeToHours(s) {
  if (!s || typeof s !== 'string') return NaN;
  var m = s.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return NaN;
  var h = parseInt(m[1], 10);
  var min = parseInt(m[2], 10);
  var ampm = (m[3] || '').toUpperCase();
  if (ampm === 'PM' && h < 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  return h + min / 60;
}

/** Decimal hours → formatted time. Follows the footer clock's 12h/24h
    preference (td_clock_24h) via TripTimeAdvisor.TimeFormat when available,
    falling back to AM/PM for backward compatibility. */
function formatTimeFromHours(decimalHr) {
  if (decimalHr == null || isNaN(decimalHr)) return '—';
  try {
    if (typeof window !== 'undefined' && window.TripTimeAdvisor &&
        typeof window.TripTimeAdvisor.TimeFormat === 'object' &&
        typeof window.TripTimeAdvisor.TimeFormat.formatHours === 'function') {
      return window.TripTimeAdvisor.TimeFormat.formatHours(decimalHr);
    }
  } catch (_) { /* fallback to legacy AM/PM */ }
  var h = Math.floor(decimalHr);
  var m = Math.round((decimalHr - h) * 60);
  if (m >= 60) { h += 1; m -= 60; }
  var ampm = h >= 12 ? 'PM' : 'AM';
  var h12 = h % 12;
  if (h12 === 0) h12 = 12;
  return h12 + ':' + (m < 10 ? '0' : '') + m + ' ' + ampm;
}

/** Moon phase name → unicode emoji glyph. */
function phaseToEmoji(phaseName) {
  var map = {
    'New Moon': '\ud83c\udf11',
    'Waxing Crescent': '\ud83c\udf12',
    'First Quarter': '\ud83c\udf13',
    'Waxing Gibbous': '\ud83c\udf14',
    'Full Moon': '\ud83c\udf15',
    'Waning Gibbous': '\ud83c\udf16',
    'Last Quarter': '\ud83c\udf17',
    'Waning Crescent': '\ud83c\udf18'
  };
  return map[phaseName] || '\ud83c\udf19';
}

// ── Home location ──────────────────────────────────────────────────────

function readHomeLocation() {
  var loc = window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function'
    ? window.globalLocationStore.getHomeLocationFlat()
    : null;
  return loc || { name: '', lat: null, lon: null };
}

/**
 * Compute moon phase + illumination for any date.  Single source of truth
 * for all surfaces (TD lunar card, AT celestial widget, pitch, SkylineWidget).
 * Delegates to LunarUtils (canonical synodic math).
 *
 * @param {Date} date
 * @returns {{ phaseName: string, illumination: number, fraction: number } | null}
 */
function computeMoonPhaseForDate(date) {
  if (!date || !(date instanceof Date) || isNaN(date.getTime())) return null;
  // Prefer LunarUtils (canonical synodic-month library).
  try {
    if (typeof window !== 'undefined' && window.LunarUtils && typeof window.LunarUtils.lunarFrac === 'function') {
      var frac = window.LunarUtils.lunarFrac(date.getTime());
      return {
        phaseName: window.LunarUtils.lunarPhaseName(frac),
        illumination: window.LunarUtils.lunarIllum(frac),
        fraction: frac
      };
    }
  } catch (_) {}
  // Last-resort: inline synodic approximation (same math as LunarUtils).
  try {
    var ref = Date.UTC(2024, 0, 11, 11, 57, 0);
    var synodicMs = 29.53059 * 86400000;
    var frac2 = ((date.getTime() - ref) % synodicMs) / synodicMs;
    if (frac2 < 0) frac2 += 1;
    var names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
      'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
    return {
      phaseName: names[Math.round(frac2 * 8) % 8],
      illumination: Math.round((1 - Math.cos(2 * Math.PI * frac2)) / 2 * 100),
      fraction: frac2
    };
  } catch (_) { return null; }
}

/**
 * Canonical skyline payload for "today".
 *
 * @param {Function} [t] optional i18n resolver (key, fallback) → string;
 *   used by surfaces that need translated labels (SkytimePanel passes S.t).
 *   Defaults to the English fallback.
 * @returns {object} superset consumed by both the Skyline widget and the
 *   Skytime panel (see README-less shape below).
 */
function readSkyData(t) {
  var _t = (typeof t === 'function') ? t : function (_, fallback) { return fallback; };

  var out = {
    sunrise: '—',
    sunset: '—',
    goldenHour: '—',
    moonPhase: '—',
    moonIllum: 0,
    daylightHrs: '—',
    dawn: '—',
    dusk: '—',
    solarNoon: '—',
    moonrise: '—',
    moonset: '—',
    moonEmoji: '\ud83c\udf19',
    stargazingQuality: 0,
    stargazingLabel: '—',
    stargazingColor: 'var(--text-tertiary, #64748b)',
    hasHome: false,
    homeName: '',
    lat: null,
    lon: null,
    nightStart: '—',
    nightEnd: '—',
    isNight: null,
    moonAltitude: null,
    moonAzimuth: null,
    sunAltitude: null,
    sunAzimuth: null,
    cloudCoverPct: null,
    humidityPct: null,
    bortleClass: null
  };

  var home = readHomeLocation();
  if (home && home.lat != null) {
    out.hasHome = true;
    out.homeName = home.name || '';
    out.lat = home.lat;
    out.lon = home.lon;
  }

  // Source 1: the persisted sky payload (AstroSkyPayload — the browser-side
  // owner of the getAstroEventsData RPC result). This used to read
  // window.AstroEventsService, which is server-only and so always undefined.
  try {
    if (typeof window !== 'undefined' && window.AstroSkyPayload &&
        typeof window.AstroSkyPayload.sunTimes === 'function') {
      {
        var times = window.AstroSkyPayload.sunTimes();
        if (times) {
          if (times.sunrise) out.sunrise = times.sunrise;
          if (times.sunset) out.sunset = times.sunset;
          if (times.goldenHour) out.goldenHour = times.goldenHour;
          if (times.moonPhase) out.moonPhase = times.moonPhase;
          if (times.moonIllum) out.moonIllum = times.moonIllum;
          if (times.moonrise) out.moonrise = times.moonrise;
          if (times.moonset) out.moonset = times.moonset;
        }
      }
    }
  } catch (_) {}

  // Source 1b: the persisted enriched sky payload.
  // Fills twilight, night, and positional fields that sunTimes() does not expose.
  try {
    if (typeof window !== 'undefined') {
      var sky = window.AstroSkyPayload;
      if (sky && typeof sky.read === 'function') {
        var enriched = sky.read();
        if (enriched) {
          if (enriched.twilight) {
            if (enriched.twilight.astronomical && out.nightStart === '—') out.nightStart = enriched.twilight.astronomical;
            if (enriched.twilight.nautical && out.dusk === '—') out.dusk = enriched.twilight.nautical;
            if (enriched.twilight.civil && out.dawn === '—') out.dawn = enriched.twilight.civil;
          }
          if (enriched.night) {
            if (enriched.night.start && out.nightStart === '—') out.nightStart = enriched.night.start;
            if (enriched.night.end && out.nightEnd === '—') out.nightEnd = enriched.night.end;
            if (typeof enriched.night.isNight === 'boolean') out.isNight = enriched.night.isNight;
          }
          if (enriched.moon) {
            if (enriched.moon.phase && out.moonPhase === '—') out.moonPhase = enriched.moon.phase;
            if (typeof enriched.moon.illumination === 'number' && !out.moonIllum) out.moonIllum = enriched.moon.illumination;
            if (enriched.moon.altitude != null) out.moonAltitude = enriched.moon.altitude;
            if (enriched.moon.azimuth != null) out.moonAzimuth = enriched.moon.azimuth;
          }
          if (enriched.sunAltitude != null) out.sunAltitude = enriched.sunAltitude;
          if (enriched.sunAzimuth != null) out.sunAzimuth = enriched.sunAzimuth;
          if (enriched.conditions) {
            if (typeof enriched.conditions.cloudCoverPct === 'number') out.cloudCoverPct = enriched.conditions.cloudCoverPct;
            if (typeof enriched.conditions.humidityPct === 'number') out.humidityPct = enriched.conditions.humidityPct;
            if (typeof enriched.conditions.bortleClass === 'number') out.bortleClass = enriched.conditions.bortleClass;
          }
        }
      }
    }
  } catch (_) {}

  // Source 2: persisted astro payload.
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_astro_events_v3');
    if (raw) {
      var data = JSON.parse(raw);
      if (data) {
        if (data.sunrise) out.sunrise = data.sunrise;
        if (data.sunset) out.sunset = data.sunset;
        if (data.goldenHour) out.goldenHour = data.goldenHour;
        if (data.moonPhase) out.moonPhase = data.moonPhase;
        if (data.moonIllum) out.moonIllum = data.moonIllum;
        if (data.moonrise) out.moonrise = data.moonrise;
        if (data.moonset) out.moonset = data.moonset;
      }
    }
  } catch (_) {}

  // Source 3: last trip-plan result.
  try {
    var lar = window.lastApiResult;
    if (lar && lar.weather) {
      var day0 = lar.weather.days && lar.weather.days[0];
      if (day0) {
        if (out.sunrise === '—' && day0.sunrise) out.sunrise = day0.sunrise;
        if (out.sunset === '—' && day0.sunset) out.sunset = day0.sunset;
        if (out.moonrise === '—' && day0.moonrise) out.moonrise = day0.moonrise;
        if (out.moonset === '—' && day0.moonset) out.moonset = day0.moonset;
      }
      var cur = lar.weather.current;
      if (cur) {
        if (out.sunrise === '—' && cur.sunrise) out.sunrise = cur.sunrise;
        if (out.sunset === '—' && cur.sunset) out.sunset = cur.sunset;
      }
      if (out.sunset !== '—' && out.goldenHour === '—') {
        var ghH = parseTimeToHours(out.sunset);
        if (!isNaN(ghH)) {
          var ghStartH = ghH - 1;
          var ghHr = Math.floor(ghStartH);
          var ghMin = Math.round((ghStartH - ghHr) * 60);
          if (ghHr < 0) ghHr += 24;
          out.goldenHour = ghHr + ':' + (ghMin < 10 ? '0' : '') + ghMin;
        }
      }
    }
  } catch (_) {}

  // Source 4: LunarUtils moon data (bundled in index-shell.html).
  if (typeof window !== 'undefined' && window.LunarUtils) {
    try {
      var LU = window.LunarUtils;
      var nowLU = Date.now();
      var frac = LU.lunarFrac(nowLU);
      if (out.moonPhase === '—') out.moonPhase = LU.lunarPhaseName(frac);
      if (!out.moonIllum) out.moonIllum = LU.lunarIllum(frac);
      var rs = LU.lunarRiseSet(frac);
      if (out.moonrise === '—' && rs && rs.moonrise) {
        var mrH = parseTimeToHours(rs.moonrise);
        out.moonrise = !isNaN(mrH) ? formatTimeFromHours(mrH) : rs.moonrise;
      }
      if (out.moonset === '—' && rs && rs.moonset) {
        var msH = parseTimeToHours(rs.moonset);
        out.moonset = !isNaN(msH) ? formatTimeFromHours(msH) : rs.moonset;
      }
    } catch (_) {}
  }

  // Source 5 (LAST RESORT): astronomical declination math. Runs BEFORE the
  // derived-field block so daylight/dawn/dusk/noon/golden are populated too.
  // Without a home location we default to lat 40 so times are always shown.
  // Uses the shared computeSunTimesForDate helper (single source of truth
  // for astronomical math — also used by tdComputeSunTimes in the TD).
  var userLat = (home && home.lat != null) ? home.lat : 40.0;
  // The longitude travels with the latitude: without it the helper can only
  // answer in solar/UTC time, which is the wrong clock by up to an hour per 15°
  // (user report: the card said 05:55/18:05 where the topbar pill said
  // 08:10/20:20 for the same place and day).
  var userLon = (home && home.lon != null) ? home.lon : null;
  if (out.sunrise === '—' || out.sunset === '—') {
    var sunFallback = computeSunTimesForDate(userLat, new Date(), userLon);
    if (out.sunrise === '—' && sunFallback.sunrise != null) {
      out.sunrise = formatTimeFromHours(sunFallback.sunrise / 60);
    }
    if (out.sunset === '—' && sunFallback.sunset != null) {
      out.sunset = formatTimeFromHours(sunFallback.sunset / 60);
    }
  }

  // Derived fields from sunrise/sunset.
  if (out.sunrise && out.sunset) {
    var riseH = parseTimeToHours(out.sunrise);
    var setH = parseTimeToHours(out.sunset);
    if (!isNaN(riseH) && !isNaN(setH)) {
      var diff = setH - riseH;
      if (diff < 0) diff += 24;
      var hrs = Math.floor(diff);
      var mins = Math.round((diff - hrs) * 60);
      out.daylightHrs = hrs + 'h ' + (mins < 10 ? '0' : '') + mins + 'm';
      if (out.dawn === '—') out.dawn = formatTimeFromHours(riseH - 0.5);
      if (out.dusk === '—') out.dusk = formatTimeFromHours(setH + 0.5);
      if (out.solarNoon === '—') out.solarNoon = formatTimeFromHours((riseH + setH) / 2);
      if (out.goldenHour === '—') out.goldenHour = formatTimeFromHours(setH - 1.0);
    }
  }

  // Moon last-resort: canonical LunarUtils computation (single source of
  // truth for all moon surfaces — also used by tdComputeMoonPhase and
  // atComputeLunarPhase via SkyDataService.computeMoonPhaseForDate).
  if (out.moonPhase === '—' && typeof Date !== 'undefined') {
    try {
      var approx = computeMoonPhaseForDate(new Date());
      if (approx) {
        out.moonPhase = approx.phaseName;
        out.moonIllum = approx.illumination;
        if (out.moonrise === '—' && out.sunrise && out.sunrise !== '—') {
          var sunRiseH = parseTimeToHours(out.sunrise);
          if (!isNaN(sunRiseH)) {
            var moonLag = (approx.fraction * 24 * 60); // minutes after sunrise the moon rises (0 at new, 720 at full)
            var riseMins = Math.round(sunRiseH * 60) + moonLag;
            var setMins = riseMins + 12 * 60;
            if (riseMins >= 24 * 60) riseMins -= 24 * 60;
            if (setMins >= 24 * 60) setMins -= 24 * 60;
            out.moonrise = formatTimeFromHours(riseMins / 60);
            out.moonset = formatTimeFromHours(setMins / 60);
          }
        }
      }
    } catch (_) {}
  }

  // ── Stargazing quality (0-100): lower moon illumination + night = better.
  var nowH = new Date().getHours() + new Date().getMinutes() / 60;
  var sunriseH = parseTimeToHours(out.sunrise);
  var sunsetH = parseTimeToHours(out.sunset);
  var isNight = true;
  if (!isNaN(sunriseH) && !isNaN(sunsetH)) {
    isNight = (nowH < sunriseH || nowH > sunsetH);
  }
  var moonScore = 100 - (out.moonIllum || 0);
  var timeBonus = isNight ? 30 : 0;
  var rawScore = Math.round(moonScore * 0.7 + timeBonus);
  out.stargazingQuality = Math.max(0, Math.min(100, rawScore));
  if (out.stargazingQuality >= 85) out.stargazingLabel = _t('panel.sky.stargazingExcellent', 'Excellent');
  else if (out.stargazingQuality >= 65) out.stargazingLabel = _t('panel.sky.stargazingGood', 'Good');
  else if (out.stargazingQuality >= 40) out.stargazingLabel = _t('panel.sky.stargazingFair', 'Fair');
  else out.stargazingLabel = _t('panel.sky.stargazingPoor', 'Poor');
  // Color derives from the numeric score, NOT the label: labels are i18n'd
  // via the caller's t() (e.g. "Excelente") so string comparisons would fail
  // in non-English locales and always fall through to the critical color.
  out.stargazingColor = out.stargazingQuality >= 85 ? 'var(--success, #10b981)'
    : out.stargazingQuality >= 65 ? 'var(--accent, #06b6d4)'
    : out.stargazingQuality >= 40 ? 'var(--warning, #f59e0b)' : 'var(--critical, #ef4444)';

  // Moon emoji from the resolved phase name.
  var phaseLower = (out.moonPhase || '').toLowerCase();
  if (phaseLower.indexOf('new') !== -1) out.moonEmoji = '\ud83c\udf11'; // 🌑
  else if (phaseLower.indexOf('waxing crescent') !== -1) out.moonEmoji = '\ud83c\udf12'; // 🌒
  else if (phaseLower.indexOf('first quarter') !== -1) out.moonEmoji = '\ud83c\udf13'; // 🌓
  else if (phaseLower.indexOf('waxing gibbous') !== -1) out.moonEmoji = '\ud83c\udf14'; // 🌔
  else if (phaseLower.indexOf('full') !== -1) out.moonEmoji = '\ud83c\udf15'; // 🌕
  else if (phaseLower.indexOf('waning gibbous') !== -1) out.moonEmoji = '\ud83c\udf16'; // 🌖
  else if (phaseLower.indexOf('last quarter') !== -1 || phaseLower.indexOf('third quarter') !== -1) out.moonEmoji = '\ud83c\udf17'; // 🌗
  else if (phaseLower.indexOf('waning crescent') !== -1) out.moonEmoji = '\ud83c\udf18'; // 🌘
  else out.moonEmoji = '\ud83c\udf19'; // 🌙

  return out;
}

/**
 * Compute sunrise/sunset minutes-of-day for a PLACE (latitude + longitude) and
 * a date, in LOCAL clock time. Returns { sunrise, sunset, polarDay, polarNight },
 * where the times are minutes since midnight (e.g. 390 = 6:30 AM) or null in the
 * polar cases.
 *
 * `lon` and `tzOffsetHours` are what make this a clock reading rather than a
 * solar one: noon at a longitude is 12:00 LOCAL SOLAR time, so the longitude
 * shifts it into the zone and the offset converts it to the user's clock. The
 * offset defaults to the device's; pass a place's own offset when the trip is
 * in another zone. Omitting `lon` falls back to zone-noon (12:00 local).
 *
 * Delegates to TripTimeAdvisor.sunTimesFor (the canonical implementation) and
 * keeps an inline copy for a shell that has not loaded the advisor.
 * Shared by SkyDataService.readSkyData() (today) and the Trip Designer's
 * tdComputeSunTimes() (trip start date) so both surfaces always agree.
 *
 * @param {number} lat  latitude in decimal degrees
 * @param {Date}   date the date to compute for
 * @returns {{ sunrise: number, sunset: number }}
 */
function computeSunTimesForDate(lat, date, lon, tzOffsetHours) {
  // The canonical PLACE-aware math lives in TripTimeAdvisor.sunTimesFor: it is
  // reachable through the window bridge in the browser and by require() in Node
  // tests. Delegating keeps one implementation — the previous local fallback
  // omitted the longitude/zone conversion entirely, so it returned UTC/solar
  // time (05:55 / 18:05 for a place whose clock reads 08:10 / 20:20).
  try {
    var advisor = (typeof window !== 'undefined') ? window.TripTimeAdvisor : null;
    if (advisor && typeof advisor.sunTimesFor === 'function') {
      return advisor.sunTimesFor(lat, lon, date, tzOffsetHours);
    }
  } catch (_) { /* fall through to the inline copy */ }
  // Inline copy (same NOAA declination + hour angle, same two corrections) for
  // a shell that has not loaded the advisor yet.
  // Realm-safe (a vm/iframe Date is not `instanceof` this realm's Date).
  var d = (date && typeof date.getTime === 'function' && !isNaN(date.getTime())) ? date : new Date();
  var doy = (typeof window !== 'undefined' && window.TripTimeAdvisor &&
      typeof window.TripTimeAdvisor.dayOfYear === 'function')
    ? window.TripTimeAdvisor.dayOfYear(d)
    : Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000);
  var rad = Math.PI / 180;
  var declination = 23.45 * Math.sin(2 * Math.PI * (284 + doy) / 365) * rad;
  var latRad = ((typeof lat === 'number' && isFinite(lat)) ? lat : 40.0) * rad;
  var lonDeg = (typeof lon === 'number' && isFinite(lon)) ? lon : 0;
  var cosH = -Math.tan(latRad) * Math.tan(declination);
  if (cosH < -1) return { sunrise: null, sunset: null, polarDay: true, polarNight: false };
  if (cosH > 1) return { sunrise: null, sunset: null, polarDay: false, polarNight: true };
  var hourAngle = Math.acos(cosH) * (180 / Math.PI);
  var dlHrs = (2 * hourAngle) / 15;
  var tz = (typeof tzOffsetHours === 'number' && isFinite(tzOffsetHours))
    ? tzOffsetHours
    : -d.getTimezoneOffset() / 60;
  var shift = tz - lonDeg / 15;
  var wrap = function (mins) { return ((mins % 1440) + 1440) % 1440; };
  return {
    sunrise: wrap(Math.floor((12 - dlHrs / 2 + shift) * 60)),
    sunset: wrap(Math.floor((12 + dlHrs / 2 + shift) * 60)),
    polarDay: false,
    polarNight: false
  };
}

// ─── Main export ─────────────────────────────────────────────────

export const SkyDataService = {
  readSkyData: readSkyData,
  readHomeLocation: readHomeLocation,
  computeSunTimesForDate: computeSunTimesForDate,
  computeMoonPhaseForDate: computeMoonPhaseForDate,
  phaseToEmoji: phaseToEmoji,
  parseTimeToHours: parseTimeToHours,
  formatTimeFromHours: formatTimeFromHours
};

// Bridge: attaches to `window.SkyDataService` when a window exists.
// Classic include-pipeline consumers (Trip Designer weather.mjs) read
// the canonical astronomical math through this bridge.
if (typeof window !== 'undefined') {
  window.SkyDataService = SkyDataService;
}

