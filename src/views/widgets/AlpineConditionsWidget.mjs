/**
 * AlpineConditionsWidget.mjs — Alpine Conditions & Summit Lapse Rate widget.
 * =========================================================================
 * Belongs to the Weather plugin and complies with BaseWidget chrome & contracts.
 *
 * Displays:
 *   - BaseWidget header with emoji, auto-translated title, and lapse badge
 *   - Collapsible mini-preview for collapsed/overview state ([data-widget-state="mini"])
 *   - Dual-View Toggle:
 *       1. Compact Dual Telemetry Cards (Trailhead Base vs. Target Altitude) [Default]
 *       2. Interactive Mountain Elevation Profile & Isotherm Boundary SVG Track
 *   - Dynamic Environmental Lapse Rate physics engine (-6.5°C / 1,000m)
 *   - Apparent Wind Chill hero calculation, barometric pressure (hPa), and effective O2%
 *   - Altitude scrubber slider (1,420m – 4,421m) & quick target chips
 *   - Degraded / demo mode fallback when OpenWeather API key is not present
 *
 * Mount contract:
 *   window.mountAlpineConditionsWidget(slotEl, props)
 *   window.unmountAlpineConditionsWidget(slotEl)
 *   window.refreshAlpineConditionsWidget(slotEl, data)
 *
 * ESM module (PR-R4.5 Slice 1) with window bridge attachments.
 */

'use strict';

var AC_CSS = ''
  + '.alpine-conditions-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
  + '.ac-mini-preview{display:none;align-items:center;justify-content:space-between;gap:8px;padding:6px 4px;font-size:11px;font-family:var(--font-mono,monospace);}'
  + '.ac-mini-capsule{display:flex;align-items:center;gap:5px;background:rgba(255,255,255,0.04);padding:3px 8px;border-radius:var(--radius-sm,6px);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));}'
  + '[data-widget-state="mini"] .ac-body{display:none!important;}'
  + '[data-widget-state="mini"] .ac-mini-preview{display:flex!important;}'
  + '.ac-body{display:flex;flex-direction:column;gap:10px;margin-top:4px;}'
  + '.ac-top-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}'    // The view toggle is a canonical header action (round .widget-action-btn,
    // same slot as the Forecast mode switcher) — only the pressed tint is
    // local; the shell owns shape/hover/focus.
    // margin:0 + box-sizing — neutralize the legacy unscoped `_forms.css`
    // `button { margin-top: 25px }` leak (same neutralizer Forecast adds to
    // .fc-mode-btn): .widget .widget-action-btn never sets margin-top, so
    // without this the 🏔️ button drops out of the header row (user request:
    // "pushed downwards").
  + '.ac-view-toggle-btn{margin:0;box-sizing:border-box;}'
  + '.ac-view-toggle-btn.active{background:rgba(16,185,129,0.2);border-color:var(--success,#10b981);color:var(--success,#10b981);}'
  + '.ac-pill-badge{font-size:10.5px;font-family:var(--font-mono,monospace);color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.04);padding:2px 8px;border-radius:4px;border:1px solid var(--border-subtle,rgba(255,255,255,0.08));}'
  + '.ac-telemetry-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;}'
  + '.ac-box{background:rgba(15,23,42,0.6);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-lg,12px);padding:14px;display:flex;flex-direction:column;gap:7px;position:relative;backdrop-filter:blur(10px);box-shadow:0 4px 18px rgba(0,0,0,0.3);}'
  + '.ac-box.base{border-color:rgba(6,182,212,0.3);background:linear-gradient(135deg,rgba(6,182,212,0.07) 0%,rgba(15,23,42,0.7) 100%);}'
  + '.ac-box.summit{border-color:rgba(245,158,11,0.35);background:linear-gradient(135deg,rgba(245,158,11,0.08) 0%,rgba(15,23,42,0.7) 100%);}'
  + '.ac-box-head{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:800;}'
  + '.ac-box-temp{font-family:var(--font-display,Sora,sans-serif);font-size:26px;font-weight:900;line-height:1;margin:2px 0;}'
  + '.ac-chill-capsule{display:flex;align-items:center;justify-content:space-between;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.3);border-radius:var(--radius-sm,6px);padding:4px 8px;font-size:10.5px;color:#38bdf8;font-weight:700;}'
  + '.ac-micro-pills{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;}'
  + '.ac-micro-pill{background:rgba(0,0,0,0.35);border:1px solid var(--border-subtle,rgba(255,255,255,0.06));border-radius:4px;padding:3px 6px;text-align:center;display:flex;flex-direction:column;gap:1px;}'
  + '.ac-micro-pill .p-lbl{font-size:7.5px;font-weight:800;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.3px;}'
  + '.ac-micro-pill .p-val{font-size:10px;font-family:var(--font-mono,monospace);font-weight:800;color:var(--text-primary,#f8fafc);}'
  + '.ac-sub-advisory{font-size:9.5px;color:var(--text-secondary,#94a3b8);line-height:1.3;margin-top:2px;}'
  + '.ac-mountain-stage-wrap{display:flex;flex-direction:column;gap:8px;background:rgba(5,10,20,0.6);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-md,8px);padding:14px 12px 10px;position:relative;overflow:hidden;}'
  + '.ac-mountain-stage-wrap::before{content:"";position:absolute;top:0;left:0;right:0;height:2px;background:linear-gradient(90deg,#06b6d4,#38bdf8,#f59e0b,#ef4444);}'
  + '.ac-chart-stage{position:relative;width:100%;height:110px;margin-top:4px;}'
  + '.ac-svg-diagram{width:100%;height:100%;display:block;position:absolute;top:0;left:0;right:0;bottom:0;}'
  + '.ac-freeze-line-wrap{position:absolute;top:48px;left:0;right:0;display:flex;align-items:center;gap:6px;pointer-events:none;z-index:2;}'
  + '.ac-freeze-line-wrap::after{content:"";flex:1;height:1px;border-top:1.5px dashed rgba(56,189,248,0.6);}'
  + '.ac-freeze-tag{font-size:9px;font-family:var(--font-mono,monospace);font-weight:700;color:#38bdf8;background:rgba(5,10,24,0.85);padding:1px 6px;border-radius:4px;border:1px solid rgba(56,189,248,0.35);white-space:nowrap;}'
  + '.ac-point-pin{position:absolute;display:flex;align-items:center;gap:5px;transform:translate(-50%,-50%);z-index:3;white-space:nowrap;pointer-events:none;transition:left 0.15s ease,top 0.15s ease;}'
  + '.ac-pin-dot{width:9px;height:9px;border-radius:50%;border:2px solid #fff;flex-shrink:0;box-shadow:0 0 8px rgba(0,0,0,0.8);}'
  + '.ac-pin-dot.base{background:#10b981;box-shadow:0 0 8px #10b981;}'
  + '.ac-pin-dot.mid{background:#06b6d4;box-shadow:0 0 8px #06b6d4;}'
  + '.ac-pin-dot.summit{background:#ef4444;box-shadow:0 0 10px #ef4444;}'
  + '.ac-pin-lbl{font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:4px;background:rgba(0,0,0,0.75);border:1px solid rgba(255,255,255,0.15);color:var(--text-primary,#f8fafc);}'
  + '.ac-altitude-slider-row{display:flex;align-items:center;justify-content:space-between;gap:10px;background:rgba(0,0,0,0.4);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-md,8px);padding:6px 12px;margin-top:6px;}'
  + '.ac-quick-chips{display:flex;align-items:center;gap:5px;flex-wrap:wrap;}'
  + '.ac-chip-btn{font-size:10px;font-weight:750;font-family:var(--font-mono,monospace);padding:2px 8px;border-radius:5px;background:rgba(255,255,255,0.04);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));color:var(--text-secondary,#94a3b8);cursor:pointer;transition:all 0.15s ease;margin:0;width:auto;box-sizing:border-box;}'
  + '.ac-chip-btn:hover{background:rgba(255,255,255,0.1);color:#fff;}'
  + '.ac-chip-btn.active{background:rgba(6,182,212,0.2);border-color:var(--accent,#06b6d4);color:var(--accent,#06b6d4);box-shadow:0 0 8px rgba(6,182,212,0.3);}'
  + '.ac-slider-input{flex:1;accent-color:var(--accent,#06b6d4);cursor:pointer;}'
  // PR-TF.7: barometric pressure trend (sparkline + trend/storm chip) —
  // replaces the static hPa pill semantics with a time-series history.
  + '.ac-pressure-trend{display:flex;align-items:center;gap:8px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.2);border-radius:var(--radius-sm,6px);padding:4px 8px;margin-top:2px;}'
  + '.ac-trend-svg{flex:1;min-width:0;max-width:120px;height:30px;display:block;}'
  + '.ac-trend-chip{font-size:9.5px;font-weight:800;white-space:nowrap;color:var(--text-secondary,#94a3b8);line-height:1.25;}'
  + '.ac-trend-chip.rising{color:#a7f3d0;}'
  + '.ac-trend-chip.rising-fast{color:#6ee7b7;}'
  + '.ac-trend-chip.dropping{color:#fde68a;}'
  + '.ac-trend-chip.dropping-fast{color:#fca5a5;}'
  + '.ac-trend-chip.storm{color:#fca5a5;box-shadow:0 0 6px rgba(239,68,68,0.35);padding:0 4px;border-radius:4px;border:1px solid rgba(239,68,68,0.5);}'
  + '@media (max-width:480px){.ac-telemetry-grid{grid-template-columns:1fr;}.ac-altitude-slider-row{flex-direction:column;align-items:stretch;}.ac-pressure-trend{flex-direction:column;align-items:stretch;}}'
  + '@media (prefers-reduced-motion:reduce){.ac-point-pin,.ac-chip-btn,.ac-view-toggle-btn{transition:none!important;}}';

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _isDemoMode() {
  // Delegate to WeatherDemoState (single source of truth).
  try {
    if (typeof window !== 'undefined' && window.WeatherDemoState &&
        typeof window.WeatherDemoState.isWeatherDemo === 'function') {
      return window.WeatherDemoState.isWeatherDemo();
    }
    if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
        typeof window.PluginKeyAvailability.computeStatus === 'function') {
      var st = window.PluginKeyAvailability.computeStatus('weather');
      return !!(st && (st.available === false || st.demo === true));
    }
  } catch (_) {}
  return false;
}

function _detectLocale() {
  try {
    var stored = window.localStorage && window.localStorage.getItem('td_locale');
    if (stored === 'es' || stored === 'en') return stored;
  } catch (_) {}
  return (typeof navigator !== 'undefined' && /^es(?:-|$)/i.test(navigator.language || '')) ? 'es' : 'en';
}

var _t = function _t(key, fallback) {
  try {
    var dict = typeof window !== 'undefined' && window.i18nDict;
    var entry = dict && dict[key];
    if (entry && typeof entry === 'object') return entry[_detectLocale()] || entry.en || fallback;
  } catch (_) {}
  return fallback || key;
}

/**
 * Canonical weather demo / API-key entry point (Forecast canon — user
 * request): when the weather plugin is enabled but its OpenWeather key is
 * missing, the widget header's .w-meta badge becomes a gold "Demo data" pill
 * in the SAME position as Forecast / Insights / Score (no separate
 * widget-actions badge). The pill is keyboard-operable (role=button +
 * Enter/Space) and opens the shared DemoDataDialog explainer, whose "Add API
 * key" deep-links to the OpenWeather key config. Detection goes through the
 * canonical PluginKeyAvailability status seam (never raw credentials).
 */
function _openWeatherDemoDialog() {
  if (typeof window === 'undefined' || !window.DemoDataDialog) return;
  if (typeof window.DemoDataDialog.open === 'function') {
    try {
      window.DemoDataDialog.open({
        providerKey: 'openweather',
        icon: '⛰️',
        titleKey: 'widget.forecast.demo.dialog.title',
        titleFallback: 'Demo forecast',
        bodyKey: 'widget.alpineConditions.demo.dialog.body',
        bodyFallback: 'These lapse-rate conditions are a preview, not live data, because an OpenWeather API key isn\u2019t connected yet. Add your free key to see real summit conditions.',
        actionKey: 'widget.forecast.demo.action.apiKey',
        actionFallback: 'Add API key',
        dismissKey: 'widget.demoData.dialog.dismiss',
        dismissFallback: 'Got it'
      });
      return;
    } catch (_) {}
  }
  if (typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
    try { window.DemoDataDialog.openApiKeyConfig('openweather'); } catch (_) {}
  }
}

function _wireDemoBadge(slotEl) {
  if (!slotEl || typeof slotEl.querySelector !== 'function') return;
  var meta = slotEl.querySelector('[data-gp-action="demo-api-keys"]');
  if (!meta || typeof meta.addEventListener !== 'function') return;
  if (meta.style) meta.style.cursor = 'pointer';
  if (meta.setAttribute) {
    meta.setAttribute('role', 'button');
    meta.setAttribute('tabindex', '0');
    meta.setAttribute('aria-label', 'Demo data — add API key');
  }
  function openDemo(ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    _openWeatherDemoDialog();
  }
  meta.addEventListener('click', openDemo);
  meta.addEventListener('keydown', function (ev) {
    if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
      if (ev.preventDefault) ev.preventDefault();
      openDemo(ev);
    }
  });
}

function _calcLapse(baseElev, baseT, targetElev) {
  var deltaElev = targetElev - baseElev;
  var lapseDelta = -6.5 * (deltaElev / 1000);
  var targetT = baseT + lapseDelta;

  var baseWind = 14;
  var summitGust = Math.round(baseWind + 12 + (deltaElev / 70));

  var vPow = Math.pow(Math.max(5, summitGust), 0.16);
  var chill = 13.12 + (0.6215 * targetT) - (11.37 * vPow) + (0.3965 * targetT * vPow);

  var pRatio = Math.pow(Math.max(0.1, 1 - (2.25577e-5 * targetElev)), 5.25588);
  var pressureHpa = Math.round(1013.25 * pRatio);
  var o2Pct = Math.round(pRatio * 100);

  return {
    deltaElev: deltaElev,
    lapseDelta: lapseDelta,
    targetT: targetT,
    summitGust: summitGust,
    chill: chill,
    pressureHpa: pressureHpa,
    o2Pct: o2Pct
  };
}

function _renderHeader(isDemo) {
  // The dual-view toggle is a canonical header action (same round
  // .widget-action-btn slot as the Forecast 📈 trend toggle). Putting it in
  // the HEADER row — where the mockup keeps it on the card-head line — stops
  // it from being pushed down/wrapped by the telemetry badges on narrow
  // cards. aria-pressed mirrors the two-view state; icon + label flip in the
  // mount wiring below.
  var toggleHtml = '<button type="button" class="widget-action-btn ac-view-toggle-btn" id="ac-view-toggle-btn" aria-pressed="false" aria-label="' + _esc(_t('widget.alpine.toggle.profile', 'Show mountain profile view')) + '" title="' + _esc(_t('widget.alpine.toggle.profile', 'Show mountain profile view')) + '">🏔️</button>';
  // User request ("try to show the demo badge in line"): the demo state uses
  // the canonical .plugin-demo-badge (gold capsule + ⚠️ icon, shared with the
  // Gear Pack / AT hero surfaces) instead of the .w-meta.warning pill — the
  // compact inline-flex badge stays on the SAME header line as the title on
  // narrow cards. Wired to the shared demo dialog via data-bind
  // ac-demo-meta (the _wireDemoBadge handler below) — no separate
  // widget-actions badge that opens API-key config directly.
  var metaHtml = isDemo
    ? '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"'
      + ' aria-label="' + _esc(_t('widget.forecastFull.demoAria', 'Demo data — add API key')) + '"'
      + ' title="' + _esc(_t('widget.forecastFull.demoTitle', 'Weather API key required for live data — showing demo data. Click to manage API keys')) + '">'
      + '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> ' + _esc(_t('widget.forecast.demo.badge', 'Demo data')) + '</span>'
    : '<span class="w-meta accent">LAPSE ENGINE</span>';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('⛰️', 'Alpine Conditions & Summit Lapse Rate', '', {
      titleId: 'alpine-conditions-title',
      i18nKey: 'widget.title.alpineConditions',
      metaHtml: metaHtml,
      actionsHtml: toggleHtml
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">⛰️</span><span class="w-title" id="alpine-conditions-title">Alpine Conditions &amp; Summit Lapse Rate</span>' + metaHtml + '<span class="widget-actions">' + toggleHtml + '</span></div>';
}

function _renderMiniPreview(baseT, targetT, chill) {
  return '<div class="ac-mini-preview" aria-hidden="true">'
    + '<div class="ac-mini-capsule"><span style="color:#10b981;">🌲 Base:</span> <strong>' + baseT.toFixed(1) + '°C</strong></div>'
    + '<div class="ac-mini-capsule"><span style="color:#f59e0b;">⛰️ Summit:</span> <strong>' + targetT.toFixed(1) + '°C</strong></div>'
    + '<div class="ac-mini-capsule"><span style="color:#38bdf8;">❄️ Chill:</span> <strong>' + chill.toFixed(1) + '°C</strong></div>'
    + '</div>';
}

function _renderBody(baseElev, baseT, targetElev, calc) {
  return '<div class="ac-body">'
    + '<div class="ac-top-bar">'
    + '  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">'
    + '    <span class="ac-pill-badge">ELR: -6.5°C / 1,000m</span>'
    + '    <span class="card-badge critical" id="ac-freeze-badge" style="font-size:9.5px;">❄️ FREEZE: 2,850M</span>'
    + '  </div>'
    + '</div>'

    + '<!-- 1. COMPACT DUAL TELEMETRY CARDS (DEFAULT) -->'
    + '<div class="ac-telemetry-grid" id="ac-view-telemetry">'
    + '  <div class="ac-box base">'
    + '    <div class="ac-box-head">'
    + '      <span style="color:var(--success,#10b981);">🌲 Trailhead Base (' + baseElev.toLocaleString() + 'm)</span>'
    + '      <span class="card-badge green" style="font-size:8.5px;">VALLEY SENSOR</span>'
    + '    </div>'
    + '    <div class="ac-box-temp" style="color:#38bdf8;" id="ac-base-temp">' + baseT.toFixed(1) + '°C</div>'
    + '    <div class="ac-micro-pills">'
    + '      <div class="ac-micro-pill"><span class="p-lbl">Valley Wind</span><span class="p-val">14 km/h NW</span></div>'
    + '      <div class="ac-micro-pill"><span class="p-lbl">Pressure</span><span class="p-val">858 hPa</span></div>'
    + '      <div class="ac-micro-pill"><span class="p-lbl">Oxygen</span><span class="p-val" style="color:var(--success,#10b981);">86% O₂</span></div>'
    + '    </div>'
    + '    <div class="ac-sub-advisory">🟢 Mild Trekking Climate at Valley Station</div>'
    + '  </div>'

    + '  <div class="ac-box summit">'
    + '    <div class="ac-box-head">'
    + '      <span style="color:var(--warning,#f59e0b);">⛰️ Target Altitude (<span id="ac-summit-elev-lbl">' + targetElev.toLocaleString() + 'm</span>)</span>'
    + '      <span class="card-badge critical" id="ac-summit-delta-badge" style="font-size:8.5px;">' + calc.lapseDelta.toFixed(1) + '°C Δ</span>'
    + '    </div>'
    + '    <div class="ac-box-temp" style="color:#fcd34d;" id="ac-summit-temp">' + calc.targetT.toFixed(1) + '°C</div>'
    + '    <div class="ac-chill-capsule"><span>❄️ Apparent Chill:</span><strong id="ac-chill-val">' + calc.chill.toFixed(1) + '°C</strong></div>'
    + '    <div class="ac-micro-pills">'
    + '      <div class="ac-micro-pill"><span class="p-lbl">Ridge Gusts</span><span class="p-val" id="ac-summit-gust">' + calc.summitGust + ' km/h</span></div>'
    + '      <div class="ac-micro-pill"><span class="p-lbl">Pressure</span><span class="p-val" id="ac-summit-press">' + calc.pressureHpa + ' hPa</span></div>'
    + '      <div class="ac-micro-pill"><span class="p-lbl">Oxygen</span><span class="p-val" id="ac-summit-o2" style="color:var(--warning,#f59e0b);">' + calc.o2Pct + '% O₂</span></div>'
    + '    </div>'
    // PR-TF.7: time-series pressure trend — populated on mount from the
    // BarometricTrend history (sparkline + trend chip + storm signal).
    + '    <div class="ac-pressure-trend" id="ac-pressure-trend" aria-live="polite"></div>'
    + '    <div class="ac-sub-advisory" id="ac-advisory-text" style="color:#fca5a5;">⚠️ Severe Frost Hazard & Katabatic Ridge Winds</div>'
    + '  </div>'
    + '</div>'

    + '<!-- 2. EXPANDED MOUNTAIN ELEVATION PROFILE & ISOTHERM VIEW (TOGGLEABLE) -->'
    + '<div class="ac-mountain-stage-wrap" id="ac-view-profile" style="display:none;">'
    + '  <div style="display:flex;justify-content:space-between;align-items:center;">'
    + '    <span style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--accent,#06b6d4);">🏔️ Elevation Profile &amp; Isotherm</span>'
    + '    <span class="ac-pill-badge" style="color:var(--warning,#f59e0b);font-weight:700;" id="ac-gain-display">+' + calc.deltaElev.toLocaleString() + 'm Gain (Δ ' + calc.lapseDelta.toFixed(1) + '°C)</span>'
    + '  </div>'
    + '  <div class="ac-chart-stage">'
    + '    <svg viewBox="0 0 600 110" class="ac-svg-diagram" preserveAspectRatio="none">'
    + '      <defs>'
    + '        <linearGradient id="acMountGrad" x1="0" y1="0" x2="0" y2="1">'
    + '          <stop offset="0%" stop-color="rgba(6, 182, 212, 0.35)" />'
    + '          <stop offset="40%" stop-color="rgba(15, 23, 42, 0.6)" />'
    + '          <stop offset="100%" stop-color="rgba(7, 11, 20, 0.95)" />'
    + '        </linearGradient>'
    + '        <linearGradient id="acRidgeStroke" x1="0" y1="0" x2="1" y2="0">'
    + '          <stop offset="0%" stop-color="#10b981" /><stop offset="45%" stop-color="#06b6d4" />'
    + '          <stop offset="75%" stop-color="#f59e0b" /><stop offset="100%" stop-color="#ef4444" />'
    + '        </linearGradient>'
    + '      </defs>'
    + '      <path d="M 0,95 Q 120,90 220,70 T 420,38 T 600,15 L 600,110 L 0,110 Z" fill="url(#acMountGrad)" />'
    + '      <path d="M 0,95 Q 120,90 220,70 T 420,38 T 600,15" fill="none" stroke="url(#acRidgeStroke)" stroke-width="3" stroke-linecap="round" />'
    + '    </svg>'
    + '    <div class="ac-freeze-line-wrap"><span class="ac-freeze-tag">❄️ 0°C Freezing Line (2,850m)</span></div>'
    + '    <div class="ac-point-pin" style="left:6%;top:88%;"><div class="ac-pin-dot base"></div><span class="ac-pin-lbl" style="color:#6ee7b7;">Trailhead (1,420m)</span></div>'
    + '    <div class="ac-point-pin" style="left:45%;top:58%;"><div class="ac-pin-dot mid"></div><span class="ac-pin-lbl" style="color:#7dd3fc;">Mid-Camp (2,250m)</span></div>'
    + '    <div class="ac-point-pin" id="ac-summit-pin" style="left:92%;top:16%;"><div class="ac-pin-dot summit"></div><span class="ac-pin-lbl" id="ac-summit-pin-lbl" style="color:#fca5a5;">Target (' + targetElev.toLocaleString() + 'm)</span></div>'
    + '  </div>'
    + '  <div class="ac-altitude-slider-row">'
    + '    <div class="ac-quick-chips">'
    + '      <span style="font-size:9.5px;font-weight:800;color:var(--text-tertiary,#64748b);text-transform:uppercase;">Quick Target:</span>'
    + '      <button type="button" class="ac-chip-btn" data-elev="1420">Valley 1,420m</button>'
    + '      <button type="button" class="ac-chip-btn" data-elev="2250">Mid-Camp 2,250m</button>'
    + '      <button type="button" class="ac-chip-btn active" data-elev="3240">High Pass 3,240m</button>'
    + '      <button type="button" class="ac-chip-btn" data-elev="4421">Whitney 4,421m</button>'
    + '    </div>'
    + '    <div style="display:flex;align-items:center;gap:6px;flex:1;max-width:240px;">'
    + '      <span style="font-size:9.5px;font-family:var(--font-mono,monospace);color:var(--text-secondary,#94a3b8);">Elev:</span>'
    + '      <input type="range" min="1420" max="4421" step="20" value="' + targetElev + '" class="ac-slider-input" id="ac-elev-slider" />'
    + '      <span class="ac-pill-badge" style="font-weight:800;color:var(--accent,#06b6d4);min-width:55px;" id="ac-slider-val">' + targetElev.toLocaleString() + 'm</span>'
    + '    </div>'
    + '  </div>'
    + '</div>'
    + '</div>';
}

function _updatePhysics(slotEl, baseElev, baseT, targetElev) {
  var calc = _calcLapse(baseElev, baseT, targetElev);

  var summitElevLbl = slotEl.querySelector('#ac-summit-elev-lbl');
  var summitTemp = slotEl.querySelector('#ac-summit-temp');
  var deltaBadge = slotEl.querySelector('#ac-summit-delta-badge');
  var chillVal = slotEl.querySelector('#ac-chill-val');
  var summitGust = slotEl.querySelector('#ac-summit-gust');
  var summitPress = slotEl.querySelector('#ac-summit-press');
  var summitO2 = slotEl.querySelector('#ac-summit-o2');
  var advText = slotEl.querySelector('#ac-advisory-text');
  var gainDisp = slotEl.querySelector('#ac-gain-display');
  var sliderVal = slotEl.querySelector('#ac-slider-val');
  var summitPin = slotEl.querySelector('#ac-summit-pin');
  var summitPinLbl = slotEl.querySelector('#ac-summit-pin-lbl');

  if (summitElevLbl) summitElevLbl.textContent = targetElev.toLocaleString() + 'm';
  if (summitTemp) summitTemp.textContent = calc.targetT.toFixed(1) + '°C';
  if (deltaBadge) deltaBadge.textContent = calc.lapseDelta.toFixed(1) + '°C Δ';
  if (chillVal) chillVal.textContent = calc.chill.toFixed(1) + '°C';
  if (summitGust) summitGust.textContent = calc.summitGust + ' km/h';
  if (summitPress) summitPress.textContent = calc.pressureHpa + ' hPa';
  if (summitO2) summitO2.textContent = calc.o2Pct + '% O₂';
  if (sliderVal) sliderVal.textContent = targetElev.toLocaleString() + 'm';
  if (gainDisp) gainDisp.textContent = '+' + calc.deltaElev.toLocaleString() + 'm Gain (Δ ' + calc.lapseDelta.toFixed(1) + '°C)';

  if (advText) {
    if (calc.targetT <= 0 || calc.chill <= -2) {
      advText.innerHTML = '⚠️ Severe Frost Hazard & Katabatic Ridge Winds (' + calc.chill.toFixed(1) + '°C Wind Chill)';
      advText.style.color = '#fca5a5';
    } else if (calc.targetT < 6) {
      advText.innerHTML = '⚠️ Cool Alpine Zone · Thermal Shell & Windstopper Recommended';
      advText.style.color = '#fde68a';
    } else {
      advText.innerHTML = '🟢 Favorable Alpine Climate at target elevation';
      advText.style.color = '#a7f3d0';
    }
  }

  if (summitPin) {
    var pct = Math.max(0, Math.min(1, (targetElev - 1420) / (4421 - 1420)));
    var leftPct = 6 + (pct * 86);
    var topPx = 88 - (pct * 72);
    summitPin.style.left = leftPct.toFixed(1) + '%';
    summitPin.style.top = topPx.toFixed(1) + 'px';
  }
  if (summitPinLbl) {
    summitPinLbl.textContent = 'Target (' + targetElev.toLocaleString() + 'm)';
  }
}

/**
 * PR-TF.7: pressure trend row. Records the current computed pressure as a
 * history sample (deduped by BarometricTrend), then renders the sparkline
 * + trend chip. Pure no-op when BarometricTrend is absent (partial shell
 * degrade). All interpolated values are numbers / i18n lookups — never raw
 * user text.
 */
function _renderPressureTrend(slotEl, hpa) {
  var el = slotEl.querySelector && slotEl.querySelector('#ac-pressure-trend');
  if (!el) return;
  if (typeof window === 'undefined' || !window.BarometricTrend) {
    el.style.display = 'none';
    return;
  }
  var BT = window.BarometricTrend;
  try {
    BT.recordSample(hpa, { source: 'alpine-conditions' });
    var samples = BT.getSamples();
    var trend = BT.trendOf(samples);
    var svg = BT.sparklineSvg(samples, { width: 120, height: 30, stroke: '#38bdf8' });
    if (samples.length < 2) {
      el.innerHTML = svg + '<span class="ac-trend-chip">' + _esc(_t('widget.alpine.trend.collecting', 'Collecting samples on each conditions check…')) + '</span>';
      return;
    }
    var deltaTxt = '';
    if (trend.delta3h != null) deltaTxt = ' (' + (trend.delta3h > 0 ? '+' : '') + trend.delta3h.toFixed(1) + ' hPa/3h)';
    else if (trend.delta1h != null) deltaTxt = ' (' + (trend.delta1h > 0 ? '+' : '') + trend.delta1h.toFixed(1) + ' hPa/h)';
    var dirKey = 'widget.alpine.trend.' + trend.direction;
    var dirLabel = _t(dirKey, trend.label.replace(/ ·.*$/, ''));
    var chipTxt = dirLabel + deltaTxt;
    if (trend.stormRisk) {
      chipTxt += ' · ' + _t('widget.alpine.trend.storm', 'storm signal');
    }
    var cls = 'ac-trend-chip' + (trend.stormRisk ? ' storm' : ' ' + trend.direction);
    el.innerHTML = svg + '<span class="' + cls + '" role="status">' + _esc(chipTxt) + '</span>';
  } catch (_) {
    el.style.display = 'none';
  }
}

function mountAlpineConditionsWidget(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var baseElev = props.baseElev || 1420;
  var targetElev = props.targetElev || 3240;
  var baseT = props.baseTemp;

  if (baseT == null) {
    try {
      if (typeof window !== 'undefined') {
        var ws = window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null);
        if (ws && typeof ws.getWeatherData === 'function') {
          var origin = (window.localStorage && window.localStorage.getItem('td_shell_designer_draft'))
            ? JSON.parse(window.localStorage.getItem('td_shell_designer_draft')).origin : null;
          if (!origin && typeof window.globalLocationStore !== 'undefined' && window.globalLocationStore.getHomeLocationFlat) {
            var home = window.globalLocationStore.getHomeLocationFlat();
            if (home && home.name) origin = home.name;
          }
          var w = ws.getWeatherData(origin || 'Mock City', false, 'live');
          if (w && w.current && w.current.temp != null) baseT = w.current.temp;
        } else if (window.lastApiResult && window.lastApiResult.current && window.lastApiResult.current.temp != null) {
          baseT = window.lastApiResult.current.temp;
        }
      }
    } catch (_) {}
  }
  if (baseT == null) baseT = 16.0;

  var isDemo = _isDemoMode();

  var calc = _calcLapse(baseElev, baseT, targetElev);
  var headerHtml = _renderHeader(isDemo);
  var miniHtml = _renderMiniPreview(baseT, calc.targetT, calc.chill);
  var bodyHtml = _renderBody(baseElev, baseT, targetElev, calc);

  var fullHtml = '<style>' + AC_CSS + '</style>';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.container === 'function') {
    fullHtml += window.BaseWidget.container(headerHtml + miniHtml + bodyHtml, 'alpine-conditions-widget', {
      labelledBy: 'alpine-conditions-title'
    });
  } else {
    fullHtml += '<div class="widget alpine-conditions-widget" role="region" aria-labelledby="alpine-conditions-title">'
      + headerHtml + miniHtml + bodyHtml + '</div>';
  }

  slotEl.innerHTML = fullHtml;

  // PR-TF.7: record this conditions check into the pressure history and
  // render the sparkline + trend chip.
  _renderPressureTrend(slotEl, calc.pressureHpa);

  // Forecast canon: the demo badge (header .w-meta.warning) is a button that
  // opens the shared demo dialog — wire it after the header renders.
  if (isDemo) _wireDemoBadge(slotEl);

  // View toggle handler
  var toggleBtn = slotEl.querySelector('#ac-view-toggle-btn');
  var viewTelemetry = slotEl.querySelector('#ac-view-telemetry');
  var viewProfile = slotEl.querySelector('#ac-view-profile');
  var isProfile = false;

  if (toggleBtn && viewTelemetry && viewProfile) {
    toggleBtn.addEventListener('click', function () {
      isProfile = !isProfile;
      if (isProfile) {
        viewTelemetry.style.display = 'none';
        viewProfile.style.display = 'flex';
        toggleBtn.textContent = '📊';
        toggleBtn.setAttribute('aria-pressed', 'true');
        toggleBtn.setAttribute('aria-label', _t('widget.alpine.toggle.telemetry', 'Show telemetry cards view'));
        toggleBtn.setAttribute('title', _t('widget.alpine.toggle.telemetry', 'Show telemetry cards view'));
        toggleBtn.classList.add('active');
      } else {
        viewProfile.style.display = 'none';
        viewTelemetry.style.display = 'grid';
        toggleBtn.textContent = '🏔️';
        toggleBtn.setAttribute('aria-pressed', 'false');
        toggleBtn.setAttribute('aria-label', _t('widget.alpine.toggle.profile', 'Show mountain profile view'));
        toggleBtn.setAttribute('title', _t('widget.alpine.toggle.profile', 'Show mountain profile view'));
        toggleBtn.classList.remove('active');
      }
    });
  }

  // Slider handler
  var slider = slotEl.querySelector('#ac-elev-slider');
  var chipBtns = slotEl.querySelectorAll('.ac-chip-btn');

  if (slider) {
    slider.addEventListener('input', function (e) {
      var val = parseInt(e.target.value, 10);
      chipBtns.forEach(function (b) {
        b.classList.toggle('active', parseInt(b.getAttribute('data-elev'), 10) === val);
      });
      _updatePhysics(slotEl, baseElev, baseT, val);
    });
  }

  chipBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      chipBtns.forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      var elev = parseInt(btn.getAttribute('data-elev'), 10);
      if (slider) slider.value = elev;
      _updatePhysics(slotEl, baseElev, baseT, elev);
    });
  });
}

function unmountAlpineConditionsWidget(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

function refreshAlpineConditionsWidget(slotEl, data) {
  if (!slotEl) return;
  mountAlpineConditionsWidget(slotEl, data || {});
}

if (typeof window !== 'undefined') {
  window.mountAlpineConditionsWidget = mountAlpineConditionsWidget;
  window.unmountAlpineConditionsWidget = unmountAlpineConditionsWidget;
  window.refreshAlpineConditionsWidget = refreshAlpineConditionsWidget;

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('AlpineConditions', {
      mount: mountAlpineConditionsWidget,
      unmount: unmountAlpineConditionsWidget,
      refresh: refreshAlpineConditionsWidget
    });
  }
}

export {
  mountAlpineConditionsWidget,
  unmountAlpineConditionsWidget,
  refreshAlpineConditionsWidget
};
