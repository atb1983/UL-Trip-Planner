/**
 * js/print-export.mjs — Client-side printable trip/journal report (Print→PDF).
 * ============================================================================
 *
 * Purpose: make the active-trip / journal "Export PDF" buttons produce a real,
 * clean, print-optimized report the user can save via the browser Print dialog
 * (Ctrl/Cmd+P → "Save as PDF"). Replaces the old server-RPC path whose
 * `exportMissionPdf` / `exportJournalOnlyPdf` handlers were Phase-32 no-op
 * stubs that always returned `{ url: null, skipped: true }` and landed users
 * on a "not implemented" toast.
 *
 * Design decisions (aligned with `docs/trail-features-completeness-audit.md`
 * PR-TF.16 — client-side printable report approach):
 *   - Zero new dependencies: no jsPDF/pdfkit/puppeteer in the repo today.
 *   - Works offline and offline-first: nothing round-trips to the server.
 *   - Handles BOTH data shapes that already flow through the export callers:
 *       • a live mission result  (the active-trip draft → `lastApiResult`)
 *       • an archived history log (`{ journal, missionParams, overallReflection }`)
 *   - Every user-controlled value (trip name, origin, destination, notes,
 *     gear item names, narrative) is HTML-escaped before injection.
 *
 * API:
 *   PrintExport.openTripReport(mission) → bool (true if a print window opened)
 *   PrintExport.buildReportHtml(mission) → string  (exposed for tests)
 *
 * Output boundary: this module writes into a NEW document opened for print
 * via window.open(); it never touches the shell DOM. `PrintExport` is
 * attached to `window` so classic script callers (GlobalPdf.html) can invoke
 * it — the same UMD bridge convention as js/units.mjs, js/coords.mjs, etc.
 *
 * Keep this file free of `import`/`export` statements — the GAS include
 * pipeline inlines it (same contract as js/units.mjs).
 */

(function () {
  'use strict';

  function _esc(value) {
    if (value === undefined || value === null) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Optional i18n resolve with a stable fallback (the report has no hard i18n
  // dependency, so labels degrade to English when globalT is absent).
  /* `globalT` echoes the KEY when the dictionary has no entry for it, so the
     old `|| fallback` never fired for a missing key — the printed page headed
     itself `print.pack.gear`, `print.journal.title` and `print.pack.pitch`. An
     untranslated key is not content: prefer the module's own English fallback,
     and only accept a value that is actually different from the key. */
  function _gt(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var v = window.globalT(key);
        if (v && v !== key) return v;
      }
    } catch (_) {}
    return fallback;
  }

  /* Gear weights are stored in GRAMS everywhere in the app — a closet item's
     `weight`, `GearKit.estimatedWeight`, every `TYPICAL_LAYER_WEIGHTS` entry, and
     `GearPackCore`'s typed-weight parse (which multiplies a typed 'kg' by 1000) —
     and the app's own formatter (`GearWeightWidget._fmt`) divides by 1000 to
     display kg. BOTH gear tables in this module printed the raw number with a
     ' kg' suffix, so a 900 g sleeping bag read "900.00 kg" and a two-item pack
     totalled 1220 kg. One owner for the conversion, so the summary table and the
     pack page cannot disagree about the same item. */
  function _fmtGearWeight(grams) {
    var g = Number(grams);
    if (!isFinite(g) || g <= 0) return '';
    return (g / 1000).toFixed(2) + ' kg';
  }

  // Derive map points for the trip report from the shape the mission/journal
  // entry may carry (routeWaypoints / waypoints, possibly under missionParams).
  // Accepts [{lat,lon}] or GeoJSON [[lon,lat]] pairs. Empty when unavailable.
  /* THE TRIP'S ROUTE, in one place.
   *
   * A trip can carry its route inline (the designer's calculated geometry, an
   * imported GPX on the draft) or only POINT AT a saved route by id — and the
   * app's own answer to "which route is this trip on" is
   * `RouteUiHelpers.resolveActiveRoute`, the seam the Route tab and the map
   * use. The report asked only the mission, so a trip whose route lived in the
   * library printed no route page at all (user report 2026-12-05: "trip route
   * is not exported").
   *
   * Memoised per mission object: `_resolve` runs once for every plugin page and
   * the resolver reads storage.
   */
  var _routeRecordCache = (typeof WeakMap === 'function') ? new WeakMap() : null;
  function _resolvedRouteRecord(mission) {
    var own = (mission && mission.route && typeof mission.route === 'object') ? mission.route
      : ((mission && mission.missionParams && mission.missionParams.route
        && typeof mission.missionParams.route === 'object') ? mission.missionParams.route : null);
    if (own) return own;
    if (mission && typeof mission === 'object' && _routeRecordCache && _routeRecordCache.has(mission)) {
      return _routeRecordCache.get(mission);
    }
    var found = null;
    try {
      var UH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (UH && typeof UH.resolveActiveRoute === 'function') {
        var got = UH.resolveActiveRoute(mission || {});
        if (got && (got.routeFeature
            || (Array.isArray(got.waypoints) && got.waypoints.length))) found = got;
      }
    } catch (_) { found = null; }
    try { if (mission && typeof mission === 'object' && _routeRecordCache) _routeRecordCache.set(mission, found); } catch (_) {}
    return found;
  }

  function _reportMapPoints(mission) {
    var out = [];
    /* THE LINE WINS OVER THE STOPS (user report 2026-12-12: "the route has
       directions (step by step) but it only exports a straight line between the
       waypoints"). This read the stops FIRST and the polyline only when there
       were none, so a calculated route with two ends printed one straight chord
       across a 25 km walk while its own directions listed 55 steps. The stops
       are still the fallback, for a record that states no line. */
    var linePts = [];
    try {
      var rm = _resolvedRouteRecord(mission);
      var own = (mission && mission.routeFeature) || (rm && rm.routeFeature) || null;
      var ownCoords = (own && own.geometry && Array.isArray(own.geometry.coordinates))
        ? own.geometry.coordinates : null;
      if (ownCoords) {
        for (var oi = 0; oi < ownCoords.length; oi++) {
          var oc = ownCoords[oi];
          if (!Array.isArray(oc)) continue;
          var olat = Number(oc[1]), olon = Number(oc[0]);
          if (isFinite(olat) && isFinite(olon)) linePts.push({ lat: olat, lon: olon });
        }
      }
    } catch (_) { linePts = []; }
    if (linePts.length >= 2) return linePts;
    var src = (mission && (mission.waypoints || mission.routeWaypoints))
      || (mission && mission.missionParams && mission.missionParams.waypoints)
      || (mission && mission.route && mission.route.waypoints);
    if (Array.isArray(src)) {
      for (var i = 0; i < src.length; i++) {
        var p = src[i];
        var lat = p && typeof p.lat === 'number' ? p.lat : (Array.isArray(p) ? Number(p[1]) : NaN);
        var lon = p && typeof p.lon === 'number' ? p.lon : (Array.isArray(p) ? Number(p[0]) : NaN);
        if (isFinite(lat) && isFinite(lon)) out.push({ lat: lat, lon: lon });
      }
    }
    /* A LOADED ROUTE HAS A LINE BUT MAY HAVE NO STOPS (user report 2026-12-05:
       "trip route is not exported"). The map was only ever drawn from named
       waypoints, so a trip carrying an imported GPX printed no route page, no
       map and no profile — the route existed, its own geometry was never read.
       The polyline is the same source `routeElevationProfile` plots. */
    if (!out.length) {
      var coords = null;
      try {
        var rm = _resolvedRouteRecord(mission);
        coords = (rm && rm.routeFeature && rm.routeFeature.geometry && rm.routeFeature.geometry.coordinates) || null;
      } catch (_) { coords = null; }
      if (Array.isArray(coords)) {
        for (var ci = 0; ci < coords.length; ci++) {
          var c = coords[ci];
          if (!Array.isArray(c)) continue;
          var clat = Number(c[1]), clon = Number(c[0]);
          if (isFinite(clat) && isFinite(clon)) out.push({ lat: clat, lon: clon });
        }
      }
    }
    return out;
  }

  function _fmt(value, fallback) {
    if (value === undefined || value === null || value === '' || !isFinite(Number(value))) {
      return fallback || '—';
    }
    return String(value);
  }

  // Normalize a trip duration into a positive NUMBER of days. Accepts the
  // numeric draft shape (durationDays: 2) AND the legacy label shape
  // (missionParams.duration: '2 days' / '36h') so the report never renders
  // "2 days days" or a fabricated default when the value is a string. Null
  // when no usable value exists — callers skip the card entirely.
  function _toDaysNumber(v) {
    if (v === undefined || v === null || v === '') return null;
    var n = Number(v);
    if (isFinite(n) && n > 0) return n;
    var m = String(v).match(/^\s*(\d+(?:\.\d+)?)/);
    if (m) {
      n = Number(m[1]);
      if (isFinite(n) && n > 0) return n;
    }
    return null;
  }

  function _units() {
    try { return window.Units || null; } catch (_) { return null; }
  }

  function _fmtDistance(value, inKm) {
    var u = _units();
    if (u && typeof u.formatDistance === 'function') return u.formatDistance(value, inKm ? { inKm: true } : {});
    // Fallback: metres → km (or pass through a km value).
    var n = Number(value);
    if (!isFinite(n)) return '—';
    if (inKm) return n.toFixed(1) + ' km';
    return (n / 1000).toFixed(1) + ' km';
  }

  function _fmtElevation(value) {
    var u = _units();
    if (u && typeof u.formatElevation === 'function') return u.formatElevation(value);
    var n = Number(value);
    if (!isFinite(n)) return '—';
    return Math.round(n) + ' m';
  }

  /** Normalize a gear list across the several shapes (array, collection map).
   *
   *  THE TRIP'S OWN PACK FIRST (`review.gear`): that is what the finish path
   *  recorded and what Trip Details renders, so the printed page cannot show a
   *  plan-only list (or nothing) over a trip whose screen lists every carried
   *  row. `totalList` is a mission PAYLOAD field, not an archive field, which is
   *  why it answered empty for most finished trips. */
  function _normalizeGear(mission) {
    var rec = (mission && mission.review && Array.isArray(mission.review.gear)) ? mission.review.gear : null;
    if (rec && rec.length) {
      var mapped = [];
      for (var ri = 0; ri < rec.length; ri++) {
        var rr = rec[ri] || {};
        if (!rr.name) continue;
        var cat = String(rr.cat || rr.category || 'Other');
        var role = String(rr.role || '');
        mapped.push({
          name: String(rr.name),
          category: cat,
          cat: cat,
          // The record stores grams; the renderer's rows are grams too.
          weight: Number(rr.g) || 0,
          isWorn: rr.worn === true || role === 'worn',
          worn: rr.worn === true || role === 'worn',
          isConsumable: role === 'consumable',
          unused: rr.unused === true
        });
      }
      if (mapped.length) return mapped;
    }
    var list = mission && mission.totalList;
    if (Array.isArray(list)) return list;
    // archived missionParams may nest a collection object / packed list
    var nested =
      (mission && mission.missionParams && mission.missionParams.totalList) ||
      (mission && mission.briefing && mission.briefing.totalList) ||
      (mission && mission.missionParams && mission.missionParams.checklist);
    if (Array.isArray(nested)) return nested;
    if (nested && typeof nested === 'object') {
      var out = [];
      Object.keys(nested).forEach(function (name) {
        var v = nested[name];
        var item = (v && typeof v === 'object') ? v : { name: name, weight: 0 };
        if (!item.name) item.name = name;
        out.push(item);
      });
      return out;
    }
    return [];
  }

  /** Resolve the flat display fields regardless of live vs archived shape. */
  function _resolve(mission) {
    mission = mission || {};
    var mp = mission.missionParams || mission;
    var flat = Object.keys(mp).every(function (k) { return mp[k] !== undefined; }) ? mp : mission;
    var j = mission.journal || mission;

    var m = {};
    // The designer's AUTO-GENERATED trip name ("Leisurely Walk Weekend") is
    // a placeholder, not the user's name — when the trip carries the
    // tripNameAuto marker, skip it and fall through to the real name /
    // location / activity (user report: the PDF title read as a made-up
    // adjective phrase instead of the trip name / description / activity).
    // The marker can ride on the mission itself (report fallback) or the
    // pack mission; j === mission when no journal object exists, so guard
    // j.title too.
    var _autoNamed = mission.tripNameAuto === true || mp.tripNameAuto === true;
    var _realTitle = _autoNamed ? '' : (mission.title || mp.title || '');
    m.title = (_autoNamed ? '' : j.title) || _realTitle || mp.locationLabel || mp.origin || mp.destination || 'Trip Report';
    // The journal VIBE (j.trip) is a mood label, never a trip activity —
    // using it as the activity fallback made reports read "Leisurely Walk
    // Weekend" as the activity (user report).
    m.activity = mission.activity || mp.activity || 'Adventure';
    m.origin = mission.origin || mp.origin || (mp.weather && mp.weather.location) || '—';
    m.destination = mission.destination || mp.destination || '—';
    m.location = (mp.weather && mp.weather.location) || '—';
    m.crew = mission.crew || mp.crew || 'solo';
    m.intensity = mission.intensity || mp.intensity || '';
    // Duration: normalize the numeric + legacy-label shapes; never
    // fabricate a value ("2 days" showed up for trips without one).
    m.durationDays = _toDaysNumber(mission.durationDays);
    if (m.durationDays == null) m.durationDays = _toDaysNumber(mp.durationDays);
    if (m.durationDays == null) m.durationDays = _toDaysNumber(mp.duration);
    m.startDate = mission.startDate || mp.startDate || mp.timestamp;
    m.distance = (mission.distance != null) ? mission.distance
      : (mp.distance != null) ? mp.distance
      : (mp.stats && mp.stats.distance) || (j.dist != null && j.dist);
    m.ascent = (mission.ascent != null) ? mission.ascent
      : (mp.ascent != null) ? mp.ascent
      : (mp.stats && mp.stats.elevationGain);
    // ONE source of truth for the score (js/trip-record.mjs): the record first,
    // then a weather-only derivation — the SAME order the screen used, so a PDF
    // cannot print a number the summary on screen never showed. The local chain
    // below is the bootstrap fallback for a page without the bridge.
    var _trApi = (typeof window !== 'undefined') ? window.TripRecord : null;
    var _trScore = null;
    try {
      if (_trApi && typeof _trApi.resolve === 'function') {
        var _trRes = _trApi.resolve(mission, { missionParams: mp });
        if (_trRes && _trRes.score != null) _trScore = _trRes.score;
      }
    } catch (_) { _trScore = null; }
    m.score = (_trScore != null) ? _trScore
      : ((mission.score != null) ? mission.score
        : (mp.briefing && mp.briefing.score && mp.briefing.score.value));
    m.weight = mission.weight != null ? mission.weight
      : (mp.weight != null) ? mp.weight : '';
    m.ulTarget = mp.ulTarget || '';
    m.photoUrl = mission.photoUrl || j.photoUrl || mp.photoUrl || '';
    // Trip identity extras (user request): description, tags and the pitch &
    // camp comfort snapshot must make it into the trip report PDF the same
    // way the journal report already renders them. Tags aggregate from the
    // trip-level list, the journal draft, or per-day journal tags.
    m.desc = mission.desc || mission.description || mp.desc || mp.description || j.desc || j.description || '';
    m.tags = Array.isArray(mission.tags) ? mission.tags
      : Array.isArray(mp.tags) ? mp.tags
      : Array.isArray(j.tags) ? j.tags
      : (j.days && typeof j.days === 'object' ? (function () {
        var seen = {}; var out = [];
        Object.keys(j.days).forEach(function (dk) {
          var d = j.days[dk];
          if (d && Array.isArray(d.tags)) d.tags.forEach(function (tg) {
            var k = String(tg);
            if (!seen[k]) { seen[k] = true; out.push(tg); }
          });
        });
        return out;
      })() : []);
    m.pitch = mission.pitch || mp.pitch || j.pitch || null;
    // weather
    var w = mission.weather || mp.weather || {};
    m.weather = w;
    // journal narrative / reflections
    m.overallReflection = j.overallReflection || '';
    m.tripVibe = j.trip || '';
    m.comfort = j.comfort || '';
    m.gearRating = j.gearRating || '';
    m.terrainRating = j.terrainRating || '';
    m.navRating = j.navigationRating || '';
    m.gear = _normalizeGear(mission);
    m.deductions = Array.isArray(mission.deductions) ? mission.deductions : [];
    m.pitchBlend = mission.pitchBlend || null;
    m.advisories = Array.isArray(mission.advisories) ? mission.advisories : [];
    m.confirmState = mission.confirmState || null;
    m.confirmedAt = mission.confirmedAt || '';
    m.deployedAt = mission.deployedAt || '';
    m.completedAt = mission.completedAt || '';
    /* …and the trip's ROUTE, which is where a loaded route's stops live: the
       export used to read `mission.waypoints` alone and print a document with
       no route page at all (user report 2026-12-05). */
    var _routeRec = _resolvedRouteRecord(mission);
    m.waypoints = (Array.isArray(mission.waypoints) && mission.waypoints.length) ? mission.waypoints
      : (Array.isArray(mp.waypoints) && mp.waypoints.length ? mp.waypoints
        : ((_routeRec && Array.isArray(_routeRec.waypoints)) ? _routeRec.waypoints : []));
    return m;
  }

  function _weatherIcon(cond) {
    var c = String(cond || '').toLowerCase();
    if (/thunder|storm/.test(c)) return '⛈️';
    if (/rain|drizzle|shower/.test(c)) return '🌧️';
    if (/snow|sleet|blizzard|flur/.test(c)) return '❄️';
    if (/fog|mist|haze|overcast/.test(c)) return '🌫️';
    if (/cloud|partly/.test(c)) return '⛅';
    if (/sun|clear|bright|fair/.test(c)) return '☀️';
    if (/wind|gust/.test(c)) return '💨';
    if (/night|dark/.test(c)) return '🌙';
    return '🌤️';
  }

  function _gearCatIcon(cat) {
    var c = String(cat || '').toLowerCase();
    if (/sleep|bag|pad|pillow/.test(c)) return '🛏️';
    if (/shelter|tent|tarp|hammock/.test(c)) return '⛺';
    if (/pack|bag/.test(c)) return '🎒';
    if (/cloth|apparel|jacket|pant/.test(c)) return '👕';
    if (/food|cook|kitchen|stove/.test(c)) return '🍳';
    if (/water|filter|hydration/.test(c)) return '💧';
    if (/nav|map|compass|gps/.test(c)) return '🧭';
    if (/light|headlamp|torch/.test(c)) return '🔦';
    if (/first|aid|med|safety/.test(c)) return '🩹';
    if (/tool|knife|repair/.test(c)) return '🔧';
    return '📦';
  }

  // The activity glyph is the app's ONE drawing of it (`activity-icons.mjs`,
  // published as `globalThis.ActivityIcons`). The local emoji chain this used
  // to carry (🥾 / 🚴 / 🏃 / 🏔️) is retired: the printed report is the same
  // document as the screen, so it draws the activity the same way.
  function _activityIcon(act) {
    var api = (typeof globalThis !== 'undefined') ? globalThis.ActivityIcons : null;
    return (api && typeof api.svg === 'function') ? api.svg(act) : '';
  }

  function _dateLabel(v) {
    if (!v) return '—';
    try {
      var d = new Date(v);
      if (isNaN(d.getTime())) return String(v);
      return d.toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
    } catch (_) { return _esc(v); }
  }

  /**
   * A trip length in words, never a fraction of a day.
   *
   * `0.1 days` was printed in the report's stat card because the raw number was
   * stringified (user report: "it says 0.1 daysDuration"). Under a day the unit
   * the reader wants is hours, and a whole day is written as "1 day" rather than
   * "1 days".
   */
  function _durationLabel(days) {
    var d = Number(days);
    if (!isFinite(d) || d <= 0) return '';
    if (d < 1) {
      var hours = Math.round(d * 24);
      return hours > 0 ? hours + (hours === 1 ? ' hour' : ' hours') : '';
    }
    return Math.round(d * 10) / 10 + (d === 1 ? ' day' : ' days');
  }

  /**
   * The crew as NAMES. A crew list can arrive as member ids (`__self__`,
   * `prt-1791556949298-j5n0`); printing those verbatim put
   * "prt-1791556949298-j5n0,__self__" in the trip report (user report). `__self__`
   * is the reader, so it reads "You"; an id nobody resolved to a name is dropped
   * — an opaque key is not a name.
   */
  function _crewLabel(v) {
    var raw = String(v == null ? '' : v).trim();
    if (!raw) return '';
    var parts = raw.split(',');
    var names = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (!p) continue;
      if (p === '__self__') { if (names.indexOf('You') === -1) names.push('You'); continue; }
      if (/^(prt|exp)-[a-z0-9-]+$/i.test(p)) continue;
      if (names.indexOf(p) === -1) names.push(p);
    }
    return names.join(', ');
  }

  function _statCardsHtml(m) {
    var cards = [];
    // 📅 for whole days, ⏱️ under one: the icon is the unit's own statement.
    if (_durationLabel(m.durationDays)) cards.push({ ico: (Number(m.durationDays) < 1 ? '⏱️' : '📅'), val: _esc(_durationLabel(m.durationDays)), lbl: 'Duration' });
    if (m.distance) cards.push({ ico: '📏', val: _fmtDistance(m.distance, true), lbl: 'Distance' });
    if (m.ascent) cards.push({ ico: '⬆️', val: _fmtElevation(m.ascent), lbl: 'Elevation Gain' });
    if (m.weight) cards.push({ ico: '🎒', val: _esc(String(m.weight)) + ' kg', lbl: 'Pack Weight' });
    if (m.ulTarget) cards.push({ ico: '🎯', val: _esc(String(m.ulTarget)) + ' kg', lbl: 'UL Target' });
    if (_crewLabel(m.crew)) cards.push({ ico: '👥', val: _esc(_crewLabel(m.crew)), lbl: 'Crew' });
    if (!cards.length) return '';
    return '<div class="stat-row">' + cards.map(function (c) {
      return '<div class="stat-card"><span class="stat-ico">' + c.ico + '</span><div class="stat-info"><span class="stat-val">' + c.val + '</span><span class="stat-lbl">' + c.lbl + '</span></div></div>';
    }).join('') + '</div>';
  }

  function _weatherRow(m) {
    var w = m.weather || {};
    var cur = w.current || w.now || {};
    var cond = cur.condition || w.condition || cur.sky || '';
    var wxIco = _weatherIcon(cond);
    var items = [];
    function addItem(ico, val, lbl) {
      if (val === undefined || val === null || val === '') return;
      items.push('<div class="wx-item"><span class="wx-ico">' + ico + '</span><div class="wx-info"><span class="wx-val">' + _esc(val) + '</span><span class="wx-lbl">' + lbl + '</span></div></div>');
    }
    if (cond) addItem(wxIco, cond, 'Condition');
    // Every value is guarded with `!= null` on the RESOLVED value — the old
    // `!== undefined || !== null` guard is always-true and rendered
    // "undefined°C" whenever temp was missing (user report: the Conditions
    // section showed '🌡️ undefined°C Temperature').
    if (cur.temp != null) addItem('🌡️', cur.temp + (w.tempUnit || '°C'), 'Temperature');
    if (cur.hi != null) addItem('🔺', cur.hi + '°', 'High');
    if (cur.lo != null) addItem('🔻', cur.lo + '°', 'Low');
    var windV = cur.wind != null ? cur.wind : w.wind;
    if (windV != null) addItem('💨', windV + ' km/h', 'Wind');
    var rainV = cur.rain != null ? cur.rain : w.rain;
    if (rainV != null) addItem('🌧️', rainV + '%', 'Rain chance');
    if (m.location && m.location !== '—') addItem('📍', m.location, 'Location');
    return items.length ? '<div class="weather-card"><div class="weather-grid">' + items.join('') + '</div></div>' : '';
  }

  /**
   * THE TRIP'S PLANNED FORECAST, day by day.
   *
   * The Conditions card states the CURRENT reading, but the data a trip is
   * PACKED for is `weather.days` — the same per-day payload the Forecast widget,
   * the Trip Route card and the gear engine read. It never reached the document,
   * so a printed trip stated today's 12 °C and nothing about the −4 °C night the
   * packing was for (user request 2026-12-02: "the data we have available about
   * the trip is all exported correctly and consistently").
   *
   * Every reading comes straight from the payload — no averaging, no second
   * derivation — and a missing value prints an em dash rather than `undefined`
   * or a fabricated zero. The table is capped at ten days (longer trips are
   * planned day-by-day on screen, and a printed appendix is not the place to
   * guess) and reuses the gear table's chrome so it reads as the same document.
   */
  function _weatherForecastHtml(m) {
    var w = m.weather || {};
    var days = Array.isArray(w.days) ? w.days : (Array.isArray(w.daily) ? w.daily : []);
    if (!days.length) return '';
    var unit = w.tempUnit || '\u00b0C';
    var rows = [];
    var cap = Math.min(days.length, 10);
    for (var i = 0; i < cap; i++) {
      var d = days[i] || {};
      var when = (d.dt != null) ? d.dt : d.date;
      // Epoch SECONDS (the provider shape) vs milliseconds (the client's day
      // objects) — reading a seconds value as ms dates a 2026 trip to 1970.
      if (typeof when === 'number' && when > 0 && when < 1e12) when = when * 1000;
      // Both shapes reach this table: the app's own day objects (tempMin/…) and
      // the PROVIDER payload (`temp:{min,max}`, `weather:[{main}]`) that an
      // archived or cached forecast carries. Reading only the first made the
      // provider rows print three em dashes beside a real date.
      var tPair = (d.temp && typeof d.temp === 'object') ? d.temp : {};
      var hi = (d.tempMax != null) ? d.tempMax : ((d.hi != null) ? d.hi : ((d.max != null) ? d.max : tPair.max));
      var lo = (d.tempMin != null) ? d.tempMin : ((d.lo != null) ? d.lo : ((d.min != null) ? d.min : tPair.min));
      var wind = null;
      if (d.wind != null && typeof d.wind !== 'object') wind = d.wind;
      else if (d.windSpeed != null) wind = d.windSpeed;
      else if (d.wind && typeof d.wind === 'object') wind = d.wind.speed;
      var rain = (d.rain != null) ? d.rain : ((d.pop != null) ? d.pop
        : ((d.precipitationProbability != null) ? d.precipitationProbability : null));
      var cond = d.condition || d.sky || (Array.isArray(d.weather) && d.weather[0] && d.weather[0].main) || '';
      rows.push('<tr>'
        + '<td>' + _esc(_dateLabel(when)) + '</td>'
        + '<td>' + (cond ? _esc(_weatherIcon(cond)) + ' ' + _esc(cond) : '\u2014') + '</td>'
        + '<td>' + (hi != null ? _esc(hi + unit) : '\u2014') + '</td>'
        + '<td>' + (lo != null ? _esc(lo + unit) : '\u2014') + '</td>'
        + '<td>' + (wind != null ? _esc(wind + ' km/h') : '\u2014') + '</td>'
        + '<td>' + (rain != null ? _esc(rain + '%') : '\u2014') + '</td>'
        + '</tr>');
    }
    return '<div class="wx-days"><div class="wx-days-title">'
      + _esc(_gt('print.weather.dailyForecast', 'Daily forecast')) + '</div>'
      + '<table class="wx-days-tbl"><thead><tr>'
      + '<th>' + _esc(_gt('print.weather.day', 'Day')) + '</th>'
      + '<th>' + _esc(_gt('print.weather.cond', 'Conditions')) + '</th>'
      + '<th>' + _esc(_gt('print.weather.hi', 'High')) + '</th>'
      + '<th>' + _esc(_gt('print.weather.lo', 'Low')) + '</th>'
      + '<th>' + _esc(_gt('print.weather.wind', 'Wind')) + '</th>'
      + '<th>' + _esc(_gt('print.weather.rain', 'Rain')) + '</th>'
      + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }

  /**
   * The servings a plan row stands for, as a document tag (\u00d7 2), or ''.
   *
   * Asked from the PACK's bridge — this module imports no pack module, and the
   * count lives on the plan row's authorship record, which only the pack owns
   * (GearPackCore's `gearPackPlanRowQty`, read through
   * `gearPackChecklistProgress.planRowQty`). A report is not a place to re-derive
   * the plan: it states the count the checklist states, or nothing.
   */
  function _planQtyTag(it) {
    try {
      if (typeof window === 'undefined' || !window.gearPackChecklistProgress) return '';
      var fn = window.gearPackChecklistProgress.planRowQty;
      if (typeof fn !== 'function') return '';
      var nm = it && (it.name || (it.item && it.item.name));
      var n = Math.round(Number(fn(nm)) || 0);
      if (!(n > 1)) return '';
      return ' <span class="gear-tag qty">\u00d7 ' + n + '</span>';
    } catch (_) { return ''; }
  }

  function _renderGear(items) {
    if (!items || items.length === 0) return '';
    var grouped = {};
    var totalWeight = 0;
    items.forEach(function (it) {
      var cat = (it && (it.category || it.categoryType || 'other')) || 'other';
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(it);
      if (it && it.weight != null) totalWeight += it.weight;
    });
    var cats = Object.keys(grouped);
    var html = '<div class="gear-wrap"><table class="gear">' + cats.map(function (cat) {
      var catRows = grouped[cat].map(function (it) {
        var worn = it.isWorn ? ' <span class="gear-tag worn">worn</span>' : '';
        var consumable = it.isConsumable ? ' <span class="gear-tag cons">cons</span>' : '';
        var wt = _fmtGearWeight(it.weight);
        // A meal the plan picked twice is ONE row weighing two servings, so the
        // report says the count beside the name (user request: "show the × n
        // count in the pack summary and the exported trip PDF too").
        return '<tr><td class="gear-cell">' + _esc(it.name || (it.item && it.item.name) || 'Item') + _planQtyTag(it) + worn + consumable +
          '</td><td class="gear-wt">' + _esc(wt) + '</td></tr>';
      }).join('');
      return '<tr class="cat"><td colspan="2">' + _gearCatIcon(cat) + ' ' + _esc(cat) + '</td></tr>' + catRows;
    }).join('') + '</table>';
    html += '<div class="gear-total"><span>Total Weight</span><span>'
      + _esc(_fmtGearWeight(totalWeight) || '—') + '</span></div></div>';
    return html;
  }

  function _renderNarrative(m) {
    var blocks = [];
    if (m.overallReflection) {
      blocks.push('<div class="narr"><h3>📝 Reflection</h3><p>' + _esc(m.overallReflection) + '</p></div>');
    }
    var ratings = [];
    if (m.tripVibe) ratings.push({ ico: '✨', lbl: 'Vibe', val: m.tripVibe });
    if (m.comfort) ratings.push({ ico: '😴', lbl: 'Comfort', val: m.comfort });
    if (m.gearRating) ratings.push({ ico: '🎒', lbl: 'Gear', val: m.gearRating });
    if (m.terrainRating) ratings.push({ ico: '⛰️', lbl: 'Terrain', val: m.terrainRating });
    if (m.navRating) ratings.push({ ico: '🧭', lbl: 'Navigation', val: m.navRating });
    if (ratings.length) {
      blocks.push('<div class="ratings-grid">' + ratings.map(function (r) {
        return '<div class="rating-card"><div class="rat-ico">' + r.ico + '</div><div class="rat-lbl">' + _esc(r.lbl) + '</div><div class="rat-val">' + _esc(r.val) + '</div></div>';
      }).join('') + '</div>');
    }
    return blocks.join('');
  }

  function _renderScoreBreakdown(m) {
    if (!m.score && (!Array.isArray(m.deductions) || !m.deductions.length)) return '';
    var html = '';
    if (m.score != null) {
      html += '<div class="kv-table"><table class="kv"><tr><td class="lbl">Overall score</td><td class="val">' + _esc(String(m.score)) + ' / 100</td></tr></table></div>';
    }
    if (m.pitchBlend) {
      html += '<div class="kv-table"><table class="kv"><tr><td class="lbl">Weather base</td><td class="val">' + _esc(String(m.pitchBlend.weather)) + '</td></tr>';
      html += '<tr><td class="lbl">Campsite blend</td><td class="val">' + _esc(String(m.pitchBlend.pitch)) + ' (weight ' + _esc(String(Math.round((m.pitchBlend.weight || 0) * 100))) + '%)</td></tr></table></div>';
    }
    if (Array.isArray(m.deductions) && m.deductions.length) {
      html += '<div class="deductions"><div class="ded-title">Deductions</div><table class="kv"><tbody>';
      m.deductions.forEach(function (d) {
        html += '<tr><td class="lbl">' + _esc(d.icon || '') + ' ' + _esc(d.label || '') + '</td><td class="val">−' + _esc(String(d.val)) + '</td></tr>';
        if (d.why) html += '<tr><td class="lbl" style="color:#64748b;font-weight:400;">' + _esc(d.why) + '</td><td></td></tr>';
      });
      html += '</tbody></table></div>';
    }
    return html;
  }

  function _renderAdvisories(advisories) {
    if (!Array.isArray(advisories) || !advisories.length) return '';
    var rows = advisories.map(function (a) {
      var title = _esc(a.title || a.label || 'Advisory');
      var sub = a.sub || a.why || '';
      var sev = String(a.severity || '').toLowerCase();
      var cls = /high|serious|red/.test(sev) ? 'adv-row adv-high' : (/med|amber|yellow/.test(sev) ? 'adv-row adv-med' : 'adv-row');
      return '<div class="' + cls + '"><div class="adv-title">' + title + '</div>' + (sub ? '<div class="adv-sub">' + _esc(sub) + '</div>' : '') + '</div>';
    }).join('');
    return '<div class="advisories">' + rows + '</div>';
  }

  /** Date + clock for a log row. The report's old Timeline listed dates only;
   *  a centralized log is about the time something happened, so both are shown. */
  function _timelineWhen(ms) {
    var d = new Date(Number(ms));
    if (!isFinite(d.getTime())) return '';
    try {
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
        + ' \u00b7 ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (_) { return d.toISOString().slice(0, 16).replace('T', ' \u00b7 '); }
  }

  /** The trip's centralized log, when the Active Trip builder is on the page.
   *  Archived records keep their journal under `days`; those keys are D1-based
   *  while the builder's source is D0-based, so they are normalized here. */
  function _deriveTimelineRows(mission) {
    if (!mission) return [];
    try {
      if (typeof window === 'undefined' || typeof window.atTimelineSummaryRows !== 'function') return [];
      var draft = mission.missionParams || mission;
      var cs = {
        startedAt: Number(draft.startedAt || (mission.confirmState && mission.confirmState.startedAt)
          || mission.deployedAt || mission.startedAt || mission.startTs || 0) || 0,
        completedAt: Number(draft.completedAt || mission.completedAt || mission.endTs || 0) || 0
      };
      var rawDays = mission.days || (mission.journal && mission.journal.days) || null;
      var sources = null;
      if (rawDays && typeof rawDays === 'object' && !Array.isArray(rawDays)) {
        var days = {};
        var keys = Object.keys(rawDays);
        for (var i = 0; i < keys.length; i++) {
          var m = /^D(\d+)$/.exec(keys[i]);
          var key = m ? 'D' + Math.max(0, Number(m[1]) - 1) : keys[i];
          days[key] = rawDays[keys[i]];
        }
        sources = { journal: { days: days } };
      }
      return window.atTimelineSummaryRows(draft, cs, sources) || [];
    } catch (_) { return []; }
  }

  function _fmtDurationMs(ms) {
    var total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return pad(h) + ':' + pad(m) + ':' + pad(s);
  }

  function _fmtClockTime(ts) {
    var n = Number(ts);
    if (!isFinite(n) || n <= 0) return '';
    try { return new Date(n).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; }
  }

  function _renderTripTime(time) {
    var t = time && typeof time === 'object' ? time : null;
    var laps = t && Array.isArray(t.laps) ? t.laps : [];
    if (!t || (!t.totalMs && !laps.length && !t.startedAt)) return '';
    var rows = [];
    if (t.startedAt) rows.push('<tr><th>' + _esc(_gt('print.time.started', 'Started')) + '</th><td>' + _esc(_fmtClockTime(t.startedAt)) + '</td></tr>');
    if (t.totalMs) rows.push('<tr><th>' + _esc(_gt('print.time.totalWalking', 'Elapsed walking time (breaks removed)')) + '</th><td>' + _esc(_fmtDurationMs(t.totalMs)) + '</td></tr>');
    if (t.lapMs) rows.push('<tr><th>' + _esc(_gt('print.time.currentLap', 'Current lap')) + '</th><td>' + _esc(_fmtDurationMs(t.lapMs)) + '</td></tr>');
    var summary = rows.length ? '<table class="kv">' + rows.join('') + '</table>' : '';
    var lapHtml = '';
    if (laps.length) {
      lapHtml = '<table class="gear" style="margin-top:10px;"><thead><tr>'
        + '<th>' + _esc(_gt('print.time.lap', 'Lap')) + '</th>'
        + '<th>' + _esc(_gt('print.time.reason', 'Reason')) + '</th>'
        + '<th>' + _esc(_gt('print.time.when', 'When')) + '</th>'
        + '<th>' + _esc(_gt('print.time.duration', 'Duration')) + '</th>'
        + '</tr></thead><tbody>'
        + laps.map(function (lap, i) {
          var reason = (lap && lap.reason === 'start')
            ? _gt('print.time.tripStart', 'Trip start')
            : ((lap && lap.placeLabel) ? (_gt('print.time.checkinAt', 'Check-in: {place}').replace('{place}', String(lap.placeLabel))) : _gt('print.time.checkin', 'Check-in'));
          var when = _fmtClockTime(lap && lap.startedAt);
          return '<tr><td>' + _esc(String((lap && lap.index) || (i + 1))) + '</td><td>' + _esc(reason) + '</td><td>' + _esc(when) + '</td><td>' + _esc(_fmtDurationMs(lap && lap.ms)) + '</td></tr>';
        }).join('')
        + '</tbody></table>';
    }
    return summary + lapHtml;
  }

  function _renderTimeline(m) {
    if (Array.isArray(m.timeline) && m.timeline.length) {
      var logRows = m.timeline.map(function (r) {
        /* THE CATEGORY'S OWN STROKE GLYPH, the icon the log draws beside the row
           (user report 2026-12-05: "Export PDF timeline is missing the stroke
           svgs"). `icon` is OUR markup — it comes from the Active Trip's
           category table, never from user input — and a caller that builds rows
           without one simply prints no cell. */
        var ico = (r && typeof r.icon === 'string' && /^<svg[\s\S]*<\/svg>$/.test(r.icon)) ? r.icon : '';
        return '<tr><td class="tl-ico">' + ico + '</td><td class="tl-when">' + _esc(_timelineWhen(r.at)) + '</td>'
          + '<td class="tl-what">' + _esc(r.label || '') + '</td></tr>';
      }).join('');
      return '<div class="kv-table timeline-table"><table class="kv"><tbody>' + logRows + '</tbody></table></div>';
    }
    var rows = [];
    if (m.startDate) rows.push({ lbl: 'Start', val: _dateLabel(m.startDate) });
    if (m.confirmedAt) rows.push({ lbl: 'Weather confirmed', val: _dateLabel(m.confirmedAt) });
    if (m.deployedAt) rows.push({ lbl: 'Deployed', val: _dateLabel(m.deployedAt) });
    if (m.completedAt) rows.push({ lbl: 'Completed', val: _dateLabel(m.completedAt) });
    if (!rows.length) return '';
    var tbody = rows.map(function (r) {
      return '<tr><td class="lbl">' + _esc(r.lbl) + '</td><td class="val">' + _esc(r.val) + '</td></tr>';
    }).join('');
    return '<div class="kv-table"><table class="kv"><tbody>' + tbody + '</tbody></table></div>';
  }

  function _renderWaypoints(waypoints) {
    if (!Array.isArray(waypoints) || !waypoints.length) return '';
    var rows = waypoints.map(function (wp, i) {
      var name = _esc(wp.name || wp.title || ('Stop ' + (i + 1)));
      var lat = (wp.lat != null || wp.latitude != null) ? String(wp.lat || wp.latitude) : '';
      var lon = (wp.lon != null || wp.longitude != null) ? String(wp.lon || wp.longitude) : '';
      var coord = lat && lon ? lat + ', ' + lon : '';
      return '<div class="wp-row"><span class="wp-name">' + name + '</span>' + (coord ? '<span class="wp-coord">' + _esc(coord) + '</span>' : '') + '</div>';
    }).join('');
    return '<div class="waypoints">' + rows + '</div>';
  }

  /** The route's coordinates in the ONE shape the proximity rule reads. A
   *  report source may spell them lat/lon or lat/latitude, so both are accepted
   *  here rather than inside the rule. */
  function _routePointsForPois(waypoints) {
    var out = [];
    if (!Array.isArray(waypoints)) return out;
    for (var i = 0; i < waypoints.length; i++) {
      var wp = waypoints[i] || {};
      var lat = Number(wp.lat != null ? wp.lat : wp.latitude);
      var lon = Number(wp.lon != null ? wp.lon : wp.longitude);
      if (isFinite(lat) && isFinite(lon)) out.push({ lat: lat, lon: lon });
    }
    return out;
  }

  /**
   * The saved places near THIS route — asked of the SAME `routePoisNearby` rule
   * the map's "Near route" pill, the Saved Routes detail row and the Nearby
   * Trails card use (300 m to the route LINE, one place counted once). The
   * exported report must list exactly those places: no more (a place the app
   * never calls nearby) and no fewer (user request 2026-11-26). Silent when the
   * shared seam is absent — a second distance implementation is a second answer.
   */
  function _nearbyRoutePois(points) {
    try {
      var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (!helpers || typeof helpers.routePoisNearby !== 'function') return [];
      if (!Array.isArray(points) || points.length < 2) return [];
      var hits = helpers.routePoisNearby(points) || [];
      var out = [];
      for (var i = 0; i < hits.length; i++) {
        if (hits[i] && hits[i].poi) out.push({ poi: hits[i].poi, routeKm: hits[i].routeKm });
      }
      return out;
    } catch (_) { return []; }
  }

  /** The type's translated label (catalog entry first, the raw key otherwise). */
  function _poiTypeLabel(poi) {
    if (!poi) return '';
    if (poi.customPointType && String(poi.customPointType).trim()) return String(poi.customPointType).trim();
    var key = String(poi.pointType || '');
    if (!key) return '';
    var types = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.POINT_TYPES) || [];
    for (var i = 0; i < types.length; i++) {
      if (types[i] && types[i].key === key) return _gt(types[i].labelKey, key);
    }
    return key;
  }

  /** "80 m" / "1.2 km" — the same wording the map's POI rows use, so the printed
   *  distance and the on-screen one read alike. */
  function _fmtRouteGap(km) {
    // `Number(null)` is 0 — no measurement must print no distance.
    if (km == null || km === '') return '';
    var n = Number(km);
    if (!isFinite(n) || n < 0) return '';
    if (n < 1) return Math.round(n * 1000) + ' m';
    return (Math.round(n * 10) / 10) + ' km';
  }

  function _renderNearbyPois(points) {
    var hits = _nearbyRoutePois(points);
    if (!hits.length) return '';
    var rows = hits.map(function (hit) {
      var poi = hit.poi;
      var type = _poiTypeLabel(poi);
      var gap = _fmtRouteGap(hit.routeKm);
      var meta = [type, gap ? gap + ' from the route' : ''].filter(Boolean).join(' \u00b7 ');
      return '<div class="wp-row"><span class="wp-name">' + _esc(String(poi.name || 'POI')) + '</span>'
        + (meta ? '<span class="wp-coord">' + _esc(meta) + '</span>' : '') + '</div>';
    }).join('');
    return '<div class="waypoints">' + rows + '</div>';
  }

  function _buildStyles() {
    return [
      '@page { margin: 12mm 14mm; }',
      '.timeline-table .tl-ico { width: 18px; padding-right: 2px; color: #475569; }',
      '.timeline-table .tl-ico:empty { display: none; }',
      '.timeline-table .tl-ico svg { width: 13px; height: 13px; display: block; stroke: currentColor; fill: none; vertical-align: middle; }',
      '.timeline-table .tl-when { white-space: nowrap; width: 150px; color: #64748b; font-size: 11px; font-variant-numeric: tabular-nums; }',
      '.timeline-table .tl-what { color: #0f172a; font-weight: 500; }',
      '.print-pitch-blueprint { margin: 0 0 12px; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #fff; }',
      '.print-pitch-blueprint svg { display: block; width: 100%; height: auto; max-height: 260px; }',
      '.print-elev-wrap { border: 1px solid #e2e8f0; border-radius: 10px; padding: 6px; background: #fff; }',
      '.print-elev { display: block; width: 100%; height: 130px; }',
      '.print-steps .rsh-step-list { list-style: none; margin: 0; padding: 0; }',
      '.print-steps .rsh-step-row { display: flex; gap: 8px; align-items: baseline; padding: 5px 0; border-bottom: 1px solid #f1f5f9; font-size: 12px; page-break-inside: avoid; }',
      '.print-steps .rsh-step-num { flex: 0 0 18px; height: 18px; border-radius: 50%; background: #e0f2fe; color: #0369a1; font-weight: 800; font-size: 9.5px; text-align: center; line-height: 18px; }',
      '.print-steps .rsh-step-instr { flex: 1 1 auto; color: #0f172a; }',
      '.print-steps .rsh-step-dist { flex: 0 0 auto; color: #64748b; font-weight: 600; font-variant-numeric: tabular-nums; font-size: 11px; }',
      '.print-steps .rsh-step-mark { padding: 3px 0; border-bottom: 1px dashed #e2e8f0; font-size: 9.5px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; color: #94a3b8; }',
      '.print-steps .rsh-step-leg { display: flex; gap: 8px; align-items: baseline; padding: 8px 0 4px; font-size: 11px; }',
      '.print-steps .rsh-step-leg-kicker { font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #0369a1; }',
      '.print-steps .rsh-step-leg-meta { color: #64748b; }',
      'table.gear thead th { text-align: left; font-size: 9px; font-weight: 800; letter-spacing: 0.6px; text-transform: uppercase; color: #64748b; padding: 6px 12px; border-bottom: 2px solid #e2e8f0; }',
      '.note-list { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }',
      '.note-card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; font-size: 12.5px; color: #0f172a; white-space: pre-wrap; }',
      '.note-ico { margin-right: 2px; }',
      '.note-when { display: block; margin-top: 4px; font-size: 10px; color: #64748b; font-weight: 700; }',
      '* { box-sizing: border-box; }',
      'body { font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1e293b; margin: 0; line-height: 1.55; font-size: 12.5px; background: #f8fafc; }',
      '.report { max-width: 860px; margin: 0 auto; padding: 20px; }',

      /* ── Hero ── */
      '.hero { position: relative; border-radius: 18px; overflow: hidden; color: #fff; background: linear-gradient(135deg, #0f172a 0%, #1e293b 40%, #134e4a 75%, #0f766e 100%); padding: 32px 34px 28px; margin-bottom: 24px; box-shadow: 0 12px 40px rgba(15,23,42,0.35); }',
      '.hero::before { content: ""; position: absolute; top: -60px; right: -60px; width: 200px; height: 200px; background: radial-gradient(circle, rgba(20,184,166,0.25) 0%, transparent 70%); border-radius: 50%; }',
      '.hero::after { content: ""; position: absolute; bottom: -40px; left: 30%; width: 160px; height: 160px; background: radial-gradient(circle, rgba(125,211,252,0.15) 0%, transparent 70%); border-radius: 50%; }',
      '.hero-activity { display: inline-flex; align-items: center; gap: 6px; background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.18); border-radius: 999px; padding: 4px 12px; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #5eead4; margin-bottom: 12px; }',
      '.hero h1 { margin: 0 0 8px; font-size: 28px; font-weight: 800; letter-spacing: -0.5px; line-height: 1.15; text-shadow: 0 2px 8px rgba(0,0,0,0.3); position: relative; z-index: 1; }',
      '.hero .meta { font-size: 11px; opacity: 0.8; text-transform: uppercase; letter-spacing: 0.7px; color: #94a3b8; position: relative; z-index: 1; }',
      '.hero .meta span { margin: 0 6px; }',
      '.hero-desc { margin: 12px 0 0; font-size: 13px; line-height: 1.6; color: #e2e8f0; max-width: 68ch; white-space: pre-wrap; position: relative; z-index: 1; }',

      /* ── Score badge ── */
      '.score-badge { display: inline-flex; flex-direction: column; align-items: center; background: rgba(255,255,255,0.1); border: 2px solid rgba(125,211,252,0.4); border-radius: 14px; padding: 10px 18px; margin-top: 16px; position: relative; z-index: 1; }',
      '.score-badge .score-label { font-size: 9px; text-transform: uppercase; letter-spacing: 1px; color: #94a3b8; margin-bottom: 2px; }',
      '.score-badge .score-val { font-size: 32px; font-weight: 800; color: #7dd3fc; line-height: 1; }',
      '.score-badge .score-max { font-size: 13px; color: #64748b; margin-left: 2px; }',

      /* ── Stat cards ── */
      '.stat-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin-top: 18px; position: relative; z-index: 1; }',
      '.stat-card { display: flex; align-items: center; gap: 8px; background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.12); border-radius: 10px; padding: 8px 12px; }',
      '.stat-card .stat-ico { font-size: 18px; line-height: 1; }',
      '.stat-card .stat-info { display: flex; flex-direction: column; }',
      '.stat-card .stat-val { font-size: 14px; font-weight: 800; color: #f1f5f9; line-height: 1.2; }',
      '.stat-card .stat-lbl { font-size: 9px; text-transform: uppercase; letter-spacing: 0.5px; color: #94a3b8; }',

      /* ── Chips ── */
      '.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; position: relative; z-index: 1; }',
      '.chip { display: inline-flex; align-items: center; gap: 4px; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.15); padding: 5px 11px; border-radius: 999px; font-size: 11px; font-weight: 600; color: #e2e8f0; }',

      /* ── Tags ── */
      '.tagrow { margin-top: 10px; position: relative; z-index: 1; }',
      '.tag { display: inline-block; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; background: rgba(20,184,166,0.2); color: #5eead4; border: 1px solid rgba(20,184,166,0.3); border-radius: 6px; padding: 2px 8px; margin: 2px 3px; }',

      /* ── Photo ── */
      '.report-photo { display: block; border-radius: 12px; margin: 0 0 8px; max-width: 100%; max-height: 240px; height: auto; object-fit: cover; border: 2px solid rgba(255,255,255,0.15); box-shadow: 0 6px 20px rgba(0,0,0,0.25); position: relative; z-index: 1; }',
      '.report-photo-url { font-size: 10px; color: #94a3b8; margin-bottom: 12px; position: relative; z-index: 1; }',
      '.report-photo-url a { color: #7dd3fc; text-decoration: none; }',
      '.report-photo-url a:hover { text-decoration: underline; }',

      /* ── Sections ── */
      '.section { margin-top: 28px; page-break-inside: avoid; }',
      '.section-head { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; padding-bottom: 8px; border-bottom: 2px solid #e2e8f0; }',
      '.section-head .sec-ico { font-size: 18px; line-height: 1; }',
      '.section-head h2 { margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.8px; color: #0f766e; }',
      '.section-head .sec-count { font-size: 10px; font-weight: 700; color: #94a3b8; background: #f1f5f9; border-radius: 999px; padding: 2px 8px; margin-left: auto; }',

      /* ── Gear care page (js/gear-care.mjs) ── */
      '.care-lead { font-size: 12px; color: #475569; margin: 0 0 6px; }',
      '.care-why { font-size: 11.5px; color: #64748b; margin: 0 0 6px; font-style: italic; }',
      '.care-steps { margin: 0 0 4px 18px; padding: 0; }',
      '.care-steps li { font-size: 12px; line-height: 1.5; margin-bottom: 5px; page-break-inside: avoid; }',

      /* ── Weather card ── */
      '.weather-card { background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%); border: 1px solid #bae6fd; border-radius: 12px; padding: 14px 16px; }',
      '.weather-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; }',
      '.wx-item { display: flex; align-items: center; gap: 8px; }',
      '.wx-item .wx-ico { font-size: 20px; }',
      '.wx-item .wx-info { display: flex; flex-direction: column; }',
      '.wx-item .wx-val { font-size: 14px; font-weight: 700; color: #0c4a6e; }',
      '.wx-item .wx-lbl { font-size: 10px; color: #0369a1; }',
      /* The per-day forecast under the current reading (same card chrome). */
      '.wx-days { margin-top: 12px; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }',
      '.wx-days-title { font-weight: 800; font-size: 10px; letter-spacing: 0.7px; text-transform: uppercase; color: #0369a1; padding: 8px 12px; border-bottom: 1px solid #f1f5f9; }',
      'table.wx-days-tbl { width: 100%; border-collapse: collapse; }',
      'table.wx-days-tbl th { text-align: left; font-size: 9px; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; padding: 6px 12px; border-bottom: 1px solid #f1f5f9; }',
      'table.wx-days-tbl td { font-size: 11.5px; color: #0f172a; padding: 6px 12px; border-bottom: 1px solid #f1f5f9; }',
      'table.wx-days-tbl tr:last-child td { border-bottom: none; }',

      /* ── Key-value table ── */
      'table.kv { width: 100%; border-collapse: collapse; }',
      'table.kv td { padding: 8px 10px; border-bottom: 1px solid #f1f5f9; font-size: 12.5px; }',
      'table.kv td.lbl { color: #64748b; font-weight: 600; width: 38%; vertical-align: top; }',
      'table.kv td.val { font-weight: 700; text-align: right; color: #1e293b; }',

      /* ── Gear table ── */
      '.gear-wrap { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }',
      'table.gear { width: 100%; border-collapse: collapse; }',
      'table.gear tr.cat { background: linear-gradient(90deg, #f0fdf4 0%, #f8fafc 100%); }',
      'table.gear tr.cat td { font-weight: 800; text-transform: uppercase; font-size: 10px; letter-spacing: 0.7px; color: #047857; padding: 8px 12px; border-bottom: 2px solid #d1fae5; }',
      'table.gear td { padding: 7px 12px; border-bottom: 1px solid #f1f5f9; font-size: 12px; }',
      'table.gear td.gear-cell { color: #334155; }',
      'table.gear td.gear-wt { text-align: right; font-family: ui-monospace, Menlo, monospace; font-weight: 600; color: #64748b; font-size: 11px; }',
      'table.gear tr:last-child td { border-bottom: none; }',
      '.gear-tag { font-size: 8px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.3px; background: #dbeafe; color: #1d4ed8; border-radius: 4px; padding: 1px 5px; margin-left: 5px; vertical-align: middle; }',
      '.gear-tag.worn { background: #fef3c7; color: #92400e; }',
      '.gear-tag.cons { background: #ede9fe; color: #6d28d9; }',
      '.gear-tag.qty { background: #e2e8f0; color: #334155; font-variant-numeric: tabular-nums; }',
      '.gear-total { display: flex; justify-content: space-between; padding: 10px 12px; background: #f8fafc; border-top: 2px solid #e2e8f0; font-weight: 700; font-size: 12px; color: #475569; }',

      /* ── Narrative / journal ── */
      '.narr { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; }',
      '.narr h3 { margin: 0 0 10px; font-size: 12px; font-weight: 700; color: #0f766e; text-transform: uppercase; letter-spacing: 0.6px; }',
      '.narr p { background: linear-gradient(90deg, #f0fdfa 0%, #f8fafc 100%); border-left: 4px solid #14b8a6; padding: 12px 14px; border-radius: 0 10px 10px 0; margin: 0 0 10px; font-style: italic; color: #334155; line-height: 1.6; }',
      '.ratings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; margin-top: 10px; }',
      '.rating-card { display: flex; flex-direction: column; align-items: center; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 8px; text-align: center; }',
      '.rating-card .rat-ico { font-size: 20px; margin-bottom: 4px; }',
      '.rating-card .rat-lbl { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; }',
      '.rating-card .rat-val { font-size: 13px; font-weight: 800; color: #0f766e; margin-top: 2px; }',

      /* ── Pitch block ── */
      '.pitchblock { margin-top: 14px; padding: 14px 16px; border-radius: 12px; background: linear-gradient(135deg, #ecfdf5 0%, #f0fdf4 100%); border: 1px solid #a7f3d0; }',
      '.pitchblock .pitch-title { display: flex; align-items: center; gap: 6px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.8px; color: #047857; font-weight: 800; margin-bottom: 8px; }',
      '.pitchblock table.kv td { border-bottom-color: rgba(16,185,129,0.12); }',
      '.pitchblock table.kv td.lbl { color: #059669; }',
      '.pitchblock table.kv td.val { color: #065f46; }',

      /* ── Score breakdown ── */
      '.deductions { margin-top: 12px; }',
      '.ded-title { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: #92400e; margin-bottom: 8px; }',

      /* ── Advisories ── */
      '.advisories { display: flex; flex-direction: column; gap: 8px; }',
      '.adv-row { padding: 10px 12px; border-radius: 10px; border: 1px solid #e2e8f0; }',
      '.adv-row.adv-high { background: #fef2f2; border-color: #fecaca; }',
      '.adv-row.adv-med { background: #fffbeb; border-color: #fde68a; }',
      '.adv-title { font-weight: 700; color: #7f1d1d; font-size: 12.5px; }',
      '.adv-row.adv-med .adv-title { color: #78350f; }',
      '.adv-sub { font-size: 11px; color: #64748b; margin-top: 4px; }',

      /* ── Waypoints ── */
      '.waypoints { display: flex; flex-direction: column; gap: 6px; }',
      '.wp-row { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; }',
      '.wp-name { font-weight: 700; color: #1e293b; }',
      '.wp-coord { font-size: 11px; color: #64748b; font-family: ui-monospace, Menlo, monospace; }',

      /* ── Footer ── */
      '.report-footer { margin-top: 32px; padding-top: 16px; border-top: 2px solid #e2e8f0; text-align: center; font-size: 10px; color: #94a3b8; }',
      '.report-footer .footer-brand { font-weight: 800; color: #0f766e; }',

      /* ── Notice ── */
      '.notice { background: linear-gradient(135deg, #fef3c7 0%, #fef9c3 100%); border: 1px solid #fbbf24; color: #92400e; border-radius: 12px; padding: 12px 16px; font-size: 12px; margin-bottom: 20px; display: flex; align-items: center; gap: 8px; }',
      '.notice b { color: #78350f; }',

      '@media print {',
      '  .no-print { display: none !important; }',
      '  body { background: #fff; }',
      '  .report { padding: 0; }',
      '  .hero { box-shadow: none; }',
      '  .hero::before, .hero::after { display: none; }',
      '}'
    ].join('\n');
  }

  /**
   * Build the standalone printable report HTML document.
   * Escapes all user-controlled content. Returns a full <html> string.
   */
  function buildReportHtml(mission, mapDataUrl, pluginSections) {
    var m = _resolve(mission);
    var routePageComposed = false;
    if (Array.isArray(pluginSections)) {
      for (var rp = 0; rp < pluginSections.length; rp++) {
        if (pluginSections[rp] && pluginSections[rp].id === 'route') { routePageComposed = true; break; }
      }
    }
    // The centralized trip log, when the Active Trip builder is present. A
    // caller may pass its own `timeline`; the archive path derives it from the
    // stored plan/journal instead of leaving the report with only the four
    // lifecycle stamps.
    if (Array.isArray(mission.timeline)) m.timeline = mission.timeline;
    else if (!Array.isArray(m.timeline)) m.timeline = _deriveTimelineRows(mission);

    var hasJournal = !!(m.overallReflection || m.tripVibe || m.gearRating);
    var title = _esc(m.title);
    var activityLabel = _esc(m.activity);

    var chips = [];
    if (_durationLabel(m.durationDays)) chips.push('<span class="chip">' + _esc(_durationLabel(m.durationDays)) + '</span>');
    if (m.distance) chips.push('<span class="chip">' + _fmtDistance(m.distance, true) + '</span>');
    if (m.ascent) chips.push('<span class="chip">+' + _fmtElevation(m.ascent) + ' gain</span>');
    if (_crewLabel(m.crew)) chips.push('<span class="chip">' + _esc(_crewLabel(m.crew)) + '</span>');
    if (m.weight) chips.push('<span class="chip">Pack ' + _esc(String(m.weight)) + ' kg</span>');
    if (m.ulTarget) chips.push('<span class="chip">UL ' + _esc(String(m.ulTarget)) + ' kg</span>');

    var metaParts = [];
    if (activityLabel) metaParts.push(activityLabel.toUpperCase());
    if (m.origin && m.origin !== '—' || m.destination && m.destination !== '—') {
      metaParts.push(_esc(m.origin || '—') + ' → ' + _esc(m.destination || '—'));
    }
    metaParts.push(_dateLabel(m.startDate));

    var gearHtml = _renderGear(m.gear);
    // The CURRENT reading AND the per-day forecast the trip was planned against
    // — see `_weatherForecastHtml`. One section, because they answer one
    // question (what was the weather), and the trip's own data must not stop at
    // "now" when it carries the days.
    // The current reading stays in the summary; the DAY-BY-DAY forecast is a
    // page of its own (see `_pluginPages`), so a trip's document carries one
    // forecast section instead of two half-forecasts.
    var weatherHtml = _weatherRow(m);
    var narrativeHtml = hasJournal ? _renderNarrative(m) : '';

    var heroPhoto = '';
    var heroPhotoUrl = _safeHttpUrl(m.photoUrl);
    if (heroPhotoUrl) {
      heroPhoto = '<img class="report-photo" src="' + _esc(heroPhotoUrl) + '" alt="' + _esc(m.title) + '" />' +
        '<div class="report-photo-url"><a href="' + _esc(heroPhotoUrl) + '" rel="noopener noreferrer" target="_blank">📷 View cover photo</a></div>';
    }
    var heroDesc = (m.desc && String(m.desc).trim()) ? '<div class="hero-desc">' + _esc(String(m.desc)) + '</div>' : '';
    var heroTags = '';
    if (Array.isArray(m.tags) && m.tags.length) {
      heroTags = '<div class="tagrow">' + m.tags.map(function (t) {
        return '<span class="tag">#' + _esc(String(t)) + '</span>';
      }).join(' ') + '</div>';
    }
    var heroPitch = _pitchBlockHtml(m.pitch);

    /* THE MAP BELONGS TO THE ROUTE (user request 2026-12-05: "move map to route
       page as well"). A caller that composed the route page hands the image to
       it through the print context, so this copy is only the fallback for a
       document with no route page of its own. */
    var mapHtml = (!routePageComposed && mapDataUrl && /^data:image\/png;base64,/.test(mapDataUrl))
      ? '<div class="section"><div class="section-head"><span class="sec-ico">' + ((window.UL_ICONS || {}).svgMap || '') + '</span><h2>' + _gt('print.map.title', 'Route Area Map') + '</h2></div>' +
        '<img src="' + mapDataUrl + '" alt="' + _gt('print.map.alt', 'Route area map') + '" style="width:100%;height:auto;border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 4px 12px rgba(0,0,0,0.1);"/></div>'
      : '';

    var statCards = _statCardsHtml(m);
    // Score + advisories and the route + its points of interest are PLUGIN pages
    // now (see the registry above), composed into the trip after this summary:
    // printing them here too would put the same numbers on two pages of one
    // document (user request 2026-12-02).
    /* ONE PLUGIN, ONE PAGE (user request 2026-12-05: "divide plugins a bit
       better when we export them … perhaps a plugin means a new page?").
       The summary page states the trip (hero, chips, score, stats); the log,
       the conditions, the journal and the gear list each open their own sheet,
       and a section the caller already handed over (the pack's own Journal /
       Gear Pack page) is not printed a second time here. */
    var pluginIds = {};
    if (Array.isArray(pluginSections)) {
      for (var pi = 0; pi < pluginSections.length; pi++) {
        var ps0 = pluginSections[pi];
        if (ps0 && ps0.id) pluginIds[ps0.id] = true;
      }
    }
    var pageSection = function (ico, title, body, count) {
      return '<div class="section plugin-page" style="page-break-before:always;">'
        + '<div class="section-head"><span class="sec-ico">' + ico + '</span><h2>' + title + '</h2>'
        + (count != null ? '<span class="sec-count">' + count + '</span>' : '') + '</div>'
        + body + '</div>';
    };
    var timelineHtml = _renderTimeline(m);
    var timeHtml = _renderTripTime((mission && mission.time) || (m && m.time) || null);
    var sections = mapHtml;
    if (timelineHtml && !pluginIds.timeline) {
      sections += pageSection('🕒', 'Timeline', timelineHtml);
    }
    if (timeHtml && !pluginIds.time) {
      sections += pageSection('⏱️', _gt('print.time.title', 'Trip Time'), timeHtml);
    }
    if (weatherHtml && !pluginIds.weather) {
      sections += pageSection((window.UL_ICONS || {}).svgCloudSun || '', 'Conditions', weatherHtml);
    }
    /* …and the summary's own narrative stands down when the caller composed the
       journal page: the same days were printed twice, once as the journal's
       cover-and-days page and once as this thin block (user report 2026-12-05:
       the trip PDF's journal did not match the journal's own export). */
    if (narrativeHtml && !pluginIds.journal) {
      sections += pageSection('📝', 'Journal', narrativeHtml);
    }
    if (gearHtml && !pluginIds.gear) {
      sections += pageSection('🎒', 'Gear Checklist', gearHtml, m.gear.length + ' items');
    }
    /* A plugin page may bring its OWN sheet (the Pack Load Map does — its page is
       the map's markup, styled by the map's stylesheet), so the section carries
       an optional `css` that is appended to the document's. */
    var sectionCss = '';
    if (Array.isArray(pluginSections)) {
      for (var ps = 0; ps < pluginSections.length; ps++) {
        var sec = pluginSections[ps];
        if (!sec || !sec.html) continue;
        var secSheet = _safeSheet(sec.css);
        if (secSheet) sectionCss += '\n' + secSheet;
        sections += '<div class="section plugin-page" style="page-break-before:always;">' +
          (sec.title ? '<div class="section-head"><h2>' + _esc(sec.title) + '</h2></div>' : '') +
          sec.html +
          '</div>';
      }
    }

    var activityIco = _activityIcon(m.activity);

    return [
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
      '<title>' + title + '</title>',
      '<style>' + _buildStyles() + sectionCss + '</style>',
      '<\/head><body>',
      '<div class="report">',
      '<div class="notice no-print">📸 This is a print preview. Use your browser menu or <b>Ctrl/Cmd+P</b> to <b>Save as PDF</b>.</div>',
      '<div class="hero">',
      heroPhoto,
      '<div class="hero-activity">' + activityIco + ' ' + activityLabel + '</div>',
      '<div class="meta">' + (metaParts.join(' <span>•</span> ')) + '</div>',
      '<h1>' + title + '</h1>',
      heroDesc, heroTags, heroPitch,
      (m.score != null ? '<div class="score-badge"><div class="score-label">Trip Score</div><div><span class="score-val">' + _esc(String(m.score)) + '</span><span class="score-max">/100</span></div></div>' : ''),
      statCards,
      '</div>',
      sections || '<p>No trip data available to render. Resolve data before exporting.</p>',
      '<div class="report-footer"><span class="footer-brand">Trip Dialed</span> • Generated ' + _dateLabel(new Date()) + '</div>',
      '</div><\/body><\/html>'
    ].join('');
  }

  /**
   * Open the print dialog for a trip/journal report.
   * Returns true if a print window opened successfully.
   */
  // Write the report into the opened print window and trigger print once the
  // document is fully laid out. The print dialog snapshots the page at the
  // moment window.print() fires, so firing too early — before the DOM is
  // complete, images are decoded, or fonts settle — is what produced the
  // occasional BLANK PDF (user report, trip summary export). We wait for
  // readyState 'complete', every <img> to finish decoding, plus one extra
  // settle beat, capped so a slow asset can never hang the flow.
  function _writeAndPrint(w, html) {
    w.document.open();
    w.document.write(html);
    w.document.close();
    var tries = 0;
    var fired = false;
    var iv = w.setInterval(function () {
      tries++;
      if (tries > 25) { _fire(); return; }
      try {
        var doc = w.document;
        if (!doc || doc.readyState !== 'complete') return;
        var imgs = doc.images || [];
        for (var i = 0; i < imgs.length; i++) {
          if (imgs[i] && !imgs[i].complete) return; // still decoding
        }
        // One extra beat after assets resolve so fonts/layout settle before
        // the print snapshot is taken.
        if (!doc.__printExportSettled) { doc.__printExportSettled = true; return; }
        _fire();
      } catch (_) { _fire(); }
    }, 150);
    function _fire() {
      if (fired || !w) return;
      fired = true;
      try { w.clearInterval(iv); } catch (_) {}
      try { w.focus(); } catch (_) {}
      try { w.print(); } catch (_) {}
    }
  }

  // Render a real raster area map first (high-res, offline-cache-aware via
  // the SW) whenever the trip carries usable route coordinates. Fall back to
  // the map-free report when the renderer/coords are unavailable — the target
  // window is always written so printing never blocks.
  /** The sections, composed now (`ctx` carries the rasterised map) or taken as
   *  given. A factory is what lets the route page print the map on its own
   *  sheet: the image does not exist until Leaflet has drawn it. */
  function _composeSections(sectionsOrFactory, ctx) {
    if (typeof sectionsOrFactory === 'function') {
      try { return sectionsOrFactory(ctx || {}) || []; } catch (_) { return []; }
    }
    return sectionsOrFactory;
  }

  function _renderReportInto(w, mission, sectionsOrFactory) {
    var points = _reportMapPoints(mission);
    var canRender = points.length >= 2 && typeof window !== 'undefined'
      && window.mapLeaflet && typeof window.mapLeaflet.renderPdfMapImage === 'function';
    if (!canRender) {
      _writeAndPrint(w, buildReportHtml(mission, null, _composeSections(sectionsOrFactory, { mapDataUrl: null })));
      return;
    }
    window.mapLeaflet.renderPdfMapImage(points, { scale: 2 })
      .then(function (dataUrl) {
        if (!w) return;
        _writeAndPrint(w, buildReportHtml(mission, dataUrl, _composeSections(sectionsOrFactory, { mapDataUrl: dataUrl })));
      })
      .catch(function () {
        if (w) _writeAndPrint(w, buildReportHtml(mission, null, _composeSections(sectionsOrFactory, { mapDataUrl: null })));
      });
  }

  // Popup blocked (user report: exports silently failed on browsers with
  // pop-up blocking). Prints from a hidden same-tab iframe instead — the
  // document renders in-page and the print dialog still opens, so exports
  // work even when new windows are denied. Shared by every print surface.
  function _printInHiddenIframe(html) {
    if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return false;
    try {
      var iframe = document.createElement('iframe');
      iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:1200px;border:0;visibility:hidden;';
      iframe.setAttribute('aria-hidden', 'true');
      iframe.title = 'print-preview';
      document.body.appendChild(iframe);
      var iw = iframe.contentWindow;
      if (iw) {
        _writeAndPrint(iw, html);
        return true;
      }
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    } catch (_) {}
    return false;
  }

  /**
   * Open the print dialog for a trip/journal report.
   * Returns true if a print window opened successfully.
   * pluginSections (optional): [{ title, html }] appended after the summary
   * pages — the composed trip-pack export passes each plugin's page here.
   */
  function openTripReport(mission, pluginSections) {
    try {
      if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
      var w = null;
      try { w = window.open('', '_blank', 'width=860,height=1100'); } catch (_) { w = null; }
      if (w) {
        _renderReportInto(w, mission, pluginSections);
        return true;
      }
      if (_printInHiddenIframe(buildReportHtml(mission, null, pluginSections))) return true;
      // No window AND no iframe fallback — alert politely (this is the one
      // sanctioned native dialog for an unavoidable blocker fallback).
      if (typeof console !== 'undefined') console.warn('[print-export] Popup blocked; cannot open print report.');
      try {
        if (window.alert) window.alert('Your browser blocked the print window. Allow pop-ups for this site, then try exporting again.');
      } catch (_) {}
      return false;
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openTripReport failed:', e && e.message); } catch (_) {}
      return false;
    }
  }

  // ─────────────────────────────────────────────────────────────────────
  // Full-journal print report (shared, reused by the Journal companion /
  // editor / trip details export buttons). The caller maps each journal
  // DAY into a display-only shape ({ title, rows: [[label, value], …],
  // notes, moments: [{icon,text,time}], tags }) so this module stays
  // unit- and surface-agnostic and every string is rendered escaped.
  // ─────────────────────────────────────────────────────────────────────
  // THE JOURNAL PAGE'S OWN SHEET. It used to be reachable only through
  // `_journalStyles()` — the standalone journal document — so the journal page
  // inside the trip PDF printed with the trip report's sheet instead: no day
  // cards, no note blocks, and write-in pages without their page break (user
  // report 2026-12-05: "the journal plugin page is not producing the same
  // content as when the journal full panel widget export option does"). Now the
  // page and its sheet travel together, and both documents use the same pair.
  var JOURNAL_PAGE_CSS = [
      // Purple-tinted day cards (user request): the journal reads as one
      // cohesive visual section — soft violet card, tinted header strip,
      // and tinted kv rows instead of the plain white/teal treatment.
      '.dayblock { border: 1px solid #ddd6fe; border-radius: 14px; padding: 0 0 14px; margin: 0 0 20px; page-break-inside: auto; background: #faf8ff; overflow: hidden; }',
      '.day-head { display: flex; align-items: center; gap: 8px; padding: 10px 16px; background: linear-gradient(90deg, #ede9fe 0%, #f5f3ff 100%); border-bottom: 2px solid #ddd6fe; }',
      '.day-head h2 { margin: 0; color: #4c1d95; font-size: 14px; font-weight: 800; letter-spacing: 0.2px; }',
      '.day-head .day-head-ico { font-size: 16px; line-height: 1; }',
      '.dayblock > table.kv { margin: 6px 14px; width: calc(100% - 28px); }',
      '.dayblock > .moment-list { margin: 6px 16px 0; }',
      '.dayblock > .tagrow { margin: 10px 16px 0; }',
      '.dayblock .day-head .day-meta { margin: 0 0 0 auto; font-size: 10px; text-transform: uppercase; letter-spacing: 0.6px; color: #7c3aed; background: rgba(255,255,255,0.7); border-radius: 999px; padding: 3px 10px; }',
      '.jrnl-kv td { border-bottom-color: #ede9fe; }',
      '.jrnl-kv td.lbl { color: #6d28d9; }',
      '.jrnl-kv td.val { color: #312e81; font-weight: 700; }',
      '.jrnl-kv .row-ico { display: inline-block; width: 18px; text-align: center; margin-right: 4px; }',
      '.jrnl-kv .row-num { font-size: 10.5px; color: #7c3aed; font-weight: 600; margin-left: 6px; }',
      '.moment-list { list-style: none; margin: 4px 0 0; padding: 0; }',
      '.moment-list li { padding: 4px 0; border-bottom: 1px dashed #e9e4fb; font-size: 12.5px; color: #312e81; display: flex; align-items: center; gap: 6px; }',
      '.day-note { margin: 10px 14px 0; padding: 10px 14px; background: #f3e8ff; border-left: 4px solid #a855f7; border-radius: 0 10px 10px 0; font-size: 12.5px; color: #4a1d96; white-space: pre-wrap; }',
      '.day-note-sub { border-left-color: #818cf8; font-size: 12px; margin-top: 6px; background: #eef2ff; }',
      '.tagrow { margin-top: 8px; }',
      '.report-photo { display: block; border-radius: 12px; margin: 0 0 14px; max-width: 100%; max-height: 240px; height: auto; object-fit: cover; border: 2px solid rgba(255,255,255,0.15); box-shadow: 0 6px 20px rgba(0,0,0,0.25); }',
      // Write-in page (user request): one full page PER DAY so the printed log
      // has room for what was never typed. Ruled with bordered divs rather than
      // a repeated background gradient — print engines drop backgrounds unless
      // the user enables them, and an invisible rule grid is a blank page.
      '.writein-page { page-break-before: always; border: 1px dashed #c7d2fe; border-radius: 14px; padding: 0 0 12px; margin: 0 0 20px; background: #fdfdff; }',
      '.writein-head { background: linear-gradient(90deg, #eef2ff 0%, #f5f3ff 100%); }',
      '.writein-hint { margin: 8px 16px 4px; font-size: 11px; line-height: 1.5; color: #6d28d9; }',
      '.writein-line { height: 22px; margin: 0 16px; border-bottom: 1px solid #e5e7eb; }',
      '.writein-line:first-of-type { margin-top: 4px; }',
      '.report-photo-url { font-size: 10.5px; color: #94a3b8; word-break: break-all; margin: 4px 0 0; }',
      '.report-photo-url a { color: #7dd3fc; }',
      '.hero-desc { margin: 10px 0 0; font-size: 13px; line-height: 1.6; color: #e2e8f0; max-width: 68ch; white-space: pre-wrap; }',
      '.pitchblock { margin-top: 14px; padding: 14px 16px; border-radius: 12px; background: linear-gradient(135deg, #ecfdf5 0%, #f0fdf4 100%); border: 1px solid #a7f3d0; }',
      '.pitchblock .pitch-title { display: flex; align-items: center; gap: 6px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.8px; color: #047857; font-weight: 800; margin-bottom: 8px; }',
      '.pitchblock table.kv td { border-bottom-color: rgba(16,185,129,0.12); }',
      '.pitchblock table.kv td.lbl { color: #059669; }',
      '.pitchblock table.kv td.val { color: #065f46; }'
  ].join('\n');

  function _journalStyles() {
    return _buildStyles() + '\n' + JOURNAL_PAGE_CSS;
  }

  /**
   * THE JOURNAL PAGE — one body, two documents.
   *
   * The standalone "Export journal" document and the journal page inside the
   * trip PDF used to be written twice: the standalone carried the cover photo,
   * the trip name, the description and the tag row, and the composed one carried
   * a heading the caller built. Same days, different page. This is the one body
   * both print, so the richer standalone page cannot drift from the composed
   * one again (user request 2026-12-05: "we need 1 source of truth regarding
   * this").
   */
  function _journalPageBody(j) {
    j = j || {};
    var title = _esc(j.tripName || _gt('print.journal.title', 'Trip Journal'));
    var sub = _esc(j.sub || '');
    return '<div class="hero">' +
      _journalHeroPhotoHtml(j) +
      '<div class="hero-activity">\ud83d\udcdd Journal</div>' +
      (sub ? '<div class="meta">' + sub + '</div>'
        : '<div class="meta">' + _gt('print.journal.sub', 'JOURNAL') + '</div>') +
      '<h1>' + title + '</h1>' +
      _journalHeroAfterTitleHtml(j) +
      '</div>' +
      (_journalDayBlocksHtml(Array.isArray(j.days) ? j.days : [])
        || '<p>' + _esc(_gt('print.journal.empty', 'No journal entries to export yet.')) + '</p>');
  }

  // ─────────────────────────────────────────────────────────────────────
  // Per-plugin PDF pages (user request 2026-09): the trip summary export
  // composes ONE page per plugin that was used during the trip (journal,
  // gear pack, pitch), and each plugin widget exposes its own standalone
  // export through the SAME builders — a single source of truth per plugin.
  // ─────────────────────────────────────────────────────────────────────

  // Gear pack page body: weight summary + grouped checklist with worn /
  // consumable / packed tags. `gear` items follow the totalList shape
  // ({ name, category, weight, isWorn, isConsumable, isPacked }).
  function _gearPageBody(gear, opts) {
    if (!Array.isArray(gear) || !gear.length) return '';
    // DEAD WEIGHT (user report: "the export PDF seems to be missing the dead
    // weight section"). The flags are the pack's own — the caller hands the
    // names it read through `td_gear_used_state`, because this renderer owns
    // neither the store nor the used/unused rule; it only states what it was
    // handed, exactly like every other number on this page.
    var dead = (opts && opts.deadWeight) || null;
    var deadNames = {};
    if (dead && Array.isArray(dead.names)) {
      for (var dn = 0; dn < dead.names.length; dn++) deadNames[String(dead.names[dn])] = true;
    }
    var totalG = 0;
    var wornG = 0;
    var deadG = 0;
    var deadCount = 0;
    var grouped = {};
    gear.forEach(function (it) {
      if (!it) return;
      var wt = Number(it.weight) || 0;
      totalG += wt;
      if (it.isWorn) wornG += wt;
      if (deadNames[String(it.name || (it.item && it.item.name) || '')]) { deadG += wt; deadCount++; }
      var cat = (it.category || it.categoryType || 'Other') || 'Other';
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(it);
    });
    var rows = '';
    Object.keys(grouped).forEach(function (cat) {
      rows += '<tr class="cat"><td colspan="2">' + _gearCatIcon(cat) + ' ' + _esc(cat) + '</td></tr>';
      grouped[cat].forEach(function (it) {
        var tags = '';
        if (it.isWorn) tags += ' <span class="gear-tag worn">worn</span>';
        if (it.isConsumable) tags += ' <span class="gear-tag cons">cons</span>';
        if (it.isPacked === false) tags += ' <span class="gear-tag">not packed</span>';
        // …and how many servings this row stands for, when a plan stated it.
        tags += _planQtyTag(it);
        if (deadNames[String(it.name || (it.item && it.item.name) || '')]) tags += ' <span class="gear-tag dead">\u2696\uFE0F not used</span>';
        rows += '<tr><td class="gear-cell">' + _esc(it.name || (it.item && it.item.name) || 'Item') + tags +
          '</td><td class="gear-wt">' + _esc(_fmtGearWeight(it.weight)) + '</td></tr>';
      });
    });
    return '<div class="stat-row" style="margin-bottom:14px;">' +
      '<div class="stat-card" style="background:#f0fdf4;border-color:#bbf7d0;"><span class="stat-ico">🎒</span><div class="stat-info"><span class="stat-val" style="color:#065f46;">' + _esc(_fmtGearWeight(totalG) || '—') + '</span><span class="stat-lbl" style="color:#047857;">Total Weight</span></div></div>' +
      (wornG > 0 ? '<div class="stat-card" style="background:#fef3c7;border-color:#fde68a;"><span class="stat-ico">👕</span><div class="stat-info"><span class="stat-val" style="color:#92400e;">' + _esc(_fmtGearWeight(wornG)) + '</span><span class="stat-lbl" style="color:#b45309;">Worn Weight</span></div></div>' : '') +
      '<div class="stat-card" style="background:#eff6ff;border-color:#bfdbfe;"><span class="stat-ico">📦</span><div class="stat-info"><span class="stat-val" style="color:#1e40af;">' + gear.length + '</span><span class="stat-lbl" style="color:#2563eb;">Items</span></div></div>' +
      (deadCount > 0
        ? '<div class="stat-card" style="background:#fef2f2;border-color:#fecaca;"><span class="stat-ico">\u2696\uFE0F</span><div class="stat-info"><span class="stat-val" style="color:#991b1b;">' + _esc(_fmtGearWeight(deadG) || '0 g') + '</span><span class="stat-lbl" style="color:#b91c1c;">Dead weight \u00b7 ' + deadCount + ' unused</span></div></div>'
        : '') +
      '</div>' +
      '<div class="gear-wrap"><table class="gear">' + rows + '</table></div>';
  }

  /**
   * Pitch guide page body: score + best camp/depart + weather factors, and the
   * trip's OWN night rows.
   *
   * A trip whose Pitch plugin produced advice but whose payload carried no
   * snapshot exported NOTHING (user report 2026-12-05: "Pitch plugin doesn't
   * seem to export anything"): the page was built from `mission.pitch` alone,
   * which exists only when some surface happened to write a snapshot. The log's
   * camp/break rows ARE the plugin's answer, so they print here too — the page
   * cannot be empty while the timeline states when to pitch and when to leave.
   */
  /**
   * THE TENT, DRAWN ON PAPER (user request 2026-12-05: "the pitch guide plugin
   * should be able to export a visual representation of the tent and direction
   * as we do in the pitch guide full guide").
   *
   * A top-down footprint of the shelter at the heading the guide rotated to,
   * with its door, a compass and the wind arrow the heading answers — the same
   * reading as the guide's own canvas, simplified for a printed sheet (a
   * blueprint, not the live simulation: no terrain art, one shelter).
   *
   * The heading comes from the snapshot (`heading`), else from the wind it was
   * chosen for: the guide's rule is `(windDeg + 180) % 360` — the door turns
   * AWAY from the wind (src/panels/PitchGuidePanel.mjs, PitchFullWidget.mjs).
   * With neither, the page prints no picture rather than a guess. The drawing
   * is decorative (aria-hidden): the heading and the wind print as text beside
   * it.
   */
  function _pitchHeading(p) {
    if (p && p.heading != null && isFinite(Number(p.heading))) {
      return ((Number(p.heading) % 360) + 360) % 360;
    }
    if (p && p.windDeg != null && isFinite(Number(p.windDeg))) {
      return ((Number(p.windDeg) + 180) % 360 + 360) % 360;
    }
    return null;
  }

  function _pitchTentSvg(p) {
    var heading = _pitchHeading(p);
    var windDeg = null;
    if (heading == null) return '';
    if (p && p.windDeg != null && isFinite(Number(p.windDeg))) {
      windDeg = ((Number(p.windDeg) % 360) + 360) % 360;
    }
    var doorRad = (heading - 90) * Math.PI / 180;
    var doorX = (170 + Math.cos(doorRad) * 74).toFixed(1);
    var doorY = (120 + Math.sin(doorRad) * 74).toFixed(1);
    var windMark = 'wind-arrow';
    var doorMark = 'door-arrow';
    var wind = '';
    if (windDeg != null) {
      wind = '<g transform="translate(304, 54)">'
        + '<circle cx="0" cy="0" r="26" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5"></circle>'
        + '<text x="0" y="-13" fill="#b91c1c" font-size="9" font-weight="900" text-anchor="middle">N</text>'
        + '<text x="0" y="20" fill="#64748b" font-size="8" font-weight="700" text-anchor="middle">S</text>'
        + '<g transform="rotate(' + windDeg + ')">'
        + '<line x1="0" y1="20" x2="0" y2="-18" stroke="#dc2626" stroke-width="2.4" marker-end="url(#' + windMark + ')"></line>'
        + '</g></g>';
    }
    return '<div class="print-pitch-blueprint">'
      + '<svg viewBox="0 0 360 214" aria-hidden="true" focusable="false">'
        + '<defs>'
          + '<marker id="' + windMark + '" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">'
            + '<path d="M0,0 L6,3.5 L0,7 Z" fill="#dc2626"></path></marker>'
          + '<marker id="' + doorMark + '" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">'
            + '<path d="M0,0 L5,3 L0,6 Z" fill="#0891b2"></path></marker>'
        + '</defs>'
        + '<rect x="0.5" y="0.5" width="359" height="213" rx="12" fill="#f8fafc" stroke="#e2e8f0"></rect>'
        + '<text x="16" y="22" fill="#64748b" font-size="9" font-weight="800" letter-spacing="0.8">SHELTER FOOTPRINT</text>'
        + '<g transform="translate(170, 120) rotate(' + heading + ')">'
          + '<polygon points="-46,-34 46,-34 58,34 -58,34" fill="#ecfeff" stroke="#0e7490" stroke-width="2"></polygon>'
          + '<path d="M0,-34 L0,34" stroke="#0e7490" stroke-width="1" stroke-dasharray="4 3"></path>'
          + '<path d="M-46,-34 L0,-10 L46,-34" fill="none" stroke="#67e8f9" stroke-width="1.2"></path>'
          + '<circle cx="0" cy="0" r="5" fill="#0e7490"></circle>'
          + '<line x1="0" y1="-34" x2="0" y2="-58" stroke="#0891b2" stroke-width="2.2" marker-end="url(#' + doorMark + ')"></line>'
        + '</g>'
        + '<text x="' + doorX + '" y="' + doorY + '" fill="#0e7490" font-size="9" font-weight="800" text-anchor="middle">' + _esc(_gt('print.pitch.door', 'Door')) + '</text>'
        + wind
      + '</svg>'
      + '</div>';
  }

  function _pitchPageBody(pitch, opts) {
    var p = pitch || {};
    var nights = (opts && Array.isArray(opts.nights)) ? opts.nights : [];
    var rows = [];
    if (p.score != null) rows.push(['Pitch quality', String(p.score) + ' / 100']);
    if (p.depart) rows.push(['Best depart', String(p.depart)]);
    if (p.camp) rows.push(['Best camp', String(p.camp)]);
    if (p.wind != null) rows.push(['Wind', String(p.wind) + ' km/h']);
    if (p.rain != null) rows.push(['Rain chance', String(p.rain) + '%']);
    if (p.temp != null) rows.push(['Temperature', String(p.temp) + '\u00B0C']);
    var headingDeg = _pitchHeading(p);
    if (headingDeg != null) rows.push(['Tent heading', String(Math.round(headingDeg)) + '\u00B0']);
    var tentSvg = _pitchTentSvg(p);
    if (!rows.length && !nights.length && !tentSvg) return '';
    var kv = rows.length ? '<table class="kv">' + rows.map(function (r) {
      return '<tr><td class="lbl">' + _esc(r[0]) + '</td><td class="val">' + _esc(r[1]) + '</td></tr>';
    }).join('') + '</table>' : '';
    var nightRows = '';
    if (nights.length) {
      nightRows = '<div class="gear-wrap" style="margin-top:10px;"><table class="gear"><tbody>'
        + nights.map(function (n) {
          var bits = [];
          if (n.camp) bits.push('pitch ' + n.camp);
          if (n.depart) bits.push('leave ' + n.depart);
          return '<tr><td class="gear-cell">' + _esc(String(n.label || 'Camp')) + '</td>'
            + '<td class="gear-wt">' + _esc(bits.join(' \u00B7 ') || '\u2014') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    return tentSvg + kv + nightRows;
  }

  /** The log's Pitch rows as the page's night list (camp + leave per night). */
  function _pitchNightsFromRows(rows) {
    var camps = [], departs = [];
    for (var i = 0; i < (rows ? rows.length : 0); i++) {
      var r = rows[i] || {};
      if (r.kind === 'pitchCamp') camps.push(r);
      else if (r.kind === 'pitchBreak') departs.push(r);
    }
    var out = [];
    var n = Math.max(camps.length, departs.length);
    for (var j = 0; j < n; j++) {
      out.push({
        label: 'Night ' + (j + 1),
        camp: camps[j] ? _timelineWhen(camps[j].at) : '',
        depart: departs[j] ? _timelineWhen(departs[j].at) : ''
      });
    }
    return out;
  }

  /**
   * Camp checklists page body (user request 2026-12-05: "we need to even export
   * the camp checklists").
   *
   * The payload is the store's own answer — one entry per mode, each with the
   * days the trip runs and every step with its tick — assembled by the caller
   * from `js/camp-checklist.mjs`. This renderer only formats it, so a printed
   * tick is the tick the dialog shows and no second reading of the checklist
   * exists.
   */
  function _campChecklistBody(list) {
    if (!Array.isArray(list) || !list.length) return '';
    var any = false;
    var blocks = list.map(function (mode) {
      var m = mode || {};
      var days = Array.isArray(m.days) ? m.days : [];
      if (!days.length) return '';
      var body = days.map(function (day) {
        var rows = Array.isArray(day && day.rows) ? day.rows : [];
        if (!rows.length) return '';
        any = true;
        var done = Number(day.done) || 0;
        var total = Number(day.total) || rows.length;
        return '<tr class="cat"><td colspan="2">' + _esc(String(day.label || ('Day ' + (Number(day.day) || 1))))
          + ' \u00B7 ' + _esc(done + ' of ' + total + ' done') + '</td></tr>'
          + rows.map(function (row) {
            var ticked = !!(row && row.ticked);
            return '<tr><td class="gear-cell">' + (ticked ? '\u2713 ' : '\u25CB ') + _esc(String((row && row.label) || '')) + '</td>'
              + '<td class="gear-wt">' + _esc(ticked ? 'done' : 'to do') + '</td></tr>';
          }).join('');
      }).join('');
      if (!body) return '';
      return '<div class="section-head" style="margin:16px 0 8px;"><h2>' + _esc(String(m.title || 'Camp checklist')) + '</h2>'
        + (m.sub ? '<span class="sec-count">' + _esc(String(m.sub)) + '</span>' : '') + '</div>'
        + '<div class="gear-wrap"><table class="gear">' + body + '</table></div>';
    }).join('');
    if (!any) return '';
    return blocks;
  }

  /**
   * Hydration & Nutrition page body (user request 2026-10: the Active Trip's
   * Export PDF "does not include the hydration and nutrition").
   *
   * The PAYLOAD is the planner's own answer — `{ scenario, meals }`, where
   * `scenario` is `HydrationScenario.calculateScenario`'s result and `meals`
   * are the trip's picks read through `MealLibrary` (built by
   * `JournalFullWidget._jfHydrationPayload`, the module that can import both).
   * This renderer only formats those numbers: no rate, day count or target is
   * re-derived here, so a printed litre is the litre the panel showed.
   *
   * Every value is escaped: meal names are the user's own text.
   */
  function _hydrationPageBody(h) {
    var s = h && h.scenario;
    if (!s || typeof s !== 'object') return '';
    var days = Math.max(1, Math.round(Number(s.tripDays) || 1));
    var totalWater = Number(s.totalWater) || 0;
    var totalKcal = Number(s.totalCalories) || 0;
    var foodKg = Number(s.foodKg) || 0;
    var proteinG = Number(s.protein) || 0;
    var electrolytes = Number(s.electrolytes) || 0;
    var waterDay = Number(s.waterPerDay) || (totalWater / days);
    var foodDay = Number(s.foodPerDay) || (foodKg / days);
    var kcalDay = totalKcal / days;
    var proteinDay = proteinG / days;
    // An engine that answered with a warning measured nothing (`calculateScenario`
    // returns zeros for a missing nutrition config). Printing those zeros would
    // state "0 L / 0 kcal" as if it were the trip's requirement.
    if (!(totalWater > 0) && !(totalKcal > 0)) return '';

    function card(ico, val, lbl, tint) {
      var bg = tint === 'blue' ? '#eff6ff' : (tint === 'amber' ? '#fffbeb' : '#f0fdf4');
      var bd = tint === 'blue' ? '#bfdbfe' : (tint === 'amber' ? '#fde68a' : '#bbf7d0');
      var fg = tint === 'blue' ? '#1e40af' : (tint === 'amber' ? '#92400e' : '#065f46');
      var sub = tint === 'blue' ? '#2563eb' : (tint === 'amber' ? '#b45309' : '#047857');
      return '<div class="stat-card" style="background:' + bg + ';border-color:' + bd + ';">' +
        '<span class="stat-ico">' + ico + '</span><div class="stat-info">' +
        '<span class="stat-val" style="color:' + fg + ';">' + _esc(val) + '</span>' +
        '<span class="stat-lbl" style="color:' + sub + ';">' + _esc(lbl) + '</span></div></div>';
    }
    var cards = '';
    if (totalWater > 0) cards += card('\u{1F4A7}', totalWater.toFixed(1) + ' L', 'Water · whole trip', 'blue');
    if (totalKcal > 0) cards += card('\u{1F525}', Math.round(kcalDay).toLocaleString() + ' kcal', 'Energy · per day', 'amber');
    if (foodKg > 0) cards += card('\u{1F374}', foodKg.toFixed(2) + ' kg', 'Food · whole trip');
    if (proteinG > 0) cards += card('\u{1F969}', Math.round(proteinDay) + ' g', 'Protein · per day');
    if (electrolytes > 0) cards += card('\u{1F9EA}', String(electrolytes), 'Electrolyte tabs');

    function kv(rows) {
      return '<div class="kv-table"><table class="kv"><tbody>' + rows.map(function (r) {
        return '<tr><td class="lbl">' + _esc(r[0]) + '</td><td class="val">' + _esc(r[1]) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    }
    var daily = [];
    if (waterDay > 0) daily.push(['Water per day', waterDay.toFixed(2) + ' L']);
    if (foodDay > 0) daily.push(['Food per day', foodDay.toFixed(2) + ' kg']);
    if (kcalDay > 0) daily.push(['Energy per day', Math.round(kcalDay).toLocaleString() + ' kcal']);
    if (proteinDay > 0) daily.push(['Protein per day', Math.round(proteinDay) + ' g']);
    if (electrolytes > 0) daily.push(['Electrolyte tabs', String(electrolytes)]);
    daily.push(['Trip length', days + (days === 1 ? ' day' : ' days')]);

    // ── Resupply: the caps and the shortfall they break, from the engine's own
    // legs. No legs → nothing to say (a plan that fits is already the answer).
    var rs = s.resupply || null;
    var resupplyHtml = '';
    if (rs) {
      var capWater = Number(rs.waterCarryCapacityL) || 0;
      var capFood = Number(rs.foodCarryCapacityKg) || 0;
      var legs = Array.isArray(rs.legsNeedingResupply) ? rs.legsNeedingResupply : [];
      if (legs.length) {
        var shortWater = 0, shortFood = 0, legRows = '';
        for (var li = 0; li < legs.length; li++) {
          var leg = legs[li] || {};
          var lw = Number(leg.waterShortfallL) || 0;
          var lf = Number(leg.foodShortfallKg) || 0;
          shortWater += lw;
          shortFood += lf;
          if (lw <= 0 && lf <= 0) continue;
          var parts = [];
          if (lw > 0) parts.push(lw.toFixed(1) + ' L water');
          if (lf > 0) parts.push(lf.toFixed(2) + ' kg food');
          var where = leg.nextStopLabel
            ? ' before ' + String(leg.nextStopLabel)
            : '';
          legRows += '<tr><td class="gear-cell">' + _esc('Leg ' + (leg.leg != null ? leg.leg : li + 1) +
            (leg.days ? ' (' + leg.days + 'd)' : '')) + '</td><td class="gear-wt">' +
            _esc(parts.join(' \u00b7 ') + where) + '</td></tr>';
        }
        var capBits = [];
        if (capWater > 0) capBits.push(capWater + ' L water');
        if (capFood > 0) capBits.push(capFood + ' kg food');
        resupplyHtml = '<div class="section-head" style="margin:18px 0 8px;"><h2>Resupply</h2>' +
          (capBits.length ? '<span class="sec-count">carry limit ' + _esc(capBits.join(' \u00b7 ')) + '</span>' : '') + '</div>' +
          kv([[ 'Gather between stops', [
            shortWater > 0 ? shortWater.toFixed(1) + ' L of water' : '',
            shortFood > 0 ? shortFood.toFixed(2) + ' kg of food' : ''
          ].filter(Boolean).join(' \u00b7 ') ]]) +
          (legRows ? '<div class="gear-wrap" style="margin-top:10px;"><table class="gear">' + legRows + '</table></div>' : '');
      }
    }

    // ── The meal plan: the trip's own picks, per serving, plus how much of the
    // day's energy they cover. Missing picks are stated, not left blank.
    var meals = Array.isArray(h.meals) ? h.meals : [];
    var mealRows = '';
    var pickedKcal = 0;
    var pickedGrams = 0;
    var pickedServings = 0;
    for (var mi = 0; mi < meals.length; mi++) {
      var meal = meals[mi] || {};
      var servings = Number(meal.servings) || 0;
      if (servings <= 0) continue;
      var kcal = Number(meal.kcal) || 0;
      var grams = Number(meal.grams) || 0;
      pickedServings += servings;
      pickedKcal += kcal * servings;
      pickedGrams += grams * servings;
      var meta = [];
      if (kcal > 0) meta.push(Math.round(kcal).toLocaleString() + ' kcal');
      if (grams > 0) meta.push(Math.round(grams) + ' g');
      mealRows += '<tr><td class="gear-cell">' + _esc(meal.name || 'Meal') +
        (meta.length ? ' <span class="gear-tag cons">' + _esc(meta.join(' \u00b7 ')) + '</span>' : '') +
        '</td><td class="gear-wt">' + _esc(servings + (servings === 1 ? ' serving' : ' servings')) + '</td></tr>';
    }
    var pickedKcalDay = pickedKcal / days;
    var coverage = kcalDay > 0 ? Math.round((pickedKcalDay / kcalDay) * 100) : 0;
    var mealSection = '<div class="section-head" style="margin:18px 0 8px;"><h2>Meal plan</h2>' +
      (pickedServings ? '<span class="sec-count">' + _esc(pickedServings + (pickedServings === 1 ? ' serving' : ' servings')) + '</span>' : '') + '</div>';
    if (mealRows) {
      mealSection += '<div class="gear-wrap"><table class="gear">' + mealRows + '</table>' +
        '<div class="gear-total"><span>' + _esc(Math.round(pickedKcalDay).toLocaleString() + ' kcal \u00b7 ' + coverage + '% of the day') +
        '</span><span>' + _esc((Math.round(pickedGrams / 10) / 100).toFixed(2) + ' kg carried') + '</span></div></div>';
    } else {
      mealSection += '<p style="margin:0;color:#64748b;font-size:12.5px;">No meals picked yet \u2014 the daily targets above are the requirement, not a plan.</p>';
    }

    return '<div class="stat-row" style="margin:0 0 14px;">' + cards + '</div>' +
      kv(daily) + resupplyHtml + mealSection;
  }

  /**
   * The trip's FOOD & WATER sheet — meals with their recipes, what the pack
   * carries, the shopping split and every logged day.
   *
   * The panel used to render this itself, into a print window of its own, so the
   * composed trip PDF embedded a DIFFERENT (thinner) nutrition page and there
   * were two answers to one question (user request: "move the hydration panel's
   * trip-report renderer into PrintExport and use it for the pack PDF's
   * nutrition page"). The panel still owns the STORES and the engine; it hands
   * over a plain payload (`window.hnpTripReportPayload`) and this module owns
   * the document.
   *
   * Every string is escaped here: meal names, notes and ingredient lines are the
   * user's own text and a printed page is an output boundary like any other.
   */
  function _tripMealsBody(m) {
    var p = (m && typeof m === 'object') ? m : {};
    var meals = Array.isArray(p.meals) ? p.meals : [];
    var carried = Array.isArray(p.carried) ? p.carried : [];
    var shop = (p.shop && typeof p.shop === 'object') ? p.shop : {};
    var toBuy = Array.isArray(shop.toBuy) ? shop.toBuy : [];
    var owned = Array.isArray(shop.owned) ? shop.owned : [];
    if (!meals.length && !carried.length && !toBuy.length && !owned.length) return '';

    var head = function (key, fallback, count) {
      return '<div class="section-head" style="margin:16px 0 6px;"><h2>' + _esc(_gt(key, fallback)) + '</h2>' +
        (count ? '<span class="sec-count">' + _esc(String(count)) + '</span>' : '') + '</div>';
    };
    var out = '';
    if (meals.length) {
      out += head('panel.hydrationNutrition.reportMeals', 'Meals', meals.length);
      for (var i = 0; i < meals.length; i++) {
        var meal = meals[i] || {};
        var ings = Array.isArray(meal.ingredients) ? meal.ingredients : [];
        var steps = Array.isArray(meal.steps) ? meal.steps : [];
        var ingRows = '';
        for (var g = 0; g < ings.length; g++) {
          var ing = ings[g] || {};
          ingRows += '<li>' + (ing.owned ? '\u2611' : '\u2610') + ' ' + _esc(String(ing.label || '')) +
            ' <span class="gear-tag' + (ing.owned ? '' : ' cons') + '">' + _esc(ing.owned
              ? _gt('panel.hydrationNutrition.reportOwned', 'Already owned')
              : _gt('panel.hydrationNutrition.reportToBuy', 'To buy')) + '</span></li>';
        }
        var stepRows = '';
        for (var s = 0; s < steps.length; s++) {
          stepRows += '<li>' + _esc(String(steps[s] || '')) + '</li>';
        }
        out += '<div class="care-item">' +
          '<div class="section-head" style="margin:10px 0 4px;"><h2>' +
            _esc(String(meal.icon || '\uD83C\uDF7D\uFE0F') + ' ' + String(meal.name || 'Meal')) + '</h2>' +
            '<span class="sec-count">' + _esc(String(Number(meal.servings) || 0)) + ' \u00d7</span>' +
            '<span class="sec-count">' + _esc(meal.packed
              ? _gt('panel.hydrationNutrition.printPacked', 'packed')
              : _gt('panel.hydrationNutrition.printNotPacked', 'not packed')) + '</span></div>' +
          (ingRows ? '<ul class="care-steps" style="list-style:none;padding-left:0">' + ingRows + '</ul>' : '') +
          (stepRows ? '<ol class="care-steps">' + stepRows + '</ol>' : '') +
          (meal.notes ? '<p class="care-why">' + _esc(String(meal.notes)) + '</p>' : '') +
        '</div>';
      }
    }
    if (carried.length) {
      out += head('panel.hydrationNutrition.reportCarried', 'Hydration & essentials', carried.length);
      out += '<div class="gear-wrap"><table class="gear">';
      for (var c = 0; c < carried.length; c++) {
        var row = carried[c] || {};
        out += '<tr><td class="gear-cell">' + _esc(String(row.icon || '\uD83C\uDF92') + ' ' + String(row.name || '')) +
          ' <span class="gear-tag' + (row.packed ? '' : ' cons') + '">' + _esc(row.packed
            ? _gt('panel.hydrationNutrition.printPacked', 'packed')
            : _gt('panel.hydrationNutrition.printNotPacked', 'not packed')) + '</span></td></tr>';
      }
      out += '</table></div>';
    }
    if (toBuy.length || owned.length) {
      out += head('panel.hydrationNutrition.reportShop', 'Shopping list', toBuy.length + owned.length);
      for (var b = 0; b < toBuy.length; b++) {
        var aisle = toBuy[b] || {};
        var items = Array.isArray(aisle.items) ? aisle.items : [];
        if (!items.length) continue;
        out += '<div class="section-head" style="margin:8px 0 4px;"><h2>' + _esc(String(aisle.aisle || '')) + '</h2></div>';
        out += '<div class="gear-wrap"><table class="gear">';
        for (var it = 0; it < items.length; it++) {
          var line = items[it] || {};
          out += '<tr><td class="gear-cell">\u2610 ' + _esc(String(line.label || '')) +
            (line.meal ? ' <span class="gear-tag">' + _esc(String(line.meal)) + '</span>' : '') + '</td></tr>';
        }
        out += '</table></div>';
      }
      if (owned.length) {
        out += '<div class="section-head" style="margin:8px 0 4px;"><h2>' +
          _esc(_gt('panel.hydrationNutrition.reportOwned', 'Already owned')) + '</h2></div>';
        out += '<div class="gear-wrap"><table class="gear">';
        for (var ow = 0; ow < owned.length; ow++) {
          out += '<tr><td class="gear-cell">\u2611 ' + _esc(String((owned[ow] || {}).label || '')) + '</td></tr>';
        }
        out += '</table></div>';
      }
    }
    return out;
  }

  /**
   * The CONSUMPTION LOG page — what was actually eaten and drunk, per trip day,
   * with every row of the day (a logged day is judged by what did NOT get
   * ticked, so the untouched rows belong on the page).
   *
   * Its own page rather than the tail of the menu page (user request: "add the
   * consumption log pages to the trip PDF so the exported report includes what
   * was actually eaten and drunk").
   */
  function _tripLogBody(m) {
    var days = (m && Array.isArray(m.days)) ? m.days : [];
    if (!days.length) return '';
    var out = '';
    for (var i = 0; i < days.length; i++) {
      var day = days[i] || {};
      var groups = Array.isArray(day.groups) ? day.groups : [];
      out += '<div class="care-item">' +
        '<div class="section-head" style="margin:10px 0 4px;"><h2>\uD83D\uDCC5 ' +
          _esc(String(day.label || '')) + '</h2>' +
          '<span class="sec-count">' + _esc(_gt('panel.hydrationNutrition.logDayRow', '{x} of {y} logged')
            .replace('{x}', String(Number(day.done) || 0))
            .replace('{y}', String(Number(day.total) || 0))) + '</span></div>';
      for (var g = 0; g < groups.length; g++) {
        var grp = groups[g] || {};
        var rows = Array.isArray(grp.items) ? grp.items : [];
        if (!rows.length) continue;
        out += '<div class="section-head" style="margin:8px 0 4px;"><h2>' +
          _esc(String(grp.icon || '\u2022') + ' ' + String(grp.label || '')) + '</h2></div>';
        out += '<div class="gear-wrap"><table class="gear">';
        for (var r = 0; r < rows.length; r++) {
          var row = rows[r] || {};
          out += '<tr><td class="gear-cell">' + (row.eaten ? '\u2611' : '\u2610') + ' ' +
            _esc(String(row.icon || '\u2022') + ' ' + String(row.name || '')) +
            ' <span class="gear-tag' + (row.eaten ? '' : ' cons') + '">' + _esc(row.eaten
              ? _gt('panel.hydrationNutrition.consumeEaten', 'Eaten')
              : _gt('panel.hydrationNutrition.consumeNotEaten', 'Not eaten')) + '</span></td></tr>';
        }
        out += '</table></div>';
      }
    }
    return out;
  }

  /** The whole food & water sheet as ONE document — the panel's own print, and
   *  the same body the composed trip PDF embeds (ONE renderer). */
  function buildTripMealsPageHtml(m) {
    var p = (m && typeof m === 'object') ? m : {};
    var body = _tripMealsBody(p);
    var log = _tripLogBody(p);
    var title = String(p.title || _gt('panel.hydrationNutrition.tripReportTitle', 'Trip food & water sheet'));
    var meta = String(p.meta || '');
    return [
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
      '<title>' + _esc(title) + '</title>',
      '<style>' + _buildStyles() + '</style>',
      '<\/head><body>',
      '<div class="report">',
      '<div class="notice no-print">\uD83C\uDF7D\uFE0F This is a print preview. Use your browser menu or <b>Ctrl/Cmd+P</b> to <b>Save as PDF</b>.</div>',
      '<div class="hero"><div class="hero-activity">\uD83C\uDF7D\uFE0F Hydration &amp; Nutrition</div>' +
        (meta ? '<div class="meta">' + _esc(meta) + '</div>' : '') +
        '<h1>' + _esc(title) + '</h1></div>',
      body || '<p>No meals picked yet.</p>',
      (log ? '<div class="section-head" style="margin:18px 0 6px;"><h2>' +
        _esc(_gt('panel.hydrationNutrition.reportLog', 'Consumption log')) + '</h2></div>' + log : ''),
      '<p class="meta" style="font-size:10px;color:#64748b;">' +
        _esc(_gt('panel.hydrationNutrition.reportFooter', 'Planning estimate, not a medical prescription. Drink to thirst and adjust for conditions.')) + '</p>',
      '<div class="report-footer"><span class="footer-brand">Trip Dialed</span> \u2022 Hydration &amp; Nutrition</div>',
      '</div><\/body><\/html>'
    ].join('');
  }

  function openTripMealsReport(m) {
    try {
      var html = buildTripMealsPageHtml(m);
      if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
      var w = null;
      try { w = window.open('', '_blank', 'width=820,height=1100'); } catch (_) { w = null; }
      if (w) {
        _writeAndPrint(w, html);
        return true;
      }
      return _printInHiddenIframe(html);
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openTripMealsReport failed:', e && e.message); } catch (_) {}
      return false;
    }
  }

  /**
   * Gear CARE page body — what the kit you used needs at home.
   *
   * The RULES are not here. `js/gear-care.mjs` owns them (pure, tested) and
   * publishes `window.GearCare`; this renderer asks it for the plan and formats
   * the answer, exactly as the wrap card does. A second copy of the rules in
   * the print module is how a printed PDF and the screen would start disagreeing
   * about whether a wet trip needs membrane care.
   *
   * The payload is `{ draft, gearNames, wet }` — the facts the caller can see
   * (the trip's own draft, the names its pack recorded, whether it rained). No
   * items means NO page: a day hike that needs nothing prints nothing, rather
   * than a heading over an empty list.
   *
   * Every string is escaped. The step TEXT is the module's own shipped English
   * fallback, but `_gt` resolves the dictionary first — the reader's language,
   * not ours.
   */
  function _carePageBody(care) {
    if (!care || typeof care !== 'object') return '';
    var GC = (typeof window !== 'undefined') ? window.GearCare : null;
    if (!GC || typeof GC.factsFromTrip !== 'function' || typeof GC.plan !== 'function') return '';
    var items = [];
    try {
      var facts = GC.factsFromTrip({
        draft: (care.draft && typeof care.draft === 'object') ? care.draft : {},
        gearNames: Array.isArray(care.gearNames) ? care.gearNames : [],
        wet: !!care.wet
      });
      items = GC.plan(facts) || [];
    } catch (_) { items = []; }
    if (!items.length) return '';

    var sections = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      var steps = Array.isArray(it.steps) ? it.steps : [];
      var lis = '';
      for (var s = 0; s < steps.length; s++) {
        lis += '<li>' + _esc(_gt(steps[s].key, steps[s].text)) + '</li>';
      }
      sections += '<div class="care-item">' +
        '<div class="section-head" style="margin:16px 0 6px;"><h2>' +
          _esc(String(it.icon || '') + ' ' + _gt(it.titleKey, it.title)) +
        '</h2></div>' +
        '<p class="care-why">' + _esc(_gt(it.whyKey, it.why)) + '</p>' +
        (lis ? '<ol class="care-steps">' + lis + '</ol>' : '') +
        '</div>';
    }
    return '<p class="care-lead">' +
        _esc(_gt('print.care.lead', 'What the kit you used needs before it goes back in the closet.')) +
      '</p>' + sections;
  }

  // ── Pack Load Map page (user request 2026-10) ────────────────────────
  //
  // The map's printable form. The map's OWN module renders it
  // (`GearLoadMapWidget.mjs` → `loadMapPrintPayload`) because it owns both the
  // renderer and the stylesheet, and this module — which owns every print
  // document in the app — wraps that payload in a page. ONE method, so the map's
  // own Export control, the gear-pack PDF and the composed trip pack cannot
  // produce three different map pages (the reason the per-plugin pages below
  // exist at all).
  //
  // TRUST BOUNDARY: `payload.html` and `payload.css` are the APP'S OWN markup and
  // stylesheet — built by that module, with every user-controlled value already
  // escaped at its own output boundary. They are inserted as markup/style on
  // purpose: escaping them would print the tags. Everything metadata-shaped (the
  // title) is escaped HERE.
  //
  // A sheet is never inserted when it contains `</style`: that would end the
  // element early and spill the rest of the CSS into the page as visible text.
  // The sheets are ours, so this can only fire on a bug — and it fails safe by
  // dropping the sheet rather than by injecting it.
  function _safeSheet(css) {
    return (typeof css === 'string' && !/<\/style/i.test(css)) ? css : '';
  }

  /** The map's payload, taken from the map's own bridge. This is how a CLASSIC
   *  inlined caller (the Packed Items Summary's Print / PDF, which cannot import
   *  the ESM widget) reaches the same payload the ESM callers pass in. */
  function _bridgeLoadMapPayload() {
    try {
      var g = (typeof window !== 'undefined') ? window.GearLoadMap : null;
      if (g && typeof g.printPayload === 'function') return g.printPayload();
    } catch (_) {}
    return null;
  }

  /**
   * Resolve a caller's `loadMap` argument into a payload, or null.
   *   · a payload object  ({ title, css, html }) — what ESM callers pass;
   *   · `true` — take it from the map's bridge (classic callers, and any caller
   *     that would rather not import the widget);
   *   · anything else, an EMPTY map, or a missing map module — null, so the
   *     caller adds no page. A map of nothing is not an export.
   */
  function _resolveLoadMap(arg) {
    var p = null;
    if (arg && typeof arg === 'object' && typeof arg.html === 'string') p = arg;
    else if (arg === true) p = _bridgeLoadMapPayload();
    if (!p || !p.html || p.empty) return null;
    return p;
  }

  /** The map page as ONE block, ready to embed in any report document.
   *  `breakBefore` is the CALLER's decision: the composed trip pack already
   *  breaks before every plugin page, and a second break inside it would print
   *  a blank sheet. */
  function _loadMapSectionHtml(payload, breakBefore) {
    return '<div class="loadmap-page' + (breakBefore ? ' loadmap-break' : '') + '">' + payload.html + '</div>';
  }

  /**
   * Build the standalone printable Pack Load Map document from the map's own
   * payload. Returns '' when there is nothing to map.
   */
  function buildLoadMapPageHtml(payload) {
    var p = _resolveLoadMap(payload);
    if (!p) return '';
    var title = p.title ? String(p.title) : _gt('print.loadmap.title', 'Pack Load Map');
    return [
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
      '<title>' + _esc(title) + '</title>',
      '<style>' + _buildStyles() + '\n' + _safeSheet(p.css) + '</style>',
      '<\/head><body>',
      '<div class="report">',
      '<div class="notice no-print">🎒 This is a print preview. Use your browser menu or <b>Ctrl/Cmd+P</b> to <b>Save as PDF</b>.</div>',
      '<div class="hero"><div class="hero-activity">🎒 ' + _esc(_gt('print.loadmap.badge', 'Pack Load Map')) + '</div>' +
        '<div class="meta">' + _esc(_gt('print.loadmap.sub', 'WHERE EACH ITEM GOES')) + '</div>' +
        '<h1>' + _esc(title) + '</h1></div>',
      _loadMapSectionHtml(p, false),
      '<div class="report-footer"><span class="footer-brand">Trip Dialed</span> • ' + _esc(_gt('print.loadmap.footer', 'Pack Load Map Export')) + '</div>',
      '</div><\/body><\/html>'
    ].join('');
  }

  /**
   * Open the print dialog for the Pack Load Map (browser Save-as-PDF).
   * `payload` is the map's own `loadMapPrintPayload(...)`, or `true` to take it
   * from the map's bridge. Returns false when there is nothing to print or the
   * print host is unavailable.
   */
  function openLoadMapPdf(payload) {
    var p = _resolveLoadMap(payload);
    if (!p) return false;
    try {
      if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
      var html = buildLoadMapPageHtml(p);
      var w = null;
      try { w = window.open('', '_blank', 'width=860,height=1100'); } catch (_) { w = null; }
      if (w) { _writeAndPrint(w, html); return true; }
      return _printInHiddenIframe(html);
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openLoadMapPdf failed:', e && e.message); } catch (_) {}
      return false;
    }
  }

  /**
   * Build the standalone printable FULL-journal HTML document from a
   * display-ready payload: { tripName, sub, days: [{ title, meta, rows,
   * notes, moments, tags }] }. Escapes all user-controlled content.
   */
  // Only http(s) URLs may be rendered as an <img> src / href — anything
  // else (javascript:, data:, file:, protocol-less) is dropped (AGENTS §3.6
  // output boundaries: validate URL protocols on user-controlled values).
  // Regex check keeps the module dependency-free for the vm test harness.
  function _safeHttpUrl(url) {
    if (typeof url !== 'string') return '';
    var s = url.trim();
    if (!s) return '';
    return /^https?:\/\//i.test(s) ? s : '';
  }

  // Trip header extras for the journal page (cover photo + URL link,
  // description, tags, pitch & camp comfort snapshot). Shared by the
  // standalone journal PDF and the composed trip-pack export so there is
  // ONE source of truth for journal PDF rendering (user request 2026-09).
  // Only http(s) cover URLs render; everything user-derived is escaped.
  // The photo renders at the TOP of the hero; desc/tags/pitch render AFTER
  // the title (matches the original journal layout).
  function _journalHeroPhotoHtml(j) {
    j = j || {};
    var heroPhoto = '';
    var photoUrl = _safeHttpUrl(j.photo);
    if (photoUrl) {
      heroPhoto = '<img class="report-photo" src="' + _esc(photoUrl) + '" alt="' + _esc(j.tripName || 'Trip cover photo') + '" />' +
        '<div class="report-photo-url"><a href="' + _esc(photoUrl) + '" rel="noopener noreferrer" target="_blank">📷 View cover photo</a></div>';
    }
    return heroPhoto;
  }
  function _journalHeroAfterTitleHtml(j) {
    j = j || {};
    var heroDesc = (j.desc && String(j.desc).trim()) ? '<div class="hero-desc">' + _esc(String(j.desc)) + '</div>' : '';
    var heroTags = '';
    if (Array.isArray(j.tags) && j.tags.length) {
      heroTags = '<div class="tagrow">' + j.tags.map(function (t) {
        return '<span class="tag">#' + _esc(String(t)) + '</span>';
      }).join(' ') + '</div>';
    }
    return heroDesc + heroTags + _pitchBlockHtml(j.pitch);
  }

  // Pitch & camp comfort block — shared by the journal hero, the trip report
  // hero and the standalone pitch page (ONE renderer, user request 2026-09).
  function _pitchBlockHtml(p) {
    if (!p || (p.score == null && !p.depart && !p.camp && p.wind == null && p.rain == null && p.temp == null)) return '';
    var pitchRows = [];
    if (p.score != null) pitchRows.push(['Pitch score', String(p.score) + '/100']);
    if (p.depart) pitchRows.push(['Best depart', String(p.depart)]);
    if (p.camp) pitchRows.push(['Best camp', String(p.camp)]);
    if (p.wind != null) pitchRows.push(['Wind', String(p.wind) + ' km/h']);
    if (p.rain != null) pitchRows.push(['Rain', String(p.rain) + '%']);
    if (p.temp != null) pitchRows.push(['Temperature', String(p.temp) + '\u00B0C']);
    return '<div class="pitchblock"><div class="pitch-title">⛺ Pitch &amp; Camp Comfort</div>' +
      '<table class="kv">' + pitchRows.map(function (r) {
        return '<tr><td class="lbl">' + _esc(String(r[0])) + '</td><td class="val">' + _esc(String(r[1])) + '</td></tr>';
      }).join('') + '</table></div>';
  }

  // Small icon per journal row label so the day cards scan at a glance
  // (user request: the journal PDF should be visual — icons on the answers).
  function _rowIcon(label) {
    var l = String(label || '').toLowerCase();
    if (/title/.test(l)) return '🏷️';
    if (/mood/.test(l)) return '🎭';
    if (/rating/.test(l)) return '⭐';
    if (/distance/.test(l)) return '📏';
    if (/elevation/.test(l)) return '⛰️';
    if (/moving time|pace/.test(l)) return '⏱️';
    if (/sleep/.test(l)) return '😴';
    if (/energy/.test(l)) return '⚡';
    if (/morale/.test(l)) return '🤝';
    if (/water|electrolyte/.test(l)) return '💧';
    if (/calorie|protein|food/.test(l)) return '🍎';
    if (/weight|pack/.test(l)) return '🎒';
    if (/condition/.test(l)) return '🌤️';
    if (/temp|low|high/.test(l)) return '🌡️';
    if (/ground/.test(l)) return '🏕️';
    if (/wind|shelter/.test(l)) return '💨';
    if (/noise/.test(l)) return '🔇';
    if (/notes/.test(l)) return '📝';
    return '•';
  }

  // Rating rows (0-5) render as filled/empty stars so the answer reads
  // visually, not as a bare number (user request: "stars emojis").
  function _starRow(value) {
    var n = Number(String(value).replace(/[^\d.\-]/g, ''));
    if (!isFinite(n) || n <= 0) return _esc(String(value));
    var filled = Math.max(0, Math.min(5, Math.round(n)));
    var stars = '';
    for (var i = 0; i < 5; i++) stars += i < filled ? '⭐' : '☆';
    return stars + ' <span class="row-num">' + _esc(String(value)) + '</span>';
  }

  // Per-day journal blocks — shared by the standalone journal PDF and the
  // composed trip-pack export (ONE renderer for journal day content).
  function _journalDayBlocksHtml(days) {
    days = Array.isArray(days) ? days : [];
    return days.map(function (day) {
      var rowsHtml = '';
      if (day && Array.isArray(day.rows)) {
        var present = day.rows.filter(function (r) {
          return r && r[1] !== undefined && r[1] !== null && r[1] !== '';
        });
        if (present.length) {
          rowsHtml = '<table class="kv jrnl-kv">' + present.map(function (r) {
            var isRating = /rating/.test(String(r[0] || '').toLowerCase());
            var valHtml = isRating ? _starRow(r[1]) : _esc(String(r[1]));
            return '<tr><td class="lbl"><span class="row-ico" aria-hidden="true">' + _rowIcon(r[0]) + '</span>' + _esc(String(r[0])) + '</td><td class="val">' + valHtml + '</td></tr>';
          }).join('') + '</table>';
        }
      }
      var momentsHtml = '';
      if (day && Array.isArray(day.moments) && day.moments.length) {
        momentsHtml = '<ul class="moment-list">' + day.moments.map(function (m) {
          var t = m && m.text ? String(m.text) : '';
          var tm = m && m.time ? ' <span class="gear-tag">' + _esc(String(m.time)) + '</span>' : '';
          return '<li>' + _esc((m && m.icon) || '📍') + ' ' + _esc(t) + tm + '</li>';
        }).join('') + '</ul>';
      }
      var noteHtml = (day && day.notes) ? '<div class="day-note">' + _esc(String(day.notes)) + '</div>' : '';
      // Per-section notes (crew / gear / weather / hydration / pitch) render
      // as labeled note blocks so nothing the user typed is lost in the PDF.
      var extraNotesHtml = '';
      if (day && Array.isArray(day.extraNotes)) {
        extraNotesHtml = day.extraNotes.filter(function (en) {
          return en && en[1] && String(en[1]).trim();
        }).map(function (en) {
          return '<div class="day-note day-note-sub"><b>' + _esc(String(en[0])) + ':</b> ' + _esc(String(en[1])) + '</div>';
        }).join('');
      }
      var tagsHtml = (day && Array.isArray(day.tags) && day.tags.length)
        ? '<div class="tagrow">' + day.tags.map(function (t) {
          return '<span class="tag">#' + _esc(String(t)) + '</span>';
        }).join(' ') + '</div>' : '';
      if (!rowsHtml && !momentsHtml && !noteHtml && !tagsHtml && !extraNotesHtml) return '';
      var dayTitle = _esc((day && day.title) || _gt('print.journal.day', 'Day'));
      var dayMeta = _esc((day && day.meta) || '');
      return '<div class="section dayblock">' +
        '<div class="day-head"><span class="day-head-ico" aria-hidden="true">📅</span><h2>' + dayTitle + '</h2>' +
        (dayMeta ? '<span class="day-meta">' + dayMeta + '</span>' : '') +
        '</div>' +
        rowsHtml + momentsHtml + noteHtml + extraNotesHtml + tagsHtml +
        '</div>' +
        _writeInPageHtml(dayTitle, dayMeta);
    }).join('');
  }

  // The per-day write-in page (user request: "add an extra full page so the user
  // can fill it some more info about the day"). Its own page with the SAME day
  // label + date pill, so a printed stack can be split by day, and ruled lines
  // to write on. Rendered for every day that has a block — the day card and its
  // write-in page are one unit.
  function _writeInPageHtml(dayTitle, dayMeta) {
    var lines = '';
    for (var i = 0; i < 18; i++) lines += '<div class="writein-line"></div>';
    return '<div class="section writein-page">' +
      '<div class="day-head writein-head"><span class="day-head-ico" aria-hidden="true">✍️</span><h2>' + dayTitle + '</h2>' +
      (dayMeta ? '<span class="day-meta">' + dayMeta + '</span>' : '') +
      '</div>' +
      '<p class="writein-hint">' + _esc(_gt('print.journal.writeIn',
        'More about this day — notes, lessons, what to change next time.')) + '</p>' +
      lines +
      '</div>';
  }

  function buildJournalHtml(journal) {
    var j = journal || {};
    var title = _esc(j.tripName || _gt('print.journal.title', 'Trip Journal'));

    return [
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
      '<title>' + title + '</title>',
      '<style>' + _journalStyles() + '</style>',
      '<\/head><body>',
      '<div class="report">',
      '<div class="notice no-print">\u{1F4DD} This is a print preview. Use your browser menu or <b>Ctrl/Cmd+P</b> to <b>Save as PDF</b>.</div>',
      // THE PAGE ITSELF IS THE SHARED ONE (see `_journalPageBody`, cover
      // included): the trip PDF's journal page prints this same body, so the two
      // cannot state different days, a different cover or a different title.
      _journalPageBody(j),
      '</div><\/body><\/html>'
    ].join('');
  }

  /**
   * Open the print dialog for a full-journal report (browser Save-as-PDF).
   * Returns true if a print window opened successfully.
   */
  function openJournalPdf(journal) {
    try {
      if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
      var w = null;
      try { w = window.open('', '_blank', 'width=860,height=1100'); } catch (_) { w = null; }
      if (w) {
        _writeAndPrint(w, buildJournalHtml(journal));
        return true;
      }
      // Popup blocked → same-tab hidden iframe fallback (shared behavior).
      if (_printInHiddenIframe(buildJournalHtml(journal))) return true;
      // No window AND no iframe fallback — alert politely.
      if (typeof console !== 'undefined') console.warn('[print-export] Popup blocked; cannot open journal print report.');
      try {
        if (window.alert) window.alert('Your browser blocked the print window. Allow pop-ups for this site, then try exporting again.');
      } catch (_) {}
      return false;
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openJournalPdf failed:', e && e.message); } catch (_) {}
      return false;
    }
  }

  // Standalone gear-pack PDF (user request 2026-09): the gear pack widget's
  // own export, built by the SAME _gearPageBody renderer the trip pack uses.
  //
  // `opts.loadMap` (user request 2026-10) appends the Pack Load Map as its own
  // page — the gear summary answers what is in the bag, and the map answers WHERE
  // it goes, which is the second half of the same question. Accepts a payload or
  // `true` for "take it from the map's bridge" (see `_resolveLoadMap`).
  function buildGearPageHtml(gear, opts) {
    var body = _gearPageBody(gear, opts);
    var map = _resolveLoadMap(opts && opts.loadMap);
    return [
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
      '<title>Gear Pack</title>',
      '<style>' + _buildStyles() + (map ? '\n' + _safeSheet(map.css) : '') + '</style>',
      '<\/head><body>',
      '<div class="report">',
      '<div class="notice no-print">🎒 This is a print preview. Use your browser menu or <b>Ctrl/Cmd+P</b> to <b>Save as PDF</b>.</div>',
      '<div class="hero"><div class="hero-activity">🎒 Gear Pack</div><div class="meta">GEAR CHECKLIST</div><h1>Gear Pack</h1></div>',
      body || '<p>No gear packed to export yet.</p>',
      map ? _loadMapSectionHtml(map, true) : '',
      '<div class="report-footer"><span class="footer-brand">Trip Dialed</span> • Gear Pack Export</div>',
      '</div><\/body><\/html>'
    ].join('');
  }

  function openGearPdf(gear, opts) {
    try {
      if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
      var w = null;
      try { w = window.open('', '_blank', 'width=860,height=1100'); } catch (_) { w = null; }
      if (w) {
        _writeAndPrint(w, buildGearPageHtml(gear, opts));
        return true;
      }
      return _printInHiddenIframe(buildGearPageHtml(gear, opts));
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openGearPdf failed:', e && e.message); } catch (_) {}
      return false;
    }
  }

  // Standalone DEAD WEIGHT list (user request 2026-11): the Edit Pack modal's
  // Dead Weight footer used to print the Pack Load Map from a tab that lists the
  // items which earned nothing. The payload is the tab's own unused rows, so the
  // document is a list of what was carried and never used — not a second pack
  // list and not a map. `_gearPageBody` already owns the grouped table and its
  // "not used" tags; this builder only supplies the page around it.
  function buildDeadWeightPageHtml(payload) {
    var p = payload && typeof payload === 'object' ? payload : {};
    var rows = Array.isArray(p.rows) ? p.rows : [];
    var names = rows.map(function (row) { return String((row && row.name) || ''); });
    var title = _gt('print.pack.deadWeight', 'Dead Weight List');
    var body = rows.length ? _gearPageBody(rows, { deadWeight: { names: names } }) : '';
    return [
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
      '<title>' + _esc(title) + '</title>',
      '<style>' + _buildStyles() + '</style>',
      '<\/head><body>',
      '<div class="report">',
      '<div class="notice no-print">⚖️ This is a print preview. Use your browser menu or <b>Ctrl/Cmd+P</b> to <b>Save as PDF</b>.</div>',
      '<div class="hero"><div class="hero-activity">⚖️ ' + _esc(title) + '</div><div class="meta">' +
        _esc(_gt('print.pack.deadWeightSub', 'UNUSED GEAR')) + '</div><h1>' + _esc(title) + '</h1></div>',
      body || '<p>No unused gear to export.</p>',
      '<div class="report-footer"><span class="footer-brand">Trip Dialed</span> • ' + _esc(title) + '</div>',
      '</div><\/body><\/html>'
    ].join('');
  }

  function openDeadWeightPdf(payload) {
    var rows = payload && Array.isArray(payload.rows) ? payload.rows : [];
    if (!rows.length) return false;
    try {
      if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
      var html = buildDeadWeightPageHtml(payload);
      var w = null;
      try { w = window.open('', '_blank', 'width=860,height=1100'); } catch (_) { w = null; }
      if (w) {
        _writeAndPrint(w, html);
        return true;
      }
      return _printInHiddenIframe(html);
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openDeadWeightPdf failed:', e && e.message); } catch (_) {}
      return false;
    }
  }

  // Standalone TRIP SUMMARY (user request 2026-11): the Summary stage of the
  // gear checklist reports the pack, so its export is that report — not the
  // Pack Load Map the How to Pack stage prints. The payload is assembled from
  // the SAME `_packSummaryModel` the stage renders, and `_gearPageBody` owns the
  // grouped list, so the printed rows and the screen rows cannot disagree.
  function buildTripSummaryPageHtml(payload) {
    var p = payload && typeof payload === 'object' ? payload : {};
    var rows = Array.isArray(p.rows) ? p.rows : [];
    var title = String(p.tripName || '').trim() || _gt('print.tripSummary.title', 'Trip Summary');
    var prog = p.progress || {};
    var packed = Number(prog.packed) || 0;
    var total = Number(prog.total) || rows.length;
    var pct = total > 0 ? Math.round((packed / total) * 100) : 0;
    var progressText = total > 0
      ? _gt('print.tripSummary.progress', '{packed} of {total} Packed ({pct}%)')
        .replace('{packed}', String(packed))
        .replace('{total}', String(total))
        .replace('{pct}', String(pct))
      : _gt('print.tripSummary.empty', 'No packed gear to summarize.');
    var deadNames = Array.isArray(p.deadNames) ? p.deadNames : [];
    var body = rows.length ? _gearPageBody(rows, { deadWeight: { names: deadNames } }) : '';
    return [
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
      '<title>' + _esc(title) + '</title>',
      '<style>' + _buildStyles() + '</style>',
      '<\/head><body>',
      '<div class="report">',
      '<div class="notice no-print">🗂️ This is a print preview. Use your browser menu or <b>Ctrl/Cmd+P</b> to <b>Save as PDF</b>.</div>',
      '<div class="hero"><div class="hero-activity">🗂️ ' + _esc(_gt('print.tripSummary.title', 'Trip Summary')) + '</div>' +
        '<div class="meta">' + _esc(progressText) + '</div><h1>' + _esc(title) + '</h1></div>',
      body || '<p>' + _esc(_gt('print.tripSummary.empty', 'No packed gear to summarize.')) + '</p>',
      '<div class="report-footer"><span class="footer-brand">Trip Dialed</span> • ' + _esc(_gt('print.tripSummary.title', 'Trip Summary')) + '</div>',
      '</div><\/body><\/html>'
    ].join('');
  }

  function openTripSummaryPdf(payload) {
    var rows = payload && Array.isArray(payload.rows) ? payload.rows : [];
    if (!rows.length) return false;
    try {
      if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
      var html = buildTripSummaryPageHtml(payload);
      var w = null;
      try { w = window.open('', '_blank', 'width=860,height=1100'); } catch (_) { w = null; }
      if (w) {
        _writeAndPrint(w, html);
        return true;
      }
      return _printInHiddenIframe(html);
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openTripSummaryPdf failed:', e && e.message); } catch (_) {}
      return false;
    }
  }

  // Standalone pitch-guide PDF (user request 2026-09): the pitch widget's
  // own export, built by the SAME _pitchPageBody renderer the trip pack uses.
  function buildPitchPageHtml(pitch) {
    var body = _pitchPageBody(pitch);
    return [
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
      '<title>Pitch Guide</title>',
      '<style>' + _buildStyles() + '</style>',
      '<\/head><body>',
      '<div class="report">',
      '<div class="notice no-print">⛺ This is a print preview. Use your browser menu or <b>Ctrl/Cmd+P</b> to <b>Save as PDF</b>.</div>',
      '<div class="hero"><div class="hero-activity">⛺ Pitch Guide</div><div class="meta">CAMP COMFORT</div><h1>Pitch &amp; Camp Comfort</h1></div>',
      body || '<p>No pitch snapshot to export yet.</p>',
      '<div class="report-footer"><span class="footer-brand">Trip Dialed</span> • Pitch Guide Export</div>',
      '</div><\/body><\/html>'
    ].join('');
  }

  function openPitchPdf(pitch) {
    try {
      if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
      var w = null;
      try { w = window.open('', '_blank', 'width=860,height=1100'); } catch (_) { w = null; }
      if (w) {
        _writeAndPrint(w, buildPitchPageHtml(pitch));
        return true;
      }
      return _printInHiddenIframe(buildPitchPageHtml(pitch));
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openPitchPdf failed:', e && e.message); } catch (_) {}
      return false;
    }
  }

  // Standalone calendar print. The calendar panel owns its markup and its own
  // stylesheet (the "Calendar" document is built in CalendarPanel._printHtml);
  // this seam owns the mechanics every print surface shares — wait for the
  // opened document to settle before firing print() (firing early is the
  // blank-PDF cause) and fall back to the hidden iframe when the pop-up is
  // blocked. Returns true when the print dialog was reached.
  function openCalendarPdf(html) {
    try {
      if (typeof html !== 'string' || !html) return false;
      if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
      var w = null;
      try { w = window.open('', '_blank', 'width=1000,height=760'); } catch (_) { w = null; }
      if (w) {
        _writeAndPrint(w, html);
        return true;
      }
      return _printInHiddenIframe(html);
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openCalendarPdf failed:', e && e.message); } catch (_) {}
      return false;
    }
  }

  /**
   * Composed trip-summary export (user request 2026-09): ONE document with
   * the summary stats page followed by ONE page per plugin that was used
   * during the trip (journal / gear pack / pitch). Each page reuses the
   * SAME renderer as that plugin's standalone export, so every plugin keeps
   * a single source of truth for its PDF. pack = { journal?, gear?, hydration?,
   * pitch?, loadMap? } — `loadMap` is the Pack Load Map payload (or `true` to
   * take it from the map's bridge), `hydration` is the Hydration & Nutrition
   * payload (`{ scenario, meals }`), and each becomes a page of its own.
   * Returns true when a print window/iframe opened.
   */
  // ── Plugin pages: one document per plugin, composed into the trip ──────
  //
  // User request 2026-12-02: "make sure that each plugin (shown in the active
  // trip) has its own exportable to PDF method … and the trip can combine them
  // all when we export to PDF a trip". This is the seam that makes the second
  // half mechanical: a plugin registers ONE builder, the builder is what its own
  // export prints, and the combined trip pack prints the same builder's output
  // as a page. Nothing about a plugin's page lives in the composer.
  // ─────────────────────────────────────────────────────────────────────
  // 2026-12-05 — WHAT THE TRIP ITSELF KNOWS, in the trip's PDF: the route's
  // elevation profile and its turn-by-turn steps, the forecast hour by hour,
  // the sun/moon of every day the trip runs, and the notes the trip carries.
  // One builder per page, registered below like every other plugin page.
  // ─────────────────────────────────────────────────────────────────────

  /** Minutes since midnight → the clock label printed everywhere else. */
  function _clockMins(mins) {
    var v = Number(mins);
    if (!isFinite(v)) return '';
    v = ((Math.round(v) % 1440) + 1440) % 1440;
    var h = Math.floor(v / 60);
    var mm = v % 60;
    return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm;
  }

  /** The trip's own route record, when this payload carries one. */
  function _routeFor(mission) {
    var list = [_resolvedRouteRecord(mission),
      mission && mission.route,
      mission && mission.missionParams && mission.missionParams.route,
      mission];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || typeof r !== 'object') continue;
      if (r.routeFeature) return r;
      var wps = Array.isArray(r.waypoints) ? r.waypoints : [];
      for (var w = 0; w < wps.length; w++) {
        if (wps[w] && typeof wps[w].elev === 'number') return r;
      }
    }
    return null;
  }

  /** The first real coordinate pair the trip's stops carry. */
  function _skyCoords(m) {
    var wps = (m && Array.isArray(m.waypoints)) ? m.waypoints : [];
    for (var i = 0; i < wps.length; i++) {
      var w = wps[i] || {};
      var lat = Number(w.lat != null ? w.lat : w.latitude);
      var lon = Number(w.lon != null ? w.lon : (w.lng != null ? w.lng : w.longitude));
      if (isFinite(lat) && isFinite(lon)) return { lat: lat, lon: lon };
    }
    return null;
  }

  /** The days this trip runs: the start date + duration, else the forecast days. */
  function _tripDates(mission, m) {
    var out = [];
    var start = (m && m.startDate) ? new Date(m.startDate) : null;
    var days = (m && Number(m.durationDays) > 0) ? Math.round(Number(m.durationDays)) : 0;
    if (start && !isNaN(start.getTime()) && days > 0) {
      for (var i = 0; i < days && i < 31; i++) {
        var d = new Date(start.getTime());
        d.setDate(d.getDate() + i);
        out.push({ ms: d.getTime(), label: d.toDateString() });
      }
      return out;
    }
    var mp = (mission && mission.missionParams) || mission || {};
    var wx = mp.weather || (mission && mission.weather) || null;
    var list = (wx && Array.isArray(wx.days)) ? wx.days : [];
    for (var j = 0; j < list.length; j++) {
      var row = list[j] || {};
      var ms = row.date ? Date.parse(row.date) : (typeof row.ms === 'number' ? row.ms : NaN);
      if (!isFinite(ms)) continue;
      out.push({ ms: ms, label: row.label ? String(row.label) : new Date(ms).toDateString() });
    }
    return out;
  }

  /**
   * The route's elevation profile, drawn from the SAME extraction the widget
   * uses (`window.ElevationProfile`): the points are `routeFeature` z-values or
   * a GPX/KML import's waypoint elevations, and the gain/loss is that module's
   * sum — no second elevation reading exists. Nothing is fabricated: fewer than
   * two real points prints no block.
   */
  function _elevationBlockHtml(route) {
    var ep = (typeof window !== 'undefined') ? window.ElevationProfile : null;
    if (!route || !ep || typeof ep.extractPoints !== 'function') return '';
    var pts = [];
    try { pts = ep.extractPoints(route) || []; } catch (_) { pts = []; }
    if (!pts || pts.length < 2) return '';
    var minE = Infinity, maxE = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      var e = Number(pts[i] && pts[i].elev);
      if (!isFinite(e)) continue;
      if (e < minE) minE = e;
      if (e > maxE) maxE = e;
    }
    if (!isFinite(minE) || !isFinite(maxE)) return '';
    var ad = { ascent: 0, descent: 0 };
    try { ad = ep.computeAscentDescent(pts) || ad; } catch (_) { ad = { ascent: 0, descent: 0 }; }
    var W = 700, H = 130, pad = 8;
    var range = (maxE - minE) || 1;
    var line = '';
    for (var p = 0; p < pts.length; p++) {
      var px = pad + (p / (pts.length - 1)) * (W - 2 * pad);
      var py = (H - pad) - ((Number(pts[p].elev) - minE) / range) * (H - 2 * pad);
      line += (p === 0 ? 'M' : 'L') + px.toFixed(1) + ',' + py.toFixed(1);
    }
    var area = line + ' L' + (W - pad).toFixed(1) + ',' + (H - pad).toFixed(1)
      + ' L' + pad.toFixed(1) + ',' + (H - pad).toFixed(1) + ' Z';
    /* The chart is DECORATIVE: every number it draws (peak, low, gain, loss)
       prints as text in the stat cards under it, so a screen reader gets the
       same answer without a second description of a picture. */
    var chart = '<svg class="print-elev" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none"'
      + ' aria-hidden="true" focusable="false">'
      + '<path d="' + area + '" fill="#ecfeff"></path>'
      + '<path d="' + line + '" fill="none" stroke="#0891b2" stroke-width="2" stroke-linejoin="round"></path>'
      + '</svg>';
    var stats = '<div class="stat-row" style="margin:10px 0 0;">'
      + '<div class="stat-card"><span class="stat-ico">\u2191</span><div class="stat-info"><span class="stat-val">' + _esc(Math.round(Number(ad.ascent) || 0) + ' m') + '</span><span class="stat-lbl">Ascent</span></div></div>'
      + '<div class="stat-card"><span class="stat-ico">\u2193</span><div class="stat-info"><span class="stat-val">' + _esc(Math.round(Number(ad.descent) || 0) + ' m') + '</span><span class="stat-lbl">Descent</span></div></div>'
      + '<div class="stat-card"><span class="stat-ico">\u25B2</span><div class="stat-info"><span class="stat-val">' + _esc(Math.round(maxE) + ' m') + '</span><span class="stat-lbl">Peak</span></div></div>'
      + '<div class="stat-card"><span class="stat-ico">\u25BC</span><div class="stat-info"><span class="stat-val">' + _esc(Math.round(minE) + ' m') + '</span><span class="stat-lbl">Low</span></div></div>'
      + '</div>';
    return '<div class="section-head" style="margin-top:14px;"><h2>' + _esc(_gt('print.route.elevation', 'Elevation profile')) + '</h2></div>'
      + '<div class="print-elev-wrap">' + chart + '</div>' + stats;
  }

  /**
   * The route's turn-by-turn steps. Rendered by the ONE step-list renderer
   * (`js/route-ui-helpers.mjs` → `routeStepsHtml`), so the printed directions
   * are the sheet's directions; this module only supplies print styling.
   */
  function _directionsHtml(route) {
    if (!route) return '';
    var api = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (!api || typeof api.routeStepsHtml !== 'function') return '';
    var list = '';
    try { list = api.routeStepsHtml(route, {}) || ''; } catch (_) { list = ''; }
    if (!list) return '';
    return '<div class="section-head" style="margin-top:14px;"><h2>' + _esc(_gt('print.route.directions', 'Step-by-step directions')) + '</h2></div>'
      + '<div class="print-steps">' + list + '</div>';
  }

  /** The forecast hour by hour — the weather timeline's own rows. */
  function _weatherHoursHtml(m) {
    var wx = (m && m.weather) || {};
    var hours = Array.isArray(wx.hours) ? wx.hours : [];
    var dayRows = Array.isArray(wx.days) ? wx.days : [];
    if (!hours.length && dayRows.length) {
      var merged = [];
      for (var d = 0; d < dayRows.length; d++) {
        var hs = (dayRows[d] && Array.isArray(dayRows[d].hours)) ? dayRows[d].hours : [];
        for (var k = 0; k < hs.length; k++) merged.push(hs[k]);
      }
      hours = merged;
    }
    if (!hours.length) return '';
    var rows = '';
    var shown = 0;
    for (var i = 0; i < hours.length && shown < 48; i++) {
      var h = hours[i] || {};
      var clock = h.h != null ? String(h.h) : (h.hour != null ? String(h.hour) : '');
      if (clock && clock.indexOf(':') === -1) clock = _clockMins(Number(clock) * 60) || clock;
      var bits = [];
      if (h.t != null) bits.push(_esc(String(h.t)) + (String(h.t).indexOf('\u00b0') > -1 ? '' : '\u00b0C'));
      if (h.r != null) bits.push(_esc(String(h.r)) + '% rain');
      if (h.g != null) bits.push(_esc(String(h.g)) + ' km/h');
      if (!bits.length) continue;
      shown++;
      rows += '<tr><td class="gear-cell">' + _esc(clock) + '</td><td class="gear-wt">' + bits.join(' \u00b7 ') + '</td></tr>';
    }
    if (!rows) return '';
    return '<div class="section-head" style="margin-top:14px;"><h2>' + _esc(_gt('print.weather.hours', 'Hour by hour')) + '</h2></div>'
      + '<div class="gear-wrap"><table class="gear"><tbody>' + rows + '</tbody></table></div>';
  }

  /**
   * The sky the trip runs under: per day, sunrise/sunset (the trip's own
   * coordinates through `window.TripTimeAdvisor`, the same call the skyline
   * widget makes) and the moon's phase, rise and set (`window.LunarUtils`, the
   * same module the lunar widget reads). Missing data prints nothing for that
   * cell rather than a plausible-looking guess.
   */
  function _skyPageBody(mission) {
    var m = _resolve(mission);
    var L = (typeof window !== 'undefined') ? window.LunarUtils : null;
    var adv = (typeof window !== 'undefined') ? window.TripTimeAdvisor : null;
    var dates = _tripDates(mission, m);
    if (!dates.length) return '';
    var coords = _skyCoords(m);
    var rows = '';
    for (var i = 0; i < dates.length; i++) {
      var d = dates[i] || {};
      var sun = '';
      if (coords && adv && typeof adv.sunTimesFor === 'function') {
        try {
          var st = adv.sunTimesFor(coords.lat, coords.lon, new Date(d.ms)) || {};
          if (st.polarDay) sun = 'Polar day \u2014 no sunset';
          else if (st.polarNight) sun = 'Polar night \u2014 no sunrise';
          else if (st.sunrise != null && st.sunset != null) {
            sun = '\u2191 ' + _clockMins(st.sunrise) + ' \u00b7 \u2193 ' + _clockMins(st.sunset);
          }
        } catch (_) { sun = ''; }
      }
      var moon = '';
      if (L && typeof L.lunarFrac === 'function') {
        try {
          var frac = L.lunarFrac(d.ms);
          var glyph = (typeof L.lunarGlyph === 'function') ? String(L.lunarGlyph(frac) || '') : '';
          var name = (typeof L.lunarPhaseName === 'function') ? String(L.lunarPhaseName(frac) || '') : '';
          var illum = (typeof L.lunarIllum === 'function') ? L.lunarIllum(frac) : null;
          moon = (glyph ? glyph + ' ' : '') + name;
          if (illum != null && isFinite(Number(illum))) moon += ' \u00b7 ' + Math.round(Number(illum)) + '% lit';
          if (coords && typeof L.lunarRiseSetForDate === 'function') {
            var rs = L.lunarRiseSetForDate(d.ms, { longitude: coords.lon }) || {};
            var bits = [];
            if (rs.moonrise) bits.push('\u2191 ' + rs.moonrise);
            if (rs.moonset) bits.push('\u2193 ' + rs.moonset);
            if (bits.length) moon += ' \u00b7 ' + bits.join(' \u00b7 ');
          }
        } catch (_) { moon = ''; }
      }
      if (!sun && !moon) continue;
      rows += '<tr><td class="gear-cell"><strong>' + _esc(String(d.label || '')) + '</strong></td>'
        + '<td class="gear-cell">' + _esc(sun || '\u2014') + '</td>'
        + '<td class="gear-cell">' + _esc(moon || '\u2014') + '</td></tr>';
    }
    if (!rows) return '';
    return '<table class="gear"><thead><tr><th>Day</th><th>Sun</th><th>Moon</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  /**
   * The notes page: what the trip's own notes say (the designer's notes field /
   * the trip description) and the notebook entries the caller handed over from
   * `td_notes`. Both are the user's own text, so every line is escaped.
   */
  function _notesPageBody(payload) {
    var p = payload || {};
    var trip = String(p.trip || '').trim();
    var list = Array.isArray(p.notes) ? p.notes : [];
    if (!trip && !list.length) return '';
    var html = '';
    if (trip) {
      html += '<div class="narr"><h3>' + _esc(_gt('print.notes.trip', 'Trip notes')) + '</h3><p>' + _esc(trip) + '</p></div>';
    }
    var cards = '';
    for (var i = 0; i < list.length; i++) {
      var n = list[i] || {};
      var text = String(n.text || n.note || '').trim();
      if (!text) continue;
      var when = '';
      var t = n.createdAt ? Date.parse(n.createdAt) : NaN;
      if (isFinite(t)) { try { when = new Date(t).toLocaleDateString(); } catch (_) { when = ''; } }
      cards += '<div class="note-card">'
        + (n.emoji ? '<span class="note-ico">' + _esc(String(n.emoji)) + '</span> ' : '')
        + '<span class="note-text">' + _esc(text) + '</span>'
        + (when ? ' <span class="note-when">' + _esc(when) + '</span>' : '')
        + '</div>';
    }
    if (cards) html += '<div class="note-list">' + cards + '</div>';
    return html;
  }

  var _pluginPages = [];

  /**
   * Register a plugin's printable page.
   *
   * spec = { id, title, build(mission) → { title?, html, css? } | null, order? }
   * `build` returns null when the trip has nothing for this plugin (no days, no
   * route) — the composer then omits the page instead of printing an empty one.
   * Re-registering an id REPLACES it, so a module that hot-swaps its builder
   * cannot leave two pages claiming the same plugin.
   */
  function registerPluginPage(spec) {
    if (!spec || typeof spec.id !== 'string' || !spec.id || typeof spec.build !== 'function') return false;
    var entry = {
      id: spec.id,
      title: spec.title || '',
      build: spec.build,
      order: (typeof spec.order === 'number') ? spec.order : 100
    };
    for (var i = 0; i < _pluginPages.length; i++) {
      if (_pluginPages[i].id === entry.id) { _pluginPages[i] = entry; return true; }
    }
    _pluginPages.push(entry);
    _pluginPages.sort(function (a, b) { return a.order - b.order; });
    return true;
  }

  /** The pages registered today, in composition order (ids only — no HTML). */
  function registeredPluginPages() {
    var out = [];
    for (var i = 0; i < _pluginPages.length; i++) out.push(_pluginPages[i].id);
    return out;
  }

  /** Ask every registered plugin whether the trip gives it a page. */
  function pluginPagePayloads(mission, ctx) {
    var out = [];
    for (var i = 0; i < _pluginPages.length; i++) {
      var p = _pluginPages[i];
      var body = null;
      try { body = p.build(mission, ctx || {}); } catch (_) { body = null; }
      if (body && body.html) {
        out.push({ id: p.id, title: body.title || p.title || p.id, html: body.html, css: body.css });
      }
    }
    return out;
  }

  /** The document one plugin's own export prints. */
  function buildPluginPageDocument(page) {
    var p = page || {};
    var title = _esc(String(p.title || 'Trip page'));
    var sheet = _safeSheet(p.css);
    return [
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
      '<title>' + title + '</title>',
      '<style>' + _buildStyles() + (sheet ? '\n' + sheet : '') + '</style>',
      '<\/head><body>',
      '<div class="report">',
      '<div class="notice no-print">🖨️ This is a print preview. Use your browser menu or <b>Ctrl/Cmd+P</b> to <b>Save as PDF</b>.</div>',
      '<div class="hero"><div class="hero-activity">Trip Dialed</div><h1>' + title + '</h1></div>',
      '<div class="section">' + String(p.html || '') + '</div>',
      '<div class="report-footer"><span class="footer-brand">Trip Dialed</span> • ' + title + '</div>',
      '</div><\/body><\/html>'
    ].join('');
  }

  function openPluginPagePdf(page) {
    if (!page || !page.html) return false;
    try {
      if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
      var html = buildPluginPageDocument(page);
      var w = null;
      try { w = window.open('', '_blank', 'width=860,height=1100'); } catch (_) { w = null; }
      if (w) { _writeAndPrint(w, html); return true; }
      return _printInHiddenIframe(html);
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openPluginPagePdf failed:', e && e.message); } catch (_) {}
      return false;
    }
  }

  /* The WEATHER plugin's own page: the days the trip is packed for. Registered
     here because the payload is the trip's own `weather` — no widget has to be
     mounted for a trip to print its forecast. */
  registerPluginPage({
    id: 'weather',
    title: _gt('print.pack.weather', 'Forecast'),
    order: 20,
    build: function (mission) {
      var m = _resolve(mission);
      var html = _weatherForecastHtml(m);
      /* …and the hour-by-hour rows the weather TIMELINE draws (user request
         2026-12-05: the timeline and the forecast should both be exportable).
         A payload with no hours prints no block, so this cannot invent one. */
      var hoursHtml = _weatherHoursHtml(m);
      /* A page needs a DAY or an HOUR to exist: a trip whose forecast never
         arrived prints no empty shell, and its current reading stays where it
         always was — the summary's Conditions row. */
      if (!html && !hoursHtml) return null;
      /* THE CURRENT READING OPENS THE PAGE when it does exist. The summary stands
         down whenever a Conditions page is composed, so without this the pack
         printed the days and dropped the one number that answers "what is it
         doing now?" — a de-duplication must not cost content. */
      var nowHtml = _weatherRow(m);
      var body = (nowHtml || '') + html + hoursHtml;
      return { title: _gt('print.pack.weather', 'Forecast'), html: body };
    }
  });

  /** The weather plugin's own export — the same page the trip pack composes. */
  function openWeatherPdf(mission) {
    var pages = pluginPagePayloads(mission);
    for (var i = 0; i < pages.length; i++) {
      if (pages[i].id === 'weather') return openPluginPagePdf(pages[i]);
    }
    return false;
  }

  /* The ROUTE plugin's page: the stops the trip actually passes, plus the saved
     places the shared proximity rule counts for them (user request 2026-12-02:
     each plugin prints its own page, and the trip composes them). Null when the
     trip has no route, so a place-less trip prints no empty map page. */
  registerPluginPage({
    id: 'route',
    title: _gt('print.pack.route', 'Route'),
    order: 40,
    build: function (mission, ctx) {
      var m = _resolve(mission);
      var mapDataUrl = (ctx && typeof ctx.mapDataUrl === 'string') ? ctx.mapDataUrl : '';
      var mapHtml = /^data:image\/png;base64,/.test(mapDataUrl)
        ? '<div class="print-map"><img src="' + mapDataUrl + '" alt="' + _esc(_gt('print.map.alt', 'Route area map')) + '" /></div>'
        : '';
      var stops = _renderWaypoints(m.waypoints);
      /* A trip with a ROUTE but no named stops still has a profile and steps to
         print, so the page is not dropped before those are asked for. */
      var routeRec = null;
      try { routeRec = _routeFor(mission); } catch (_) { routeRec = null; }
      if (!stops && !routeRec && !mapHtml) return null;
      // The saved places the SHARED proximity rule counts for this route — the
      // same rule the map's Near-route pill filters by, so the page cannot list
      // a place the app calls far away nor omit one it calls near. The heading
      // and its count travel with the page (they used to be the summary's).
      var near = _nearbyRoutePois(_routePointsForPois(m.waypoints));
      var poiHtml = '';
      if (near.length) {
        poiHtml = '<div class="section-head"><h2>' + _esc(_gt('print.route.pois', 'Points of interest')) + '</h2>'
          + '<span class="sec-count">' + near.length + ' ' + _esc(_gt('print.route.nearby', 'near the route')) + '</span></div>'
          + _renderNearbyPois(_routePointsForPois(m.waypoints));
      }
      /* The route's SHAPE and its INSTRUCTIONS, on the page that names its
         stops (user request 2026-12-05: the trip PDF should carry the route,
         the map, step-by-step directions, waypoints and the elevation
         profile). Both read the trip's own route record and both print nothing
         when that record has no profile / no calculated steps. */
      var elevHtml = routeRec ? _elevationBlockHtml(routeRec) : '';
      var dirsHtml = routeRec ? _directionsHtml(routeRec) : '';
      return { id: 'route', title: _gt('print.pack.route', 'Route'), html: mapHtml + (stops || '') + elevHtml + dirsHtml + poiHtml };
    }
  });

  /* The SCORE plugin's page: the dialled trip score with its deductions, and the
     advisories the same conditions raised. They answer one question (how did
     this trip grade), so they are one page rather than two summaries. */
  registerPluginPage({
    id: 'score',
    title: _gt('print.pack.score', 'Trip Score'),
    order: 30,
    build: function (mission) {
      var m = _resolve(mission);
      var score = _renderScoreBreakdown(m);
      var advisories = _renderAdvisories(m.advisories);
      if (!score && !advisories) return null;
      var adv = advisories
        ? '<div class="section-head"><h2>' + _esc(_gt('print.score.advisories', 'Advisories')) + '</h2></div>' + advisories
        : '';
      return { id: 'score', title: _gt('print.pack.score', 'Trip Score'), html: (score || '') + adv };
    }
  });

  /* The SKY the trip runs under: the skyline widget's sun events and the lunar
     widget's phase, per day, from the same two modules those widgets read
     (user request 2026-12-05: the lunar phase and skyline widgets should be
     exportable too). Registered after the forecast and before the score: it is
     a condition of the trip, not a verdict on it. */
  registerPluginPage({
    id: 'sky',
    title: _gt('print.pack.sky', 'Sun & moon'),
    order: 25,
    build: function (mission) {
      var html = _skyPageBody(mission);
      return html ? { id: 'sky', title: _gt('print.pack.sky', 'Sun & moon'), html: html } : null;
    }
  });

  /* The trip's NOTES page, for every caller that prints a report directly. The
     trip pack hands a richer payload (the notebook too) and skips this one. */
  registerPluginPage({
    id: 'notes',
    title: _gt('print.pack.notes', 'Notes'),
    order: 90,
    build: function (mission) {
      var m = _resolve(mission);
      var html = _notesPageBody({ trip: (mission && (mission.notes || mission.desc)) || m.desc || '' });
      return html ? { id: 'notes', title: _gt('print.pack.notes', 'Notes'), html: html } : null;
    }
  });

  function openTripPackPdf(mission, pack) {
    pack = pack || {};
    /* THE SECTIONS ARE COMPOSED INSIDE THE REPORT, after the map has been
       rasterised: the route page prints that image on its own sheet, and the
       image does not exist until Leaflet has drawn it (user request 2026-12-05:
       "move map to route page as well"). Every page also carries an id, so the
       summary can tell which plugin already has a sheet of its own. */
    var compose = function (ctx) {
    try {
      var pluginSections = [];
      if (pack.journal && Array.isArray(pack.journal.days) && pack.journal.days.length) {
        var dayBlocks = _journalDayBlocksHtml(pack.journal.days);
        if (dayBlocks) {
          /* THE SAME PAGE THE JOURNAL WIDGET'S OWN "Export journal" PRINTS,
             sheet included (user request 2026-12-05: "we need 1 source of truth
             regarding this"). It used to be a second, thinner page: a caller-
             built heading, no cover, no description, no tags — and only the
             trip report's stylesheet, so the violet day cards, the note blocks
             and the write-in pages' page breaks were all missing. Both
             documents now print `_journalPageBody` with `JOURNAL_PAGE_CSS`, and
             the section carries no heading of its own because the page opens
             with the journal's cover. */
          pluginSections.push({
            id: 'journal',
            title: '',
            html: _journalPageBody(pack.journal),
            css: JOURNAL_PAGE_CSS
          });
        }
      }
      var gearBody = _gearPageBody(pack.gear);
      if (gearBody) pluginSections.push({ id: 'gear', title: _gt('print.pack.gear', 'Gear Pack'), html: gearBody });
      /* WHAT THE PACK IS FOR, beside WHAT IT WEIGHS: the food and water the trip
         has to carry. The payload is the planner's own answer (see
         `_hydrationPageBody`), so this page cannot disagree with the panel. */
      /* The FOOD & WATER sheet when the caller handed one over (the hydration
         panel's own payload): it carries the recipes, the packed state, the
         shopping split and — on its own page below — every logged day, where
         `_hydrationPageBody` states totals only. ONE renderer for the panel's
         print and this PDF, so a page cannot be richer than the other. */
      var mealsBody = _tripMealsBody(pack.meals);
      if (mealsBody) pluginSections.push({ id: 'hydration', title: _gt('print.pack.hydration', 'Hydration & Nutrition'), html: mealsBody });
      else {
        var hydrationBody = _hydrationPageBody(pack.hydration);
        if (hydrationBody) pluginSections.push({ id: 'hydration', title: _gt('print.pack.hydration', 'Hydration & Nutrition'), html: hydrationBody });
      }
      var logBody = _tripLogBody(pack.meals);
      if (logBody) pluginSections.push({ id: 'log', title: _gt('panel.hydrationNutrition.reportLog', 'Consumption log'), html: logBody });
      /* The Pitch page prints the trip's OWN camp/leave rows when the payload
         carries no snapshot, so a trip the plugin advised is never silent about
         it (user report 2026-12-05: "Pitch plugin doesn't seem to export
         anything"). Plugin-off, or no rows and no snapshot → no page. */
      var pitchRows = [];
      try {
        var pitchOn = true;
        try {
          if (typeof window !== 'undefined' && typeof window.atIsPluginEnabled === 'function') {
            pitchOn = !!window.atIsPluginEnabled('pitch');
          }
        } catch (_) { pitchOn = true; }
        if (pitchOn) {
          pitchRows = _deriveTimelineRows(mission).filter(function (r) { return r && r.cat === 'pitch'; });
        }
      } catch (_) { pitchRows = []; }
      var pitchBody = (pack.pitch || pitchRows.length)
        ? _pitchPageBody(pack.pitch, { nights: _pitchNightsFromRows(pitchRows) })
        : '';
      if (pitchBody) pluginSections.push({ id: 'pitch', title: _gt('print.pack.pitch', 'Campsite Pitch Guide'), html: pitchBody });
      /* …and the sheet the camper works from: the camp setup / break-camp steps
         with their ticks (user request 2026-12-05: "we need to even export the
         camp checklists"). Data only — the store's answer, formatted here. */
      var campBody = _campChecklistBody(pack.campChecklists);
      if (campBody) pluginSections.push({ id: 'camp', title: _gt('print.pack.campChecklists', 'Camp checklists'), html: campBody });
      /* WHERE THE USER'S OWN WORDS GO: the trip's notes and the notebook the
         caller read from `td_notes` (user request 2026-12-05: "and my notes").
         Placed after every page the app derived and before the wrap-up pages, so
         the printed log ends with what the user wrote. */
      var notesBody = _notesPageBody(pack.notes);
      if (notesBody) pluginSections.push({ id: 'notes', title: _gt('print.pack.notes', 'Notes'), html: notesBody });
      /* WHERE THE GEAR GOES, after the gear page that lists WHAT it is: the two
         are the same question and the map is the half a table cannot answer. Its
         own sheet travels with the section (see `buildReportHtml`), so the page
         is laid out by the map's stylesheet rather than by an approximation. */
      if (pack.loadMap) {
        var mapPayload = _resolveLoadMap(pack.loadMap);
        if (mapPayload) {
          pluginSections.push({
            id: 'loadmap',
            title: _gt('print.loadmap.title', 'Pack Load Map'),
            html: _loadMapSectionHtml(mapPayload, false),
            css: mapPayload.css
          });
        }
      }
      /* AFTER THE TRIP, the kit still has to be looked after — and the steps are
         the same ones the wrap hub's Gear care card lists (the rules live in
         js/gear-care.mjs, which this module only asks). LAST, after every page
         that describes the trip and after the map: it is the only section that is
         about what happens once you are home, so it belongs at the end of the
         document (user request: "the Gear care section should be last"). */
      var careBody = _carePageBody(pack.care);
      if (careBody) pluginSections.push({ id: 'care', title: _gt('print.pack.care', 'Gear Care'), html: careBody });
      /* …and every OTHER plugin that has something to say about this trip, in
         the registry's order. A plugin the caller already embedded (journal,
         gear, pitch, hydration, meals, load map, care) is skipped by id, so a
         page cannot appear twice. */
      var covered = {
        journal: !!pack.journal, gear: !!pack.gear, pitch: !!(pack.pitch || pitchBody),
        hydration: !!(pack.meals || pack.hydration), loadMap: !!pack.loadMap, care: !!pack.care,
        notes: !!notesBody
      };
      var extraPages = pluginPagePayloads(mission, ctx);
      for (var ep = 0; ep < extraPages.length; ep++) {
        var page = extraPages[ep];
        if (covered[page.id] || covered[page.id + 'Page']) continue;
        // THE ID TRAVELS WITH THE PAGE. `buildReportHtml` reads these ids to
        // decide what the SUMMARY may still print: without them every plugin page
        // looked absent, so the route page printed the area map and the summary
        // printed "Route Area Map" right after it, and the Conditions page did
        // the same with the weather row (user report 2026-12-05: "we are
        // exporting the route area map and ROUTE … it feels duplicated").
        pluginSections.push({ id: page.id, title: page.title, html: page.html, css: page.css });
      }
      return pluginSections;
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openTripPackPdf failed:', e && e.message); } catch (_) {}
      return [];
    }
    };
    return openTripReport(mission, compose);
  }

  /**
   * ONE Travel Helper card as a printable page (user request 2026-10-17: "export
   * to PDF" on any tip or emergency card). The panel builds the payload — title,
   * summary, category, the steps in the reader's locale — and this renders it
   * with the same report chrome every other export uses, so a printed card looks
   * like the rest of the app's paperwork.
   *
   * Every field is escaped here: the payload is display data, and a step is not
   * allowed to inject markup into a document that is later printed. `steps` is
   * bounded to the strings the caller sends (the panel sends the record's own
   * step list); no HTML is accepted from the caller.
   */
  var ADVICE_PAGE_CSS = [
    '.advice-summary{font-size:13px;line-height:1.55;color:#334155;margin:0 0 14px}',
    '.advice-steps{margin:0 0 8px;padding-left:20px}',
    '.advice-steps li{font-size:13px;line-height:1.55;color:#0f172a;margin:0 0 8px}',
    '.advice-note{font-size:11px;color:#64748b;margin:0}'
  ].join('');

  function buildAdvicePageHtml(card) {
    card = card || {};
    var title = _esc(String(card.title || ''));
    var summary = card.summary
      ? '<p class="advice-summary">' + _esc(String(card.summary)) + '</p>'
      : '';
    var meta = [];
    if (card.category) meta.push(String(card.category).toUpperCase());
    if (card.urgent) meta.push('EMERGENCY');
    var steps = Array.isArray(card.steps) ? card.steps : [];
    var list = '';
    if (steps.length) {
      list = '<ol class="advice-steps">';
      for (var i = 0; i < steps.length; i++) list += '<li>' + _esc(String(steps[i])) + '</li>';
      list += '</ol>';
    }
    return [
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
      '<title>' + title + '</title>',
      '<style>' + _buildStyles() + ADVICE_PAGE_CSS + '</style>',
      '<\/head><body>',
      '<div class="report">',
      '<div class="notice no-print">🩺 This is a print preview. Use your browser menu or <b>Ctrl/Cmd+P</b> to <b>Save as PDF</b>.</div>',
      '<div class="hero"><div class="hero-activity">🩺 Travel Helper</div>',
      '<div class="meta">' + _esc(meta.join(' \u00b7 ')) + '</div>',
      '<h1>' + title + '</h1></div>',
      summary,
      list,
      '<p class="advice-note">Printed from Travel Helper.</p>',
      '<div class="report-footer"><span class="footer-brand">Trip Dialed</span> • Travel Helper</div>',
      '</div><\/body><\/html>'
    ].join('');
  }

  function openAdvicePdf(card) {
    try {
      var html = buildAdvicePageHtml(card);
      if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
      var w = null;
      try { w = window.open('', '_blank', 'width=860,height=1100'); } catch (_) { w = null; }
      if (w) {
        _writeAndPrint(w, html);
        return true;
      }
      return _printInHiddenIframe(html);
    } catch (e) {
      try { if (typeof console !== 'undefined') console.error('[print-export] openAdvicePdf failed:', e && e.message); } catch (_) {}
      return false;
    }
  }

  var PrintExport = {
    openTripReport: openTripReport,
    buildAdvicePageHtml: buildAdvicePageHtml,
    openAdvicePdf: openAdvicePdf,
    buildReportHtml: buildReportHtml,
    openJournalPdf: openJournalPdf,
    buildJournalHtml: buildJournalHtml,
    buildGearPageHtml: buildGearPageHtml,
    openGearPdf: openGearPdf,
    buildDeadWeightPageHtml: buildDeadWeightPageHtml,
    openDeadWeightPdf: openDeadWeightPdf,
    buildTripSummaryPageHtml: buildTripSummaryPageHtml,
    openTripSummaryPdf: openTripSummaryPdf,
    buildLoadMapPageHtml: buildLoadMapPageHtml,
    openLoadMapPdf: openLoadMapPdf,
    buildPitchPageHtml: buildPitchPageHtml,
    openPitchPdf: openPitchPdf,
    openCalendarPdf: openCalendarPdf,
    openTripPackPdf: openTripPackPdf,
    // Per-plugin export: register a page, print it alone, or let the trip pack
    // compose it (user request 2026-12-02: "each plugin (shown in the active
    // trip) has its own exportable to PDF method … and the trip can combine
    // them all").
    registerPluginPage: registerPluginPage,
    registeredPluginPages: registeredPluginPages,
    pluginPagePayloads: pluginPagePayloads,
    openPluginPagePdf: openPluginPagePdf,
    openWeatherPdf: openWeatherPdf,
    /* The trip's food & water sheet: the ONE renderer behind the hydration
       panel's print and the composed trip PDF's nutrition + consumption pages. */
    buildTripMealsPageHtml: buildTripMealsPageHtml,
    openTripMealsReport: openTripMealsReport,
    /* Exposed like `buildPitchPageHtml` so the page can be rendered (and
       tested) without opening a print window. */
    buildCarePageHtml: _carePageBody
  };

  if (typeof window !== 'undefined') {
    window.PrintExport = PrintExport;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PrintExport;
  }
})();