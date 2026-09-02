/* environment.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

globalThis.tdEnvSelectedLocKey = function tdEnvSelectedLocKey(state) {
  return (state && state.envForecastLoc) || 'origin';
};;

globalThis.tdEnvSelectedLocLabel = function tdEnvSelectedLocLabel(state, key) {
  key = key || tdEnvSelectedLocKey(state);
  if (!state) return '';
  if (key === 'origin') return tdOriginLabel(state) || state.originName || state.origin || '';
  if (key === 'destination') {
    return (state.destinationName && !tdLooksLikeCoords(state.destinationName))
      ? state.destinationName : (state.destination || '');
  }
  var m = /^destination-(\d+)$/.exec(key);
  if (m) {
    var idx = parseInt(m[1], 10) - 1;
    var name = (state.destinations && state.destinations[idx]) ? state.destinations[idx] : '';
    return name || state[key + 'Name'] || '';
  }
  return '';
};;

globalThis.tdEnvLocPayload = function tdEnvLocPayload(state, key) {
  if (!state) return null;
  key = key || tdEnvSelectedLocKey(state);
  if (key === 'destination') {
    if (typeof state.destinationLat === 'number' && typeof state.destinationLon === 'number') {
      return { lat: state.destinationLat, lon: state.destinationLon,
        name: state.destinationName || state.destination || 'Destination' };
    }
    var dName = (state.destinationName && !tdLooksLikeCoords(state.destinationName))
      ? state.destinationName : state.destination;
    return dName || null;
  }
  var m = /^destination-(\d+)$/.exec(key);
  if (m) {
    var idx = parseInt(m[1], 10) - 1;
    var name = (state.destinations && state.destinations[idx]) ? state.destinations[idx] : '';
    return name || state[key + 'Name'] || null;
  }
  // origin — no payload resolution here; tdResolveForecastLocation handles
  // the home/coords fallback chain for the start point.
  return null;
};;

globalThis.tdEnvHasForecastFor = function tdEnvHasForecastFor(state, wx) {
  if (!wx || wx.isDemo || wx.demo || typeof wx.temp !== 'number') return false;
  var fetchedKey = (typeof window !== 'undefined') ? String(window.__tdForecastOrigin || '').trim().toLowerCase() : '';
  if (!fetchedKey) return true;
  var locPayload = tdResolveForecastLocation(state);
  var locKey = (typeof locPayload === 'string')
    ? String(locPayload).trim().toLowerCase()
    : (locPayload ? (String(locPayload.lat) + ',' + String(locPayload.lon)).toLowerCase() : '');
  if (!!locKey && fetchedKey === locKey) return true;
  // Key-format tolerance (2026-09): the AT live bridge publishes this seam
  // under a numeric "lat,lon" key while the designer's own fetch keys a
  // NAME origin by its string (and vice versa) — same place, different
  // bookkeeping, which blanked the env grid ("No forecast yet") even
  // though real weather existed. Accept a real payload whose own location
  // name matches the selected forecast location's name. Never matches
  // across locations, and a payload without a location name stays
  // unmatched (the strict key check is the only path for those).
  try {
    var wxName = String(wx.location || '').trim().toLowerCase();
    var selName = (locPayload && typeof locPayload === 'object' && locPayload.name)
      ? String(locPayload.name).trim().toLowerCase()
      : (typeof locPayload === 'string' ? String(locPayload).trim().toLowerCase() : '');
    if (wxName && selName && wxName === selName) return true;
    // Friendly-label tolerance (2026-09): the AT live bridge names its
    // payload after the draft origin label ("My Location") while the
    // designer may resolve the same origin to home coords — same place,
    // different bookkeeping. Accept when the payload's own location name
    // matches the SELECTED location's label.
    var selLabel = String(tdEnvSelectedLocLabel(state) || '').trim().toLowerCase();
    if (wxName && selLabel && wxName === selLabel) return true;
  } catch (_) { /* best-effort */ }
  return false;
};;

globalThis.tdEnvPayloadCoversSelected = function tdEnvPayloadCoversSelected(state, wx) {
  if (!state || !wx || typeof wx.temp !== 'number') return false;
  if (wx.isDemo || wx.demo) {
    // Demo payload: covered only when it was resolved FOR the selected
    // location (untagged legacy payloads are treated as covering — they
    // predate the loc-row and match the pre-existing demo behavior).
    if (wx._locKey) {
      var locPayload = tdResolveForecastLocation(state);
      var locKey = (typeof locPayload === 'string')
        ? String(locPayload).trim().toLowerCase()
        : (locPayload ? (locPayload.lat + ',' + locPayload.lon).toLowerCase() : '');
      if (!!locKey && String(wx._locKey).toLowerCase() === locKey) return true;
      // Friendly-name tolerance (2026-09): demo payloads resolved for the
      // origin are tagged with the RAW origin label ("My Location") while
      // the coverage check resolves the origin to its home coords — same
      // place, different bookkeeping, which blanked the Conditions card
      // with "No forecast for this location yet" even though the start
      // point was set and demo data for that exact place was present.
      // Accept the tag when it matches the selected location's label or
      // the resolved payload's name (never matches across locations: the
      // tag and the label both refer to the SELECTED loc).
      try {
        var tag = String(wx._locKey).trim().toLowerCase();
        var selLabel = String(tdEnvSelectedLocLabel(state) || '').trim().toLowerCase();
        if (tag && selLabel && tag === selLabel) return true;
        if (locPayload && typeof locPayload === 'object' && locPayload.name) {
          var pName = String(locPayload.name).trim().toLowerCase();
          if (tag && pName && tag === pName) return true;
        }
      } catch (_) { /* best-effort */ }
      return false;
    }
    return true;
  }
  return tdEnvHasForecastFor(state, wx);
};;

globalThis.tdEnvFreshState = function tdEnvFreshState(state, wx) {
  if (!state || !state.origin || !state.startDate) return 'none';
  var hasReal = !!(wx && typeof wx.temp === 'number' && !wx.isDemo && !wx.demo);
  if (hasReal && tdEnvHasForecastFor(state, wx)) {
    return (typeof wx._fetchedAt === 'number' && (Date.now() - wx._fetchedAt) > 5 * 60 * 60 * 1000) ? 'stale' : 'cached';
  }
  // Demo / seasonal payload: it represents the current preview, so fresh
  // (< 5h) reads as cached, older as stale — never "no forecast". Scoped
  // to demo-marked payloads only: a real payload that merely lacks a
  // forecast for the selected location must stay 'none' (no forecast).
  if (wx && (wx.isDemo || wx.demo)) {
    if (typeof wx._fetchedAt === 'number') {
      return (Date.now() - wx._fetchedAt) > 5 * 60 * 60 * 1000 ? 'stale' : 'cached';
    }
    return 'none';
  }
  return 'none';
};;

globalThis.tdEnvLocOptions = function tdEnvLocOptions(state) {
  var out = [];
  if (!state) return out;
  var originLabel = tdEnvSelectedLocLabel(state, 'origin');
  if (state.origin && originLabel) {
    out.push({ key: 'origin',
      label: '🏠 ' + tdI18nText('designer.env.loc.home', 'Home') + ' — ' + originLabel });
  }
  if (state.destination) {
    var dLabel = tdEnvSelectedLocLabel(state, 'destination');
    if (dLabel) {
      out.push({ key: 'destination',
        label: '🏔️ ' + tdI18nText('designer.env.loc.dest', 'Destination') + ' — ' + dLabel });
    }
  }
  if (state.destinations && state.destinations.length) {
    for (var i = 0; i < state.destinations.length; i++) {
      var wName = state.destinations[i];
      if (!wName) continue;
      out.push({ key: 'destination-' + (i + 1),
        label: '⛰️ ' + tdI18nText('designer.env.loc.waypoint', 'Waypoint') + ' — ' + wName });
    }
  }
  return out;
};;

globalThis.tdEnvComputeBestTimes = function tdEnvComputeBestTimes(sun, state) {
  if (!sun || !state.startDate) return null;
  var start = new Date(state.startDate);
  var dayStart = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  var fmt = function (mins) {
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  };
  return { depart: fmt(sun.sunrise + 15), arrive: fmt(sun.sunset - 30) };
};;

globalThis.tdEnvWindowAggregate = function tdEnvWindowAggregate(state, wxRaw, wxAll) {
  // Multi-day window summary (user requirement): for trips spanning 2+ days
  // the Conditions banner switches to a window aggregate — coldest low,
  // warmest high and peak wind across the whole window, plus a date range
  // label ("Aug 23–27"). Real per-day data comes from the raw weather
  // payload's days[] (actualLow/actualHigh/peak.wind); when that is
  // unavailable (demo/seasonal payloads without a days array) the current
  // payload anchors a ± range and the seasonal sample covers the last-resort
  // case, so the line never reads "—". Returns null for single-day trips.
  if (!state || !state.startDate) return null;
  var daysCount = Math.max(1, Math.ceil(typeof state.durationDays === 'number' ? state.durationDays : 1));
  if (daysCount < 2) return null;
  var start = new Date(state.startDate);
  if (isNaN(start.getTime())) return null;
  var lows = [], highs = [], winds = [], rains = [], hums = [];
  var rawDays = (wxRaw && Array.isArray(wxRaw.days)) ? wxRaw.days : [];
  for (var i = 0; i < rawDays.length && i < daysCount; i++) {
    var d = rawDays[i];
    if (!d || typeof d !== 'object') continue;
    if (typeof d.actualLow === 'number') lows.push(d.actualLow);
    if (typeof d.actualHigh === 'number') highs.push(d.actualHigh);
    var w = null;
    if (d.peak && typeof d.peak.wind === 'number') w = d.peak.wind;
    else if (d.start && typeof d.start.wind === 'number') w = d.start.wind;
    if (w != null) winds.push(w);
    // Tile ranges (user request): every metric becomes a range for
    // multi-day trips. Per-day slot values (start/peak/cold — the canonical
    // WeatherSlot shape: wind km/h, rain = precipitation probability %,
    // humidity %) feed min/max across the window.
    var daySlots = [d.start, d.peak, d.cold].filter(function (s) { return s && typeof s === 'object'; });
    for (var si = 0; si < daySlots.length; si++) {
      var s = daySlots[si];
      if (typeof s.wind === 'number') winds.push(s.wind);
      if (typeof s.rain === 'number') rains.push(s.rain);
      if (typeof s.humidity === 'number') hums.push(s.humidity);
    }
  }
  var lo = null, hi = null, wind = null;
  var windLo = null, windHi = null, rainLo = null, rainHi = null, humLo = null, humHi = null;
  if (lows.length && highs.length) {
    lo = Math.min.apply(null, lows);
    hi = Math.max.apply(null, highs);
  }
  if (winds.length) { wind = Math.max.apply(null, winds); windLo = Math.min.apply(null, winds); windHi = Math.max.apply(null, winds); }
  if (rains.length) { rainLo = Math.min.apply(null, rains); rainHi = Math.max.apply(null, rains); }
  if (hums.length) { humLo = Math.min.apply(null, hums); humHi = Math.max.apply(null, hums); }
  if (lo == null && wxAll && typeof wxAll.temp === 'number') { lo = wxAll.temp - 8; hi = wxAll.temp + 5; }
  if (lo == null) {
    // Deterministic seasonal fallback (same formula as the inspector's
    // seasonal sample) across each day of the window.
    var d0 = new Date(start.getFullYear(), 0, 0);
    lo = Infinity; hi = -Infinity;
    for (var k = 0; k < daysCount; k++) {
      var day = new Date(start.getTime() + k * 86400000);
      var doy = Math.floor((day - d0) / 86400000);
      var season = Math.sin((doy - 80) / 365 * 2 * Math.PI);
      var avg = Math.round(8 + season * 10);
      lo = Math.min(lo, avg - 8);
      hi = Math.max(hi, avg + 5);
    }
  }
  if (wind == null && wxAll && typeof wxAll.wind === 'number') wind = wxAll.wind;
  var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var end = new Date(start.getTime() + (daysCount - 1) * 86400000);
  var dateRange = months[start.getMonth()] + ' ' + start.getDate() + '–'
    + (end.getMonth() === start.getMonth() ? '' : months[end.getMonth()] + ' ') + end.getDate();
  return {
    dateRange: dateRange,
    lo: Math.round(lo),
    hi: Math.round(hi),
    wind: wind != null ? Math.round(wind) : null,
    windLo: windLo != null ? Math.round(windLo) : null,
    windHi: windHi != null ? Math.round(windHi) : null,
    rainLo: rainLo != null ? Math.round(rainLo) : null,
    rainHi: rainHi != null ? Math.round(rainHi) : null,
    humLo: humLo != null ? Math.round(humLo) : null,
    humHi: humHi != null ? Math.round(humHi) : null,
    days: daysCount
  };
};;

globalThis.tdEnvRelativeDayLabel = function tdEnvRelativeDayLabel(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var diff = Math.round((day.getTime() - today.getTime()) / 86400000);
  if (diff <= 0) return '';
  if (diff === 1) return tdI18nText('designer.env.day.tomorrow', 'tomorrow');
  if (diff === 2) return tdI18nText('designer.env.day.inDays', 'in 2 days').replace('{n}', '2');
  var locale = (typeof window !== 'undefined' && window.__tripDesignerLocale === 'es') ? 'es-ES' : 'en-US';
  try {
    return d.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  } catch (_) {
    return String(d.getDate()) + '/' + String(d.getMonth() + 1);
  }
};;

globalThis.tdEnvGradeValue = function tdEnvGradeValue(el, value, type) {
  if (!el || typeof value !== 'number') return;
  el.classList.add(type === 'temp' ? 'td-env-temp-grad' : 'td-env-wind-grad');
};;

globalThis.tdEnvDeriveRisks = function tdEnvDeriveRisks(state) {
  var out = [];
  var seen = {};
  var push = function (a) {
    if (!a) return;
    var sev = a.severity;
    if (sev !== 'high' && sev !== 'med') return;
    var t = String(a.title || a.label || '').trim();
    if (!t || seen[t]) return;
    seen[t] = true;
    out.push({ icon: a.icon || (sev === 'high' ? '🚩' : '⚠️'), label: t, severity: sev });
  };
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveAdvisories === 'function' &&
        typeof window.atReadTripDraft === 'function') {
      var adv = window.atDeriveAdvisories(window.atReadTripDraft());
      if (Array.isArray(adv)) {
        for (var i = 0; i < adv.length; i++) push(adv[i]);
        if (out.length) return out;
      }
    }
  } catch (_) { /* fall through */ }
  try {
    if (typeof window !== 'undefined' && window.InsightsWidgetAdvisories &&
        typeof window.InsightsWidgetAdvisories.derive === 'function') {
      var wData = null;
      if (typeof window.InsightsWidgetAdvisories.fetch === 'function') {
        try { wData = window.InsightsWidgetAdvisories.fetch(state); } catch (_) {}
      }
      var adv2 = window.InsightsWidgetAdvisories.derive(state, wData);
      if (Array.isArray(adv2)) {
        for (var j = 0; j < adv2.length; j++) {
          push({ title: adv2[j].title, icon: adv2[j].icon, severity: adv2[j].severity || 'med' });
        }
        if (out.length) return out;
      }
    }
  } catch (_) { /* fall through */ }
  return out;
};;

globalThis.tdToggleRisksCard = function tdToggleRisksCard(card) {
  if (!card || !card.classList) return;
  var collapsed = card.classList.toggle('collapsed');
  var hdr = card.querySelector ? card.querySelector('#td-env-risks-toggle') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
};;

globalThis.tdToggleEnvCard = function tdToggleEnvCard(card) {
  if (!card || !card.classList) return;
  var collapsed = card.classList.toggle('collapsed');
  var hdr = card.querySelector ? card.querySelector('#td-env-head-toggle') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
};;

globalThis.tdToggleSunCard = function tdToggleSunCard(card) {
  if (!card || !card.classList) return;
  var collapsed = card.classList.toggle('collapsed');
  var hdr = card.querySelector ? card.querySelector('#td-env-sun-toggle') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
};;

globalThis.tdInspSetText = function tdInspSetText(inspRoot, bindKey, text) {
  if (!inspRoot || typeof inspRoot.querySelector !== 'function') return;
  var el = inspRoot.querySelector('[data-bind="' + bindKey + '"]');
  if (el) el.textContent = text;
};;

globalThis.tdInspSetFakeForecast = function tdInspSetFakeForecast(inspRoot, state) {
  // Seed deterministic fake forecast from the start date + duration.
  var seed = (state.startDate || '2026-08') + '|' + (state.durationDays || 4);
  var h = tdPseudoHash(seed);
  tdInspSetText(inspRoot, 'insp-fc-high',  (12 + (h % 12)) + '°C');
  tdInspSetText(inspRoot, 'insp-fc-low',   (-6 + (h % 14)) + '°C');
  tdInspSetText(inspRoot, 'insp-fc-wind',  (5 + (h % 35)) + ' km/h');
  tdInspSetText(inspRoot, 'insp-fc-rain',  (h % 61) + '%');
  tdInspSetText(inspRoot, 'insp-fc-sunrise', tdPseudoTime(h, 0));
  tdInspSetText(inspRoot, 'insp-fc-sunset',  tdPseudoTime(h, 1));
};;

globalThis.tdInspClearForecast = function tdInspClearForecast(inspRoot) {
  var cells = ['high', 'low', 'wind', 'rain', 'sunrise', 'sunset'];
  for (var i = 0; i < cells.length; i++) {
    tdInspSetText(inspRoot, 'insp-fc-' + cells[i], '—');
  }
};;
