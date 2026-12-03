/**
 * WeatherTimelineWidget.mjs — 24h Trekking Timeline widget (Mini / dashboard).
 * =============================================================================
 * Belongs to the Weather plugin and complies with BaseWidget chrome & contracts.
 *
 * This is the MINI variant of the v3 design (proposal/weather-timeline-v3-list-mockup.html):
 * a compact at-a-glance card pinned to "today" (day 1 of the multi-day series):
 *   - BaseWidget header with title + hazard chip (⚠️ n) + demo badge
 *   - Data-driven temperature sparkline with trek-window band + cold/hot dots
 *   - Hover scrub: moving over the sparkline shows a live hour · temp readout
 *   - Stat row: Depart / Camp|Return / Coldest / Hottest
 *
 * The STANDARD variant (day tabs + list ⇄ timeline) lives in
 * WeatherTimelineFullWidget.mjs (right inspector panel). All shared data,
 * geometry, event and hazard helpers are exported from THIS module and
 * imported by the FullWidget — the same pattern as ForecastFullWidget
 * importing _buildDemoWeather from ForecastWidget.
 *
 * Mount contract:
 *   window.mountWeatherTimelineWidget(slotEl, props)
 *   window.unmountWeatherTimelineWidget(slotEl)
 *   window.refreshWeatherTimelineWidget(slotEl, data)
 *
 * ESM module (PR-R4.5 Slice 1) with window bridge attachments.
 */

'use strict';

// The per-day departure plan (pure: sun times are injected, no DOM). The
// timeline is where a trip's DAYS live, so it is where the per-day advice is
// rendered — see _wtDayPlan for what is (and is not) fed into it yet.
import { buildDayPlan } from '/js/trip-day-plan.mjs';

var WT_CSS = ''
  + '.weather-timeline-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
  // ── Mini body: sparkline stage + stat row ──────────────────────────
  + '.wt-mini-body{display:flex;flex-direction:column;gap:8px;margin-top:2px;}'
  + '[data-widget-state="mini"] .wt-mini-body{display:none!important;}'
  // ── Mini day tabs (multi-day trips): condensed D1 · Fri switcher ──
  // The .wt-mn-tabs / .wt-mn-tab pill chrome is CANONICAL — defined once
  // in src/styles/styles/_widgets.css (shared widget chrome) and reused by
  // the TripDesigner conditions-preview day row. Only the mini-stage
  // layout rules stay local. Same button reset (legacy _forms.css leak)
  // applies via the canonical .wt-mn-tab rule.
  + '.mn-stage{position:relative;height:64px;background:linear-gradient(180deg,rgba(255,255,255,0.045) 0%,rgba(255,255,255,0.012) 100%),var(--bg-elevated,#162033);border:1px solid var(--border-strong,rgba(255,255,255,0.13));border-radius:var(--radius-sm,8px);overflow:hidden;display:none;}'
  + '.mn-svg{position:absolute;inset:0;width:100%;height:100%;display:block;z-index:1;}'
  + '.mn-band{position:absolute;top:0;bottom:0;z-index:2;background:linear-gradient(180deg,rgba(16,185,129,0.13) 0%,rgba(6,182,212,0.04) 100%);border-left:2px dashed var(--success-border,rgba(16,185,129,0.35));border-right:2px dashed var(--purple-border,rgba(168,85,247,0.35));pointer-events:none;transition:left 0.3s ease,width 0.3s ease;}'
  + '.mn-dot{position:absolute;transform:translate(-50%,-50%);width:9px;height:9px;border-radius:50%;border:2px solid #fff;z-index:3;pointer-events:none;box-shadow:0 0 8px rgba(0,0,0,0.5);}'
  + '.mn-dot.cold{background:var(--ice,#38bdf8);box-shadow:0 0 8px rgba(56,189,248,0.8);}'
  + '.mn-dot.hot{background:var(--warning,#f59e0b);box-shadow:0 0 8px rgba(245,158,11,0.8);}'
  + '.mn-scrub{position:absolute;top:0;bottom:0;width:1px;background:var(--accent,#06b6d4);opacity:0;transition:opacity 0.15s ease;z-index:4;pointer-events:none;box-shadow:0 0 6px rgba(6,182,212,0.6);}'
  + '.mn-stage:hover .mn-scrub{opacity:0.9;}'
  + '.mn-readout{position:absolute;top:5px;right:6px;font-family:var(--font-mono,monospace);font-size:9px;font-weight:700;color:var(--text-primary,#f8fafc);background:rgba(0,0,0,0.72);padding:2px 7px;border-radius:99px;z-index:5;pointer-events:none;}'
  + '.mn-readout[hidden]{display:none;}'

  // ── Next-events pager (user request) — compact rows between the stats
  // and the widget edge, with ▲/▼ arrows to scroll through the day's
  // timeline events. Legacy `button` reset keeps the arrows content-sized.
  + '.mn-next{display:grid;grid-template-columns:22px 1fr 22px;align-items:stretch;gap:4px;margin-top:6px;}'
  + '.mn-next-arrow{display:inline-flex;align-items:center;justify-content:center;width:100%;min-height:24px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.02);border-radius:7px;color:var(--text-secondary,#94a3b8);font-size:8px;line-height:1;cursor:pointer;padding:0;margin:0;box-sizing:border-box;flex:0 0 auto;transition:background 0.15s ease,color 0.15s ease,border-color 0.15s ease;}'
  + '.mn-next-arrow:hover{background:rgba(255,255,255,0.07);color:var(--text-primary,#f8fafc);border-color:rgba(255,255,255,0.18);}'
  + '.mn-next-arrow:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
  + '.mn-next-arrow[disabled]{opacity:0.3;cursor:default;pointer-events:none;}'
  + '.mn-next-list{display:flex;flex-direction:column;gap:3px;min-width:0;}'
  + '.mn-next-row{display:flex;align-items:center;gap:6px;padding:4px 7px;border-radius:7px;border:1px solid var(--border-mockup,rgba(255,255,255,0.06));background:rgba(255,255,255,0.015);min-width:0;}'
  + '.mn-next-time{font-family:var(--font-mono,monospace);font-size:9.5px;font-weight:700;color:var(--text-accent,#22d3ee);flex-shrink:0;font-variant-numeric:tabular-nums;}'
  // Day chip on each pager row — same condensed day format as the full
  // widget's day separators/tabs (user request: add the day to the rows).
  + '.mn-next-day{font-family:var(--font-mono,monospace);font-size:8px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase;color:var(--text-tertiary,#64748b);background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08);border-radius:5px;padding:1px 5px;flex-shrink:0;}'
  + '.mn-next-ico{display:inline-flex;align-items:center;font-size:11px;line-height:1;flex-shrink:0;}'
  + '.mn-next-ico svg{display:block}'
  + '.mn-next-txt{font-size:10.5px;font-weight:600;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}'
  // Rail dot per row — same as the full widget's .wtf-ev-dot family so the
  // mini mirrors the full timeline's event-dot visual language (user
  // request): red pulsing warn dot on hazard rows, colored dot otherwise.
  + '.wtf-ev-dot-rail{display:inline-flex;align-items:center;flex-shrink:0;}'
  + '.wtf-ev-dot{position:relative;z-index:1;align-self:center;width:9px;height:9px;border-radius:50%;background:var(--text-tertiary,#64748b);border:2px solid var(--bg-card,#111a2e);box-shadow:0 0 6px rgba(0,0,0,0.5);flex-shrink:0;}'
  + '.wtf-ev-dot.cyan{background:var(--accent,#06b6d4);}'
  + '.wtf-ev-dot.cold{background:var(--ice,#38bdf8);}'
  + '.wtf-ev-dot.hot{background:var(--warning,#f59e0b);}'
  + '.wtf-ev-dot.rain{background:var(--ice,#38bdf8);}'
  + '.wtf-ev-dot.wind{background:var(--purple,#a855f7);}'
  + '.wtf-ev-dot.depart{background:var(--success,#10b981);}'
  + '.wtf-ev-dot.camp{background:var(--purple,#a855f7);}'
  + '.wtf-ev-dot.return{background:var(--success,#10b981);}'
  // Dot severity mirrors the row tint: orange for medium, red pulse for
  // severe (user request).
  + '.wtf-ev-dot.warn{background:var(--warning,#f59e0b);box-shadow:0 0 8px rgba(245,158,11,0.7);}'
  + '.wtf-ev-dot.warn-red{background:var(--critical,#ef4444);box-shadow:0 0 10px rgba(239,68,68,0.8);animation:wtf-warn-pulse 2.4s ease-in-out infinite;}'
  + '@keyframes wtf-warn-pulse{0%,100%{box-shadow:0 0 6px rgba(239,68,68,0.5);}50%{box-shadow:0 0 13px rgba(239,68,68,0.95);}}'
  + '.mn-next-row.pin-depart{border-color:rgba(16,185,129,0.28);background:rgba(16,185,129,0.07);}'
  + '.mn-next-row.pin-depart .mn-next-time{color:var(--success,#10b981);}'
  + '.mn-next-row.pin-camp{border-color:rgba(168,85,247,0.28);background:rgba(168,85,247,0.07);}'
  + '.mn-next-row.pin-camp .mn-next-time{color:var(--purple,#a855f7);}'
  + '.mn-next-row.pin-return{border-color:rgba(16,185,129,0.28);background:rgba(16,185,129,0.07);}'
  + '.mn-next-row.pin-return .mn-next-time{color:var(--success,#10b981);}'
  // Hazard rows in the pager get the same amber treatment as the full
  // widget's .warn-row (user request: highlight hazards as the full widget
  // does) — amber tint + warning clock for MEDIUM warnings; severe warnings
  // get the reddish .warn-red tint instead (user request: red for severe,
  // orange for medium).
  + '.mn-next-row.warn{border-color:rgba(245,158,11,0.32);background:linear-gradient(90deg,rgba(245,158,11,0.12) 0%,transparent 70%);}'
  + '.mn-next-row.warn .mn-next-time{color:var(--warning,#f59e0b);}'
  + '.mn-next-row.warn .mn-next-txt{color:rgba(253,230,190,0.95);}'
  + '.mn-next-row.warn-red{border-color:rgba(239,68,68,0.4);background:linear-gradient(90deg,rgba(239,68,68,0.16) 0%,transparent 70%);}'
  + '.mn-next-row.warn-red .mn-next-time{color:var(--critical,#ef4444);}'
  + '.mn-next-row.warn-red .mn-next-txt{color:rgba(254,205,205,0.98);}'
  + '.mn-next-apply{flex-shrink:0;margin:0 0 0 auto;padding:2px 8px;border-radius:999px;border:1px solid rgba(16,185,129,0.35);background:rgba(16,185,129,0.12);color:var(--success,#10b981);font-size:9.5px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase;cursor:pointer;width:auto;box-sizing:border-box;transition:background 0.15s ease,border-color 0.15s ease;}'
  + '.mn-next-apply:hover{background:rgba(16,185,129,0.22);border-color:rgba(16,185,129,0.55);}'
  + '.mn-next-apply:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
  + '.mn-next-row.pin-depart .mn-next-apply{border-color:rgba(16,185,129,0.35);background:rgba(16,185,129,0.12);color:var(--success,#10b981);}'
  // Mini-preview tinted stroke icons (replacing emoji glyphs).
  + '.weather-timeline-widget .widget-mini-preview .mp-ico{color:var(--text-secondary,#94a3b8);}'
  + '.weather-timeline-widget .widget-mini-preview .mp-ico svg{display:block;width:14px;height:14px;}'
  + '.weather-timeline-widget .widget-mini-preview .mp-ico.mp-cold{color:var(--ice,#38bdf8);}'
  + '.weather-timeline-widget .widget-mini-preview .mp-ico.mp-hot{color:var(--warning,#f59e0b);}'
  // ── Hazard chip (header meta) — the single hazard state on the mini ──
  + '.wt-haz-chip{display:none;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:10px;font-weight:800;font-family:var(--font-mono,monospace);letter-spacing:0.4px;text-transform:uppercase;cursor:default;border:1px solid transparent;background:transparent;width:auto;margin:0;box-sizing:border-box;flex-shrink:0;}'
  + '.wt-haz-chip.show{display:inline-flex;}'
  + '.wt-haz-chip.yellow{color:var(--warning,#f59e0b);background:var(--warning-soft,rgba(245,158,11,0.12));border-color:var(--warning-border,rgba(245,158,11,0.35));}'
  + '.wt-haz-chip.red{color:var(--critical,#ef4444);background:var(--critical-soft,rgba(239,68,68,0.12));border-color:var(--critical-border,rgba(239,68,68,0.35));box-shadow:0 0 12px rgba(239,68,68,0.25);}'
  + '@media (prefers-reduced-motion:reduce){.mn-scrub,.mn-band{transition:none!important;}}';

/**
 * Canonical multi-day demo dataset (mockup v3 shape). Each day carries a
 * 24h hourly series ({h,t,r,g} + scenario flags) from which the curve, the
 * band, the dots and the event list are ALL derived — no hand-tuned SVG
 * paths. Day 4 is the quick-trip scenario (no camping, small range): it
 * stays in the data and is scenario-aware in every renderer, but its tab is
 * hidden in the FullWidget (user request: "take that button outside").
 */
var DEFAULT_MULTI_DAY = {
  1: {
    date: 'Day 1 · Fri, Aug 21',
    dawn: '05:42', dusk: '20:09',
    departTime: '06:30', campTime: '18:15',
    coldest: { temp: '-1.8°C', time: '05:30', label: 'Dawn' },
    hottest: { temp: '21.4°C', time: '14:00', label: 'Peak' },
    hours: [
      { h: '00', t: 1, r: 0, g: 12 }, { h: '02', t: 0, r: 0, g: 14 }, { h: '04', t: -1, r: 0, g: 15 }, { h: '05', t: -2, r: 0, g: 16, extreme: 'cold' },
      { h: '06', t: 1, r: 5, g: 18, depart: true }, { h: '07', t: 3, r: 5, g: 20 }, { h: '08', t: 6, r: 5, g: 22 }, { h: '09', t: 9, r: 5, g: 24 },
      { h: '10', t: 12, r: 10, g: 28 }, { h: '11', t: 15, r: 15, g: 32 }, { h: '12', t: 18, r: 25, g: 36 }, { h: '13', t: 20, r: 45, g: 40 },
      { h: '14', t: 21, r: 80, g: 48, extreme: 'hot' }, { h: '15', t: 19, r: 85, g: 45 }, { h: '16', t: 17, r: 60, g: 38 }, { h: '17', t: 14, r: 30, g: 30 },
      { h: '18', t: 11, r: 15, g: 22, camp: true }, { h: '19', t: 8, r: 10, g: 18 }, { h: '20', t: 6, r: 5, g: 15 }, { h: '21', t: 4, r: 0, g: 14 },
      { h: '22', t: 3, r: 0, g: 12 }, { h: '23', t: 2, r: 0, g: 10 }
    ]
  },
  2: {
    date: 'Day 2 · Sat, Aug 22',
    dawn: '05:43', dusk: '20:07',
    departTime: '06:00', campTime: '17:45',
    coldest: { temp: '0.5°C', time: '05:00', label: 'Dawn' },
    hottest: { temp: '17.8°C', time: '13:30', label: 'Peak' },
    hours: [
      { h: '00', t: 3, r: 0, g: 10 }, { h: '02', t: 2, r: 0, g: 12 }, { h: '04', t: 1, r: 0, g: 14 }, { h: '05', t: 0, r: 0, g: 15, extreme: 'cold' },
      { h: '06', t: 2, r: 0, g: 16, depart: true }, { h: '07', t: 5, r: 0, g: 18 }, { h: '08', t: 8, r: 0, g: 20 }, { h: '09', t: 11, r: 5, g: 22 },
      { h: '10', t: 13, r: 5, g: 24 }, { h: '11', t: 15, r: 10, g: 26 }, { h: '12', t: 16, r: 15, g: 28 }, { h: '13', t: 18, r: 10, g: 30, extreme: 'hot' },
      { h: '14', t: 17, r: 10, g: 32 }, { h: '15', t: 16, r: 10, g: 28 }, { h: '16', t: 14, r: 5, g: 25 }, { h: '17', t: 12, r: 5, g: 20, camp: true },
      { h: '18', t: 10, r: 0, g: 16 }, { h: '19', t: 8, r: 0, g: 14 }, { h: '20', t: 6, r: 0, g: 12 }, { h: '21', t: 5, r: 0, g: 10 },
      { h: '22', t: 4, r: 0, g: 10 }, { h: '23', t: 3, r: 0, g: 8 }
    ]
  },
  3: {
    date: 'Day 3 · Sun, Aug 23',
    dawn: '05:44', dusk: '20:05',
    departTime: '07:00', campTime: '16:30',
    coldest: { temp: '-3.2°C', time: '05:45', label: 'Freeze' },
    hottest: { temp: '14.5°C', time: '13:00', label: 'Summit Pass' },
    hours: [
      { h: '00', t: -1, r: 0, g: 18 }, { h: '02', t: -2, r: 0, g: 20 }, { h: '04', t: -3, r: 0, g: 22 }, { h: '05', t: -3, r: 0, g: 25, extreme: 'cold' },
      { h: '06', t: -1, r: 0, g: 25 }, { h: '07', t: 2, r: 0, g: 24, depart: true }, { h: '08', t: 5, r: 0, g: 22 }, { h: '09', t: 8, r: 0, g: 20 },
      { h: '10', t: 10, r: 5, g: 20 }, { h: '11', t: 12, r: 5, g: 22 }, { h: '12', t: 14, r: 5, g: 24 }, { h: '13', t: 15, r: 5, g: 26, extreme: 'hot' },
      { h: '14', t: 13, r: 10, g: 28 }, { h: '15', t: 11, r: 15, g: 30 }, { h: '16', t: 9, r: 10, g: 25, camp: true }, { h: '17', t: 7, r: 5, g: 20 },
      { h: '18', t: 5, r: 0, g: 18 }, { h: '19', t: 3, r: 0, g: 15 }, { h: '20', t: 2, r: 0, g: 14 }, { h: '21', t: 1, r: 0, g: 12 },
      { h: '22', t: 0, r: 0, g: 10 }, { h: '23', t: -1, r: 0, g: 10 }
    ]
  },
  // Quick trip scenario (user request): no camping, small range — depart
  // 17:00, back by ~19:30 (2–3h evening loop). Tab hidden in the FullWidget.
  4: {
    date: 'Quick · Mon, Aug 24',
    quickTrip: true,
    dawn: '05:45', dusk: '20:03',
    departTime: '17:00', returnTime: '19:30', campTime: null,
    // Warm summer evening: the 24h minimum (13°C) really is the return hour,
    // so the curve's coldest dot lands on the trip end — matching the
    // metadata the stat row shows.
    coldest: { temp: '13°C', time: '19:30', label: 'Return' },
    hottest: { temp: '18°C', time: '13:00', label: 'Peak' },
    hours: [
      { h: '00', t: 15, r: 0, g: 8 }, { h: '01', t: 15, r: 0, g: 8 }, { h: '02', t: 14, r: 0, g: 8 }, { h: '03', t: 14, r: 0, g: 9 },
      { h: '04', t: 14, r: 0, g: 9 }, { h: '05', t: 14, r: 0, g: 10 }, { h: '06', t: 15, r: 0, g: 10 }, { h: '07', t: 16, r: 0, g: 11 },
      { h: '08', t: 17, r: 0, g: 12 }, { h: '09', t: 17, r: 0, g: 13 }, { h: '10', t: 17, r: 0, g: 14 }, { h: '11', t: 17, r: 0, g: 15 },
      { h: '12', t: 17, r: 0, g: 16 }, { h: '13', t: 18, r: 5, g: 17 }, { h: '14', t: 17, r: 5, g: 18 }, { h: '15', t: 17, r: 5, g: 19 },
      { h: '16', t: 17, r: 10, g: 20 }, { h: '17', t: 16, r: 10, g: 22, depart: true }, { h: '18', t: 15, r: 25, g: 20 },
      { h: '19', t: 13, r: 35, g: 18, return: true }, { h: '20', t: 13, r: 15, g: 15 }, { h: '21', t: 14, r: 5, g: 12 },
      { h: '22', t: 14, r: 0, g: 10 }, { h: '23', t: 15, r: 0, g: 9 }
    ]
  }
};

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
}

function _isDemoMode() {
  // Delegate to the single source of truth (WeatherDemoState).
  // Fallback to the legacy inline PKA read for the pre-mirror boot
  // window where the module hasn't loaded yet.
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

function _t(key, fallback) {
  try {
    var dict = typeof window !== 'undefined' && window.i18nDict;
    var entry = dict && dict[key];
    if (entry && typeof entry === 'object') return entry[_detectLocale()] || entry.en || fallback;
  } catch (_) {}
  return fallback || key;
}
function _tf(key, fallback, vars) {
  var s = _t(key, fallback);
  if (vars && s && s.replace) {
    for (var k in vars) { if (Object.prototype.hasOwnProperty.call(vars, k)) s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k])); }
  }
  return s;
}

/**
 * Canonical weather demo / API-key entry point (Forecast canon): when the
 * weather plugin is enabled but its OpenWeather key is missing, the header's
 * .w-meta badge becomes a gold "Demo data" pill wired to the shared
 * DemoDataDialog explainer. Detection goes through PluginKeyAvailability.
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

// ══════════════════════════════════════════════════════════════════════
// Shared data + geometry helpers — exported for WeatherTimelineFullWidget.
// Everything below derives from the hourly series (one x-scale, 24 columns
// = 24 hours), so the curve, the band, the dots and the strip always agree.
// ══════════════════════════════════════════════════════════════════════

/** Full 24h series (0..23): any missing hour is interpolated so the curve
 *  and the grid always have exactly 24 columns on one x-scale. */
function fullHours(d) {
  var out = [];
  for (var h = 0; h < 24; h++) {
    var hit = null;
    for (var i = 0; i < (d.hours || []).length; i++) {
      if (parseInt(d.hours[i].h, 10) === h) { hit = d.hours[i]; break; }
    }
    if (hit) { out.push(hit); continue; }
    var prev = null, next = null;
    for (var p = h - 1; p >= 0 && !prev; p--) { for (var pi = 0; pi < (d.hours || []).length; pi++) { if (parseInt(d.hours[pi].h, 10) === p) { prev = d.hours[pi]; break; } } }
    for (var n = h + 1; n < 24 && !next; n++) { for (var ni = 0; ni < (d.hours || []).length; ni++) { if (parseInt(d.hours[ni].h, 10) === n) { next = d.hours[ni]; break; } } }
    var t = prev && next ? Math.round((prev.t + next.t) / 2 * 10) / 10 : (prev ? prev.t : (next ? next.t : 0));
    var r = prev && next ? Math.round((prev.r + next.r) / 2) : (prev ? prev.r : (next ? next.r : 0));
    var g = prev && next ? Math.round((prev.g + next.g) / 2) : (prev ? prev.g : (next ? next.g : 0));
    out.push({ h: (h < 10 ? '0' : '') + h, t: t, r: r, g: g, _interp: true });
  }
  return out;
}

/** Actual clock hour of a real hourly slot (0..23), or null. The OWM
 *  hourly array is 3-hour blocks that start at "now" for today — the ARRAY
 *  INDEX is not the clock hour, and treating it as such shifts every slot
 *  and (with peak-temp fills for missing hours) fabricated a "Heatwave
 *  around 00:00". The payload always carries the slot's real time
 *  (tz-corrected, e.g. "15:00") and/or a unix dt; prefer time, fall back to
 *  dt's local hour, then the caller's index fallback. */
function _slotRealHour(ent, fallbackIdx) {
  try {
    var src = (ent && ent.time != null) ? ent.time : (ent && ent.slot && ent.slot.time != null ? ent.slot.time : '');
    var tm = String(src).match(/(\d{1,2}):(\d{2})/);
    if (tm) {
      var h = parseInt(tm[1], 10);
      if (h >= 0 && h < 24) return h;
    }
    if (ent && typeof ent.dt === 'number') {
      var h2 = new Date(ent.dt * 1000).getHours();
      if (h2 >= 0 && h2 < 24) return h2;
    }
  } catch (_) { /* best-effort */ }
  return (typeof fallbackIdx === 'number') ? fallbackIdx : null;
}

/** Shared x-scale: hour → fraction of width (column centers, 1/24 each). */
function hourX(h) { return (h + 0.5) / 24; }

/** "HH:MM" (24h) → percentage of the day. */
function timePct(t) {
  var p = String(t).split(':');
  var h = parseInt(p[0], 10) || 0, m = parseInt(p[1] || '0', 10) || 0;
  return ((h + m / 60) / 24) * 100;
}

/** "HH:MM" → minutes since midnight (for past/future comparisons). */
function _timeToMin(t) {
  var p = String(t == null ? '' : t).split(':');
  return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1] || '0', 10) || 0);
}

/** Current local clock as "HH:MM". */
function _nowHHMM() {
  var d = new Date();
  var h = d.getHours(), m = d.getMinutes();
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}

/** Does a day label ("Day 1 · Fri, Aug 21" / "D2 · Fri, 21/08") belong to
 *  TODAY?
 *
 *  The label's own CALENDAR DATE is compared first. Weekday-only matching
 *  treated a trip day in ANOTHER WEEK (same weekday) as today, so the
 *  timeline re-pinned "Recommended depart" to "Best depart" and dropped the
 *  day's past-clock events: depart/return rows pegged to today instead of
 *  the trip range (user report). Labels that carry no date keep the legacy
 *  weekday-token comparison. */
function _isTodayLabel(dateStr) {
  try {
    var s = String(dateStr || '');
    var now = new Date();
    // "Aug 21" / "Sep 11" — the weekday-first label shape.
    var md = s.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})\b/i);
    if (md) {
      var MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      return MON.indexOf(String(md[1]).toLowerCase()) === now.getMonth()
        && parseInt(md[2], 10) === now.getDate();
    }
    // "21/08" — the day/month label shape the roster uses.
    var dm = s.match(/\b(\d{1,2})\/(\d{1,2})\b/);
    if (dm) return (parseInt(dm[2], 10) - 1) === now.getMonth() && parseInt(dm[1], 10) === now.getDate();
    // Legacy labels without a date ("Day 1 · Fri"): weekday token only.
    var m = s.match(/\u00b7\s*([A-Za-z]{3})/);
    if (!m) return false;
    var today = now.toLocaleDateString('en-US', { weekday: 'short' });
    return String(today).slice(0, 3).toLowerCase() === String(m[1]).toLowerCase();
  } catch (_) { return false; }
}

/** True when a day label resolves to a calendar date before today. "Today"
 *  labels are never past. Year-boundary tolerance handles near-year trips. */
function _isPastDayLabel(dateStr) {
  try {
    var s = String(dateStr || '');
    if (!s) return false;
    if (_isTodayLabel(s)) return false;
    var now = new Date();
    var todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var md = s.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})\b/i);
    if (md) {
      var MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      var mi = MON.indexOf(String(md[1]).toLowerCase());
      if (mi < 0) return false;
      var d1 = new Date(now.getFullYear(), mi, parseInt(md[2], 10)).getTime();
      var diff = d1 - todayStart;
      if (diff > 183 * 86400000) d1 = new Date(now.getFullYear() - 1, mi, parseInt(md[2], 10)).getTime();
      else if (diff < -183 * 86400000) d1 = new Date(now.getFullYear() + 1, mi, parseInt(md[2], 10)).getTime();
      return d1 < todayStart;
    }
    var dm = s.match(/\b(\d{1,2})\/(\d{1,2})\b/);
    if (dm) {
      var d2 = new Date(now.getFullYear(), parseInt(dm[2], 10) - 1, parseInt(dm[1], 10)).getTime();
      var diff2 = d2 - todayStart;
      if (diff2 > 183 * 86400000) d2 = new Date(now.getFullYear() - 1, parseInt(dm[2], 10) - 1, parseInt(dm[1], 10)).getTime();
      else if (diff2 < -183 * 86400000) d2 = new Date(now.getFullYear() + 1, parseInt(dm[2], 10) - 1, parseInt(dm[1], 10)).getTime();
      return d2 < todayStart;
    }
    return false;
  } catch (_) { return false; }
}

/** Remove calendar days before today from a multi-day roster. Demo data and
 *  rosters with no today/future days are returned unchanged to avoid an empty
 *  timeline. */
function _filterPastDays(multiDayData, isDemo) {
  if (isDemo) return multiDayData || {};
  var src = multiDayData || {};
  var keys = Object.keys(src);
  var out = {};
  var kept = 0;
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var d = src[k];
    if (!d) continue;
    if (_isPastDayLabel(d.date)) continue;
    out[k] = d;
    kept++;
  }
  return kept > 0 ? out : src;
}

/** Events for "now": on the CURRENT day every event whose clock already went
 *  by is dropped — INCLUDING the depart recommendation. It used to re-pin a
 *  passed depart to "Best depart" at the planned time, so an evening card
 *  still advised a 07:00 departure (user report 2026-11-20: "it shows best
 *  depart even if its in the past"). A list of upcoming events must not
 *  contain a past time, and a pin whose window closed is no recommendation. */
function _futureEvents(d) {
  var b = buildEvents(d);
  var today = _isTodayLabel(d && d.date);
  if (!today) return b.events;
  var nowMin = _timeToMin(_nowHHMM());
  // A LIVE TRIP'S WINDOW IS ITS RECORD (user report 2026-12-03: "it is not
  // showing the timeline rows related to the trip's window. it is 'filtered' by
  // NOW's datetime"). On the day itself this dropped EVERY row whose clock had
  // passed — including the depart / return / camp rows that ARE the window — so
  // the moment the user stepped off, the window's own rows vanished from the
  // timeline. A planning trip still drops a passed recommendation: advice that
  // went by is not advice.
  var live = false;
  try {
    live = (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function')
      && String(window.atDeriveTripState() || '') === 'active';
  } catch (_) { live = false; }
  var out = [];
  for (var i = 0; i < b.events.length; i++) {
    var e = b.events[i];
    if (_timeToMin(e.time) < nowMin && !(live && e.pin)) continue;
    out.push(e);
  }
  return out;
}

/** Temperature → y in the 600×90 viewBox (18 hot … 86 cold, padded). */
function tempScale(hrs) {
  var min = Infinity, max = -Infinity;
  for (var i = 0; i < hrs.length; i++) { if (hrs[i].t < min) min = hrs[i].t; if (hrs[i].t > max) max = hrs[i].t; }
  var pad = Math.max(1.5, (max - min) * 0.08);
  return { lo: min - pad, hi: max + pad };
}

function tempY(t, sc) { return 84 - ((t - sc.lo) / (sc.hi - sc.lo)) * 66; }

/** Smooth Catmull-Rom → bezier path through every hourly temp point. */
function buildTempPath(d) {
  var hrs = fullHours(d);
  var sc = tempScale(hrs);
  var pts = [];
  for (var i = 0; i < hrs.length; i++) {
    pts.push({ x: hourX(i) * 600, y: tempY(hrs[i].t, sc) });
  }
  var line = 'M ' + pts[0].x.toFixed(1) + ',' + pts[0].y.toFixed(1);
  for (var j = 0; j < pts.length - 1; j++) {
    var p0 = pts[Math.max(0, j - 1)], p1 = pts[j], p2 = pts[j + 1], p3 = pts[Math.min(pts.length - 1, j + 2)];
    var c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
    var c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
    line += ' C ' + c1x.toFixed(1) + ',' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ',' + c2y.toFixed(1) + ' ' + p2.x.toFixed(1) + ',' + p2.y.toFixed(1);
  }
  return { line: line, area: line + ' L 600,90 L 0,90 Z' };
}

/** Coldest / hottest markers — derived from the same scale, so the dots sit
 *  exactly on the drawn curve. Returns x%/y% + the raw temps. */
function tempDots(d) {
  var hrs = fullHours(d);
  var sc = tempScale(hrs);
  var cIdx = 0, hIdx = 0;
  for (var i = 0; i < hrs.length; i++) {
    if (hrs[i].t < hrs[cIdx].t) cIdx = i;
    if (hrs[i].t > hrs[hIdx].t) hIdx = i;
  }
  function at(idx) {
    return { x: hourX(idx) * 100, y: (tempY(hrs[idx].t, sc) / 90) * 100, temp: hrs[idx].t, h: hrs[idx].h };
  }
  return { cold: at(cIdx), hot: at(hIdx) };
}

// ── Hazard thresholds ──
// heatHigh/heatSevere are °C daily-peak temps (user request 2026-09: a 36°C
// day graded the temperature 'hot' red but raised no warning). heatHigh ≥ 30
// matches the forecast temp grade flipping to 'hot' past 30°, heatSevere ≥ 36
// is a heatwave-level day. UV is not graded here because the forecast/timeline
// day shapes carry no per-day UV data (only current.uvi exists server-side).
var WT_HAZ = { rainHeavy: 60, windHigh: 40, freeze: 0, rainSevere: 80, windSevere: 45, freezeSevere: -3, heatHigh: 30, heatSevere: 36 };

/** Phase grouping for the list (pre-dawn / morning / afternoon / evening). */
function phaseFor(time) {
  var h = parseInt(String(time).split(':')[0], 10);
  if (h < 6) return { id: 'predawn', label: '🌅 Pre-dawn' };
  if (h < 12) return { id: 'morning', label: '☀️ Morning' };
  if (h < 18) return { id: 'afternoon', label: '🌤️ Afternoon' };
  return { id: 'evening', label: '🌙 Evening' };
}

/** Derive the main events for a day from the hourly series. */
function buildEvents(d) {
  var hrs = d.hours || [];
  function get(h, k) { for (var i = 0; i < hrs.length; i++) { if (hrs[i].h === h) return hrs[i][k]; } return null; }

  var rainOnset = null, rainPeak = null, rainPeakVal = -1;
  // Precipitation AMOUNT at the wettest hour (mm per 3h block). 0 means the
  // hour stated no amount — the peak row then shows the probability alone
  // rather than a fabricated "0 mm".
  var rainPeakMm = 0;
  var windPeak = null, windPeakVal = -1;
  var hotVal = null, hotHour = null;
  // Quick-trip days carry dense interpolated cells (_real === false) so the
  // 24h curve/strip stay gapless; those fills can never exceed the REAL
  // seeds, but scanning them lets leading copies tie the peak and claim a
  // fabricated hour ("Heatwave … around 00:00"). Extremes scan real cells
  // only; days without fills (multi-day loop, demo data) are unaffected.
  for (var i = 0; i < hrs.length; i++) {
    var o = hrs[i];
    if (o._real === false) continue;
    if (o.r >= 20 && rainOnset === null && o.h >= '06') rainOnset = o.h;
    if (o.r > rainPeakVal) { rainPeakVal = o.r; rainPeak = o.h; rainPeakMm = (typeof o.p === 'number' && isFinite(o.p)) ? o.p : 0; }
    if (o.g > windPeakVal) { windPeakVal = o.g; windPeak = o.h; }
    if (typeof o.t === 'number' && (hotVal === null || o.t > hotVal)) { hotVal = o.t; hotHour = o.h; }
  }

  // Hour keys in the series are zero-padded STRINGS ("02", "14"), so the
  // naive `h < 10` check would treat "02" as 2 and prepend a second '0'
  // ("002:00"). Coerce to a number first (user report: Heaviest rain showed
  // "002:00").
  function hh(h) {
    var n = parseInt(h, 10);
    if (isNaN(n)) return String(h) + ':00';
    return (n < 10 ? '0' : '') + n + ':00';
  }
  function NUM(s) { var m = String(s).match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; }
  var coldestNum = NUM(d.coldest && d.coldest.temp);

  var hazards = [];
  if (rainPeakVal >= WT_HAZ.rainHeavy) {
    var _rainMm = Math.round(rainPeakMm * 10) / 10;
    var _rainT = hh(rainPeak);
    hazards.push({ ico: '🌧️', text: (rainPeakMm >= 1)
      ? _tf('weatherTimeline.haz.rainHeavyMm', 'Rain chance up to <b>{n}%</b> (<b>{mm} mm</b>) around {t}', { n: rainPeakVal, mm: _rainMm, t: _rainT })
      : _tf('weatherTimeline.haz.rainHeavy', 'Rain chance up to <b>{n}%</b> around {t}', { n: rainPeakVal, t: _rainT })
    });
  }
  if (windPeakVal >= WT_HAZ.windHigh) hazards.push({ ico: '💨', text: _tf('weatherTimeline.haz.windGusts', 'High gusts to <b>{n} km/h</b> around {t}', { n: windPeakVal, t: hh(windPeak) }) });
  if (!isNaN(coldestNum) && coldestNum <= WT_HAZ.freeze) hazards.push({ ico: '🥶', text: _tf('weatherTimeline.haz.freezeLow', 'Freezing low of <b>{temp}</b> near {t}', { temp: (d.coldest && d.coldest.temp) || '', t: (d.coldest && d.coldest.time) || '' }) });

  var freezeWarn = !isNaN(coldestNum) && coldestNum <= WT_HAZ.freeze;
  var rainWarn = rainPeakVal >= WT_HAZ.rainHeavy;
  var windWarn = windPeakVal >= WT_HAZ.windHigh;
  var heatWarn = hotVal !== null && hotVal >= WT_HAZ.heatHigh;
  // Per-event severity: severe (red) vs medium (orange) so the row/dot tint
  // distinguishes them (user request). Thresholds mirror hazardSeverity's red
  // line (rain ≥ 80 / wind ≥ 45 / freeze ≤ -3 / heat ≥ 36); medium covers
  // warn-but-below.
  var freezeSev = freezeWarn ? (coldestNum <= WT_HAZ.freezeSevere ? 'red' : 'yellow') : null;
  var rainSev = rainWarn ? (rainPeakVal >= WT_HAZ.rainSevere ? 'red' : 'yellow') : null;
  var windSev = windWarn ? (windPeakVal >= WT_HAZ.windSevere ? 'red' : 'yellow') : null;
  var heatSev = heatWarn ? (hotVal >= WT_HAZ.heatSevere ? 'red' : 'yellow') : null;
  // Heat warning (user request): a day peaking ≥ 30°C is a yellow "Hot day",
  // ≥ 36°C a red "Heatwave" — the same red/yellow hazard vocabulary as rain /
  // wind / freeze, so every weather surface (day chips, hero ⚠, Hazards
  // section, timeline rows) flags it with the SAME helper.
  if (heatWarn) {
    var _heatKey = heatSev === 'red' ? 'weatherTimeline.haz.heatwave' : 'weatherTimeline.haz.hotDay';
    var _heatFb = heatSev === 'red' ? 'Heatwave up to <b>{n}°C</b> around {t}' : 'Hot day up to <b>{n}°C</b> around {t}';
    hazards.push({ ico: '🥵', text: _tf(_heatKey, _heatFb, { n: Math.round(hotVal), t: hh(hotHour) }) });
  }

  // Peak rows (Heaviest rain / Strongest gusts) are only pushed when the
  // day actually has weather worth flagging (user report 2026-09: a calm
  // evening loop advertised "Heaviest rain 0%" and "Strongest gusts 8
  // km/h" — pure noise). Rain needs a real chance of rain (≥ 30%, the
  // advisory rain floor); gusts need ≥ 25 km/h, the level where the hourly
  // strip starts drawing its gust marker. Below those floors the row is
  // dropped and the day reads clean. The row copy is severity-aware too:
  // below warning level it describes a wet/breezy hour plainly instead of
  // telling the hiker to seek shelter / watch ridgelines.
  var showRainPeak = rainPeakVal >= 30;
  var showWindPeak = windPeakVal >= 25;
  // Chronological order, one row per event, phase grouped. Ties at the same
  // clock time keep a stable priority. Quick-trip branch: no camping — the
  // pre-dawn cold/dip rows and the camp row are dropped, a Return row closes
  // the loop.
  var isQuick = !!d.quickTrip;
  var ev = [];
  if (!isQuick) {
    ev.push({ time: d.coldest.time, ico: '🥶', title: 'Coldest dip', sub: 'Freezing low near dawn — layer up before moving.', val: d.coldest.temp, cls: 'temp-cold', dot: 'cold', warn: freezeWarn, sev: freezeSev, cap: freezeWarn ? 'Freeze' : 'Low' });
    ev.push({ time: d.dawn, ico: '🌅', title: 'Dawn / sunrise', sub: 'First light. Trek window opens from here.', val: '', cls: 'empty', dot: 'cyan' });
  }
  // The day's own advice rides the depart row (see _wtPlanNoteText): a hot day,
  // a stretch longer than daylight, "3 km behind the plan" — the sentence the
  // user needs on the morning they are reading it. A LIVE trip that has not
  // moved gets its own sentence instead of a generic note: it compares the
  // start the user chose against the clock (see _wtNotLeftText).
  var planNote = _wtPlanNoteText(d.planNotes);
  var notLeftNote = _wtNotLeftText(d.plan);
  var departSub = isQuick ? _t('weatherTimeline.departSubQuick', 'Quick evening loop — out and back, no camp needed.') : _t('weatherTimeline.departSubDefault', 'Start window opens — beat the midday heat & storms.');
  // A LOCKED WINDOW IS A RECORD, NOT ADVICE (user request 2026-12-03: "fix
  // locked row copy"). Once the trip has started its times are the plan the
  // user is walking, and `_wtTimesLocked()` already hides the Apply buttons
  // that would change them — so the rows must not call those times
  // "Recommended", advice the reader can no longer take. Same rule, same rows.
  var _locked = _wtTimesLocked();
  var departTitle = _locked ? _t('weatherTimeline.planDepart', 'Depart') : _t('weatherTimeline.recommendedDepart', 'Recommended depart');
  var returnTitle = _locked ? _t('weatherTimeline.planReturn', 'Return') : _t('weatherTimeline.recommendedReturn', 'Recommended return');
  var campTitle = _locked ? _t('weatherTimeline.planCamp', 'Camp') : _t('weatherTimeline.recommendedCamp', 'Recommended camp');
  if (_locked) {
    departSub = isQuick
      ? _t('weatherTimeline.planDepartSubQuick', 'Quick loop — the start and return your trip plan holds.')
      : _t('weatherTimeline.planDepartSub', 'Start time from your trip plan.');
  }
  if (planNote) departSub = planNote;
  if (notLeftNote) departSub = notLeftNote;
  // A PAST day with check-ins states the RECORD instead of the advice: the
  // plan's clock is history, so the row reads when the day actually started and
  // how far off the plan that was, with the planned time in its tooltip. It
  // also stops being the plan's PIN row — a record is not a recommendation, so
  // there is nothing to "apply" and nothing for _futureEvents to re-pin.
  var actual = _wtActual(d);
  var actualStart = (actual && actual.startIso) ? _wtActualCopy('start', actual) : null;
  var actualEnd = (actual && actual.endIso) ? _wtActualCopy('end', actual) : null;
  ev.push(actualStart
    ? { time: actual.startIso, ico: '🚀', title: actualStart.title, sub: actualStart.tip, tip: actualStart.tip, dot: 'depart' }
    : { time: d.departTime, ico: '🚀', title: departTitle, sub: departSub, pill: 'start', dot: 'depart', pin: 'depart', startedLate: !!(d.plan && d.plan.notLeftYet) });
  var _rainOnsetH = rainOnset != null ? hh(rainOnset) : '';
  var _rainPeakH = (showRainPeak && rainPeak != null) ? hh(rainPeak) : '';
  var _rainSameHour = !!(_rainOnsetH && _rainPeakH && _rainOnsetH === _rainPeakH);
  if (rainOnset && !(_rainSameHour && showRainPeak)) {
    ev.push({ time: _rainOnsetH, ico: '💧', title: 'Rain begins', sub: 'Precipitation moves in — waterproofs on.', val: get(rainOnset, 'r') + '%', cls: 'rain', dot: 'rain', cap: 'Chance', warn: rainWarn, sev: rainSev });
  }
  // The peak row states the AMOUNT beside the probability when the payload
  // gave one ("8 mm · 60%"): 90% of 0.2 mm and 20% of 12 mm both look like
  // "some rain" on a percentage alone, and only the second one needs a shell.
  // If rain begins at the same hour as the peak, combine into one row.
  if (showRainPeak) {
    var _rainPeakSub = rainWarn ? 'Peak precipitation hour — seek shelter if exposed.' : 'Wettest hour of the day — otherwise mostly dry.';
    if (_rainSameHour) _rainPeakSub = 'Rain begins and peaks this hour — ' + (rainWarn ? 'seek shelter if exposed.' : 'wettest hour of the day.');
    ev.push({ time: _rainPeakH, ico: '🌧️', title: 'Heaviest rain', sub: _rainPeakSub, val: (rainPeakMm >= 1 ? (Math.round(rainPeakMm * 10) / 10) + ' mm · ' : '') + rainPeakVal + '%', cls: 'rain', dot: 'rain', cap: rainPeakMm >= 1 ? 'Peak' : 'Chance', warn: rainWarn, sev: rainSev, peakCrit: rainWarn });
  }
  if (!isQuick) {
    // Heat-aware "Hottest peak" row: ≥ 30° gets the same warn dot + severity
    // tint as the rain/wind/freeze rows (red heatwave vs yellow hot day).
    ev.push({ time: d.hottest.time, ico: heatWarn ? '🥵' : '☀️', title: heatSev === 'red' ? 'Heatwave peak' : 'Hottest peak', sub: heatSev === 'red' ? 'Heatwave — plan around the heat; hydrate and use shade.' : (heatWarn ? 'Hot day — carry extra water and plan shade breaks.' : 'Highest sun & storm risk of the day.'), val: d.hottest.temp, cls: 'temp-hot', dot: 'hot', cap: heatSev === 'red' ? 'Heatwave' : (heatWarn ? 'Hot' : 'Peak heat'), warn: heatWarn, sev: heatSev });
  }
  if (showWindPeak) ev.push({ time: hh(windPeak), ico: '💨', title: 'Strongest gusts', sub: windWarn ? 'Wind risk for ridgelines & exposed passes.' : 'Breeziest hour — otherwise mostly calm.', val: windPeakVal + ' km/h', cls: 'wind', dot: 'wind', cap: 'Peak', warn: windWarn, sev: windSev, peakCrit: windWarn });
  if (isQuick) {
    ev.push({ time: d.returnTime, ico: '🏁', title: returnTitle, sub: _locked
      ? _t('weatherTimeline.planReturnSubQuick', 'The return your trip plan holds — no camping.')
      : _t('weatherTimeline.recommendedReturnSubQuick', 'Back at the trailhead before full dark — no camping.'), pill: 'return', dot: 'return', pin: 'return' });
    ev.push({ time: d.dusk, ico: '🌇', title: _t('weatherTimeline.duskSunset', 'Dusk / sunset'), sub: _t('weatherTimeline.duskSubAlreadyBack', 'Light fades — you are already back.'), val: '', cls: 'empty', dot: 'cyan' });
  } else if (d.planEndKind === 'return') {
    // The last day of a multi-day trip ends at the TRAILHEAD, not at a camp:
    // the per-day plan says so (endKind 'return') and the row must say so too,
    // or the final day advised "settle before nightfall" for a day that ends
    // in the car park.
    ev.push(actualEnd
      ? { time: actual.endIso, ico: '🏁', title: actualEnd.title, sub: actualEnd.tip, tip: actualEnd.tip, dot: 'return' }
      : { time: d.returnTime || d.campTime, ico: '🏁', title: returnTitle, sub: _t('weatherTimeline.recommendedReturnSubTrailhead', 'Back at the trailhead before full dark.'), pill: 'return', dot: 'return', pin: 'return' });
    ev.push({ time: d.dusk, ico: '🌇', title: _t('weatherTimeline.duskSunset', 'Dusk / sunset'), sub: _t('weatherTimeline.duskSubReturnBeforeDark', 'Light fades — aim to be back before full dark.'), val: '', cls: 'empty', dot: 'cyan' });
  } else {
    ev.push(actualEnd
      ? { time: actual.endIso, ico: '⛺', title: actualEnd.title, sub: actualEnd.tip, tip: actualEnd.tip, dot: 'camp' }
      : { time: d.campTime, ico: '⛺', title: campTitle, sub: _locked
        ? _t('weatherTimeline.planCampSub', 'Camp time from your trip plan.')
        : _t('weatherTimeline.recommendedCampSub', 'Target camp time — settle before nightfall.'), pill: 'camp', dot: 'camp', pin: 'camp' });
    ev.push({ time: d.dusk, ico: '🌇', title: _t('weatherTimeline.duskSunset', 'Dusk / sunset'), sub: _t('weatherTimeline.duskSubCampBeforeDark', 'Light fades — aim to be in camp before full dark.'), val: '', cls: 'empty', dot: 'cyan' });
  }

  // Strict chronological sort (stable: same-time keeps insertion order).
  ev.sort(function (a, b) { return String(a.time).localeCompare(String(b.time)); });

  // For quick trips, mark events and hazards outside the trek window as informational
  for (var k = 0; k < ev.length; k++) {
    var curEv = ev[k];
    var st = statusFor(d, { time: curEv.time, depart: curEv.pin === 'depart', return: curEv.pin === 'return', camp: curEv.pin === 'camp' });
    if (st && (st.text === 'PRE-TRIP' || st.text === 'BACK · DONE')) {
      curEv.outsideTrip = true;
      if (curEv.warn) {
        curEv.sev = 'yellow';
        curEv.peakCrit = false;
        if (curEv.sub && !/after (?:your )?trip|before (?:your )?trip/i.test(curEv.sub)) {
          var relNote = st.text === 'BACK · DONE' ? ' (after trip)' : ' (before trip)';
          curEv.sub += relNote;
        }
      }
    }
  }

  for (var hzI = 0; hzI < hazards.length; hzI++) {
    var curHz = hazards[hzI];
    var hzTm = String(curHz.text).match(/(?:around|near)\s+(\d{1,2}:\d{2})/);
    var hzTimeStr = (hzTm && hzTm[1]) || (d.coldest && d.coldest.time) || '';
    curHz.time = hzTimeStr;
    var hzSt = statusFor(d, { time: hzTimeStr });
    if (hzSt && (hzSt.text === 'PRE-TRIP' || hzSt.text === 'BACK · DONE')) {
      curHz.outsideTrip = true;
      curHz.displaySeverity = 'yellow';
      if (hzSt.text === 'BACK · DONE') {
        curHz.note = 'Later today (' + hzTimeStr + ') — after your trip ends' + (d.returnTime ? ' (' + d.returnTime + ')' : '') + '. Caution if delayed.';
      } else {
        curHz.note = 'Earlier today (' + hzTimeStr + ') — before your trip begins' + (d.departTime ? ' (' + d.departTime + ')' : '') + '.';
      }
    }
  }

  return { events: ev, hazards: hazards };
}

/** Hazard severity: yellow (moderate) vs red (severe). */
function hazardSeverity(d) {
  var rainMax = -1, windMax = -1, hotMax = null;
  var hrs = d.hours || [];
  var inTripRainMax = -1, inTripWindMax = -1, inTripHotMax = null;
  // Same real-only scan as buildEvents: interpolated quick-trip fills
  // (_real === false) never exceed real seeds, so skipping them keeps the
  // severity verdict on the real data without changing thresholds.
  for (var i = 0; i < hrs.length; i++) {
    if (hrs[i]._real === false) continue;
    if (hrs[i].r > rainMax) rainMax = hrs[i].r;
    if (hrs[i].g > windMax) windMax = hrs[i].g;
    if (typeof hrs[i].t === 'number' && (hotMax === null || hrs[i].t > hotMax)) hotMax = hrs[i].t;
    if (d.quickTrip) {
      var st = statusFor(d, hrs[i]);
      if (st && st.text !== 'PRE-TRIP' && st.text !== 'BACK · DONE') {
        if (hrs[i].r > inTripRainMax) inTripRainMax = hrs[i].r;
        if (hrs[i].g > inTripWindMax) inTripWindMax = hrs[i].g;
        if (typeof hrs[i].t === 'number' && (inTripHotMax === null || hrs[i].t > inTripHotMax)) inTripHotMax = hrs[i].t;
      }
    }
  }
  var m = String(d.coldest && d.coldest.temp).match(/-?\d+(\.\d+)?/);
  var coldestNum = m ? parseFloat(m[0]) : NaN;

  if (d.quickTrip) {
    if (inTripRainMax >= 80 || inTripWindMax >= 45 || (inTripHotMax !== null && inTripHotMax >= WT_HAZ.heatSevere)) {
      return 'red';
    }
    var coldH = parseInt(String(d.coldest && d.coldest.time).split(':')[0], 10);
    var coldSt = statusFor(d, { h: coldH, time: d.coldest && d.coldest.time });
    if (coldSt && coldSt.text !== 'PRE-TRIP' && coldSt.text !== 'BACK · DONE') {
      if (!isNaN(coldestNum) && coldestNum <= -3) return 'red';
    }
    return 'yellow';
  }

  if (rainMax >= 80 || windMax >= 45 || (!isNaN(coldestNum) && coldestNum <= -3) ||
      (hotMax !== null && hotMax >= WT_HAZ.heatSevere)) return 'red';
  return 'yellow';
}

/**
 * Unified hazard detection for a FORECAST day (the shape ForecastWidget /
 * ForecastFullWidget consume: hourly slots { time, slot: {temp, rain, wind} }),
 * so every weather surface grades hazards with the SAME WT_HAZ thresholds and
 * severity logic as the timeline widgets (user request). Maps the forecast
 * day onto the timeline day shape and reuses buildEvents + hazardSeverity.
 * Returns { severity: 'red' | 'yellow' | null, hazards: [{ico, text, time}] }.
 */
/**
 * Local calendar-day key ("YYYY-MM-DD") for a forecast day. The day shape is
 * not uniform across payload shapers: some carry `dt` (epoch seconds), some a
 * calendar key, some neither. Returns null when the day cannot be placed.
 */
function _forecastDayKey(day) {
  try {
    if (!day || typeof day !== 'object') return null;
    var iso = day.dateISO || day.dateKey;
    if (typeof iso === 'string') {
      var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
      if (m) return m[1] + '-' + m[2] + '-' + m[3];
    }
    var dt = Number(day.dt);
    if (isFinite(dt) && dt > 0) {
      var d = new Date(dt < 1e12 ? dt * 1000 : dt);
      if (!isNaN(d.getTime())) {
        var mm = String(d.getMonth() + 1);
        var dd = String(d.getDate());
        return d.getFullYear() + '-' + (mm.length < 2 ? '0' + mm : mm) + '-' + (dd.length < 2 ? '0' + dd : dd);
      }
    }
  } catch (_) { /* no date → caller leaves hazards unplaced */ }
  return null;
}

function forecastDayHazard(day) {
  var out = { severity: null, hazards: [] };
  if (!day || !Array.isArray(day.hourly) || !day.hourly.length) return out;
  var hours = [];
  var coldestNum = null, coldestTime = '';
  for (var i = 0; i < day.hourly.length; i++) {
    var hd = day.hourly[i];
    var s = hd && hd.slot;
    if (!s) continue;
    var tStr = hd.time || s.time || '';
    var hh = String(tStr).slice(0, 2);
    if (!/^\d{2}$/.test(hh)) hh = (i < 10 ? '0' : '') + i;
    var t = typeof s.temp === 'number' ? s.temp : null;
    var r = typeof s.rain === 'number' ? s.rain : 0;
    var g = typeof s.wind === 'number' ? s.wind : 0;
    var p = typeof s.precipMm === 'number' && isFinite(s.precipMm) ? s.precipMm : 0;
    hours.push({ h: hh, t: t, r: r, g: g, p: p });
    if (t !== null && (coldestNum === null || t < coldestNum)) {
      coldestNum = t;
      coldestTime = hh + ':00';
    }
  }
  if (!hours.length) return out;
  var mapped = {
    hours: hours,
    coldest: { temp: coldestNum !== null ? coldestNum + '°C' : '', time: coldestTime },
    dawn: '06:00', dusk: '20:00',
    departTime: '08:00', campTime: '18:00', returnTime: '19:00',
    hottest: { temp: '', time: '14:00' }
  };
  var b = buildEvents(mapped);
  if (!b.hazards.length) return out;
  out.severity = hazardSeverity(mapped);
  // A hazard that carried only its CLOCK ("07:00") could not be placed in
  // time: the trip-window rule (WeatherHazards.hazardRelation) needs a date or
  // an epoch beside the clock, and with neither it answers 'noWindow' — so a
  // 09/11 downpour counted on a trip that ends on 08/11, and the header chip
  // raised "⚠️ 4" for a one-hour walk (user report 2026-11). Stamp the DAY
  // here once, for every consumer of this builder: the mini chip, the full
  // widget and the insights card.
  var hazDayKey = _forecastDayKey(day);
  out.hazards = b.hazards.map(function (hz) {
    var tm = String(hz.text).match(/(?:around|near)\s+(\d{2}:\d{2})/);
    var time = (tm && tm[1]) || '';
    var rec = { ico: hz.ico, text: hz.text, time: time };
    if (hazDayKey) {
      rec.dateKey = hazDayKey;
      // Day key + clock is a real instant, so a sub-day trip can tell its own
      // 07:00 from a 10:32 start instead of treating the whole day as its own.
      if (time) {
        var at = new Date(hazDayKey + 'T' + time + ':00');
        if (!isNaN(at.getTime())) rec.whenMs = at.getTime();
      }
    }
    return rec;
  });
  return out;
}

/** Scrub status — scenario-aware so a quick trip never claims "camp". */
function statusFor(d, item) {
  var hNum = (item && item.h != null) ? parseInt(item.h, 10) : (item && item.time ? parseInt(String(item.time).split(':')[0], 10) : NaN);
  if (d.quickTrip) {
    var rh = parseInt(String(d.returnTime).split(':')[0], 10);
    var dh = parseInt(String(d.departTime).split(':')[0], 10);
    if (item.depart || (item.time && item.time === d.departTime)) return { text: 'DEPART', cls: 'card-badge green' };
    if (item.return || (item.time && item.time === d.returnTime)) return { text: 'RETURN', cls: 'card-badge green' };
    if (hNum >= dh && hNum < rh) return { text: 'ON TRAIL', cls: 'card-badge cyan' };
    if (hNum >= rh) return { text: 'BACK · DONE', cls: 'card-badge green' };
    return { text: 'PRE-TRIP', cls: 'card-badge purple' };
  }
  if (item.depart) return { text: 'DEPART', cls: 'card-badge green' };
  if (item.camp) return { text: 'CAMP', cls: 'card-badge purple' };
  if (hNum >= 6 && hNum <= 18) return { text: 'ON TRAIL', cls: 'card-badge cyan' };
  return { text: 'IN CAMP · REST', cls: 'card-badge purple' };
}

/** Shared hourly strip renderer: exactly 24 columns (used by the FullWidget). */
function renderHourlyGrid(grid, d) {
  if (!grid) return;
  grid.innerHTML = '';
  var _hgSvg = function (paths, vb) {
    return '<svg class="wtf-svg" viewBox="' + (vb || '0 0 24 24') + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + paths + '</svg>';
  };
  var _hg = {
    sun: _hgSvg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M2 12h2.5M19.5 12H22M4.93 19.07l1.77-1.77M17.3 6.7l1.77-1.77"/>'),
    cold: _hgSvg('<path d="M12 2v20"/><path d="m4.93 4.93 14.14 14.14"/><path d="M2 12h20"/><path d="m19.07 4.93-14.14 14.14"/><path d="m9 5 3 3 3-3"/><path d="m9 19 3-3 3 3"/>'),
    rain: _hgSvg('<path d="M7 15a4 4 0 0 1 .5-7.97A5.5 5.5 0 0 1 18 8.5a3.5 3.5 0 0 1-.5 6.97"/><path d="M8 19v2M12 17v4M16 19v2"/>'),
    partly: _hgSvg('<path d="M12 3v2"/><path d="m5.2 5.2 1.4 1.4"/><path d="M3 12h2"/><circle cx="11" cy="11" r="3.5"/><path d="M7 18a4 4 0 0 1 .5-7.97A5.5 5.5 0 0 1 18 11.5a3.5 3.5 0 0 1-.5 6.5H7z"/>'),
    sunrise: _hgSvg('<path d="M12 3v5"/><path d="m8 6 4-4 4 4"/><path d="M4 18h16"/><path d="M6.5 18a5.5 5.5 0 0 1 11 0"/>'),
    flag: _hgSvg('<path d="M5 21V4"/><path d="M5 4h11l-2.5 3.5L16 11H5"/>'),
    camp: _hgSvg('<path d="M3 20 12 4l9 16"/><path d="M7.5 20 12 12l4.5 8"/>'),
    moon: _hgSvg('<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z"/>')
  };
  fullHours(d).forEach(function (item) {
    var hNum = parseInt(item.h, 10);
    var col = document.createElement('div');
    col.className = 'tl-hour' + ((item.depart || item.camp || item.return) ? ' active-trek' : '');
    var rainH = Math.max(3, (item.r / 100) * 40);
    var hasGust = item.g >= 25;
    var ic = _hg.sun;
    if (item.extreme === 'cold') ic = _hg.cold;
    else if (item.extreme === 'hot') ic = _hg.sun;
    else if (item.r >= 40) ic = _hg.rain;
    else if (item.r > 10) ic = _hg.partly;
    else if (item.depart) ic = _hg.sunrise;
    else if (item.return) ic = _hg.flag;
    else if (item.camp) ic = _hg.camp;
    else if (hNum < 6 || hNum >= 20) ic = _hg.moon;
    col.innerHTML = '<span class="tl-hour-ico" aria-hidden="true">' + ic + '</span>'
      + '<div class="tl-rain-track"><div class="tl-rain-bar' + (item.r >= 40 ? ' heavy' : (item.r > 10 ? ' light' : '')) + '" style="height:' + rainH.toFixed(1) + 'px;" title="Rain ' + item.r + '%"></div></div>'
      + (hasGust ? '<span class="tl-gust-dot" title="Gusts ' + item.g + ' km/h"></span>' : '')
      + '<span class="tl-hour-lbl">' + _esc(item.h) + '</span>';
    grid.appendChild(col);
  });
}

// ══════════════════════════════════════════════════════════════════════
// Data resolution
// ══════════════════════════════════════════════════════════════════════

/** Single source of truth for the "Recommended depart / return" stats.
 *  Uses the SAME recommendation engine as the trip designer's conditions
 *  sidebar pills — tdRecommendedStartInfo + tdRecommendedDurationInfo when
 *  the designer bundle is loaded, TripTimeAdvisor otherwise — so the
 *  timeline never disagrees with the sidebar (user request: one source of
 *  truth, the pills being canonical). Falls back to the classic
 *  hardcoded window only when no engine resolves. */
function _wtRecommendedTimes(draft) {
  var out = { departTime: '06:00', campTime: '18:00', returnTime: null, resolved: false };
  if (typeof window === 'undefined') return out;
  var hhmm = function (ms) {
    if (!ms || isNaN(ms)) return null;
    var d = new Date(ms);
    return (d.getHours() < 10 ? '0' : '') + d.getHours()
      + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
  };
  try {
    // Preferred: the designer's own recommendation functions — the exact
    // source the conditions-sidebar pills render (start = sunrise-aware,
    // activity-aware, heat-aware; return = start + recommended duration).
    if (typeof window.tdRecommendedStartInfo === 'function') {
      var start = window.tdRecommendedStartInfo(draft || {});
      var dep = (start && start.iso) ? new Date(start.iso) : null;
      if (dep && !isNaN(dep.getTime())) {
        out.departTime = hhmm(dep.getTime());
        var durInfo = (typeof window.tdRecommendedDurationInfo === 'function')
          ? window.tdRecommendedDurationInfo(draft || {}) : null;
        var days = (durInfo && typeof durInfo.days === 'number' && durInfo.days > 0)
          ? durInfo.days : 1;
        var effDays = (draft && typeof draft.durationDays === 'number'
          && draft.durationDays > 0 && draft.durationDays < days)
          ? draft.durationDays : days;
        if (effDays < 1) {
          out.campTime = hhmm(dep.getTime() + effDays * 86400000);
        } else {
          var sun = (typeof window.tdComputeSunTimes === 'function')
            ? window.tdComputeSunTimes(dep) : null;
          var sunsetMin = (sun && typeof sun.sunset === 'number') ? sun.sunset : 19 * 60 + 30;
          var dayStart = new Date(dep.getFullYear(), dep.getMonth(), dep.getDate());
          out.campTime = hhmm(dayStart.getTime() + sunsetMin * 60000);
        }
        out.resolved = true;
        return out;
      }
    }
    // Fallback: the canonical TripTimeAdvisor engine (dashboard-only runs
    // where the designer bundle isn't loaded).
    if (window.TripTimeAdvisor && typeof window.TripTimeAdvisor.recommendedDepart === 'function') {
      var A = window.TripTimeAdvisor;
      var base = (draft && draft.startDate) ? new Date(draft.startDate) : new Date();
      if (isNaN(base.getTime())) base = new Date();
      var sunTimes = (typeof A.computeSunTimes === 'function') ? A.computeSunTimes(base) : null;
      var rec = A.recommendedDepart(draft || {}, sunTimes);
      if (rec && rec.iso) {
        out.departTime = String(rec.iso);
        // Same shape guard as the roster: an overnight plan asks the engine
        // for its CAMP time, never a sub-day return (see _wtIsOvernightPlan).
        var quickDur = (!_wtIsOvernightPlan(draft) && draft && typeof draft.durationDays === 'number'
          && draft.durationDays > 0 && draft.durationDays < 1)
          ? draft.durationDays : 0;
        var endTxt = (quickDur > 0 && typeof A.recommendedReturn === 'function')
          ? A.recommendedReturn(draft || {}, base, sunTimes)
          : (typeof A.recommendedCamp === 'function' ? A.recommendedCamp(base, sunTimes) : null);
        var endMin = (typeof endTxt === 'string' && typeof A.parseTimeToMinutes === 'function')
          ? A.parseTimeToMinutes(endTxt) : null;
        if (endMin != null && isFinite(endMin)) {
          var eh = Math.floor(endMin / 60), em = endMin % 60;
          out.campTime = (eh < 10 ? '0' : '') + eh + ':' + (em < 10 ? '0' : '') + em;
        }
        out.resolved = true;
      }
    }
  } catch (_) { /* best-effort — fall through to defaults */ }
  return out;
}

/**
 * The PER-DAY departure plan for the trip's calendar days, or null when the
 * seam cannot answer (partial boot).
 *
 * `_wtRecommendedTimes` answers the trip-level question ONCE — and the day
 * roster stamped that single answer on day 1 while every later day fell back to
 * a generic 06:00/18:00, so a 4-day trip advised the trailhead's clock on day 4.
 * This builds the real thing from `js/trip-day-plan.mjs`: each day gets its own
 * DATE (sunrise moves daily) and its own HEAT (the buffer is per-day), with the
 * place-aware sun times coming from the ONE calculator (`TripTimeAdvisor.
 * sunTimesFor`) — which itself is realm-safe and falls back to a sane latitude
 * when a day carries no point.
 *
 * The per-day POINT and STRETCH come from the trip envelope's own samples
 * (`window.__tdTripEnvelope.entries` → `_wtDayRouteSlices`), which already
 * spread the trip's duration evenly across the route distance — so day 2 is
 * advised for day 2's place with day 2's km, using the SAME split the designer
 * uses, not a second one invented here.
 *
 * The deployed-but-not-departed case is fed too: `mission_deployed_at` is the
 * app's "trip started" marker and a check-in is its "actually moving" marker,
 * so the seam can tell the three states apart instead of re-pinning every day
 * to the current clock.
 */
/**
 * The timeline's per-day route slices come from the trip envelope
 * (`_wtDayRouteSlices`), which resolves ASYNCHRONOUSLY and can now resolve at
 * ANY boot, not only when the Trip Designer opens. So a timeline mounted at
 * dashboard or Active Trip boot reads "no envelope" and keeps the flat
 * trip base — the day-2 stretch would be the trailhead's, not day 2's — until
 * something unrelated forced a remount.
 *
 * One listener per SLOT, released on unmount like every other listener this
 * widget owns (AGENTS.md §6.2 panel cleanup). The event name comes from the
 * service's bridge rather than being spelled here, so the two cannot drift.
 */
function _wtWireEnvelopeSync(slotEl, props) {
  try {
    if (!slotEl || slotEl.__wtEnvelopeWired || typeof window === 'undefined') return;
    if (typeof window.addEventListener !== 'function') return;
    var evt = (window.TripEnvelope && window.TripEnvelope.EVENT) || 'td:weather-envelope-updated';
    var handler = function () {
      if (!slotEl || (typeof slotEl.isConnected === 'boolean' && !slotEl.isConnected)) {
        _wtUnwireEnvelopeSync(slotEl);
        return;
      }
      try { mountWeatherTimelineWidget(slotEl, props || {}); } catch (_) { /* best-effort */ }
    };
    slotEl.__wtEnvelopeWired = handler;
    window.addEventListener(evt, handler);
  } catch (_) { /* no event seam — the timeline still reads the value on its next render */ }
}

function _wtUnwireEnvelopeSync(slotEl) {
  try {
    if (!slotEl || !slotEl.__wtEnvelopeWired || typeof window === 'undefined') return;
    if (typeof window.removeEventListener !== 'function') return;
    var evt = (window.TripEnvelope && window.TripEnvelope.EVENT) || 'td:weather-envelope-updated';
    window.removeEventListener(evt, slotEl.__wtEnvelopeWired);
  } catch (_) {}
  slotEl.__wtEnvelopeWired = null;
}

function _wtEnvelopeEntries() {
  try {
    var env = (typeof window !== 'undefined') ? window.__tdTripEnvelope : null;
    return (env && Array.isArray(env.entries) && env.entries.length) ? env.entries : null;
  } catch (_) { return null; }
}

/**
 * Per-day route slices from the trip envelope's samples: where the day starts,
 * where it ends (the camp) and how far it is. Returns null when the envelope
 * has not run (no route, offline, partial boot) — the caller then keeps the
 * trip base, exactly as before.
 */
function _wtDayRouteSlices() {
  var entries = _wtEnvelopeEntries();
  if (!entries) return null;
  var byDay = {};
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i] || {};
    var day = Number(e.dayIndex);
    var lat = Number(e.lat), lon = Number(e.lon);
    if (!isFinite(day) || day < 0 || !isFinite(lat) || !isFinite(lon)) continue;
    day = Math.round(day);
    var km = Number(e.distKm);
    (byDay[day] || (byDay[day] = [])).push({ km: isFinite(km) ? km : null, lat: lat, lon: lon });
  }
  var out = {};
  var any = false;
  for (var key in byDay) {
    if (!byDay.hasOwnProperty(key)) continue;
    var pts = byDay[key];
    var lo = null, hi = null, loPt = null, hiPt = null;
    for (var j = 0; j < pts.length; j++) {
      if (pts[j].km == null) continue;
      if (lo == null || pts[j].km < lo) { lo = pts[j].km; loPt = pts[j]; }
      if (hi == null || pts[j].km > hi) { hi = pts[j].km; hiPt = pts[j]; }
    }
    var startPt = loPt || pts[0];
    var endPt = hiPt || pts[pts.length - 1];
    out[key] = {
      lat: startPt.lat, lon: startPt.lon,
      latEnd: endPt.lat, lonEnd: endPt.lon,
      km: (lo != null && hi != null) ? Math.round((hi - lo) * 10) / 10 : null
    };
    any = true;
  }
  return any ? out : null;
}

/** The trip's deployment marker (`mission_deployed_at`, number or ISO string)
 *  as ms, or null. Read the same way every other surface reads it. */
function _wtDeployedAt() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.mission_deployed_at || window.localStorage.getItem('mission_deployed_at');
    if (!raw) return null;
    var t = new Date(isNaN(Number(raw)) ? raw : Number(raw)).getTime();
    return isFinite(t) ? t : null;
  } catch (_) { return null; }
}

/**
 * The trip's check-in records. They answer two questions at once: whether
 * anyone has actually moved (the app's movement marker — see the deployed-but-
 * not-departed rule) and WHAT HAPPENED on each day (the record the per-day
 * plan compares against).
 *
 * Read from the SAME route-scoped bucket every check-in surface writes and
 * reads (`RouteUiHelpers.activeRouteKey(draft)`), so the timeline can never
 * attribute another trip's records to this one — the previous all-routes read
 * was only ever asked "has anything moved". Empty array when the store isn't
 * loaded (pre-boot / sandbox).
 */
function _wtCheckins(draft) {
  try {
    var C = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!C || typeof C.loadCheckins !== 'function' || !window.localStorage) return [];
    var R = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var key = (R && typeof R.activeRouteKey === 'function') ? R.activeRouteKey(draft)
      : ((draft && draft.routeId) ? String(draft.routeId) : 'default');
    return C.loadCheckins(window.localStorage, key) || [];
  } catch (_) { return []; }
}

function _wtDayPlan(opts) {
  opts = opts || {};
  if (typeof buildDayPlan !== 'function') return null;   // seam not loaded
  var draft = opts.draft || {};
  // Sun times for a POINT and a DATE, resolved in the order the rest of the
  // widget resolves them: the canonical place-aware seam first
  // (SkyDataService.computeSunTimesForDate — the same one the designer's
  // Environment card and the Skyline widget call, and the only one present in
  // a dashboard-only boot), then the advisor directly, then the designer's
  // home-place date-only helper. No path here does sun math of its own.
  var sunTimesFor = null;
  try {
    var S = (typeof window !== 'undefined') ? window.SkyDataService : null;
    if (S && typeof S.computeSunTimesForDate === 'function') {
      sunTimesFor = function (lat, lon, date) { return S.computeSunTimesForDate(lat, date, lon); };
    }
    var A = (typeof window !== 'undefined') ? window.TripTimeAdvisor : null;
    if (!sunTimesFor && A && typeof A.sunTimesFor === 'function') sunTimesFor = A.sunTimesFor;
    var D = (typeof window !== 'undefined') ? window.tdComputeSunTimes : null;
    if (!sunTimesFor && typeof D === 'function') {
      sunTimesFor = function (lat, lon, date) { return D(date); };
    }
  } catch (_) { sunTimesFor = null; }
  var start = opts.start || null;
  var baseLat = Number(draft.originLat != null ? draft.originLat
    : (draft.originObj && draft.originObj.lat));
  var baseLon = Number(draft.originLon != null ? draft.originLon
    : (draft.originObj && draft.originObj.lon));
  if (!isFinite(baseLat)) baseLat = null;
  if (!isFinite(baseLon)) baseLon = null;
  var count = Math.max(1, Math.round(opts.dayCount || 1));
  var slices = _wtDayRouteSlices();
  // The movement record rides along: the seam attributes each check-in to its
  // own calendar day (see js/trip-day-plan.mjs) and hands back the day's
  // actual start/end with the deltas against this plan.
  var checkins = _wtCheckins(draft);
  // The day's hours of work need a pace; the app's own walking base is the
  // canon (PaceEngine.DEFAULT_BASE_KPH), never a locally invented speed.
  var paceKmh = null;
  try {
    var PE = (typeof window !== 'undefined') ? window.PaceEngine : null;
    if (PE && typeof PE.DEFAULT_BASE_KPH === 'number' && PE.DEFAULT_BASE_KPH > 0) {
      paceKmh = PE.DEFAULT_BASE_KPH;
    }
  } catch (_) { paceKmh = null; }
  var days = [];
  for (var i = 0; i < count; i++) {
    var date = start
      ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
      : null;
    var high = (typeof opts.highFor === 'function') ? opts.highFor(i) : null;
    var slice = slices ? slices[i] : null;
    days.push({
      index: i,
      date: date,
      lat: slice ? slice.lat : baseLat,
      lon: slice ? slice.lon : baseLon,
      latEnd: slice ? slice.latEnd : null,
      lonEnd: slice ? slice.lonEnd : null,
      km: slice ? slice.km : null,
      paceKmh: slice && slice.km != null ? paceKmh : null,
      high: (typeof high === 'number' && isFinite(high)) ? high : null
    });
  }
  try {
    return buildDayPlan({
      startDate: start,
      durationDays: count,
      activity: draft.activity,
      intensity: draft.intensity,
      quickTrip: !!opts.isQuick,
      overnight: !!opts.overnight,
      base: { lat: baseLat, lon: baseLon },
      sunTimesFor: sunTimesFor,
      now: Date.now(),
      startedAt: _wtDeployedAt(),
      moving: checkins.length > 0,
      checkins: checkins,
      days: days
    });
  } catch (_) { return null; }
}

/** The one note a day's depart row carries (the plan's notes are ordered by
 *  importance: daylight first, then weather, then progress). Resolved through
 *  the app dictionary with `{v}` substitution, so EN + ES both read right.
 *  Returns '' when there is nothing worth saying. */
function _wtPlanNoteText(notes) {
  if (!notes || !notes.length) return '';
  var note = notes[0];
  var copy = {
    dayTooLong: ['weatherTimeline.planNote.dayTooLong', 'Day is {v} min longer than daylight — split it or plan a night out.'],
    headlamp: ['weatherTimeline.planNote.headlamp', 'Long day: {v} min more than daylight — start before sunrise with a headlamp.'],
    heatExtreme: ['weatherTimeline.planNote.heatExtreme', 'Heatwave ({v}°C) — be off the exposed ground by midday.'],
    heat: ['weatherTimeline.planNote.heat', 'Hot day ({v}°C) — start early and plan shade breaks.'],
    rain: ['weatherTimeline.planNote.rain', 'Rain likely ({v}%) — waterproofs on from the start.'],
    wind: ['weatherTimeline.planNote.wind', 'Strong gusts ({v} km/h) — clear the ridges early.'],
    behind: ['weatherTimeline.planNote.behind', '{v} km behind the plan — the day gets longer.'],
    weatherUnknown: ['weatherTimeline.planNote.weatherUnknown', 'Weather beyond the forecast horizon.'],
  }[note.code];
  if (!copy) return '';
  var text = _t(copy[0], copy[1]);
  if (note.value != null) text = String(text).replace('{v}', String(note.value));
  return String(text).replace(/\{v\}/g, '').trim();
}

/**
 * The day's ACTUAL movement record — the check-ins attributed to this day by
 * the plan seam (`plan.actual`) — or null.
 *
 * Only a PAST day reports it: a finished day is history, so the record is what
 * the plan gets compared against. Today keeps its own machinery (the plan, the
 * "Best depart" re-pin, the not-left sentence) and the check-in surfaces already
 * own "where am I now".
 */
function _wtActual(d) {
  var plan = d && d.plan;
  if (!plan || plan.state !== 'past' || !plan.actual) return null;
  return plan.actual;
}

/** '45 min later' / '20 min earlier' / 'right on time' — the ONE delta phrase
 *  the record rows and the stats tooltip both read. '' when the seam carried no
 *  comparable time. */
function _wtDeltaPhrase(deltaMin) {
  if (typeof deltaMin !== 'number' || !isFinite(deltaMin)) return '';
  var v = Math.round(deltaMin);
  if (Math.abs(v) <= 5) return _t('weatherTimeline.actual.onTime', 'right on time');
  if (v > 0) return _wtI18n('weatherTimeline.actual.later', '{v} min later', { v: v });
  return _wtI18n('weatherTimeline.actual.earlier', '{v} min earlier', { v: -v });
}

/**
 * The record row's copy: a PAST-TENSE label carrying the delta plus the planned
 * clock for the tooltip. ONE record never claims a departure — it says when the
 * user was first seen on the trail ("On trail 45 min later"), because a single
 * check-in cannot know when they left the car park.
 */
function _wtActualCopy(kind, actual) {
  var start = kind === 'start';
  var delta = _wtDeltaPhrase(start ? actual.startDeltaMin : actual.endDeltaMin);
  var key, fallback;
  if (start) {
    if (actual.count === 1) { key = 'weatherTimeline.actual.firstCheckin'; fallback = 'On trail {d}'; }
    else { key = 'weatherTimeline.actual.departed'; fallback = 'Departed {d}'; }
  } else if (actual.endKind === 'return') {
    key = 'weatherTimeline.actual.returned'; fallback = 'Back at the trailhead {d}';
  } else {
    key = 'weatherTimeline.actual.reachedCamp'; fallback = 'Reached camp {d}';
  }
  var title = _wtI18n(key, fallback, { d: delta }).replace(/\s+/g, ' ').trim();
  var planned = start ? actual.plannedStartIso : actual.plannedEndIso;
  var tip = _wtI18n('weatherTimeline.actual.plannedAt', 'Planned {t}', { t: planned || '' });
  if (delta) tip += ' \u00b7 ' + delta;
  return { title: title, tip: tip };
}

/**
 * A mini stats-row cell: the plan's own clock, or — on a PAST day with records —
 * the time it actually happened, labelled in the past tense, with the plan and
 * the delta in the tooltip. The plan stays the fallback, so every other day
 * renders exactly as before.
 */
function _wtStatsCell(kind, d, planTime, planKey, planFallback) {
  var act = _wtActual(d);
  var iso = act ? (kind === 'start' ? act.startIso : act.endIso) : null;
  if (!iso) return { time: planTime, label: _t(planKey, planFallback), title: '' };
  var isReturn = act.endKind === 'return';
  return {
    time: iso,
    label: _t(kind === 'start' ? 'weatherTimeline.actual.departedLabel'
      : (isReturn ? 'weatherTimeline.actual.returnLabel' : 'weatherTimeline.actual.campLabel'),
    kind === 'start' ? 'Departed' : (isReturn ? 'Returned' : 'At camp')),
    title: _wtActualCopy(kind, act).tip,
  };
}

/**
 * The DEPLOYED-BUT-NOT-DEPARTED sentence (user request): "we show when the user
 * has started the trip but it doesn't mean that the user has left yet". The
 * trip is live and nothing has moved, so the honest line names the start the
 * user chose, the clock, and where leaving NOW lands the day's end — after dark
 * when it lands past sunset. Returns '' for every other state, so a moving trip
 * (or one that never started) keeps the plain advice.
 */
function _wtNotLeftText(plan) {
  if (!plan || !plan.notLeftYet || !plan.nowIso) return '';
  var late = (typeof plan.lateMin === 'number' && plan.lateMin > 0) ? plan.lateMin : 0;
  var vars = {
    planned: plan.plannedStartIso || plan.startIso || '',
    now: plan.nowIso,
    end: plan.projectedEndIso || '',
    late: late
  };
  if (late > 0) {
    return _wtI18n('weatherTimeline.planNote.notLeftLate',
      'Trip started, not on the trail yet — the plan’s start is {planned} and it is {now}. Leaving now ends the day at {end}, {late} min after sunset.', vars);
  }
  return _wtI18n('weatherTimeline.planNote.notLeft',
    'Trip started, not on the trail yet — the plan’s start is {planned} and it is {now}. Leaving now still ends the day at {end}, in daylight.', vars);
}

/** Is this draft an OVERNIGHT plan?
 *
 * An overnight plan keeps a FRACTIONAL durationDays — the distance from its
 * start to tomorrow's sunrise — so it is < 1 by definition. Every
 * `durationDays < 1` reader in this widget therefore classified an overnight
 * trip as a sub-day "quick evening loop" and promised "Back at the trailhead
 * before full dark — no camping" for a trip whose whole point is camping
 * (user report: "the timeline thinks it is a 2-3h trip"). The shape is the
 * only thing that can answer this, and it rides on the trip: durationSource
 * is the designer's own field, tripType/duration the app-wide alias the other
 * overnight readers use. */
function _wtIsOvernightPlan(draft) {
  if (!draft || typeof draft !== 'object') return false;
  // The chip row and this timeline must never disagree about the trip's shape,
  // so the decision is delegated to the one owner (TripSummaryChips.
  // resolveDurationSource) rather than spelled out again here.
  try {
    if (typeof window !== 'undefined' && window.TripSummaryChips
        && typeof window.TripSummaryChips.resolveDurationSource === 'function') {
      return window.TripSummaryChips.resolveDurationSource(draft) === 'overnight';
    }
  } catch (_) { /* fall through to the partial-boot copy below */ }
  // Partial-boot fallback: the component include has not run yet. Same rule,
  // including the window derivation — a draft saved before the shape field
  // existed carries no marker, and reading its fraction as "quick" is how an
  // overnight plan got "back at the trailhead before full dark" (user report).
  if (draft.durationSource === 'overnight'
      || draft.tripType === 'overnight'
      || draft.duration === 'overnight'
      || draft.isOvernight || draft.stayOvernight) {
    return true;
  }
  var days = draft.durationDays;
  if (typeof days !== 'number' || !isFinite(days) || days <= 0 || days >= 1) return false;
  if (!draft.startDate) return false;
  var start = new Date(draft.startDate);
  if (isNaN(start.getTime())) return false;
  var end = new Date(start.getTime() + Math.round(days * 1440) * 60000);
  var sameDay = end.getFullYear() === start.getFullYear()
    && end.getMonth() === start.getMonth() && end.getDate() === start.getDate();
  return !sameDay && end.getHours() >= 4 && end.getHours() < 12;
}

function _resolveMultiDayData(props) {
  if (props && props.multiDayData) return props.multiDayData;

  // Trip draft (designer state) → origin + quick-trip window. A sub-day trip
  // (durationDays < 1, e.g. a 2–3h loop starting now) has NO overnight, so
  // the timeline must show ONE day anchored to the real depart → return
  // window instead of the default 3-day roster (user report: a quick trip
  // "starting now" showed multiple days).
  var draft = null;
  var origin = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var rawDraft = window.localStorage.getItem('td_shell_designer_draft');
      if (rawDraft) { try { draft = JSON.parse(rawDraft) || null; } catch (_) {} }
      if (draft && draft.origin) origin = draft.origin;
    }
  } catch (_) {}
  var quickDur = (!_wtIsOvernightPlan(draft) && draft && typeof draft.durationDays === 'number'
    && draft.durationDays > 0 && draft.durationDays < 1)
    ? draft.durationDays : 0;
  var isQuick = quickDur > 0;

  // Trip range — the ONE anchor for the day roster (user report: the timeline
  // showed depart/return rows dated outside the trip). `tripStart` is the
  // trip's start calendar day, `tripDayCount` how many calendar days it runs
  // (default 3 when the draft carries no positive duration).
  var tripStart = null;
  if (draft && draft.startDate) {
    var _tsd = new Date(draft.startDate);
    if (!isNaN(_tsd.getTime())) tripStart = _tsd;
  }
  var tripDayCount = 3;
  if (draft && typeof draft.durationDays === 'number' && draft.durationDays > 0) {
    if (_wtIsOvernightPlan(draft)) {
      tripDayCount = 2;
    } else {
      tripDayCount = Math.max(1, Math.ceil(draft.durationDays));
    }
  }
  // Per-day advice (see _wtDayPlan). A quick out-and-back keeps the window the
  // user picked (that IS the trip), so the plan is skipped for those.
  var dayPlan = isQuick ? null : _wtDayPlan({
    draft: draft,
    start: tripStart,
    dayCount: tripDayCount,
    isQuick: isQuick,
    overnight: _wtIsOvernightPlan(draft)
  });

  var wData = null;
  try {
    if (typeof window !== 'undefined') {
      var ws = window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null);
      if (ws && typeof ws.getWeatherData === 'function') {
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

  // Quick-trip window from the draft's startDate (local "HH:MM" in the ISO
  // string) + durationDays → depart/return clock times, capped at 23:59.
  function quickWindow() {
    var m = String(draft && draft.startDate || '').match(/T(\d{2}):(\d{2})/);
    var depMin = m
      ? (parseInt(m[1], 10) * 60 + parseInt(m[2], 10))
      : (new Date().getHours() * 60 + new Date().getMinutes());
    var retMin = Math.min(23 * 60 + 59, depMin + Math.round(quickDur * 24 * 60));
    function hhmm(min) {
      var hh = Math.floor(min / 60); var mm = min % 60;
      return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    }
    var win = { depMin: depMin, retMin: retMin, departTime: hhmm(depMin), returnTime: hhmm(retMin) };
    // One source of truth (user request): when the canonical recommendation
    // engine resolves, it wins over the raw draft-derived window so the
    // quick-trip timeline agrees with the designer's conditions pills.
    // ONCE THE TRIP HAS STARTED, ITS WINDOW IS THE RECORD (user report
    // 2026-12-03: "it is not showing the timeline of the trip window — Trip
    // window Dec 4 08:00 → Dec 4 10:24"; the band and the preview stated
    // 08:33 → 10:57, the recommendation, beside a route card and a timer that
    // stated the trip's own window). A recommendation is advice for a trip that
    // has not left; `_wtTimesLocked()` is the app's "the draft is the live
    // mission's record" rule and it already hides the Apply affordances on
    // these very rows — a window nobody may edit must not be relocated either.
    try {
      var recW = _wtTimesLocked() ? null : _wtRecommendedTimes(draft);
      // Only override when an engine actually resolved — the fallback
      // defaults must never replace the user's planned window.
      if (recW && recW.resolved && recW.departTime) {
        var dMin = _timeToMin(recW.departTime);
        if (isFinite(dMin)) { win.departTime = recW.departTime; win.depMin = dMin; }
      }
      if (recW && recW.resolved && recW.campTime) {
        var rMin = _timeToMin(recW.campTime);
        if (isFinite(rMin)) { win.returnTime = recW.campTime; win.retMin = rMin; }
      }
    } catch (_) {}
    return win;
  }

  // Build ONE quick-trip day from a 24h {t,r,g} series, with the depart /
  // return hour cells flagged so the band + pins + event list read as a
  // single evening/short loop (no camp row).
  function quickDay(series, wdLabel, dateLabel, anchors) {
    var win = quickWindow();
    var depH = Math.floor(win.depMin / 60);
    var retH = Math.floor(win.retMin / 60);
    var isDep = function (h) { return h === depH; };
    var isRet = function (h) { return h === retH && retH !== depH; };

    // Only REAL hourly slots seed the day. Live OWM forecasts only carry the
    // FUTURE 3h blocks of today (the service drops blocks before "now"), so
    // the old flat "neutral" fill for the other hours painted a fake 18°C
    // line over a live heatwave evening — the depart/return hours read 18°
    // while the real forecast said 38° (user report: "dummy temperatures"
    // in the timeline graph). Missing hours are interpolated between the
    // real seeds below; when the day has NO real slot at all, the caller's
    // real day-level anchors (observed/forecast extremes) carry the day.
    var seedT = [], seedR = [], seedG = [], seedP = [];
    var hasSeeds = false;
    for (var s = 0; s < 24; s++) {
      var src = series[s] || null;
      if (!src || src.t == null || !isFinite(Number(src.t))) continue;
      seedT[s] = Number(src.t);
      seedR[s] = src.r != null ? src.r : 0;
      seedG[s] = src.g != null ? src.g : 12;
      // Amount is NOT interpolated: a fabricated millimetre is a claim about
      // how hard it rains, so an hour without a real slot states none (0).
      seedP[s] = (typeof src.p === 'number' && isFinite(src.p)) ? Number(src.p) : 0;
      hasSeeds = true;
    }

    // No real hourly slots (e.g. a quick evening trip whose remaining 3h
    // blocks have all passed): anchor the day with the server's REAL
    // day-level extremes — observed/forecast low at its cold hour + day
    // high at its peak hour — the same anchor values the multi-day path
    // falls back to. Skip an hour already covered by a real slot.
    if (!hasSeeds && anchors) {
      if (anchors.hi != null && isFinite(Number(anchors.hi)) && anchors.hiH != null
          && anchors.hiH >= 0 && anchors.hiH < 24 && seedT[anchors.hiH] == null) {
        seedT[anchors.hiH] = Number(anchors.hi); seedR[anchors.hiH] = 0; seedG[anchors.hiH] = 12;
        hasSeeds = true;
      }
      if (anchors.lo != null && isFinite(Number(anchors.lo)) && anchors.loH != null
          && anchors.loH >= 0 && anchors.loH < 24 && anchors.loH !== anchors.hiH
          && seedT[anchors.loH] == null) {
        seedT[anchors.loH] = Number(anchors.lo); seedR[anchors.loH] = 0; seedG[anchors.loH] = 12;
      }
    }

    var minT = Infinity, maxT = -Infinity;
    var minTime = '', maxTime = '';
    var cells = [];
    for (var h = 0; h < 24; h++) {
      var hStr = (h < 10 ? '0' : '') + h;
      var t = null, r = 0, g = 12;
      if (seedT[h] != null) {
        t = seedT[h]; r = seedR[h]; g = seedG[h];
      } else if (hasSeeds) {
        // Interpolate between the nearest real seeds (average; copy at the
        // edges of the day) — real-valued fills, never a hardcoded neutral.
        var prevT = null, prevR = 0, prevG = 12;
        var nextT = null, nextR = 0, nextG = 12;
        for (var p = h - 1; p >= 0; p--) {
          if (seedT[p] != null) { prevT = seedT[p]; prevR = seedR[p]; prevG = seedG[p]; break; }
        }
        for (var nx = h + 1; nx < 24; nx++) {
          if (seedT[nx] != null) { nextT = seedT[nx]; nextR = seedR[nx]; nextG = seedG[nx]; break; }
        }
        if (prevT != null && nextT != null) {
          t = (prevT + nextT) / 2; r = (prevR + nextR) / 2; g = (prevG + nextG) / 2;
        } else if (prevT != null) {
          t = prevT; r = prevR; g = prevG;
        } else {
          t = nextT; r = nextR; g = nextG;
        }
      } else {
        // Nothing known for the whole day (no seeds AND no anchors): keep
        // the old neutral flat line as the last resort only.
        t = 18; r = 0; g = 12;
      }
      cells.push({ h: hStr, t: Math.round(t * 10) / 10, r: Math.round(r), g: Math.round(g), p: (seedP[h] != null ? seedP[h] : 0), depart: isDep(h), return: isRet(h), _real: seedT[h] != null });
    }
    // Coldest/hottest metadata scans REAL seeds only: interpolated fills
    // never exceed the seed extremes, and scanning dense cells lets leading
    // copies tie the max and claim a fabricated "around 00:00" peak hour
    // (user report).
    if (!hasSeeds) {
      for (var c = 0; c < cells.length; c++) {
        if (cells[c].t < minT) { minT = cells[c].t; minTime = cells[c].h + ':00'; }
        if (cells[c].t > maxT) { maxT = cells[c].t; maxTime = cells[c].h + ':00'; }
      }
    } else {
      for (var sh = 0; sh < 24; sh++) {
        if (seedT[sh] == null) continue;
        if (seedT[sh] < minT) { minT = seedT[sh]; minTime = (sh < 10 ? '0' : '') + sh + ':00'; }
        if (seedT[sh] > maxT) { maxT = seedT[sh]; maxTime = (sh < 10 ? '0' : '') + sh + ':00'; }
      }
    }
    return {
      date: 'Quick · ' + (wdLabel || 'Today') + (dateLabel ? ', ' + dateLabel : ''),
      quickTrip: true,
      dawn: '05:45', dusk: '20:03',
      departTime: win.departTime, returnTime: win.returnTime, campTime: null,
      coldest: { temp: (minT > 0 ? '+' : '') + minT + '°C', time: minTime || '00:00', label: 'Return' },
      hottest: { temp: (maxT > 0 ? '+' : '') + maxT + '°C', time: maxTime || '00:00', label: 'Peak' },
      hours: cells
    };
  }

  // Trip-range roster for the cases where there is NO usable weather data
  // (offline cache miss, demo, pre-load). It renders EXACTLY the trip's
  // calendar days with their real weekday + dd/mm labels, taking only the
  // placeholder curve from the canonical demo days (DEFAULT_MULTI_DAY 1-3).
  //
  // The old wholesale DEFAULT_MULTI_DAY fallback returned its fixed
  // "Aug 21-23" fixture labels PLUS its demo QUICK day 4 ("Quick · Mon, Aug
  // 24" with a Recommended depart/return row) — for any real trip that read
  // as depart/return rows dated outside the trip's range (user report).
  function synthTripDays() {
    var rec = _wtRecommendedTimes(draft);
    if (isQuick) {
      var qWd = tripStart ? _wtWeekdayShort(tripStart) : 'Today';
      var qDate = tripStart ? _wtDayMonth(tripStart) : null;
      var qDay = quickDay(DEFAULT_MULTI_DAY[4].hours, qWd, qDate);
      var outQ = { 1: qDay };
      // Quick trip starting in the future (e.g. tomorrow): also expose today so the
      // timeline can be viewed for today and the trip day can be selected.
      if (tripStart) {
        var nowD = new Date();
        var today0 = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate());
        var trip0 = new Date(tripStart.getFullYear(), tripStart.getMonth(), tripStart.getDate());
        if (trip0.getTime() > today0.getTime()) {
          var srcT = DEFAULT_MULTI_DAY[1] || DEFAULT_MULTI_DAY[4];
          outQ[0] = {
            date: 'Today · ' + _wtWeekdayShort(today0) + ', ' + _wtDayMonth(today0),
            dawn: srcT.dawn, dusk: srcT.dusk,
            departTime: srcT.departTime, campTime: null, returnTime: srcT.returnTime || srcT.campTime || null,
            planEndKind: srcT.planEndKind || null, planNotes: srcT.planNotes || null,
            planState: srcT.planState || null, plan: srcT.plan || null,
            coldest: srcT.coldest, hottest: srcT.hottest, hours: srcT.hours
          };
        }
      }
      return outQ;
    }
    var out = {};
    for (var i = 0; i < tripDayCount; i++) {
      var src = DEFAULT_MULTI_DAY[(i % 3) + 1] || DEFAULT_MULTI_DAY[1];
      var label = src.date;
      if (tripStart) {
        var dayDate = new Date(tripStart.getFullYear(), tripStart.getMonth(), tripStart.getDate() + i);
        label = 'Day ' + (i + 1) + ' · ' + _wtWeekdayShort(dayDate) + ', ' + _wtDayMonth(dayDate);
      } else {
        // No trip at all (pure browsing): keep the demo day labels, but never
        // let a cycled placeholder keep a stale day number.
        label = String(label).replace(/^Day\s*\d+/i, 'Day ' + (i + 1));
      }
      // The per-day plan wins for day 2+ on any real trip (each day's own
      // date); the trip-level recommendation stays the fallback so a partial
      // boot — or a day with no date — renders the placeholder window exactly
      // as before. Only an engine that actually RESOLVED may override the
      // placeholder times.
      var pe = dayPlan && dayPlan.days[i];
      // Same rule as the quick-trip window below: a started trip's plan is
      // its record, so the recommendation only fills a PLANNING day.
      var canAdvise = !_wtTimesLocked();
      var recDep = (i === 0 && canAdvise && rec && rec.resolved && rec.departTime) ? rec.departTime : null;
      var recCamp = (i === 0 && canAdvise && rec && rec.resolved && rec.campTime) ? rec.campTime : null;
      out[i + 1] = {
        date: label,
        dawn: src.dawn, dusk: src.dusk,
        departTime: (pe && pe.startIso) ? pe.startIso : (recDep || src.departTime),
        campTime: (pe && pe.endKind === 'camp') ? pe.endIso : (pe ? null : (recCamp || src.campTime)),
        returnTime: (pe && pe.endKind === 'return') ? pe.endIso : null,
        planEndKind: pe ? pe.endKind : null,
        planNotes: pe ? pe.notes : null,
        planState: pe ? pe.state : null,
        plan: pe || null,
        coldest: src.coldest,
        hottest: src.hottest,
        hours: src.hours
      };
    }
    return out;
  }

  if (wData && Array.isArray(wData.days) && wData.days.length > 0) {
    if (isQuick) {
      var day0 = wData.days[0];
      var hourly0 = Array.isArray(day0.hourly) ? day0.hourly : [];
      var series = [];
      for (var hq = 0; hq < 24; hq++) series.push(null);
      // Real-hour mapping (same rule as the multi-day loop): the OWM hourly
      // array starts at "now", so slot index ≠ clock hour — place each real
      // slot on its ACTUAL hour; hours without a real slot stay null and
      // quickDay interpolates real neighbors (never the day's peak temp and
      // never a hardcoded neutral).
      for (var hqi = 0; hqi < hourly0.length; hqi++) {
        var entQ = hourly0[hqi] || {};
        var slotQ = entQ.slot || entQ;
        if (!slotQ || typeof slotQ.temp !== 'number') continue;
        var realHQ = _slotRealHour(entQ, hqi % 24);
        if (realHQ == null || realHQ < 0 || realHQ > 23) realHQ = hqi % 24;
        if (series[realHQ] == null) {
          series[realHQ] = {
            t: slotQ.temp,
            r: slotQ.rain != null ? slotQ.rain : 0,
            g: slotQ.wind != null ? slotQ.wind : 12,
            p: (typeof slotQ.precipMm === 'number' && isFinite(slotQ.precipMm)) ? slotQ.precipMm : 0
          };
        }
      }
      // Real day-level anchors for quickDay's no-hourly-data fallback (same
      // values + hour defaults the multi-day path uses): the observed /
      // forecast low at its cold hour and the day high at its peak hour.
      function quickDayAnchors(day) {
        if (!day) return null;
        var hi = (day.actualHigh != null) ? Number(day.actualHigh) : null;
        var lo = (day.actualLow != null) ? Number(day.actualLow) : null;
        var hasHi = hi != null && isFinite(hi);
        var hasLo = lo != null && isFinite(lo);
        if (!hasHi && !hasLo) return null;
        var pH = /(\d{1,2}):/.exec(String(day.peakTime || ''));
        var cH = /(\d{1,2}):/.exec(String(day.coldTime || ''));
        return {
          hi: hasHi ? hi : null,
          lo: hasLo ? lo : null,
          hiH: pH ? Math.max(0, Math.min(23, parseInt(pH[1], 10))) : 14,
          loH: cH ? Math.max(0, Math.min(23, parseInt(cH[1], 10))) : 5
        };
      }
      // For a quick trip starting in the future, use the trip's forecast day and
      // also expose today so the timeline can be selected for tomorrow as well.
      var qStartOffset = 0;
      if (tripStart) {
        try {
          var _qBaseDt = wData.days[0] && wData.days[0].dt;
          if (_qBaseDt) {
            var _qBaseDay = new Date(_qBaseDt * 1000);
            var _qTripDay0 = new Date(tripStart.getFullYear(), tripStart.getMonth(), tripStart.getDate());
            var _qBaseDay0 = new Date(_qBaseDay.getFullYear(), _qBaseDay.getMonth(), _qBaseDay.getDate());
            qStartOffset = Math.max(0, Math.min(Math.round((_qTripDay0.getTime() - _qBaseDay0.getTime()) / 86400000), wData.days.length - 1));
          }
        } catch (_) { qStartOffset = 0; }
      }
      var tripDay = wData.days[qStartOffset] || day0;
      var tripHourly = Array.isArray(tripDay.hourly) ? tripDay.hourly : [];
      var tripSeries = [];
      for (var thq = 0; thq < 24; thq++) tripSeries.push(null);
      for (var thi = 0; thi < tripHourly.length; thi++) {
        var entT = tripHourly[thi] || {};
        var slotT = entT.slot || entT;
        if (!slotT || typeof slotT.temp !== 'number') continue;
        var realHT = _slotRealHour(entT, thi % 24);
        if (realHT == null || realHT < 0 || realHT > 23) realHT = thi % 24;
        if (tripSeries[realHT] == null) {
          tripSeries[realHT] = {
            t: slotT.temp,
            r: slotT.rain != null ? slotT.rain : 0,
            g: slotT.wind != null ? slotT.wind : 12,
            p: (typeof slotT.precipMm === 'number' && isFinite(slotT.precipMm)) ? slotT.precipMm : 0
          };
        }
      }
      var outQW = { 1: quickDay(tripSeries, tripDay.weekday, tripDay.dateLabel, quickDayAnchors(tripDay)) };
      if (qStartOffset > 0) {
        // Include today as a selectable context day.
        var todayD = wData.days[0] || day0;
        var todayHourly = Array.isArray(todayD.hourly) ? todayD.hourly : [];
        var todayHours = [];
        var tMin = Infinity, tMax = -Infinity, tMinTime = '05:00', tMaxTime = '14:00';
        for (var ti = 0; ti < todayHourly.length; ti++) {
          var entToday = todayHourly[ti] || {};
          var slotToday = entToday.slot || entToday;
          if (!slotToday || typeof slotToday.temp !== 'number') continue;
          var rHT = _slotRealHour(entToday, ti % 24);
          if (rHT == null || rHT < 0 || rHT > 23) rHT = ti % 24;
          var hStrT = (rHT < 10 ? '0' : '') + rHT;
          var exT = null;
          for (var eti = 0; eti < todayHours.length; eti++) { if (todayHours[eti].h === hStrT) { exT = todayHours[eti]; break; } }
          if (exT) {
            if (slotToday.temp > exT.t) exT.t = Math.round(slotToday.temp * 10) / 10;
            exT.r = Math.max(exT.r || 0, Math.round(slotToday.rain != null ? slotToday.rain : 0));
            exT.g = Math.max(exT.g || 12, Math.round(slotToday.wind != null ? slotToday.wind : 12));
          } else {
            var tt = Math.round(slotToday.temp * 10) / 10;
            if (tt < tMin) { tMin = tt; tMinTime = hStrT + ':00'; }
            if (tt > tMax) { tMax = tt; tMaxTime = hStrT + ':00'; }
            todayHours.push({ h: hStrT, t: tt, r: Math.round(slotToday.rain != null ? slotToday.rain : 0), g: Math.round(slotToday.wind != null ? slotToday.wind : 12), p: 0 });
          }
        }
        outQW[0] = {
          date: 'Today · ' + (todayD.weekday || 'Today') + (todayD.dateLabel ? ', ' + todayD.dateLabel : ''),
          dawn: todayD.dawn || '05:45', dusk: todayD.dusk || '20:03',
          departTime: todayD.departTime || '07:00', campTime: todayD.campTime || null, returnTime: todayD.returnTime || todayD.campTime || '18:00',
          planEndKind: null, planNotes: null, planState: null, plan: null,
          coldest: { temp: (tMin > 0 ? '+' : '') + (isFinite(tMin) ? tMin : '--') + '°C', time: tMinTime, label: 'Dawn' },
          hottest: { temp: (tMax > 0 ? '+' : '') + (isFinite(tMax) ? tMax : '--') + '°C', time: tMaxTime, label: 'Peak' },
          hours: todayHours
        };
      }
      return outQW;
    }

    // Anchor the timeline to the TRIP range, not to today (user request):
    // a 2-day trip starting tomorrow must show tomorrow + the day after —
    // never today — and only as many days as the trip lasts. Everything
    // downstream (hazards, events, stats, day tabs) then reflects the trip
    // days. Day 0 of the forecast is the current day (days[i].dt = base + i
    // × 86400), so the start offset is the trip start date's day difference
    // from that base.
    var startOffset = 0;
    if (tripStart) {
      try {
        var _baseDt = wData.days[0] && wData.days[0].dt;
        if (_baseDt) {
          // Compare LOCAL CALENDAR days, not raw /86400 deltas: a trip
          // starting today at 20:00 must resolve day 1 = today, never
          // tomorrow (user report: off-by-one day roster).
          var _baseDay = new Date(_baseDt * 1000);
          var _tripDay0 = new Date(tripStart.getFullYear(), tripStart.getMonth(), tripStart.getDate());
          var _baseDay0 = new Date(_baseDay.getFullYear(), _baseDay.getMonth(), _baseDay.getDate());
          var _diff = Math.round((_tripDay0.getTime() - _baseDay0.getTime()) / 86400000);
          startOffset = Math.max(0, Math.min(_diff, wData.days.length - 1));
        }
      } catch (_) {}
    }
    var result = {};
    var maxDays = Math.min(tripDayCount, wData.days.length - startOffset);
    // One source of truth for the stats band (user request): day 1 of the
    // trip carries the SAME recommended depart/return the conditions-sidebar
    // pills show, so the timeline never contradicts the designer.
    var wtRec = _wtRecommendedTimes(draft);
    for (var dIdx = 0; dIdx < maxDays; dIdx++) {
      var d = wData.days[startOffset + dIdx];
      var dayNum = dIdx + 1;
      var hourly = Array.isArray(d.hourly) ? d.hourly : [];
      var hours = [];
      var minT = Infinity, maxT = -Infinity;
      var minTime = null, maxTime = null;

      // Map each REAL hourly slot onto its ACTUAL clock hour. The OWM hourly
      // array is 3-hour blocks that start at "now" for today — the array
      // index is NOT the clock hour (user report: "Heatwave up to 37°C
      // around 00:00" — index-as-hour PLUS peak-temp fills for missing hours
      // made hour 00 look hottest). Hours without a real slot are left out:
      // fullHours() interpolates them for the band, and the hazard/peak scan
      // only ever sees real slots. Days the forecast window doesn't reach
      // fall back to the server's REAL day-level anchors below.
      for (var hi = 0; hi < hourly.length; hi++) {
        var ent = hourly[hi] || {};
        var slotObj = ent.slot || ent;
        if (!slotObj || typeof slotObj.temp !== 'number') continue;
        var realH = _slotRealHour(ent, hi % 24);
        if (realH == null || realH < 0 || realH > 23) realH = hi % 24;
        var t = slotObj.temp;
        var r = slotObj.rain != null ? slotObj.rain : 0;
        var g = slotObj.wind != null ? slotObj.wind : 12;
        var p = (typeof slotObj.precipMm === 'number' && isFinite(slotObj.precipMm)) ? slotObj.precipMm : 0;
        var hStr = (realH < 10 ? '0' : '') + realH;
        // Same clock hour twice (3h blocks straddling midnight) → keep the
        // hottest cell so the curve + peak scan stay stable.
        var existing = null;
        for (var ei = 0; ei < hours.length; ei++) {
          if (hours[ei].h === hStr) { existing = hours[ei]; break; }
        }
        if (existing) {
          if (t > existing.t) existing.t = Math.round(t * 10) / 10;
          existing.r = Math.max(existing.r, Math.round(r));
          existing.g = Math.max(existing.g, Math.round(g));
          existing.p = Math.max(existing.p || 0, Math.round(p * 10) / 10);
          continue;
        }
        if (t < minT) { minT = t; minTime = hStr + ':00'; }
        if (t > maxT) { maxT = t; maxTime = hStr + ':00'; }
        hours.push({
          h: hStr,
          t: Math.round(t * 10) / 10,
          r: Math.round(r),
          g: Math.round(g),
          p: Math.round(p * 10) / 10,
          depart: realH === 6,
          camp: realH === 18
        });
      }

      // No real hourly slots for this day (forecast window doesn't reach
      // it): fall back to the server's REAL day-level anchors (peak/cold
      // slots with their actual times) so the peak hour + stats stay honest
      // — never a fabricated midnight peak. The band interpolates between
      // the two anchors.
      if (hours.length === 0) {
        var anHi = (d.actualHigh != null) ? d.actualHigh
          : (d.peak && typeof d.peak.temp === 'number' ? d.peak.temp : null);
        var anLo = (d.actualLow != null) ? d.actualLow
          : (d.cold && typeof d.cold.temp === 'number' ? d.cold.temp : null);
        var pTime = /(\d{1,2}):/.test(String(d.peakTime || '')) ? String(d.peakTime) : '14:00';
        var cTime = /(\d{1,2}):/.test(String(d.coldTime || '')) ? String(d.coldTime) : '05:00';
        if (anHi != null) {
          var ph = parseInt(String(pTime).split(':')[0], 10);
          hours.push({ h: (ph < 10 ? '0' : '') + ph, t: Math.round(anHi * 10) / 10, r: 0, g: 12, depart: ph === 6, camp: ph === 18 });
          maxT = anHi; maxTime = pTime;
        }
        if (anLo != null && pTime !== cTime) {
          var ch = parseInt(String(cTime).split(':')[0], 10);
          hours.push({ h: (ch < 10 ? '0' : '') + ch, t: Math.round(anLo * 10) / 10, r: 0, g: 12, depart: ch === 6, camp: ch === 18 });
          minT = anLo; minTime = cTime;
        }
      }

      // Label the day from the TRIP RANGE when there is one — the payload's
      // day roster is only a data source; its shifting labels must never
      // override the trip's real dates (user report).
      var _dayDate = tripStart
        ? new Date(tripStart.getFullYear(), tripStart.getMonth(), tripStart.getDate() + dIdx)
        : null;
      var peReal = dayPlan && dayPlan.days[dayNum - 1];
      result[dayNum] = {
        date: _dayDate
          ? 'Day ' + dayNum + ' · ' + _wtWeekdayShort(_dayDate) + ', ' + _wtDayMonth(_dayDate)
          : 'Day ' + dayNum + ' · ' + (d.weekday || 'Day ' + dayNum) + (d.dateLabel ? ', ' + d.dateLabel : ''),
        dawn: '05:42', dusk: '20:09',
        // Per-day advice: this day's own sun times + this day's own heat. Day 1
        // keeps the trip-level recommendation as its fallback, later days the
        // 06:00/18:00 placeholder (now only a true fallback).
        departTime: (peReal && peReal.startIso) ? peReal.startIso
          : ((dayNum === 1 && wtRec && wtRec.departTime) ? wtRec.departTime : '06:00'),
        campTime: (peReal && peReal.endKind === 'camp') ? peReal.endIso
          : (peReal ? null : ((dayNum === 1 && wtRec && wtRec.campTime) ? wtRec.campTime : '18:00')),
        returnTime: (peReal && peReal.endKind === 'return') ? peReal.endIso : null,
        planEndKind: peReal ? peReal.endKind : null,
        planNotes: peReal ? peReal.notes : null,
        planState: peReal ? peReal.state : null,
        plan: peReal || null,
        coldest: { temp: (minT !== Infinity && minT > 0 ? '+' : '') + (minT !== Infinity ? minT : '--') + '°C', time: minTime || '05:00', label: 'Dawn' },
        hottest: { temp: (maxT !== -Infinity && maxT > 0 ? '+' : '') + (maxT !== -Infinity ? maxT : '--') + '°C', time: maxTime || '14:00', label: 'Peak' },
        hours: hours
      };
    }
    return result;
  }
  // No weather data (offline / demo / pre-load): fall back to the
  // TRIP-RANGE roster — the trip's own days with real labels, never the
  // demo fixture range or its extra quick-trip day (user report: depart /
  // return rows dated outside the trip's range).
  return synthTripDays();
}

// ══════════════════════════════════════════════════════════════════════
// Mini render — pinned to "today" (day 1)
// ══════════════════════════════════════════════════════════════════════
function _renderHeader(isDemo, hazInfo) {
  var metaHtml = '';
  if (isDemo) {
    // Forecast canon: the demo state IS the header .w-meta badge.
    metaHtml = '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"'
      + ' aria-label="' + _esc(_t('widget.forecastFull.demoAria', 'DEMO — add API key')) + '"'
      + ' title="' + _esc(_t('widget.forecastFull.demoTitle', 'Weather API key required for live data — showing demo data. Click to manage API keys')) + '">'
      + '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> ' + _esc(_t('widget.forecast.demo.badge', 'DEMO')) + '</span>';
  } else {
    try {
      var isOverdue = typeof window !== 'undefined' && window.atActiveTripOverdue && window.atActiveTripOverdue();
      if (isOverdue) {
        metaHtml = '<span class="w-meta warning" title="' + _esc(_t('widget.weatherTimeline.stale.title', 'Trip window has passed')) + '">' + _esc(_t('widget.weatherTimeline.stale.body', 'Timeline data is from the original trip window')) + '</span>';
      } else if (hazInfo && hazInfo.count > 0) {
        metaHtml = '<span class="wt-haz-chip show ' + hazInfo.severity + '" title="' + hazInfo.count + ' hazard' + (hazInfo.count > 1 ? 's' : '') + ' detected" role="img" aria-label="' + hazInfo.count + ' hazard' + (hazInfo.count > 1 ? 's' : '') + ' detected">⚠️ ' + hazInfo.count + '</span>';
      } else {
        metaHtml = '<span class="w-meta accent">' + _t('widget.forecastFull.hourlyTelemetry', 'HOURLY TELEMETRY') + '</span>';
      }
    } catch (_) {
      if (hazInfo && hazInfo.count > 0) {
        metaHtml = '<span class="wt-haz-chip show ' + hazInfo.severity + '" title="' + hazInfo.count + ' hazard' + (hazInfo.count > 1 ? 's' : '') + ' detected" role="img" aria-label="' + hazInfo.count + ' hazard' + (hazInfo.count > 1 ? 's' : '') + ' detected">⚠️ ' + hazInfo.count + '</span>';
      } else {
        metaHtml = '<span class="w-meta accent">' + _t('widget.forecastFull.hourlyTelemetry', 'HOURLY TELEMETRY') + '</span>';
      }
    }
  }
  if (typeof window !== 'undefined' && window.BaseWidget &&
      typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('📊', _t('widget.title.weatherTimeline', 'Weather timeline'), '', {
      titleId: 'weather-timeline-title',
      i18nKey: 'widget.title.weatherTimeline',
      metaHtml: metaHtml
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">📊</span><span class="w-title" id="weather-timeline-title">' + _t('widget.title.weatherTimeline', 'Weather timeline') + '</span>' + metaHtml + '</div>';
}

function _renderMiniBody(d, tabsHtml) {
  var path = buildTempPath(d);
  var dots = tempDots(d);
  var endTime = d.quickTrip ? d.returnTime : d.campTime;
  // The stats cells state the plan — or, on a past day with check-ins, what
  // actually happened (title carries the plan + delta). The BAND below stays the
  // plan's window on purpose: it marks the trekkable daylight, not the record.
  var startCell = _wtStatsCell('start', d, d.departTime, 'weatherTimeline.recommendedDepart', 'Recommended depart');
  var endCell = _wtStatsCell('end', d, endTime,
    d.quickTrip ? 'weatherTimeline.recommendedReturn' : 'weatherTimeline.recommendedCamp',
    d.quickTrip ? 'Recommended return' : 'Recommended camp');
  var bandLeft = timePct(d.departTime);
  var bandWidth = timePct(endTime) - bandLeft;

  return '<div class="wt-mini-body">'
    + '<div class="mn-stage" id="wt-mn-stage">'
    +   '<svg viewBox="0 0 600 90" class="mn-svg" preserveAspectRatio="none" aria-hidden="true">'
    +     '<defs><linearGradient id="wtMnTempGrad" x1="0" y1="0" x2="0" y2="1">'
    +       '<stop offset="0%" stop-color="rgba(245,158,11,0.4)"/><stop offset="100%" stop-color="rgba(56,189,248,0)"/></linearGradient></defs>'
    +     '<path d="' + path.area + '" fill="url(#wtMnTempGrad)"></path>'
    +     '<path d="' + path.line + '" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="2" stroke-linecap="round"></path>'
    +   '</svg>'
    +   '<div class="mn-band" id="wt-mn-band" style="left:' + bandLeft.toFixed(1) + '%;width:' + Math.max(0, bandWidth).toFixed(1) + '%"></div>'
    +   '<div class="mn-dot cold" id="wt-mn-dot-cold" style="left:' + dots.cold.x.toFixed(1) + '%;top:' + dots.cold.y.toFixed(1) + '%" title="Coldest: ' + dots.cold.temp + '°C"></div>'
    +   '<div class="mn-dot hot" id="wt-mn-dot-hot" style="left:' + dots.hot.x.toFixed(1) + '%;top:' + dots.hot.y.toFixed(1) + '%" title="Hottest: ' + dots.hot.temp + '°C"></div>'
    +   '<div class="mn-scrub" id="wt-mn-scrub"></div>'
    +   '<div class="mn-readout" id="wt-mn-readout" hidden></div>'
    + '</div>'
    // Day tabs (multi-day trips only), centered.
    + (tabsHtml || '')
    // Next-events pager (user request): the 2-3 upcoming timeline events
    // with ▲/▼ arrows to page through the day's event list.
    + '<div class="mn-next" id="wt-mn-next">'
    +   '<button type="button" class="mn-next-arrow mn-next-up" data-mn-next-dir="-1" aria-label="' + _esc(_t('weatherTimeline.nextEarlier', 'Earlier events')) + '" title="' + _esc(_t('weatherTimeline.nextEarlier', 'Earlier events')) + '">▲</button>'
    +   '<div class="mn-next-list" id="wt-mn-next-list" role="list" aria-label="' + _esc(_t('weatherTimeline.nextEvents', 'Upcoming events')) + '"></div>'
    +   '<button type="button" class="mn-next-arrow mn-next-down" data-mn-next-dir="1" aria-label="' + _esc(_t('weatherTimeline.nextLater', 'Later events')) + '" title="' + _esc(_t('weatherTimeline.nextLater', 'Later events')) + '">▼</button>'
    + '</div>'
    + '</div>';
}



// Condensed day label ("Day 1 · Fri, Aug 21" → "D1 · Fri") — same format
// as the full widget's day tabs.
function _condenseDayLabel(dateStr) {
  var s = String(dateStr || '');
  // Quick-trip days carry no day number — "Quick · Sun, 23/08" — so they
  // condense to "Sun 23/08" (weekday + date), the same compact shape as
  // the regular "D1 · Sun" chips (user request: the old "Quick · Sun,
  // 23/08 · Sun" read was too verbose). "Quick · Today" → "Today".
  if (/^Quick\s*·/i.test(s)) {
    var qRest = s.replace(/^Quick\s*·\s*/i, '').trim();
    var qParts = qRest.split(',');
    var qWd = (qParts[0] || '').trim() || 'Today';
    var qDate = (qParts[1] || '').trim();
    return qWd + (qDate ? ' ' + qDate : '');
  }
  var m = s.match(/^(Day\s*\d+|D\d+)/i);
  var sep = s.indexOf('·');
  var rest = sep >= 0 ? s.slice(sep + 1).trim() : '';
  var wd = String(rest || '').match(/^[A-Za-z]{3}/);
  if (m) {
    var day = m[1].replace(/\s+/g, ' ').replace(/^Day\s*/i, 'D');
    return day + (wd ? ' · ' + wd[0] : '');
  }
  // No day number ("Today · Fri, 20/11"): the label already names the day, so
  // it condenses to "<lead> · <weekday>" with the weekday stated ONCE. The
  // old fallback kept the whole label AND appended the weekday, so today's
  // chip/tab read "Today · Fri, 20/11 · Fri" (user report: FRI twice).
  if (sep < 0) return s;
  var lead = s.slice(0, sep).trim();
  var wdAny = s.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\b/);
  if (!lead || !wdAny) return s;
  if (lead.toLowerCase() === wdAny[1].toLowerCase()) return lead;
  return lead + ' · ' + wdAny[1];
}

// Multi-day tabs for the mini (user request: the normal widget shows the
// info of multiple days, just as the full widget does). Show tabs when there
// are ≥ 2 days available so users can select days (including quick trips).
function _renderMiniDayTabs(multiDayData, currentDay) {
  var allKeys = Object.keys(multiDayData || {}).sort(function (a, b) { return Number(a) - Number(b); });
  var nonQuick = allKeys.filter(function (k) { return !multiDayData[k].quickTrip; });
  var keys = nonQuick.length >= 2 ? nonQuick : (allKeys.length >= 2 ? allKeys : []);
  if (keys.length < 2) return '';
  var html = '<div class="wt-mn-tabs" role="tablist" aria-label="' + _t('widget.weatherTimeline.trekkingDay', 'Trekking Day') + '">';
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var active = k === currentDay ? ' active' : '';
    // No day dot (user request: "remove the day-dot"): the tab IS the day
    // selector and its label already names the day, so the dot stated nothing
    // the label did not (parity with the Pitch day tabs, which dropped theirs
    // for the same reason). The shared `.wt-mn-tab .day-dot` rule retired with
    // this markup's last user.
    html += '<button type="button" class="wt-mn-tab' + active + '" data-wt-day="' + _esc(k) + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '">'
      + _esc(_condenseDayLabel(multiDayData[k].date)) + '</button>';
  }
  return html + '</div>';
}

// The day the mini opens on: TODAY when the roster carries it (a card that
// answers "what is the weather doing today" must not land on a future trip
// day — a quick trip starting tomorrow exposed today as an extra day, and the
// hardcoded '1' opened the card on the future day instead), otherwise the
// first regular day, else the first day there is.
function _wtInitialDayKey(multiDayData) {
  var keys = Object.keys(multiDayData || {}).sort(function (a, b) {
    return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0);
  });
  for (var i = 0; i < keys.length; i++) {
    var d = multiDayData[keys[i]];
    if (d && !d.quickTrip && _isTodayLabel(d.date)) return keys[i];
  }
  for (var j = 0; j < keys.length; j++) {
    var dj = multiDayData[keys[j]];
    if (dj && !dj.quickTrip) return keys[j];
  }
  return keys[0] || '1';
}

// Day-tab switching: delegate on the tabs row; re-render the whole mini for
// the selected day (sparkline, stats, pager, hazard chip, preview). Always
// repaint — the guard `k === currentDay` returned early on a selection the
// card had already drifted away from, which read as a dead day switch (user
// report: "changing to saturday nothing happens in the timeline").
function _wireMiniDayTabs(slotEl, multiDayData, currentDay, render) {
  var row = slotEl.querySelector('.wt-mn-tabs');
  if (!row || typeof row.addEventListener !== 'function') return;
  row.addEventListener('click', function (ev) {
    var btn = ev && ev.target && ev.target.closest ? ev.target.closest('[data-wt-day]') : null;
    if (!btn) return;
    var k = btn.getAttribute && btn.getAttribute('data-wt-day');
    if (!k || !multiDayData[k]) return;
    render(k);
  });
}

function mountWeatherTimelineWidget(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  _wtWireEnvelopeSync(slotEl, props);
  var multiDayData = _resolveMultiDayData(props);
  var isDemo = _isDemoMode();
  multiDayData = _filterPastDays(multiDayData, isDemo);
  var currentDay = _wtInitialDayKey(multiDayData);

  function render(dayKey) {
    var dayKeys = Object.keys(multiDayData || {});
    if (!dayKeys.length) {
      var emptyHeader = _renderHeader(isDemo, null);
      var emptyBody = '<div class="wt-mini-body wt-mini-body--empty" role="status">'
        + '<div class="wt-empty" style="padding:18px 14px;text-align:center;color:var(--text-secondary,#94a3b8);">'
        + '<div style="font-size:22px;line-height:1;margin-bottom:8px;opacity:.75;" aria-hidden="true">📊</div>'
        + '<div style="font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);margin-bottom:4px;">'
        + _esc(_t('widget.weatherTimeline.empty.title', 'No timeline yet'))
        + '</div>'
        + '<div style="font-size:11px;line-height:1.45;">'
        + _esc(_t('widget.weatherTimeline.empty.body', 'Set trip dates to see your weather timeline.'))
        + '</div></div></div>';
      var emptyHtml = '<style>' + WT_CSS + '</style>';
      if (typeof window !== 'undefined' && window.BaseWidget && typeof window.BaseWidget.container === 'function') {
        emptyHtml += window.BaseWidget.container(emptyHeader + emptyBody, 'weather-timeline-widget', { labelledBy: 'weather-timeline-title' });
      } else {
        emptyHtml += '<div class="widget weather-timeline-widget" role="region" aria-labelledby="weather-timeline-title">' + emptyHeader + emptyBody + '</div>';
      }
      slotEl.innerHTML = emptyHtml;
      if (isDemo) _wireDemoBadge(slotEl);
      _wireFullPanelTap(slotEl);
      return;
    }

    currentDay = (dayKey && multiDayData[dayKey]) ? dayKey : _wtInitialDayKey(multiDayData);
    var d = multiDayData[currentDay] || DEFAULT_MULTI_DAY[1];

    var hazInfo = null;
    if (!isDemo) {
      var b = buildEvents(d);
      // Only hazards INSIDE the trip window raise the header chip (user
      // request). buildEvents already flags a hazard outside a quick trip's
      // depart→return window as informational (outsideTrip) — it stays listed
      // in the timeline rows, but it must not headline the header: a 15:00
      // heat peak after a 12:00 return is not an active hazard. The verdict
      // (hazardSeverity) is already trip-window aware, so an in-trip hazard
      // keeps its red/yellow grading. Full-widget behaviour is unchanged.
      var inTripHazards = b.hazards.filter(function (hz) { return !hz.outsideTrip; });
      if (inTripHazards.length) {
        hazInfo = { count: inTripHazards.length, severity: hazardSeverity(d) };
      }
    }

    var headerHtml = _renderHeader(isDemo, hazInfo);
    var bodyHtml = _renderMiniBody(d, _renderMiniDayTabs(multiDayData, currentDay));
    // Collapsed state (registry preserves .w-h + .widget-mini-preview):
    // single-line essential stats (for the selected day), rendered with
    // tinted stroke SVG icons (currentColor) instead of emoji glyphs.
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    var icoRocket = icons.svgRocket || '';
    var icoEnd = d.quickTrip ? (icons.svgFlag || icons.svgCamp || '') : (icons.svgCamp || '');
    var icoCold = icons.svgThermometer || '';
    var icoHot = icons.svgSun || icons.svgThermometer || '';
    var miniPreview = '<div class="widget-mini-preview">'
      + '<span class="mp-ico" aria-hidden="true">' + icoRocket + '</span><span class="mp-v">' + _esc(d.departTime) + '</span>'
      + '<span class="mp-sep" aria-hidden="true">·</span>'
      + '<span class="mp-ico" aria-hidden="true">' + icoEnd + '</span><span class="mp-v">' + _esc(d.quickTrip ? d.returnTime : d.campTime) + '</span>'
      + '<span class="mp-sep" aria-hidden="true">·</span>'
      + '<span class="mp-ico mp-cold" aria-hidden="true">' + icoCold + '</span><span class="mp-v">' + _esc(d.coldest.temp) + '</span>'
      + '<span class="mp-sep" aria-hidden="true">·</span>'
      + '<span class="mp-ico mp-hot" aria-hidden="true">' + icoHot + '</span><span class="mp-v">' + _esc(d.hottest.temp) + '</span>'
      + '</div>';

    var fullHtml = '<style>' + WT_CSS + '</style>';
    if (typeof window !== 'undefined' && window.BaseWidget &&
        typeof window.BaseWidget.container === 'function') {
      fullHtml += window.BaseWidget.container(headerHtml + miniPreview + bodyHtml, 'weather-timeline-widget', {
        labelledBy: 'weather-timeline-title'
      });
    } else {
      fullHtml += '<div class="widget weather-timeline-widget" role="region" aria-labelledby="weather-timeline-title">'
        + headerHtml + miniPreview + bodyHtml + '</div>';
    }

    slotEl.innerHTML = fullHtml;
    if (isDemo) _wireDemoBadge(slotEl);
    _wireMiniScrub(slotEl, d);
    _wireMiniNext(slotEl, multiDayData, currentDay);
    _wireFullPanelTap(slotEl);
    _wireMiniDayTabs(slotEl, multiDayData, currentDay, render);
  }

  render(currentDay);
}

// ── Pager page size ──────────────────────────────────────────────────
// The next-events pager page size.
function _wtPageSize() {
  return 6;
}

// Trip start/return times are only adjustable while PLANNING (user
// request): once the trip has started (or is completed) the draft is the
// live mission's record, so the Apply buttons on the Recommended
// depart/return rows are hidden and _applyRecommendedTime no-ops. Reads the
// canonical atDeriveTripState seam (window.atDeriveTripState — exposed by
// ActiveTripView.mjs); 'pre-deploy' (and any unknown/absent state, e.g. the
// dashboard demo timeline) keeps the affordance.
function _wtTimesLocked() {
  try {
    if (typeof window === 'undefined' || typeof window.atDeriveTripState !== 'function') return false;
    var st = window.atDeriveTripState();
    return st === 'active' || st === 'complete';
  } catch (_) { return false; }
}

// Next-events pager (user request): pages through the day's timeline
// events (future-filtered on today), page-size at a time; ▲/▼ move the
// window (3 rows by default, 6 when the stats row is hidden).
function _renderMiniNextRows(events, offset, dayLabel) {
  var rows = '';
  var pageSize = _wtPageSize();
  var page = events.slice(offset, offset + pageSize);
  for (var i = 0; i < page.length; i++) {
    var e = page[i];
    // Row tint: medium warnings are orange (.warn), severe ones reddish
    // (.warn-red) — mirrors the full widget's warn-row severity (user
    // request: red for severe, orange for medium).
    var warnCls = e.warn ? (e.outsideTrip ? ' warn' : (e.sev === 'red' ? ' warn warn-red' : ' warn')) : '';
    var cls = 'mn-next-row' + (e.pin ? ' pin-' + e.pin : '') + warnCls;
    // Apply affordance on the pin rows (Recommended depart / return):
    // writes the recommended clock time back into the trip draft with a
    // confirmation (user request — "add an apply button or something (needs
    // confirmation) so we can update the duration of the trip to the
    // recommended time. same with the start").
    // Day chip per row: prefers the per-event day label (multi-day pager
    // navigation) and falls back to the explicit dayLabel arg.
    var lbl = (e && e.dayLabel) || dayLabel || '';
    // Apply affordance on the pin rows (Recommended depart / return):
    // writes the recommended clock time back into the trip draft with a
    // confirmation (user request — "add an apply button or something (needs
    // confirmation) so we can update the duration of the trip to the
    // recommended time. same with the start"). Once the trip has started or
    // is completed the button is NOT rendered (user request: start/arrival
    // times are locked — see _wtTimesLocked), and _applyRecommendedTime
    // guards the write as a second layer.
    var applyBtn = (!_wtTimesLocked() && (e.pin === 'depart' || e.pin === 'return'))
      ? '<button type="button" class="mn-next-apply" data-wt-apply="' + _esc(e.pin) + '" data-wt-time="' + _esc(e.time) + '" data-wt-date="' + _esc((e && e.date) ? String(e.date).replace(/^Quick\s*·\s*/i, '').trim().slice(0, 10) : '') + '" data-wt-day="' + _esc(lbl) + '" data-wt-reason="' + _esc(e.sub || '') + '" aria-label="' + _esc(_t('weatherTimeline.applyAria', 'Apply') + ' ' + e.title + ' ' + e.time) + '">'
        + _esc(_t('weatherTimeline.applyLabel', 'Apply'))
        + '</button>'
      : '';
    // Rail dot per row — same as the full widget's .wtf-ev-dot (red `warn`
    // when the event is a hazard, else the event's own dot color) so the
    // mini mirrors the full timeline's visual language (user request).
    var dotCls = 'wtf-ev-dot ' + (e.warn ? (e.outsideTrip ? 'warn' : (e.sev === 'red' ? 'warn-red' : 'warn')) : (e.dot || 'cyan'));
    // The mini row shows the headline only, so a LIVE trip that has not moved
    // carries its full sentence (the plan's start, the clock, where leaving NOW
    // lands) as the row's tooltip rather than losing it to the compact card —
    // and a PAST day carries the plan behind its record the same way.
    var rowTip = e.tip || (e.startedLate ? e.sub : '');
    rows += '<div class="' + cls + '" role="listitem"'
      + (rowTip ? ' title="' + _esc(rowTip) + '"' : '') + '>'
      + (lbl ? '<span class="mn-next-day">' + _esc(lbl) + '</span>' : '')
      + '<span class="mn-next-time">' + _esc(e.time) + '</span>'
      + '<span class="wtf-ev-dot-rail"><span class="' + dotCls + '"></span></span>'
      + '<span class="mn-next-ico" aria-hidden="true">' + _wtGlyphSvg(e.ico) + '</span>'
      + '<span class="mn-next-txt">' + _esc(e.title) + '</span>'
      + applyBtn
      + '</div>';
  }
  return rows;
}

// Apply a recommended clock time to the trip draft with confirmation
// (user request: "add an apply button or something (needs confirmation) so
// we can update the duration of the trip to the recommended time. same
// with the start"). kind is 'depart' (set the start time) or 'return'
// (set the return → recompute durationDays). Reads/writes the canonical
// td_shell_designer_draft key so the ActiveTrip chrome + briefing agree.
function _wtI18n(key, fallback, vars) {
  var out = _t(key, fallback);
  if (vars && typeof out === 'string') {
    for (var vk in vars) {
      if (vars.hasOwnProperty(vk)) out = out.split('{' + vk + '}').join(String(vars[vk]));
    }
  }
  return out;
}

// 'Fri' — short weekday for a Date (trip-range day labels).
function _wtWeekdayShort(d) {
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
}

// '21/08' — day/month for a Date (same compact shape as the forecast
// roster's dateLabel) so a trip-range label stays unambiguous per day.
function _wtDayMonth(d) {
  var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
  return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1);
}

// Local datetime "YYYY-MM-DDTHH:MM" → "Sat, Aug 23 at 07:30" for the
// apply-confirmation comparison (user request: show the day, not just the
// clock). Empty string when the input can't be parsed.
function _fmtTripDateTime(isoStr) {
  var s = String(isoStr || '');
  if (!s) return '';
  var d = new Date(s);
  if (isNaN(d.getTime())) return '';
  var wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  var mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
  return wd + ', ' + mo + ' ' + d.getDate() + ' at ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

// Draft startDate with the clock replaced by the given "HH:MM" time (keeps
// the trip day — the depart recommendation is on the start date).
function _withTripTime(isoStr, time) {
  var m = String(isoStr || '').match(/^(\d{4}-\d{2}-\d{2})/);
  if (!m || !time) return isoStr;
  return m[1] + 'T' + time;
}

// Current return datetime from the draft: startDate + durationDays (used to
// compare against the recommended return in the apply confirmation).
function _draftReturnIso(draft) {
  if (!draft || !draft.startDate) return '';
  var d = new Date(draft.startDate);
  if (isNaN(d.getTime())) return '';
  var dur = (typeof draft.durationDays === 'number' && isFinite(draft.durationDays)) ? draft.durationDays : 0;
  d.setMinutes(d.getMinutes() + Math.round(dur * 24 * 60));
  var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
    + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

// "minutes" → "2h", "1h 30m", "45m" for the apply-confirmation delta badge.
function _fmtDelta(min) {
  var abs = Math.abs(min);
  var h = Math.floor(abs / 60);
  var m = Math.round(abs % 60);
  if (h && m) return h + 'h ' + m + 'm';
  if (h) return h + 'h';
  return m + 'm';
}

function _confirmApplyRecommended(slotEl, kind, time, dayLabel, reason, dateStr) {
  var apply = function () { _applyRecommendedTime(slotEl, kind, time, dateStr); };
  var vars = { time: time };
  var title = kind === 'return'
    ? _wtI18n('weatherTimeline.applyReturnTitle', 'Apply recommended return?', vars)
    : _wtI18n('weatherTimeline.applyDepartTitle', 'Apply recommended start?', vars);

  // Enrich the dialog with the trip's real dates (user request: indicate
  // the day, compare the user's start/return vs the recommendation, and
  // explain the reason). The visual layout goes through messageHtml — the
  // dialog's OPT-IN trusted-markup path — and every user-derived value is
  // escaped before interpolation. `message` keeps a plain-text twin so
  // callers that only read `message` stay readable. Falls back to the
  // plain clock message when the draft (or its startDate) is unavailable.
  var draft = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var rawD = window.localStorage.getItem('td_shell_designer_draft');
      if (rawD) { try { draft = JSON.parse(rawD) || null; } catch (_) {} }
    }
  } catch (_) {}
  var recIso = (dateStr ? (dateStr + 'T' + time) : _withTripTime(draft && draft.startDate, time));
  var recFull = _fmtTripDateTime(recIso) || (dayLabel ? dayLabel + ' at ' + time : time);
  var recBold = '<b style="color:var(--accent,#06b6d4);">' + _esc(recFull) + '</b>';
  var introPlain = kind === 'return'
    ? _wtI18n('weatherTimeline.applyReturnMsg', 'Set the trip return to {daytime}? The trip duration updates to match.', { daytime: recFull })
    : _wtI18n('weatherTimeline.applyDepartMsg', 'Set the trip start to {daytime}?', { daytime: recFull });
  var introHtml = kind === 'return'
    ? _wtI18n('weatherTimeline.applyReturnMsg', 'Set the trip return to {daytime}? The trip duration updates to match.', { daytime: recBold })
    : _wtI18n('weatherTimeline.applyDepartMsg', 'Set the trip start to {daytime}?', { daytime: recBold });

  // User vs recommended comparison: the displayed label plus the datetimes
  // used for the time-delta badge (recommended − user, so a negative delta
  // means the recommendation is EARLIER).
  var youLabel = _wtI18n(kind === 'return' ? 'weatherTimeline.applyYourReturn' : 'weatherTimeline.applyYourStart',
    kind === 'return' ? 'Your return' : 'Your start');
  var userVal = '';
  var cmpIso = '';
  var showCmp = false;
  if (draft && draft.startDate) {
    if (kind === 'return') {
      cmpIso = _draftReturnIso(draft);
      userVal = _fmtTripDateTime(cmpIso);
      showCmp = !!(userVal && recFull);
    } else {
      cmpIso = draft.startDate;
      userVal = _fmtTripDateTime(cmpIso);
      showCmp = !!(userVal && recFull && userVal !== recFull);
    }
  }
  var deltaMin = null;
  if (showCmp && cmpIso && recIso) {
    var dA = new Date(recIso);
    var dB = new Date(cmpIso);
    if (!isNaN(dA.getTime()) && !isNaN(dB.getTime())) {
      deltaMin = Math.round((dA - dB) / 60000);
      if (deltaMin === 0) deltaMin = null;
    }
  }
  var deltaKey = deltaMin === null ? '' : (deltaMin < 0 ? 'weatherTimeline.applyDeltaEarlier' : 'weatherTimeline.applyDeltaLater');
  var deltaPlain = deltaMin === null ? '' : _wtI18n(deltaKey, (deltaMin < 0 ? '{delta} earlier' : '{delta} later'), { delta: _fmtDelta(deltaMin) });

  // Plain-text message (escaped by the dialog) — same content, no markup.
  var msg = introPlain;
  if (showCmp) {
    msg += '\n' + youLabel + ': ' + userVal + ' · ' + _wtI18n('weatherTimeline.applyRecommendedLabel', 'Recommended') + ': ' + recFull;
  }
  if (deltaPlain) msg += '\n⏱️ ' + deltaPlain;
  if (reason) msg += '\n💡 ' + reason;

  // Rich message (messageHtml — the dialog's trusted-markup opt-in path).
  var html = '<div style="display:flex;flex-direction:column;gap:10px;text-align:left;">'
    + '<p style="margin:0;font-size:13px;line-height:1.6;color:var(--text-primary,#e2e8f0);">' + introHtml + '</p>';
  if (showCmp) {
    html += '<div style="display:flex;flex-direction:column;gap:6px;">'
      + '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 10px;border-radius:9px;background:rgba(148,163,184,0.08);border:1px solid rgba(148,163,184,0.16);">'
      + '<span style="font-size:10.5px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:var(--text-tertiary,#94a3b8);">' + _esc(youLabel) + '</span>'
      + '<span style="font-size:13px;font-weight:700;color:var(--text-primary,#e2e8f0);">' + _esc(userVal) + '</span>'
      + '</div>'
      + '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 10px;border-radius:9px;background:rgba(6,182,212,0.10);border:1px solid rgba(6,182,212,0.30);">'
      + '<span style="font-size:10.5px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:var(--accent,#06b6d4);">' + _esc(_wtI18n('weatherTimeline.applyRecommendedLabel', 'Recommended')) + '</span>'
      + '<span style="font-size:13px;font-weight:800;color:var(--accent,#06b6d4);">' + _esc(recFull) + '</span>'
      + '</div>'
      + '</div>';
  }
  if (deltaPlain) {
    html += '<div style="display:flex;align-items:center;justify-content:center;gap:6px;font-size:11.5px;font-weight:700;color:var(--text-secondary,#94a3b8);">'
      + '<span aria-hidden="true">⏱️</span><span>' + _esc(deltaPlain) + '</span>'
      + '</div>';
  }
  if (reason) {
    html += '<div style="display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border-radius:9px;background:rgba(234,179,8,0.08);border:1px solid rgba(234,179,8,0.22);">'
      + '<span aria-hidden="true" style="font-size:13px;line-height:1.5;">💡</span>'
      + '<span style="font-size:12px;line-height:1.55;color:var(--text-secondary,#94a3b8);">' + _esc(reason) + '</span>'
      + '</div>';
  }
  html += '</div>';

  if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
    window.globalShowConfirmDialogV2({
      title: title,
      message: msg,
      messageHtml: html,
      confirmLabel: _t('weatherTimeline.applyConfirm', 'Apply'),
      cancelLabel: _t('weatherTimeline.applyCancel', 'Cancel'),
      type: 'primary',
      onConfirm: apply
    });
    return;
  }
  if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialog === 'function') {
    window.globalShowConfirmDialog(title, msg, _t('weatherTimeline.applyConfirm', 'Apply'), _t('weatherTimeline.applyCancel', 'Cancel'), apply);
    return;
  }
  // No dialog helper (test VM / pre-boot) → apply directly.
  apply();
}

function _applyRecommendedTime(slotEl, kind, time, dateStr) {
  // Locked once the trip is in motion (see _wtTimesLocked): a started or
  // completed trip must never be silently re-timed from a history widget.
  if (_wtTimesLocked()) return;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    var raw = window.localStorage.getItem('td_shell_designer_draft');
    if (!raw) return;
    var draft = null;
    try { draft = JSON.parse(raw); } catch (_) { return; }
    if (!draft || typeof draft !== 'object') return;
    var p = String(time || '').split(':');
    var tMin = (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1] || '0', 10) || 0);
    if (kind === 'depart') {
      // Use the button's actual event date when provided (the recommendation
      // may be for a different calendar day than the current draft start —
      // e.g. "06:00 · tomorrow"). Fall back to the existing start date only
      // when no date was rendered on the button.
      var baseDate = dateStr || (draft.startDate ? String(draft.startDate).slice(0, 10) : '');
      if (!baseDate) {
        var fb = new Date();
        if (!isNaN(fb.getTime())) {
          baseDate = fb.getFullYear() + '-' + String(fb.getMonth() + 1).padStart(2, '0') + '-' + String(fb.getDate()).padStart(2, '0');
        }
      }
      if (!baseDate) return;
      var hh = parseInt(p[0], 10) || 0;
      var mm = parseInt(p[1] || '0', 10) || 0;
      var localStart = new Date(baseDate + 'T' + String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'));
      var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
      draft.startDate = localStart.getFullYear() + '-' + pad2(localStart.getMonth() + 1) + '-'
        + pad2(localStart.getDate()) + 'T' + pad2(localStart.getHours()) + ':' + pad2(localStart.getMinutes());
    } else if (kind === 'return') {
      var depMin = _draftStartMin(draft);
      if (depMin < 0) return;
      var diff = tMin - depMin;
      if (diff < 0) diff += 24 * 60; // return after midnight
      var dur = diff / (24 * 60);
      var cur = (typeof draft.durationDays === 'number') ? draft.durationDays : 1;
      if (cur < 1) {
        draft.durationDays = Math.max(1 / 60, Math.round(dur * 100) / 100);
      } else {
        draft.durationDays = Math.max(1, Math.floor(cur) + Math.round(dur * 100) / 100);
      }
    } else {
      return;
    }
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    // A same-tab draft write: `storage` never fires here, so announce it or
    // the Trip Dialer / Trip Prep card keep the old departure (user report).
    if (typeof window !== 'undefined' && typeof window.tdAnnounceDraftSaved === 'function') {
      window.tdAnnounceDraftSaved({ source: 'weather-timeline-' + kind, startDate: draft.startDate });
    }
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast(_wtI18n(kind === 'return'
        ? 'weatherTimeline.applyReturnToast'
        : 'weatherTimeline.applyDepartToast',
        kind === 'return' ? 'Trip return set to ' + time : 'Trip start set to ' + time,
        { time: time }));
    }
    if (slotEl && typeof refreshWeatherTimelineWidget === 'function') {
      try { refreshWeatherTimelineWidget(slotEl); } catch (_) {}
    }
    if (typeof window.globalUpdateTripUI === 'function') {
      try {
        var canvas = (typeof document !== 'undefined' && document.getElementById)
          ? document.getElementById('shell-canvas') : null;
        if (canvas) window.globalUpdateTripUI(canvas);
      } catch (_) {}
    }
  } catch (_) { /* never break the pager on a draft write */ }
}

// Start clock of the draft's startDate as minutes since midnight (or -1).
function _draftStartMin(draft) {
  var m = String(draft && draft.startDate || '').match(/T(\d{2}):(\d{2})/);
  if (!m) return -1;
  return (parseInt(m[1], 10) || 0) * 60 + (parseInt(m[2] || '0', 10) || 0);
}

// Combined next-events sequence across ALL trip days (user request: the
// pager moves between days, like the full widget's day navigation). Each
// event carries its condensed day label for the row chip. Quick-trip days
// are skipped when the roster has regular days (they stay hidden from the
// day tabs too); a quick-only trip keeps its single day.
function _allDaysEvents(multiDayData) {
  var keys = Object.keys(multiDayData || {}).sort(function (a, b) {
    return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0);
  });
  var hasRegular = keys.some(function (k) { return multiDayData[k] && !multiDayData[k].quickTrip; });
  var out = [];
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var d = multiDayData[k];
    if (!d || (d.quickTrip && hasRegular)) continue;
    var dayLabel = _condenseDayLabel(d.date);
    var evs = _futureEvents(d);
    for (var j = 0; j < evs.length; j++) {
      var e = evs[j];
      out.push({
        time: e.time, ico: e.ico, title: e.title, sub: e.sub,
        pill: e.pill, dot: e.dot, pin: e.pin, warn: e.warn, sev: e.sev, cap: e.cap, cls: e.cls, peakCrit: e.peakCrit, val: e.val,
        // The row's tooltip travels with the event or it is lost: this builder
        // is the only path from buildEvents to the mini rows, and a missing
        // key here silently strips the plan/clock sentence off a row that had
        // one (the past day's record carries its plan this way).
        tip: e.tip, startedLate: e.startedLate,
        dayLabel: dayLabel, dayKey: k, date: d.date
      });
    }
  }
  return out;
}

function _wireMiniNext(slotEl, multiDayData, currentDay) {
  var listEl = slotEl.querySelector('#wt-mn-next-list');
  if (!listEl) return;
  var events = _allDaysEvents(multiDayData);
  if (!events.length) {
    var host = slotEl.querySelector('#wt-mn-next');
    if (host) host.hidden = true;
    return;
  }
  var offset = 0;
  // Start at the selected day's first event (multi-day navigation); the
  // per-day future filtering (_futureEvents) already drops past events of
  // the current day.
  var startKey = currentDay || '1';
  for (var i = 0; i < events.length; i++) {
    if (events[i].dayKey === startKey) { offset = i; break; }
  }
  function paint() {
    var pageSize = _wtPageSize();
    var maxOff = Math.max(0, events.length - pageSize);
    offset = Math.max(0, Math.min(offset, maxOff));
    listEl.innerHTML = _renderMiniNextRows(events, offset);
    var up = slotEl.querySelector('.mn-next-up');
    var down = slotEl.querySelector('.mn-next-down');
    if (up) up.disabled = offset <= 0;
    if (down) down.disabled = offset >= maxOff;
  }
  // Expose the painter so the stats-row toggle can re-render at the new
  // page size without re-wiring listeners.
  slotEl.__wtRepaintNext = paint;
  // Apply buttons (Recommended depart / return rows): delegate on the list
  // so re-paints (pager) keep working without re-wiring.
  if (typeof listEl.addEventListener === 'function' && !listEl.__wtApplyWired) {
    listEl.__wtApplyWired = true;
    listEl.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      var btn = t && t.closest ? t.closest('[data-wt-apply]') : null;
      if (!btn) return;
      var kind = btn.getAttribute && btn.getAttribute('data-wt-apply');
      var time = btn.getAttribute && btn.getAttribute('data-wt-time');
      var dateStr = btn.getAttribute && btn.getAttribute('data-wt-date');
      if (!kind || !time) return;
      var day = btn.getAttribute && btn.getAttribute('data-wt-day');
      var reason = btn.getAttribute && btn.getAttribute('data-wt-reason');
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      _confirmApplyRecommended(slotEl, kind, time, day, reason, dateStr);
    });
  }
  var up = slotEl.querySelector('.mn-next-up');
  var down = slotEl.querySelector('.mn-next-down');
  if (up && typeof up.addEventListener === 'function') {
    up.addEventListener('click', function () { offset -= _wtPageSize(); paint(); });
  }
  if (down && typeof down.addEventListener === 'function') {
    down.addEventListener('click', function () { offset += _wtPageSize(); paint(); });
  }
  paint();
}

function _wireMiniScrub(slotEl, d) {
  var stage = slotEl.querySelector('#wt-mn-stage');
  if (!stage || typeof stage.addEventListener !== 'function') return;
  var hrs = fullHours(d);
  stage.addEventListener('mousemove', function (ev) {
    var rect = stage.getBoundingClientRect();
    if (!rect || !rect.width) return;
    var frac = (ev.clientX - rect.left) / rect.width;
    var idx = Math.max(0, Math.min(23, Math.round(frac * 24 - 0.5)));
    var scrub = slotEl.querySelector('#wt-mn-scrub');
    if (scrub) scrub.style.left = (hourX(idx) * 100).toFixed(1) + '%';
    var read = slotEl.querySelector('#wt-mn-readout');
    if (read) {
      read.hidden = false;
      read.textContent = hrs[idx].h + ':00 · ' + (hrs[idx].t > 0 ? '+' : '') + hrs[idx].t + '°';
    }
  });
  stage.addEventListener('mouseleave', function () {
    var scrub = slotEl.querySelector('#wt-mn-scrub');
    if (scrub) scrub.style.left = '';
    var read = slotEl.querySelector('#wt-mn-readout');
    if (read) read.hidden = true;
  });
}

// Card tap → the standard Weather Timeline in the modal right panel.
// The mini's internal controls (demo badge and widget action menu) keep their
// own actions; only the card background opens the full variant.
function _openWeatherTimelineFullPanel() {
  if (typeof window === 'undefined') return;
  if (typeof window.globalOpenWidgetFullPanel === 'function') {
    try {
      if (window.globalOpenWidgetFullPanel('WeatherTimeline')) return;
    } catch (_) { /* fall through to the direct adapter */ }
  }
  try {
    if (!window.globalRightInspector ||
        typeof window.globalRightInspector.registerPanel !== 'function' ||
        typeof window.globalRightInspector.mountPanel !== 'function' ||
        typeof window.mountWeatherTimelineFull !== 'function') return;
    var fullName = 'WeatherTimelineFull';
    if (typeof window.globalRightInspector.getPanel !== 'function' ||
        !window.globalRightInspector.getPanel(fullName)) {
      window.globalRightInspector.registerPanel(fullName, {
        mount: function (slotEl, props) {
          window.mountWeatherTimelineFull(slotEl, props || {});
        },
        unmount: function (slotEl) {
          if (typeof window.unmountWeatherTimelineFull === 'function') {
            window.unmountWeatherTimelineFull(slotEl);
          }
        }
      });
    }
    window.globalRightInspector.mountPanel(fullName);
  } catch (_) { /* best-effort — card taps must never break the widget */ }
}

function _clearFullPanelTap(slotEl) {
  if (!slotEl || !slotEl.__weatherTimelineFullTap ||
      typeof slotEl.removeEventListener !== 'function') return;
  try { slotEl.removeEventListener('click', slotEl.__weatherTimelineFullTap); } catch (_) {}
  try { delete slotEl.__weatherTimelineFullTap; } catch (_) { slotEl.__weatherTimelineFullTap = null; }
}

function _wireFullPanelTap(slotEl) {
  _clearFullPanelTap(slotEl);
  if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
  var handler = function (event) {
    var target = event && event.target;
    var interactive = target && target.closest
      ? target.closest('button, input, a, select, textarea, .wam-trigger, [role="button"]')
      : null;
    if (interactive) return;
    if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
    _openWeatherTimelineFullPanel();
  };
  slotEl.__weatherTimelineFullTap = handler;
  slotEl.addEventListener('click', handler);
}

function unmountWeatherTimelineWidget(slotEl) {
  _clearFullPanelTap(slotEl);
  _wtUnwireEnvelopeSync(slotEl);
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
  refreshWeatherTimelineWidget,
  // Shared data + geometry/event helpers consumed by WeatherTimelineFullWidget
  DEFAULT_MULTI_DAY,
  _resolveMultiDayData,
  _esc,
  _t,
  _isDemoMode,
  _openWeatherDemoDialog,
  _wireDemoBadge,
  fullHours,
  hourX,
  timePct,
  tempScale,
  tempY,
  buildTempPath,
  tempDots,
  WT_HAZ,
  phaseFor,
  buildEvents,
  hazardSeverity,
  forecastDayHazard,
  statusFor,
  renderHourlyGrid,
  _timeToMin,
  _nowHHMM,
  _isTodayLabel,
  _isPastDayLabel,
  _filterPastDays,
  _futureEvents
};


// Next-event rows carry their mark as an emoji from the event builder. Resolve
// it to the shared stroke set so the row icon cannot depend on an emoji font;
// an unknown mark renders no icon, and the row's own title still names it.
function _wtGlyphSvg(glyph) {
  var key = String(glyph || '').replace(/\uFE0F/g, '').trim();
  var map = {};
  map[String.fromCodePoint(0x1F327)] = 'svgCloudRain';
  map[String.fromCodePoint(0x1F4A8)] = 'svgWind';
  map[String.fromCodePoint(0x1F976)] = 'svgThermometer';
  map[String.fromCodePoint(0x1F975)] = 'svgThermometer';
  map[String.fromCodePoint(0x1F305)] = 'svgSunrise';
  map[String.fromCodePoint(0x1F680)] = 'svgRocket';
  map[String.fromCodePoint(0x1F4A7)] = 'svgCloudRain';
  map[String.fromCodePoint(0x1F3C1)] = 'svgFlag';
  map[String.fromCodePoint(0x1F307)] = 'svgSunset';
  map[String.fromCodePoint(0x26FA)] = 'svgCamp';
  var name = map[key];
  return (name && (window.UL_ICONS || {})[name]) || '';
}
