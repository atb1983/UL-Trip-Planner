/**
 * BriefingPanel.mjs — inspector-slote panel for the 📋 Briefing rail tab.
 * ======================================================================
 *
 * Shows a comprehensive trip briefing in the right inspector slot:
 *   1. Route Map       — origin → destination with distance/duration
 *   2. Sun             — sunrise/sunset for trip start date
 *   3. Conditions Preview — the full reusable component (window bridge),
 *      mounted in place of a data-conditions-preview slot marker
 *   4. Lunar & Celestial— moon phase & illumination, best stargazing night
 *   5. Quick Risks     — severity-badged advisories (HIGH/MED/LOW)
 *
 * Has an overview → detail drill-down pattern (detail view replaces
 * overview when a section is tapped, back button returns to overview).
 *
 * Reads trip draft from localStorage (td_shell_designer_draft) and
 * enriches with live weather + lunar data when available.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Panel contract: { mount(slotEl, props), unmount(), refresh() }
 */

var BRIEFING_PANEL_ID = 'briefing';

// ── Helpers ──────────────────────────────────────────────────────────────

// HTML-text escape for user-controlled values crossing into innerHTML
// (the recommended-times row escapes depart/camp strings — a draft
// date/time can carry arbitrary text).
function _brEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── i18n seam ───────────────────────────────────────────────────────────
// The panel is a legacy include boundary with no _t/globalT usage of its own,
// so its pre-bridge companion fallback rendered English for `es` users even
// though the canonical component it stands in for is localized (audit
// 2026-09). Resolve the same flat keys the component uses, in the same order
// (globalT → window.i18nDict → English fallback), so both renderers agree.
function _brLocale() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var s = window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    }
  } catch (_) {}
  return 'en';
}

function _brT(key, fallback, vars) {
  var out = (fallback != null) ? fallback : key;
  try {
    if (typeof window !== 'undefined') {
      var resolved = false;
      if (typeof window.globalT === 'function') {
        var g = window.globalT(key);
        if (typeof g === 'string' && g && g !== key) { out = g; resolved = true; }
      }
      if (!resolved && window.i18nDict && window.i18nDict[key]) {
        var entry = window.i18nDict[key];
        if (entry && typeof entry === 'object') out = (entry[_brLocale()] || entry.en) || out;
        else if (typeof entry === 'string') out = entry;
      }
    }
  } catch (_) {}
  if (vars && typeof out === 'string') {
    for (var vk in vars) {
      if (vars.hasOwnProperty(vk)) out = out.split('{' + vk + '}').join(String(vars[vk]));
    }
  }
  return out;
}

function _brReadDraft() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem('td_shell_designer_draft');
    if (!raw) return null;
    var d = JSON.parse(raw);
    if (d && typeof d === 'object' && d.origin) return d;
  } catch (_) {}
  return null;
}

/**
 * Extract coordinates for the briefing, prioritising:
 *   1. Trip draft originLat / originLon (explicit fields)
 *   2. Trip draft origin parsed as "lat, lon" string
 *   3. Home location from localStorage (fallback)
 */
function _brReadCoords() {
  // Try trip draft's explicit lat/lon fields first.
  var draft = _brReadDraft();
  if (draft) {
    if (typeof draft.originLat === 'number' && typeof draft.originLon === 'number') {
      return { lat: draft.originLat, lon: draft.originLon };
    }
    // Try parsing origin as "lat, lon" string.
    if (typeof draft.origin === 'string') {
      var m = draft.origin.match(/^(-?\d{1,2}\.?\d*)\s*[,;\s]\s*(-?\d{1,3}\.?\d*)$/);
      if (m) {
        var lat = parseFloat(m[1]);
        var lon = parseFloat(m[2]);
        if (!isNaN(lat) && !isNaN(lon)) return { lat: lat, lon: lon };
      }
    }
  }
  // Fall back to home coordinates.
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('user_location_coords');
    if (!raw) return null;
    var c = JSON.parse(raw);
    if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return c;
  } catch (_) {}
  return null;
}

// Format trip duration — delegate to the canonical tdFormatDuration (sub-24h
// durations render as hours, e.g. 0.1 days → "2h"). Self-contained fallback
// mirrors it so the panel works before the designer bridge loads (same
// pattern as _brFormatLocation / tdFormatLocation).
function _brFormatDuration(days) {
  if (typeof window !== 'undefined' && typeof window.tdFormatDuration === 'function') {
    return window.tdFormatDuration(days);
  }
  if (typeof days !== 'number' || days <= 0) return '';
  if (days < 1) return Math.round(days * 24) + 'h';
  return days + 'd';
}

function _brFormatLocation(value, fallback) {
  if (typeof window !== 'undefined' && typeof window.tdFormatLocation === 'function') {
    return window.tdFormatLocation(value, fallback);
  }
  if (!value) return fallback || '';
  var s = String(value).trim();
  if (!s) return fallback || '';
  var coordMatch = s.match(/^(-?\d{1,2}\.?\d*)\s*,\s*(-?\d{1,3}\.?\d*)\s*$/);
  if (coordMatch) {
    var lat = parseFloat(coordMatch[1]);
    var lon = parseFloat(coordMatch[2]);
    if (!isNaN(lat) && !isNaN(lon)) return lat.toFixed(2) + ', ' + lon.toFixed(2);
  }
  return s;
}

// Simple haversine for distance display — delegates to RouteUiHelpers.
function _brHaversineKm(lat1, lon1, lat2, lon2) {
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function') {
      return window.RouteUiHelpers.haversineKm(lat1, lon1, lat2, lon2);
    }
  } catch (_) {}
  var R = 6371;
  var toRad = function (deg) { return deg * Math.PI / 180; };
  var dLat = toRad(lat2 - lat1);
  var dLon = toRad(lon2 - lon1);
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
          Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Route distance through the canonical Units formatter (same rendering as the
// panels / preview card), with a metric fallback for early boot / tests.
function _brFormatDistKm(km) {
  if (typeof km !== 'number' || !isFinite(km) || km <= 0) return '';
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.fmtRouteDist === 'function') {
      return window.RouteUiHelpers.fmtRouteDist(km);
    }
  } catch (_) { /* bridge absent — metric fallback below */ }
  return (km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1) + ' km');
}

// The Route Map card's distance/duration summary, read from the SAME sources
// every other route surface uses: an applied saved route's canonical stats
// (RouteUiHelpers.computeRouteStats), else the trip's own chain
// (RouteUiHelpers.orderedTripPoints + the shared haversine). Route durations
// are SECONDS. Unknown values stay null — never fabricated.
function _brRouteSummary(draft) {
  var out = { distKm: null, durationSec: null };
  try {
    if (typeof window === 'undefined' || !window.RouteUiHelpers) return out;
    var RU = window.RouteUiHelpers;
    if (draft && draft.routeId && typeof RU.findSavedRoute === 'function') {
      var saved = RU.findSavedRoute(draft.routeId);
      if (saved) {
        var st = (typeof RU.computeRouteStats === 'function') ? RU.computeRouteStats(saved) : null;
        if (st) { out.distKm = st.dist; out.durationSec = st.duration; }
        return out;
      }
    }
    if (typeof RU.orderedTripPoints === 'function') {
      var pts = RU.orderedTripPoints(draft) || [];
      if (pts.length >= 2) {
        var total = 0;
        for (var i = 1; i < pts.length; i++) {
          total += _brHaversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
        }
        if (isFinite(total) && total > 0) out.distKm = total;
      }
    }
  } catch (_) { /* best-effort — an unmeasurable route shows no figure */ }
  return out;
}

// The Route Map card's drawable chain: the SAME coordinate points the other
// route surfaces draw — the applied saved route's waypoints, else the trip's
// own chain from the shared resolver. Coordinate-less points are dropped
// (projectRouteSvg needs lat/lon), so a name-only trip falls back to the text
// chain rather than drawing a fabricated shape.
function _brRoutePoints(draft) {
  var out = [];
  try {
    if (typeof window === 'undefined' || !window.RouteUiHelpers) return out;
    var RU = window.RouteUiHelpers;
    var raw = null;
    if (draft && draft.routeId && typeof RU.findSavedRoute === 'function') {
      var saved = RU.findSavedRoute(draft.routeId);
      if (saved && Array.isArray(saved.waypoints) && saved.waypoints.length) raw = saved.waypoints;
    }
    if (!raw && typeof RU.orderedTripPoints === 'function') {
      raw = RU.orderedTripPoints(draft) || [];
    }
    if (Array.isArray(raw)) {
      for (var i = 0; i < raw.length; i++) {
        var p = raw[i];
        if (p && typeof p.lat === 'number' && isFinite(p.lat)
            && typeof p.lon === 'number' && isFinite(p.lon)) {
          out.push({ lat: p.lat, lon: p.lon, name: p.name || '' });
        }
      }
    }
  } catch (_) { /* best-effort — no points means the text chain stands */ }
  return out;
}

// The Route Map card's body: with >= 2 coordinate points it draws the shared
// mini-map shape (RouteUiHelpers.projectRouteSvg — the same projection the
// preview card / AT Route Map card / Saved Routes thumbnails use); without
// them it keeps the honest origin → destination text chain.
function _brRouteMiniHtml(draft, fromTxt, toTxt) {
  var pts = _brRoutePoints(draft);
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  var proj = (pts.length >= 2 && RU && typeof RU.projectRouteSvg === 'function')
    ? RU.projectRouteSvg(pts, { width: 100, height: 40, pad: 6, aspect: 'meet' })
    : null;
  if (!proj || proj.empty) {
    return '<div class="br-route-mini">'
      + '<div class="br-route-from"><span class="br-route-dot start" aria-hidden="true">🅰️</span>' + _brEsc(fromTxt) + '</div>'
      + '<div class="br-route-line"><span class="br-route-arrow" aria-hidden="true">↓</span></div>'
      + '<div class="br-route-to"><span class="br-route-dot end" aria-hidden="true">🏁</span>' + _brEsc(toTxt) + '</div>'
      + '</div>';
  }
  return '<div class="br-route-mini">'
    + '<svg class="br-route-svg" viewBox="0 0 100 40" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">'
    +   '<path class="br-route-path" d="' + proj.pathD + '"/>'
    +   '<circle class="br-route-node" cx="' + proj.start.x.toFixed(2) + '" cy="' + proj.start.y.toFixed(2) + '" r="3"/>'
    +   '<circle class="br-route-node br-route-node--end" cx="' + proj.end.x.toFixed(2) + '" cy="' + proj.end.y.toFixed(2) + '" r="3"/>'
    + '</svg>'
    + '<div class="br-route-ends">'
    +   '<span class="br-route-from"><span class="br-route-dot start" aria-hidden="true">🅰️</span>' + _brEsc(fromTxt) + '</span>'
    +   '<span class="br-route-to"><span class="br-route-dot end" aria-hidden="true">🏁</span>' + _brEsc(toTxt) + '</span>'
    + '</div>'
    + '</div>';
}

// Compute lunar phase for a given date
function _brMoonPhase(date) {
  try {
    var ref = Date.UTC(2024, 0, 11, 11, 57, 0);
    var tripMs = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    var daysSince = (tripMs - ref) / 86400000;
    var frac = ((daysSince / 29.53059) % 1 + 1) % 1;
    var names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
                 'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
    var idx = Math.round(frac * 8) % 8;
    var illumination = Math.round(((1 - Math.cos(2 * Math.PI * frac)) / 2) * 100);
    return { phaseName: names[idx], illumination: illumination, fraction: frac };
  } catch (_) {
    return { phaseName: '--', illumination: 0, fraction: 0 };
  }
}

// ── Trip Prep companion card ───────────────────────────────────────────
// Same data seams as TripDialerWidget.mjs: phase from atDeriveTripState
// (canonical seam first, legacy mission flags fallback), gear from
// td_gear_checklist, milestone from draft.startDate + durationDays. The
// card renders the READINESS state the widget shows, so the side briefing
// and the Focus-grid widget can never disagree on the phase/readiness.

function _brTripDialerPhase() {
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = window.atDeriveTripState();
      if (st === 'active') return 'active';
      if (st === 'complete') return 'wrap';
      return 'prep';
    }
  } catch (_) {}
  try {
    var isComplete = !!(window.isMissionCompleted === true ||
      (window.localStorage && window.localStorage.getItem('mission_completed_at')));
    if (isComplete) return 'wrap';
    var isLocked = !!(window.isMissionLocked === true ||
      (window.localStorage && window.localStorage.getItem('mission_deployed_at')));
    if (isLocked) return 'active';
  } catch (_) {}
  return 'prep';
}

function _brTripDialerGear() {
  if (typeof window === 'undefined' || !window.localStorage) return { packed: 0, total: 0 };
  try {
    var raw = window.localStorage.getItem('td_gear_checklist');
    if (!raw) return { packed: 0, total: 0 };
    var data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return { packed: 0, total: 0 };
    var packed = 0;
    if (Array.isArray(data)) {
      for (var i = 0; i < data.length; i++) {
        var entry = data[i];
        if (entry && typeof entry === 'object') { if (entry.packed) packed++; }
        else if (entry) { packed++; }
      }
      return { packed: packed, total: data.length };
    }
    var keys = Object.keys(data);
    for (var k = 0; k < keys.length; k++) if (data[keys[k]]) packed++;
    return { packed: packed, total: keys.length };
  } catch (_) { return { packed: 0, total: 0 }; }
}

// Departure countdown label. Sub-day aware, mirroring the canonical
// TripDialerCompanionCard countdown so the pre-bridge fallback never reads
// "1d left" for a departure that is minutes away.
function _brDepartureCountdown(iso) {
  if (!iso) return '—';
  try {
    var ms = Date.parse(iso);
    if (isNaN(ms)) return '—';
    var diff = ms - Date.now();
    if (diff <= 0) return _brT('dashboard.widget.tripDialerCompanion.departsToday', 'Today');
    var mins = Math.round(diff / 60000);
    if (mins < 60) return _brT('dashboard.widget.tripDialerCompanion.departsInMinutes', 'in {n}m', { n: Math.max(1, mins) });
    var hours = Math.floor(mins / 60);
    if (hours < 24) {
      var rem = mins % 60;
      return rem > 0
        ? _brT('dashboard.widget.tripDialerCompanion.departsInHoursMinutes', 'in {h}h {m}m', { h: hours, m: rem })
        : _brT('dashboard.widget.tripDialerCompanion.departsInHours', 'in {h}h', { h: hours });
    }
    return _brT('dashboard.widget.tripDialerCompanion.departsDaysLeft', '{n}d left', { n: Math.round(diff / 86400000) });
  } catch (_) { return '—'; }
}

// Planned trip window — the canonical AT label when it is loaded (same
// source the companion card's Window cell uses).
function _brTripWindowLabel(draft) {
  try {
    if (typeof window !== 'undefined' && typeof window.atTripRangeLabel === 'function') {
      var rl = window.atTripRangeLabel(draft);
      if (rl) return String(rl);
    }
  } catch (_) {}
  return '';
}

// Trip weather data — mirrors TripDialerWidget.readWeatherData (same service
// seam + plugin gate) so the weather pillar verdict matches the widget's.
function _brTripWeatherData(draft) {
  try {
    if (!_isPluginEnabled('weather')) return null;
    var ws = (typeof window !== 'undefined' &&
      (window.__tdWeatherService || window.WeatherInteractor));
    if (ws && typeof ws.getWeatherData === 'function') {
      var origin = (draft && draft.origin) || 'Mock City';
      var src = (draft && draft.forecastSource) || 'live';
      return ws.getWeatherData(origin, false, src) || null;
    }
  } catch (_) {}
  return null;
}

function _brPeakWind(wData) {
  if (!wData) return null;
  try {
    if (wData.days && wData.days[0] && typeof wData.days[0].wind === 'number') {
      return wData.days[0].wind;
    }
    if (wData.current && typeof wData.current.wind === 'number') return wData.current.wind;
  } catch (_) {}
  return null;
}

function _brEmergencyContact() {
  if (typeof window === 'undefined' || !window.localStorage) return { name: '', phone: '' };
  try {
    var raw = window.localStorage.getItem('td_user_profile');
    if (raw) {
      var parsed = JSON.parse(raw) || {};
      return {
        name: String(parsed.emergencyName || '').trim(),
        phone: String(parsed.emergencyPhone || '').trim()
      };
    }
  } catch (_) {}
  return { name: '', phone: '' };
}

// Active crew composition (humans + pets) — the SAME crew lists and
// `type:'partner'` convention as TripDialerWidget.readCrewMembers, so the
// card and the widget's crew-aware suggestions never disagree (spec §4.2
// the widget now surfaces these as the merged `crew_check` card).
//
// User request (2026-08): count ONLY the crew members SELECTED for this
// trip — the trip draft's `crew` field is a comma-separated list of the
// member IDs the user picked in the designer's Who section (a solo trip
// stores a single id / 'solo' / 'alex'). Counting the whole roster instead
// inflated the cell ("Crew 2" on a solo trip when 2 members were
// configured in the app). Roster ids not selected by the trip are never
// counted. Crew is adventureTeam-owned (same gate as TripDialerWidget's
// crew suggestions): with the plugin disabled we always fly solo — the
// stored crew lists are never consulted, so a stale roster can't inflate
// the card.
function _brCrewStats(draft) {
  try {
    if (typeof _isPluginEnabled === 'function' && !_isPluginEnabled('adventureTeam')) {
      return { humans: 1, pets: 0 };
    }
  } catch (_) { /* plugin resolution unavailable — fall through to stored lists */ }
  var members = null;
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getCrewMembers === 'function') {
      var m = window.appDataStore.getCrewMembers();
      if (Array.isArray(m)) members = m;
    }
  } catch (_) {}
  if (!members && typeof window !== 'undefined' && window.localStorage) {
    try {
      var list = [];
      ['crew_explorers_list', 'crew_partners_list'].forEach(function (key) {
        var raw = window.localStorage.getItem(key);
        var parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) list = list.concat(parsed);
      });
      members = list;
    } catch (_) {}
  }
  // Trip-selected member ids (the designer's Who section writes the pick
  // as a comma-separated id list; 'solo'/'alex' legacy defaults mean the
  // user alone).
  var selected = [];
  var rawCrew = (draft && draft.crew) ? String(draft.crew) : '';
  rawCrew.split(',').forEach(function (id) {
    id = String(id || '').trim();
    if (id) selected.push(id);
  });
  var humans = 0, pets = 0;
  if (Array.isArray(members)) {
    var byId = {};
    for (var mi = 0; mi < members.length; mi++) {
      var cm = members[mi];
      if (!cm || cm.isActive === false) continue;
      byId[String(cm.id || cm.name || '').trim()] = cm;
    }
    for (var si = 0; si < selected.length; si++) {
      var sm = byId[selected[si]];
      if (!sm) { humans++; continue; } // unknown id — count as a human
      if (sm.type === 'partner') pets++; else humans++;
    }
  } else if (selected.length) {
    // No roster available — the selected ids ARE the crew (partners are
    // unknown without the roster, so count ids as humans conservatively).
    humans = selected.length;
  }
  return { humans: humans > 0 ? humans : 1, pets: pets };
}

// ── Trip Prep readiness verdict ─────────────────────────────────────────
// Mirrors TripDialerWidget.buildReadiness EXACTLY (5 pillars: Route & Timing,
// Weather Window, Gear, Campsite Pitch, Crew & SOS; plugin-off pillars are
// n/a and excluded) so the briefing card and the widget can never disagree
// on the %. ALSO synthesizes the single highest-priority UNDONE pillar as
// the "top blocker" line — the widget drives the interactive suggestions;
// the briefing card answers "what's holding me back?" in one line. Blocker
// priority follows the widget's RULE_PRIORITIES tiers: route (start passed)
// → gear → crew → pitch → weather.
function _brTripDialerReadiness(draft, gear) {
  var startPassed = false;
  try {
    if (draft && draft.startDate) {
      var ms = Date.parse(draft.startDate);
      if (!isNaN(ms) && ms < Date.now()) startPassed = true;
    }
  } catch (_) {}
  var hasRoute = !!(draft && (draft.origin || draft.destination));
  var wData = _brTripWeatherData(draft);
  var wind = _brPeakWind(wData);
  var contact = _brEmergencyContact();
  // Serious (RED) hazards awaiting acknowledgement — same seam as the hero
  // CTA and the widget's weather pillar, so the card never claims 100%
  // while the review gate is open.
  var hazNeedAck = _brHazardsNeedAck();
  // Pillar order IS the blocker priority — route → weather → gear → pitch →
  // sos, the same order the compact widget's readiness uses and the same order
  // the radar renders. The fallback used to name a different blocker than the
  // widget for the same trip (audit 2026-09).
  var pillars = [
    // Route & Timing (blocking: a passed start date blocks departure). The 🗺️
    // icon matches the compact widget, the Full panel's rows and the canonical
    // component for this pillar (the card's 🚀 is the brand chip).
    { key: 'route', icon: '🗺️', label: _brT('dashboard.widget.tripDialerCompanion.pillarRoute', 'Start date passed — update it'), done: hasRoute && !startPassed, na: false },
    // Weather Window (n/a when weather off) — requires forecast loaded AND
    // serious hazards acknowledged
    { key: 'weather', icon: '🌤️', label: hazNeedAck
        ? _brT('dashboard.widget.tripDialerCompanion.pillarHazards', 'Review serious hazards')
        : _brT('dashboard.widget.tripDialerCompanion.pillarWeather', 'Review the forecast'), done: !!wData && !hazNeedAck, na: !_isPluginEnabled('weather') },
    // Gear Checklist (n/a when gearManager off)
    { key: 'gear', icon: '🎒', label: (gear.total > 0
        ? _brT('dashboard.widget.tripDialerCompanion.pillarGearPacked', '{packed} of {total} gear packed', { packed: gear.packed, total: gear.total })
        : _brT('dashboard.widget.tripDialerCompanion.pillarGearPack', 'Pack your checklist')), done: gear.total > 0 && gear.packed === gear.total, na: !_isPluginEnabled('gearManager') },
    // Campsite Pitch (n/a when pitch off)
    { key: 'pitch', icon: '🏕️', label: wind != null
        ? _brT('dashboard.widget.tripDialerCompanion.pillarPitchWind', 'Wind {wind} km/h at camp', { wind: wind })
        : _brT('dashboard.widget.tripDialerCompanion.pillarPitch', 'Verify camp pitch'), done: wind != null && wind <= 20, na: !_isPluginEnabled('pitch') },
    // Crew & Satellite SOS (always applicable — emergency contact)
    { key: 'sos', icon: '📡', label: _brT('dashboard.widget.tripDialerCompanion.pillarSos', 'Set an emergency contact'), done: !!(contact.name || contact.phone), na: false }
  ];
  var done = 0, pending = 0, blocker = null;
  for (var i = 0; i < pillars.length; i++) {
    if (pillars[i].na) continue;
    if (pillars[i].done) done++; else pending++;
  }
  var pct = (done + pending) === 0 ? 0 : Math.round((done / (done + pending)) * 100);
  for (var b = 0; b < pillars.length && !blocker; b++) {
    if (!pillars[b].na && !pillars[b].done) blocker = pillars[b];
  }
  return { pct: pct, blocker: blocker };
}

function _brHazardsNeedAck() {
  // Source-of-truth parity with TripDialerWidget.readCtaHazardMode (user
  // report: the dialer read 100% ready while the companion card still said
  // "Review serious hazards"): atHazardsNeedAcknowledgement reads the LIVE
  // confirm state, so when it is available it is used EXCLUSIVELY. The DOM
  // warn-red CTA fallback only applies when the AT view isn't mounted —
  // OR-ing a stale warn-red class on top of a fresh function=false is what
  // made the two surfaces disagree after the user acknowledged the hazards.
  try {
    if (typeof window !== 'undefined' && typeof window.atHazardsNeedAcknowledgement === 'function') {
      return !!window.atHazardsNeedAcknowledgement();
    }
  } catch (_) {}
  try {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      var cta = document.getElementById('at-confirm-weather-cta');
      if (cta && cta.className && String(cta.className).indexOf('warn-red') !== -1) return true;
    }
  } catch (_) {}
  return false;
}

function _brTripDialerCompanionHtml(draft) {
  if (!draft) return '';
  var phase = _brTripDialerPhase();
  var gear = _brTripDialerGear();
  var verdict = _brTripDialerReadiness(draft, gear);
  var departs = _brDepartureCountdown(draft.startDate);
  var tripWindow = _brTripWindowLabel(draft);
  var gearTxt = gear.total > 0
    ? _brT('dashboard.widget.tripDialerCompanion.gearPacked', '{packed}/{total} pkd', { packed: gear.packed, total: gear.total })
    : (phase === 'prep' ? _brT('dashboard.widget.tripDialerCompanion.gearPackChecklist', 'Pack checklist') : '—');
  // Crew cell (spec §10.2): reflects the real active crew composition —
  // humans (canonical count semantics: configured humans ARE the crew) and
  // pets — so the briefing card and the widget's crew-aware suggestions
  // agree. Solo + no pets ⇒ no cell (keeps the card compact). Pet
  // pluralisation comes from the dict, never hand-rolled string math.
  var crewStats = _brCrewStats(draft);
  var petTxt = crewStats.pets > 0
    ? (crewStats.pets > 1
      ? _brT('dashboard.widget.tripDialerCompanion.crewPets', '{n} pets', { n: crewStats.pets })
      : _brT('dashboard.widget.tripDialerCompanion.crewPet', '{n} pet', { n: crewStats.pets }))
    : '';
  var crewTxt = '';
  if (crewStats.humans > 1 && petTxt) {
    crewTxt = _brT('dashboard.widget.tripDialerCompanion.crewHumansPets', '{humans} · {pets}', { humans: crewStats.humans, pets: petTxt });
  } else if (crewStats.humans > 1) crewTxt = String(crewStats.humans);
  else crewTxt = petTxt;

  // Phase pill — same labels as TripDialerWidget (Idle / X% Ready / On Trail
  // / Completed).
  var pill = '', pillClass = '';
  if (phase === 'wrap') { pill = _brT('dashboard.widget.tripDialerCompanion.pillCompleted', 'Completed'); pillClass = 'success'; }
  else if (phase === 'active') { pill = _brT('dashboard.widget.tripDialerCompanion.pillOnTrail', '\uD83D\uDFE2 On Trail'); pillClass = 'live'; }
  else { pill = _brT('dashboard.widget.tripDialerCompanion.pillReady', '{pct}% Ready', { pct: verdict.pct }); pillClass = verdict.pct === 100 ? 'success' : 'warn'; }

  // 5-micro-pillars readiness status indicators
  var wData = _brTripWeatherData(draft);
  var wind = _brPeakWind(wData);
  var contact = _brEmergencyContact();
  var hazNeedAck = _brHazardsNeedAck();
  var hasRoute = !!(draft && (draft.origin || draft.destination));
  var startPassed = false;
  try {
    if (draft && draft.startDate) {
      var ms = Date.parse(draft.startDate);
      if (!isNaN(ms) && ms < Date.now()) startPassed = true;
    }
  } catch (_) {}

  var routeOk = hasRoute && !startPassed;
  var weatherOk = !_isPluginEnabled('weather') || (!!wData && !hazNeedAck);
  var gearOk = !_isPluginEnabled('gearManager') || (gear.total > 0 && gear.packed === gear.total);
  var pitchOk = !_isPluginEnabled('pitch') || (wind != null && wind <= 20);
  var sosOk = !!(contact.name || contact.phone);

  var radarLabel = function (key, fallback) { return '<span>' + _brEsc(_brT(key, fallback)) + '</span>'; };
  var microRadarHtml = '<div class="br-micro-radar" aria-label="' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.radarAria', '5-pillar readiness summary')) + '">'
    + '<div class="br-radar-pillar"><span class="br-dot' + (routeOk ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarRoute', 'Route') + '</div>'
    + (_isPluginEnabled('weather') ? '<div class="br-radar-pillar"><span class="br-dot' + (weatherOk ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarWeather', 'Weather') + '</div>' : '')
    + (_isPluginEnabled('gearManager') ? '<div class="br-radar-pillar"><span class="br-dot' + (gearOk ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarGear', 'Gear') + '</div>' : '')
    + (_isPluginEnabled('pitch') ? '<div class="br-radar-pillar"><span class="br-dot' + (pitchOk ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarPitch', 'Pitch') + '</div>' : '')
    + '<div class="br-radar-pillar"><span class="br-dot' + (sosOk ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarSos', 'SOS') + '</div>'
    + '</div>';

  // Top-blocker line — the read-only "what's holding me back?" synthesis
  // (spec §10). The widget owns the interactive suggestion carousel; this
  // card shows ONLY the single highest-priority undone pillar, or the
  // all-clear verdict when everything is done.
  var blockerHtml = '<div class="br-tp-blocker' + (verdict.blocker ? '' : ' ok') + '">'
    + (verdict.blocker
        ? '<span class="br-tp-ico" aria-hidden="true">' + verdict.blocker.icon + '</span> '
          + _brEsc(verdict.blocker.label)
        : _brEsc(_brT('dashboard.widget.tripDialerCompanion.noBlockers', '✅ No blockers — ready to depart')))
    + '</div>';

  return ''
    // The root is the activation target for the host's DELEGATED listener (see
    // _brLiveSync): no inline onclick, and role/tabindex so Enter/Space open the
    // full Trip Dialer panel exactly like the canonical component's card.
    + '<div class="br-card br-card--tripprep br-clickable" role="button" tabindex="0" data-trip-dialer-companion="1">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title"><span class="br-chip">🚀</span> ' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.title', 'Trip Dialer')) + (phase === 'active' ? '<span class="br-card-sub">' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.live', ' · Live')) + '</span>' : '') + '</span>'
    +     '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.toggleAria', 'Toggle Trip Dialer details')) + '" title="' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.toggleTitle', 'Collapse/Expand')) + '">▾</button>'
    +   '</div>'
    +   '<div class="br-card-sep"></div>'
    +   '<div class="br-tp-row">'
    +     '<span class="br-tp-pill ' + pillClass + '">' + _brEsc(pill) + '</span>'
    +     '<span class="br-tp-pct">' + verdict.pct + '%</span>'
    +   '</div>'
    +   '<div class="br-tp-track" aria-hidden="true"><i style="width:' + verdict.pct + '%;"></i></div>'
    +   microRadarHtml
    +   blockerHtml
    +   '<div class="br-tp-grid">'
    +     '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">🚀</span> ' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.cellDeparts', 'Departs')) + '</span><strong class="br-tp-val">' + _brEsc(departs) + '</strong></div>'
    +     (tripWindow ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">🗓️</span> ' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.cellWindow', 'Window')) + '</span><strong class="br-tp-val">' + _brEsc(tripWindow) + '</strong></div>' : '')
    +     (crewTxt ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">👥</span> ' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.cellCrew', 'Crew')) + '</span><strong class="br-tp-val">' + _brEsc(crewTxt) + '</strong></div>' : '')
    +     (_isPluginEnabled('gearManager') ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">🎒</span> ' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.cellGear', 'Gear')) + '</span><strong class="br-tp-val">' + _brEsc(gearTxt) + '</strong></div>' : '')
    +   '</div>'
    + '</div>';
}

// ── Build HTML ──────────────────────────────────────────────────────────

// ── Trip Dialer companion card: ONE renderer for mount AND refresh ──────
// The panel remains a legacy include boundary; the canonical ESM card renderer
// is exposed through the browser bridge when available, and when it is loaded
// it also owns PARAM collection (collect → render) so the Briefing card and the
// Active Trip inspector feed the card identical inputs. The host's local
// `_brTripDialerCompanionHtml` stays as the pre-bridge fallback only.
// Both the initial mount and the live refresh resolve the renderer HERE: the
// refresh used to call the local fallback directly, so the first
// trip/weather/gear/crew/storage event silently swapped the card's markup and
// readiness math mid-session (audit 2026-09).
function _brTripDialerCardHtml(draft) {
  if (!draft) return '';
  var companionRenderer = typeof window !== 'undefined' && window.TripDialerCompanionCard;
  if (companionRenderer && typeof companionRenderer.render === 'function') {
    if (typeof companionRenderer.collect === 'function') {
      return companionRenderer.render(companionRenderer.collect(draft, { isPluginEnabled: _isPluginEnabled }));
    }
    var crew = _brCrewStats(draft);
    var crewTxt = crew.humans > 1 && crew.pets > 0 ? crew.humans + ' · ' + crew.pets + ' pets'
      : crew.humans > 1 ? String(crew.humans)
      : crew.pets > 0 ? crew.pets + ' pet' + (crew.pets > 1 ? 's' : '') : '';
    var wData = _brTripWeatherData(draft);
    return companionRenderer.render({
      draft: draft,
      phase: _brTripDialerPhase(),
      gear: _brTripDialerGear(),
      verdict: _brTripDialerReadiness(draft, _brTripDialerGear()),
      departs: _brDepartureCountdown(draft.startDate),
      tripWindow: _brTripWindowLabel(draft),
      crewTxt: crewTxt,
      env: {
        isPluginEnabled: _isPluginEnabled,
        weatherData: wData,
        peakWind: _brPeakWind(wData),
        emergencyContact: _brEmergencyContact(),
        hazardsNeedAck: _brHazardsNeedAck()
      }
    });
  }
  return _brTripDialerCompanionHtml(draft);
}

function _brBuildOverview(draft, opts) {
  if (!draft) draft = _brReadDraft();

  var originName = _brFormatLocation(draft ? draft.origin : null, _brT('briefing.routeMap.origin', 'Origin'));
  var destName = _brFormatLocation(draft ? draft.destination : null, _brT('briefing.routeMap.destination', 'Destination'));

  // Parse start date
  var startDate = null;
  if (draft && draft.startDate) {
    try {
      startDate = new Date(draft.startDate);
      if (isNaN(startDate.getTime())) {
        startDate = null;
      }
    } catch (_) { startDate = null; }
  }

  // Route summary — the applied route's distance · duration when a route is
  // known, else the trip's own chain distance, else the trip length in days.
  // Same canonical numbers the preview card / Trip Route widget show (user
  // report: the card used to show only the trip length in days).
  var routeSummary = _brRouteSummary(draft);
  var durStr = '';
  if (routeSummary.distKm != null) {
    var routeDistTxt = _brFormatDistKm(routeSummary.distKm);
    if (routeDistTxt) {
      durStr = ' · ' + routeDistTxt;
      if (routeSummary.durationSec != null && routeSummary.durationSec > 0
          && typeof window !== 'undefined' && window.RouteUiHelpers
          && typeof window.RouteUiHelpers.fmtDuration === 'function') {
        var routeDurTxt = window.RouteUiHelpers.fmtDuration(routeSummary.durationSec);
        if (routeDurTxt && routeDurTxt !== '--') durStr += ' · ' + routeDurTxt;
      }
    }
  } else if (draft && typeof draft.durationDays === 'number') {
    var durTxt = _brFormatDuration(draft.durationDays);
    if (durTxt && (draft.origin || draft.destination)) durStr = ' · ' + durTxt;
    else if (durTxt) durStr = durTxt;
  }

  var routeFrom = originName;
  var routeTo = destName;

  var mapOn = _isPluginEnabled('map');

  // User request (2026-08): the Quick Risks + standalone Sun cards are
  // REMOVED from the briefing — the reusable Conditions Preview component
  // (the data-conditions-preview slot below) carries its own Quick Risks
  // section + sunrise/sunset/daylight rows, so both cards would duplicate
  // it. The review-hazards dialog stays reachable from the hero footer
  // CTA; the risks advisory seam (_brResolveRisks / _brWeatherRisks and
  // the severity helpers only the card consumed) is deleted with it.
  // A Trip Prep companion card — the most important parts of
  // the Trip Preparation widget (phase pill, readiness bar, depart
  // countdown, gear check, milestone) rendered as a briefing card so the
  // side panel reads as a companion to the Focus-grid TripDialer widget.
  // Same data seams as TripDialerWidget.mjs (draft startDate/durationDays,
  // td_gear_checklist, mission flags via atDeriveTripState fallbacks) so
  // the two surfaces can never disagree.
  // Trip Dialer is its own toggleable plugin (fixtures/plugin-surfaces.json5
  // `tripDialer`; the AT canvas gates slot-trip-dialer-at on the same id).
  // When disabled, hide the whole Trip Prep companion card — a Trip Dialer
  // card with the plugin off is a dead card (same rule as Route Map / Lunar).
  var tripDialerOn = _isPluginEnabled('tripDialer');
  var tripDialerHtml = !tripDialerOn ? '' : _brTripDialerCardHtml(draft);

  var routeMapAction = mapOn
    ? '<span class="br-card-action" onclick="if(window.globalRightInspector)window.globalRightInspector.mountPanel(\'map\')">' + _brEsc(_brT('briefing.routeMap.open', 'Full map →')) + '</span>'
    : '';

  // The compact Start Conditions card is REMOVED — the full reusable
  // Conditions Preview component (window.ConditionsPreview bridge) renders
  // in its place via the data-conditions-preview slot marker below (see
  // _brMountConditionsPreview). The marker is hidden so a pre-bridge render
  // (getContent) never flashes an empty card.

  return ''
    + '<div id="briefing-overview">'

    // 0) Trip Prep companion — leads the briefing when a draft exists
    // (the Focus grid's highest-priority widget, mirrored here).
    + tripDialerHtml

    // 1) Route Map — the card IS a map surface: hidden when the map plugin
    // is disabled (a Route Map without the map plugin is a dead card — same
    // rule as the gear-derived cards) or when no destination is set.
    + (mapOn && draft && draft.destination ? ''
    + '<div class="br-card br-card--route">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title"><span class="br-chip" aria-hidden="true">🌍</span> ' + _brEsc(_brT('briefing.routeMap.title', 'Route Map')) + (durStr ? '<span class="br-card-sub">' + _brEsc(durStr) + '</span>' : '') + '</span>'
    +     routeMapAction
    +   '</div>'
    +   _brRouteMiniHtml(draft, routeFrom, routeTo)
    + '</div>'
    : '')

    // 2) Conditions Preview — swap target for the full reusable component
    // (window.ConditionsPreview bridge replaces this marker in place on
    // mount; hidden so a bridge-less render shows nothing).
    + '<div class="br-card br-card--conditions" data-conditions-preview="1" hidden></div>'

    + '</div>';
}

// ── Mount ────────────────────────────────────────────────────────────────

// Shared collapse/expand toggle for briefing cards (user request): the
// canonical .br-card-toggle ▾/▸ switch hides every card child except the
// head (+ separator) and persists under a per-card key (missing key =
// expanded). stopPropagation keeps the card's own tap-to-full-panel onclick
// from firing when the user collapses/expands.
function _wireBrCardToggle(slotEl, cardSel, key) {
  try {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var card = slotEl.querySelector(cardSel);
    var btn = card && typeof card.querySelector === 'function' ? card.querySelector('.br-card-toggle') : null;
    if (!card || !btn) return;
    var stored = null;
    try {
      if (typeof window !== 'undefined' && window.localStorage) stored = window.localStorage.getItem(key);
    } catch (_) {}
    var expanded = stored === null ? true : stored !== '0';
    var apply = function (exp) {
      if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', exp ? 'true' : 'false');
      btn.textContent = exp ? '▾' : '▸';
      var children = card.children;
      for (var i = 0; i < children.length; i++) {
        if (children[i].classList && (children[i].classList.contains('br-card-head') || children[i].classList.contains('br-card-sep'))) continue;
        children[i].style.display = exp ? '' : 'none';
      }
    };
    apply(expanded);
    if (typeof btn.addEventListener === 'function') {
      btn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        expanded = !expanded;
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(key, expanded ? '1' : '0');
          }
        } catch (_) { /* storage unavailable — state still applies in-memory */ }
        apply(expanded);
      });
    }
  } catch (_) { /* best-effort */ }
}

// User request: the briefing's compact Start Conditions card is REMOVED.
// The full Conditions Preview component (the same card the Trip Designer
// renders) mounts via the shared window.ConditionsPreview bridge — one
// reusable component, two surfaces. _brBuildOverview() emits a hidden
// data-conditions-preview slot marker in the card's old position; the
// bridge replaces that marker in place on mount (pre-bridge renders from
// getContent() show nothing for conditions). Returns the mounted card or
// null when the bridge is unavailable / weather is off.
// Resolve the weather plugin flag for the conditions preview. Reads the
// canonical window._isPluginEnabled property first (the shared include
// pipeline + panel test harness expose it there), falling back to the bare
// global for classic-include contexts where only the global binding exists.
function _brWeatherEnabled() {
  try {
    if (typeof window !== 'undefined' && typeof window._isPluginEnabled === 'function') {
      return !!window._isPluginEnabled('weather');
    }
  } catch (_) {}
  try {
    if (typeof _isPluginEnabled === 'function') return !!_isPluginEnabled('weather');
  } catch (_) {}
  return true;
}

function _brMountConditionsPreview(slotEl) {
  try {
    if (typeof window === 'undefined' || !window.ConditionsPreview ||
        typeof window.ConditionsPreview.mount !== 'function') return null;
    if (!_brWeatherEnabled()) return null;
    return window.ConditionsPreview.mount(slotEl, {});
  } catch (_) { return null; }
}

function _brMount(slotEl) {
  if (!slotEl) return;

  // Styles live in src/panels/BriefingPanel.css (included globally via
  // index-shell.html) so both mount() and getContent() render styled.
  slotEl.innerHTML = '<div class="br-panel">' + _brBuildOverview() + '</div>';

  // Swap the compact Start Conditions card for the full Conditions Preview
  // component (reusable bridge — see _brMountConditionsPreview above).
  // Stored on the slot so the live-sync can re-render it in place.
  slotEl.__brEnvCard = _brMountConditionsPreview(slotEl);

  // Wire the Trip Prep card collapse/expand toggle.
  _brWireTripDialerToggle(slotEl);

  // Live-sync the Trip Prep companion card + the Conditions Preview card on
  // the SAME signals the Trip Dialer widget listens to, so the briefing can
  // never disagree with the widget or the trip state (see _brLiveSync).
  _brLiveSync(slotEl);
}

// Re-render the mounted Conditions Preview card in place (user report: the
// card stayed on "Waiting for a start date" after the user updated the
// start date — the already-open briefing panel survives shell-mode changes,
// so its cards must re-derive state like the Trip Dialer widget does).
function _brRefreshEnvCard(slotEl) {
  try {
    if (typeof window === 'undefined' || !window.ConditionsPreview ||
        typeof window.ConditionsPreview.refresh !== 'function') return;
    window.ConditionsPreview.refresh(slotEl);
  } catch (_) { /* best-effort */ }
}

// Wire the Trip Prep companion card collapse/expand toggle (▾/▸).
function _brWireTripDialerToggle(slotEl) {
  try {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var toggleBtn = slotEl.querySelector('.br-card--tripprep .br-card-toggle');
    if (!toggleBtn || typeof toggleBtn.addEventListener !== 'function') return;
    toggleBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      var card = toggleBtn.closest('.br-card--tripprep');
      if (!card) return;
      var expanded = toggleBtn.getAttribute('aria-expanded') !== 'false';
      toggleBtn.setAttribute('aria-expanded', String(!expanded));
      toggleBtn.textContent = expanded ? '▸' : '▾';
      // Hide everything after the header + separator
      var children = card.children;
      for (var i = 0; i < children.length; i++) {
        if (children[i].classList && (children[i].classList.contains('br-card-head') || children[i].classList.contains('br-card-sep'))) continue;
        children[i].style.display = expanded ? 'none' : '';
      }
    });
  } catch (_) {}
}

// Re-render ONLY the Trip Prep companion card in place (user request): the
// briefing must stay in lockstep with the Trip Dialer widget's live updates
// (confirm state, gear checklist, draft, crew, weather, trip phase). A full
// panel re-mount would disrupt the other cards' collapse state and re-mount
// the Conditions Preview bridge, so the refresh targets just this card and
// preserves its expanded/collapsed state. Falls back to a full panel
// re-render in DOM environments without outerHTML support.
function _brRefreshTripDialerCard(slotEl) {
  try {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var existing = slotEl.querySelector('.br-card--tripprep');
    if (!existing) return;
    var wasExpanded = true;
    try {
      var oldToggle = existing.querySelector('.br-card-toggle');
      wasExpanded = !(oldToggle && oldToggle.getAttribute('aria-expanded') === 'false');
    } catch (_) {}
    // Same renderer resolver as the initial mount — never the local fallback
    // while the canonical component is loaded.
    var fresh = _brTripDialerCardHtml(_brReadDraft());
    if (!fresh) {
      // Trip discarded while the briefing is open — drop the card.
      if (typeof existing.remove === 'function') existing.remove();
      else if (existing.parentElement && typeof existing.parentElement.removeChild === 'function') {
        existing.parentElement.removeChild(existing);
      }
      return;
    }
    if (typeof existing.outerHTML === 'string') {
      existing.outerHTML = fresh;
      _brWireTripDialerToggle(slotEl);
    } else {
      // Constrained DOM (tests / bridges without outerHTML): full re-render
      // still keeps the card in sync.
      _brMount(slotEl);
      return;
    }
    if (!wasExpanded) {
      try {
        var toggle = slotEl.querySelector('.br-card--tripprep .br-card-toggle');
        if (toggle && typeof toggle.click === 'function') toggle.click();
      } catch (_) {}
    }
  } catch (_) {}
}

// Live-sync the Trip Prep companion card on the SAME signal set the Trip
// Dialer widget listens to (trip:changed / at:confirm-state-changed / gear
// checklist / storage keys for draft · confirm state · gear · mission ·
// crew) so the briefing card can never disagree with the widget. Same-tab
// localStorage writes don't fire the storage event, so the explicit window
// events (e.g. at:confirm-state-changed from ActiveTripView) are what keep
// the confirming tab in sync. Self-cleans when the panel slot disconnects
// (the panel unmount lifecycle doesn't receive the slot).
function _brLiveSync(slotEl) {
  if (!slotEl || slotEl.__brSyncWired || typeof window === 'undefined' ||
      typeof window.addEventListener !== 'function') return;
  slotEl.__brSyncWired = true;
  var onCardActivate = function (ev) {
    var target = ev && ev.target;
    if (!target) return;
    // Delegated from the slot, so scope activation to the companion card:
    // clicks elsewhere in the briefing are not the card's business, and the
    // collapse ▾ toggle keeps its own handler.
    if (!target.closest || !target.closest('.br-card--tripprep')) return;
    if (target.closest('.br-card-toggle')) return;
    if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
    if (ev.type === 'keydown' && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (window.globalOpenWidgetFullPanel) window.globalOpenWidgetFullPanel('TripDialer');
    else if (window.globalShowPanel) window.globalShowPanel('activetrip');
  };

  var onSync = function () {
    if (!slotEl || (typeof slotEl.isConnected === 'boolean' && !slotEl.isConnected)) {
      _brCleanupLiveSync(slotEl);
      return;
    }
    _brRefreshTripDialerCard(slotEl);
    _brRefreshEnvCard(slotEl);
  };
  var onStorage = function (e) {
    if (!e || !e.key || e.key === 'td_shell_designer_draft' || e.key === 'td_active_trip_confirm_state' ||
        e.key === 'td_gear_checklist' || e.key === 'td_notes' || e.key === 'mission_deployed_at' ||
        e.key === 'mission_completed_at' || e.key === 'lastApiResult' || e.key === 'td_guide_dismissed_suggestions' ||
        e.key === 'td_user_profile' || e.key === 'crew_explorers_list' || e.key === 'crew_partners_list' ||
        e.key === 'td_waypoint_checkins') {
      onSync();
    }
  };

  slotEl.__brSyncHandler = onSync;
  slotEl.__brStorageHandler = onStorage;

  try {
    // DELEGATED activation: the listener lives on the panel slot, which
    // survives the live refresh replacing the card node via outerHTML. Binding
    // to the card node itself lost Enter/Space the moment the card was
    // re-rendered (audit 2026-09).
    if (typeof slotEl.addEventListener === 'function') {
      slotEl.addEventListener('click', onCardActivate);
      slotEl.addEventListener('keydown', onCardActivate);
      slotEl.__brActivateHandler = onCardActivate;
    }
    window.addEventListener('storage', onStorage);
    window.addEventListener('trip:changed', onSync);
    window.addEventListener('trip:updated', onSync);
    window.addEventListener('td:trip-changed', onSync);
    window.addEventListener('at:draft_saved', onSync);
    window.addEventListener('at:confirm-state-changed', onSync);
    window.addEventListener('at:active_trip_cleared', onSync);
    window.addEventListener('notes:changed', onSync);
    window.addEventListener('td:gear-closet-changed', onSync);
    window.addEventListener('weather:updated', onSync);
    window.addEventListener('td:weather-updated', onSync);
  } catch (_) {}
}

function _brCleanupLiveSync(slotEl) {
  if (!slotEl || !slotEl.__brSyncWired || typeof window === 'undefined' ||
      typeof window.removeEventListener !== 'function') return;
  try {
    if (slotEl.__brActivateHandler && typeof slotEl.removeEventListener === 'function') {
      slotEl.removeEventListener('click', slotEl.__brActivateHandler);
      slotEl.removeEventListener('keydown', slotEl.__brActivateHandler);
    }
    if (slotEl.__brStorageHandler) window.removeEventListener('storage', slotEl.__brStorageHandler);
    if (slotEl.__brSyncHandler) {
      window.removeEventListener('trip:changed', slotEl.__brSyncHandler);
      window.removeEventListener('trip:updated', slotEl.__brSyncHandler);
      window.removeEventListener('td:trip-changed', slotEl.__brSyncHandler);
      window.removeEventListener('at:draft_saved', slotEl.__brSyncHandler);
      window.removeEventListener('at:confirm-state-changed', slotEl.__brSyncHandler);
      window.removeEventListener('at:active_trip_cleared', slotEl.__brSyncHandler);
      window.removeEventListener('notes:changed', slotEl.__brSyncHandler);
      window.removeEventListener('td:gear-closet-changed', slotEl.__brSyncHandler);
      window.removeEventListener('weather:updated', slotEl.__brSyncHandler);
      window.removeEventListener('td:weather-updated', slotEl.__brSyncHandler);
    }
  } catch (_) {}
  slotEl.__brSyncWired = false;
  slotEl.__brSyncHandler = null;
  slotEl.__brStorageHandler = null;
}

function _brUnmount(slotEl) {
  if (slotEl) _brCleanupLiveSync(slotEl);
}

function _brRefresh(slotEl) {
  if (slotEl) _brMount(slotEl);
}

// ── Panel object ─────────────────────────────────────────────────────────

var BriefingPanel = {
  _isBridge: true,
  mount: _brMount,
  unmount: _brUnmount,
  refresh: _brRefresh,
  getContent: function (opts) { return _brBuildOverview(null, opts); }
};

if (typeof window !== 'undefined') {
  window.BriefingPanel = BriefingPanel;
}
