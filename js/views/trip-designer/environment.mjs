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
  var fetchedKey = (typeof window !== 'undefined') ? window.__tdForecastOrigin : null;
  if (!fetchedKey) return true;
  var locPayload = tdResolveForecastLocation(state);
  var locKey = (typeof locPayload === 'string')
    ? String(locPayload).trim().toLowerCase()
    : (locPayload ? (locPayload.lat + ',' + locPayload.lon).toLowerCase() : '');
  return !!locKey && fetchedKey === locKey;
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
      return !!locKey && String(wx._locKey).toLowerCase() === locKey;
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
