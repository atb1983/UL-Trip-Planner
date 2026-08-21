/**
 * WeatherTimelineWidget.mjs — 24h Visual Weather & Trekking Timeline widget.
 * =========================================================================
 * Belongs to the Weather plugin and complies with BaseWidget chrome & contracts.
 *
 * Displays:
 *   - BaseWidget header with emoji, auto-translated title, and telemetry badge
 *   - Compact mini-preview for collapsed/overview state ([data-widget-state="mini"])
 *   - Multi-day switcher (Day 1, Day 2, Day 3)
 *   - 4 Glanceable HUD metric capsules (Recommended Depart, Camp, Coldest Dawn, Hottest Peak)
 *   - Smooth gradient temperature wave with un-stretched extreme callout pins
 *   - Active trekking window translucent band + 🚀 Depart / ⛺ Camp visual pins
 *   - 24-hour dual-track bars (rain mm/h bar + wind gust indicator) with hover scrub telemetry
 *   - Graceful degraded / demo mode handling via PluginKeyAvailability.computeStatus('weather')
 *
 * Mount contract:
 *   window.mountWeatherTimelineWidget(slotEl, props)
 *   window.unmountWeatherTimelineWidget(slotEl)
 *   window.refreshWeatherTimelineWidget(slotEl, data)
 *
 * ESM module (PR-R4.5 Slice 1) with window bridge attachments.
 */

'use strict';

var WT_CSS = ''
  + '.weather-timeline-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
  + '.wt-mini-preview{display:none;align-items:center;justify-content:space-between;gap:8px;padding:6px 4px;font-size:11px;font-family:var(--font-mono,monospace);}'
  + '.wt-mini-capsule{display:flex;align-items:center;gap:5px;background:rgba(255,255,255,0.04);padding:3px 8px;border-radius:var(--radius-sm,6px);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));}'
  + '[data-widget-state="mini"] .wt-body{display:none!important;}'
  + '[data-widget-state="mini"] .wt-mini-preview{display:flex!important;}'
  + '.wt-body{display:flex;flex-direction:column;gap:10px;margin-top:4px;}'
  + '.wt-day-selector-bar{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;justify-content:center;}'
  // width:auto + margin:0 + flex:0 0 auto + box-sizing neutralize the
  // legacy unscoped `button { width:100%; margin-top:25px; padding:20px;
  // font-size:20px }` from _forms.css — otherwise the day tabs stretch
  // full-width and get pushed DOWN below the tab row (user: "wt-day-tab-btn
  // active is pushed downwards"). Same reset as .strat-btn / .gp-action-btn.
  + '.wt-day-tab-btn{background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-sm,6px);color:var(--text-secondary,#94a3b8);padding:5px 10px;font-size:10.5px;font-weight:700;font-family:var(--font-mono,monospace);cursor:pointer;display:flex;align-items:center;gap:5px;transition:all 0.15s ease;white-space:nowrap;width:auto;margin:0;flex:0 0 auto;box-sizing:border-box;}'
  + '.wt-day-tab-btn:hover{background:rgba(255,255,255,0.08);color:var(--text-primary,#f8fafc);}'
  + '.wt-day-tab-btn.active{background:rgba(6,182,212,0.18);border-color:var(--accent,#06b6d4);color:var(--accent,#06b6d4);box-shadow:0 0 10px rgba(6,182,212,0.2);}'
  + '.wt-weather-glance-hud{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;}'
  + '.wt-glance-capsule{background:rgba(255,255,255,0.025);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-md,8px);padding:8px 10px;display:flex;align-items:center;gap:8px;}'
  + '.wt-glance-capsule.depart{border-color:rgba(16,185,129,0.3);background:linear-gradient(135deg,rgba(16,185,129,0.08) 0%,transparent 100%);}'
  + '.wt-glance-capsule.camp{border-color:rgba(168,85,247,0.3);background:linear-gradient(135deg,rgba(168,85,247,0.08) 0%,transparent 100%);}'
  + '.wt-glance-capsule.coldest{border-color:rgba(56,189,248,0.3);background:linear-gradient(135deg,rgba(56,189,248,0.08) 0%,transparent 100%);}'
  + '.wt-glance-capsule.hottest{border-color:rgba(245,158,11,0.3);background:linear-gradient(135deg,rgba(245,158,11,0.08) 0%,transparent 100%);}'
  + '.wt-glance-capsule .ic{font-size:18px;line-height:1;}'
  + '.wt-glance-capsule .lbl{font-size:8.5px;font-weight:750;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.3px;}'
  + '.wt-glance-capsule .val{font-family:var(--font-display,Outfit,sans-serif);font-size:13.5px;font-weight:900;color:var(--text-primary,#f8fafc);margin-top:1px;}'
  + '.wt-timeline-stage{position:relative;background:rgba(5,10,20,0.6);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));border-radius:var(--radius-md,8px);padding:14px 10px 8px;overflow:hidden;}'
  + '.wt-trek-window-band{position:absolute;top:0;bottom:0;left:27%;width:49%;background:linear-gradient(180deg,rgba(16,185,129,0.08) 0%,rgba(6,182,212,0.03) 100%);border-left:2px dashed rgba(16,185,129,0.6);border-right:2px dashed rgba(168,85,247,0.6);pointer-events:none;z-index:1;transition:all 0.3s ease;}'
  + '.wt-trek-band-label{position:absolute;top:5px;left:50%;transform:translateX(-50%);font-size:8.5px;font-weight:800;font-family:var(--font-mono,monospace);letter-spacing:0.5px;text-transform:uppercase;color:rgba(16,185,129,0.9);background:rgba(0,0,0,0.6);padding:2px 7px;border-radius:99px;border:1px solid rgba(16,185,129,0.3);white-space:nowrap;}'
  + '.wt-timeline-pin{position:absolute;top:24px;transform:translateX(-50%);font-size:9px;font-weight:800;font-family:var(--font-mono,monospace);padding:2px 6px;border-radius:4px;z-index:3;display:flex;align-items:center;gap:3px;box-shadow:0 4px 12px rgba(0,0,0,0.6);white-space:nowrap;transition:left 0.3s ease;}'
  + '.wt-timeline-pin.depart{left:27%;background:var(--success,#10b981);color:#000;}'
  + '.wt-timeline-pin.camp{left:76%;background:var(--purple,#a855f7);color:#fff;}'
  + '.wt-curve-dot{position:absolute;width:9px;height:9px;border-radius:50%;border:2px solid #fff;transform:translate(-50%,-50%);z-index:4;pointer-events:none;box-shadow:0 0 8px rgba(0,0,0,0.8);transition:left 0.3s ease,top 0.3s ease;}'
  + '.wt-curve-dot.cold{background:#38bdf8;box-shadow:0 0 10px #38bdf8;}'
  + '.wt-curve-dot.hot{background:#f59e0b;box-shadow:0 0 10px #f59e0b;}'
  + '.wt-svg-temp-curve{width:100%;height:85px;display:block;z-index:2;position:relative;transition:opacity 0.15s ease;}'
  + '.wt-svg-temp-curve.wt-curve-hidden{display:none!important;}'
  + '.wt-curve-toggle-btn{position:absolute;top:4px;right:6px;z-index:5;background:rgba(15,23,42,0.85);border:1px solid var(--border-subtle,rgba(255,255,255,0.12));color:var(--text-secondary,#94a3b8);border-radius:99px;padding:2px 8px;font-size:9px;font-weight:800;font-family:var(--font-mono,monospace);cursor:pointer;display:flex;align-items:center;gap:4px;transition:all 0.15s ease;margin:0;width:auto;}'
  + '.wt-curve-toggle-btn:hover{color:var(--text-primary,#f8fafc);border-color:var(--accent,#06b6d4);}'
  + '.wt-curve-toggle-btn[aria-pressed="true"]{color:var(--accent,#06b6d4);border-color:var(--accent,#06b6d4);}'
  + '.wt-hourly-track-grid{display:grid;grid-template-columns:repeat(24,1fr);gap:2px;margin-top:6px;z-index:2;position:relative;}'
  + '.wt-hour-col{display:flex;flex-direction:column;align-items:center;gap:2px;height:65px;justify-content:flex-end;cursor:crosshair;padding:2px 0;border-radius:3px;transition:background 0.15s;}'
  + '.wt-hour-col:hover{background:rgba(255,255,255,0.08);}'
  + '.wt-hour-col.active-trek{background:rgba(6,182,212,0.06);}'
  + '.wt-icon-tick{font-size:10px;line-height:1;margin-bottom:1px;}'
  + '.wt-rain-bar{width:4px;border-radius:2px 2px 0 0;background:linear-gradient(180deg,#38bdf8 0%,#0284c7 100%);min-height:2px;transition:height 0.25s ease;}'
  + '.wt-hour-lbl{font-size:8px;font-family:var(--font-mono,monospace);font-weight:700;color:var(--text-tertiary,#64748b);margin-top:2px;}'
  + '.wt-gust-dot{width:3px;height:3px;border-radius:50%;background:var(--warning,#f59e0b);margin-bottom:1px;}'
  + '.wt-scrub-hud{margin-top:8px;padding:6px 10px;border-radius:var(--radius-sm,6px);background:rgba(15,23,42,0.85);border:1px solid var(--border-subtle,rgba(255,255,255,0.08));display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:10px;font-family:var(--font-mono,monospace);}'
  // User request: the scrub HUD readouts must not jitter left/right as the
  // hovered hour changes the values — give each readout a stable inline
  // min-width so the column layout stays fixed while scrubbing.
  + '.wt-scrub-hud .wt-sh-time{display:inline-block;min-width:120px;}'
  + '.wt-scrub-hud .wt-sh-temp{display:inline-block;min-width:56px;}'
  + '.wt-scrub-hud .wt-sh-rain{display:inline-block;min-width:120px;}'
  + '.wt-scrub-hud .wt-sh-gust{display:inline-block;min-width:64px;}'
  + '@media (max-width:480px){.wt-weather-glance-hud{grid-template-columns:repeat(2,1fr);}}'
  + '@media (prefers-reduced-motion:reduce){.wt-hour-col,.wt-curve-dot,.wt-timeline-pin,.wt-rain-bar{transition:none!important;}}';

var DEFAULT_MULTI_DAY = {
  1: {
    date: 'Day 1 · Fri, Aug 21',
    departTime: '06:30 AM',
    departPct: 27,
    campTime: '18:15 PM',
    campPct: 76,
    coldest: { temp: '-1.8°C', time: '05:30 (Dawn)' },
    hottest: { temp: '21.4°C', time: '14:00 (Peak)' },
    svgLine: 'M 0,75 Q 75,85 150,65 T 300,18 T 450,45 T 600,80',
    svgArea: 'M 0,75 Q 75,85 150,65 T 300,18 T 450,45 T 600,80 L 600,90 L 0,90 Z',
    dotColdPct: 23,
    dotColdTop: 72,
    dotHotPct: 58,
    dotHotTop: 18,
    hours: [
      { h: '00', icon: '🌙', temp: 1, rain: 0, gust: 12 },
      { h: '02', icon: '🌙', temp: 0, rain: 0, gust: 14 },
      { h: '04', icon: '🌙', temp: -1, rain: 0, gust: 15 },
      { h: '05', icon: '🥶', temp: -2, rain: 0, gust: 16, extreme: 'cold' },
      { h: '06', icon: '🌅', temp: 1, rain: 5, gust: 18, isDepart: true },
      { h: '07', icon: '☀️', temp: 3, rain: 5, gust: 20 },
      { h: '08', icon: '☀️', temp: 6, rain: 5, gust: 22 },
      { h: '09', icon: '☀️', temp: 9, rain: 5, gust: 24 },
      { h: '10', icon: '⛅', temp: 12, rain: 10, gust: 28 },
      { h: '11', icon: '⛅', temp: 15, rain: 15, gust: 32 },
      { h: '12', icon: '⛅', temp: 18, rain: 25, gust: 36 },
      { h: '13', icon: '🌤️', temp: 20, rain: 45, gust: 40 },
      { h: '14', icon: '⚡', temp: 21, rain: 80, gust: 48, extreme: 'hot' },
      { h: '15', icon: '🌧️', temp: 19, rain: 85, gust: 45 },
      { h: '16', icon: '🌧️', temp: 17, rain: 60, gust: 38 },
      { h: '17', icon: '⛅', temp: 14, rain: 30, gust: 30 },
      { h: '18', icon: '⛺', temp: 11, rain: 15, gust: 22, isCamp: true },
      { h: '19', icon: '🌅', temp: 8, rain: 10, gust: 18 },
      { h: '20', icon: '🌙', temp: 6, rain: 5, gust: 15 },
      { h: '21', icon: '🌙', temp: 4, rain: 0, gust: 14 },
      { h: '22', icon: '🌙', temp: 3, rain: 0, gust: 12 },
      { h: '23', icon: '🌙', temp: 2, rain: 0, gust: 10 }
    ]
  },
  2: {
    date: 'Day 2 · Sat, Aug 22',
    departTime: '06:00 AM',
    departPct: 25,
    campTime: '17:45 PM',
    campPct: 74,
    coldest: { temp: '0.5°C', time: '05:00 (Dawn)' },
    hottest: { temp: '17.8°C', time: '13:30 (Peak)' },
    svgLine: 'M 0,65 Q 80,72 150,55 T 300,28 T 450,55 T 600,72',
    svgArea: 'M 0,65 Q 80,72 150,55 T 300,28 T 450,55 T 600,72 L 600,90 L 0,90 Z',
    dotColdPct: 21,
    dotColdTop: 62,
    dotHotPct: 56,
    dotHotTop: 28,
    hours: [
      { h: '00', icon: '🌙', temp: 3, rain: 0, gust: 10 },
      { h: '02', icon: '🌙', temp: 2, rain: 0, gust: 12 },
      { h: '04', icon: '🌙', temp: 1, rain: 0, gust: 14 },
      { h: '05', icon: '🥶', temp: 0, rain: 0, gust: 15, extreme: 'cold' },
      { h: '06', icon: '🌅', temp: 2, rain: 0, gust: 16, isDepart: true },
      { h: '07', icon: '☀️', temp: 5, rain: 0, gust: 18 },
      { h: '08', icon: '☀️', temp: 8, rain: 0, gust: 20 },
      { h: '09', icon: '☀️', temp: 11, rain: 5, gust: 22 },
      { h: '10', icon: '☀️', temp: 13, rain: 5, gust: 24 },
      { h: '11', icon: '⛅', temp: 15, rain: 10, gust: 26 },
      { h: '12', icon: '⛅', temp: 16, rain: 15, gust: 28 },
      { h: '13', icon: '☀️', temp: 18, rain: 10, gust: 30, extreme: 'hot' },
      { h: '14', icon: '🌤️', temp: 17, rain: 10, gust: 32 },
      { h: '15', icon: '⛅', temp: 16, rain: 10, gust: 28 },
      { h: '16', icon: '⛅', temp: 14, rain: 5, gust: 25 },
      { h: '17', icon: '⛺', temp: 12, rain: 5, gust: 20, isCamp: true },
      { h: '18', icon: '🌅', temp: 10, rain: 0, gust: 16 },
      { h: '19', icon: '🌙', temp: 8, rain: 0, gust: 14 },
      { h: '20', icon: '🌙', temp: 6, rain: 0, gust: 12 },
      { h: '21', icon: '🌙', temp: 5, rain: 0, gust: 10 },
      { h: '22', icon: '🌙', temp: 4, rain: 0, gust: 10 },
      { h: '23', icon: '🌙', temp: 3, rain: 0, gust: 8 }
    ]
  },
  3: {
    date: 'Day 3 · Sun, Aug 23',
    departTime: '07:00 AM',
    departPct: 29,
    campTime: '16:30 PM',
    campPct: 69,
    coldest: { temp: '-3.2°C', time: '05:45 (Freeze)' },
    hottest: { temp: '14.5°C', time: '13:00 (Summit Pass)' },
    svgLine: 'M 0,82 Q 75,88 150,78 T 300,38 T 450,65 T 600,84',
    svgArea: 'M 0,82 Q 75,88 150,78 T 300,38 T 450,65 T 600,84 L 600,90 L 0,90 Z',
    dotColdPct: 24,
    dotColdTop: 78,
    dotHotPct: 54,
    dotHotTop: 36,
    hours: [
      { h: '00', icon: '🌙', temp: -1, rain: 0, gust: 18 },
      { h: '02', icon: '🌙', temp: -2, rain: 0, gust: 20 },
      { h: '04', icon: '🌙', temp: -3, rain: 0, gust: 22 },
      { h: '05', icon: '❄️', temp: -3, rain: 0, gust: 25, extreme: 'cold' },
      { h: '06', icon: '🌅', temp: -1, rain: 0, gust: 25 },
      { h: '07', icon: '☀️', temp: 2, rain: 0, gust: 24, isDepart: true },
      { h: '08', icon: '☀️', temp: 5, rain: 0, gust: 22 },
      { h: '09', icon: '☀️', temp: 8, rain: 0, gust: 20 },
      { h: '10', icon: '🌤️', temp: 10, rain: 5, gust: 20 },
      { h: '11', icon: '🌤️', temp: 12, rain: 5, gust: 22 },
      { h: '12', icon: '☀️', temp: 14, rain: 5, gust: 24 },
      { h: '13', icon: '☀️', temp: 15, rain: 5, gust: 26, extreme: 'hot' },
      { h: '14', icon: '⛅', temp: 13, rain: 10, gust: 28 },
      { h: '15', icon: '⛅', temp: 11, rain: 15, gust: 30 },
      { h: '16', icon: '⛺', temp: 9, rain: 10, gust: 25, isCamp: true },
      { h: '17', icon: '🌅', temp: 7, rain: 5, gust: 20 },
      { h: '18', icon: '🌙', temp: 5, rain: 0, gust: 18 },
      { h: '19', icon: '🌙', temp: 3, rain: 0, gust: 15 },
      { h: '20', icon: '🌙', temp: 2, rain: 0, gust: 14 },
      { h: '21', icon: '🌙', temp: 1, rain: 0, gust: 12 },
      { h: '22', icon: '🌙', temp: 0, rain: 0, gust: 10 },
      { h: '23', icon: '🌙', temp: -1, rain: 0, gust: 10 }
    ]
  }
};

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _isDemoMode() {
  try {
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

function _t(key, fallback) {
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
        icon: '📊',
        titleKey: 'widget.forecast.demo.dialog.title',
        titleFallback: 'Demo forecast',
        bodyKey: 'widget.weatherTimeline.demo.dialog.body',
        bodyFallback: 'This timeline is a preview, not live data, because an OpenWeather API key isn\u2019t connected yet. Add your free key to see real conditions on the trail.',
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
  var meta = slotEl.querySelector('[data-bind="wt-demo-meta"]');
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

function _renderHeader(isDemo) {
  // Forecast canon (user request): the demo state IS the header .w-meta
  // badge — a gold "Demo data" pill in the same top-right position as
  // Forecast / Insights / Score, wired to the shared demo dialog (not a
  // separate widget-actions badge that opens API-key config directly).
  var metaHtml = isDemo
    ? '<span class="w-meta warning" data-bind="wt-demo-meta">' + _esc(_t('widget.forecast.demo.badge', 'Demo data')) + '</span>'
    : '<span class="w-meta accent">HOURLY TELEMETRY</span>';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('📊', '24h Trekking Timeline', '', {
      titleId: 'weather-timeline-title',
      i18nKey: 'widget.title.weatherTimeline',
      metaHtml: metaHtml
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">📊</span><span class="w-title" id="weather-timeline-title">24h Trekking Timeline</span>' + metaHtml + '</div>';
}

function _renderMiniPreview(dayData) {
  var d = dayData || DEFAULT_MULTI_DAY[1];
  return '<div class="wt-mini-preview" aria-hidden="true">'
    + '<div class="wt-mini-capsule"><span style="color:var(--success,#10b981);">🚀 Depart:</span> <strong>' + _esc(d.departTime) + '</strong></div>'
    + '<div class="wt-mini-capsule"><span style="color:var(--purple,#a855f7);">⛺ Camp:</span> <strong>' + _esc(d.campTime) + '</strong></div>'
    + '<div class="wt-mini-capsule"><span style="color:#38bdf8;">🥶 ' + _esc(d.coldest.temp) + '</span> · <span style="color:var(--warning,#f59e0b);">☀️ ' + _esc(d.hottest.temp) + '</span></div>'
    + '</div>';
}

function _renderBody(multiDayData) {
  var d1 = multiDayData[1] || DEFAULT_MULTI_DAY[1];

  return '<div class="wt-body">'
    + '<!-- Multi-Day Date Switcher -->'
    + '<div class="wt-day-selector-bar" role="tablist" aria-label="Trekking Day">'
    + '  <button type="button" class="wt-day-tab-btn active" data-day="1" role="tab" aria-selected="true"><span>📅</span> Day 1 · Fri, Aug 21</button>'
    + '  <button type="button" class="wt-day-tab-btn" data-day="2" role="tab" aria-selected="false"><span>📅</span> Day 2 · Sat, Aug 22</button>'
    + '  <button type="button" class="wt-day-tab-btn" data-day="3" role="tab" aria-selected="false"><span>📅</span> Day 3 · Sun, Aug 23</button>'
    + '</div>'
    + '<!-- 4 Glanceable HUD Metric Capsules -->'
    + '<div class="wt-weather-glance-hud">'
    + '  <div class="wt-glance-capsule depart">'
    + '    <span class="ic" aria-hidden="true">🚀</span>'
    + '    <div><div class="lbl" style="color:var(--success,#10b981);">Recommended Depart</div><div class="val" id="wt-hud-depart">' + _esc(d1.departTime) + '</div></div>'
    + '  </div>'
    + '  <div class="wt-glance-capsule camp">'
    + '    <span class="ic" aria-hidden="true">⛺</span>'
    + '    <div><div class="lbl" style="color:var(--purple,#a855f7);">Recommended Camp</div><div class="val" id="wt-hud-camp">' + _esc(d1.campTime) + '</div></div>'
    + '  </div>'
    + '  <div class="wt-glance-capsule coldest">'
    + '    <span class="ic" aria-hidden="true">🥶</span>'
    + '    <div><div class="lbl" style="color:#38bdf8;">Coldest Dawn Dip</div><div class="val" id="wt-hud-cold">' + _esc(d1.coldest.temp) + ' <span style="font-size:9.5px;color:var(--text-muted,#64748b);">(' + _esc(d1.coldest.time) + ')</span></div></div>'
    + '  </div>'
    + '  <div class="wt-glance-capsule hottest">'
    + '    <span class="ic" aria-hidden="true">☀️</span>'
    + '    <div><div class="lbl" style="color:var(--warning,#f59e0b);">Hottest Peak</div><div class="val" id="wt-hud-hot">' + _esc(d1.hottest.temp) + ' <span style="font-size:9.5px;color:var(--text-muted,#64748b);">(' + _esc(d1.hottest.time) + ')</span></div></div>'
    + '  </div>'
    + '</div>'
    + '<!-- Visual Timeline Chart with Wave & Pins -->'
    + '<div class="wt-timeline-stage">'
    + '  <div class="wt-trek-window-band" id="wt-trek-band"><span class="wt-trek-band-label">🥾 Active Trekking Window</span></div>'
    + '  <div class="wt-timeline-pin depart" id="wt-pin-depart">🚀 ' + _esc(d1.departTime.split(' ')[0]) + ' Depart</div>'
    + '  <div class="wt-timeline-pin camp" id="wt-pin-camp">⛺ ' + _esc(d1.campTime.split(' ')[0]) + ' Camp</div>'
    + '  <button type="button" class="wt-curve-toggle-btn" id="wt-curve-toggle" aria-pressed="true" aria-label="Toggle temperature curve">📈 Temp</button>'
    + '  <div class="wt-curve-dot cold" id="wt-dot-cold" style="left: ' + d1.dotColdPct + '%; top: ' + d1.dotColdTop + 'px;" title="Coldest Dawn Dip"></div>'
    + '  <div class="wt-curve-dot hot" id="wt-dot-hot" style="left: ' + d1.dotHotPct + '%; top: ' + d1.dotHotTop + 'px;" title="Hottest Peak"></div>'
    + '  <svg viewBox="0 0 600 90" class="wt-svg-temp-curve" preserveAspectRatio="none">'
    + '    <defs>'
    + '      <linearGradient id="wtTempGrad" x1="0" y1="0" x2="0" y2="1">'
    + '        <stop offset="0%" stop-color="rgba(245, 158, 11, 0.45)" />'
    + '        <stop offset="60%" stop-color="rgba(6, 182, 212, 0.2)" />'
    + '        <stop offset="100%" stop-color="rgba(56, 189, 248, 0.0)" />'
    + '      </linearGradient>'
    + '    </defs>'
    + '    <path id="wt-svg-area" d="' + d1.svgArea + '" fill="url(#wtTempGrad)" />'
    + '    <path id="wt-svg-line" d="' + d1.svgLine + '" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="2.5" stroke-linecap="round" />'
    + '  </svg>'
    + '  <div class="wt-hourly-track-grid" id="wt-hourly-grid"></div>'
    + '  <div class="wt-scrub-hud" id="wt-scrub-hud">'
    + '    <span class="wt-sh-time">🕒 <strong>Hover Timeline:</strong> <span id="wt-sh-time">14:00 (Midday)</span></span>'
    + '    <span class="wt-sh-temp">🌡️ <strong id="wt-sh-temp">21.4°C</strong></span>'
    + '    <span class="wt-sh-rain">💧 Rain: <strong id="wt-sh-rain" style="color:#38bdf8;">80% (8.0 mm/h)</strong></span>'
    + '    <span class="wt-sh-gust">💨 Gusts: <strong id="wt-sh-gust" style="color:var(--warning,#f59e0b);">48 km/h</strong></span>'
    + '    <span id="wt-sh-status" class="card-badge cyan">ON TRAIL</span>'
    + '  </div>'
    + '</div>'
    + '</div>';
}

function _renderHourlyColumns(slotEl, dayData) {
  var grid = slotEl.querySelector('#wt-hourly-grid');
  if (!grid || !dayData || !dayData.hours) return;
  grid.innerHTML = '';

  dayData.hours.forEach(function (item) {
    var col = document.createElement('div');
    col.className = 'wt-hour-col';
    if (item.isDepart || item.isCamp) col.classList.add('active-trek');

    var rainH = Math.max(2, (item.rain / 100) * 38);
    var hasGust = item.gust >= 25;

    col.innerHTML = '<span class="wt-icon-tick" aria-hidden="true">' + item.icon + '</span>'
      + (hasGust ? '<span class="wt-gust-dot" title="Gusts ' + item.gust + ' km/h"></span>' : '')
      + '<div class="wt-rain-bar" style="height:' + rainH.toFixed(1) + 'px;" title="Rain ' + item.rain + '%"></div>'
      + '<span class="wt-hour-lbl">' + _esc(item.h) + '</span>';

    col.addEventListener('mouseenter', function () {
      var shTime = slotEl.querySelector('#wt-sh-time');
      var shTemp = slotEl.querySelector('#wt-sh-temp');
      var shRain = slotEl.querySelector('#wt-sh-rain');
      var shGust = slotEl.querySelector('#wt-sh-gust');
      var shStatus = slotEl.querySelector('#wt-sh-status');

      if (shTime) shTime.textContent = item.h + ':00';
      if (shTemp) shTemp.textContent = (item.temp > 0 ? '+' : '') + item.temp + '°C';
      if (shRain) shRain.textContent = item.rain + '% (' + ((item.rain / 10).toFixed(1)) + ' mm/h)';
      if (shGust) shGust.textContent = item.gust + ' km/h';
      if (shStatus) {
        var hNum = parseInt(item.h, 10);
        if (hNum >= 6 && hNum <= 18) {
          shStatus.textContent = 'ON TRAIL';
          shStatus.className = 'card-badge cyan';
        } else {
          shStatus.textContent = 'IN CAMP / REST';
          shStatus.className = 'card-badge purple';
        }
      }
    });

    grid.appendChild(col);
  });
}

function _switchDay(slotEl, multiDayData, dayNum) {
  var d = multiDayData[dayNum];
  if (!d) return;

  var hudDepart = slotEl.querySelector('#wt-hud-depart');
  var hudCamp = slotEl.querySelector('#wt-hud-camp');
  var hudCold = slotEl.querySelector('#wt-hud-cold');
  var hudHot = slotEl.querySelector('#wt-hud-hot');

  if (hudDepart) hudDepart.textContent = d.departTime;
  if (hudCamp) hudCamp.textContent = d.campTime;
  if (hudCold) hudCold.innerHTML = _esc(d.coldest.temp) + ' <span style="font-size:9.5px;color:var(--text-muted,#64748b);">(' + _esc(d.coldest.time) + ')</span>';
  if (hudHot) hudHot.innerHTML = _esc(d.hottest.temp) + ' <span style="font-size:9.5px;color:var(--text-muted,#64748b);">(' + _esc(d.hottest.time) + ')</span>';

  var trekBand = slotEl.querySelector('#wt-trek-band');
  var pinDepart = slotEl.querySelector('#wt-pin-depart');
  var pinCamp = slotEl.querySelector('#wt-pin-camp');

  if (trekBand) {
    trekBand.style.left = d.departPct + '%';
    trekBand.style.width = (d.campPct - d.departPct) + '%';
  }
  if (pinDepart) {
    pinDepart.style.left = d.departPct + '%';
    pinDepart.textContent = '🚀 ' + d.departTime.split(' ')[0] + ' Depart';
  }
  if (pinCamp) {
    pinCamp.style.left = d.campPct + '%';
    pinCamp.textContent = '⛺ ' + d.campTime.split(' ')[0] + ' Camp';
  }

  var svgArea = slotEl.querySelector('#wt-svg-area');
  var svgLine = slotEl.querySelector('#wt-svg-line');
  if (svgArea) svgArea.setAttribute('d', d.svgArea);
  if (svgLine) svgLine.setAttribute('d', d.svgLine);

  var dotCold = slotEl.querySelector('#wt-dot-cold');
  var dotHot = slotEl.querySelector('#wt-dot-hot');
  if (dotCold && d.dotColdPct != null) {
    dotCold.style.left = d.dotColdPct + '%';
    dotCold.style.top = d.dotColdTop + 'px';
  }
  if (dotHot && d.dotHotPct != null) {
    dotHot.style.left = d.dotHotPct + '%';
    dotHot.style.top = d.dotHotTop + 'px';
  }

  _renderHourlyColumns(slotEl, d);
}

function _resolveMultiDayData(props) {
  if (props && props.multiDayData) return props.multiDayData;
  var wData = null;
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
        wData = ws.getWeatherData(origin || 'Mock City', false, 'live');
      } else if (window.lastApiResult && (window.lastApiResult.weather || window.lastApiResult.current)) {
        wData = window.lastApiResult.weather || window.lastApiResult;
      }
    }
  } catch (_) {}

  if (wData && Array.isArray(wData.days) && wData.days.length > 0) {
    var result = {};
    for (var dIdx = 0; dIdx < Math.min(3, wData.days.length); dIdx++) {
      var d = wData.days[dIdx];
      var dayNum = dIdx + 1;
      var hourly = Array.isArray(d.hourly) ? d.hourly : [];
      var hours = [];
      var minT = 999;
      var maxT = -999;
      var minTime = '05:00';
      var maxTime = '14:00';

      for (var h = 0; h < 24; h++) {
        var slotObj = hourly[h] ? (hourly[h].slot || hourly[h]) : null;
        var t = slotObj && slotObj.temp != null ? slotObj.temp : (d.peak ? d.peak.temp : 18);
        var r = slotObj && slotObj.rain != null ? slotObj.rain : 0;
        var g = slotObj && slotObj.wind != null ? slotObj.wind : 12;
        var hStr = (h < 10 ? '0' : '') + h;

        var ic = '☀️';
        if (h < 6 || h > 20) ic = '🌙';
        else if (r > 40) ic = '🌧️';
        else if (r > 10) ic = '⛅';
        else if (t < 0) ic = '🥶';

        if (t < minT) { minT = t; minTime = hStr + ':00'; }
        if (t > maxT) { maxT = t; maxTime = hStr + ':00'; }

        hours.push({
          h: hStr,
          icon: ic,
          temp: t,
          rain: r,
          gust: g,
          isDepart: h === 6,
          isCamp: h === 18
        });
      }

      result[dayNum] = {
        date: 'Day ' + dayNum + ' · ' + (d.weekday || 'Day ' + dayNum) + (d.dateLabel ? ', ' + d.dateLabel : ''),
        departTime: '06:00 AM',
        departPct: 25,
        campTime: '18:00 PM',
        campPct: 75,
        coldest: { temp: (minT > 0 ? '+' : '') + minT + '°C', time: minTime },
        hottest: { temp: (maxT > 0 ? '+' : '') + maxT + '°C', time: maxTime },
        svgLine: 'M 0,70 Q 75,80 150,60 T 300,20 T 450,50 T 600,75',
        svgArea: 'M 0,70 Q 75,80 150,60 T 300,20 T 450,50 T 600,75 L 600,90 L 0,90 Z',
        dotColdPct: 22,
        dotColdTop: 68,
        dotHotPct: 58,
        dotHotTop: 20,
        hours: hours
      };
    }
    return result;
  }
  return DEFAULT_MULTI_DAY;
}

function mountWeatherTimelineWidget(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var multiDayData = _resolveMultiDayData(props);
  var isDemo = _isDemoMode();

  var headerHtml = _renderHeader(isDemo);
  var miniHtml = _renderMiniPreview(multiDayData[1]);
  var bodyHtml = _renderBody(multiDayData);

  var fullHtml = '<style>' + WT_CSS + '</style>';
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.container === 'function') {
    fullHtml += window.BaseWidget.container(headerHtml + miniHtml + bodyHtml, 'weather-timeline-widget', {
      labelledBy: 'weather-timeline-title'
    });
  } else {
    fullHtml += '<div class="widget weather-timeline-widget" role="region" aria-labelledby="weather-timeline-title">'
      + headerHtml + miniHtml + bodyHtml + '</div>';
  }

  slotEl.innerHTML = fullHtml;
  _renderHourlyColumns(slotEl, multiDayData[1]);
  // Forecast canon: the demo badge (header .w-meta.warning) is a button that
  // opens the shared demo dialog — wire it after the header renders.
  if (isDemo) _wireDemoBadge(slotEl);

  // User request: the temperature curve toggle shows/hides the SVG wave over
  // the hourly grid. The dots (cold/hot) and trek band stay — they sit above
  // the grid regardless, so hiding only the curve declutters the stage.
  var curveToggle = slotEl.querySelector('#wt-curve-toggle');
  if (curveToggle && typeof curveToggle.addEventListener === 'function') {
    curveToggle.addEventListener('click', function () {
      var svgCurve = slotEl.querySelector('.wt-svg-temp-curve');
      var pressed = curveToggle.getAttribute('aria-pressed') === 'true';
      curveToggle.setAttribute('aria-pressed', pressed ? 'false' : 'true');
      if (svgCurve && typeof svgCurve.classList !== 'undefined' &&
          typeof svgCurve.classList.toggle === 'function') {
        svgCurve.classList.toggle('wt-curve-hidden', pressed);
      }
    });
  }

  var tabBtns = slotEl.querySelectorAll('.wt-day-tab-btn');
  tabBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      tabBtns.forEach(function (b) {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      var dayNum = parseInt(btn.getAttribute('data-day'), 10) || 1;
      _switchDay(slotEl, multiDayData, dayNum);
    });
  });
}

function unmountWeatherTimelineWidget(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

function refreshWeatherTimelineWidget(slotEl, data) {
  if (!slotEl) return;
  mountWeatherTimelineWidget(slotEl, { multiDayData: data });
}

if (typeof window !== 'undefined') {
  window.mountWeatherTimelineWidget = mountWeatherTimelineWidget;
  window.unmountWeatherTimelineWidget = unmountWeatherTimelineWidget;
  window.refreshWeatherTimelineWidget = refreshWeatherTimelineWidget;

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('WeatherTimeline', {
      mount: mountWeatherTimelineWidget,
      unmount: unmountWeatherTimelineWidget,
      refresh: refreshWeatherTimelineWidget
    });
  }
}

export {
  mountWeatherTimelineWidget,
  unmountWeatherTimelineWidget,
  refreshWeatherTimelineWidget
};
