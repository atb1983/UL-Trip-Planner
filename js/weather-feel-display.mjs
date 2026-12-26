/**
 * Shared helpers for displaying weather "feels like" / Trip Dialed Real Feel.
 * Respects td_weather_feel_mode (window.getWeatherFeelMode): "tripdialer" (default)
 * prefers effectiveC/Real Feel, "openweather" prefers provider feels-like.
 */

function _num(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (typeof v === 'string') {
    var m = v.match(/-?\d+(?:[.,]\d+)?/);
    if (m) { var n = parseFloat(m[0].replace(',', '.')); return isFinite(n) ? n : null; }
  }
  return null;
}

export function getWeatherFeelMode() {
  try {
    if (typeof window !== 'undefined' && typeof window.getWeatherFeelMode === 'function') {
      return window.getWeatherFeelMode() === 'openweather' ? 'openweather' : 'tripdialer';
    }
  } catch (_) {}
  return 'tripdialer';
}

export function readProviderFeel(slot) {
  if (!slot || typeof slot !== 'object') return null;
  var n = _num(slot.feel);
  if (n == null) n = _num(slot.feelsC);
  if (n == null) n = _num(slot.feelsLike);
  if (n == null) n = _num(slot.feels_like);
  if (n == null) n = _num(slot.apparentTemperature);
  if (n == null) n = _num(slot.apparentTemp);
  if (n == null && slot.main) n = _num(slot.main.feels_like);
  return n;
}

export function readAirTemp(slot) {
  if (!slot || typeof slot !== 'object') return null;
  var n = _num(slot.temp);
  if (n == null) n = _num(slot.tempC);
  if (n == null && slot.main) n = _num(slot.main.temp);
  return n;
}

export function readEffectiveTemp(slot) {
  if (!slot || typeof slot !== 'object') return null;
  return _num(slot.effectiveC);
}

export function resolveFeelDisplay(slot, opts) {
  opts = opts || {};
  var mode = getWeatherFeelMode();
  var airC = readAirTemp(slot);
  var providerFeelC = readProviderFeel(slot);
  var activeC = readEffectiveTemp(slot);
  var useActive = mode === 'tripdialer' && activeC != null;
  var valueC = useActive ? activeC : (providerFeelC != null ? providerFeelC : (activeC != null ? activeC : airC));
  return {
    mode: mode,
    kind: useActive ? 'active' : 'feels',
    valueC: valueC,
    airC: airC,
    providerFeelC: providerFeelC,
    activeC: activeC,
    effectiveMeta: slot && slot.effectiveMeta ? slot.effectiveMeta : null,
    showActive: useActive,
    showProviderFeels: !useActive && providerFeelC != null
  };
}

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function _t(key, fallback, vars) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key, vars);
      if (v && v !== key) return v;
    }
  } catch (_) {}
  if (vars && fallback) {
    Object.keys(vars).forEach(function (k) {
      fallback = String(fallback).replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]));
    });
  }
  return fallback || key;
}

function _providerName() {
  try {
    var src = (typeof window !== 'undefined' && typeof window.getWeatherSource === 'function') ? window.getWeatherSource() : 'live';
    if (src === 'weathernext') return _t('panel.weather.source.weathernext', 'WeatherNext (Google)');
  } catch (_) {}
  return _t('panel.weather.source.live', 'OpenWeatherMap');
}

function _fmtTemp(v) { return (typeof v === 'number' && isFinite(v)) ? (Math.round(v) + '°') : '—'; }
function _fmtDelta(v) {
  if (typeof v !== 'number' || !isFinite(v) || Math.abs(v) < 0.05) return '';
  var n = Math.round(v * 10) / 10;
  var s = (Math.abs(n - Math.round(n)) < 0.001 ? String(Math.round(n)) : n.toFixed(1));
  return (n > 0 ? '+' : '') + s + '°';
}
function _svg(kind) {
  var common = 'class="fcx-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
  if (kind === 'air') return '<svg ' + common + '><path d="M14 14.8V5.5a2 2 0 1 0-4 0v9.3a4 4 0 1 0 4 0Z"></path><path d="M10 9h4"></path></svg>';
  if (kind === 'feels') return '<svg ' + common + '><path d="M12 3v14"></path><path d="M8.5 13.5a3.5 3.5 0 1 0 7 0c0-1.4-.8-2.4-2-3.1V6a1.5 1.5 0 1 0-3 0v4.4c-1.2.7-2 1.7-2 3.1Z"></path><path d="M5 8c1.2-1.2 2.8-1.2 4 0"></path><path d="M15 8c1.2-1.2 2.8-1.2 4 0"></path></svg>';
  if (kind === 'active') return '<svg ' + common + '><path d="M13 2 4 14h6l-1 8 9-12h-6z"></path></svg>';
  if (kind === 'wind') return '<svg ' + common + '><path d="M3 8h10a3 3 0 1 0-3-3"></path><path d="M4 12h13a3 3 0 1 1-3 3"></path><path d="M2 16h7"></path></svg>';
  if (kind === 'sun') return '<svg ' + common + '><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2.5"></path><path d="M12 19.5V22"></path><path d="M4.9 4.9l1.8 1.8"></path><path d="M17.3 17.3l1.8 1.8"></path><path d="M2 12h2.5"></path><path d="M19.5 12H22"></path><path d="M4.9 19.1l1.8-1.8"></path><path d="M17.3 6.7l1.8-1.8"></path></svg>';
  if (kind === 'ground') return '<svg ' + common + '><path d="M3 18h18"></path><path d="M6 18l2.5-5 2.5 3 2-4 5 6"></path></svg>';
  if (kind === 'trend') return '<svg ' + common + '><path d="M4 18h16"></path><path d="M6 15l4-4 3 3 5-6"></path><path d="M14 8h4v4"></path></svg>';
  if (kind === 'humidity') return '<svg ' + common + '><path d="M12 3s5 5.2 5 9a5 5 0 0 1-10 0c0-3.8 5-9 5-9Z"></path></svg>';
  if (kind === 'terrain') return '<svg ' + common + '><path d="M3 18 9 8l4 5 2-2 6 7"></path><path d="M3 18h18"></path></svg>';
  if (kind === 'wet') return '<svg ' + common + '><path d="M7 17a4 4 0 0 1 0-8 5 5 0 0 1 9.7 1.5A3.5 3.5 0 0 1 16 17Z"></path><path d="M8 20l1-2"></path><path d="M12 21l1-2"></path><path d="M16 20l1-2"></path></svg>';
  return '<svg ' + common + '><circle cx="12" cy="12" r="8"></circle></svg>';
}

export function showRealFeelExplanation(data) {
  data = data || {};
  var title = _t('widget.forecast.activeExplainDialogTitle', 'Why “Trip Dialed Real Feel”?');
  var intro = _t('widget.forecast.activeExplainIntroSimple', 'Trip Dialed Real Feel adjusts for conditions and movement, so it can differ from air temperature and feels-like.');
  var providerName = _providerName();
  var airLabel = providerName + ' — ' + _t('widget.forecast.activeExplainAirTemp', 'Air temperature');
  var feelsLabel = providerName + ' — ' + _t('widget.forecast.activeExplainProviderFeels', 'Feels like');
  var realFeelLabel = _t('widget.forecast.activeExplainRealFeel', 'Trip Dialed Real Feel');
  var rows = [
    { ico: _svg('air'), label: airLabel, sub: _t('widget.forecast.activeExplainAirSub', 'Normal temperature'), value: _fmtTemp(data.airC), accent: false },
    { ico: _svg('feels'), label: feelsLabel, value: _fmtTemp(data.providerFeelC != null ? data.providerFeelC : data.feelsC), accent: false },
    { ico: _svg('active'), label: realFeelLabel, value: _fmtTemp(data.activeC), accent: true }
  ];
  var detailsHtml = '<div style="display:grid;gap:8px;">';
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    detailsHtml += '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid ' + (row.accent ? 'rgba(34,211,238,0.22)' : 'rgba(148,163,184,0.14)') + ';border-radius:12px;background:' + (row.accent ? 'rgba(34,211,238,0.08)' : 'rgba(255,255,255,0.02)') + ';">'
      + '<div style="display:flex;align-items:center;gap:10px;min-width:0;">'
      + '<span style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;color:' + (row.accent ? 'var(--accent,#22d3ee)' : 'var(--text-secondary,#94a3b8)') + ';background:rgba(148,163,184,0.08);flex:0 0 auto;">' + row.ico + '</span>'
      + '<span style="display:flex;flex-direction:column;min-width:0;">'
      + '<span style="font-size:13px;color:var(--text-secondary,#cbd5e1);line-height:1.25;">' + _esc(row.label) + '</span>'
      + (row.sub ? '<span style="font-size:11px;color:var(--text-tertiary,#94a3b8);line-height:1.2;">' + _esc(row.sub) + '</span>' : '')
      + '</span></div>'
      + '<strong style="font-size:16px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;">' + _esc(row.value) + '</strong></div>';
  }
  detailsHtml += '</div>';
  var meta = data.effectiveMeta || null;
  var deltas = meta && meta.deltas ? meta.deltas : null;
  if (deltas) {
    var defs = [
      ['windC', _t('widget.forecastFull.deltaWind', 'wind'), 'wind'],
      ['solarC', _t('widget.forecastFull.deltaSun', 'sun'), 'sun'],
      ['groundC', _t('widget.forecastFull.deltaGround', 'ground'), 'ground'],
      ['trajectoryC', _t('widget.forecastFull.deltaTrend', 'trend'), 'trend'],
      ['humidityC', _t('widget.forecastFull.deltaHumidity', 'humidity'), 'humidity'],
      ['terrainC', _t('widget.forecastFull.deltaTerrain', 'terrain'), 'terrain'],
      ['wetC', _t('widget.forecastFull.deltaWet', 'wet'), 'wet'],
      ['acclimationC', _t('widget.forecastFull.deltaAcclimation', 'acclimation'), 'ground']
    ];
    var chips = '';
    for (var di = 0; di < defs.length; di++) {
      var dv = _fmtDelta(deltas[defs[di][0]]);
      if (!dv) continue;
      var neg = String(dv).charAt(0) === '-';
      chips += '<span style="display:inline-flex;align-items:center;gap:6px;padding:6px 9px;border-radius:999px;background:' + (neg ? 'rgba(56,189,248,0.10)' : 'rgba(251,191,36,0.10)') + ';border:1px solid ' + (neg ? 'rgba(56,189,248,0.20)' : 'rgba(251,191,36,0.20)') + ';font:600 11px var(--font-mono,monospace);color:var(--text-primary,#e2e8f0);white-space:nowrap;">'
        + '<span style="display:inline-flex;align-items:center;color:' + (neg ? '#7dd3fc' : '#fcd34d') + ';">' + _svg(defs[di][2]) + '</span>'
        + _esc(defs[di][1] + ' ' + dv) + '</span>';
    }
    if (chips) {
      detailsHtml += '<div style="display:flex;flex-direction:column;gap:8px;">'
        + '<div style="display:flex;align-items:center;gap:6px;font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.05em;">'
        + '<span style="display:inline-flex;align-items:center;color:var(--accent,#22d3ee);">' + _svg('active') + '</span>'
        + '<span>' + _esc(_t('widget.forecast.activeExplainAdjustments', 'Adjustments')) + '</span>'
        + '<span style="font-weight:600;text-transform:none;letter-spacing:0;color:var(--text-tertiary,#94a3b8);">· ' + _esc(realFeelLabel) + '</span></div>'
        + '<div style="display:flex;flex-wrap:wrap;gap:8px;">' + chips + '</div></div>';
    }
  }
  var bodyHtml = '<div style="font-size:13px;line-height:1.5;color:var(--text-primary,#e2e8f0);display:flex;flex-direction:column;gap:12px;">'
    + '<p style="margin:0;color:var(--text-secondary,#94a3b8);">' + _esc(intro) + '</p>' + detailsHtml + '</div>';
  try {
    if (typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
      window.globalShowSharedModal({ id: 'fc-active-temp-explain', title: title, bodyHtml: bodyHtml });
      return;
    }
  } catch (_) {}
}

// Expose for non-module/classic consumers.
try { if (typeof window !== 'undefined') window.WeatherFeelDisplay = { getWeatherFeelMode, readProviderFeel, readAirTemp, readEffectiveTemp, resolveFeelDisplay, showRealFeelExplanation }; } catch (_) {}
