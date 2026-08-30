/**
 * js/point-forecast.mjs — In-app point forecast for waypoints (PR-TF.27)
 * ======================================================================
 * Free Open-Meteo forecast API, no key (same provider/terms relationship
 * as the PR-TF.27 rain overlay — see the trail-features audit doc for the
 * non-commercial + attribution notes). Replaces the old "open
 * OpenWeatherMap in a new tab" waypoint action with an in-app summary:
 * current conditions + a 3-hour horizon.
 *
 * Structure mirrors js/safety-beacon.mjs:
 *   - Pure helpers (forecastUrl/parseForecast/codeKind/summarize) are
 *     unit-tested in Node.
 *   - `openForecastDialog(opts)` is a self-contained overlay (safety-beacon
 *     style): no DOM at module load, all strings via `opts.labels` so the
 *     host (MapPanel) owns i18n through the flat-key dict.
 *
 * GAS include-pipeline safe (no ESM statements): attaches `window.PointForecast`
 * and mirrors the public API for Node tests via the `module.exports` guard.
 */
(function () {
  'use strict';

  var API_BASE = 'https://api.open-meteo.com/v1/forecast';

  /** Build the Open-Meteo forecast URL for a lat/lon. */
  function forecastUrl(lat, lon) {
    var la = Number(lat), lo = Number(lon);
    if (!isFinite(la) || !isFinite(lo)) return '';
    return API_BASE
      + '?latitude=' + la + '&longitude=' + lo
      + '&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m'
      + '&hourly=temperature_2m,precipitation_probability,weather_code'
      + '&forecast_days=1&timezone=auto';
  }

  /**
   * Map an Open-Meteo WMO weather code to a coarse band key the host can
   * translate: 'clear' | 'clouds' | 'fog' | 'drizzle' | 'rain' | 'snow' |
   * 'showers' | 'thunder' | '' (unknown).
   */
  function codeKind(code) {
    var c = Number(code);
    if (!isFinite(c)) return '';
    if (c === 0) return 'clear';
    if (c >= 1 && c <= 3) return 'clouds';
    if (c === 45 || c === 48) return 'fog';
    if (c >= 51 && c <= 57) return 'drizzle';
    if (c >= 61 && c <= 67) return 'rain';
    if (c >= 71 && c <= 77) return 'snow';
    if (c >= 80 && c <= 86) return 'showers';
    if (c >= 95 && c <= 99) return 'thunder';
    return '';
  }

  /**
   * Normalize a forecast API response. Returns
   *   { tempC, feelsC, precipMm, windKmh, code, kind, time,
   *     hourly: [{ time, tempC, precipProb, kind }...] }   (next 12 entries)
   * or null when the payload is unusable.
   */
  function parseForecast(json) {
    if (!json || typeof json !== 'object') return null;
    var cur = json.current || {};
    var tempC = Number(cur.temperature_2m);
    var feelsC = Number(cur.apparent_temperature);
    var precipMm = Number(cur.precipitation);
    var windKmh = Number(cur.wind_speed_10m);
    var code = Number(cur.weather_code);
    if (!isFinite(tempC)) return null;

    var hourly = [];
    var h = json.hourly || {};
    var times = Array.isArray(h.time) ? h.time : [];
    var temps = Array.isArray(h.temperature_2m) ? h.temperature_2m : [];
    var probs = Array.isArray(h.precipitation_probability) ? h.precipitation_probability : [];
    var codes = Array.isArray(h.weather_code) ? h.weather_code : [];
    var cap = Math.min(12, times.length);
    for (var i = 0; i < cap; i++) {
      var tC = Number(temps[i]);
      if (!isFinite(tC)) continue;
      hourly.push({
        time: String(times[i] || ''),
        tempC: tC,
        precipProb: isFinite(Number(probs[i])) ? Number(probs[i]) : 0,
        kind: codeKind(codes[i]),
      });
    }

    return {
      tempC: tempC,
      feelsC: isFinite(feelsC) ? feelsC : tempC,
      precipMm: isFinite(precipMm) ? precipMm : 0,
      windKmh: isFinite(windKmh) ? windKmh : 0,
      code: isFinite(code) ? code : -1,
      kind: codeKind(code),
      time: String(cur.time || ''),
      hourly: hourly,
    };
  }

  /**
   * Compact 3-hour horizon summary for the dialog body: for each of the
   * next up-to-3 hours, "{HH:00} {kind label} · {temp}° · {precip}%".
   * Pure (no labels needed) — the host builds display strings from it.
   */
  function summarize(fc) {
    if (!fc) return [];
    return fc.hourly.slice(0, 3).map(function (h) {
      var hh = '';
      var m = /T(\d{2}):/.exec(String(h.time));
      if (m) hh = m[1] + ':00';
      return {
        hour: hh,
        kind: h.kind,
        tempC: h.tempC,
        precipProb: h.precipProb,
      };
    });
  }

  // ── Overlay UI (safety-beacon style; strings via opts.labels) ────────

  var PF_CSS = ''
    + '.pf-overlay{position:fixed;inset:0;z-index:12000;display:flex;align-items:center;justify-content:center;'
    + 'background:rgba(8,12,20,.55);padding:16px;}'
    + '.pf-dialog{background:var(--surface,#141b2b);border:1px solid var(--border,#2a3550);border-radius:14px;'
    + 'box-shadow:0 18px 50px rgba(0,0,0,.45);max-width:340px;width:100%;padding:18px;'
    + 'font-family:var(--font-body,Inter,system-ui,sans-serif);color:var(--text-primary,#e8edf7);}'
    + '.pf-hdr{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;}'
    + '.pf-title{font-family:var(--font-heading,Sora,system-ui);font-weight:600;font-size:15px;}'
    + '.pf-close{background:none;border:0;color:var(--text-tertiary,#8b96ad);font-size:16px;cursor:pointer;'
    + 'width:36px;height:36px;border-radius:8px;}'
    + '.pf-close:hover{background:rgba(255,255,255,.08);color:var(--text-primary,#e8edf7);}'
    + '.pf-close:focus-visible{outline:2px solid var(--accent,#60a5fa);outline-offset:1px;}'
    + '.pf-cur{display:flex;align-items:baseline;gap:10px;margin-bottom:6px;}'
    + '.pf-temp{font-family:var(--font-heading,Sora,system-ui);font-size:34px;font-weight:600;line-height:1;}'
    + '.pf-kind{font-size:14px;color:var(--text-secondary,#b6c0d4);}'
    + '.pf-meta{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 14px;}'
    + '.pf-chip{background:rgba(255,255,255,.06);border:1px solid var(--border,#2a3550);border-radius:999px;'
    + 'padding:3px 10px;font-size:12px;color:var(--text-secondary,#b6c0d4);}'
    + '.pf-hr{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;'
    + 'color:var(--text-tertiary,#8b96ad);margin:0 0 8px;}'
    + '.pf-row{display:flex;align-items:center;justify-content:space-between;padding:6px 0;'
    + 'border-top:1px solid rgba(255,255,255,.05);font-size:13px;}'
    + '.pf-row b{font-weight:600;}'
    + '.pf-foot{margin-top:12px;font-size:11px;color:var(--text-tertiary,#8b96ad);}'
    + '.pf-err{padding:18px 6px;text-align:center;color:var(--text-secondary,#b6c0d4);}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _label(opts, key, fallback) {
    return (opts && opts.labels && opts.labels[key]) || fallback;
  }

  function _kindLabel(opts, kind) {
    return _label(opts, 'kind_' + (kind || ''), kind || '');
  }

  function _round(v) { return Math.round(Number(v) * 10) / 10; }

  /** Build the dialog body for a parsed forecast. */
  function renderBody(fc, opts) {
    if (!fc) {
      return '<div class="pf-err">' + _esc(_label(opts, 'error', 'Forecast unavailable — try again later.')) + '</div>';
    }
    var kind = _kindLabel(opts, fc.kind) || _esc(_label(opts, 'kind_unknown', '—'));
    var rows = summarize(fc).map(function (s) {
      return '<div class="pf-row"><span>' + _esc(s.hour || '—') + ' · ' + _esc(_kindLabel(opts, s.kind)) + '</span>'
        + '<b>' + _round(s.tempC) + '°' + (s.precipProb > 0
          ? ' · ' + Math.round(s.precipProb) + '%' : '') + '</b></div>';
    }).join('');
    if (!rows) rows = '<div class="pf-row"><span>' + _esc(_label(opts, 'noHourly', 'No hourly data')) + '</span></div>';
    return '<div class="pf-cur"><span class="pf-temp">' + _round(fc.tempC) + '°</span>'
      + '<span class="pf-kind">' + kind + '</span></div>'
      + '<div class="pf-meta">'
      + '<span class="pf-chip">' + _esc(_label(opts, 'feels', 'Feels')) + ' ' + _round(fc.feelsC) + '°</span>'
      + '<span class="pf-chip">' + _esc(_label(opts, 'wind', 'Wind')) + ' ' + Math.round(fc.windKmh) + ' km/h</span>'
      + '<span class="pf-chip">' + _esc(_label(opts, 'precip', 'Precip')) + ' ' + _round(fc.precipMm) + ' mm</span>'
      + '</div>'
      + '<p class="pf-hr">' + _esc(_label(opts, 'nextHours', 'Next 3 hours')) + '</p>'
      + rows
      + '<p class="pf-foot">' + _esc(_label(opts, 'credit', 'Forecast by Open-Meteo (free, no key)')) + '</p>';
  }

  var _cssInjected = false;
  // Inject the overlay stylesheet once (safety-beacon pattern). Without this
  // the dialog renders unstyled — no fixed positioning — so it appears to
  // "not work" when opened from the waypoint menu.
  function _ensureCss() {
    if (_cssInjected || typeof document === 'undefined') return;
    try {
      if (document.getElementById('pf-css')) { _cssInjected = true; return; }
      var style = document.createElement('style');
      style.id = 'pf-css';
      style.textContent = PF_CSS;
      (document.head || document.documentElement).appendChild(style);
      _cssInjected = true;
    } catch (_) { /* best-effort */ }
  }

  /**
   * Open the point-forecast dialog. opts: { lat, lon, labels, fetchImpl }.
   * Returns a close() function; idempotent (replaces any open dialog).
   */
  function openForecastDialog(opts) {
    opts = opts || {};
    _ensureCss();
    var prev = document.getElementById('pf-overlay');
    if (prev && prev.parentNode) prev.parentNode.removeChild(prev);
    var overlay = document.createElement('div');
    overlay.className = 'pf-overlay';
    overlay.id = 'pf-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', _label(opts, 'title', 'Point forecast'));
    overlay.innerHTML = '<div class="pf-dialog">'
      + '<div class="pf-hdr"><span class="pf-title">' + _esc(_label(opts, 'title', 'Point forecast')) + '</span>'
      + '<button type="button" class="pf-close" aria-label="' + _esc(_label(opts, 'close', 'Close')) + '">✕</button></div>'
      + '<div class="pf-body">' + _esc(_label(opts, 'loading', 'Loading forecast…')) + '</div>'
      + '</div>';
    document.body.appendChild(overlay);

    var closeBtn = overlay.querySelector('.pf-close');
    var bodyEl = overlay.querySelector('.pf-body');

    function close() {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      document.removeEventListener('keydown', onKey, true);
      var was = document.activeElement;
      if (was && was === overlay || (overlay.contains && overlay.contains(was))) {
        var restore = opts._restoreFocus;
        if (restore && restore.focus) restore.focus();
      }
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
    }
    closeBtn.addEventListener('click', close);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onKey, true);
    closeBtn.focus();

    var fetcher = (opts && typeof opts.fetchImpl === 'function')
      ? opts.fetchImpl : (typeof fetch === 'function' ? fetch : null);
    var url = forecastUrl(opts.lat, opts.lon);
    if (!url || !fetcher) {
      bodyEl.innerHTML = renderBody(null, opts);
      return close;
    }
    fetcher(url)
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (json) { bodyEl.innerHTML = renderBody(parseForecast(json), opts); })
      .catch(function () { bodyEl.innerHTML = renderBody(null, opts); });
    return close;
  }

  var api = {
    API_BASE: API_BASE,
    forecastUrl: forecastUrl,
    codeKind: codeKind,
    parseForecast: parseForecast,
    summarize: summarize,
    openForecastDialog: openForecastDialog,
  };

  if (typeof window !== 'undefined') {
    // Sanctioned bridge (scripts/window-namespace-repo-baseline.json): the
    // classic/ESM MapPanel seam reads window.PointForecast.
    window.PointForecast = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
